import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, sessions } from "../../../../db";
import { usdcToStroops } from "../../../../lib/stellar";

export const dynamic = "force-dynamic";

const OpenSessionSchema = z.object({
  network: z.enum(["testnet", "mainnet"]).default("testnet"),
  walletAddress: z.string().regex(/^G[A-Z2-7]{55}$/),
  channelId: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
  pubkeyHex: z.string().regex(/^[0-9a-fA-F]{64}$/),
  depositUsdc: z.number().min(0.0001).max(10000),
  modelId: z.string().min(1),
  provider: z.string().default("BlockRun"),
  chain: z.string().default("Base"),
  clientLabel: z.string().default("API Client"),
  clientType: z.enum(["Apps", "Agents"]).default("Apps"),
  spendYieldOnly: z.boolean().default(false),
  deadlineSeconds: z.number().min(60).max(86400).default(3600),
  openTxHash: z.string().optional(),
  credentialId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = OpenSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid session open payload", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const id = "sess_" + crypto.randomBytes(10).toString("hex");
    const channelId = d.channelId || crypto.randomBytes(32).toString("hex");
    const depositStroops = usdcToStroops(d.depositUsdc);
    const deadlineAt = new Date(Date.now() + d.deadlineSeconds * 1000);

    const db = getDb();
    await db.insert(sessions).values({
      id,
      network: d.network,
      channelId,
      walletAddress: d.walletAddress,
      credentialId: d.credentialId || null,
      clientLabel: d.clientLabel,
      clientType: d.clientType,
      modelId: d.modelId,
      provider: d.provider,
      chain: d.chain,
      pubkeyHex: d.pubkeyHex.toLowerCase(),
      depositStroops,
      cumulativeSpentStroops: 0n,
      lastNonce: 0n,
      spendYieldOnly: d.spendYieldOnly,
      status: "open",
      openTxHash: d.openTxHash || null,
      deadlineAt,
    });

    return NextResponse.json(
      {
        sessionId: id,
        channelId,
        depositStroops: depositStroops.toString(),
        deadlineAt: deadlineAt.toISOString(),
        status: "open",
      },
      { status: 201 },
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to open MPP session" },
      { status: 500 },
    );
  }
}
