import { createPublicClient, http, parseAbi, formatUnits } from "viem";
import { baseSepolia, arbitrumSepolia, polygonAmoy } from "viem/chains";
import { CROSS_CHAIN_DESTINATIONS } from "./config";

const ERC20_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
]);

export async function readEvmUsdcBalance(
  chainKey: "Base" | "Arbitrum" | "Polygon",
  address: string,
): Promise<number | null> {
  if (!address || !address.startsWith("0x")) return null;
  try {
    const cfg = CROSS_CHAIN_DESTINATIONS[chainKey];
    const chain =
      chainKey === "Base"
        ? baseSepolia
        : chainKey === "Arbitrum"
          ? arbitrumSepolia
          : polygonAmoy;
    const client = createPublicClient({
      chain,
      transport: http(cfg.rpcUrl, { timeout: 6000 }),
    });
    const bal = await client.readContract({
      address: cfg.usdcAddress as `0x${string}`,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [address as `0x${string}`],
    });
    return Number(formatUnits(bal, 6));
  } catch {
    return null;
  }
}

export async function readSolanaDevnetUsdcBalance(ownerPubkey?: string): Promise<number | null> {
  if (!ownerPubkey) return null;
  try {
    const res = await fetch(CROSS_CHAIN_DESTINATIONS.Solana.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTokenAccountsByOwner",
        params: [
          ownerPubkey,
          { mint: CROSS_CHAIN_DESTINATIONS.Solana.usdcAddress },
          { encoding: "jsonParsed" },
        ],
      }),
    });
    const json = await res.json();
    const accounts = json?.result?.value;
    if (!res.ok || !Array.isArray(accounts)) return null;
    let total = 0;
    for (const acc of accounts) {
      total += Number(acc?.account?.data?.parsed?.info?.tokenAmount?.uiAmount || 0);
    }
    return total;
  } catch {
    return null;
  }
}

export async function readAllProviderChainBalances(evmAddress: string, solanaAddress?: string) {
  const [base, arbitrum, polygon, solana] = await Promise.all([
    readEvmUsdcBalance("Base", evmAddress),
    readEvmUsdcBalance("Arbitrum", evmAddress),
    readEvmUsdcBalance("Polygon", evmAddress),
    readSolanaDevnetUsdcBalance(solanaAddress),
  ]);
  return { Base: base, Arbitrum: arbitrum, Polygon: polygon, Solana: solana };
}
