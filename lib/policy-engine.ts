import crypto from "node:crypto";
import { and, eq, gte, sum } from "drizzle-orm";
import { getDb, policyConfigs, treasuryRoutes } from "../db";
import {
  getCrossChainDestinations,
  getDeployedContracts,
  stellarTxUrl,
} from "./config";

export const MAINNET_POLICY_ENGINE_ID = "server-enforced-policy-engine";

export interface ApprovedDestinationEntry {
  chain: "Base" | "Arbitrum" | "Polygon" | "Solana";
  domain: number;
  address: string;
}

export interface MainnetPolicyEvaluation {
  approved: boolean;
  errorCode: number | null;
  policyResult: string;
  feeBps: number;
  routeId?: string;
}

export function defaultMainnetApprovedDestinations(): ApprovedDestinationEntry[] {
  const contracts = getDeployedContracts("mainnet");
  const list: ApprovedDestinationEntry[] = [];
  if (contracts.evmRelayerAddress) {
    list.push(
      { chain: "Base", domain: 6, address: contracts.evmRelayerAddress },
      { chain: "Arbitrum", domain: 3, address: contracts.evmRelayerAddress },
      { chain: "Polygon", domain: 7, address: contracts.evmRelayerAddress },
    );
  }
  if (contracts.solanaRelayerAddress) {
    list.push({ chain: "Solana", domain: 5, address: contracts.solanaRelayerAddress });
  }
  return list;
}

export async function ensureMainnetPolicyConfig() {
  const defaults = {
    network: "mainnet",
    enforcementMode: "server-enforced",
    dailyCapUsdc: "5.0000000",
    perTxCapUsdc: "2.0000000",
    maxFeeBps: 50,
    minReserveUsdc: "0.0500000",
    approvedDestinations: defaultMainnetApprovedDestinations(),
    paused: false,
  };

  if (!process.env.DATABASE_URL) {
    return defaults;
  }

  try {
    const db = getDb();
    const [existing] = await db
      .select()
      .from(policyConfigs)
      .where(eq(policyConfigs.network, "mainnet"))
      .limit(1);

    if (existing) {
      return existing;
    }

    await db
      .insert(policyConfigs)
      .values(defaults)
      .onConflictDoNothing();

    return defaults;
  } catch {
    return defaults;
  }
}

/**
 * Read live Mainnet Server-Enforced Spending Policy state (Neon Postgres + live Stellar balance).
 * Matches the exact structure returned by `readOnChainPolicyState` on Testnet.
 */
export async function readMainnetPolicyState(operatorCashUsdc = 0) {
  const cfg = await ensureMainnetPolicyConfig();

  let spent24hUsdc = 0;
  let inFlightUsdc = 0;

  if (process.env.DATABASE_URL) {
    try {
      const db = getDb();
      const since24h = new Date(Date.now() - 86_400 * 1000);
      const [[confirmedRow], [reportedRow]] = await Promise.all([
        db
          .select({ total: sum(treasuryRoutes.amountUsdc) })
          .from(treasuryRoutes)
          .where(
            and(
              eq(treasuryRoutes.network, "mainnet"),
              eq(treasuryRoutes.policyStatus, "Approved"),
              eq(treasuryRoutes.settlementStatus, "confirmed"),
              gte(treasuryRoutes.createdAt, since24h),
            ),
          ),
        db
          .select({ total: sum(treasuryRoutes.amountUsdc) })
          .from(treasuryRoutes)
          .where(
            and(
              eq(treasuryRoutes.network, "mainnet"),
              eq(treasuryRoutes.policyStatus, "Approved"),
              eq(treasuryRoutes.settlementStatus, "reported"),
              gte(treasuryRoutes.createdAt, since24h),
            ),
          ),
      ]);
      spent24hUsdc = Number(confirmedRow?.total ?? 0);
      inFlightUsdc = Number(reportedRow?.total ?? 0);
    } catch {
      // keep zero fallback if DB unreachable
    }
  }

  const maxFeeBps = Number(cfg.maxFeeBps ?? 50);

  return {
    policyContractId: MAINNET_POLICY_ENGINE_ID,
    enforcementMode: "server-enforced" as const,
    dailyCapUsdc: Number(cfg.dailyCapUsdc),
    perTxCapUsdc: Number(cfg.perTxCapUsdc),
    maxFeeBps,
    maxFeePercent: maxFeeBps / 100,
    minReserveUsdc: Number(cfg.minReserveUsdc),
    spent24hUsdc,
    inFlightUsdc,
    contractCashUsdc: operatorCashUsdc,
    paused: Boolean(cfg.paused),
    approvedDestinations: (Array.isArray(cfg.approvedDestinations)
      ? cfg.approvedDestinations
      : defaultMainnetApprovedDestinations()) as ApprovedDestinationEntry[],
  };
}

/**
 * Pure policy evaluation helper (also unit-testable without DB).
 */
export function evaluatePolicyRules(
  policy: {
    paused: boolean;
    dailyCapUsdc: number;
    perTxCapUsdc: number;
    maxFeeBps: number;
    minReserveUsdc: number;
    spent24hUsdc: number;
    inFlightUsdc: number;
    contractCashUsdc: number;
    approvedDestinations: ApprovedDestinationEntry[];
  },
  request: {
    destChain: "Base" | "Arbitrum" | "Polygon" | "Solana";
    destAddress: string;
    amountUsdc: number;
    estFeeUsdc: number;
    enforceReserve?: boolean;
  },
): MainnetPolicyEvaluation {
  const feeBps =
    request.amountUsdc > 0
      ? Math.round((request.estFeeUsdc / request.amountUsdc) * 10_000)
      : 0;

  if (policy.paused) {
    return {
      approved: false,
      errorCode: 10,
      policyResult: "PolicyPaused (#10): operator paused Mainnet treasury",
      feeBps,
    };
  }

  if (request.amountUsdc > policy.perTxCapUsdc) {
    return {
      approved: false,
      errorCode: 12,
      policyResult: `PerTxCapExceeded (#12): ${request.amountUsdc.toFixed(2)} > ${policy.perTxCapUsdc.toFixed(2)} USDC`,
      feeBps,
    };
  }

  if (policy.spent24hUsdc + policy.inFlightUsdc + request.amountUsdc > policy.dailyCapUsdc) {
    return {
      approved: false,
      errorCode: 11,
      policyResult: `DailyCapExceeded (#11): exceeds ${policy.dailyCapUsdc.toFixed(2)} USDC 24h cap`,
      feeBps,
    };
  }

  const approvedMatch = policy.approvedDestinations.some(
    (d) =>
      d.chain === request.destChain &&
      d.address.toLowerCase() === request.destAddress.toLowerCase(),
  );
  if (policy.approvedDestinations.length > 0 && !approvedMatch) {
    return {
      approved: false,
      errorCode: 13,
      policyResult: `DestinationNotApproved (#13): ${request.destAddress.slice(0, 10)}… not allowlisted on ${request.destChain}`,
      feeBps,
    };
  }

  if (feeBps > policy.maxFeeBps) {
    return {
      approved: false,
      errorCode: 14,
      policyResult: `BridgeFeeTooHigh (#14): ${(feeBps / 100).toFixed(2)}% > ${(policy.maxFeeBps / 100).toFixed(2)}%`,
      feeBps,
    };
  }

  if (
    request.enforceReserve !== false &&
    policy.contractCashUsdc - request.amountUsdc < policy.minReserveUsdc
  ) {
    return {
      approved: false,
      errorCode: 15,
      policyResult: `ReserveBreached (#15): below ${policy.minReserveUsdc.toFixed(2)} USDC min reserve`,
      feeBps,
    };
  }

  return {
    approved: true,
    errorCode: null,
    policyResult: "Within Mainnet policy limits (Server-Enforced Engine)",
    feeBps,
  };
}

/**
 * Evaluate a Mainnet treasury action against the Neon-backed Server-Enforced Policy Engine
 * and optionally record the decision (Approved or Blocked) in `treasury_routes`.
 */
export async function enforceAndAuditMainnetPolicy(params: {
  rail: "CCTP" | "Axelar GMP" | "LayerZero V2";
  destChain: "Base" | "Arbitrum" | "Polygon" | "Solana";
  provider: string;
  destAddress: string;
  amountUsdc: number;
  estFeeUsdc: number;
  operatorCashUsdc: number;
  sourceTxHash?: string;
  destTxHash?: string;
  isControlledTest?: boolean;
  recordAudit?: boolean;
  enforceReserve?: boolean;
}): Promise<MainnetPolicyEvaluation> {
  const policy = await readMainnetPolicyState(params.operatorCashUsdc);
  const verdict = evaluatePolicyRules(policy, {
    destChain: params.destChain,
    destAddress: params.destAddress,
    amountUsdc: params.amountUsdc,
    estFeeUsdc: params.estFeeUsdc,
    enforceReserve: params.enforceReserve,
  });

  if (params.recordAudit !== false && process.env.DATABASE_URL) {
    const db = getDb();
    const routeId = "rt_mainnet_" + crypto.randomBytes(6).toString("hex");
    const destCfg = getCrossChainDestinations("mainnet")[params.destChain];
    const sourceExplorerUrl = params.sourceTxHash
      ? stellarTxUrl(params.sourceTxHash, "mainnet")
      : null;
    const destExplorerUrl = params.destTxHash
      ? destCfg.explorerTxBase + params.destTxHash
      : null;

    await db.insert(treasuryRoutes).values({
      id: "tr_" + crypto.randomBytes(8).toString("hex"),
      network: "mainnet",
      routeId,
      rail: params.rail,
      sourceChain: "Stellar",
      destChain: params.destChain,
      provider: params.provider,
      asset: "USDC",
      destAddress: params.destAddress,
      amountUsdc: params.amountUsdc.toFixed(7),
      estFeeUsdc: params.estFeeUsdc.toFixed(7),
      feeBps: verdict.feeBps,
      policyStatus: verdict.approved ? "Approved" : "Blocked",
      policyErrorCode: verdict.errorCode,
      policyResult: verdict.policyResult,
      settlementStatus: verdict.approved
        ? params.destTxHash
          ? "confirmed"
          : "reported"
        : "blocked",
      sourceTxHash: params.sourceTxHash || null,
      destTxHash: params.destTxHash || null,
      sourceExplorerUrl,
      destExplorerUrl,
      isControlledTest: Boolean(params.isControlledTest),
      confirmedAt: verdict.approved && params.destTxHash ? new Date() : null,
    });

    return { ...verdict, routeId };
  }

  return verdict;
}
