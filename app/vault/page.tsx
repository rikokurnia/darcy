"use client";
import { useCallback, useEffect, useRef, useState, Fragment } from "react";
import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { Panel, Metrics, Select, Brand, ModelLogo } from "../ui";
import { useWallet } from "../../lib/wallet/context";
import { resolveModelBrand } from "../../lib/model-logos";
import YieldChart from "./yield-chart";

interface VaultSummary {
  connected: boolean;
  walletAddress: string | null;
  vaultContractId: string | null;
  walletBalanceUsdc: number;
  hasUsdcTrustline: boolean;
  accountExists: boolean;
  principalUsdc: number;
  accruedYieldUsdc: number;
  claimableRefundUsdc: number;
  availableUsdc: number;
  yieldUsedUsdc: number;
  apyPercent: number;
  protocolUserPool: {
    totalPrincipal: number;
    totalYieldAccrued: number;
    totalYieldAvailable: number;
  } | null;
  receipts: Array<{
    id: string;
    sessionId: string;
    clientLabel: string;
    clientType: string;
    modelId: string;
    modelName: string;
    modelFamily: string;
    provider: string;
    chain: string;
    inputTokens: number;
    outputTokens: number;
    providerCostUsdc: string;
    netRouteCostUsdc: string;
    userYieldUsedUsdc: string;
    principalUsedUsdc: string;
    totalChargedUsdc: string;
    refundUsdc: string;
    refundStatus: string;
    rhizoDeltaUsdc: string | null;
    settleTxHash: string | null;
    explorerUrl: string | null;
    failoverFrom: string | null;
    status: string;
    createdAt: string;
  }>;
  events: Array<{
    id: string;
    eventType: string;
    amountUsdc: string;
    txHash: string | null;
    explorerUrl: string | null;
    status: string;
    createdAt: string;
  }>;
}

export default function Vault() {
  const { address: wallet, signTransaction, refreshBalance } = useWallet();
  const [vaultSummary, setSummary] = useState<VaultSummary | null>(null);
  const summary = vaultSummary?.walletAddress === wallet ? vaultSummary : null;
  const summaryRequest = useRef<AbortController>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("Sessions");
  const [filter, setFilter] = useState("All clients");
  const [openIdx, setOpenIdx] = useState(-1);

  const [amount, setAmount] = useState("");
  const [txBusy, setTxBusy] = useState(false);
  const [txMessage, setTxMessage] = useState("");
  const [txExplorerUrl, setTxExplorerUrl] = useState("");

  const loadSummary = useCallback(async () => {
    summaryRequest.current?.abort();
    const request = new AbortController();
    summaryRequest.current = request;
    setLoading(true);
    try {
      const q = wallet ? `?wallet=${encodeURIComponent(wallet)}` : "";
      const res = await fetch(`/api/vault/summary${q}`, { cache: "no-store", signal: request.signal });
      if (!res.ok) throw new Error("Failed to load vault state");
      const next: VaultSummary = await res.json();
      if (!request.signal.aborted) setSummary(next);
    } catch {
      if (!request.signal.aborted) setSummary(null);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [wallet]);

  useEffect(() => {
    void loadSummary();
    return () => summaryRequest.current?.abort();
  }, [loadSummary]);

  async function executeVaultAction(
    action: "deposit" | "withdraw" | "withdraw_refund" | "redeposit_refund" | "trustline",
    explicitAmount?: number,
  ) {
    if (!wallet) {
      setTxMessage("Connect a Stellar Testnet wallet first.");
      return;
    }
    const amt = explicitAmount ?? Number(amount);
    if (
      action !== "trustline" &&
      action !== "redeposit_refund" &&
      (!Number.isFinite(amt) || amt <= 0)
    ) {
      setTxMessage("Enter a valid Circle Testnet USDC amount.");
      return;
    }

    setTxBusy(true);
    setTxMessage("Preparing Soroban transaction XDR…");
    setTxExplorerUrl("");
    try {
      const prepRes = await fetch("/api/vault/prepare-tx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: wallet,
          action,
          amountUsdc: amt > 0 ? amt : undefined,
        }),
      });
      const prepData = await prepRes.json();
      if (!prepRes.ok) throw new Error(prepData.error || "Failed to prepare transaction");

      setTxMessage("Waiting for wallet signature…");
      const signedXdr = await signTransaction(prepData.xdr);

      setTxMessage("Submitting to Stellar Testnet…");
      const subRes = await fetch("/api/vault/prepare-tx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletAddress: wallet,
          action: "submit",
          signedXdr,
          amountUsdc: amt > 0 ? amt : undefined,
          eventType: action,
        }),
      });
      const subData = await subRes.json();
      if (!subRes.ok) throw new Error(subData.error || "Transaction submission failed");

      setTxMessage(`Confirmed on Stellar Testnet (${subData.hash.slice(0, 10)}…)`);
      setTxExplorerUrl(subData.explorerUrl || "");
      setAmount("");
      await loadSummary();
      await refreshBalance();
    } catch (e: any) {
      setTxMessage(e?.message || "Vault transaction failed");
    } finally {
      setTxBusy(false);
    }
  }

  const principal = summary?.principalUsdc ?? 0;
  const accruedYield = summary?.accruedYieldUsdc ?? 0;
  const apy = summary?.apyPercent ?? 0;
  const available = summary?.availableUsdc ?? 0;
  const yieldUsed = summary?.yieldUsedUsdc ?? 0;
  const claimableRefund = summary?.claimableRefundUsdc ?? 0;
  const receipts = summary?.receipts ?? [];

  return (
    <main aria-label="Vault">
      <div className="hero vault">
        <Metrics
          items={[
            ["Principal", wallet ? `${principal.toFixed(4)} USDC` : "Connect wallet"],
            ["Accrued yield", wallet ? `+${accruedYield.toFixed(6)} USDC` : "—"],
            ["Strategy APY", `${apy.toFixed(2)}%`],
            ["Available", wallet ? `${available.toFixed(4)} USDC` : "—"],
          ]}
        />
        <small>
          {wallet
            ? `Stellar Testnet · Circle USDC wallet balance: ${(summary?.walletBalanceUsdc ?? 0).toFixed(4)} USDC`
            : summary?.protocolUserPool
              ? `Stellar Testnet · Protocol User Vault TVL: ${summary.protocolUserPool.totalPrincipal.toFixed(2)} Circle USDC · Connect Freighter to manage your position`
              : "Stellar Testnet · Official Circle Testnet USDC Vault"}
        </small>
      </div>

      <Panel
        tabs={["Deposit", "Withdraw", "Sessions"]}
        change={setTab}
        value={tab}
      >
        <div className="split sessions">
          <aside>
            <h2>Yield usage</h2>
            <h1>{summary ? yieldUsed.toFixed(7) + " USDC" : "—"}</h1>
            <span>Applied to inference (yield-first)</span>
            <YieldChart
              receipts={receipts}
              status={loading ? "loading" : summary ? "ready" : "unavailable"}
            />
            <span>Yield strategy</span>
            <h2 style={{ fontSize: "1.02rem", lineHeight: 1.3 }}>
              <Brand name="Blend" /> Blend-Compatible Adapter
            </h2>
            <small style={{ display: "block", opacity: 0.85, marginTop: "0.3rem", fontSize: "0.8em", lineHeight: 1.4 }}>
              Circle Testnet USDC SEP-41 adapter. Blend TestnetV2 uses a separate faucet USDC issuer; on Mainnet both share canonical Circle USDC.
            </small>
            {claimableRefund > 0 && (
              <div style={{ marginTop: "1rem", fontSize: "0.88em" }}>
                <strong>Claimable refund: {claimableRefund.toFixed(6)} USDC</strong>
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem", flexWrap: "wrap" }}>
                  <button
                    className="lime"
                    disabled={txBusy}
                    onClick={() => executeVaultAction("redeposit_refund")}
                  >
                    Redeposit
                  </button>
                  <button
                    className="outline-btn"
                    disabled={txBusy}
                    onClick={() => executeVaultAction("withdraw_refund", claimableRefund)}
                  >
                    Withdraw refund
                  </button>
                </div>
              </div>
            )}
          </aside>

          <article>
            {tab === "Sessions" ? (
              <>
                <div className="row">
                  <h2>
                    Session receipts{" "}
                    <button
                      aria-label="Refresh receipts"
                      onClick={loadSummary}
                      disabled={loading}
                    >
                      <RefreshCw />
                    </button>
                  </h2>
                  <Select
                    label="Client type"
                    options={["All clients", "Apps", "Agents"]}
                    value={filter}
                    change={setFilter}
                  />
                </div>
                <div className="scroll">
                  {receipts.length === 0 ? (
                    <p style={{ padding: "1rem 0" }}>
                      {loading
                        ? "Loading live receipts from Neon Postgres…"
                        : "No settled sessions yet for this wallet. Issue a scoped credential in Models → API Setup and call /v1/chat/completions."}
                    </p>
                  ) : (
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
                        {receipts.map((r, i) =>
                          filter !== "All clients" && filter !== r.clientType ? null : (
                            <Fragment key={r.id}>
                              <tr
                                className="receipt"
                                onClick={() => setOpenIdx(openIdx === i ? -1 : i)}
                              >
                                <td>{r.clientLabel}</td>
                                <td>
                                  <span className="brand">
                                    <ModelLogo
                                      src={resolveModelBrand(r.modelId, r.modelName).logo}
                                      alt={r.modelFamily}
                                    />
                                    {r.modelName}
                                  </span>
                                </td>
                                <td>
                                  <Brand name={r.provider} /> · <Brand name={r.chain} />
                                </td>
                                <td>{Number(r.totalChargedUsdc).toFixed(6)} USDC</td>
                                <td>
                                  <span className="badge">{r.status}</span>
                                </td>
                                <td>
                                  <button
                                    aria-expanded={openIdx === i}
                                    aria-label={`Receipt details for ${r.clientLabel}`}
                                  >
                                    <ChevronDown />
                                  </button>
                                </td>
                              </tr>
                              {openIdx === i && (
                                <tr>
                                  <td colSpan={6} style={{ whiteSpace: "normal", lineHeight: 1.6 }}>
                                    <strong>{r.clientType === "Apps" ? "App" : "Agent"}</strong> ·{" "}
                                    {r.inputTokens} in / {r.outputTokens} out tokens · Provider cost{" "}
                                    {Number(r.providerCostUsdc).toFixed(6)} USDC · Net route fee{" "}
                                    {Number(r.netRouteCostUsdc).toFixed(6)} USDC · Yield used{" "}
                                    {Number(r.userYieldUsedUsdc).toFixed(6)} USDC · Principal{" "}
                                    {Number(r.principalUsedUsdc).toFixed(6)} USDC · Refund{" "}
                                    {Number(r.refundUsdc).toFixed(6)} USDC ({r.refundStatus})
                                    {r.failoverFrom ? ` · Auto-failover from ${r.failoverFrom}` : ""}
                                    {r.explorerUrl && (
                                      <>
                                        {" · "}
                                        <a
                                          className="tx-link"
                                          href={r.explorerUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          Stellar Expert <ExternalLink />
                                        </a>
                                      </>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          ),
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            ) : (
              <div className="setup" key={tab}>
                <h2>{tab} Circle Testnet USDC</h2>
                {!wallet ? (
                  <p>
                    Connect Freighter on Stellar Testnet to{" "}
                    {tab.toLowerCase()} official Circle Testnet USDC in{" "}
                    <code>darcy-vault</code>.
                  </p>
                ) : (
                  <>
                    <p>
                      Wallet balance:{" "}
                      <strong>{(summary?.walletBalanceUsdc ?? 0).toFixed(4)} USDC</strong> ·
                      Vault principal:{" "}
                      <strong>{principal.toFixed(4)} USDC</strong>
                    </p>
                    {!summary?.hasUsdcTrustline && tab === "Deposit" && (
                      <div style={{ marginBottom: "0.8rem" }}>
                        <p>
                          Your Stellar Testnet account needs a Circle USDC trustline before depositing.
                        </p>
                        <button
                          className="lime"
                          disabled={txBusy}
                          onClick={() => executeVaultAction("trustline")}
                        >
                          Enable Circle USDC Trustline
                        </button>
                      </div>
                    )}
                    <label>
                      Amount (USDC){" "}
                      <input
                        type="number"
                        min="0.000001"
                        step="0.01"
                        placeholder="0.00"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>
                    <div>
                      <button
                        className="lime"
                        disabled={txBusy || !wallet}
                        onClick={() =>
                          executeVaultAction(tab === "Deposit" ? "deposit" : "withdraw")
                        }
                      >
                        {txBusy ? "Processing…" : `${tab} USDC`}
                      </button>
                    </div>
                    {txMessage && (
                      <p role="status">
                        {txMessage}{" "}
                        {txExplorerUrl && (
                          <a
                            className="tx-link"
                            href={txExplorerUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            View on Stellar Expert <ExternalLink />
                          </a>
                        )}
                      </p>
                    )}
                  </>
                )}

                {summary && summary.events.length > 0 && (
                  <div style={{ marginTop: "1.25rem" }}>
                    <h3>Recent on-chain vault transactions</h3>
                    {summary.events.map((ev) => (
                      <div className="cred-row" key={ev.id}>
                        <span>
                          {ev.eventType} · {Number(ev.amountUsdc).toFixed(4)} USDC ({ev.status})
                        </span>
                        {ev.explorerUrl && (
                          <a
                            className="tx-link"
                            href={ev.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Explorer <ExternalLink />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </article>
        </div>
      </Panel>
    </main>
  );
}
