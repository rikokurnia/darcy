import fs from "node:fs";
import path from "node:path";
import { createPublicClient, http, formatEther, formatUnits, parseAbi } from "viem";
import { baseSepolia, arbitrumSepolia, polygonAmoy } from "viem/chains";
import { Horizon } from "@stellar/stellar-sdk";

const envPath = path.resolve(".env.local");
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
    }),
);

const evm = env.NEXT_PUBLIC_EVM_RELAYER_ADDRESS;
console.log("EVM Relayer:", evm);

const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const chains = [
  ["Base Sepolia", baseSepolia, "https://sepolia.base.org", "0x036CbD53842c5426634e7929541eC2318f3dCF7e"],
  ["Arbitrum Sepolia", arbitrumSepolia, "https://sepolia-rollup.arbitrum.io/rpc", "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d"],
  ["Polygon Amoy", polygonAmoy, "https://polygon-amoy-bor-rpc.publicnode.com", "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582"],
];

for (const [name, ch, rpc, usdc] of chains) {
  try {
    const c = createPublicClient({ chain: ch, transport: http(rpc, { timeout: 8000 }) });
    const [nat, tok] = await Promise.all([
      c.getBalance({ address: evm }),
      c.readContract({ address: usdc, abi: erc20, functionName: "balanceOf", args: [evm] }),
    ]);
    console.log(name, "| Native:", formatEther(nat), "| USDC:", formatUnits(tok, 6));
  } catch (e) {
    console.log(name, "ERR:", e.message);
  }
}

const h = new Horizon.Server("https://horizon-testnet.stellar.org");
for (const [label, addr] of [
  ["Operator", env.NEXT_PUBLIC_OPERATOR_STELLAR_ADDRESS],
  ["Agent", env.NEXT_PUBLIC_AGENT_STELLAR_ADDRESS],
  ["DemoUser", env.NEXT_PUBLIC_DEMO_USER_STELLAR_ADDRESS],
]) {
  const acc = await h.loadAccount(addr);
  const xlm = acc.balances.find((b) => b.asset_type === "native")?.balance || "0";
  const usdc =
    acc.balances.find(
      (b) => b.asset_code === "USDC" && b.asset_issuer === "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    )?.balance || "0";
  console.log("Stellar", label, addr, "| XLM:", xlm, "| Circle USDC:", usdc);
}
