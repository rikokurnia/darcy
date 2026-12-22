"use client";
import { useState } from "react";
import { CalendarDays, Check, CircleAlert } from "lucide-react";
import { Panel, Metrics, Select, Brand, Route, providers, chains } from "../ui";
const providerBalances = [
  { amount: 248, threshold: 100 },
  { amount: 132.5, threshold: 80 },
  { amount: 84, threshold: 50 },
];
const spendingCaps = { daily: 5000, transfer: 1000 };
const formatUsdc = (amount: number) => `${amount.toLocaleString("en-US")} USDC`;
const transfers = [
  {
    days: 1,
    amount: 500,
    chain: "Base",
    status: "Refilled",
    result: "Within limits",
  },
  {
    days: 5,
    amount: 120,
    chain: "Solana",
    status: "Confirmed",
    result: "Within limits",
  },
  {
    days: 14,
    amount: 6500,
    chain: "Base",
    status: "Blocked",
    result: `Exceeds the ${formatUsdc(spendingCaps.transfer)} transfer cap and ${formatUsdc(spendingCaps.daily)} daily cap.`,
  },
  {
    days: 46,
    amount: 320,
    chain: "Solana",
    status: "Confirmed",
    result: "Within limits",
  },
];
const periods = ["Last 7 days", "Last 30 days", "Last 90 days"];
export default function Treasury() {
  const [tab, set] = useState("Overview"),
    [period, change] = useState(periods[1]);
  const index = periods.indexOf(period),
    books = tab === "Public Books";
  return (
    <main aria-label="Treasury">
      <div className="hero treasury">
        <Metrics
          items={[
            ["Operator cash", "2,400 USDC"],
            ["Yield earned", ["+1.72", "+7.36", "+21.84"][index] + " USDC"],
            ["Route fees covered", ["1.50", "1.50", "2.30"][index] + " USDC"],
          ]}
        />
        <div className="range">
          <Select
            value={period}
            change={change}
            label="Date range"
            options={periods}
            icon={<CalendarDays />}
          />
          <small>Sample data</small>
        </div>
      </div>
      <Panel tabs={["Overview", "Public Books"]} value={tab} change={set}>
        {!books && (
          <div className="balances">
            {providerBalances.map(({ amount, threshold }, i) => {
              const name = providers[i];
              const needsRefill = amount < threshold;
              return (
                <div key={name}>
                  <Brand name={name} /> · <Brand name={chains[i]} />
                  <h2>{amount.toFixed(2)} USDC</h2>
                  <progress
                    aria-label={name + " balance"}
                    value={amount}
                    max={350}
                  />
                  <div className="balance-health">
                    <span className={needsRefill ? "needs-refill" : ""}>
                      {needsRefill ? "Below refill threshold" : "Healthy"}
                    </span>
                    <small>Refill below {threshold} USDC</small>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className={books ? "" : "split policy"}>
          {!books && (
            <aside>
              <h2>Spending policy</h2>
              {[
                ["Daily cap", formatUsdc(spendingCaps.daily)],
                ["Per transfer", formatUsdc(spendingCaps.transfer)],
                ["Max bridge fee", "0.50%"],
                ["Min reserve", "2,000 USDC"],
              ].map(([key, value]) => (
                <div className="row" key={key}>
                  {key}
                  <span>{value}</span>
                </div>
              ))}
            </aside>
          )}
          <article className={books ? "glass books" : "glass"}>
            {books && <h2>Transfer ledger</h2>}
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      ...(books ? ["Date"] : []),
                      "Route",
                      "Rail",
                      "Amount",
                      "Status",
                      "Policy check",
                    ].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {transfers
                    .filter((t) => t.days <= parseInt(period.split(" ")[1]))
                    .map(({ days, amount, chain, status, result }) => (
                      <tr key={days}>
                        {books && (
                          <td>
                            {days} day{days > 1 ? "s" : ""} ago
                          </td>
                        )}
                        <td>
                          <Route from="Stellar" to={chain} />
                        </td>
                        <td>CCTP</td>
                        <td>{formatUsdc(amount)}</td>
                        <td>
                          <span className={"badge " + status}>
                            {status === "Blocked" ? <CircleAlert /> : <Check />}
                            {status}
                          </span>
                        </td>
                        <td className="policy-result">{result}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </article>
        </div>
      </Panel>
    </main>
  );
}
