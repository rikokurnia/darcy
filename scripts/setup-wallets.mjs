import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Keypair, Networks, TransactionBuilder, Operation, Asset, Horizon } from "@stellar/stellar-sdk";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const envPath = path.resolve(".env.local");
const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";

function hasKey(k) {
  return new RegExp(`^${k}=`, "m").test(existing);
}

const operatorKp = Keypair.random();
const agentKp = Keypair.random();
const userKp = Keypair.random();
const evmPriv = generatePrivateKey();
const evmAcc = privateKeyToAccount(evmPriv);
const operatorApiSecret = "drc_op_" + crypto.randomBytes(24).toString("hex");

const additions = [];
const pairs = [
  ["OPERATOR_STELLAR_SECRET", operatorKp.secret()],
  ["NEXT_PUBLIC_OPERATOR_STELLAR_ADDRESS", operatorKp.publicKey()],
  ["AGENT_STELLAR_SECRET", agentKp.secret()],
  ["NEXT_PUBLIC_AGENT_STELLAR_ADDRESS", agentKp.publicKey()],
  ["DEMO_USER_STELLAR_SECRET", userKp.secret()],
  ["NEXT_PUBLIC_DEMO_USER_STELLAR_ADDRESS", userKp.publicKey()],
  ["EVM_RELAYER_PRIVATE_KEY", evmPriv],
  ["NEXT_PUBLIC_EVM_RELAYER_ADDRESS", evmAcc.address],
  ["OPERATOR_API_SECRET", operatorApiSecret],
  ["STELLAR_RPC_URL", "https://soroban-testnet.stellar.org"],
  ["STELLAR_HORIZON_URL", "https://horizon-testnet.stellar.org"],
];

for (const [k, v] of pairs) {
  if (!hasKey(k)) additions.push(`${k}=${v}`);
}

if (additions.length > 0) {
  fs.writeFileSync(envPath, existing.trimEnd() + "\n" + additions.join("\n") + "\n", "utf8");
}

const envMap = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const idx = l.indexOf("=");
      return [l.slice(0, idx), l.slice(idx + 1).replace(/^"|"$/g, "")];
    })
);

const op = Keypair.fromSecret(envMap.OPERATOR_STELLAR_SECRET);
const ag = Keypair.fromSecret(envMap.AGENT_STELLAR_SECRET);
const us = Keypair.fromSecret(envMap.DEMO_USER_STELLAR_SECRET);

console.log("Operator Stellar:", op.publicKey());
console.log("Agent Stellar:", ag.publicKey());
console.log("Demo User Stellar:", us.publicKey());
console.log("EVM Relayer (Base/Arb/Pol):", envMap.NEXT_PUBLIC_EVM_RELAYER_ADDRESS);

async function fundFriendbot(pub) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${pub}`);
  console.log("Friendbot", pub.slice(0, 8), r.status);
}

await Promise.all([
  fundFriendbot(op.publicKey()),
  fundFriendbot(ag.publicKey()),
  fundFriendbot(us.publicKey()),
]);

const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const circleUsdc = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");

async function setupTrustAndTrySwap(kp, label, targetUsdc) {
  const acc = await horizon.loadAccount(kp.publicKey());
  const hasTrust = acc.balances.some(
    (b) => b.asset_type !== "native" && b.asset_code === "USDC" && b.asset_issuer === circleUsdc.issuer
  );
  if (!hasTrust) {
    const tx = new TransactionBuilder(acc, {
      fee: "100000",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.changeTrust({ asset: circleUsdc }))
      .setTimeout(60)
      .build();
    tx.sign(kp);
    const res = await horizon.submitTransaction(tx);
    console.log(label, "trustline TX:", res.hash);
  } else {
    console.log(label, "already has Circle USDC trustline");
  }

  const accNow = await horizon.loadAccount(kp.publicKey());
  const usdcBal = accNow.balances.find(
    (b) => b.asset_type !== "native" && b.asset_code === "USDC" && b.asset_issuer === circleUsdc.issuer
  );
  console.log(label, "current Circle USDC:", usdcBal?.balance || "0");
  if (Number(usdcBal?.balance || 0) >= Number(targetUsdc)) return;

  try {
    const paths = await horizon
      .strictReceivePaths([Asset.native()], circleUsdc, targetUsdc)
      .call();
    if (paths.records && paths.records.length > 0) {
      const best = paths.records[0];
      console.log(label, "DEX path found! source XLM:", best.source_amount, "for", targetUsdc, "USDC");
      const swapTx = new TransactionBuilder(accNow, {
        fee: "100000",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          Operation.pathPaymentStrictReceive({
            sendAsset: Asset.native(),
            sendMax: String(Math.ceil(Number(best.source_amount) * 1.15)),
            destination: kp.publicKey(),
            destAsset: circleUsdc,
            destAmount: targetUsdc,
            path: best.path.map((p) =>
              p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer)
            ),
          })
        )
        .setTimeout(60)
        .build();
      swapTx.sign(kp);
      const swapRes = await horizon.submitTransaction(swapTx);
      console.log(label, "DEX swap TX:", swapRes.hash);
    } else {
      console.log(label, "NO DEX liquidity for", targetUsdc, "Circle USDC right now");
    }
  } catch (e) {
    console.log(label, "DEX swap failed:", e?.response?.data?.extras?.result_codes || e.message);
  }
}

await setupTrustAndTrySwap(op, "Operator", "50");
await setupTrustAndTrySwap(us, "DemoUser", "25");
await setupTrustAndTrySwap(ag, "Agent", "10");
