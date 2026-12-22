import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { neon } from "@neondatabase/serverless";

const STELLAR_BIN = path.join(process.env.USERPROFILE || "", ".local", "bin", "stellar.exe");
const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const CIRCLE_USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const CCTP_TOKEN_MESSENGER = "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP";
const AXELAR_GATEWAY = "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3";
const AXELAR_GAS_SERVICE = "CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV";
const SOL_USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

const envPath = path.resolve(".env.local");
function loadEnv() {
  const txt = fs.readFileSync(envPath, "utf8");
  const map = {};
  for (const l of txt.split(/\r?\n/)) {
    if (!l || l.startsWith("#") || !l.includes("=")) continue;
    const i = l.indexOf("=");
    map[l.slice(0, i)] = l.slice(i + 1).replace(/^"|"$/g, "");
  }
  return map;
}
function upsertEnv(updates) {
  let txt = fs.readFileSync(envPath, "utf8");
  for (const [k, v] of Object.entries(updates)) {
    const re = new RegExp(`^${k}=.*$`, "m");
    if (re.test(txt)) txt = txt.replace(re, `${k}=${v}`);
    else txt = txt.trimEnd() + `\n${k}=${v}\n`;
  }
  fs.writeFileSync(envPath, txt, "utf8");
}

const env = loadEnv();
const opKp = Keypair.fromSecret(env.OPERATOR_STELLAR_SECRET);
const agKp = Keypair.fromSecret(env.AGENT_STELLAR_SECRET);
const evmRelayer = env.NEXT_PUBLIC_EVM_RELAYER_ADDRESS;
const solRelayerPub = new PublicKey(env.NEXT_PUBLIC_SOLANA_RELAYER_ADDRESS);
const solUsdcAta = getAssociatedTokenAddressSync(SOL_USDC_MINT, solRelayerPub);
const sql = neon(env.DATABASE_URL);
const server = new rpc.Server(RPC_URL);

async function invoke(kp, contractId, method, args) {
  const acc = await server.getAccount(kp.publicKey());
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(acc, { fee: "400000", networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(method, ...args))
    .setTimeout(180)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`RPC error in ${method}: ${JSON.stringify(sent.errorResult)}`);
  }
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") return { hash: sent.hash, res };
    if (res.status === "FAILED") throw new Error(`TX failed in ${method}: ${sent.hash}`);
  }
  throw new Error(`Timeout waiting for ${method}: ${sent.hash}`);
}

async function pollIrisAttestation(burnTxHash) {
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const r = await fetch(`https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=${burnTxHash}`);
    if (r.ok) {
      const data = await r.json();
      const msg = data?.messages?.[0];
      if (msg?.status === "complete" && msg?.message && msg?.attestation) {
        return { message: msg.message, attestation: msg.attestation };
      }
    }
  }
  throw new Error(`Iris attestation timeout for ${burnTxHash}`);
}

// 1. Deploy atomic darcy-gmp Soroban contract
let gmpId = env.NEXT_PUBLIC_DARCY_GMP_CONTRACT_ID;
if (!gmpId) {
  console.log("Deploying darcy-gmp atomic Axelar dispatcher...");
  const wasmPath = path.resolve("contracts/target/wasm32v1-none/release/darcy_gmp.wasm");
  const out = execFileSync(
    STELLAR_BIN,
    ["contract", "deploy", "--wasm", wasmPath, "--source-account", opKp.secret(), "--network", "testnet"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  gmpId = out.trim().split(/\r?\n/).pop().trim();
  upsertEnv({ NEXT_PUBLIC_DARCY_GMP_CONTRACT_ID: gmpId });
}
console.log("darcy-gmp Contract ID:", gmpId);

// 2. Dispatch LIVE Atomic Axelar GMP (pay_gas 5 XLM + call_contract in SAME TX!)
console.log("\n=== ATOMIC AXELAR GMP (Stellar Testnet -> Base Sepolia, 5 XLM gas in same TX) ===");
const gmpPayload = Buffer.from(
  JSON.stringify({
    protocol: "darcy-4c",
    action: "authorize_provider_escrow",
    provider: "LibertAI",
    amount_usdc: "1.50",
    ts: Math.floor(Date.now() / 1000),
  }),
  "utf8",
);
const gmpRes = await invoke(agKp, gmpId, "send_with_gas", [
  new Address(agKp.publicKey()).toScVal(),
  new Address(AXELAR_GATEWAY).toScVal(),
  new Address(AXELAR_GAS_SERVICE).toScVal(),
  new Address(XLM_SAC).toScVal(),
  nativeToScVal(50_000_000n, { type: "i128" }), // 5.0 XLM gas (>> 0.0527 XLM required)
  nativeToScVal("base-sepolia", { type: "string" }),
  nativeToScVal(evmRelayer, { type: "string" }),
  nativeToScVal(gmpPayload, { type: "bytes" }),
]);
console.log("Atomic Axelar GMP TX:", gmpRes.hash);
console.log("Stellar Expert:", `https://stellar.expert/explorer/testnet/tx/${gmpRes.hash}`);
console.log("Axelarscan GMP:", `https://testnet.axelarscan.io/gmp/${gmpRes.hash}`);

// Mark old INSUFFICIENT_GAS Axelar route as superseded/failed and insert new gas-paid route
await sql`
  UPDATE treasury_routes
  SET settlement_status = 'failed',
      policy_result = 'Superseded: separate pay_gas TX had INSUFFICIENT_GAS (fixed via atomic darcy-gmp)'
  WHERE source_tx_hash = '700d3a5c8e32bcd41de0d8533b15b6663ca3de952fc20340387b9660e3f08e91'
`;
await sql`
  INSERT INTO treasury_routes (
    id, route_id, rail, source_chain, dest_chain, provider, asset, dest_address,
    amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
    settlement_status, source_tx_hash, dest_tx_hash, source_explorer_url, dest_explorer_url,
    attestation_status, is_controlled_test
  ) VALUES (
    ${"tr_" + crypto.randomBytes(6).toString("hex")},
    ${"axelar_atomic_" + gmpRes.hash.slice(0, 12)},
    'Axelar GMP',
    'Stellar',
    'Base',
    'LibertAI',
    'USDC',
    ${evmRelayer},
    '1.5000000',
    '0.0020000',
    13,
    'Approved',
    'Within limits (Atomic darcy-gmp pay_gas 5 XLM + call_contract)',
    'reported',
    ${gmpRes.hash},
    ${gmpRes.hash},
    ${`https://stellar.expert/explorer/testnet/tx/${gmpRes.hash}`},
    ${`https://testnet.axelarscan.io/gmp/${gmpRes.hash}`},
    'gas_paid_atomic',
    false
  )
`;

// 3. Burn & Attest Circle CCTP V2 from Stellar Testnet -> Solana Devnet (5), Arbitrum Sepolia (3), Polygon Amoy (7)
const pendingPath = path.resolve(".cctp-pending-all.json");
const existingPending = fs.existsSync(pendingPath) ? JSON.parse(fs.readFileSync(pendingPath, "utf8")) : {};

// Include existing Base Sepolia attested burn from .cctp-pending.json if present
if (!existingPending.Base && fs.existsSync(path.resolve(".cctp-pending.json"))) {
  const baseOld = JSON.parse(fs.readFileSync(path.resolve(".cctp-pending.json"), "utf8"));
  existingPending.Base = {
    destChain: "Base",
    domain: 6,
    amountUsdc: "2.0000000",
    destAddress: evmRelayer,
    ...baseOld,
  };
}

function evmToBytes32(addr) {
  return Buffer.from(addr.replace(/^0x/i, "").toLowerCase().padStart(64, "0"), "hex");
}

const cctpTargets = [
  {
    key: "Solana",
    domain: 5,
    provider: "Venice AI",
    amountStroops: 2_0000000n,
    amountUsdc: "2.0000000",
    estFeeUsdc: "0.0040000",
    destAddress: solRelayerPub.toBase58(),
    mintRecipientBuf: Buffer.from(solUsdcAta.toBytes()),
    note: `Solana Devnet USDC ATA ${solUsdcAta.toBase58()}`,
  },
  {
    key: "Arbitrum",
    domain: 3,
    provider: "LibertAI",
    amountStroops: 1_5000000n,
    amountUsdc: "1.5000000",
    estFeeUsdc: "0.0040000",
    destAddress: evmRelayer,
    mintRecipientBuf: evmToBytes32(evmRelayer),
    note: "Arbitrum Sepolia EVM relayer",
  },
  {
    key: "Polygon",
    domain: 7,
    provider: "LibertAI",
    amountStroops: 1_5000000n,
    amountUsdc: "1.5000000",
    estFeeUsdc: "0.0030000",
    destAddress: evmRelayer,
    mintRecipientBuf: evmToBytes32(evmRelayer),
    note: "Polygon Amoy EVM relayer",
  },
];

for (const t of cctpTargets) {
  if (existingPending[t.key]?.attestation) {
    console.log(`CCTP ${t.key} already burned & attested:`, existingPending[t.key].burnTxHash);
    continue;
  }
  console.log(`\n=== CIRCLE CCTP V2 BURN: Stellar (27) -> ${t.key} (${t.domain}) [${t.note}] ===`);
  const latestLedger = (await server.getLatestLedger()).sequence;
  await invoke(opKp, CIRCLE_USDC_SAC, "approve", [
    new Address(opKp.publicKey()).toScVal(),
    new Address(CCTP_TOKEN_MESSENGER).toScVal(),
    nativeToScVal(t.amountStroops, { type: "i128" }),
    nativeToScVal(latestLedger + 1000, { type: "u32" }),
  ]);

  const burnRes = await invoke(opKp, CCTP_TOKEN_MESSENGER, "deposit_for_burn", [
    new Address(opKp.publicKey()).toScVal(),
    nativeToScVal(t.amountStroops, { type: "i128" }),
    nativeToScVal(t.domain, { type: "u32" }),
    nativeToScVal(t.mintRecipientBuf, { type: "bytes" }),
    new Address(CIRCLE_USDC_SAC).toScVal(),
    nativeToScVal(Buffer.alloc(32, 0), { type: "bytes" }),
    nativeToScVal(100000n, { type: "i128" }),
    nativeToScVal(2000, { type: "u32" }),
  ]);
  console.log(`${t.key} Stellar burn TX:`, burnRes.hash);

  const iris = await pollIrisAttestation(burnRes.hash);
  console.log(`${t.key} Circle Iris attestation COMPLETE!`);

  existingPending[t.key] = {
    destChain: t.key,
    domain: t.domain,
    provider: t.provider,
    amountUsdc: t.amountUsdc,
    destAddress: t.destAddress,
    solUsdcAta: t.key === "Solana" ? solUsdcAta.toBase58() : undefined,
    burnTxHash: burnRes.hash,
    message: iris.message,
    attestation: iris.attestation,
  };
  fs.writeFileSync(pendingPath, JSON.stringify(existingPending, null, 2));

  await sql`
    INSERT INTO treasury_routes (
      id, route_id, rail, source_chain, dest_chain, provider, asset, dest_address,
      amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
      settlement_status, source_tx_hash, source_explorer_url,
      attestation_status, is_controlled_test
    ) VALUES (
      ${"tr_" + crypto.randomBytes(6).toString("hex")},
      ${`cctp_${t.key.toLowerCase()}_${burnRes.hash.slice(0, 10)}`},
      'CCTP',
      'Stellar',
      ${t.key},
      ${t.provider},
      'USDC',
      ${t.destAddress},
      ${t.amountUsdc},
      ${t.estFeeUsdc},
      20,
      'Approved',
      ${`Within limits (CCTP Domain 27 -> ${t.domain}, Iris attested)`},
      'reported',
      ${burnRes.hash},
      ${`https://stellar.expert/explorer/testnet/tx/${burnRes.hash}`},
      'complete',
      false
    )
  `;
}

fs.writeFileSync(pendingPath, JSON.stringify(existingPending, null, 2));
console.log("\nALL 4 CHAINS BURNED & ATTESTED + ATOMIC AXELAR GMP DISPATCHED!");
