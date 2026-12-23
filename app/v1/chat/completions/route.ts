import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql, and, eq, isNull, lt } from "drizzle-orm";
import { getDb, apiCredentials, receipts, sessions, vouchers } from "../../../../db";
import { getCatalog } from "../../../../lib/providers";
import {
  hashApiToken,
  readOnChainPolicyState,
  readOnChainVaultState,
  usdcToStroops,
  verifyVoucherEd25519,
} from "../../../../lib/stellar";
import { resolveModelBrand } from "../../../../lib/model-logos";
import { parseNetwork, stellarTxUrl } from "../../../../lib/config";
import { MainnetPolicyUnavailable } from "../../../../lib/policy-engine";
import { fetchWithBaseX402, MAX_X402_MICRO_USDC } from "../../../../lib/x402";
import {
  DEFAULT_STELLAR_MPP_CHARGE_USDC,
  isStellarMppPaymentRequest,
  verifyMainnetStellarMppCharge,
} from "../../../../lib/stellar-mpp";

export const dynamic = "force-dynamic";

// Verified keyless free open-weight models on BlockRun used for real live SSE inference
// when a paid upstream provider requires mainnet x402 settlement on testnet.
const VERIFIED_LIVE_FREE_MODELS = [
  "nvidia/nemotron-3.5-lightning",
  "nvidia/nemotron-3-super-120b",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
  "nvidia/nemotron-3.5-bolt",
  "nvidia/minimax-m3.1-flash",
  "poolside/laguna-xs-2.1",
  "stepfun/step-5-preview",
];

function pickUpstreamFreeModel(requestedModel: string): string {
  if (VERIFIED_LIVE_FREE_MODELS.includes(requestedModel)) {
    return requestedModel;
  }
  return VERIFIED_LIVE_FREE_MODELS[0];
}

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const rawToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    const operatorSecret = process.env.OPERATOR_API_SECRET;
    const operatorHeader = req.headers.get("x-darcy-operator-token") || "";
    const hasOperatorApproval = Boolean(operatorSecret &&
      Buffer.byteLength(operatorHeader) === Buffer.byteLength(operatorSecret) &&
      crypto.timingSafeEqual(Buffer.from(operatorHeader), Buffer.from(operatorSecret)));
    const body = await req.json();
    const requestedModel: string = body?.model || "nvidia/nemotron-3.5-lightning";
    const messages = Array.isArray(body?.messages) ? body.messages : null;
    const streamRequested = Boolean(body?.stream);
    const preferredProvider: string =
      body?.provider || req.headers.get("x-darcy-provider") || "auto";
    const preferredChain: string =
      body?.chain || req.headers.get("x-darcy-chain") || "auto";

    if (!messages || messages.length === 0) {
      return NextResponse.json(
        { error: { message: "messages array is required", type: "invalid_request_error" } },
        { status: 400 },
      );
    }

    const db = getDb();
    let cred: any = null;
    let mppSettlement: {
      txHash: string;
      amountUsdc: number;
      withReceipt: (res: Response) => Response;
    } | null = null;

    if (rawToken) {
      const tokenHash = hashApiToken(rawToken);
      const [found] = await db
        .select()
        .from(apiCredentials)
        .where(and(eq(apiCredentials.tokenHash, tokenHash), isNull(apiCredentials.revokedAt)))
        .limit(1);
      if (!found) {
        return NextResponse.json(
          { error: { message: "Invalid or revoked Darcy session credential", type: "auth_error" } },
          { status: 401 },
        );
      }
      if (Date.now() > found.expiresAt.getTime()) {
        return NextResponse.json(
          { error: { message: "Session credential expired", type: "auth_error" } },
          { status: 401 },
        );
      }
      const allowed = Array.isArray(found.allowedModels) ? (found.allowedModels as string[]) : [];
      if (allowed.length > 0 && !allowed.includes(requestedModel) && !allowed.includes("*")) {
        return NextResponse.json(
          {
            error: {
              message: `Model ${requestedModel} is not permitted by this scoped credential`,
              type: "permission_error",
            },
          },
          { status: 403 },
        );
      }
      cred = found;
    } else if (isStellarMppPaymentRequest(req)) {
      if (!hasOperatorApproval) {
        return NextResponse.json({ error: {
          message: "Mainnet payment access is restricted to the operator pilot.",
          type: "permission_error",
        } }, { status: 403 });
      }
      const policy = await readOnChainPolicyState("mainnet");
      if (!policy) throw new MainnetPolicyUnavailable();
      if (policy.paused) {
        return NextResponse.json({ error: { message: "Mainnet spending is paused.", type: "policy_paused" } }, { status: 422 });
      }
      // Direct @stellar/mpp Mainnet payment flow (HTTP 402 Payment challenge + SEP-41 Circle USDC settlement)
      const chargeAmount = Number(
        req.headers.get("x-darcy-mpp-amount") || DEFAULT_STELLAR_MPP_CHARGE_USDC,
      );
      const mppResult = await verifyMainnetStellarMppCharge(
        req,
        chargeAmount,
        `Darcy Mainnet inference (${requestedModel})`,
      );
      if (mppResult.status === 402) {
        return mppResult.challenge;
      }
      mppSettlement = {
        txHash: mppResult.txHash,
        amountUsdc: mppResult.amountUsdc,
        withReceipt: mppResult.withReceipt,
      };
      cred = {
        id: null,
        network: "mainnet",
        walletAddress:
          req.headers.get("x-darcy-wallet") ||
          process.env.NEXT_PUBLIC_MAINNET_OPERATOR_STELLAR_ADDRESS ||
          "GAH7A3VHPJJZEDPP2DRC5TSEZSPKMRNSEY6ANT7RVPWCMIWTP3EYEKDK",
        label: "Stellar MPP Mainnet",
        clientType: "Agents",
        sessionCapUsdc: mppResult.amountUsdc.toFixed(7),
        spentUsdc: "0",
        spendYieldOnly: false,
      };
    } else {
      return NextResponse.json(
        {
          error: {
            message:
              "Missing Authorization: Bearer <DARCY_SESSION_TOKEN> or @stellar/mpp Payment credential. Issue a token at /models -> API Setup or send X-Darcy-Payment-Mode: stellar-mpp.",
            type: "auth_error",
          },
        },
        { status: 401 },
      );
    }

    // 1. Live route selection from real-time provider catalog (0% inference markup)
    const catalog = await getCatalog(false);
    const exactModel = catalog.models.find(
        (m) =>
          m.id === requestedModel ||
          m.routes.some((r) => r.providerModelId === requestedModel),
      );
    const matchedModel = exactModel ?? catalog.models[0];

    let eligibleRoutes = matchedModel ? [...matchedModel.routes] : [];
    if (preferredProvider !== "auto") {
      const filtered = eligibleRoutes.filter(
        (r) => r.provider.toLowerCase() === preferredProvider.toLowerCase(),
      );
      if (filtered.length > 0) eligibleRoutes = filtered;
    }
    if (preferredChain !== "auto") {
      const filtered = eligibleRoutes.filter(
        (r) => r.chain.toLowerCase() === preferredChain.toLowerCase(),
      );
      if (filtered.length > 0) eligibleRoutes = filtered;
    }

    const credNetwork = parseNetwork(cred.network);
    if (credNetwork === "mainnet" && !exactModel) {
      return NextResponse.json({ error: { message: "Model unavailable on Mainnet.", type: "model_not_found" } }, { status: 404 });
    }

    // 2. Policy-linked pre-output auto-failover check against live darcy-policy
    const policy = await readOnChainPolicyState(credNetwork);
    let failoverFrom: string | null = null;
    let selectedRoute = eligibleRoutes[0] || {
      provider: "BlockRun" as const,
      chain: "Base" as const,
      providerModelId: pickUpstreamFreeModel(requestedModel),
      inputPerMillion: 0,
      outputPerMillion: 0,
      estTotal1kIn1kOut: 0,
      isFreeUpstream: true,
      paymentMethod: "Keyless Open-Weight (0 USDC)",
      status: "Free Upstream" as const,
      rail: "CCTP" as const,
    };

    // If a client or controlled test simulates a policy-blocked chain (e.g., high bridge fee > max_fee_bps),
    // automatically failover BEFORE first output token to an eligible backup route within limits.
    const blockedChainHeader = req.headers.get("x-darcy-policy-blocked-chain");
    if (
      (policy?.paused ||
        (blockedChainHeader &&
          selectedRoute.chain.toLowerCase() === blockedChainHeader.toLowerCase())) &&
      eligibleRoutes.length > 1
    ) {
      const backup = eligibleRoutes.find(
        (r) =>
          !blockedChainHeader ||
          r.chain.toLowerCase() !== blockedChainHeader.toLowerCase(),
      );
      if (backup) {
        failoverFrom = `${selectedRoute.provider} (${selectedRoute.chain}) - policy/fee limit`;
        selectedRoute = backup;
      }
    }

    // 3. Estimate minimum required commitment & verify MPP voucher if channel headers provided
    const promptChars = JSON.stringify(messages).length;
    const estInputTokens = Math.max(10, Math.ceil(promptChars / 4));
    const maxTokens = Math.min(Number(body?.max_tokens || 256), 2048);
    const estProviderCost =
      (estInputTokens * selectedRoute.inputPerMillion +
        maxTokens * selectedRoute.outputPerMillion) /
      1_000_000;
    const remainingCap =
      Number(cred.sessionCapUsdc) - Number(cred.spentUsdc || 0);

    if (remainingCap <= 0) {
      return NextResponse.json(
        {
          error: {
            message: "Session spending cap exhausted before inference",
            type: "budget_exceeded",
          },
        },
        { status: 402 },
      );
    }

    // Enforce Spend Yield Only before inference
    const vaultState = await readOnChainVaultState(cred.walletAddress, credNetwork);
    const availableUserYield = vaultState?.userPosition?.availableYield ?? 0;
    if (cred.spendYieldOnly && estProviderCost > availableUserYield) {
      return NextResponse.json(
        {
          error: {
            message:
              "Spend Yield Only is enabled and estimated cost exceeds accrued available yield",
            type: "insufficient_yield",
            availableUserYieldUsdc: availableUserYield,
            estimatedCostUsdc: estProviderCost,
          },
        },
        { status: 402 },
      );
    }

    // Optional MPP off-chain Ed25519 voucher check (enforces 1-stroop underpay 402 & atomic replay guard)
    const headerSessionId = req.headers.get("x-darcy-session-id");
    const headerChannelId = req.headers.get("x-darcy-channel-id");
    const headerNonce = req.headers.get("x-darcy-voucher-nonce");
    const headerSpent = req.headers.get("x-darcy-voucher-spent");
    const headerTs = req.headers.get("x-darcy-voucher-timestamp");
    const headerSig = req.headers.get("x-darcy-voucher-sig");

    if (headerSessionId && headerChannelId && headerNonce && headerSpent && headerTs && headerSig) {
      const [sess] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, headerSessionId))
        .limit(1);
      if (!sess || sess.status !== "open") {
        return NextResponse.json(
          { error: { message: "MPP session not found or not open", code: 8 } },
          { status: 402 },
        );
      }

      const providedSpent = BigInt(headerSpent);
      const minRequiredStroops =
        sess.cumulativeSpentStroops +
        (estProviderCost > 0 ? usdcToStroops(estProviderCost) : 10n);

      if (providedSpent < minRequiredStroops) {
        return NextResponse.json(
          {
            error: {
              message: "HTTP 402 Payment Required: MPP voucher underpaid",
              code: 2,
              requiredMinStroops: minRequiredStroops.toString(),
              providedStroops: providedSpent.toString(),
              shortfallStroops: (minRequiredStroops - providedSpent).toString(),
            },
          },
          { status: 402 },
        );
      }

      const nonceBig = BigInt(headerNonce);
      const tsBig = BigInt(headerTs);
      const sigOk = verifyVoucherEd25519(
        sess.pubkeyHex,
        sess.channelId,
        providedSpent,
        nonceBig,
        tsBig,
        headerSig,
      );
      if (!sigOk) {
        return NextResponse.json(
          { error: { message: "Invalid Ed25519 MPP voucher signature", code: 1 } },
          { status: 401 },
        );
      }

      const updated = await db
        .update(sessions)
        .set({ lastNonce: nonceBig, cumulativeSpentStroops: providedSpent })
        .where(and(eq(sessions.id, sess.id), lt(sessions.lastNonce, nonceBig)))
        .returning({ id: sessions.id });

      if (updated.length === 0) {
        return NextResponse.json(
          { error: { message: "NonceReplay: voucher nonce already used", code: 3 } },
          { status: 409 },
        );
      }

      await db.insert(vouchers).values({
        id: "vch_" + crypto.randomBytes(8).toString("hex"),
        sessionId: sess.id,
        channelId: sess.channelId,
        nonce: nonceBig,
        cumulativeSpentStroops: providedSpent,
        chunkTokens: estInputTokens,
        timestampSec: tsBig,
        signatureHex: headerSig.toLowerCase(),
        accepted: true,
      });
    }

    // Enforce Mainnet server-side policy pause guard before paid x402 execution
    const isPaidMainnet = credNetwork === "mainnet" && !selectedRoute.isFreeUpstream;
    if (isPaidMainnet && !policy) throw new MainnetPolicyUnavailable();
    if (isPaidMainnet && !hasOperatorApproval) {
      return NextResponse.json({ error: {
        message: "Paid Mainnet inference requires operator approval. Free models remain available.",
        type: "permission_error",
      } }, { status: 403 });
    }
    if (isPaidMainnet && policy?.paused) {
      return NextResponse.json(
        {
          error: {
            message: "Mainnet spending policy is currently paused by operator.",
            type: "policy_paused",
          },
        },
        { status: 422 },
      );
    }

    // 4. Execute REAL live LLM inference via BlockRun.
    // On Mainnet, if the user chose a paid model and the Base Mainnet x402 relayer key is configured,
    // settle the upstream HTTP 402 invoice natively in Base Mainnet USDC (strictly micro-capped).
    // On Testnet (or for keyless free models), route to verified keyless open-weight models directly.
    const mainnetX402Key = process.env.MAINNET_EVM_RELAYER_PRIVATE_KEY || "";
    if (isPaidMainnet &&
      (selectedRoute.provider !== "BlockRun" || selectedRoute.chain !== "Base" || !mainnetX402Key)) {
      return NextResponse.json({ error: {
        message: "The selected paid Mainnet route is unavailable. Choose BlockRun on Base.",
        type: "route_unavailable",
      } }, { status: 503 });
    }
    const usePaidMainnetX402 = isPaidMainnet;

    const upstreamModel = usePaidMainnetX402
      ? selectedRoute.providerModelId
      : pickUpstreamFreeModel(selectedRoute.providerModelId);

    const upstreamPayload = {
      model: upstreamModel,
      messages,
      max_tokens: maxTokens,
      temperature: body?.temperature ?? 0.7,
      stream: streamRequested,
      ...(body.tools?.length ? { tools: body.tools, tool_choice: body.tool_choice ?? "auto" } : {}),
    };

    const maxCapMicro = BigInt(
      Math.max(0, Math.min(Number(MAX_X402_MICRO_USDC), Math.floor(remainingCap * 1e6))),
    );

    const { response: upstreamRes, x402PaidUsdc, x402TxHash, x402Error } = usePaidMainnetX402
      ? await fetchWithBaseX402({
          url: "https://blockrun.ai/api/v1/chat/completions",
          payload: upstreamPayload,
          privateKeyHex: mainnetX402Key,
          maxMicroUsdc: maxCapMicro,
          timeoutMs: 45_000,
          authorizePayment: async (amount) => {
            if (!cred.id) return amount <= maxCapMicro;
            const usdc = (Number(amount) / 1e6).toFixed(6);
            // Reserve the invoice atomically before signing. Retain the
            // reservation if settlement is uncertain so retries cannot overspend.
            const [reserved] = await db.update(apiCredentials)
              .set({ spentUsdc: sql`${apiCredentials.spentUsdc} + ${usdc}::numeric` })
              .where(and(
                eq(apiCredentials.id, cred.id),
                isNull(apiCredentials.revokedAt),
                sql`${apiCredentials.expiresAt} > now()`,
                sql`${apiCredentials.spentUsdc} + ${usdc}::numeric <= ${apiCredentials.sessionCapUsdc}`,
              )).returning({ id: apiCredentials.id });
            return Boolean(reserved);
          },
        })
      : {
          response: await fetch("https://blockrun.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "Darcy-MPP-Gateway/1.2",
            },
            body: JSON.stringify(upstreamPayload),
            signal: AbortSignal.timeout(45_000),
          }),
          x402PaidUsdc: 0,
          x402TxHash: undefined,
          x402Error: undefined,
        };

    if (!upstreamRes.ok) {
      const errText = await upstreamRes.text();
      return NextResponse.json(
        {
          error: {
            message: x402Error || `Upstream provider returned HTTP ${upstreamRes.status}`,
            upstream: errText.slice(0, 300),
          },
        },
        { status: upstreamRes.status === 402 ? 402 : 502 },
      );
    }

    const sessionId = headerSessionId || "sess_" + crypto.randomBytes(8).toString("hex");
    const receiptId = "rcpt_" + crypto.randomBytes(8).toString("hex");
    const brand = resolveModelBrand(requestedModel, matchedModel?.name);

    async function recordReceipt(inTok: number, outTok: number, interrupted = false) {
      // 0% inference markup; record exact settled @stellar/mpp or x402 USDC cost
      const providerCost = mppSettlement
        ? mppSettlement.amountUsdc
        : x402PaidUsdc > 0
          ? x402PaidUsdc
          : selectedRoute.isFreeUpstream
            ? 0
            : (inTok * selectedRoute.inputPerMillion + outTok * selectedRoute.outputPerMillion) /
              1_000_000;
      const grossRoute = 0; // Pre-funded batch refill amortized cost
      const operatorSubsidy = 0;
      const netRoute = Math.max(0, grossRoute - operatorSubsidy);
      const totalCharged = Math.min(remainingCap, providerCost + netRoute);
      const userYieldUsed = credNetwork === "testnet" ? Math.min(totalCharged, availableUserYield) : 0;
      const principalUsed = credNetwork === "testnet" ? Math.max(0, totalCharged - userYieldUsed) : 0;
      const rhizoCost = providerCost * 1.2;

      const settledHash = mppSettlement?.txHash || x402TxHash || null;
      const settledExplorerUrl = mppSettlement?.txHash
        ? stellarTxUrl(mppSettlement.txHash, "mainnet")
        : x402TxHash
          ? `https://basescan.org/tx/${x402TxHash}`
          : null;

      await db.insert(receipts).values({
        id: receiptId,
        network: credNetwork,
        sessionId,
        walletAddress: cred.walletAddress,
        clientLabel: cred.label,
        clientType: cred.clientType,
        modelId: requestedModel,
        modelName: matchedModel?.name || requestedModel,
        modelFamily: brand.family,
        provider: selectedRoute.provider,
        chain: mppSettlement ? "Stellar" : selectedRoute.chain,
        inputTokens: inTok,
        outputTokens: outTok,
        providerCostUsdc: providerCost.toFixed(7),
        grossRouteCostUsdc: grossRoute.toFixed(7),
        operatorSubsidyUsdc: operatorSubsidy.toFixed(7),
        netRouteCostUsdc: netRoute.toFixed(7),
        userYieldUsedUsdc: userYieldUsed.toFixed(7),
        principalUsedUsdc: principalUsed.toFixed(7),
        totalChargedUsdc: totalCharged.toFixed(7),
        refundUsdc: "0.0000000",
        refundStatus: "none",
        rhizoDeltaUsdc: (rhizoCost - totalCharged).toFixed(7),
        settleTxHash: settledHash,
        explorerUrl: settledExplorerUrl,
        failoverFrom,
        status: interrupted ? "Interrupted" : "Settled",
      });

      if (cred.id && !usePaidMainnetX402) {
        const newSpent = (Number(cred.spentUsdc || 0) + totalCharged).toFixed(7);
        await db
          .update(apiCredentials)
          .set({ spentUsdc: newSpent })
          .where(eq(apiCredentials.id, cred.id));
      }
    }

    const commonHeaders: Record<string, string> = {
      "X-Darcy-Network": credNetwork,
      "X-Darcy-Receipt-Id": receiptId,
      "X-Darcy-Session-Id": sessionId,
      "X-Darcy-Provider": selectedRoute.provider,
      "X-Darcy-Chain": mppSettlement ? "Stellar" : selectedRoute.chain,
      "X-Darcy-Upstream-Model": upstreamModel,
      "X-Darcy-Markup-Percent": "0",
      ...(x402PaidUsdc > 0 ? { "X-Darcy-X402-Paid-Usdc": x402PaidUsdc.toFixed(6) } : {}),
      ...(x402TxHash ? { "X-Darcy-X402-Tx": x402TxHash } : {}),
      ...(mppSettlement?.txHash ? { "X-Darcy-Stellar-Mpp-Tx": mppSettlement.txHash } : {}),
    };
    if (failoverFrom) {
      commonHeaders["X-Darcy-Failover-From"] = failoverFrom;
    }

    // 5a. SSE Streaming path
    if (streamRequested && upstreamRes.body) {
      const reader = upstreamRes.body.getReader();
      const decoder = new TextDecoder();
      let chunkCount = 0;
      let outChars = 0;

      const stream = new ReadableStream({
        async start(controller) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              chunkCount++;
              outChars += decoder.decode(value, { stream: true }).length;
              controller.enqueue(value);
            }
            const estOutTokens = Math.max(chunkCount, Math.ceil(outChars / 16));
            await recordReceipt(estInputTokens, estOutTokens, false);
            controller.close();
          } catch (streamErr) {
            // Mid-stream failure: report cleanly without double charging
            const estOutTokens = Math.max(1, Math.ceil(outChars / 16));
            await recordReceipt(estInputTokens, estOutTokens, true).catch(() => {});
            const errEvent = `data: ${JSON.stringify({
              error: {
                message: "Upstream stream interrupted; partial usage recorded cleanly without double charge",
                receiptId,
              },
            })}\n\n`;
            controller.enqueue(new TextEncoder().encode(errEvent));
            controller.close();
          }
        },
      });

      const streamRes = new Response(stream, {
        status: 200,
        headers: {
          ...commonHeaders,
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
      return mppSettlement ? mppSettlement.withReceipt(streamRes) : streamRes;
    }

    // 5b. Non-streaming JSON path
    const json = await upstreamRes.json();
    const usage = json?.usage || {};
    const inTok = Number(usage.prompt_tokens ?? estInputTokens);
    const outTok = Number(usage.completion_tokens ?? 32);
    await recordReceipt(inTok, outTok, false);

    const jsonRes = NextResponse.json(
      {
        ...json,
        darcy: {
          network: credNetwork,
          receiptId,
          sessionId,
          provider: selectedRoute.provider,
          chain: mppSettlement ? "Stellar" : selectedRoute.chain,
          upstreamModel,
          markupPercent: 0,
          failoverFrom,
          ...(mppSettlement?.txHash ? { stellarMppTxHash: mppSettlement.txHash } : {}),
          ...(x402TxHash ? { x402TxHash } : {}),
        },
      },
      { headers: commonHeaders },
    );
    return mppSettlement ? mppSettlement.withReceipt(jsonRes) : jsonRes;
  } catch (err: any) {
    if (err instanceof MainnetPolicyUnavailable) {
      return NextResponse.json({ error: { message: err.message, type: "policy_unavailable" } }, { status: 503 });
    }
    return NextResponse.json(
      { error: { message: err?.message || "Gateway inference error", type: "server_error" } },
      { status: 500 },
    );
  }
}
