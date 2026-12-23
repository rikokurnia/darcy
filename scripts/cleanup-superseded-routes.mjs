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

const sql = neon(env.DATABASE_URL);
// Remove superseded early Axelar test rows (old separate-TX INSUFFICIENT_GAS row and intermediate EOA row)
await sql`
  DELETE FROM treasury_routes
  WHERE source_tx_hash IN (
    '700d3a5c8e32bcd41de0d8533b15b6663ca3de952fc20340387b9660e3f08e91',
    '894078bf11d5170879c0f979e3157a38536fc64a96e799e893af50d75c450154'
  )
`;
const rows = await sql`SELECT rail, dest_chain, amount_usdc, policy_status, settlement_status, source_tx_hash, dest_tx_hash FROM treasury_routes ORDER BY created_at DESC`;
console.log("Clean Neon Public Books rows:", rows.length);
for (const r of rows) {
  console.log(` - ${r.rail} | ${r.dest_chain} | ${Number(r.amount_usdc).toFixed(2)} | ${r.policy_status} | ${r.settlement_status} | src=${r.source_tx_hash?.slice(0,10)} | dst=${r.dest_tx_hash?.slice(0,10)}`);
}
