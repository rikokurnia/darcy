import crypto from "node:crypto";
import {
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Mppx, Store, stellar } from "@stellar/mpp/charge/server";
import { Challenge, Credential, Receipt } from "mppx";
import { STELLAR_NETWORKS, getDeployedContracts } from "./config";

// Hard micro-cap per single @stellar/mpp Mainnet charge ($0.05 USDC max)
export const MAX_STELLAR_MPP_CHARGE_USDC = 0.05;
export const DEFAULT_STELLAR_MPP_CHARGE_USDC = 0.01;

const mppStore = Store.memory();
const settledHashes = new Set<string>();

function getMppSecretKey(): string {
  const seed = process.env.MPP_SECRET_KEY || process.env.OPERATOR_API_SECRET;
  if (!seed) throw new Error("Mainnet MPP is unavailable.");
  return crypto.createHash("sha256").update(seed).digest("hex");
}

export function getMainnetMppRecipient(): string {
  const contracts = getDeployedContracts("mainnet");
  return (
    contracts.operatorAddress ||
    "GAH7A3VHPJJZEDPP2DRC5TSEZSPKMRNSEY6ANT7RVPWCMIWTP3EYEKDK"
  );
}

/**
 * Create a Stellar Mainnet `@stellar/mpp` charge server configured for official Circle Mainnet USDC.
 */
export function createMainnetStellarMppServer() {
  const cfg = STELLAR_NETWORKS.mainnet;
  return Mppx.create({
    secretKey: getMppSecretKey(),
    methods: [
      stellar.charge({
        recipient: getMainnetMppRecipient(),
        currency: cfg.usdcSac,
        network: "stellar:pubnet",
        rpcUrl: cfg.rpcUrl,
        store: mppStore,
      }),
    ],
  });
}

export function clampStellarMppAmount(requestedUsdc: number): string {
  const safe = Math.min(
    MAX_STELLAR_MPP_CHARGE_USDC,
    Math.max(
      0.001,
      Number.isFinite(requestedUsdc) ? requestedUsdc : DEFAULT_STELLAR_MPP_CHARGE_USDC,
    ),
  );
  return safe.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

export function isStellarMppPaymentRequest(req: Request): boolean {
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Payment ")) return true;
  const mode = (req.headers.get("x-darcy-payment-mode") || "").toLowerCase();
  return mode === "stellar-mpp" || mode === "mpp";
}

function publicKeyFromDidOrAddress(source?: string): string {
  if (!source) return "";
  if (source.startsWith("did:pkh:stellar:")) {
    const parts = source.split(":");
    return parts[parts.length - 1] || "";
  }
  return source;
}

/**
 * Verify a confirmed Stellar Mainnet SEP-41 Circle USDC transfer transaction on Soroban RPC
 * using `@stellar/stellar-sdk@17`-native Horizon/RPC transaction inspection.
 */
async function verifyMainnetUsdcTransferOnChain(params: {
  txHash: string;
  expectedRecipient: string;
  expectedMinStroops: bigint;
  expectedFrom?: string;
}): Promise<{ ok: boolean; reason?: string; from?: string; amountStroops?: bigint }> {
  const cfg = STELLAR_NETWORKS.mainnet;
  const server = new rpc.Server(cfg.rpcUrl);
  const txRes = await server.getTransaction(params.txHash);
  if (txRes.status !== "SUCCESS") {
    return { ok: false, reason: `Transaction status is ${txRes.status}` };
  }

  // Verify via Horizon operations/effects or Soroban diagnostic/contract events
  try {
    const res = await fetch(
      `${cfg.horizonUrl}/transactions/${encodeURIComponent(params.txHash)}/operations?limit=10`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (res.ok) {
      const data = await res.json();
      const ops: any[] = data?._embedded?.records || [];
      for (const op of ops) {
        if (
          op.type === "invoke_host_function" &&
          op.function === "HostFunctionTypeHostFunctionTypeInvokeContract"
        ) {
          const paramsArr: any[] = op.parameters || [];
          // SEP-41 transfer(from, to, amount) has contract, fn="transfer", from, to, amount
          const decodedVals = paramsArr.map((p) => {
            try {
              return scValToNative(xdr.ScVal.fromXDR(p.value, "base64"));
            } catch {
              return null;
            }
          });
          // Horizon includes [contractId, fnName, from, to, amount]
          if (
            decodedVals[0] === cfg.usdcSac &&
            decodedVals[1] === "transfer" &&
            typeof decodedVals[2] === "string" &&
            typeof decodedVals[3] === "string"
          ) {
            const fromAddr = decodedVals[2];
            const toAddr = decodedVals[3];
            const amt =
              typeof decodedVals[4] === "bigint"
                ? decodedVals[4]
                : BigInt(decodedVals[4] || 0);
            if (
              toAddr === params.expectedRecipient &&
              amt >= params.expectedMinStroops &&
              (!params.expectedFrom || fromAddr === params.expectedFrom)
            ) {
              return { ok: true, from: fromAddr, amountStroops: amt };
            }
          }
        }
        // Also support classic Stellar Mainnet USDC payment operations
        if (
          op.type === "payment" &&
          op.asset_code === cfg.usdcCode &&
          op.asset_issuer === cfg.usdcIssuer &&
          op.to === params.expectedRecipient
        ) {
          const amtStroops = BigInt(Math.round(Number(op.amount || 0) * 10_000_000));
          if (
            amtStroops >= params.expectedMinStroops &&
            (!params.expectedFrom || op.from === params.expectedFrom)
          ) {
            return { ok: true, from: op.from, amountStroops: amtStroops };
          }
        }
      }
    }
  } catch {
    // fall through to failure
  }

  return {
    ok: false,
    reason: "Confirmed transaction did not contain a matching Circle Mainnet USDC transfer to Darcy recipient.",
  };
}

/**
 * Full `@stellar/mpp` Mainnet charge flow (draft-stellar-charge-00 compatible):
 * - Without a Payment credential: returns standard RFC HTTP 402 `WWW-Authenticate: Payment ...`
 *   challenge generated directly by `@stellar/mpp/charge/server`.
 * - With an `Authorization: Payment ...` credential: verifies the HMAC challenge, checks
 *   Ed25519 source binding or broadcasts pull XDR, verifies Circle Mainnet USDC settlement
 *   on-chain, and returns a standard `Payment-Receipt` header.
 */
export async function verifyMainnetStellarMppCharge(
  request: Request,
  amountUsdc: number,
  description: string,
): Promise<
  | { status: 402; challenge: Response }
  | {
      status: 200;
      txHash: string;
      amountUsdc: number;
      withReceipt: (response: Response) => Response;
    }
> {
  const clampedStr = clampStellarMppAmount(amountUsdc);
  const requiredStroops = BigInt(Math.round(Number(clampedStr) * 10_000_000));
  const authHeader = request.headers.get("authorization") || "";

  // 1. Issue standard @stellar/mpp HTTP 402 Payment challenge when no credential is attached
  if (!authHeader.startsWith("Payment ")) {
    const mppx = createMainnetStellarMppServer();
    const result = await mppx.charge({
      amount: clampedStr,
      description,
    })(request);
    if (result.status === 402) {
      return { status: 402, challenge: result.challenge };
    }
  }

  // 2. Parse & verify official MPP Payment credential
  const credential = Credential.deserialize<any>(authHeader);
  const challenge = credential.challenge;
  const secretKey = getMppSecretKey();

  const challengeValid = Challenge.verify(challenge, { secretKey });
  if (!challengeValid) {
    const mppx = createMainnetStellarMppServer();
    const fresh = await mppx.charge({ amount: clampedStr, description })(
      new Request(request.url, { method: request.method }),
    );
    return { status: 402, challenge: fresh.status === 402 ? fresh.challenge : new Response("Invalid challenge", { status: 402 }) };
  }

  const recipient = getMainnetMppRecipient();
  const payload = credential.payload || {};
  const expectedFrom = publicKeyFromDidOrAddress(credential.source);
  let txHash = "";

  if (payload.type === "signedHash" && typeof payload.hash === "string") {
    txHash = payload.hash.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(txHash)) {
      return { status: 402, challenge: new Response("Invalid Stellar tx hash", { status: 402 }) };
    }
    if (settledHashes.has(txHash)) {
      return { status: 402, challenge: new Response("Payment hash replay rejected", { status: 402 }) };
    }
    if (!expectedFrom || typeof payload.sourceSignature !== "string") {
      return { status: 402, challenge: new Response("Missing authenticated MPP source", { status: 402 }) };
    }
    const msg = Buffer.from(`${challenge.id}:${txHash}`);
    const sigOk = Keypair.fromPublicKey(expectedFrom).verify(
      msg,
      Buffer.from(payload.sourceSignature, "hex"),
    );
    if (!sigOk) {
      return { status: 402, challenge: new Response("Invalid MPP source signature", { status: 402 }) };
    }
  } else if (payload.type === "transaction" && typeof payload.transaction === "string") {
    const cfg = STELLAR_NETWORKS.mainnet;
    const server = new rpc.Server(cfg.rpcUrl);
    const tx = TransactionBuilder.fromXDR(payload.transaction, cfg.networkPassphrase);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "ERROR") {
      return { status: 402, challenge: new Response("Stellar transaction rejected", { status: 402 }) };
    }
    txHash = sent.hash.toLowerCase();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const polled = await server.getTransaction(txHash);
      if (polled.status === "SUCCESS") break;
      if (polled.status === "FAILED") {
        return { status: 402, challenge: new Response("Stellar transaction failed on-chain", { status: 402 }) };
      }
    }
  } else {
    return { status: 402, challenge: new Response("Unsupported @stellar/mpp payload type", { status: 402 }) };
  }

  const verified = await verifyMainnetUsdcTransferOnChain({
    txHash,
    expectedRecipient: recipient,
    expectedMinStroops: requiredStroops,
    expectedFrom: expectedFrom || undefined,
  });

  if (!verified.ok) {
    return {
      status: 402,
      challenge: Response.json({ error: verified.reason }, { status: 402 }),
    };
  }

  settledHashes.add(txHash);

  const receipt = Receipt.from({
    method: "stellar",
    reference: txHash,
    status: "success",
    timestamp: new Date().toISOString(),
  });
  const receiptHeader = Receipt.serialize(receipt);

  return {
    status: 200,
    txHash,
    amountUsdc: Number(clampedStr),
    withReceipt: (response: Response) => {
      const headers = new Headers(response.headers);
      headers.set("Payment-Receipt", receiptHeader);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    },
  };
}
