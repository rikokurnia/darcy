import { describe, expect, it } from "vitest";
import { blendPools, formatApy, formatTvl, parseBlendRates } from "../lib/blend-markets";

const fixed = {
  pool: blendPools[0].id, project: "blend-pools-v2", chain: "Stellar", symbol: "USDC",
  underlyingTokens: ["CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75"],
  apy: 0.00051, tvlUsd: 9453405,
};
const yieldBlox = { ...fixed, pool: blendPools[1].id, apy: 3.04407, tvlUsd: 17341 };

describe("Blend USDC markets", () => {
  it("identifies the two reserves independent of feed order or TVL", () => {
    expect(parseBlendRates({ data: [yieldBlox, null, { ...fixed, pool: "other" }, fixed] }))
      .toEqual([
        { id: fixed.pool, apy: fixed.apy, tvlUsd: fixed.tvlUsd },
        { id: yieldBlox.pool, apy: yieldBlox.apy, tvlUsd: yieldBlox.tvlUsd },
      ]);
  });
  it.each([{ apy: null }, { apy: Infinity }, { tvlUsd: -1 }, { chain: "Base" },
    { project: "blend-v1" }, { symbol: "EURC" }, { underlyingTokens: ["different-issuer"] }])(
    "omits invalid data while keeping the other pool (%j)", (invalid) => {
      expect(parseBlendRates({ data: [{ ...fixed, ...invalid }, yieldBlox] }))
        .toEqual([{ id: yieldBlox.pool, apy: yieldBlox.apy, tvlUsd: yieldBlox.tvlUsd }]);
    }
  );
  it("does not manufacture data from a failed request", () => {
    expect(parseBlendRates({ error: "unavailable" })).toEqual([]);
  });
  it("shows tiny yields without converting percent values twice", () => {
    expect(formatApy(0)).toBe("0.00%");
    expect(formatApy(0.000001)).toBe("<0.00001%");
    expect(formatApy(fixed.apy)).toBe("0.00051%");
    expect(formatApy(yieldBlox.apy)).toBe("3.04%");
    expect(formatTvl.format(fixed.tvlUsd)).toBe("$9.45M");
    expect(formatTvl.format(yieldBlox.tvlUsd)).toBe("$17.3K");
  });
});
