"use client";
import { useCallback, useEffect, useRef, useState, Fragment } from "react";
import { ChevronDown, ExternalLink, RefreshCw } from "lucide-react";
import { Panel, Metrics, Select, Brand, ModelLogo } from "../ui";
import { useWallet } from "../../lib/wallet/context";
import { useNetwork } from "../../lib/network-context";
import { resolveModelBrand } from "../../lib/model-logos";
import { stellarContractUrl } from "../../lib/config";
import { formatUsdc } from "../../lib/usdc";
import { BlendMarkets } from "../blend-markets";
import { Usdc } from "../usdc";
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
  withdrawableUsdc: number | null;
  yieldUsedUsdc: number;
  positionAvailable: boolean;
  yieldAvailable: boolean;
  blendReserve: { suppliedUsdc: number; borrowedUsdc: number; utilizationPercent: number } | null;
  protocolUserPool: {
    totalPrincipal: number;
    totalYieldAccrued: number;
    totalYieldAvailable: number;
  } | null;
  historyAvailable: boolean;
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
  const { address: wallet, usdcBalance, signTransaction, refreshBalance } = useWallet();
  const { network, isMainnet } = useNetwork();
  const networkLabel = isMainnet ? "Stellar Mainnet" : "Stellar Testnet";
  const usdcLabel = isMainnet ? "Circle Mainnet USDC" : "Circle Testnet USDC";
  const [vaultSummary, setSummary] = useState<VaultSummary | null>(null);
  const summary = vaultSummary?.walletAddress === (wallet ?? null) ? vaultSummary : null;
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
    setSummary(null);
    setLoading(true);
    try {
      const params = new URLSearchParams({ network });
      if (wallet) params.set("wallet", wallet);
      const res = await fetch(`/api/vault/summary?${params.toString()}`, {
        cache: "no-store",
        signal: request.signal,
      });
      if (!res.ok) throw new Error("Failed to load vault state");
      const next: VaultSummary = await res.json();
      if (!request.signal.aborted) setSummary(next);
    } catch {
      if (!request.signal.aborted) setSummary(null);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [wallet, network]);

  useEffect(() => {
    void loadSummary();
    return () => summaryRequest.current?.abort();
  }, [loadSummary]);

  // Refresh distributions and session spending when returning from another tab.
  useEffect(() => {
    if (!wallet) return;
    function onVisibilityChange() {
      if (!document.hidden) void loadSummary();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [wallet, loadSummary]);

  async function executeVaultAction(
    action: "deposit" | "withdraw" | "withdraw_refund" | "redeposit_refund" | "trustline",
    explicitAmount?: number,
  ) {
    if (!wallet) {
      setTxMessage(`Connect a ${networkLabel} wallet first.`);
      return;
    }
    const amt = explicitAmount ?? (action === "deposit" || action === "withdraw" ? Number(amount) : 0);
    if (
      action !== "trustline" &&
      action !== "redeposit_refund" &&
      (!Number.isFinite(amt) || amt <= 0)
    ) {
      setTxMessage(`Enter a valid ${usdcLabel} amount.`);
      return;
    }

    if (action === "withdraw" || action === "deposit") {
      if (Number(amt.toFixed(7)) !== amt) {
        setTxMessage("Use up to seven decimal places.");
        return;
      }
      if (action === "deposit" && usdcBalance != null && amt > Number(usdcBalance)) {
        setTxMessage("Amount exceeds the wallet balance.");
        return;
      }
      if (action === "withdraw" && amt > (summary?.withdrawableUsdc ?? 0)) {
        setTxMessage("Amount exceeds the withdrawable balance.");
        return;
      }
    }

    setTxBusy(true);
    setTxMessage("Preparing Soroban transaction XDR…");
    setTxExplorerUrl("");
    try {
      const prepRes = await fetch("/api/vault/prepare-tx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          network,
          walletAddress: wallet,
          action,
          amountUsdc: amt > 0 ? amt : undefined,
        }),
      });
      const prepData = await prepRes.json();
      if (!prepRes.ok) throw new Error(prepData.error || "Failed to prepare transaction");

      setTxMessage("Waiting for wallet signature…");
      const signedXdr = await signTransaction(prepData.xdr);

      setTxMessage(`Submitting to ${networkLabel}…`);
      const subRes = await fetch("/api/vault/prepare-tx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          network,
          walletAddress: wallet,
          action: "submit",
          signedXdr,
          amountUsdc: amt > 0 ? amt : undefined,
          eventType: action,
        }),
      });
      const subData = await subRes.json();
      if (!subRes.ok) throw new Error(subData.error || "Transaction submission failed");

      setTxMessage(
        subData.status !== "SUCCESS" ? `Submitted to ${networkLabel}. Confirmation pending.`
          : subData.payoutUsdc != null ? "Withdrew " + formatUsdc(subData.payoutUsdc) + " USDC."
          : `Confirmed on ${networkLabel}.`
      );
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

  useEffect(() => {
    setAmount("");
    setTxMessage("");
    setTxExplorerUrl("");
  }, [wallet, tab]);

  const pool = summary?.protocolUserPool;
  const blend = summary?.blendReserve;
  const principal = summary?.positionAvailable ? summary.principalUsdc : null;
  const accruedYield = summary?.yieldAvailable ? summary.accruedYieldUsdc : null;
  const available = summary?.withdrawableUsdc != null ? summary.availableUsdc : null;
  const usageAvailable = wallet ? summary?.positionAvailable : summary?.historyAvailable;
  const yieldUsed = usageAvailable ? summary?.yieldUsedUsdc : null;
  const formBalance = tab === "Deposit" ? usdcBalance : summary?.withdrawableUsdc;
  const claimableRefund = summary?.claimableRefundUsdc ?? 0;
  const receipts = summary?.receipts ?? [];
  const hasMatchingReceipts = receipts.some((receipt) =>
    filter === "All clients" || receipt.clientType === filter
  );

  return (
    <main aria-label="Vault">
      <div className="hero vault">
        <Metrics
          items={wallet ? [
            { label: "Vault total", value: <Usdc value={available} compact />, detail: "Excludes wallet funds" },
            { label: "Principal", value: <Usdc value={principal} compact />, detail: "Remaining deposits" },
            { label: "Unused yield", value: <Usdc value={accruedYield} compact />, detail: isMainnet ? "Estimate from Darcy deposits" : "Used before principal" },
            { label: "Wallet balance", value: <Usdc value={usdcBalance} compact />, detail: "Outside the vault" },
          ] : isMainnet ? [
            { label: "USDC supplied", value: <Usdc value={blend?.suppliedUsdc} compact />, detail: "All Fixed Pool suppliers" },
            { label: "USDC borrowed", value: <Usdc value={blend?.borrowedUsdc} compact />, detail: "Outstanding debt" },
            { label: "Utilization", value: blend ? blend.utilizationPercent.toFixed(2) + "%" : "—", detail: "Borrowed share of supply" },
          ] : [
            { label: "Pool principal", value: <Usdc value={pool?.totalPrincipal} compact />, detail: "Across all accounts" },
            { label: "Yield funded", value: <Usdc value={pool?.totalYieldAccrued} compact />, detail: "All time" },
            { label: "Unused yield", value: <Usdc value={pool?.totalYieldAvailable} compact />, detail: "Across all accounts" },
          ]}
        />
        <div className="hero-note">
          <button
            className="refresh-vault"
            aria-label="Refresh vault and wallet balances"
            disabled={loading || txBusy}
            onClick={() => {
              void loadSummary();
              if (wallet) void refreshBalance();
            }}
          >
            <RefreshCw aria-hidden />
          </button>
          <span role="status">{networkLabel} · {loading ? "Updating balances…"
            : (wallet ? available == null : isMainnet ? !blend : !pool) ? "Vault data unavailable. Refresh to retry."
            : isMainnet
              ? wallet
                ? "Live Blend V2 Mainnet Fixed Pool position (canonical Circle USDC)."
                : "Live Blend V2 Mainnet Fixed Pool totals. Connect your wallet to supply or withdraw."
            : wallet ? "Vault total includes principal, unused yield and refunds."
            : "Pool totals. Connect your wallet to see your balances."}</span>
        </div>
      </div>

      <Panel
        tabs={["Deposit", "Withdraw", "Sessions"]}
        change={setTab}
        value={tab}
      >
        <BlendMarkets />
        <div className="split sessions">
          <aside>
            <h2>Yield usage</h2>
            <h1><Usdc value={yieldUsed} /></h1>
            <span>{wallet ? "Applied to inference" : "In recent public receipts"}</span>
            <YieldChart
              receipts={receipts}
              status={loading ? "loading" : summary?.historyAvailable ? "ready" : "unavailable"}
            />
            <div className="yield-info">
              <strong>How yield works</strong>
              <p>
                {isMainnet ? (
                  <>
                    Mainnet deposits supply directly to the official{" "}
                    <a
                      className="tx-link"
                      href={stellarContractUrl(
                        summary?.vaultContractId || "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD",
                        "mainnet",
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Blend V2 Fixed Pool <ExternalLink />
                    </a>{" "}
                    on Stellar Mainnet. The supply rate varies and withdrawals depend on pool liquidity.
                  </>
                ) : (
                  "Darcy spends yield before principal on inference. Deposits stay in the vault because Blend’s testnet pool uses a different USDC asset."
                )}
              </p>
            </div>
            {claimableRefund > 0 && (
              <div style={{ marginTop: "1rem", fontSize: "0.88em" }}>
                <strong>Claimable refund: {formatUsdc(claimableRefund)} USDC</strong>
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
                  <h2>Session receipts</h2>
                  <Select
                    label="Client type"
                    options={["All clients", "Apps", "Agents"]}
                    value={filter}
                    change={setFilter}
                  />
                </div>
                <div className="scroll">
                  {!hasMatchingReceipts ? (
                    <p style={{ padding: "1rem 0" }}>
                      {loading
                        ? "Loading receipts…"
                        : !summary?.historyAvailable ? "Receipts unavailable. Refresh to retry."
                        : filter !== "All clients" ? "No recent receipts for this client type."
                        : wallet ? "No sessions yet. Create an API credential in Models to get started."
                        : "No public receipts yet."}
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
                                <td>{formatUsdc(r.totalChargedUsdc)} USDC</td>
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
                                    {formatUsdc(r.providerCostUsdc)} USDC · Net route fee{" "}
                                    {formatUsdc(r.netRouteCostUsdc)} USDC · Yield used{" "}
                                    {formatUsdc(r.userYieldUsedUsdc)} USDC · Principal{" "}
                                    {formatUsdc(r.principalUsedUsdc)} USDC · Refund{" "}
                                    {formatUsdc(r.refundUsdc)} USDC ({r.refundStatus})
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
                                          {r.explorerUrl.includes("basescan.org") ? "BaseScan" : "Stellar Expert"} <ExternalLink />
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
                <h2>{tab} {usdcLabel}</h2>
                {tab === "Deposit" && (
                  <p>
                    {isMainnet
                      ? "Supplies real Circle Mainnet USDC directly into Blend V2 Mainnet (Official Fixed Pool). Sign with Freighter or Varial."
                      : "No automatic Blend yield on testnet. Your share earns yield only from distributions funded after you deposit."}
                  </p>
                )}
                {!wallet ? (
                  <p>Connect your {networkLabel} wallet to continue.</p>
                ) : (
                  <>
                    <p>
                      {tab === "Deposit" ? "In wallet" : "Available to withdraw"}{" "}
                      <strong><Usdc value={formBalance} /></strong>
                      {Number(formBalance) > 0 && (
                        <button
                          className="max-amount"
                          aria-label={tab === "Deposit" ? "Use full wallet balance" : "Use full withdrawable balance"}
                          disabled={txBusy}
                          onClick={() => {
                            setAmount(String(Number(formBalance)));
                            setTxMessage("");
                            setTxExplorerUrl("");
                          }}
                        >
                          Max
                        </button>
                      )}
                    </p>
                    {tab === "Withdraw" && (
                      <p>Includes unused yield. Refunds are withdrawn separately. The payout depends on the share price at settlement.</p>
                    )}
                    {summary?.accountExists && !summary.hasUsdcTrustline && tab === "Deposit" && (
                      <div style={{ marginBottom: "0.8rem" }}>
                        <p>
                          Your {networkLabel} account needs a Circle USDC trustline before depositing.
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
                        min="0.0000001"
                        step="0.0000001"
                        inputMode="decimal"
                        disabled={txBusy}
                        placeholder="0.00"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>
                    <div>
                      <button
                        className="lime"
                        disabled={txBusy || (tab === "Withdraw" && !summary?.withdrawableUsdc)
                          || (tab === "Deposit" && summary?.accountExists && !summary.hasUsdcTrustline)}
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
                          {ev.eventType} · {formatUsdc(ev.amountUsdc)} USDC ({ev.status})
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
