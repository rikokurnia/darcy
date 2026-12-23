import { createPublicClient, http, parseAbi, formatUnits } from "viem";
import {
  base,
  baseSepolia,
  arbitrum,
  arbitrumSepolia,
  polygon,
  polygonAmoy,
} from "viem/chains";
import { getCrossChainDestinations, type NetworkMode } from "./config";

const ERC20_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
]);

export async function readEvmUsdcBalance(
  chainKey: "Base" | "Arbitrum" | "Polygon",
  address: string,
  network: NetworkMode = "testnet",
): Promise<number> {
  if (!address || !address.startsWith("0x")) return 0;
  try {
    const dests = getCrossChainDestinations(network);
    const cfg = dests[chainKey];
    const chain =
      network === "mainnet"
        ? chainKey === "Base"
          ? base
          : chainKey === "Arbitrum"
            ? arbitrum
            : polygon
        : chainKey === "Base"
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
    return 0;
  }
}

export async function readSolanaUsdcBalance(
  ownerPubkey?: string,
  network: NetworkMode = "testnet",
): Promise<number> {
  if (!ownerPubkey) return 0;
  try {
    const dests = getCrossChainDestinations(network);
    const res = await fetch(dests.Solana.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTokenAccountsByOwner",
        params: [
          ownerPubkey,
          { mint: dests.Solana.usdcAddress },
          { encoding: "jsonParsed" },
        ],
      }),
    });
    const json = await res.json();
    const accounts = json?.result?.value || [];
    let total = 0;
    for (const acc of accounts) {
      total += Number(acc?.account?.data?.parsed?.info?.tokenAmount?.uiAmount || 0);
    }
    return total;
  } catch {
    return 0;
  }
}

export const readSolanaDevnetUsdcBalance = (ownerPubkey?: string) =>
  readSolanaUsdcBalance(ownerPubkey, "testnet");

export async function readAllProviderChainBalances(
  evmAddress: string,
  solanaAddress?: string,
  network: NetworkMode = "testnet",
) {
  const [baseBal, arbitrumBal, polygonBal, solanaBal] = await Promise.all([
    readEvmUsdcBalance("Base", evmAddress, network),
    readEvmUsdcBalance("Arbitrum", evmAddress, network),
    readEvmUsdcBalance("Polygon", evmAddress, network),
    readSolanaUsdcBalance(solanaAddress, network),
  ]);
  return {
    Base: baseBal,
    Arbitrum: arbitrumBal,
    Polygon: polygonBal,
    Solana: solanaBal,
  };
}
