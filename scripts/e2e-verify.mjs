import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";

const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3099";
const env = Object.fromEntries(
  fs
    .readFileSync(path.resolve(".env.local"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
    }),
);

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERTION FAILED: " + msg);
}

console.log("1. Testing GET /api/models (live multi-provider catalog + dynamic SVG logos)...");
const modelsRes = await fetch(`${BASE}/api/models?refresh=1`);
assert(modelsRes.status === 200, "GET /api/models status " + modelsRes.status);
const catalog = await modelsRes.json();
console.log("   Models count:", catalog.models.length, "Sources:", JSON.stringify(catalog.sources));
assert(catalog.models.length >= 50, "Expected >=50 live models");
assert(catalog.models.every((m) => m.logo && m.logo.startsWith("/")), "Every model must have a resolved logo");

console.log("2. Testing POST /api/credentials (wallet-scoped token)...");
const demoWallet = env.NEXT_PUBLIC_DEMO_USER_STELLAR_ADDRESS;
const credRes = await fetch(`${BASE}/api/credentials`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    walletAddress: demoWallet,
    label: "E2E Verify Agent",
    clientType: "Agents",
    sessionCapUsdc: 1.0,
    expiresInHours: 1,
    spendYieldOnly: false,
    allowedModels: [],
  }),
});
assert(credRes.status === 201, "POST /api/credentials status " + credRes.status);
const cred = await credRes.json();
assert(cred.token && cred.token.startsWith("drc_sess_"), "Token issued");

console.log("3. Testing 4B MPP voucher lifecycle (valid, 1-stroop underpay 402, replay 409)...");
const signerKp = Keypair.random();
const pubHex = Buffer.from(signerKp.rawPublicKey()).toString("hex");
const openRes = await fetch(`${BASE}/api/session/open`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    walletAddress: demoWallet,
    pubkeyHex: pubHex,
    depositUsdc: 1.0,
    modelId: "nvidia/nemotron-3.5-lightning",
    provider: "BlockRun",
    chain: "Base",
    clientLabel: "E2E MPP Client",
    clientType: "Agents",
  }),
});
assert(openRes.status === 201, "POST /api/session/open status " + openRes.status);
const sess = await openRes.json();

function signV(channelIdHex, spentBig, nonceBig, tsBig) {
  const payload = Buffer.alloc(76);
  payload.write("DARCY_MPP_V1", 0, "ascii");
  Buffer.from(channelIdHex, "hex").copy(payload, 12);
  let v = spentBig;
  for (let i = 15; i >= 0; i--) {
    payload[44 + i] = Number(v & 0xffn);
    v >>= 8n;
  }
  payload.writeBigUInt64BE(nonceBig, 60);
  payload.writeBigUInt64BE(tsBig, 68);
  return Buffer.from(signerKp.sign(payload)).toString("hex");
}

const tsNow = BigInt(Math.floor(Date.now() / 1000));
// 3a. Valid voucher #1 (1000 stroops)
const sig1 = signV(sess.channelId, 1000n, 1n, tsNow);
const v1 = await fetch(`${BASE}/api/session/voucher`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    sessionId: sess.sessionId,
    channelId: sess.channelId,
    nonce: "1",
    cumulativeSpentStroops: "1000",
    requiredMinStroops: "1000",
    chunkTokens: 20,
    timestampSec: tsNow.toString(),
    signatureHex: sig1,
  }),
});
assert(v1.status === 200, "Valid voucher #1 status " + v1.status);
console.log("   Voucher #1 accepted (200 OK)");

// 3b. 1-stroop underpayment -> MUST return HTTP 402
const sigUnder = signV(sess.channelId, 1999n, 2n, tsNow);
const vUnder = await fetch(`${BASE}/api/session/voucher`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    sessionId: sess.sessionId,
    channelId: sess.channelId,
    nonce: "2",
    cumulativeSpentStroops: "1999",
    requiredMinStroops: "2000",
    chunkTokens: 20,
    timestampSec: tsNow.toString(),
    signatureHex: sigUnder,
  }),
});
assert(vUnder.status === 402, "Expected 402 for 1-stroop underpay, got " + vUnder.status);
console.log("   1-stroop underpay correctly refused (HTTP 402)");

// 3c. Replay nonce #1 -> MUST return HTTP 409
const vReplay = await fetch(`${BASE}/api/session/voucher`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    sessionId: sess.sessionId,
    channelId: sess.channelId,
    nonce: "1",
    cumulativeSpentStroops: "2000",
    requiredMinStroops: "1000",
    chunkTokens: 20,
    timestampSec: tsNow.toString(),
    signatureHex: signV(sess.channelId, 2000n, 1n, tsNow),
  }),
});
assert(vReplay.status === 409, "Expected 409 for nonce replay, got " + vReplay.status);
console.log("   Nonce replay atomically rejected in Postgres (HTTP 409)");

console.log("4. Testing POST /v1/chat/completions (real live LLM SSE + policy-linked pre-output failover)...");
const chatRes = await fetch(`${BASE}/v1/chat/completions`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${cred.token}`,
    "X-Darcy-Policy-Blocked-Chain": "Base",
  },
  body: JSON.stringify({
    model: "nvidia/nemotron-3.5-lightning",
    messages: [{ role: "user", content: "Say OK in 3 words." }],
    max_tokens: 24,
    stream: true,
  }),
});
if (chatRes.status !== 200) {
  console.log("   CHAT ERROR BODY:", await chatRes.text());
}
assert(chatRes.status === 200, "POST /v1/chat/completions status " + chatRes.status);
const failoverHeader = chatRes.headers.get("x-darcy-failover-from");
const receiptHeader = chatRes.headers.get("x-darcy-receipt-id");
const sseText = await chatRes.text();
console.log("   SSE bytes received:", sseText.length, "| Chain:", chatRes.headers.get("x-darcy-chain"), "| Failover:", failoverHeader, "| Receipt:", receiptHeader);
assert(sseText.includes("data:"), "Expected real SSE data frames");
assert(failoverHeader && failoverHeader.includes("Base"), "Expected pre-output policy-linked failover away from Base");

console.log("5. Testing GET /api/vault/summary, /api/treasury/status, /api/verify...");
const [vSumRes, tStatRes, verRes] = await Promise.all([
  fetch(`${BASE}/api/vault/summary?wallet=${demoWallet}`),
  fetch(`${BASE}/api/treasury/status?days=30`),
  fetch(`${BASE}/api/verify`),
]);
assert(vSumRes.status === 200 && tStatRes.status === 200 && verRes.status === 200, "All telemetry endpoints 200 OK");
const vSum = await vSumRes.json();
const tStat = await tStatRes.json();
const ver = await verRes.json();
console.log("   Vault Principal:", vSum.principalUsdc, "USDC | Accrued Yield:", vSum.accruedYieldUsdc, "USDC | Receipts:", vSum.receipts.length);
console.log("   Treasury Operator Cash:", tStat.operatorCashUsdc, "USDC | Policy Daily Cap:", tStat.policy?.dailyCapUsdc, "USDC | Public Books rows:", tStat.routes.length);
console.log("   Verify Contracts:", JSON.stringify({
  vault: ver.contracts.vault.id,
  channel: ver.contracts.channel.id,
  policy: ver.contracts.policy.id,
}));
assert(vSum.principalUsdc >= 15, "Live on-chain UserVault principal >= 15 Circle USDC");
assert(tStat.policy && tStat.policy.dailyCapUsdc === 50, "Live on-chain darcy-policy daily cap === 50 USDC");
assert(tStat.routes.length >= 6, "Expected >= 6 real Public Books rows (CCTP + Axelar + 4 refusals)");

// Revoke temporary E2E credential cleanly
await fetch(`${BASE}/api/credentials?id=${cred.id}&wallet=${demoWallet}`, { method: "DELETE" });
console.log("\nALL LIVE E2E VERIFICATION CHECKS PASSED 100%!");
