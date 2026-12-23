const balanceFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const preciseFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 7,
});

export type Amount = string | number | null | undefined;

// Keep sub-cent activity visible. Receipts retain Stellar's seven-digit precision.
export function formatUsdc(value: Amount, compact = false) {
  if (value == null || String(value).trim() === "") return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  if (amount !== 0 && Math.abs(amount) < (compact ? 0.01 : 0.0000001)) {
    return (amount < 0 ? "−" : "") + (compact ? "<0.01" : "<0.0000001");
  }
  return (compact ? balanceFormat : preciseFormat).format(amount);
}
