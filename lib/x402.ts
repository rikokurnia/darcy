import crypto from "node:crypto";
import { privateKeyToAccount } from "viem/accounts";

export const BASE_MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const BASE_MAINNET_CHAIN_ID = 8453;

// Hard safety cap: never auto-sign an x402 payment above $0.05 USDC per single inference call
export const MAX_X402_MICRO_USDC = 50_000n;

export interface X402Accept {
  scheme: string;
  network: string;
  amount?: string;
  maxAmountRequired?: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds?: number;
  extra?: {
    name?: string;
    version?: string;
  };
}

export interface X402Challenge {
  x402Version: number;
  accepts: X402Accept[];
  resource?: Record<string, unknown>;
}

const TRANSFER_WITH_AUTHORIZATION_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

/**
 * Parse an HTTP 402 response from an x402-compatible upstream (such as BlockRun).
 * Supports both x402 v2 (`PAYMENT-REQUIRED` base64 header) and JSON body fallback.
 */
export function parseX402Challenge(
  paymentRequiredHeader: string | null,
  bodyText: string,
): X402Challenge | null {
  if (paymentRequiredHeader) {
    try {
      const decoded = Buffer.from(paymentRequiredHeader.trim(), "base64").toString("utf8");
      const parsed = JSON.parse(decoded);
      if (parsed && Array.isArray(parsed.accepts)) {
        return {
          x402Version: Number(parsed.x402Version || 2),
          accepts: parsed.accepts,
          resource: parsed.resource,
        };
      }
    } catch {
      // fall through to body parsing
    }
  }
  try {
    const parsed = JSON.parse(bodyText);
    if (parsed && Array.isArray(parsed.accepts)) {
      return {
        x402Version: Number(parsed.x402Version || 2),
        accepts: parsed.accepts,
        resource: parsed.resource,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Select a Base Mainnet exact-USDC payment option and validate against Darcy's micro-cap safety guard.
 */
export function selectSafeBaseUsdcOption(
  challenge: X402Challenge,
  maxMicroUsdc: bigint = MAX_X402_MICRO_USDC,
): { accept: X402Accept; amountMicroUsdc: bigint } | { error: string } {
  const accept = challenge.accepts.find((a) => {
    const net = (a.network || "").toLowerCase();
    const isBase = net === "eip155:8453" || net === "base" || net === "base-mainnet";
    const isExact = (a.scheme || "").toLowerCase() === "exact";
    const isUsdc = (a.asset || "").toLowerCase() === BASE_MAINNET_USDC.toLowerCase();
    return isBase && isExact && isUsdc;
  });

  if (!accept) {
    return { error: "Upstream 402 challenge did not offer Base Mainnet exact USDC settlement." };
  }

  const rawAmount = accept.amount ?? accept.maxAmountRequired;
  if (!rawAmount || !/^\d+$/.test(rawAmount)) {
    return { error: "Upstream 402 challenge did not specify a valid integer USDC amount." };
  }

  const amountMicroUsdc = BigInt(rawAmount);
  if (amountMicroUsdc <= 0n) {
    return { error: "Upstream 402 amount must be positive." };
  }
  if (amountMicroUsdc > maxMicroUsdc) {
    return {
      error: `Upstream x402 invoice (${(Number(amountMicroUsdc) / 1e6).toFixed(6)} USDC) exceeds Darcy micro-cap limit (${(Number(maxMicroUsdc) / 1e6).toFixed(6)} USDC).`,
    };
  }

  if (!/^0x[0-9a-fA-F]{40}$/.test(accept.payTo || "")) {
    return { error: "Upstream 402 payTo address is invalid." };
  }

  return { accept, amountMicroUsdc };
}

/**
 * Sign an EIP-3009 TransferWithAuthorization payment header for Base Mainnet USDC.
 */
export async function buildX402PaymentHeader(params: {
  challenge: X402Challenge;
  accept: X402Accept;
  amountMicroUsdc: bigint;
  privateKeyHex: string;
}): Promise<{
  headerName: "PAYMENT-SIGNATURE" | "X-PAYMENT";
  headerValue: string;
  payer: string;
  amountUsdc: number;
}> {
  const pk = (params.privateKeyHex.startsWith("0x")
    ? params.privateKeyHex
    : `0x${params.privateKeyHex}`) as `0x${string}`;
  const account = privateKeyToAccount(pk);

  const nowSec = Math.floor(Date.now() / 1000);
  const timeoutSec = Math.min(Math.max(Number(params.accept.maxTimeoutSeconds || 300), 60), 600);
  const validAfter = BigInt(Math.max(0, nowSec - 60));
  const validBefore = BigInt(nowSec + timeoutSec);
  const nonce = ("0x" + crypto.randomBytes(32).toString("hex")) as `0x${string}`;

  const signature = await account.signTypedData({
    domain: {
      name: params.accept.extra?.name || "USD Coin",
      version: params.accept.extra?.version || "2",
      chainId: BASE_MAINNET_CHAIN_ID,
      verifyingContract: BASE_MAINNET_USDC as `0x${string}`,
    },
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: "TransferWithAuthorization",
    message: {
      from: account.address,
      to: params.accept.payTo as `0x${string}`,
      value: params.amountMicroUsdc,
      validAfter,
      validBefore,
      nonce,
    },
  });

  const authorization = {
    from: account.address,
    to: params.accept.payTo,
    value: params.amountMicroUsdc.toString(),
    validAfter: validAfter.toString(),
    validBefore: validBefore.toString(),
    nonce,
  };

  const version = params.challenge.x402Version >= 2 ? 2 : 1;
  const payloadObj =
    version === 2
      ? {
          x402Version: 2,
          ...(params.challenge.resource ? { resource: params.challenge.resource } : {}),
          accepted: params.accept,
          payload: {
            signature,
            authorization,
          },
        }
      : {
          x402Version: 1,
          scheme: params.accept.scheme,
          network: params.accept.network,
          payload: {
            signature,
            authorization,
          },
        };

  return {
    headerName: version === 2 ? "PAYMENT-SIGNATURE" : "X-PAYMENT",
    headerValue: Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64"),
    payer: account.address,
    amountUsdc: Number(params.amountMicroUsdc) / 1e6,
  };
}

/**
 * Call an x402-enabled OpenAI-compatible upstream endpoint.
 * If the upstream returns HTTP 402 and a relayer key is configured, signs a micro-capped
 * EIP-3009 Base Mainnet USDC authorization and retries once automatically.
 */
export async function fetchWithBaseX402(params: {
  url: string;
  payload: Record<string, unknown>;
  privateKeyHex?: string;
  maxMicroUsdc?: bigint;
  authorizePayment?: (amountMicroUsdc: bigint) => Promise<boolean>;
  timeoutMs?: number;
}): Promise<{
  response: Response;
  x402PaidUsdc: number;
  x402TxHash?: string;
  x402Error?: string;
}> {
  const timeoutMs = params.timeoutMs ?? 45_000;
  const baseHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Darcy-MPP-Gateway/1.2",
  };

  const initial = await fetch(params.url, {
    method: "POST",
    headers: baseHeaders,
    body: JSON.stringify(params.payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (initial.status !== 402) {
    return { response: initial, x402PaidUsdc: 0 };
  }

  if (!params.privateKeyHex) {
    return {
      response: initial,
      x402PaidUsdc: 0,
      x402Error: "Mainnet x402 relayer wallet is not configured on this server.",
    };
  }

  const bodyText = await initial.text();
  const challenge = parseX402Challenge(
    initial.headers.get("payment-required") || initial.headers.get("x-payment-required"),
    bodyText,
  );
  if (!challenge) {
    return {
      response: new Response(bodyText, { status: 402, headers: initial.headers }),
      x402PaidUsdc: 0,
      x402Error: "Could not parse upstream x402 payment challenge.",
    };
  }

  const selected = selectSafeBaseUsdcOption(
    challenge,
    params.maxMicroUsdc ?? MAX_X402_MICRO_USDC,
  );
  if ("error" in selected) {
    return {
      response: new Response(bodyText, { status: 402, headers: initial.headers }),
      x402PaidUsdc: 0,
      x402Error: selected.error,
    };
  }

  if (params.authorizePayment && !(await params.authorizePayment(selected.amountMicroUsdc))) {
    return {
      response: new Response(bodyText, { status: 402, headers: initial.headers }),
      x402PaidUsdc: 0,
      x402Error: "The invoice exceeds the session's available spending cap.",
    };
  }

  const signed = await buildX402PaymentHeader({
    challenge,
    accept: selected.accept,
    amountMicroUsdc: selected.amountMicroUsdc,
    privateKeyHex: params.privateKeyHex,
  });

  const retry = await fetch(params.url, {
    method: "POST",
    headers: {
      ...baseHeaders,
      [signed.headerName]: signed.headerValue,
    },
    body: JSON.stringify(params.payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  let x402TxHash: string | undefined;
  if (retry.ok) {
    const payResp = retry.headers.get("payment-response") || retry.headers.get("x-payment-response");
    if (payResp) {
      try {
        const parsed = JSON.parse(Buffer.from(payResp.trim(), "base64").toString("utf8"));
        if (typeof parsed?.transaction === "string" && parsed.transaction.startsWith("0x")) {
          x402TxHash = parsed.transaction;
        }
      } catch {
        // ignore header decode errors
      }
    }
  }

  return {
    response: retry,
    x402PaidUsdc: retry.ok ? signed.amountUsdc : 0,
    x402TxHash,
  };
}
