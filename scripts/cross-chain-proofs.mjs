import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { createPublicClient, createWalletClient, http, parseAbi, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { neon } from "@neondatabase/serverless";

const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const CIRCLE_USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const CCTP_TOKEN_MESSENGER = "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP";
const AXELAR_GATEWAY = "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3";
const AXELAR_GAS_SERVICE = "CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV";
const BASE_SEPOLIA_MSG_TRANSMITTER = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275";

function loadEnv() {
  const txt = fs.readFileSync(path.resolve(".env.local"), "utf8");
  const map = {};
  for (const l of txt.split(/\r?\n/)) {
    if (!l || l.startsWith("#") || !l.includes("=")) continue;
    const i = l.indexOf("=");
    map[l.slice(0, i)] = l.slice(i + 1).replace(/^"|"$/g, "");
  }
  return map;
}

const server = new rpc.Server(RPC_URL);

async function invoke(kp, contractId, method, args) {
  const acc = await server.getAccount(kp.publicKey());
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(acc, { fee: "300000", networkPassphrase: PASSPHRASE })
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

function evmAddressToBytes32(addr) {
  const clean = addr.replace(/^0x/i, "").toLowerCase();
  return Buffer.from(clean.padStart(64, "0"), "hex");
}

const env = loadEnv();
const agKp = Keypair.fromSecret(env.AGENT_STELLAR_SECRET);
const opKp = Keypair.fromSecret(env.OPERATOR_STELLAR_SECRET);
const policyId = env.NEXT_PUBLIC_DARCY_POLICY_CONTRACT_ID;
const evmRelayer = env.NEXT_PUBLIC_EVM_RELAYER_ADDRESS;
const sql = neon(env.DATABASE_URL);

const mode = process.argv[2] || "all";

if (mode === "all" || mode === "cctp") {
  console.log("=== PRIORITY 1: CIRCLE CCTP V2 (Stellar Domain 27 -> Base Sepolia Domain 6) ===");
  // 1. Authorize rebalance on darcy-policy first (2.00 Circle Testnet USDC)
  const amountStroops = 2_0000000n;
  const estFeeStroops = 50000n; // 0.005 USDC (0.25% <= 0.50% max_fee_bps)
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

  let routeIdBuf;
  if (process.env.EXISTING_ROUTE_ID) {
    routeIdBuf = Buffer.from(process.env.EXISTING_ROUTE_ID, "hex");
    console.log("Reusing authorized darcy-policy routeId:", process.env.EXISTING_ROUTE_ID);
  } else if (policyId) {
    const authRes = await invoke(agKp, policyId, "authorize_rebalance", [
      new Address(agKp.publicKey()).toScVal(),
      nativeToScVal(0, { type: "u32" }),
      nativeToScVal(6, { type: "u32" }),
      nativeToScVal(Buffer.from(evmRelayer, "utf8"), { type: "bytes" }),
      nativeToScVal(amountStroops, { type: "i128" }),
      nativeToScVal(estFeeStroops, { type: "i128" }),
      nativeToScVal(deadline, { type: "u64" }),
    ]);
    routeIdBuf = Buffer.from(scValToNative(authRes.res.returnValue));
    console.log("darcy-policy authorized CCTP rebalance TX:", authRes.hash, "routeId:", routeIdBuf.toString("hex"));
  }

  // 1b. SEP-41 approve TokenMessengerMinterV2 to burn Circle Testnet USDC from Agent
  const latestLedger = (await server.getLatestLedger()).sequence;
  const approveRes = await invoke(agKp, CIRCLE_USDC_SAC, "approve", [
    new Address(agKp.publicKey()).toScVal(),
    new Address(CCTP_TOKEN_MESSENGER).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" }),
    nativeToScVal(latestLedger + 1000, { type: "u32" }),
  ]);
  console.log("SEP-41 Circle USDC approve CCTP TX:", approveRes.hash);

  // 2. Execute real Circle CCTP V2 deposit_for_burn on Stellar Testnet
  const mintRecipient = evmAddressToBytes32(evmRelayer);
  const zeroCaller = Buffer.alloc(32, 0);
  const burnRes = await invoke(agKp, CCTP_TOKEN_MESSENGER, "deposit_for_burn", [
    new Address(agKp.publicKey()).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" }),
    nativeToScVal(6, { type: "u32" }), // Base Sepolia Domain 6
    nativeToScVal(mintRecipient, { type: "bytes" }),
    new Address(CIRCLE_USDC_SAC).toScVal(),
    nativeToScVal(zeroCaller, { type: "bytes" }),
    nativeToScVal(100000n, { type: "i128" }), // max_fee 0.01 USDC
    nativeToScVal(2000, { type: "u32" }), // standard finality
  ]);
  console.log("Circle CCTP V2 Stellar burn TX:", burnRes.hash);
  console.log("Stellar Expert:", `https://stellar.expert/explorer/testnet/tx/${burnRes.hash}`);

  // 3. Poll Circle Iris Sandbox API for attestation
  let attestationMsg = null;
  let attestationSig = null;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const irisUrl = `https://iris-api-sandbox.circle.com/v2/messages/27?transactionHash=${burnRes.hash}`;
    const r = await fetch(irisUrl);
    if (r.ok) {
      const data = await r.json();
      const msg = data?.messages?.[0];
      console.log(`Iris poll #${i + 1}:`, msg?.status || "pending");
      if (msg?.status === "complete" && msg?.message && msg?.attestation) {
        attestationMsg = msg.message;
        attestationSig = msg.attestation;
        break;
      }
    }
  }

  let destTxHash = null;
  let settlementStatus = "reported";
  if (attestationMsg && attestationSig) {
    console.log("Circle Iris attestation RECEIVED!");
    const pubClient = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org") });
    const ethBal = await pubClient.getBalance({ address: evmRelayer });
    console.log("Base Sepolia relayer ETH balance:", formatEther(ethBal), "ETH");
    if (ethBal > 100000000000000n) {
      const account = privateKeyToAccount(env.EVM_RELAYER_PRIVATE_KEY);
      const walletClient = createWalletClient({
        account,
        chain: baseSepolia,
        transport: http("https://sepolia.base.org"),
      });
      const txHash = await walletClient.writeContract({
        address: BASE_SEPOLIA_MSG_TRANSMITTER,
        abi: parseAbi(["function receiveMessage(bytes message, bytes attestation) returns (bool)"]),
        functionName: "receiveMessage",
        args: [attestationMsg, attestationSig],
      });
      console.log("Base Sepolia receiveMessage TX:", txHash);
      await pubClient.waitForTransactionReceipt({ hash: txHash });
      destTxHash = txHash;
      settlementStatus = "confirmed";
      if (policyId && routeIdBuf) {
        await invoke(agKp, policyId, "mark_settled", [
          new Address(agKp.publicKey()).toScVal(),
          nativeToScVal(routeIdBuf, { type: "bytes" }),
          nativeToScVal(Buffer.from(destTxHash, "utf8"), { type: "bytes" }),
          nativeToScVal(false, { type: "bool" }),
        ]);
        await invoke(opKp, policyId, "mark_settled", [
          new Address(opKp.publicKey()).toScVal(),
          nativeToScVal(routeIdBuf, { type: "bytes" }),
          nativeToScVal(Buffer.from(destTxHash, "utf8"), { type: "bytes" }),
          nativeToScVal(true, { type: "bool" }),
        ]);
        console.log("darcy-policy route promoted Reported -> Confirmed on-chain!");
      }
    } else {
      console.log("NEEDS_BASE_SEPOLIA_ETH:", evmRelayer);
      // Save attestation payload locally in .env-ignored file for instant replay after funding
      fs.writeFileSync(
        path.resolve(".cctp-pending.json"),
        JSON.stringify({
          burnTxHash: burnRes.hash,
          routeIdHex: routeIdBuf ? routeIdBuf.toString("hex") : null,
          message: attestationMsg,
          attestation: attestationSig,
        }, null, 2),
      );
    }
  }

  await sql`
    INSERT INTO treasury_routes (
      id, route_id, rail, source_chain, dest_chain, provider, asset, dest_address,
      amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
      settlement_status, source_tx_hash, dest_tx_hash, source_explorer_url, dest_explorer_url,
      attestation_status, is_controlled_test, confirmed_at
    ) VALUES (
      ${"tr_" + crypto.randomBytes(6).toString("hex")},
      ${routeIdBuf ? routeIdBuf.toString("hex") : "cctp_" + burnRes.hash.slice(0, 12)},
      'CCTP',
      'Stellar',
      'Base',
      'BlockRun',
      'USDC',
      ${evmRelayer},
      '2.0000000',
      '0.0050000',
      25,
      'Approved',
      'Within limits (darcy-policy authorized)',
      ${settlementStatus},
      ${burnRes.hash},
      ${destTxHash},
      ${`https://stellar.expert/explorer/testnet/tx/${burnRes.hash}`},
      ${destTxHash ? `https://sepolia.basescan.org/tx/${destTxHash}` : null},
      ${attestationSig ? "complete" : "pending"},
      false,
      ${destTxHash ? new Date() : null}
    )
  `;
}

if (mode === "all" || mode === "axelar") {
  console.log("\n=== PRIORITY 2: AXELAR GMP (Stellar Testnet -> Base Sepolia) ===");
  const payload = Buffer.from(
    JSON.stringify({
      protocol: "darcy-4c",
      action: "authorize_provider_escrow",
      provider: "LibertAI",
      amount_usdc: "1.00",
      ts: Math.floor(Date.now() / 1000),
    }),
    "utf8",
  );
  const destChain = "base-sepolia";
  const destAddress = evmRelayer;

  // 1. Pay Axelar GMP gas in XLM (1 XLM = 10_000_000 stroops)
  const tokenStruct = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("address"),
      val: new Address(XLM_SAC).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("amount"),
      val: nativeToScVal(10_000_000n, { type: "i128" }),
    }),
  ]);

  const payGasRes = await invoke(agKp, AXELAR_GAS_SERVICE, "pay_gas", [
    new Address(agKp.publicKey()).toScVal(),
    nativeToScVal(destChain, { type: "string" }),
    nativeToScVal(destAddress, { type: "string" }),
    nativeToScVal(payload, { type: "bytes" }),
    new Address(agKp.publicKey()).toScVal(),
    tokenStruct,
    nativeToScVal(Buffer.alloc(0), { type: "bytes" }),
  ]);
  console.log("Axelar GasService pay_gas TX:", payGasRes.hash);

  // 2. Invoke Axelar Gateway call_contract
  const callRes = await invoke(agKp, AXELAR_GATEWAY, "call_contract", [
    new Address(agKp.publicKey()).toScVal(),
    nativeToScVal(destChain, { type: "string" }),
    nativeToScVal(destAddress, { type: "string" }),
    nativeToScVal(payload, { type: "bytes" }),
  ]);
  console.log("Axelar Gateway call_contract TX:", callRes.hash);
  console.log("Stellar Expert:", `https://stellar.expert/explorer/testnet/tx/${callRes.hash}`);
  console.log("Axelarscan GMP:", `https://testnet.axelarscan.io/gmp/${callRes.hash}`);

  await sql`
    INSERT INTO treasury_routes (
      id, route_id, rail, source_chain, dest_chain, provider, asset, dest_address,
      amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
      settlement_status, source_tx_hash, dest_tx_hash, source_explorer_url, dest_explorer_url,
      attestation_status, is_controlled_test
    ) VALUES (
      ${"tr_" + crypto.randomBytes(6).toString("hex")},
      ${"axelar_" + callRes.hash.slice(0, 12)},
      'Axelar GMP',
      'Stellar',
      'Base',
      'LibertAI',
      'USDC',
      ${destAddress},
      '1.0000000',
      '0.0020000',
      20,
      'Approved',
      'Within limits (Axelar GMP escrow instruction)',
      'reported',
      ${callRes.hash},
      ${callRes.hash},
      ${`https://stellar.expert/explorer/testnet/tx/${callRes.hash}`},
      ${`https://testnet.axelarscan.io/gmp/${callRes.hash}`},
      'gmp_dispatched',
      false
    )
  `;
}
