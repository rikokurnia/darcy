"use client";
import { useState, Fragment } from "react";
import { ChevronDown } from "lucide-react";
import {
  Panel,
  Metrics,
  Select,
  Brand,
  Route,
  models,
  providers,
  chains,
} from "../ui";
const receipts = [
  {
    client: "Research agent",
    type: "Agents",
    model: 0,
    provider: 0,
    cost: "0.0124",
    yieldUsed: 0.01,
  },
  {
    client: "Personal script",
    type: "Apps",
    model: 1,
    provider: 1,
    cost: "0.0081",
    yieldUsed: 0,
  },
  {
    client: "Research agent",
    type: "Agents",
    model: 0,
    provider: 2,
    cost: "0.0045",
    yieldUsed: 0,
  },
];
export default function Vault() {
  const [tab, set] = useState("Sessions"),
    [filter, change] = useState("All clients"),
    [open, expand] = useState(-1);
  return (
    <main aria-label="Vault">
      <div className="hero vault">
        <Metrics
          items={[
            ["Available USDC", "501.46"],
            ["Principal", "500.00 USDC"],
            ["Accrued yield", "+1.46 USDC"],
            ["Blend APY", "3.82%"],
          ]}
        />
        <small>Sample balances and activity · Vault offline</small>
      </div>
      <Panel
        tabs={["Deposit", "Withdraw", "Sessions"]}
        change={set}
        value={tab}
      >
        <div className="split sessions">
          <aside>
            <h2>Yield usage</h2>
            <h1>0.01 USDC</h1>
            <span>Applied to inference</span>
            <svg className="chart" viewBox="0 0 240 86" aria-hidden>
              <defs>
                <pattern
                  id="dots"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="2" cy="2" r="1" fill="#dafa00" />
                </pattern>
              </defs>
              <path
                d="M0 80 C32 69 50 75 86 61 S120 61 150 47 S190 47 234 17 V86 H0"
                fill="url(#dots)"
              />
              <path
                d="M0 80 C32 69 50 75 86 61 S120 61 150 47 S190 47 234 17"
                fill="none"
                stroke="#e6ff00"
                strokeWidth="3"
              />
              <circle cx="234" cy="17" r="5" fill="#edff00" />
            </svg>
            <span>Yield provider</span>
            <h2>
              <Brand name="Blend" />
            </h2>
          </aside>
          <article>
            {tab === "Sessions" ? (
              <>
                <div className="row">
                  <h2>Session receipts</h2>
                  <Select
                    label="Client type"
                    options={["All clients", "Apps", "Agents"]}
                    value={filter}
                    change={change}
                  />
                </div>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Client",
                          "Model",
                          "Route",
                          "Charged",
                          "Status",
                          "",
                        ].map((s) => (
                          <th key={s}>{s}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {receipts.map(
                        (
                          { client, type, model, provider, cost, yieldUsed },
                          i,
                        ) =>
                          filter !== "All clients" && filter !== type ? null : (
                            <Fragment key={i}>
                              <tr
                                className="receipt"
                                onClick={() => expand(open === i ? -1 : i)}
                              >
                                <td>
                                  {client}
                                  <small className="client-type">
                                    {type === "Apps" ? "App" : "Agent"}
                                  </small>
                                </td>
                                <td>
                                  <Brand name={models[model].brand} />
                                  {models[model].name}
                                </td>
                                <td>
                                  <Route
                                    from={providers[provider]}
                                    to={chains[provider]}
                                  />
                                </td>
                                <td>{cost} USDC</td>
                                <td>
                                  <span className="badge">Settled</span>
                                </td>
                                <td>
                                  <button
                                    aria-expanded={open === i}
                                    aria-controls={
                                      open === i ? `receipt-${i}` : undefined
                                    }
                                    aria-label={
                                      "Receipt for " +
                                      client +
                                      " via " +
                                      providers[provider]
                                    }
                                  >
                                    <ChevronDown />
                                  </button>
                                </td>
                              </tr>
                              {open === i && (
                                <tr
                                  id={`receipt-${i}`}
                                  className="receipt-detail"
                                >
                                  <td colSpan={6}>
                                    <dl>
                                      <div>
                                        <dt>Yield applied</dt>
                                        <dd>{yieldUsed.toFixed(4)} USDC</dd>
                                      </div>
                                      <div>
                                        <dt>Principal charged</dt>
                                        <dd>
                                          {(Number(cost) - yieldUsed).toFixed(
                                            4,
                                          )}{" "}
                                          USDC
                                        </dd>
                                      </div>
                                      <div>
                                        <dt>Refund</dt>
                                        <dd>No refund due</dd>
                                      </div>
                                    </dl>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          ),
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="setup" key={tab}>
                <h2>{tab} USDC</h2>
                <label>
                  Amount (USDC){" "}
                  <input
                    type="number"
                    min="0.000001"
                    step="0.000001"
                    placeholder="0.00"
                  />
                </label>
                <p>
                  Wallet balance unavailable. Vault transactions require a
                  connected wallet and an active vault service.
                </p>
                <button className="lime" disabled>
                  {tab} USDC
                </button>
              </div>
            )}
          </article>
        </div>
      </Panel>
    </main>
  );
}
