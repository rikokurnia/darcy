import crypto from "node:crypto";
import { and, eq, gte, or, sum } from "drizzle-orm";
import { neon } from "@neondatabase/serverless";
import { getDb, policyConfigs, treasuryRoutes } from "../db";
import {
  getCrossChainDestinations,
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

export class MainnetPolicyUnavailable extends Error {
  constructor(options?: ErrorOptions) {
    super("Mainnet spending policy is unavailable. Spending is disabled.", options);
  }
}

export async function readMainnetPolicyState(operatorCashUsdc = 0) {
  try {
    const db = getDb();
    const since = new Date(Date.now() - 86_400 * 1000);
    const [config, spending] = await db.batch([
      db.select().from(policyConfigs).where(eq(policyConfigs.network, "mainnet")).limit(1),
      db.select({ status: treasuryRoutes.settlementStatus, total: sum(treasuryRoutes.amountUsdc) })
        .from(treasuryRoutes)
        .where(and(
          eq(treasuryRoutes.network, "mainnet"),
          eq(treasuryRoutes.policyStatus, "Approved"),
          or(
            eq(treasuryRoutes.settlementStatus, "reported"),
            and(eq(treasuryRoutes.settlementStatus, "confirmed"),
              gte(treasuryRoutes.confirmedAt, since)),
          ),
        ))
        .groupBy(treasuryRoutes.settlementStatus),
    ]);
    const [cfg] = config;
    if (!cfg || !Array.isArray(cfg.approvedDestinations)) throw new MainnetPolicyUnavailable();
    const total = (status: string) => Number(spending.find((r) => r.status === status)?.total ?? 0);
    const limits = [Number(cfg.dailyCapUsdc), Number(cfg.perTxCapUsdc),
      Number(cfg.minReserveUsdc), cfg.maxFeeBps, total("confirmed"), total("reported"), operatorCashUsdc];
    if (limits.some((value) => !Number.isFinite(value) || value < 0)) throw new MainnetPolicyUnavailable();
    return {
      policyContractId: MAINNET_POLICY_ENGINE_ID,
      enforcementMode: "server-enforced" as const,
      dailyCapUsdc: Number(cfg.dailyCapUsdc),
      perTxCapUsdc: Number(cfg.perTxCapUsdc),
      maxFeeBps: cfg.maxFeeBps,
      maxFeePercent: cfg.maxFeeBps / 100,
      minReserveUsdc: Number(cfg.minReserveUsdc),
      spent24hUsdc: total("confirmed"),
      inFlightUsdc: total("reported"),
      contractCashUsdc: operatorCashUsdc,
      paused: cfg.paused,
      approvedDestinations: cfg.approvedDestinations as ApprovedDestinationEntry[],
    };
  } catch (cause) {
    if (cause instanceof MainnetPolicyUnavailable) throw cause;
    throw new MainnetPolicyUnavailable({ cause });
  }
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
      ? Math.ceil((request.estFeeUsdc / request.amountUsdc) * 10_000)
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
      d?.chain === request.destChain && typeof d.address === "string" &&
      (d.chain === "Solana" ? d.address === request.destAddress : d.address.toLowerCase() === request.destAddress.toLowerCase()),
  );
  if (!approvedMatch) {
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
    policy.contractCashUsdc - policy.inFlightUsdc - request.amountUsdc < policy.minReserveUsdc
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

    if (verdict.approved) {
      const databaseUrl = process.env.DATABASE_URL;
      if (!databaseUrl) throw new MainnetPolicyUnavailable();
      // Reserve the budget and write the audit row in the same serializable
      // operation. Concurrent requests must never both count the same funds.
      const sql = neon(databaseUrl);
      try {
        const [rows] = await sql.transaction([
          sql`INSERT INTO treasury_routes (
            id, network, route_id, rail, source_chain, dest_chain, provider, asset,
            dest_address, amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
            settlement_status, source_tx_hash, dest_tx_hash, source_explorer_url,
            dest_explorer_url, is_controlled_test, confirmed_at
          )
          SELECT ${"tr_" + crypto.randomBytes(8).toString("hex")}, 'mainnet', ${routeId},
            ${params.rail}, 'Stellar', ${params.destChain}, ${params.provider}, 'USDC',
            ${params.destAddress}, ${params.amountUsdc.toFixed(7)}::numeric,
            ${params.estFeeUsdc.toFixed(7)}::numeric, ${verdict.feeBps}, 'Approved',
            ${verdict.policyResult}, ${params.destTxHash ? "confirmed" : "reported"},
            ${params.sourceTxHash || null}, ${params.destTxHash || null}, ${sourceExplorerUrl},
            ${destExplorerUrl}, ${Boolean(params.isControlledTest)},
            CASE WHEN ${Boolean(params.destTxHash)} THEN now() ELSE NULL END
          FROM policy_configs p
          WHERE p.network = 'mainnet' AND NOT p.paused
            AND p.daily_cap_usdc = ${policy.dailyCapUsdc}::numeric
            AND p.per_tx_cap_usdc = ${policy.perTxCapUsdc}::numeric
            AND p.max_fee_bps = ${policy.maxFeeBps}
            AND p.min_reserve_usdc = ${policy.minReserveUsdc}::numeric
            AND p.approved_destinations = ${JSON.stringify(policy.approvedDestinations)}::jsonb
            AND ${params.amountUsdc.toFixed(7)}::numeric + (
              SELECT COALESCE(SUM(amount_usdc), 0) FROM treasury_routes
              WHERE network = 'mainnet' AND policy_status = 'Approved'
                AND (settlement_status = 'reported' OR
                  (settlement_status = 'confirmed' AND confirmed_at >= now() - interval '24 hours'))
            ) <= p.daily_cap_usdc
            AND (NOT ${params.enforceReserve !== false} OR
              ${params.operatorCashUsdc.toFixed(7)}::numeric - ${params.amountUsdc.toFixed(7)}::numeric - (
                SELECT COALESCE(SUM(amount_usdc), 0) FROM treasury_routes
                WHERE network = 'mainnet' AND policy_status = 'Approved' AND settlement_status = 'reported'
              ) >= p.min_reserve_usdc)
          RETURNING id`,
        ], { isolationLevel: "Serializable" });
        if (rows.length !== 1) throw new MainnetPolicyUnavailable();
      } catch (cause) {
        if (cause instanceof MainnetPolicyUnavailable) throw cause;
        throw new MainnetPolicyUnavailable({ cause });
      }
      return { ...verdict, routeId };
    }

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
      settlementStatus: "blocked",
      sourceTxHash: params.sourceTxHash || null,
      destTxHash: params.destTxHash || null,
      sourceExplorerUrl,
      destExplorerUrl,
      isControlledTest: Boolean(params.isControlledTest),
      confirmedAt: null,
    });

    return { ...verdict, routeId };
  }

  return verdict;
}
