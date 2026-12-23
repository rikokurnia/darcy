import { describe, expect, it } from "vitest";
import { formatUsdc } from "../lib/usdc";

describe("USDC presentation", () => {
  it.each([null, undefined, "", "  ", "invalid", NaN, Infinity])(
    "keeps missing or invalid amounts distinct from zero (%s)",
    (value) => expect(formatUsdc(value)).toBe("—"),
  );

  it.each([
    ["0.0000000", "0.00", "0.00"],
    ["6.0000", "6.00", "6.00"],
    ["12480.5000000", "12,480.50", "12,480.50"],
    ["0.0120000", "0.01", "0.012"],
    ["0.0099999", "<0.01", "0.0099999"],
    ["0.0000001", "<0.01", "0.0000001"],
    ["-0.0000001", "−<0.01", "-0.0000001"],
  ])("formats %s for cards and receipts", (amount, compact, exact) => {
    expect(formatUsdc(amount, true)).toBe(compact);
    expect(formatUsdc(amount)).toBe(exact);
  });
});
