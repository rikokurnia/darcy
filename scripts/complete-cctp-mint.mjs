import fs from "node:fs";
import path from "node:path";
import { Address, Contract, Keypair, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { createPublicClient, createWalletClient, http, parseAbi, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { neon } from "@neondatabase/serverless";

const BASE_SEPOLIA_MSG_TRANSMITTER = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275";
const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";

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

const pending = JSON.parse(fs.readFileSync(path.resolve(".cctp-pending.json"), "utf8"));
const account = privateKeyToAccount(env.EVM_RELAYER_PRIVATE_KEY);
const pubClient = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org") });
const ethBal = await pubClient.getBalance({ address: account.address });
console.log("Relayer:", account.address, "Balance:", formatEther(ethBal), "ETH");
if (ethBal < 100000000000000n) {
  throw new Error(`Insufficient Base Sepolia ETH on ${account.address}. Fund at least 0.001 ETH and re-run.`);
}

const walletClient = createWalletClient({
  account,
  chain: baseSepolia,
  transport: http("https://sepolia.base.org"),
});

const txHash = await walletClient.writeContract({
  address: BASE_SEPOLIA_MSG_TRANSMITTER,
  abi: parseAbi(["function receiveMessage(bytes message, bytes attestation) returns (bool)"]),
  functionName: "receiveMessage",
  args: [pending.message, pending.attestation],
});
console.log("Base Sepolia CCTP receiveMessage TX:", txHash);
await pubClient.waitForTransactionReceipt({ hash: txHash });
console.log("BaseScan:", `https://sepolia.basescan.org/tx/${txHash}`);

// Update darcy-policy on Stellar Testnet: Reported -> Confirmed
const server = new rpc.Server(RPC_URL);
const agKp = Keypair.fromSecret(env.AGENT_STELLAR_SECRET);
const opKp = Keypair.fromSecret(env.OPERATOR_STELLAR_SECRET);
const policyId = env.NEXT_PUBLIC_DARCY_POLICY_CONTRACT_ID;

async function invoke(kp, method, args) {
  const acc = await server.getAccount(kp.publicKey());
  const contract = new Contract(policyId);
  const tx = new TransactionBuilder(acc, { fee: "200000", networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(method, ...args))
    .setTimeout(180)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") return sent.hash;
  }
  throw new Error("Timeout confirming mark_settled");
}

if (policyId && pending.routeIdHex) {
  const routeIdBuf = Buffer.from(pending.routeIdHex, "hex");
  const r1 = await invoke(agKp, "mark_settled", [
    new Address(agKp.publicKey()).toScVal(),
    nativeToScVal(routeIdBuf, { type: "bytes" }),
    nativeToScVal(Buffer.from(txHash, "utf8"), { type: "bytes" }),
    nativeToScVal(false, { type: "bool" }),
  ]);
  const r2 = await invoke(opKp, "mark_settled", [
    new Address(opKp.publicKey()).toScVal(),
    nativeToScVal(routeIdBuf, { type: "bytes" }),
    nativeToScVal(Buffer.from(txHash, "utf8"), { type: "bytes" }),
    nativeToScVal(true, { type: "bool" }),
  ]);
  console.log("darcy-policy Reported TX:", r1, "Confirmed TX:", r2);
}

const sql = neon(env.DATABASE_URL);
await sql`
  UPDATE treasury_routes
  SET dest_tx_hash = ${txHash},
      dest_explorer_url = ${`https://sepolia.basescan.org/tx/${txHash}`},
      settlement_status = 'confirmed',
      confirmed_at = NOW()
  WHERE source_tx_hash = ${pending.burnTxHash}
`;
console.log("Neon Public Books updated with Base Sepolia destination proof!");
