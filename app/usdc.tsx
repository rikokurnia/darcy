import { formatUsdc, type Amount } from "../lib/usdc";

export function Usdc({ value, compact = false }: { value: Amount; compact?: boolean }) {
  const exact = formatUsdc(value);
  if (exact === "—") return <span aria-label="Unavailable">—</span>;
  const displayed = formatUsdc(value, compact);
  const length = displayed.length;
  return (
    <span
      className="usdc-amount"
      data-size={length > 9 ? "long" : length > 6 ? "medium" : "short"}
      title={displayed === exact ? undefined : exact + " USDC"}
    >
      <img alt="" width="18" height="18" src="/marks/usdc.svg" />
      <span aria-hidden="true">{displayed}</span>
      <span aria-hidden="true" className="usdc-unit">USDC</span>
      <span className="usdc-exact">{exact} USDC</span>
    </span>
  );
}
