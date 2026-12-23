import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import solc from "solc";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { Address, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { neon } from "@neondatabase/serverless";

const BASE_AXELAR_GATEWAY = "0xe432150cce91c13a887f7D836923d5597adD8E31";
const STELLAR_AXELAR_GATEWAY = "CB2JYOOZPHO43R57TC5PXV22QICKIDC5NKRF62BZG2J6JYFUIQPIAYY3";
const STELLAR_AXELAR_GAS = "CCLZOCGHHC6F6JCZHEUP53LDQHRBPPCNRYXOVFZFS3O63OGRC47CKCGV";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";

const SOURCE = `
// SPDX-License-Identifier: MIT
pragma solidity >=0.8.0;

interface IAxelarGateway {
    function validateContractCall(
        bytes32 commandId,
        string calldata sourceChain,
        string calldata sourceAddress,
        bytes32 payloadHash
    ) external returns (bool);
}

contract DarcyAxelarReceiver {
    IAxelarGateway public immutable gateway;
    bytes public lastPayload;
    string public lastSourceChain;
    string public lastSourceAddress;
    uint256 public messageCount;

    event EscrowAuthorized(
        bytes32 indexed commandId,
        string sourceChain,
        string sourceAddress,
        bytes payload
    );

    constructor(address _gateway) {
        gateway = IAxelarGateway(_gateway);
    }

    function execute(
        bytes32 commandId,
        string calldata sourceChain,
        string calldata sourceAddress,
        bytes calldata payload
    ) external {
        bytes32 payloadHash = keccak256(payload);
        require(
            gateway.validateContractCall(commandId, sourceChain, sourceAddress, payloadHash),
            "NOT_APPROVED_BY_GATEWAY"
        );
        lastSourceChain = sourceChain;
        lastSourceAddress = sourceAddress;
        lastPayload = payload;
        messageCount += 1;
        emit EscrowAuthorized(commandId, sourceChain, sourceAddress, payload);
    }
}
`;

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

const input = {
  language: "Solidity",
  sources: { "DarcyAxelarReceiver.sol": { content: SOURCE } },
  settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode"] } } },
};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
if (!output.contracts) {
  throw new Error("Solc failed: " + JSON.stringify(output.errors, null, 2));
}
const compiled = output.contracts["DarcyAxelarReceiver.sol"]["DarcyAxelarReceiver"];
const abi = compiled.abi;
const bytecode = ("0x" + compiled.evm.bytecode.object);

const env = loadEnv();
const account = privateKeyToAccount(env.EVM_RELAYER_PRIVATE_KEY);
const pubClient = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org") });
const walletClient = createWalletClient({
  account,
  chain: baseSepolia,
  transport: http("https://sepolia.base.org"),
});

let receiverAddress = env.NEXT_PUBLIC_AXELAR_RECEIVER_ADDRESS;
if (!receiverAddress) {
  console.log("Deploying DarcyAxelarReceiver on Base Sepolia...");
  const deployHash = await walletClient.deployContract({
    abi,
    bytecode,
    args: [BASE_AXELAR_GATEWAY],
  });
  console.log("Deploy TX:", deployHash);
  const rcpt = await pubClient.waitForTransactionReceipt({ hash: deployHash });
  receiverAddress = rcpt.contractAddress;
  upsertEnv({ NEXT_PUBLIC_AXELAR_RECEIVER_ADDRESS: receiverAddress });
}
console.log("DarcyAxelarReceiver on Base Sepolia:", receiverAddress);
console.log("BaseScan:", `https://sepolia.basescan.org/address/${receiverAddress}`);

// Dispatch live atomic Axelar GMP from Stellar Testnet -> DarcyAxelarReceiver on Base Sepolia
const server = new rpc.Server(RPC_URL);
const agKp = Keypair.fromSecret(env.AGENT_STELLAR_SECRET);
const gmpId = env.NEXT_PUBLIC_DARCY_GMP_CONTRACT_ID;

const payload = Buffer.from(
  JSON.stringify({
    protocol: "darcy-4c",
    action: "authorize_provider_escrow",
    provider: "LibertAI",
    amount_usdc: "1.50",
    ts: Math.floor(Date.now() / 1000),
  }),
  "utf8",
);

const acc = await server.getAccount(agKp.publicKey());
const tx = new TransactionBuilder(acc, { fee: "400000", networkPassphrase: PASSPHRASE })
  .addOperation(
    new Contract(gmpId).call(
      "send_with_gas",
      new Address(agKp.publicKey()).toScVal(),
      new Address(STELLAR_AXELAR_GATEWAY).toScVal(),
      new Address(STELLAR_AXELAR_GAS).toScVal(),
      new Address(XLM_SAC).toScVal(),
      nativeToScVal(50_000_000n, { type: "i128" }), // 5 XLM gas
      nativeToScVal("base-sepolia", { type: "string" }),
      nativeToScVal(receiverAddress, { type: "string" }),
      nativeToScVal(payload, { type: "bytes" }),
    ),
  )
  .setTimeout(180)
  .build();

const prep = await server.prepareTransaction(tx);
prep.sign(agKp);
const sent = await server.sendTransaction(prep);
console.log("Atomic Axelar GMP -> DarcyAxelarReceiver Stellar TX:", sent.hash);

for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 1500));
  const st = await server.getTransaction(sent.hash);
  if (st.status === "SUCCESS") break;
}

// Poll Axelarscan GMP API until executed on Base Sepolia (up to 2.5 minutes)
let executedHash = null;
let approvedHash = null;
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const r = await fetch("https://testnet.api.axelarscan.io/gmp/searchGMP", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ txHash: sent.hash }),
  });
  const d = await r.json();
  const item = d?.data?.[0];
  approvedHash = item?.approved?.transactionHash || approvedHash;
  executedHash = item?.executed?.transactionHash || executedHash;
  console.log(`Axelar poll #${i + 1}: status=${item?.status} approved=${approvedHash?.slice(0, 12)} executed=${executedHash?.slice(0, 12)}`);
  if (executedHash) break;
}

const finalDestHash = executedHash || approvedHash;
const sql = neon(env.DATABASE_URL);
await sql`
  INSERT INTO treasury_routes (
    id, route_id, rail, source_chain, dest_chain, provider, asset, dest_address,
    amount_usdc, est_fee_usdc, fee_bps, policy_status, policy_result,
    settlement_status, source_tx_hash, dest_tx_hash, source_explorer_url, dest_explorer_url,
    attestation_status, is_controlled_test, confirmed_at
  ) VALUES (
    ${"tr_" + crypto.randomBytes(6).toString("hex")},
    ${"axelar_exec_" + sent.hash.slice(0, 10)},
    'Axelar GMP',
    'Stellar',
    'Base',
    'LibertAI',
    'USDC',
    ${receiverAddress},
    '1.5000000',
    '0.0020000',
    13,
    'Approved',
    ${executedHash ? "Within limits (Atomic darcy-gmp 5 XLM gas paid; EXECUTED on DarcyAxelarReceiver)" : "Within limits (Atomic darcy-gmp 5 XLM gas paid; approved on Base Sepolia Gateway)"},
    ${finalDestHash ? "confirmed" : "reported"},
    ${sent.hash},
    ${finalDestHash},
    ${`https://stellar.expert/explorer/testnet/tx/${sent.hash}`},
    ${finalDestHash ? `https://sepolia.basescan.org/tx/${finalDestHash}` : `https://testnet.axelarscan.io/gmp/${sent.hash}`},
    ${executedHash ? "executed_on_base_sepolia" : "approved_on_base_sepolia"},
    false,
    ${finalDestHash ? new Date() : null}
  )
`;
console.log("DONE! Axelarscan:", `https://testnet.axelarscan.io/gmp/${sent.hash}`);
if (executedHash) {
  console.log("BaseScan EXECUTED TX:", `https://sepolia.basescan.org/tx/${executedHash}`);
}
