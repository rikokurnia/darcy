"use client";
import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  ArrowRight,
  Check,
  CircleAlert,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { Usdc } from "../usdc";
import { Panel, Metrics, Select, Brand } from "../ui";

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
    balanceUsdc: number;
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
  const [tab, setTab] = useState("Overview");
  const [periodLabel, setPeriodLabel] = useState(periods[1].label);
  const [data, setData] = useState<TreasuryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const days = periods.find((p) => p.label === periodLabel)?.days ?? 30;
  const books = tab === "Public Books";

  const loadTreasury = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/treasury/status?days=${days}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to load treasury status");
      setData(await res.json());
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    loadTreasury();
  }, [loadTreasury]);

  const policy = data?.policy;

  return (
    <main aria-label="Treasury">
      <div className="hero treasury">
        <Metrics
          items={[
            { label: "Operator cash", value: <Usdc value={data?.operatorCashAvailable ? data.operatorCashUsdc : null} compact />, detail: "Current balance" },
            { label: "Operator yield", value: <Usdc value={data?.operatorYieldAvailable ? data.operatorYieldEarnedUsdc : null} compact />, detail: "All time" },
            { label: "Est. route fees", value: <Usdc value={data?.routeFeesAvailable && data.periodDays === days ? data.routeFeesCoveredUsdc : null} compact />, detail: "Confirmed transfers · " + periodLabel.toLowerCase() },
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
            {loading ? "Updating treasury…" : data ? "Date range applies to fees and public books." : "Treasury data unavailable."}
          </small>
        </div>
      </div>

      <Panel tabs={["Overview", "Public Books"]} value={tab} change={setTab}>
        {!books && (
          <div className="balances">
            {(data?.providerBalances || []).map((b) => (
              <div key={`${b.provider}-${b.chain}`}>
                <Brand name={b.provider} /> · <Brand name={b.chain} />
                <h2>{b.balanceUsdc.toFixed(2)} USDC</h2>
                <progress
                  aria-label={`${b.provider} on ${b.chain} balance`}
                  value={Math.min(b.balanceUsdc, 5)}
                  max={5}
                />
                {b.testnetName} · Refill below {b.refillThresholdUsdc} USDC ({b.rail})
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
                  policy ? `${policy.dailyCapUsdc.toFixed(2)} USDC` : "Loading…",
                ],
                [
                  "Per transfer",
                  policy ? `${policy.perTxCapUsdc.toFixed(2)} USDC` : "Loading…",
                ],
                [
                  "Max bridge fee",
                  policy ? `${policy.maxFeePercent.toFixed(2)}%` : "Loading…",
                ],
                [
                  "Min reserve",
                  policy ? `${policy.minReserveUsdc.toFixed(2)} USDC` : "Loading…",
                ],
                [
                  "Spent 24h / In-flight",
                  policy
                    ? `${policy.spent24hUsdc.toFixed(2)} / ${policy.inFlightUsdc.toFixed(2)} USDC`
                    : "—",
                ],
                [
                  "Policy status",
                  policy ? (policy.paused ? "Paused" : "Active on-chain") : "—",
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
            <div className="scroll">
              {!data || data.routes.length === 0 ? (
                <p style={{ padding: "0.75rem 0" }}>
                  {loading
                    ? "Reading live Public Books from Neon Postgres and Soroban RPC…"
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
                            {Number(r.amountUsdc).toFixed(2)} {r.asset}
                          </td>
                          <td>
                            <span className={`badge ${badgeText}`}>
                              {blocked ? <CircleAlert /> : <Check />}
                              {badgeText}
                            </span>
                          </td>
                          {books && <td>{r.policyResult}</td>}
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
                                    href={`https://testnet.axelarscan.io/gmp/${r.sourceTxHash}`}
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
                              {!r.sourceExplorerUrl && !r.destExplorerUrl && "On-chain refusal"}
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
