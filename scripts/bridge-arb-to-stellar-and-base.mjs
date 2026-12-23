import fs from "node:fs";
import path from "node:path";
import {
  Asset,
  Address,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import { createPublicClient, createWalletClient, http, parseAbi, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum, base } from "viem/chains";

const ARB_RPC = "https://arb1.arbitrum.io/rpc";
const BASE_RPC = "https://mainnet.base.org";
const STELLAR_RPC = "https://mainnet.sorobanrpc.com";
const STELLAR_HORIZON = "https://horizon.stellar.org";
const STELLAR_PASSPHRASE = Networks.PUBLIC;

const ARB_USDC = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const EVM_TOKEN_MESSENGER_V2 = "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d";
const STELLAR_MSG_TRANSMITTER_V2 = "CACMENFFJPJMSDAJQLX4R7K3SFZIW2LJSE3R2UMLGSWHFHS353FVXAZV";
const STELLAR_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const IRIS_MAINNET = "https://iris-api.circle.com";

function loadEnv() {
  const envPath = path.resolve(".env.local");
  return Object.fromEntries(
    fs
      .readFileSync(envPath, "utf8")
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => {
        const i = l.indexOf("=");
        return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
      }),
  );
}

const env = loadEnv();
if (!env.MAINNET_EVM_RELAYER_PRIVATE_KEY || !env.MAINNET_OPERATOR_STELLAR_SECRET) {
  throw new Error("Missing MAINNET_EVM_RELAYER_PRIVATE_KEY or MAINNET_OPERATOR_STELLAR_SECRET in .env.local");
}

const evmAccount = privateKeyToAccount(env.MAINNET_EVM_RELAYER_PRIVATE_KEY);
const opKp = Keypair.fromSecret(env.MAINNET_OPERATOR_STELLAR_SECRET);

const arbPub = createPublicClient({ chain: arbitrum, transport: http(ARB_RPC) });
const arbWallet = createWalletClient({ account: evmAccount, chain: arbitrum, transport: http(ARB_RPC) });
const basePub = createPublicClient({ chain: base, transport: http(BASE_RPC) });
const baseWallet = createWalletClient({ account: evmAccount, chain: base, transport: http(BASE_RPC) });
const stellarRpc = new rpc.Server(STELLAR_RPC);
const horizon = new Horizon.Server(STELLAR_HORIZON);

const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);
const CCTP_TM_ABI = parseAbi([
  "function depositForBurn(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold)",
]);

async function pollIrisMainnet(sourceDomain, txHash) {
  console.log(`Polling Circle Iris Mainnet for domain ${sourceDomain} tx ${txHash}...`);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const res = await fetch(`${IRIS_MAINNET}/v2/messages/${sourceDomain}?transactionHash=${txHash}`);
    if (res.ok) {
      const data = await res.json();
      const msg = data?.messages?.[0];
      if (msg?.status === "complete" && msg?.message && msg?.attestation) {
        return { message: msg.message, attestation: msg.attestation };
      }
      if (i % 5 === 0) console.log(`  Iris status #${i + 1}:`, msg?.status || "pending");
    }
  }
  throw new Error(`Circle Iris Mainnet attestation timeout for ${txHash}`);
}

let [arbEth, arbUsdcRaw, baseEth, baseUsdcRaw] = await Promise.all([
  arbPub.getBalance({ address: evmAccount.address }),
  arbPub.readContract({ address: ARB_USDC, abi: ERC20_ABI, functionName: "balanceOf", args: [evmAccount.address] }),
  basePub.getBalance({ address: evmAccount.address }),
  basePub.readContract({ address: BASE_USDC, abi: ERC20_ABI, functionName: "balanceOf", args: [evmAccount.address] }),
]);

let stellarAcc = await horizon.loadAccount(opKp.publicKey());
const xlmBal = Number(stellarAcc.balances.find((b) => b.asset_type === "native")?.balance || 0);
let stellarUsdcBal = Number(
  stellarAcc.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === STELLAR_USDC_ISSUER)?.balance || 0,
);

console.log("=== MAINNET PRE-FLIGHT BALANCES ===");
console.log("Arbitrum ETH :", formatEther(arbEth));
console.log("Arbitrum USDC:", Number(arbUsdcRaw) / 1e6);
console.log("Base ETH     :", formatEther(baseEth));
console.log("Base USDC    :", Number(baseUsdcRaw) / 1e6);
console.log("Stellar XLM  :", xlmBal);
console.log("Stellar USDC :", stellarUsdcBal);

// 1. Ensure Circle Mainnet USDC trustline on Stellar Operator
const hasTrustline = stellarAcc.balances.some(
  (b) => b.asset_code === "USDC" && b.asset_issuer === STELLAR_USDC_ISSUER,
);
if (!hasTrustline) {
  console.log("\n=== 1. CREATING CIRCLE MAINNET USDC TRUSTLINE ON STELLAR ===");
  const tx = new TransactionBuilder(stellarAcc, { fee: "100000", networkPassphrase: STELLAR_PASSPHRASE })
    .addOperation(Operation.changeTrust({ asset: new Asset("USDC", STELLAR_USDC_ISSUER) }))
    .setTimeout(180)
    .build();
  tx.sign(opKp);
  const res = await horizon.submitTransaction(tx);
  console.log("Trustline TX:", res.hash);
}

// 2. Gasless EIP-3009 Relay: 0.35 USDC (Arb) -> Base Mainnet ETH (~0.00020 ETH) if Base ETH < 0.00008
if (baseEth < 80_000_000_000_000n && arbUsdcRaw >= 350_000n) {
  console.log("\n=== 2. GASLESS RELAY EIP-3009: 0.35 ARB USDC -> BASE MAINNET ETH ===");
  const qRes = await fetch("https://api.relay.link/quote", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      user: evmAccount.address,
      originChainId: 42161,
      destinationChainId: 8453,
      originCurrency: ARB_USDC,
      destinationCurrency: "0x0000000000000000000000000000000000000000",
      amount: "350000",
      tradeType: "EXACT_INPUT",
      usePermit: true,
    }),
  });
  const quote = await qRes.json();
  const item = quote?.steps?.[0]?.items?.[0];
  if (!item?.data?.sign || !item?.data?.post) {
    throw new Error("Unexpected Relay permit quote: " + JSON.stringify(quote).slice(0, 400));
  }
  const s = item.data.sign;
  const sig = await evmAccount.signTypedData({
    domain: {
      name: s.domain.name,
      version: s.domain.version,
      chainId: Number(s.domain.chainId),
      verifyingContract: s.domain.verifyingContract,
    },
    types: s.types,
    primaryType: s.primaryType,
    message: {
      from: s.value.from,
      to: s.value.to,
      value: BigInt(s.value.value),
      validAfter: BigInt(s.value.validAfter),
      validBefore: BigInt(s.value.validBefore),
      nonce: s.value.nonce,
    },
  });

  const postUrl = `https://api.relay.link${item.data.post.endpoint}?signature=${sig}`;
  const pRes = await fetch(postUrl, {
    method: item.data.post.method || "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(item.data.post.body),
  });
  const pText = await pRes.text();
  console.log("Relay permit submit status:", pRes.status, pText.slice(0, 200));
  if (!pRes.ok) throw new Error("Relay permit submit failed: " + pText);

  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    baseEth = await basePub.getBalance({ address: evmAccount.address });
    if (baseEth >= 80_000_000_000_000n) {
      console.log("Base Mainnet ETH funded gaslessly:", formatEther(baseEth));
      break;
    }
  }
}

// 3. Bridge 0.00009 ETH Base Mainnet -> Arbitrum One via Relay so Arbitrum can call CCTP depositForBurn
arbEth = await arbPub.getBalance({ address: evmAccount.address });
if (arbEth < 40_000_000_000_000n && baseEth >= 120_000_000_000_000n) {
  console.log("\n=== 3. RELAY GAS BRIDGE: BASE MAINNET -> ARBITRUM ONE (0.00009 ETH) ===");
  const qRes = await fetch("https://api.relay.link/quote", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      user: evmAccount.address,
      originChainId: 8453,
      destinationChainId: 42161,
      originCurrency: "0x0000000000000000000000000000000000000000",
      destinationCurrency: "0x0000000000000000000000000000000000000000",
      amount: "90000000000000",
      tradeType: "EXACT_INPUT",
    }),
  });
  const quote = await qRes.json();
  const txData = quote?.steps?.[0]?.items?.[0]?.data;
  if (!txData?.to) throw new Error("Relay Base->Arb quote error: " + JSON.stringify(quote).slice(0, 300));
  const hash = await baseWallet.sendTransaction({
    to: txData.to,
    data: txData.data,
    value: BigInt(txData.value || "0"),
  });
  console.log("Relay Base -> Arb ETH TX:", hash);
  await basePub.waitForTransactionReceipt({ hash });
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    arbEth = await arbPub.getBalance({ address: evmAccount.address });
    if (arbEth >= 40_000_000_000_000n) {
      console.log("Arbitrum One ETH funded:", formatEther(arbEth));
      break;
    }
  }
}

// 4. Bridge 0.90 USDC Arbitrum One -> Stellar Mainnet via native Circle CCTP V2 (Domain 3 -> 27)
// Leaves 0.25 USDC on Arbitrum One so Arbitrum stays live-funded on /treasury!
arbUsdcRaw = await arbPub.readContract({
  address: ARB_USDC,
  abi: ERC20_ABI,
  functionName: "balanceOf",
  args: [evmAccount.address],
});
stellarAcc = await horizon.loadAccount(opKp.publicKey());
stellarUsdcBal = Number(
  stellarAcc.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === STELLAR_USDC_ISSUER)?.balance || 0,
);

const stellarRecipientBytes32 = "0x" + Buffer.from(StrKey.decodeEd25519PublicKey(opKp.publicKey())).toString("hex");
const zeroBytes32 = "0x" + "00".repeat(32);

if (stellarUsdcBal < 0.8 && arbUsdcRaw >= 900_000n) {
  console.log("\n=== 4. CIRCLE CCTP V2: ARBITRUM ONE -> STELLAR MAINNET (0.90 USDC) ===");
  const approveTx = await arbWallet.writeContract({
    address: ARB_USDC,
    abi: ERC20_ABI,
    functionName: "approve",
    args: [EVM_TOKEN_MESSENGER_V2, 900_000n],
  });
  await arbPub.waitForTransactionReceipt({ hash: approveTx });

  const burnTx = await arbWallet.writeContract({
    address: EVM_TOKEN_MESSENGER_V2,
    abi: CCTP_TM_ABI,
    functionName: "depositForBurn",
    args: [900_000n, 27, stellarRecipientBytes32, ARB_USDC, zeroBytes32, 10_000n, 1000],
  });
  console.log("Arbitrum CCTP Burn (0.90 USDC -> Stellar) TX:", `https://arbiscan.io/tx/${burnTx}`);
  await arbPub.waitForTransactionReceipt({ hash: burnTx });

  const iris = await pollIrisMainnet(3, burnTx);
  console.log("Iris attestation ready! Submitting receive_message on Stellar Mainnet...");

  const stAcc = await stellarRpc.getAccount(opKp.publicKey());
  const msgBuf = Buffer.from(iris.message.replace(/^0x/, ""), "hex");
  const attBuf = Buffer.from(iris.attestation.replace(/^0x/, ""), "hex");
  const rawTx = new TransactionBuilder(stAcc, { fee: "300000", networkPassphrase: STELLAR_PASSPHRASE })
    .addOperation(
      new Contract(STELLAR_MSG_TRANSMITTER_V2).call(
        "receive_message",
        new Address(opKp.publicKey()).toScVal(),
        nativeToScVal(msgBuf, { type: "bytes" }),
        nativeToScVal(attBuf, { type: "bytes" }),
      ),
    )
    .setTimeout(180)
    .build();
  const prep = await stellarRpc.prepareTransaction(rawTx);
  prep.sign(opKp);
  const sent = await stellarRpc.sendTransaction(prep);
  if (sent.status === "ERROR") throw new Error("Stellar receive_message failed: " + JSON.stringify(sent.errorResult));
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const r = await stellarRpc.getTransaction(sent.hash);
    if (r.status === "SUCCESS") {
      console.log("Stellar Mainnet USDC MINT CONFIRMED:", `https://stellar.expert/explorer/public/tx/${sent.hash}`);
      break;
    }
    if (r.status === "FAILED") throw new Error("Stellar receive_message TX FAILED: " + sent.hash);
  }
}

console.log("\nBridge complete! Ready for Mainnet contract deployment.");
