"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  ArrowRight,
  Check,
  CircleAlert,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { formatUsdc } from "../../lib/usdc";
import { BlendMarkets } from "../blend-markets";
import { Usdc } from "../usdc";
import { Panel, Metrics, Select, Brand } from "../ui";
import { useNetwork } from "../../lib/network-context";

interface TreasuryResponse {
  network: string;
  periodDays: number;
  operatorCashAvailable: boolean;
  operatorYieldAvailable: boolean;
  routeFeesAvailable: boolean;
  operatorCashUsdc: number;
  operatorYieldEarnedUsdc: number;
  operatorYieldAvailableUsdc: number;
  routeFeesCoveredUsdc: number;
  userVaultSeparatedUsdc: number;
  policy: {
    policyContractId: string;
    enforcementMode?: "server-enforced" | "on-chain";
    dailyCapUsdc: number;
    perTxCapUsdc: number;
    maxFeePercent: number;
    minReserveUsdc: number;
    spent24hUsdc: number;
    inFlightUsdc: number;
    contractCashUsdc: number;
    paused: boolean;
  } | null;
  providerBalances: Array<{
    provider: string;
    chain: string;
    testnetName: string;
    balanceUsdc: number | null;
    refillThresholdUsdc: number;
    rail: string;
    address: string | null;
  }>;
  routes: Array<{
    id: string;
    routeId: string;
    rail: string;
    sourceChain: string;
    destChain: string;
    provider: string;
    asset: string;
    amountUsdc: string;
    estFeeUsdc: string;
    policyStatus: string;
    policyErrorCode: number | null;
    policyResult: string;
    settlementStatus: string;
    sourceTxHash: string | null;
    destTxHash: string | null;
    sourceExplorerUrl: string | null;
    destExplorerUrl: string | null;
    createdAt: string;
  }>;
  fetchedAt: string;
}

function destExplorerLabel(rail: string, destChain: string, url: string) {
  if (url.includes("axelarscan.io")) return "Axelarscan";
  if (url.includes("solscan.io") || destChain === "Solana") return "Solscan";
  if (url.includes("arbiscan.io") || destChain === "Arbitrum") return "Arbiscan";
  if (url.includes("polygonscan.com") || destChain === "Polygon") return "PolygonScan";
  if (url.includes("basescan.org") || destChain === "Base") return "BaseScan";
  return rail === "Axelar GMP" ? "Axelarscan" : "Dest";
}

const periods = [
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
];

export default function Treasury() {
  const { network, isMainnet } = useNetwork();
  const [tab, setTab] = useState("Overview");
  const [periodLabel, setPeriodLabel] = useState(periods[1].label);
  const [data, setData] = useState<TreasuryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const days = periods.find((p) => p.label === periodLabel)?.days ?? 30;
  const books = tab === "Public Books";

  const current = useRef<AbortController | null>(null);
  const loadTreasury = useCallback(async () => {
    current.current?.abort();
    const request = new AbortController();
    current.current = request;
    setData((previous) => (previous?.periodDays === days && previous?.network === (isMainnet ? "mainnet" : "testnet")) ? previous : null);
    setLoading(true);
    try {
      const res = await fetch(`/api/treasury/status?days=${days}&network=${network}`, {
        cache: "no-store", signal: request.signal,
      });
      if (!res.ok) throw new Error("Failed to load treasury status");
      const result = await res.json();
      if (!request.signal.aborted) setData(result);
    } catch {
      if (!request.signal.aborted) setData(null);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [days, network, isMainnet]);

  useEffect(() => {
    void loadTreasury();
    return () => current.current?.abort();
  }, [loadTreasury]);

  const policy = data?.policy;

  return (
    <main aria-label="Treasury">
      <div className="hero treasury">
        <Metrics
          items={[
            { label: "Operator cash", value: <Usdc value={data?.operatorCashAvailable ? data.operatorCashUsdc : null} compact />, detail: "Current balance" },
            { label: "Operator yield", value: <Usdc value={data?.operatorYieldAvailable ? data.operatorYieldEarnedUsdc : null} compact />, detail: "All time" },
            { label: "Est. route fees", value: <Usdc value={data?.routeFeesAvailable && data.periodDays === days ? data.routeFeesCoveredUsdc : null} />, detail: "Confirmed · " + periodLabel.toLowerCase() },
          ]}
        />
        <div className="range">
          <Select
            value={periodLabel}
            change={setPeriodLabel}
            label="Date range"
            options={periods.map((p) => p.label)}
            icon={<CalendarDays />}
          />
          <small className="hero-note" role="status">
            {loading
              ? "Updating treasury…"
              : data
                ? `${isMainnet ? "Mainnet" : "Testnet"} · Date range covers fees and transfers.`
                : "Treasury data unavailable."}
          </small>
        </div>
      </div>

      <Panel tabs={["Overview", "Public Books"]} value={tab} change={setTab}>
        <BlendMarkets />
        {!books && data && (
          <div className="balances">
            {(data?.providerBalances || []).map((b) => (
              <div key={`${b.provider}-${b.chain}`}>
                <Brand name={b.provider} /> · <Brand name={b.chain} />
                <h2><Usdc value={b.balanceUsdc} compact /></h2>
                <div className="balance-health">
                  {b.balanceUsdc == null ? "Balance unavailable" : (
                    <span className={b.balanceUsdc < b.refillThresholdUsdc ? "needs-refill" : ""}>
                      {b.balanceUsdc < b.refillThresholdUsdc ? "Below threshold" : "Funded"}
                    </span>
                  )}
                  <small>Refill below {formatUsdc(b.refillThresholdUsdc)} USDC</small>
                </div>
                <small>{b.testnetName} · {b.rail}</small>
              </div>
            ))}
          </div>
        )}

        <div className={books ? "" : "split policy"}>
          {!books && (
            <aside>
              <h2>
                Spending policy{" "}
                <button
                  aria-label="Refresh treasury status"
                  onClick={loadTreasury}
                  disabled={loading}
                >
                  <RefreshCw />
                </button>
              </h2>
              {[
                [
                  "Daily cap",
                  policy ? `${formatUsdc(policy.dailyCapUsdc)} USDC` : loading ? "Loading…" : "—",
                ],
                [
                  "Per transfer",
                  policy ? `${formatUsdc(policy.perTxCapUsdc)} USDC` : loading ? "Loading…" : "—",
                ],
                [
                  "Max bridge fee",
                  policy ? `${policy.maxFeePercent.toFixed(2)}%` : loading ? "Loading…" : "—",
                ],
                [
                  "Min reserve",
                  policy ? `${formatUsdc(policy.minReserveUsdc)} USDC` : loading ? "Loading…" : "—",
                ],
                [
                  "Spent 24h / In-flight",
                  policy
                    ? `${formatUsdc(policy.spent24hUsdc)} / ${formatUsdc(policy.inFlightUsdc)} USDC`
                    : "—",
                ],
                [
                  "Policy status",
                  policy
                    ? policy.paused
                      ? "Paused"
                      : isMainnet || policy.enforcementMode === "server-enforced"
                        ? "Active (Server-Enforced)"
                        : "Active on-chain"
                    : "—",
                ],
              ].map(([key, value]) => (
                <div className="row" key={key}>
                  {key}
                  <span>{value}</span>
                </div>
              ))}
            </aside>
          )}

          <article className={books ? "glass books" : "glass"}>
            {books && (
              <div className="row" style={{ marginBottom: "0.6rem" }}>
                <h2>Public transfer &amp; policy ledger</h2>
                <button
                  aria-label="Refresh ledger"
                  onClick={loadTreasury}
                  disabled={loading}
                >
                  <RefreshCw />
                </button>
              </div>
            )}
            {data?.routes.length === 100 && <small>Showing the latest 100 transfers in this period.</small>}
            <div className="scroll">
              {!data || data.periodDays !== days || data.routes.length === 0 ? (
                <p style={{ padding: "0.75rem 0" }}>
                  {loading
                    ? "Loading transfers…"
                    : !data?.routeFeesAvailable ? "Public Books unavailable."
                    : "No cross-chain rebalance records in this period yet."}
                </p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      {[
                        ...(books ? ["Timestamp"] : []),
                        "Route",
                        "Rail",
                        "Amount",
                        "Status",
                        ...(books ? ["Policy check", "Proofs"] : []),
                      ].map((s) => (
                        <th key={s}>{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.routes.map((r) => {
                      const blocked = r.policyStatus === "Blocked";
                      const badgeText = blocked
                        ? "Blocked"
                        : r.settlementStatus === "confirmed"
                          ? "Confirmed"
                          : "Reported";
                      return (
                        <tr key={r.id}>
                          {books && (
                            <td>
                              {new Date(r.createdAt).toLocaleDateString([], {
                                month: "short",
                                day: "numeric",
                              })}{" "}
                              {new Date(r.createdAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </td>
                          )}
                          <td>
                            <Brand name={r.sourceChain} /> <ArrowRight />{" "}
                            <Brand name={r.destChain} />
                          </td>
                          <td>{r.rail}</td>
                          <td>
                            {formatUsdc(r.amountUsdc)} {r.asset}
                          </td>
                          <td>
                            <span className={`badge ${badgeText}`}>
                              {blocked ? <CircleAlert /> : <Check />}
                              {badgeText}
                            </span>
                          </td>
                          {books && <td className="policy-result">{r.policyResult}</td>}
                          {books && (
                            <td>
                              {r.sourceExplorerUrl && (
                                <a
                                  className="tx-link"
                                  href={r.sourceExplorerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Stellar <ExternalLink />
                                </a>
                              )}
                              {r.rail === "Axelar GMP" && r.sourceTxHash && (
                                <>
                                  {" · "}
                                  <a
                                    className="tx-link"
                                    href={`https://${isMainnet ? "" : "testnet."}axelarscan.io/gmp/${r.sourceTxHash}`}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Axelarscan <ExternalLink />
                                  </a>
                                </>
                              )}
                              {r.sourceExplorerUrl && r.destExplorerUrl && !r.destExplorerUrl.includes("axelarscan.io") ? " · " : ""}
                              {r.destExplorerUrl && !r.destExplorerUrl.includes("axelarscan.io") && (
                                <a
                                  className="tx-link"
                                  href={r.destExplorerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {destExplorerLabel(r.rail, r.destChain, r.destExplorerUrl)} <ExternalLink />
                                </a>
                              )}
                              {!r.sourceExplorerUrl && !r.destExplorerUrl && (isMainnet ? "Policy engine refusal" : "On-chain refusal")}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </article>
        </div>
      </Panel>
    </main>
  );
}
