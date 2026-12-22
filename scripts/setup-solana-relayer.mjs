import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount } from "@solana/spl-token";
import { createPublicClient, http, formatEther, formatUnits, parseAbi } from "viem";
import { polygonAmoy } from "viem/chains";

const envPath = path.resolve(".env.local");
let rawEnv = fs.readFileSync(envPath, "utf8");

function getEnvMap(txt) {
  return Object.fromEntries(
    txt
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => {
        const i = l.indexOf("=");
        return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
      }),
  );
}

let env = getEnvMap(rawEnv);

// 1. Setup Solana Devnet relayer keypair (secret ONLY in .env.local)
let solKp;
if (env.SOLANA_RELAYER_SECRET_JSON) {
  solKp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env.SOLANA_RELAYER_SECRET_JSON)));
} else {
  solKp = Keypair.generate();
  const additions = [
    `SOLANA_RELAYER_SECRET_JSON=${JSON.stringify(Array.from(solKp.secretKey))}`,
    `NEXT_PUBLIC_SOLANA_RELAYER_ADDRESS=${solKp.publicKey.toBase58()}`,
  ];
  rawEnv = rawEnv.trimEnd() + "\n" + additions.join("\n") + "\n";
  fs.writeFileSync(envPath, rawEnv, "utf8");
  env = getEnvMap(rawEnv);
}

console.log("Solana Devnet Relayer:", solKp.publicKey.toBase58());

const conn = new Connection("https://api.devnet.solana.com", "confirmed");
let solBal = await conn.getBalance(solKp.publicKey);
console.log("Current Devnet SOL:", solBal / LAMPORTS_PER_SOL);

if (solBal < 0.5 * LAMPORTS_PER_SOL) {
  try {
    console.log("Requesting 1 SOL Devnet airdrop...");
    const sig = await conn.requestAirdrop(solKp.publicKey, 1 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
    solBal = await conn.getBalance(solKp.publicKey);
    console.log("Airdrop confirmed! TX:", sig, "| New SOL:", solBal / LAMPORTS_PER_SOL);
  } catch (e) {
    console.log("Devnet RPC airdrop failed:", e.message);
  }
}

const SOL_USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
if (solBal >= 0.05 * LAMPORTS_PER_SOL) {
  const ata = await getOrCreateAssociatedTokenAccount(conn, solKp, SOL_USDC_MINT, solKp.publicKey);
  console.log("Solana Devnet USDC ATA:", ata.address.toBase58(), "| Balance:", Number(ata.amount) / 1e6, "USDC");
  console.log("ATA hex (bytes32 for CCTP mint_recipient):", Buffer.from(ata.address.toBytes()).toString("hex"));
}

// 2. Test Polygon Amoy reliable publicnode RPC
try {
  const c = createPublicClient({
    chain: polygonAmoy,
    transport: http("https://polygon-amoy-bor-rpc.publicnode.com", { timeout: 8000 }),
  });
  const evm = env.NEXT_PUBLIC_EVM_RELAYER_ADDRESS;
  const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
  const [nat, tok] = await Promise.all([
    c.getBalance({ address: evm }),
    c.readContract({
      address: "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582",
      abi: erc20,
      functionName: "balanceOf",
      args: [evm],
    }),
  ]);
  console.log("Polygon Amoy (publicnode) | POL:", formatEther(nat), "| USDC:", formatUnits(tok, 6));
} catch (e) {
  console.log("Polygon Amoy publicnode ERR:", e.message);
}
