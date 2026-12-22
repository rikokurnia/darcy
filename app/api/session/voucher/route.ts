import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, lt } from "drizzle-orm";
import { getDb, sessions, vouchers } from "../../../../db";
import { verifyVoucherEd25519 } from "../../../../lib/stellar";

export const dynamic = "force-dynamic";

const VoucherSchema = z.object({
  sessionId: z.string().min(1),
  channelId: z.string().regex(/^[0-9a-fA-F]{64}$/),
  nonce: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  cumulativeSpentStroops: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]),
  requiredMinStroops: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]).optional(),
  chunkTokens: z.number().int().nonnegative().default(0),
  timestampSec: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  signatureHex: z.string().regex(/^[0-9a-fA-F]{128}$/),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = VoucherSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid voucher payload", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const nonce = BigInt(d.nonce);
    const cumulativeSpent = BigInt(d.cumulativeSpentStroops);
    const ts = BigInt(d.timestampSec);

    const db = getDb();
    const [session] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, d.sessionId))
      .limit(1);

    if (!session) {
      return NextResponse.json({ error: "Session not found", code: 8 }, { status: 404 });
    }
    if (session.status !== "open") {
      return NextResponse.json({ error: "Channel already settled or closed", code: 7 }, { status: 409 });
    }
    if (Date.now() > session.deadlineAt.getTime()) {
      return NextResponse.json({ error: "Channel expired", code: 5 }, { status: 410 });
    }
    if (session.channelId.toLowerCase() !== d.channelId.toLowerCase()) {
      return NextResponse.json({ error: "Channel ID mismatch", code: 1 }, { status: 400 });
    }

    // Check required minimum payment (1-stroop underpayment refusal -> HTTP 402 Payment Required)
    const minRequired =
      d.requiredMinStroops !== undefined
        ? BigInt(d.requiredMinStroops)
        : session.cumulativeSpentStroops;

    if (cumulativeSpent < minRequired || cumulativeSpent < session.cumulativeSpentStroops) {
      return NextResponse.json(
        {
          error: "UnderpaidVoucher: cumulative commitment is below required amount",
          code: 2,
          shortfallStroops: (minRequired - cumulativeSpent).toString(),
          requiredMinStroops: minRequired.toString(),
          providedStroops: cumulativeSpent.toString(),
        },
        { status: 402 },
      );
    }

    if (cumulativeSpent > session.depositStroops) {
      return NextResponse.json(
        {
          error: "ExceedsDeposit: cumulative commitment exceeds channel allowance",
          code: 4,
          depositStroops: session.depositStroops.toString(),
        },
        { status: 402 },
      );
    }

    // Verify native Ed25519 signature over exact 76-byte DARCY_MPP_V1 payload
    const validSig = verifyVoucherEd25519(
      session.pubkeyHex,
      session.channelId,
      cumulativeSpent,
      nonce,
      ts,
      d.signatureHex,
    );
    if (!validSig) {
      return NextResponse.json(
        { error: "InvalidSignature: Ed25519 verification failed", code: 1 },
        { status: 401 },
      );
    }

    // Atomic monotonic nonce replay guard in Neon Postgres:
    // UPDATE only succeeds if last_nonce < new nonce!
    const updated = await db
      .update(sessions)
      .set({
        lastNonce: nonce,
        cumulativeSpentStroops: cumulativeSpent,
      })
      .where(and(eq(sessions.id, session.id), lt(sessions.lastNonce, nonce)))
      .returning({ id: sessions.id, lastNonce: sessions.lastNonce });

    if (updated.length === 0) {
      return NextResponse.json(
        {
          error: "NonceReplay: voucher nonce already consumed or backwards",
          code: 3,
          currentNonce: session.lastNonce.toString(),
          providedNonce: nonce.toString(),
        },
        { status: 409 },
      );
    }

    await db.insert(vouchers).values({
      id: "vch_" + crypto.randomBytes(8).toString("hex"),
      sessionId: session.id,
      channelId: session.channelId,
      nonce,
      cumulativeSpentStroops: cumulativeSpent,
      chunkTokens: d.chunkTokens,
      timestampSec: ts,
      signatureHex: d.signatureHex.toLowerCase(),
      accepted: true,
    });

    return NextResponse.json({
      accepted: true,
      sessionId: session.id,
      nonce: nonce.toString(),
      cumulativeSpentStroops: cumulativeSpent.toString(),
      remainingDepositStroops: (session.depositStroops - cumulativeSpent).toString(),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Voucher validation failed" },
      { status: 500 },
    );
  }
}
