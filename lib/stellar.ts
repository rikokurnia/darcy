import crypto from "node:crypto";
import {
  Address,
  Asset,
  Contract,
  Horizon,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import {
  getDeployedContracts,
  getStellarConfig,
  type NetworkMode,
} from "./config";
import {
  prepareBlendMainnetTxXdr,
  readBlendMainnetVaultState,
} from "./blend-mainnet";
import { readMainnetPolicyState } from "./policy-engine";
import { redemptionValue, sharesForWithdrawal, type VaultPool } from "./vault-shares";
import { voucherPayload } from "./wallet/voucher-payload";

const STROOPS_PER_USDC = 10_000_000n;

export function stroopsToUsdc(stroops: bigint | number | string): number {
  const b = typeof stroops === "bigint" ? stroops : BigInt(stroops);
  return Number(b) / 10_000_000;
}

export function usdcToStroops(usdc: number | string): bigint {
  const n = typeof usdc === "string" ? Number(usdc) : usdc;
  if (!Number.isFinite(n) || n < 0) throw new Error("Invalid USDC amount");
  return BigInt(Math.round(n * 10_000_000));
}

export function getRpcServer(network: NetworkMode = "testnet") {
  return new rpc.Server(getStellarConfig(network).rpcUrl);
}

export function getHorizonServer(network: NetworkMode = "testnet") {
  return new Horizon.Server(getStellarConfig(network).horizonUrl);
}

/**
 * Builds the exact 76-byte Ed25519 voucher payload verified by `darcy-channel` on-chain:
 * b"DARCY_MPP_V1" (12) || channel_id (32) || cumulative_spent_i128_be (16) || nonce_u64_be (8) || timestamp_u64_be (8)
 */
export function buildVoucherPayload(
  channelIdHex: string,
  cumulativeSpentStroops: bigint,
  nonce: bigint,
  timestampSec: bigint,
): Buffer {
  return Buffer.from(voucherPayload(channelIdHex, cumulativeSpentStroops, nonce, timestampSec));
}

export function signVoucherEd25519(
  secretKeySeedOrStellarSecret: string,
  channelIdHex: string,
  cumulativeSpentStroops: bigint,
  nonce: bigint,
  timestampSec: bigint,
): { pubkeyHex: string; signatureHex: string; payloadHex: string } {
  const kp = Keypair.fromSecret(secretKeySeedOrStellarSecret);
  const payload = buildVoucherPayload(channelIdHex, cumulativeSpentStroops, nonce, timestampSec);
  const sig = kp.sign(payload);
  return {
    pubkeyHex: Buffer.from(kp.rawPublicKey()).toString("hex"),
    signatureHex: Buffer.from(sig).toString("hex"),
    payloadHex: payload.toString("hex"),
  };
}

export function verifyVoucherEd25519(
  pubkeyHex: string,
  channelIdHex: string,
  cumulativeSpentStroops: bigint,
  nonce: bigint,
  timestampSec: bigint,
  signatureHex: string,
): boolean {
  try {
    const rawPub = Buffer.from(pubkeyHex.replace(/^0x/, ""), "hex");
    const sig = Buffer.from(signatureHex.replace(/^0x/, ""), "hex");
    if (rawPub.length !== 32 || sig.length !== 64) return false;
    if (sig.every((b) => b === 0)) return false;

    const gAddress = StrKey.encodeEd25519PublicKey(rawPub);
    const kp = Keypair.fromPublicKey(gAddress);
    const payload = buildVoucherPayload(channelIdHex, cumulativeSpentStroops, nonce, timestampSec);
    return kp.verify(payload, sig);
  } catch {
    return false;
  }
}

export async function getWalletCircleUsdcBalance(
  stellarAddress: string,
  network: NetworkMode = "testnet",
): Promise<{
  usdc: number;
  hasTrustline: boolean;
  exists: boolean;
}> {
  try {
    const cfg = getStellarConfig(network);
    const horizon = getHorizonServer(network);
    const acc = await horizon.loadAccount(stellarAddress);
    const usdcBal = acc.balances.find(
      (b: any) =>
        b.asset_type !== "native" &&
        b.asset_code === cfg.usdcCode &&
        b.asset_issuer === cfg.usdcIssuer,
    ) as any;
    return {
      usdc: usdcBal ? Number(usdcBal.balance) : 0,
      hasTrustline: Boolean(usdcBal),
      exists: true,
    };
  } catch {
    return { usdc: 0, hasTrustline: false, exists: false };
  }
}

export async function simulateReadContract<T = any>(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
  network: NetworkMode = "testnet",
): Promise<T | null> {
  if (!contractId) return null;
  try {
    const cfg = getStellarConfig(network);
    const contracts = getDeployedContracts(network);
    const server = getRpcServer(network);
    const sourcePub =
      contracts.operatorAddress ||
      (network === "mainnet"
        ? "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
        : "GCRU35NCCGPOLDNEKTFDCAUFYL6B4E5WHBHFZNP5SHPMH7N77PL7CT3X");
    const sourceAcc = await server.getAccount(sourcePub);
    const contract = new Contract(contractId);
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

export async function readOnChainVaultState(
  walletAddress?: string,
  network: NetworkMode = "testnet",
) {
  const { vaultContractId } = getDeployedContracts(network);
  if (!vaultContractId) {
    if (network === "mainnet") {
      return readBlendMainnetVaultState(walletAddress);
    }
    return null;
  }

  const [userPool, operatorPool, apyBps, userPos, userYield] = await Promise.all([
    simulateReadContract(vaultContractId, "get_pool_state", [
      nativeToScVal(0, { type: "u32" }),
    ], network),
    simulateReadContract(vaultContractId, "get_pool_state", [
      nativeToScVal(1, { type: "u32" }),
    ], network),
    simulateReadContract<number>(vaultContractId, "get_apy_bps", [], network),
    walletAddress
      ? simulateReadContract(
          vaultContractId,
          "get_user_position",
          [new Address(walletAddress).toScVal()],
          network,
        )
      : Promise.resolve(null),
    walletAddress
      ? simulateReadContract<bigint>(
          vaultContractId,
          "get_user_available_yield",
          [new Address(walletAddress).toScVal()],
          network,
        )
      : Promise.resolve(0n),
  ]);

  return {
    vaultContractId,
    apyBps: Number(apyBps ?? 0),
    apyPercent: Number(apyBps ?? 0) / 100,
    userPool: userPool
      ? {
          totalPrincipal: stroopsToUsdc(userPool.total_principal ?? 0n),
          totalShares: stroopsToUsdc(userPool.total_shares ?? 0n),
          totalYieldAccrued: stroopsToUsdc(userPool.total_yield_accrued ?? 0n),
          totalYieldAvailable: stroopsToUsdc(userPool.total_yield_available ?? 0n),
        }
      : null,
    operatorPool: operatorPool
      ? {
          totalPrincipal: stroopsToUsdc(operatorPool.total_principal ?? 0n),
          totalShares: stroopsToUsdc(operatorPool.total_shares ?? 0n),
          totalYieldAccrued: stroopsToUsdc(operatorPool.total_yield_accrued ?? 0n),
          totalYieldAvailable: stroopsToUsdc(operatorPool.total_yield_available ?? 0n),
        }
      : null,
    userPosition: userPos
      ? {
          principal: stroopsToUsdc(userPos.principal ?? 0n),
          shares: stroopsToUsdc(userPos.shares ?? 0n),
          redeemable: userPool && userPos.shares <= userPool.total_shares
            ? stroopsToUsdc(redemptionValue(userPos.shares, userPool))
            : null,
          yieldUsed: stroopsToUsdc(userPos.yield_used ?? 0n),
          claimableRefund: stroopsToUsdc(userPos.claimable_refund ?? 0n),
          availableYield: userYield === null ? null : stroopsToUsdc(userYield),
        }
      : null,
  };
}

export async function readOnChainPolicyState(network: NetworkMode = "testnet") {
  const { policyContractId, operatorAddress } = getDeployedContracts(network);
  if (!policyContractId) {
    if (network === "mainnet") {
      const opBal = operatorAddress
        ? await getWalletCircleUsdcBalance(operatorAddress, "mainnet")
        : { usdc: 0, hasTrustline: false, exists: false };
      return readMainnetPolicyState(opBal.usdc);
    }
    return null;
  }
  const cfgNet = getStellarConfig(network);

  const [cfg, contractUsdc] = await Promise.all([
    simulateReadContract(policyContractId, "get_policy", [], network),
    simulateReadContract<bigint>(
      cfgNet.usdcSac,
      "balance",
      [new Address(policyContractId).toScVal()],
      network,
    ),
  ]);

  if (!cfg) return null;
  return {
    policyContractId,
    owner: String(cfg.owner),
    agent: String(cfg.agent),
    dailyCapUsdc: stroopsToUsdc(cfg.daily_cap ?? 0n),
    perTxCapUsdc: stroopsToUsdc(cfg.per_tx_cap ?? 0n),
    maxFeeBps: Number(cfg.max_fee_bps ?? 0),
    maxFeePercent: Number(cfg.max_fee_bps ?? 0) / 100,
    minReserveUsdc: stroopsToUsdc(cfg.min_reserve_usdc ?? 0n),
    paused: Boolean(cfg.paused),
    spent24hUsdc: stroopsToUsdc(cfg.spent_24h ?? 0n),
    inFlightUsdc: stroopsToUsdc(cfg.in_flight_total ?? 0n),
    contractCashUsdc: stroopsToUsdc(contractUsdc ?? 0n),
  };
}

export async function prepareVaultTransactionXdr(params: {
  walletAddress: string;
  action: "deposit" | "withdraw" | "withdraw_refund" | "redeposit_refund" | "trustline";
  amountUsdc?: number;
  network?: NetworkMode;
}) {
  const network = params.network || "testnet";
  const cfg = getStellarConfig(network);
  const { vaultContractId } = getDeployedContracts(network);
  if (!vaultContractId && network === "mainnet") {
    return prepareBlendMainnetTxXdr({
      walletAddress: params.walletAddress,
      action: params.action,
      amountUsdc: params.amountUsdc,
    });
  }
  const server = getRpcServer(network);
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

  if (!vaultContractId) {
    throw new Error(`Darcy Vault contract is not deployed on ${cfg.label} yet`);
  }

  const contract = new Contract(vaultContractId);
  const ownerVal = new Address(params.walletAddress).toScVal();
  const userPoolVal = nativeToScVal(0, { type: "u32" });

  let op: xdr.Operation;
  if (params.action === "deposit") {
    const amt = usdcToStroops(params.amountUsdc || 0);
    op = contract.call("deposit", ownerVal, userPoolVal, nativeToScVal(amt, { type: "i128" }));
  } else if (params.action === "withdraw") {
    const [pool, position] = await Promise.all([
      simulateReadContract<VaultPool>(vaultContractId, "get_pool_state", [userPoolVal], network),
      simulateReadContract<{ shares: bigint }>(vaultContractId, "get_user_position", [ownerVal], network),
    ]);
    if (!pool || !position) throw new Error("Could not verify the current share price. Refresh and retry.");
    const shares = sharesForWithdrawal(usdcToStroops(params.amountUsdc || 0), position.shares, pool);
    op = contract.call("withdraw", ownerVal, userPoolVal, nativeToScVal(shares, { type: "i128" }));
  } else if (params.action === "withdraw_refund") {
    const amt = usdcToStroops(params.amountUsdc || 0);
    op = contract.call("withdraw_refund", ownerVal, nativeToScVal(amt, { type: "i128" }));
  } else {
    op = contract.call("redeposit_refund", ownerVal);
  }

  const rawTx = new TransactionBuilder(sourceAcc, {
    fee: "100000",
    networkPassphrase: cfg.networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(180)
    .build();

  const prepared = await server.prepareTransaction(rawTx);
  return { xdr: prepared.toXDR(), networkPassphrase: cfg.networkPassphrase };
}

export function hashApiToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export { STROOPS_PER_USDC };
