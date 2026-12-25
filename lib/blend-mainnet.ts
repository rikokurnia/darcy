import {
  Address,
  Asset,
  Contract,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { and, eq } from "drizzle-orm";
import { getDb, vaultEvents } from "../db";
import { STELLAR_NETWORKS } from "./config";
import { parseBlendRates } from "./blend-markets";

// Official Blend V2 Mainnet Fixed Pool (live USDC supply support, no minimum deposit)
export const BLEND_MAINNET_POOL_ID = STELLAR_NETWORKS.mainnet.blendPool;
export const BLEND_MAINNET_POOL_NAME = "Blend V2 Fixed Pool";
const BLEND_MAINNET_DEFILLAMA_ID = "ecf788e3-d2ef-4fdd-9ece-8a2d96226ddf";

// Blend V2 RequestType discriminants
export const BLEND_REQUEST_SUPPLY = 0;
export const BLEND_REQUEST_WITHDRAW = 1;

const B_RATE_SCALE = 1_000_000_000_000n; // 1e12 fixed-point b_rate
const STROOPS_PER_USDC = 10_000_000n;

function stroopsToUsdc(stroops: bigint): number {
  return Number(stroops) / 10_000_000;
}

function usdcToStroops(usdc: number): bigint {
  return BigInt(Math.round(usdc * 10_000_000));
}

export function bTokensToUsdc(bTokens: bigint, bRate: bigint): number {
  if (bTokens <= 0n || bRate <= 0n) return 0;
  const underlyingStroops = (bTokens * bRate) / B_RATE_SCALE;
  return stroopsToUsdc(underlyingStroops);
}

export function blendReserveMetrics(data: { b_supply: bigint; b_rate: bigint; d_supply: bigint; d_rate: bigint }) {
  const supplied = (data.b_supply * data.b_rate) / B_RATE_SCALE;
  // Blend rounds debt up in underlying units.
  const borrowed = (data.d_supply * data.d_rate + B_RATE_SCALE - 1n) / B_RATE_SCALE;
  return {
    suppliedUsdc: stroopsToUsdc(supplied),
    borrowedUsdc: stroopsToUsdc(borrowed),
    utilizationPercent: supplied > 0n ? 100 * Number(borrowed) / Number(supplied) : 0,
  };
}

let cachedApy: { apy: number; expiresAt: number } | null = null;

async function fetchBlendFixedPoolApy(): Promise<number> {
  if (cachedApy && Date.now() < cachedApy.expiresAt) {
    return cachedApy.apy;
  }
  try {
    const res = await fetch("https://yields.llama.fi/pools", {
      signal: AbortSignal.timeout(8_000),
      next: { revalidate: 300 },
    });
    if (!res.ok) return cachedApy?.apy ?? 0;
    const feed = await res.json();
    const rates = parseBlendRates(feed);
    const fixed = rates.find((r) => r.id === BLEND_MAINNET_DEFILLAMA_ID);
    if (fixed) {
      cachedApy = { apy: fixed.apy, expiresAt: Date.now() + 5 * 60_000 };
      return fixed.apy;
    }
  } catch {
    // ignore upstream fetch blip
  }
  return cachedApy?.apy ?? 0;
}

async function simulateBlendRead<T = any>(
  method: string,
  args: xdr.ScVal[],
  sourcePub?: string,
): Promise<T | null> {
  try {
    const cfg = STELLAR_NETWORKS.mainnet;
    const server = new rpc.Server(cfg.rpcUrl);
    const caller =
      sourcePub ||
      process.env.NEXT_PUBLIC_MAINNET_OPERATOR_STELLAR_ADDRESS ||
      "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const sourceAcc = await server.getAccount(caller);
    const contract = new Contract(BLEND_MAINNET_POOL_ID);
    const tx = new TransactionBuilder(sourceAcc, {
      fee: "100",
      networkPassphrase: cfg.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(30)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationSuccess(sim) && sim.result?.retval) {
      return scValToNative(sim.result.retval) as T;
    }
    return null;
  } catch {
    return null;
  }
}

function readMapValue(mapLike: any, index: number): bigint {
  if (!mapLike) return 0n;
  if (mapLike instanceof Map) {
    const v = mapLike.get(index) ?? mapLike.get(BigInt(index)) ?? mapLike.get(String(index));
    return typeof v === "bigint" ? v : v ? BigInt(v) : 0n;
  }
  if (typeof mapLike === "object") {
    const v = mapLike[index] ?? mapLike[String(index)];
    return typeof v === "bigint" ? v : v ? BigInt(v) : 0n;
  }
  return 0n;
}

async function readNetMainnetDeposits(walletAddress: string): Promise<number | null> {
  if (!process.env.DATABASE_URL) return null;
  try {
    const db = getDb();
    const rows = await db
      .select({
        eventType: vaultEvents.eventType,
        amountUsdc: vaultEvents.amountUsdc,
        status: vaultEvents.status,
      })
      .from(vaultEvents)
      .where(
        and(
          eq(vaultEvents.network, "mainnet"),
          eq(vaultEvents.walletAddress, walletAddress),
        ),
      );
    let net = 0;
    for (const r of rows) {
      if (r.status !== "confirmed") continue;
      const amt = Number(r.amountUsdc || 0);
      if (r.eventType === "deposit") net += amt;
      else if (r.eventType === "withdraw") net -= amt;
    }
    return Math.max(0, net);
  } catch {
    return null;
  }
}

/**
 * Read live official Blend V2 Mainnet Fixed Pool reserve state & optional wallet position.
 * Returns the exact same shape expected by Vault and Treasury endpoints.
 */
export async function readBlendMainnetVaultState(walletAddress?: string) {
  const cfg = STELLAR_NETWORKS.mainnet;
  const operatorAddr = process.env.NEXT_PUBLIC_MAINNET_OPERATOR_STELLAR_ADDRESS || "";

  const [reserve, userPositions, operatorPositions, liveApyPercent, netUserDeposits] =
    await Promise.all([
      simulateBlendRead<{ config: { index: number }; data: Parameters<typeof blendReserveMetrics>[0] }>("get_reserve", [new Address(cfg.usdcSac).toScVal()]),
      walletAddress
        ? simulateBlendRead<any>("get_positions", [new Address(walletAddress).toScVal()])
        : Promise.resolve(null),
      operatorAddr
        ? simulateBlendRead<any>("get_positions", [new Address(operatorAddr).toScVal()])
        : Promise.resolve(null),
      fetchBlendFixedPoolApy(),
      walletAddress ? readNetMainnetDeposits(walletAddress) : Promise.resolve(null),
    ]);

  if (!reserve?.data || !reserve?.config) {
    return null;
  }

  const usdcIndex = Number(reserve.config.index ?? 1);
  const bRate = reserve.data.b_rate;
  const blendReserve = blendReserveMetrics(reserve.data);

  const opSupplyBTokens =
    readMapValue(operatorPositions?.supply, usdcIndex) +
    readMapValue(operatorPositions?.collateral, usdcIndex);
  const opValueUsdc = bTokensToUsdc(opSupplyBTokens, bRate);
  const opPrincipalBaseline = Math.min(opValueUsdc, stroopsToUsdc(opSupplyBTokens));
  const opYieldAccrued = Math.max(0, opValueUsdc - opPrincipalBaseline);

  let userPosition: {
    principal: number;
    shares: number;
    redeemable: number | null;
    yieldUsed: number;
    claimableRefund: number;
    availableYield: number | null;
  } | null = null;

  if (walletAddress && userPositions) {
    const supplyBTokens =
      readMapValue(userPositions.supply, usdcIndex) +
      readMapValue(userPositions.collateral, usdcIndex);
    const liveValueUsdc = bTokensToUsdc(supplyBTokens, bRate);
    // If user deposited through Darcy, separate deposited principal from accrued Blend yield;
    // otherwise show full redeemable value as principal with live Blend yield accruing continuously.
    const principalBaseline =
      netUserDeposits !== null && netUserDeposits > 0
        ? Math.min(liveValueUsdc, netUserDeposits)
        : liveValueUsdc;
    const accruedYield = Math.max(0, liveValueUsdc - principalBaseline);

    userPosition = {
      principal: principalBaseline,
      shares: stroopsToUsdc(supplyBTokens),
      redeemable: liveValueUsdc,
      yieldUsed: 0,
      claimableRefund: 0,
      availableYield: accruedYield,
    };
  }

  return {
    vaultContractId: BLEND_MAINNET_POOL_ID,
    poolName: BLEND_MAINNET_POOL_NAME,
    usdcReserveIndex: usdcIndex,
    bRate: Number(bRate) / Number(B_RATE_SCALE),
    apyBps: Math.round(liveApyPercent * 100),
    apyPercent: liveApyPercent,
    blendReserve,
    userPool: null,
    operatorPool: {
      totalPrincipal: opValueUsdc,
      totalShares: stroopsToUsdc(opSupplyBTokens),
      totalYieldAccrued: opYieldAccrued,
      totalYieldAvailable: opYieldAccrued,
    },
    userPosition,
  };
}

/**
 * Build a Soroban Blend V2 Request ScVal struct:
 *   struct Request { address: Address, amount: i128, request_type: u32 }
 */
export function buildBlendRequestScVal(
  assetContractId: string,
  amountStroops: bigint,
  requestType: 0 | 1,
): xdr.ScVal {
  // Soroban struct maps MUST have keys sorted alphabetically: address, amount, request_type
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("address"),
      val: new Address(assetContractId).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("amount"),
      val: nativeToScVal(amountStroops, { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("request_type"),
      val: nativeToScVal(requestType, { type: "u32" }),
    }),
  ]);
}

/**
 * Prepare an unsigned Stellar Mainnet transaction XDR for direct Freighter / Varial
 * signing against the official Blend V2 Mainnet Fixed Pool.
 */
export async function prepareBlendMainnetTxXdr(params: {
  walletAddress: string;
  action: "deposit" | "withdraw" | "withdraw_refund" | "redeposit_refund" | "trustline";
  amountUsdc?: number;
}) {
  const cfg = STELLAR_NETWORKS.mainnet;
  const server = new rpc.Server(cfg.rpcUrl);
  const sourceAcc = await server.getAccount(params.walletAddress);

  if (params.action === "trustline") {
    const circleUsdc = new Asset(cfg.usdcCode, cfg.usdcIssuer);
    const tx = new TransactionBuilder(sourceAcc, {
      fee: "100000",
      networkPassphrase: cfg.networkPassphrase,
    })
      .addOperation(Operation.changeTrust({ asset: circleUsdc }))
      .setTimeout(180)
      .build();
    return { xdr: tx.toXDR(), networkPassphrase: cfg.networkPassphrase };
  }

  if (params.action !== "deposit" && params.action !== "withdraw") {
    throw new Error("Blend V2 Mainnet pools settle principal and yield directly on withdrawal.");
  }

  const amtStroops = usdcToStroops(params.amountUsdc || 0);
  if (amtStroops <= 0n) {
    throw new Error("Enter a positive Circle Mainnet USDC amount.");
  }

  const reqType = params.action === "deposit" ? BLEND_REQUEST_SUPPLY : BLEND_REQUEST_WITHDRAW;
  const reqVec = xdr.ScVal.scvVec([
    buildBlendRequestScVal(cfg.usdcSac, amtStroops, reqType),
  ]);
  const ownerVal = new Address(params.walletAddress).toScVal();
  const contract = new Contract(BLEND_MAINNET_POOL_ID);

  const rawTx = new TransactionBuilder(sourceAcc, {
    fee: "200000",
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(contract.call("submit", ownerVal, ownerVal, ownerVal, reqVec))
    .setTimeout(180)
    .build();

  const prepared = await server.prepareTransaction(rawTx);
  return { xdr: prepared.toXDR(), networkPassphrase: cfg.networkPassphrase };
}
