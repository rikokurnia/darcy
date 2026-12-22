"use client";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ArrowDownUp,
  ChevronRight,
  CircleCheck,
  Search,
} from "lucide-react";
import {
  Panel,
  Select,
  CopyButton,
  Brand,
  models,
  providers,
  chains,
} from "../ui";
export default function Catalog() {
  const [tab, setTab] = useState("Routes"),
    [query, search] = useState(""),
    [provider, setProvider] = useState("All providers"),
    [chain, setChain] = useState("All chains"),
    [sort, setSort] = useState("Lowest cost"),
    [id, select] = useState(""),
    [route, choose] = useState(-1),
    [cap, limit] = useState("1.00");
  useEffect(() => {
    if (["#api-setup", "#quickstart"].includes(location.hash)) {
      setTab("API Setup");
    }
  }, []);
  useEffect(() => {
    if (tab !== "API Setup") return;
    const target = document.getElementById(location.hash.slice(1));
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ block: "center" });
  }, [tab]);
  const matches = (i: number) =>
    (provider === "All providers" || provider === providers[i]) &&
    (chain === "All chains" || chain === chains[i]);
  const list = models.filter(
    (m) =>
      (m.name + " " + m.id)
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      m.rates.some((_, i) => matches(i)),
  );
  const model = list.find((m) => m.id === id) ?? list[0];
  const routes =
    model?.rates
      .map(([input, output], i) => ({
        i,
        input,
        output,
        total: (input + output) / 100000,
      }))
      .filter((r) => matches(r.i)) ?? [];
  // Sample rates are cents per million tokens, with 1K tokens in each direction.
  const cheapest = routes.reduce(
    (best, current) => (current.total < best.total ? current : best),
    routes[0],
  );
  const active = routes.find((r) => r.i === route) ?? cheapest;
  const auto = active?.i !== route;
  const endpoint =
    (process.env.NEXT_PUBLIC_GATEWAY_URL || "https://gateway.example") +
    "/v1/chat/completions";
  const config = JSON.stringify(
    {
      model: model?.id,
      provider: auto
        ? provider === "All providers"
          ? "auto"
          : provider
        : providers[route],
      chain: auto ? (chain === "All chains" ? "auto" : chain) : chains[route],
      session_limit_usdc: Number(cap),
    },
    null,
    2,
  );
  function reset() {
    select("");
    choose(-1);
  }
  return (
    <main>
      <div className="hero">
        <div className="filters">
          <label>
            <Search />
            <input
              type="search"
              aria-label="Search models"
              placeholder="Search by name or model ID"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                reset();
              }}
            />
          </label>
          <Select
            label="Provider"
            options={["All providers", ...providers]}
            value={provider}
            change={(s) => {
              setProvider(s);
              reset();
            }}
          />
          <span />
          <Select
            label="Chain"
            options={["All chains", "Base", "Solana"]}
            value={chain}
            change={(s) => {
              setChain(s);
              reset();
            }}
          />
        </div>
      </div>
      <Panel tabs={["Routes", "API Setup"]} value={tab} change={setTab}>
        <div className="split">
          <aside>
            <h2>Model catalog</h2>
            {list.map((m) => (
              <button
                key={m.id}
                className="model"
                aria-pressed={model === m}
                onClick={() => {
                  select(m.id);
                  choose(-1);
                }}
              >
                <Brand name={m.brand} />
                <span>
                  {m.name}
                  <small>{m.context} context</small>
                </span>
                <ChevronRight />
              </button>
            ))}
            <div className="wave" aria-hidden />
          </aside>
          {!model ? (
            <article role="status">
              <h2>No matching models</h2>
              <button
                className="lime"
                onClick={() => {
                  reset();
                  search("");
                  setProvider("All providers");
                  setChain("All chains");
                }}
              >
                Clear filters
              </button>
            </article>
          ) : (
            <article>
              <div className="row">
                <div>
                  <h1>{model.name}</h1>
                  <div className="id">
                    {model.id}
                    <CopyButton text={model.id} />
                  </div>
                </div>
                {tab === "Routes" && (
                  <button className="lime" onClick={() => setTab("API Setup")}>
                    API Setup <ArrowUpRight />
                  </button>
                )}
              </div>
              {tab === "Routes" ? (
                <>
                  <div className="row meta">
                    <span>Sample rates in USDC per 1M tokens</span>
                    <Select
                      label="Sort by cost"
                      value={sort}
                      change={setSort}
                      options={["Lowest cost", "Highest cost"]}
                      icon={<ArrowDownUp />}
                    />
                  </div>
                  <p className="rate-assumption" id="rate-assumption">
                    Estimates use 1,000 input and 1,000 output tokens.
                  </p>
                  <div className="scroll">
                    <table className="rates" aria-describedby="rate-assumption">
                      <thead>
                        <tr>
                          {[
                            "Provider",
                            "Chain",
                            "Input",
                            "Output",
                            "Est. USDC",
                            "Status",
                          ].map((s) => (
                            <th key={s}>{s}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {routes
                          .sort(
                            (a, b) =>
                              (a.total - b.total) *
                              (sort === "Lowest cost" ? 1 : -1),
                          )
                          .map((r) => (
                            <tr
                              key={r.i}
                              className={active === r ? "selected" : ""}
                              onClick={() => choose(r.i)}
                            >
                              <td>
                                <button
                                  aria-pressed={active === r}
                                  aria-label={
                                    "Choose " +
                                    providers[r.i] +
                                    " on " +
                                    chains[r.i]
                                  }
                                >
                                  <Brand name={providers[r.i]} />
                                </button>
                              </td>
                              <td>
                                <Brand name={chains[r.i]} />
                              </td>
                              <td>{(r.input / 100).toFixed(2)}</td>
                              <td>{(r.output / 100).toFixed(2)}</td>
                              <td className="estimate">{r.total.toFixed(5)}</td>
                              <td className="route-status">
                                {active === r && (
                                  <span>
                                    <CircleCheck /> Selected
                                  </span>
                                )}
                                {r.total === cheapest.total && (
                                  <span className="lowest-cost">
                                    Lowest cost
                                  </span>
                                )}
                                {active !== r &&
                                  r.total !== cheapest.total &&
                                  "Ready"}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  <footer>
                    {auto ? (
                      "Auto · Lowest eligible cost"
                    ) : (
                      <button onClick={() => choose(-1)}>
                        Use auto routing
                      </button>
                    )}
                  </footer>
                </>
              ) : (
                <div className="setup" id="api-setup">
                  <p>
                    Endpoint · {endpoint}
                    <CopyButton text={endpoint} />
                  </p>
                  <label>
                    Session limit (USDC){" "}
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={cap}
                      onChange={(e) => limit(e.target.value)}
                    />
                  </label>
                  {Number(cap) >= 0.01 ? (
                    <>
                      <pre>
                        <CopyButton text={config} />
                        {config}
                      </pre>
                      <details id="quickstart">
                        <summary>cURL example</summary>
                        <pre>
                          {"curl " +
                            endpoint +
                            ' -H "Authorization: Bearer $DARCY_SESSION_TOKEN" -H "Content-Type: application/json" --data-binary @request.json'}
                        </pre>
                        Supply the request body from your API client.
                      </details>
                    </>
                  ) : (
                    <p role="alert">Enter at least 0.01 USDC.</p>
                  )}
                  Example configuration only. Session credentials require a
                  connected gateway.
                </div>
              )}
            </article>
          )}
        </div>
      </Panel>
    </main>
  );
}
