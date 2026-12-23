"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  ArrowDownUp,
  ChevronRight,
  CircleCheck,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import {
  Metrics,
  Panel,
  Select,
  CopyButton,
  Brand,
  ModelLogo,
  SUPPORTED_PROVIDERS,
  SUPPORTED_CHAINS,
} from "../ui";
import { routeCost } from "../../lib/route-cost";
import { Usdc } from "../usdc";
import { formatUsdc } from "../../lib/usdc";
import { useWallet } from "../../lib/wallet/context";
import { useNetwork } from "../../lib/network-context";
import type { CatalogResponse, LiveModelEntry, LiveRoute } from "../../lib/providers";

interface IssuedCredential {
  id: string;
  token?: string;
  tokenPrefix: string;
  label: string;
  clientType: string;
  sessionCapUsdc: string | number;
  spentUsdc?: string;
  spendYieldOnly: boolean;
  expiresAt: string;
  revokedAt?: string | null;
}

export default function Catalog() {
  const { address: wallet } = useWallet();
  const { network, isMainnet } = useNetwork();
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [tab, setTab] = useState("Routes");
  const [query, search] = useState("");
  const [provider, setProvider] = useState("All providers");
  const [chain, setChain] = useState("All chains");
  const [sort, setSort] = useState("Lowest cost");
  const [tokenScale, setTokenScale] = useState<"1K" | "1M">("1M");
  const [chainLiquidity, setChainLiquidity] = useState<
    Record<string, { balanceUsdc: number; thresholdUsdc: number; estRefillFeeUsdc: number; rail: string }>
  >({});
  const [selectedId, setSelectedId] = useState("");
  const [selectedRouteKey, setSelectedRouteKey] = useState("");

  // API Setup state
  const [cap, setCap] = useState("1.00");
  const [expiryHours, setExpiryHours] = useState("24");
  const [clientLabel, setClientLabel] = useState("Research Agent");
  const [clientType, setClientType] = useState<"Apps" | "Agents">("Agents");
  const [spendYieldOnly, setSpendYieldOnly] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issuedToken, setIssuedToken] = useState<string>("");
  const [credError, setCredError] = useState("");
  const [credentials, setCredentials] = useState<IssuedCredential[]>([]);
  const [origin, setOrigin] = useState("https://darcy.vercel.app");

  const loadCatalog = useCallback(async (refresh = false) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/models${refresh ? "?refresh=1" : ""}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Catalog HTTP ${res.status}`);
      const data: CatalogResponse = await res.json();
      setCatalog(data);
    } catch (e: any) {
      setError(e?.message || "Failed to fetch live model catalog");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCredentials = useCallback(async () => {
    if (!wallet) {
      setCredentials([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/credentials?wallet=${encodeURIComponent(wallet)}&network=${network}`,
      );
      if (!res.ok) return;
      const data = await res.json();
      setCredentials(data.credentials || []);
    } catch {
      // ignore
    }
  }, [wallet, network]);

  useEffect(() => {
    setOrigin(window.location.origin);
    loadCatalog(false);
    if (["#api-setup", "#quickstart"].includes(location.hash)) {
      setTab("API Setup");
    }
  }, [loadCatalog]);

  useEffect(() => {
    setChainLiquidity({});
    fetch(`/api/treasury/status?days=30&network=${network}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((t) => {
        if (!t?.providerBalances) return;
        const map: Record<string, { balanceUsdc: number; thresholdUsdc: number; estRefillFeeUsdc: number; rail: string }> = {};
        for (const b of t.providerBalances) {
          if (b.balanceUsdc == null) continue;
          map[b.chain] = {
            balanceUsdc: Number(b.balanceUsdc || 0),
            thresholdUsdc: Number(b.refillThresholdUsdc || 1),
            estRefillFeeUsdc: Number(b.estRefillFeeUsdc || 0.004),
            rail: b.rail || "CCTP",
          };
        }
        setChainLiquidity(map);
      })
      .catch(() => {});
  }, [network]);

  useEffect(() => {
    loadCredentials();
  }, [loadCredentials]);

  useEffect(() => {
    if (tab !== "API Setup") return;
    const target = document.getElementById(location.hash.slice(1));
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ block: "center" });
  }, [tab]);

  const routeMatches = useCallback(
    (r: LiveRoute) =>
      (provider === "All providers" || r.provider === provider) &&
      (chain === "All chains" || r.chain === chain),
    [provider, chain],
  );

  const list: LiveModelEntry[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog?.models || [])
      .filter((m) => !q || [m.name, m.id, m.family].join(" ").toLowerCase().includes(q))
      .map((m) => ({ ...m, routes: m.routes.filter(routeMatches) }))
      .filter((m) => m.routes.length);
  }, [catalog, query, routeMatches]);

  const matches = useMemo(() => {
    const filtered = list.flatMap((m) => m.routes);
    return {
      routes: filtered.length,
      chains: new Set(filtered.map((r) => r.chain)).size,
      providers: new Set(filtered.map((r) => r.provider)).size,
    };
  }, [list]);

  const model = useMemo(
    () => list.find((m) => m.id === selectedId) ?? list[0] ?? null,
    [list, selectedId],
  );

  const routes = useMemo(() => {
    if (!model) return [];
    return model.routes
      .slice()
      .sort(
        (a, b) =>
          (a.estTotal1kIn1kOut - b.estTotal1kIn1kOut) *
          (sort === "Lowest cost" ? 1 : -1),
      );
  }, [model, sort]);

  const cheapestRoute = useMemo(() => {
    if (routes.length === 0) return null;
    return routes.reduce((best, cur) =>
      cur.estTotal1kIn1kOut < best.estTotal1kIn1kOut ? cur : best,
    );
  }, [routes]);

  const activeRoute = useMemo(() => {
    if (!routes.length) return null;
    return (
      routes.find((r) => `${r.provider}:${r.chain}` === selectedRouteKey) ??
      cheapestRoute
    );
  }, [routes, selectedRouteKey, cheapestRoute]);

  const isAuto =
    !selectedRouteKey ||
    (activeRoute !== null &&
      `${activeRoute.provider}:${activeRoute.chain}` !== selectedRouteKey);

  const endpoint = `${origin}/v1/chat/completions`;
  const configJson = JSON.stringify(
    {
      model: model?.id || "nvidia/nemotron-3.5-lightning",
      provider: isAuto
        ? provider === "All providers"
          ? "auto"
          : provider
        : activeRoute?.provider,
      chain: isAuto
        ? chain === "All chains"
          ? "auto"
          : chain
        : activeRoute?.chain,
      session_limit_usdc: Number(cap) || 1,
      spend_yield_only: spendYieldOnly,
    },
    null,
    2,
  );

  async function issueCredential() {
    if (!wallet) {
      setCredError("Connect Freighter wallet first to issue a wallet-scoped session credential.");
      return;
    }
    if (Number(cap) < 0.01) {
      setCredError("Enter a session limit of at least 0.01 USDC.");
      return;
    }
    setIssuing(true);
    setCredError("");
    setIssuedToken("");
    try {
      const res = await fetch("/api/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          network,
          walletAddress: wallet,
          label: clientLabel.trim() || "API Client",
          clientType,
          sessionCapUsdc: Number(cap),
          expiresInHours: Number(expiryHours) || 24,
          spendYieldOnly,
          allowedModels: model ? [model.id] : [],
          preferredProvider: isAuto ? "auto" : activeRoute?.provider || "auto",
          preferredChain: isAuto ? "auto" : activeRoute?.chain || "auto",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to issue credential");
      setIssuedToken(data.token);
      await loadCredentials();
    } catch (e: any) {
      setCredError(e?.message || "Failed to issue credential");
    } finally {
      setIssuing(false);
    }
  }

  async function revokeCredential(id: string) {
    if (!wallet) return;
    await fetch(
      `/api/credentials?id=${encodeURIComponent(id)}&wallet=${encodeURIComponent(wallet)}&network=${network}`,
      { method: "DELETE" },
    );
    await loadCredentials();
  }

  function resetSelection() {
    setSelectedId("");
    setSelectedRouteKey("");
  }

  const quote = routeCost(activeRoute, tokenScale);
  const quoteTimeLabel = catalog?.fetchedAt
    ? new Date(catalog.fetchedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "";

  const codexConfig = `model = "poolside/laguna-xs-2.1"
model_provider = "darcy"

[model_providers.darcy]
name = "Darcy"
base_url = "${origin}/v1"
env_key = "DARCY_SESSION_TOKEN"
wire_api = "responses"`;

  const curlSnippet = `curl ${endpoint} \\\n  -H "Authorization: Bearer ${issuedToken || "$DARCY_SESSION_TOKEN"}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({
    model: model?.id || "nvidia/nemotron-3.5-lightning",
    messages: [{ role: "user", content: "Summarize Stellar Protocol 30 in one sentence." }],
    stream: true,
  })}'`;

  const sdkSnippet = `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${origin}/v1",\n  apiKey: process.env.DARCY_SESSION_TOKEN,\n});\n\nconst stream = await client.chat.completions.create({\n  model: "${model?.id || "nvidia/nemotron-3.5-lightning"}",\n  messages: [{ role: "user", content: "Hello from Darcy" }],\n  stream: true,\n});`;

  return (
    <main aria-label="Models">
      <div className="hero catalog-hero">
        <Metrics items={[
          { label: "Models", value: catalog ? list.length : "—",
            detail: catalog && matches.providers + (matches.providers === 1 ? " provider" : " providers") },
          { label: "Routes", value: catalog ? matches.routes : "—",
            detail: catalog && matches.chains + (matches.chains === 1 ? " chain" : " chains") },
          { label: catalog?.isStale ? "Cached estimate" : "Route estimate",
            value: <Usdc value={quote} />, detail: tokenScale + " in + " + tokenScale + " out" },
        ]} />
        <div className="filters">
          <label>
            <Search />
            <input
              type="search"
              aria-label="Search models"
              placeholder="Search models"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                resetSelection();
              }}
            />
          </label>
          <Select
            label="Provider"
            options={["All providers", ...SUPPORTED_PROVIDERS]}
            value={provider}
            change={(s) => {
              setProvider(s);
              resetSelection();
            }}
          />
          <Select
            label="Chain"
            options={["All chains", ...SUPPORTED_CHAINS]}
            value={chain}
            change={(s) => {
              setChain(s);
              resetSelection();
            }}
          />
        </div>
      </div>
      <Panel tabs={["Routes", "API Setup"]} value={tab} change={setTab}>
        <div className="split catalog-panel">
          <aside>
            <div className="row" style={{ marginBottom: "0.7rem" }}>
              <h2 style={{ margin: 0 }}>
                {catalog?.isStale ? "Cached catalog" : "Live catalog"}
              </h2>
              <button
                aria-label="Refresh live quotes"
                onClick={() => loadCatalog(true)}
                disabled={loading}
                title="Refresh live provider quotes"
              >
                <RefreshCw />
              </button>
            </div>
            {loading && !catalog ? (
              <p>Fetching live quotes from BlockRun, Venice AI, and LibertAI…</p>
            ) : error && list.length === 0 ? (
              <p role="alert">{error}</p>
            ) : (
              <div className="catalog-list">
                {list.map((m) => (
                  <button
                    key={m.id}
                    className="model"
                    aria-pressed={model?.id === m.id}
                    onClick={() => {
                      setSelectedId(m.id);
                      setSelectedRouteKey("");
                    }}
                  >
                    <ModelLogo src={m.logo} alt={m.family} />
                    <span>
                      {m.name}
                      <small>
                        {m.contextLabel} context · {m.routes.length} route
                        {m.routes.length > 1 ? "s" : ""}
                        {m.isFreeUpstream ? " · Free" : ""}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              </div>
            )}
            <div className="wave" aria-hidden />
          </aside>

          {!model ? (
            <article role="status">
              <h2>{loading ? "Loading live models…" : "No matching models"}</h2>
              {!loading && (
                <button
                  className="lime"
                  onClick={() => {
                    resetSelection();
                    search("");
                    setProvider("All providers");
                    setChain("All chains");
                  }}
                >
                  Clear filters
                </button>
              )}
            </article>
          ) : (
            <article>
              <div className="row">
                <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
                  <ModelLogo
                    src={model.logo}
                    alt={model.family}
                    className="header-model-logo"
                  />
                  <div>
                    <h1>{model.name}</h1>
                    <div className="id">
                      {model.id}
                      <CopyButton text={model.id} />
                    </div>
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
                  <div className={`row meta ${catalog?.isStale ? "stale" : ""}`}>
                    <span>
                      {catalog?.isStale
                        ? `Stale quote (cached ${quoteTimeLabel})`
                        : `Live quotes (${quoteTimeLabel}) · 0% Darcy markup`}
                    </span>
                    <div className="rate-controls">
                      <Select
                        label="Estimate scale"
                        value={tokenScale === "1M" ? "1M in / 1M out" : "1K in / 1K out"}
                        change={(v) => setTokenScale(v.startsWith("1M") ? "1M" : "1K")}
                        options={["1M in / 1M out", "1K in / 1K out"]}
                      />
                      <Select
                        label="Sort by cost"
                        value={sort}
                        change={setSort}
                        options={["Lowest cost", "Highest cost"]}
                        icon={<ArrowDownUp />}
                      />
                    </div>
                  </div>
                  <p className="rate-assumption" id="rate-assumption">
                    Rates in USDC per 1M tokens. Estimates cover {tokenScale} input and {tokenScale} output tokens. Refill fees are separate.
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
                            tokenScale === "1M" ? "Est (1M+1M)" : "Est (1K+1K)",
                            "Rail / refill",
                            "Liquidity",
                          ].map((s) => (
                            <th key={s}>{s}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {routes.map((r) => {
                          const key = `${r.provider}:${r.chain}`;
                          const isSelected =
                            activeRoute &&
                            activeRoute.provider === r.provider &&
                            activeRoute.chain === r.chain;
                          const liq = chainLiquidity[r.chain];
                          const isLow = !r.isFreeUpstream && liq !== undefined && liq.balanceUsdc < liq.thresholdUsdc;
                          return (
                            <tr
                              key={key}
                              className={isSelected ? "selected" : ""}
                              onClick={() => setSelectedRouteKey(key)}
                            >
                              <td>
                                <button
                                  aria-pressed={Boolean(isSelected)}
                                  aria-label={`Choose ${r.provider} on ${r.chain}`}
                                >
                                  <Brand name={r.provider} />
                                </button>
                              </td>
                              <td>
                                <Brand name={r.chain} />
                              </td>
                              <td>
                                {r.isFreeUpstream
                                  ? "0.00"
                                  : formatUsdc(r.inputPerMillion)}
                              </td>
                              <td>
                                {r.isFreeUpstream
                                  ? "0.00"
                                  : formatUsdc(r.outputPerMillion)}
                              </td>
                              <td className="estimate">
                                {formatUsdc(routeCost(r, tokenScale))}
                              </td>
                              <td>
                                {r.rail}
                                {liq ? ` · ~$${formatUsdc(liq.estRefillFeeUsdc)}` : ""}
                              </td>
                              <td className="route-status">
                                {(isSelected || r.isFreeUpstream || (liq && !isLow)) && <CircleCheck />}
                                {isSelected
                                  ? "Selected"
                                  : r.isFreeUpstream
                                    ? "Free Upstream"
                                    : isLow
                                      ? "Low Balance"
                                      : liq ? "Ready" : "Balance unknown"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <footer>
                    {isAuto ? (
                      "Auto · Lowest eligible cost (0% markup)"
                    ) : (
                      <button onClick={() => setSelectedRouteKey("")}>
                        Use auto routing
                      </button>
                    )}
                    <span>
                      {tokenScale === "1M" ? "1M in + 1M out ≈ " : "1K in + 1K out ≈ "}
                      <Usdc value={quote} />
                      {model.openrouterBenchmark
                        ? ` · OpenRouter ref: ${
                            formatUsdc(routeCost(model.openrouterBenchmark, tokenScale))
                          } USDC`
                        : ""}
                    </span>
                  </footer>
                </>
              ) : (
                <div className="setup" id="api-setup">
                  <p>
                    OpenAI-compatible endpoint · <strong>{endpoint}</strong>
                    <CopyButton text={endpoint} />
                    {" · "}
                    <span>
                      {isMainnet
                        ? "Stellar Mainnet (Blend V2 · @stellar/mpp · Base x402)"
                        : "Stellar Testnet"}
                    </span>
                  </p>

                  <div className="setup-grid">
                    <label>
                      Session limit (USDC)
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={cap}
                        onChange={(e) => setCap(e.target.value)}
                      />
                    </label>
                    <label>
                      Expiry (hours)
                      <input
                        type="number"
                        min="1"
                        max="720"
                        value={expiryHours}
                        onChange={(e) => setExpiryHours(e.target.value)}
                      />
                    </label>
                    <label>
                      Client label
                      <input
                        type="text"
                        value={clientLabel}
                        onChange={(e) => setClientLabel(e.target.value)}
                      />
                    </label>
                    <label>
                      Client type
                      <select
                        value={clientType}
                        onChange={(e) =>
                          setClientType(e.target.value as "Apps" | "Agents")
                        }
                      >
                        <option value="Agents">Agents</option>
                        <option value="Apps">Apps</option>
                      </select>
                    </label>
                  </div>

                  <label className="setup-check">
                    <input
                      type="checkbox"
                      checked={spendYieldOnly}
                      onChange={(e) => setSpendYieldOnly(e.target.checked)}
                    />
                    Spend Yield Only (reject inference if cost exceeds accrued user yield)
                  </label>

                  <div style={{ marginBottom: "1rem" }}>
                    <button
                      className="lime"
                      disabled={issuing || !wallet}
                      onClick={issueCredential}
                    >
                      {issuing
                        ? "Issuing credential…"
                        : wallet
                          ? "Issue Scoped Session Token"
                          : "Connect Wallet to Issue Token"}
                    </button>
                  </div>

                  {credError && <p role="alert">{credError}</p>}

                  {issuedToken && (
                    <pre>
                      <CopyButton text={issuedToken} />
                      {`# Shown once (private key stays in wallet; cannot withdraw Vault funds)\nexport DARCY_SESSION_TOKEN="${issuedToken}"`}
                    </pre>
                  )}

                  {Number(cap) >= 0.01 ? (
                    <>
                      <pre>
                        <CopyButton text={configJson} />
                        {configJson}
                      </pre>
                      <details id="quickstart" open>
                        <summary>cURL example (real streaming SSE)</summary>
                        <pre>
                          <CopyButton text={curlSnippet} />
                          {curlSnippet}
                        </pre>
                      </details>
                      <details>
                        <summary>OpenAI Chat Completions SDK</summary>
                        <pre>
                          <CopyButton text={sdkSnippet} />
                          {sdkSnippet}
                        </pre>
                      </details>
                      <details>
                        <summary>Codex CLI · Responses API</summary>
                        {isMainnet && <p>Paid Mainnet calls require operator approval.</p>}
                        <p>Issue a token that allows Laguna XS 2.1. Set DARCY_SESSION_TOKEN in your terminal and add this provider to your Codex configuration.</p>
                        <pre>
                          <CopyButton text={codexConfig} />
                          {codexConfig}
                        </pre>
                        <p>Laguna XS 2.1 is a free upstream route when available. Codex runs tools on your machine using your local approval settings.</p>
                      </details>
                    </>
                  ) : (
                    <p role="alert">Enter at least 0.01 USDC.</p>
                  )}

                  {wallet && credentials.length > 0 && (
                    <div style={{ marginTop: "1.2rem" }}>
                      <h2>Active credentials for {wallet.slice(0, 4)}…{wallet.slice(-4)}</h2>
                      {credentials.map((c) => (
                        <div className="cred-row" key={c.id}>
                          <div>
                            <strong>{c.label}</strong> ({c.clientType}) ·{" "}
                            <code>{c.tokenPrefix}</code>
                            <br />
                            <small>
                              Cap {formatUsdc(c.sessionCapUsdc)} USDC · Spent{" "}
                              {formatUsdc(c.spentUsdc)} USDC
                              {c.spendYieldOnly ? " · Yield Only" : ""}
                              {c.revokedAt ? " · Revoked" : ""}
                            </small>
                          </div>
                          {!c.revokedAt && (
                            <button
                              aria-label={`Revoke ${c.label}`}
                              onClick={() => revokeCredential(c.id)}
                            >
                              <Trash2 /> Revoke
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </article>
          )}
        </div>
      </Panel>
    </main>
  );
}
