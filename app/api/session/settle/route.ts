import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, receipts, sessions } from "../../../../db";
import { stroopsToUsdc } from "../../../../lib/stellar";
import { parseNetwork, stellarTxUrl } from "../../../../lib/config";
import { resolveModelBrand } from "../../../../lib/model-logos";

export const dynamic = "force-dynamic";

const SettleSchema = z.object({
  sessionId: z.string().min(1),
  settleTxHash: z.string().optional(),
  redepositTxHash: z.string().optional(),
  redepositFailed: z.boolean().default(false),
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  providerCostUsdc: z.number().nonnegative().optional(),
  grossRouteCostUsdc: z.number().nonnegative().default(0),
  operatorSubsidyUsdc: z.number().nonnegative().default(0),
  userYieldAvailableUsdc: z.number().nonnegative().default(0),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = SettleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid settle payload", issues: parsed.error.issues },
        { status: 400 },
      );
    }
    const d = parsed.data;
    const db = getDb();

    const [session] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, d.sessionId))
      .limit(1);

    if (!session) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }
    if (session.status === "settled") {
      return NextResponse.json({ error: "Session already settled" }, { status: 409 });
    }

    const spentUsdc =
      d.providerCostUsdc !== undefined
        ? d.providerCostUsdc
        : stroopsToUsdc(session.cumulativeSpentStroops);
    const depositUsdc = stroopsToUsdc(session.depositStroops);
    const netRouteCost = Math.max(0, d.grossRouteCostUsdc - d.operatorSubsidyUsdc);
    // Hard cap: user is NEVER charged above approved deposit/session cap
    const totalCharged = Math.min(depositUsdc, spentUsdc + netRouteCost);
    const userYieldUsed = Math.min(totalCharged, d.userYieldAvailableUsdc);
    const principalUsed = Math.max(0, totalCharged - userYieldUsed);
    const refundUsdc = Math.max(0, depositUsdc - totalCharged);
    const refundStroops = session.depositStroops - session.cumulativeSpentStroops;

    // Decoupled refund/redeposit: if redepositFailed is true, settlement STILL completes and funds remain claimable
    const refundStatus =
      refundUsdc <= 0
        ? "none"
        : d.redepositFailed
          ? "claimable"
          : d.redepositTxHash
            ? "redeposited"
            : "claimable";

    await db
      .update(sessions)
      .set({
        status: "settled",
        settleTxHash: d.settleTxHash || null,
        refundStroops: refundStroops > 0n ? refundStroops : 0n,
        refundStatus,
        redepositTxHash: d.redepositTxHash || null,
        settledAt: new Date(),
      })
      .where(eq(sessions.id, session.id));

    const brand = resolveModelBrand(session.modelId);
    const receiptId = "rcpt_" + crypto.randomBytes(8).toString("hex");
    const sessionNetwork = parseNetwork(session.network);
    const explorerUrl = d.settleTxHash ? stellarTxUrl(d.settleTxHash, sessionNetwork) : null;
    const rhizoCost = spentUsdc * 1.2; // Rhizo charges 20% markup

    await db.insert(receipts).values({
      id: receiptId,
      network: sessionNetwork,
      sessionId: session.id,
      walletAddress: session.walletAddress,
      clientLabel: session.clientLabel,
      clientType: session.clientType,
      modelId: session.modelId,
      modelName: session.modelId.split("/").pop() || session.modelId,
      modelFamily: brand.family,
      provider: session.provider,
      chain: session.chain,
      inputTokens: d.inputTokens,
      outputTokens: d.outputTokens,
      providerCostUsdc: spentUsdc.toFixed(7),
      grossRouteCostUsdc: d.grossRouteCostUsdc.toFixed(7),
      operatorSubsidyUsdc: d.operatorSubsidyUsdc.toFixed(7),
      netRouteCostUsdc: netRouteCost.toFixed(7),
      userYieldUsedUsdc: userYieldUsed.toFixed(7),
      principalUsedUsdc: principalUsed.toFixed(7),
      totalChargedUsdc: totalCharged.toFixed(7),
      refundUsdc: refundUsdc.toFixed(7),
      refundStatus,
      rhizoDeltaUsdc: (rhizoCost - totalCharged).toFixed(7),
      settleTxHash: d.settleTxHash || null,
      explorerUrl,
      failoverFrom: session.failoverReason || null,
      status: "Settled",
    });

    return NextResponse.json({
      receiptId,
      sessionId: session.id,
      totalChargedUsdc: totalCharged,
      userYieldUsedUsdc: userYieldUsed,
      principalUsedUsdc: principalUsed,
      netRouteCostUsdc: netRouteCost,
      refundUsdc,
      refundStatus,
      settleTxHash: d.settleTxHash || null,
      explorerUrl,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to settle session" },
      { status: 500 },
    );
  }
}
