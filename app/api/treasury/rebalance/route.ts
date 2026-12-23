import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, treasuryRoutes } from "../../../../db";
import { getWalletCircleUsdcBalance, readOnChainPolicyState } from "../../../../lib/stellar";
import { enforceAndAuditMainnetPolicy, MainnetPolicyUnavailable } from "../../../../lib/policy-engine";
import {
  getCrossChainDestinations,
  getDeployedContracts,
  stellarTxUrl,
  axelarscanUrl,
} from "../../../../lib/config";

export const dynamic = "force-dynamic";

const RebalanceSchema = z.object({
  network: z.enum(["testnet", "mainnet"]).default("testnet"),
  rail: z.enum(["CCTP", "Axelar GMP", "LayerZero V2"]),
  destChain: z.enum(["Base", "Solana", "Arbitrum", "Polygon"]),
  provider: z.string().default("BlockRun"),
  destAddress: z.string().min(8),
  amountUsdc: z.number().positive(),
  estFeeUsdc: z.number().nonnegative().default(0),
  sourceTxHash: z.string().optional(),
  destTxHash: z.string().optional(),
  isControlledTest: z.boolean().default(false),
});

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!process.env.OPERATOR_API_SECRET || token !== process.env.OPERATOR_API_SECRET) {
    return NextResponse.json(
      { error: "Operator authentication required for treasury mutations" },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const parsed = RebalanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid rebalance payload", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const d = parsed.data;
    if (d.network === "mainnet") {
      if ([d.amountUsdc, d.estFeeUsdc].some((n) => Number(n.toFixed(7)) !== n)) {
        return NextResponse.json({ error: "USDC amounts support up to seven decimal places." }, { status: 400 });
      }
      const contracts = getDeployedContracts("mainnet");
      const opBal = contracts.operatorAddress
        ? await getWalletCircleUsdcBalance(contracts.operatorAddress, "mainnet")
        : { usdc: 0, hasTrustline: false, exists: false };
      if (!opBal.exists) throw new MainnetPolicyUnavailable();
      const verdict = await enforceAndAuditMainnetPolicy({
        rail: d.rail,
        destChain: d.destChain,
        provider: d.provider,
        destAddress: d.destAddress,
        amountUsdc: d.amountUsdc,
        estFeeUsdc: d.estFeeUsdc,
        operatorCashUsdc: opBal.usdc,
        sourceTxHash: d.sourceTxHash,
        destTxHash: d.destTxHash,
        isControlledTest: d.isControlledTest,
        recordAudit: true,
      });
      return NextResponse.json(
        {
          routeId: verdict.routeId,
          policyStatus: verdict.approved ? "Approved" : "Blocked",
          policyErrorCode: verdict.errorCode,
          policyResult: verdict.policyResult,
        },
        { status: verdict.approved ? 200 : 422 },
      );
    }

    const policy = await readOnChainPolicyState("testnet");
    const feeBps = d.amountUsdc > 0 ? Math.round((d.estFeeUsdc / d.amountUsdc) * 10_000) : 0;

    // Evaluate against live on-chain darcy-policy limits
    let policyErrorCode: number | null = null;
    let policyResult = "Within limits";

    if (policy) {
      if (policy.paused) {
        policyErrorCode = 10;
        policyResult = "PolicyPaused (#10): operator paused treasury";
      } else if (d.amountUsdc > policy.perTxCapUsdc) {
        policyErrorCode = 12;
        policyResult = `PerTxCapExceeded (#12): ${d.amountUsdc} > ${policy.perTxCapUsdc} USDC`;
      } else if (policy.spent24hUsdc + policy.inFlightUsdc + d.amountUsdc > policy.dailyCapUsdc) {
        policyErrorCode = 11;
        policyResult = `DailyCapExceeded (#11): exceeds ${policy.dailyCapUsdc} USDC 24h cap`;
      } else if (feeBps > policy.maxFeeBps) {
        policyErrorCode = 14;
        policyResult = `BridgeFeeTooHigh (#14): ${(feeBps / 100).toFixed(2)}% > ${(policy.maxFeeBps / 100).toFixed(2)}%`;
      } else if (policy.contractCashUsdc - d.amountUsdc < policy.minReserveUsdc) {
        policyErrorCode = 15;
        policyResult = `ReserveBreached (#15): below ${policy.minReserveUsdc} USDC min reserve`;
      }
    }

    const blocked = policyErrorCode !== null;
    const routeId = "rt_" + crypto.randomBytes(10).toString("hex");
    const destCfg = getCrossChainDestinations("testnet")[d.destChain];
    const sourceExplorerUrl = d.sourceTxHash ? stellarTxUrl(d.sourceTxHash, "testnet") : null;
    const destExplorerUrl = d.destTxHash
      ? d.rail === "Axelar GMP"
        ? axelarscanUrl(d.sourceTxHash || d.destTxHash)
        : destCfg.explorerTxBase + d.destTxHash
      : null;

    const db = getDb();
    await db.insert(treasuryRoutes).values({
      id: "tr_" + crypto.randomBytes(8).toString("hex"),
      routeId,
      rail: d.rail,
      sourceChain: "Stellar",
      destChain: d.destChain,
      provider: d.provider,
      asset: d.rail === "LayerZero V2" ? "Test OFT" : "USDC",
      destAddress: d.destAddress,
      amountUsdc: d.amountUsdc.toFixed(7),
      estFeeUsdc: d.estFeeUsdc.toFixed(7),
      feeBps,
      policyStatus: blocked ? "Blocked" : "Approved",
      policyErrorCode,
      policyResult,
      settlementStatus: blocked ? "blocked" : d.destTxHash ? "confirmed" : "reported",
      sourceTxHash: d.sourceTxHash || null,
      destTxHash: d.destTxHash || null,
      sourceExplorerUrl,
      destExplorerUrl,
      isControlledTest: d.isControlledTest,
      confirmedAt: !blocked && d.destTxHash ? new Date() : null,
    });

    return NextResponse.json(
      {
        routeId,
        policyStatus: blocked ? "Blocked" : "Approved",
        policyErrorCode,
        policyResult,
        sourceExplorerUrl,
        destExplorerUrl,
      },
      { status: blocked ? 422 : 200 },
    );
  } catch (err: any) {
    if (err instanceof MainnetPolicyUnavailable) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: err?.message || "Treasury rebalance check failed" },
      { status: 500 },
    );
  }
}
