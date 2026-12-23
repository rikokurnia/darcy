import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  Address,
  Asset,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { neon } from "@neondatabase/serverless";

const STELLAR_RPC = "https://mainnet.sorobanrpc.com";
const STELLAR_HORIZON = "https://horizon.stellar.org";
const STELLAR_PASSPHRASE = Networks.PUBLIC;
const CIRCLE_MAINNET_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const CIRCLE_MAINNET_USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const CCTP_TOKEN_MESSENGER_MAINNET = "CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL";
const BASE_MSG_TRANSMITTER_V2 = "0x81D40F21F12A8F0E3252Bccb954D722d4c464B64";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const IRIS_MAINNET = "https://iris-api.circle.com";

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

const opKp = Keypair.fromSecret(env.MAINNET_OPERATOR_STELLAR_SECRET);
const evmRelayer = env.NEXT_PUBLIC_MAINNET_EVM_RELAYER_ADDRESS;
const evmAccount = privateKeyToAccount(env.MAINNET_EVM_RELAYER_PRIVATE_KEY);
const sql = neon(env.DATABASE_URL);
const horizon = new Horizon.Server(STELLAR_HORIZON);
const server = new rpc.Server(STELLAR_RPC);
const basePub = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });
const baseWallet = createWalletClient({ account: evmAccount, chain: base, transport: http("https://mainnet.base.org") });

async function invoke(kp, contractId, method, args) {
  const acc = await server.getAccount(kp.publicKey());
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(acc, { fee: "300000", networkPassphrase: STELLAR_PASSPHRASE })
    .addOperation(contract.call(method, ...args))
    .setTimeout(180)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`RPC error in ${method}: ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") return { hash: sent.hash, res };
    if (res.status === "FAILED") throw new Error(`TX failed in ${method}: ${sent.hash}`);
  }
  throw new Error(`Timeout waiting for ${method}: ${sent.hash}`);
}

async function pollIrisMainnet(burnTxHash) {
  console.log(`Polling Circle Iris Mainnet for Domain 27 tx ${burnTxHash}...`);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const r = await fetch(`${IRIS_MAINNET}/v2/messages/27?transactionHash=${burnTxHash}`);
    if (r.ok) {
      const data = await r.json();
      const msg = data?.messages?.[0];
      if (msg?.status === "complete" && msg?.message && msg?.attestation) {
        return { message: msg.message, attestation: msg.attestation };
      }
      if (i % 5 === 0) console.log(`  Iris status #${i + 1}:`, msg?.status || "pending");
    }
  }
  throw new Error(`Iris Mainnet timeout for ${burnTxHash}`);
}

// 1. Swap 3.5 XLM -> Circle Mainnet USDC on Stellar SDEX if Stellar USDC < 0.30
let acc = await horizon.loadAccount(opKp.publicKey());
let stUsdc = Number(
  acc.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === CIRCLE_MAINNET_USDC_ISSUER)?.balance || 0,
);
console.log("Initial Stellar Mainnet USDC:", stUsdc);

if (stUsdc < 0.30) {
  console.log("\n=== 1. STELLAR MAINNET SDEX SWAP: 3.5 XLM -> CIRCLE MAINNET USDC ===");
  const usdcAsset = new Asset("USDC", CIRCLE_MAINNET_USDC_ISSUER);
  const swapTx = new TransactionBuilder(acc, { fee: "100000", networkPassphrase: STELLAR_PASSPHRASE })
    .addOperation(
      Operation.pathPaymentStrictSend({
        sendAsset: Asset.native(),
        sendAmount: "3.5000000",
        destination: opKp.publicKey(),
        destAsset: usdcAsset,
        destMin: "0.3000000",
        path: [],
      }),
    )
    .setTimeout(180)
    .build();
  swapTx.sign(opKp);
  const swapRes = await horizon.submitTransaction(swapTx);
  console.log("SDEX Swap TX:", `https://stellar.expert/explorer/public/tx/${swapRes.hash}`);
  acc = await horizon.loadAccount(opKp.publicKey());
  stUsdc = Number(
    acc.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === CIRCLE_MAINNET_USDC_ISSUER)?.balance || 0,
  );
  console.log("Post-swap Stellar Mainnet USDC:", stUsdc);
}

// 2. Live Mainnet Circle CCTP V2: Stellar Mainnet (27) -> Base Mainnet (6) [0.28 USDC]
const baseUsdcBefore = await basePub.readContract({
  address: BASE_USDC,
  abi: parseAbi(["function balanceOf(address) view returns (uint256)"]),
  functionName: "balanceOf",
  args: [evmRelayer],
});
console.log("Base Mainnet USDC before CCTP:", Number(baseUsdcBefore) / 1e6);

let burnHash = "";
let mintHash = "";
if (Number(baseUsdcBefore) < 200_000) {
  console.log("\n=== 2. LIVE MAINNET CIRCLE CCTP V2: STELLAR (27) -> BASE MAINNET (6) [0.28 USDC] ===");
  const burnStroops = 2_800_000n; // 0.28 USDC
  const latestLedger = (await server.getLatestLedger()).sequence;

  await invoke(opKp, CIRCLE_MAINNET_USDC_SAC, "approve", [
    new Address(opKp.publicKey()).toScVal(),
    new Address(CCTP_TOKEN_MESSENGER_MAINNET).toScVal(),
    nativeToScVal(burnStroops, { type: "i128" }),
    nativeToScVal(latestLedger + 1000, { type: "u32" }),
  ]);

  const evmMintRecipient = Buffer.from(evmRelayer.replace(/^0x/i, "").toLowerCase().padStart(64, "0"), "hex");
  const burnRes = await invoke(opKp, CCTP_TOKEN_MESSENGER_MAINNET, "deposit_for_burn", [
    new Address(opKp.publicKey()).toScVal(),
    nativeToScVal(burnStroops, { type: "i128" }),
    nativeToScVal(6, { type: "u32" }),
    nativeToScVal(evmMintRecipient, { type: "bytes" }),
    new Address(CIRCLE_MAINNET_USDC_SAC).toScVal(),
    nativeToScVal(Buffer.alloc(32, 0), { type: "bytes" }),
    nativeToScVal(50000n, { type: "i128" }),
    nativeToScVal(1000, { type: "u32" }),
  ]);
  burnHash = burnRes.hash;
  console.log("Mainnet Stellar CCTP Burn TX:", `https://stellar.expert/explorer/public/tx/${burnHash}`);

  const iris = await pollIrisMainnet(burnHash);
  console.log("Iris attestation COMPLETE! Submitting receiveMessage on Base Mainnet...");
  mintHash = await baseWallet.writeContract({
    address: BASE_MSG_TRANSMITTER_V2,
    abi: parseAbi(["function receiveMessage(bytes message, bytes attestation) returns (bool)"]),
    functionName: "receiveMessage",
    args: [iris.message, iris.attestation],
  });
  await basePub.waitForTransactionReceipt({ hash: mintHash });
  console.log("Mainnet Base CCTP Mint CONFIRMED:", `https://basescan.org/tx/${mintHash}`);

  await sql`
    INSERT INTO treasury_routes (
      id, network, route_id, rail, source_chain, dest_chain, provider, asset, dest_address,
      amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
      settlement_status, source_tx_hash, dest_tx_hash, source_explorer_url, dest_explorer_url,
      attestation_status, is_controlled_test, confirmed_at
    ) VALUES (
      ${"tr_" + crypto.randomBytes(6).toString("hex")},
      'mainnet',
      ${"cctp_mainnet_base_" + burnHash.slice(0, 10)},
      'CCTP',
      'Stellar',
      'Base',
      'BlockRun',
      'USDC',
      ${evmRelayer},
      '0.2800000',
      '0.0005000',
      18,
      'Approved',
      'Within micro-cap limits (Mainnet Circle CCTP V2 Domain 27 -> 6)',
      'confirmed',
      ${burnHash},
      ${mintHash},
      ${`https://stellar.expert/explorer/public/tx/${burnHash}`},
      ${`https://basescan.org/tx/${mintHash}`},
      'complete',
      false,
      NOW()
    )
  `;
}

// Also ensure the Arbitrum -> Stellar Mainnet CCTP V2 route is recorded once
const existingArb = await sql`
  SELECT id FROM treasury_routes WHERE route_id = 'cctp_mainnet_arb_stellar_0x5959f4cd' LIMIT 1
`;
if (existingArb.length === 0) {
  await sql`
    INSERT INTO treasury_routes (
      id, network, route_id, rail, source_chain, dest_chain, provider, asset, dest_address,
      amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
      settlement_status, source_tx_hash, dest_tx_hash, source_explorer_url, dest_explorer_url,
      attestation_status, is_controlled_test, confirmed_at
    ) VALUES (
      ${"tr_" + crypto.randomBytes(6).toString("hex")},
      'mainnet',
      'cctp_mainnet_arb_stellar_0x5959f4cd',
      'CCTP',
      'Arbitrum',
      'Stellar',
      'LibertAI',
      'USDC',
      ${opKp.publicKey()},
      '0.9000000',
      '0.0001260',
      1,
      'Approved',
      'Treasury funding transfer (Mainnet Circle CCTP V2 Domain 3 -> 27)',
      'confirmed',
      'bd3e6e1a6a6dbebe996f02fcd47ff0ef9f3da2e7741810511568d5d4752c05cb',
      '0x5959f4cddc7d5a538e86d93e02cfff620d137ab1dacab0bc70f41f762c42143d',
      'https://stellar.expert/explorer/public/tx/bd3e6e1a6a6dbebe996f02fcd47ff0ef9f3da2e7741810511568d5d4752c05cb',
      'https://arbiscan.io/tx/0x5959f4cddc7d5a538e86d93e02cfff620d137ab1dacab0bc70f41f762c42143d',
      'complete',
      false,
      NOW()
    )
  `;
}

const baseUsdcAfter = await basePub.readContract({
  address: BASE_USDC,
  abi: parseAbi(["function balanceOf(address) view returns (uint256)"]),
  functionName: "balanceOf",
  args: [evmRelayer],
});
console.log("\nBase Mainnet USDC after CCTP:", Number(baseUsdcAfter) / 1e6);
console.log("DONE!");
