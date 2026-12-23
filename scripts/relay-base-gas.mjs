import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia, baseSepolia } from "viem/chains";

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

const account = privateKeyToAccount(env.EVM_RELAYER_PRIVATE_KEY);
const l1Pub = createPublicClient({ chain: sepolia, transport: http("https://ethereum-sepolia-rpc.publicnode.com") });
const l1Wallet = createWalletClient({
  account,
  chain: sepolia,
  transport: http("https://ethereum-sepolia-rpc.publicnode.com"),
});
const basePub = createPublicClient({ chain: baseSepolia, transport: http("https://sepolia.base.org") });

const qRes = await fetch("https://api.testnets.relay.link/quote", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    user: account.address,
    originChainId: 11155111,
    destinationChainId: 84532,
    originCurrency: "0x0000000000000000000000000000000000000000",
    destinationCurrency: "0x0000000000000000000000000000000000000000",
    amount: "15000000000000000",
    tradeType: "EXACT_INPUT",
  }),
});
const quote = await qRes.json();
const txData = quote?.steps?.[0]?.items?.[0]?.data;
if (!txData?.to) throw new Error("No Relay tx data: " + JSON.stringify(quote).slice(0, 300));

const hash = await l1Wallet.sendTransaction({
  to: txData.to,
  data: txData.data,
  value: BigInt(txData.value || "0"),
});
console.log("Relay Sepolia -> Base Sepolia TX:", hash);
await l1Pub.waitForTransactionReceipt({ hash });

for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const bal = await basePub.getBalance({ address: account.address });
  console.log(`Base Sepolia poll #${i + 1}:`, formatEther(bal), "ETH");
  if (bal > 100000000000000n) break;
}
