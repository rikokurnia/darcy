import { formatUsdc, type Amount } from "../lib/usdc";

export function Usdc({ value, compact = false }: { value: Amount; compact?: boolean }) {
  const exact = formatUsdc(value);
  if (exact === "—") return <span aria-label="Unavailable">—</span>;
  const displayed = formatUsdc(value, compact);
  return (
    <span className="usdc-amount" title={displayed === exact ? undefined : exact + " USDC"}>
      <img alt="" width="18" height="18" src="/marks/usdc.svg" />
      {displayed} <span className="usdc-unit">USDC</span>
    </span>
  );
}
