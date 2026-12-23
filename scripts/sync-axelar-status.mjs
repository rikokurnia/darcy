import fs from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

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

const txHash = "894078bf11d5170879c0f979e3157a38536fc64a96e799e893af50d75c450154";
const res = await fetch("https://testnet.api.axelarscan.io/gmp/searchGMP", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ txHash }),
});
const data = await res.json();
const item = data?.data?.[0];
const destHash = item?.executed?.transactionHash || item?.approved?.transactionHash;
console.log("Axelarscan live status:", item?.status, "| Base Sepolia TX:", destHash);

if (destHash) {
  const sql = neon(env.DATABASE_URL);
  await sql`
    UPDATE treasury_routes
    SET dest_tx_hash = ${destHash},
        dest_explorer_url = ${`https://sepolia.basescan.org/tx/${destHash}`},
        settlement_status = 'confirmed',
        attestation_status = ${item?.executed?.transactionHash ? "executed_on_base_sepolia" : "approved_on_base_sepolia"},
        policy_result = 'Within limits (Atomic darcy-gmp 5 XLM gas paid; Axelar Gateway confirmed on Base Sepolia)',
        confirmed_at = NOW()
    WHERE source_tx_hash = ${txHash}
  `;
  console.log("Neon Public Books updated: Axelar GMP Confirmed ->", `https://sepolia.basescan.org/tx/${destHash}`);
}
