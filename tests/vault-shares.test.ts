import { describe, expect, it } from "vitest";
import { redemptionValue, sharesForWithdrawal } from "../lib/vault-shares";

describe("USDC share redemption", () => {
  const pool = { total_principal: 100_0000000n, total_yield_available: 25_0000000n, total_shares: 100_0000000n };
  it("uses the funded share price for partial redemptions", () => {
    expect(sharesForWithdrawal(5_0000000n, 10_0000000n, pool)).toBe(4_0000000n);
  });
  it("redeems every owned share for a full withdrawal", () => {
    const owned = 4_8000000n;
    const value = redemptionValue(owned, pool);
    expect(value).toBe(6_0000000n);
    expect(sharesForWithdrawal(value, owned, pool)).toBe(owned);
  });
  it("rejects overdraws, empty positions and unrepresentable payouts", () => {
    expect(() => sharesForWithdrawal(6_0000001n, 4_8000000n, pool)).toThrow();
    expect(() => sharesForWithdrawal(1n, 0n, pool)).toThrow();
    expect(() => sharesForWithdrawal(4n, 10n, pool)).toThrow();
    expect(redemptionValue(0n, { total_principal: 0n, total_yield_available: 0n, total_shares: 0n })).toBe(0n);
  });
  it("round-trips every attainable partial payout with integer precision", () => {
    for (const yieldAmount of [0n, 1n, 100n, 500n]) {
      const small = { total_principal: 1000n, total_yield_available: yieldAmount, total_shares: 1000n };
      for (let shares = 1n; shares <= 100n; shares++) {
        const target = redemptionValue(shares, small);
        expect(sharesForWithdrawal(target, 100n, small)).toBe(shares);
      }
    }
  });
});
