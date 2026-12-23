// The DefiLlama feed covers many assets with the same symbol. Pin each reserve
// to its market ID and Stellar mainnet USDC token, independent of ranking.
const stellarUsdc = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
export const blendPools = [
  { id: "ecf788e3-d2ef-4fdd-9ece-8a2d96226ddf", name: "Fixed Pool" },
  { id: "48c597dc-9367-4b4a-aa10-49b9755c4c2e", name: "YieldBlox Pool" },
] as const;

export type BlendRate = { id: string; apy: number; tvlUsd: number };
export type BlendSnapshot = { rates: BlendRate[]; checkedAt: number };

export function parseBlendRates(feed: unknown): BlendRate[] {
  if (!feed || typeof feed !== "object" || !("data" in feed) || !Array.isArray(feed.data)) return [];
  const rows: unknown[] = feed.data;
  return blendPools.flatMap(({ id }) => {
    const pool = rows.find((r): r is Record<string, unknown> =>
      !!r && typeof r === "object" && "pool" in r && r.pool === id
    );
    if (!pool || pool.chain !== "Stellar" || pool.project !== "blend-pools-v2" ||
      pool.symbol !== "USDC" || !Array.isArray(pool.underlyingTokens) ||
      pool.underlyingTokens.length !== 1 || pool.underlyingTokens[0] !== stellarUsdc ||
      typeof pool.apy !== "number" || !Number.isFinite(pool.apy) ||
      typeof pool.tvlUsd !== "number" || !Number.isFinite(pool.tvlUsd) || pool.tvlUsd < 0) return [];
    return [{ id, apy: pool.apy, tvlUsd: pool.tvlUsd }];
  });
}

// The upstream APY is already expressed in percent, not a fraction.
export function formatApy(apy: number) {
  const magnitude = Math.abs(apy);
  if (magnitude > 0 && magnitude < 0.00001) return apy < 0 ? ">−0.00001%" : "<0.00001%";
  if (magnitude > 0 && magnitude < 0.01) return Number(apy.toFixed(5)) + "%";
  return apy.toFixed(2) + "%";
}

export const formatTvl = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumSignificantDigits: 3,
});
