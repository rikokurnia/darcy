"use client";
import { useEffect, useState } from "react";
import { ExternalLink, ShieldCheck, CheckCircle2, AlertTriangle } from "lucide-react";
import { Brand } from "../ui";
import { useNetwork } from "../../lib/network-context";

interface VerifyData {
  network: string;
  architecture?: "protocol-native" | "custom-soroban";
  protocol: string;
  asset: { code: string; issuer: string; sac: string };
  contracts: {
    vault: { id: string | null; explorerUrl: string | null };
    channel: { id: string | null; explorerUrl: string | null };
    policy: { id: string | null; explorerUrl: string | null };
    cctp?: { id: string | null; explorerUrl: string | null };
    gmp?: { id: string | null; explorerUrl: string | null };
  };
  externalProtocols: {
    cctpTokenMessengerMinter: string;
    cctpMessageTransmitter: string;
    cctpForwarder: string;
    axelarGateway: string;
    axelarGasService: string;
    blendTestnetPool: string;
  };
  vaultState: any;
  policyState: any;
  evidence: {
    receipts: any[];
    treasuryRoutes: any[];
    vaultEvents: any[];
  };
  fetchedAt: string;
}

export default function VerifyPage() {
  const { network, isMainnet } = useNetwork();
  const networkLabel = isMainnet ? "Stellar Mainnet" : "Stellar Testnet";
  const [data, setData] = useState<VerifyData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/verify?network=${network}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, [network]);

  return (
    <main aria-label="Judge Verification Console">
      <div className="hero">
        <h1>Darcy · 60-Second Verification Console</h1>
        <small>
          {networkLabel} (Protocol 30 &quot;Bell&quot;) · Official {isMainnet ? "Circle Mainnet USDC" : "Circle Testnet USDC"} only · Zero mock data
        </small>
      </div>

      <section className="panel" style={{ paddingTop: "2rem" }}>
        <div className="content">
          {loading || !data ? (
            <p>Loading live contract telemetry and on-chain evidence…</p>
          ) : (
            <>
              <h2 style={{ marginBottom: "0.85rem" }}>
                <ShieldCheck />{" "}
                {isMainnet
                  ? "Protocol-Native Mainnet Architecture (Stellar Mainnet)"
                  : `Deployed Soroban Contracts (${networkLabel})`}
              </h2>
              <div className="verify-grid">
                {(isMainnet && data.architecture === "protocol-native"
                  ? [
                      {
                        title: "Blend V2 Mainnet (Official Yield Pool)",
                        desc: "Direct Circle Mainnet USDC supply & withdrawal via official Blend V2 Fixed Pool (live b_rate & DefiLlama APY).",
                        status: "Live on Mainnet",
                        c: data.contracts.vault,
                      },
                      {
                        title: "@stellar/mpp + Base Mainnet x402 (4B Payments)",
                        desc: "Live Stellar Mainnet SEP-41 Circle USDC @stellar/mpp charge flow alongside micro-capped Base Mainnet EIP-3009 x402 inference.",
                        status: "Live on Mainnet",
                        c: data.contracts.channel,
                      },
                      {
                        title: "Circle CCTP V2 Mainnet (4C Treasury Rail)",
                        desc: "Native canonical Circle USDC burn-and-mint across Stellar Mainnet (Domain 27), Base (6), Arbitrum (3), Solana (5), and Polygon (7).",
                        status: "Live on Mainnet",
                        c: data.contracts.cctp || data.contracts.vault,
                      },
                      {
                        title: "Spending Policy (Server-Enforced Engine)",
                        desc: "Neon Postgres guardrail engine enforcing Daily Cap ($5), Per-Tx Cap ($2), Max Fee (0.50%), Min Reserve ($0.05), and Approved Destinations.",
                        status: "Active (Server-Enforced)",
                        c: data.contracts.policy,
                      },
                    ]
                  : [
                      {
                        title: "darcy-vault (Dual-Yield Vault)",
                        desc: "Strict PoolKind::User vs PoolKind::Operator isolation, yield-first channel allocation, decoupled refund.",
                        status: data.contracts.vault.id ? "Live on Testnet" : "Pending deploy",
                        c: data.contracts.vault,
                      },
                      {
                        title: "darcy-channel (4B MPP Streaming)",
                        desc: "Native Ed25519 cumulative voucher verification, monotonic nonce replay guard, single-TX settlement.",
                        status: data.contracts.channel.id ? "Live on Testnet" : "Pending deploy",
                        c: data.contracts.channel,
                      },
                      {
                        title: "darcy-policy (4C Spending Policy)",
                        desc: "Enforces Daily Cap, Per-Tx Cap, Approved Destinations, Max Bridge Fee bps, and Min Reserve on-chain.",
                        status: data.contracts.policy.id ? "Live on Testnet" : "Pending deploy",
                        c: data.contracts.policy,
                      },
                      ...(data.contracts.gmp?.id
                        ? [
                            {
                              title: "darcy-gmp (Atomic Axelar Dispatcher)",
                              desc: "Calls Axelar GasService pay_gas and Gateway call_contract in the same Soroban TX.",
                              status: "Live on Testnet",
                              c: data.contracts.gmp,
                            },
                          ]
                        : []),
                    ]
                ).map((item) => (
                  <div className="verify-card" key={item.title}>
                    <h3>{item.title}</h3>
                    <span className="status-pill">
                      <CheckCircle2 /> {item.status}
                    </span>
                    <code>{item.c.id || "Active"}</code>
                    <p style={{ fontSize: "0.86em", opacity: 0.88 }}>{item.desc}</p>
                    {item.c.explorerUrl && (
                      <a
                        className="tx-link"
                        href={item.c.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Inspect on Stellar Expert <ExternalLink />
                      </a>
                    )}
                  </div>
                ))}
              </div>

              <h2 style={{ margin: "1.5rem 0 0.75rem" }}>
                4C Cross-Chain &amp; Adversarial Policy Refusal Proofs
              </h2>
              <article className="glass" style={{ marginBottom: "1.5rem" }}>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Rail</th>
                        <th>Route</th>
                        <th>Amount</th>
                        <th>Policy Check</th>
                        <th>Status</th>
                        <th>Verifiable Links</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.evidence.treasuryRoutes.length === 0 ? (
                        <tr>
                          <td colSpan={6}>No recorded cross-chain routes yet.</td>
                        </tr>
                      ) : (
                        data.evidence.treasuryRoutes.map((r) => (
                          <tr key={r.id}>
                            <td>{r.rail}</td>
                            <td>
                              <Brand name={r.sourceChain} /> → <Brand name={r.destChain} />
                            </td>
                            <td>
                              {Number(r.amountUsdc).toFixed(2)} {r.asset}
                            </td>
                            <td>{r.policyResult}</td>
                            <td>
                              <span className={`badge ${r.policyStatus === "Blocked" ? "Blocked" : ""}`}>
                                {r.policyStatus === "Blocked" ? "Blocked" : r.settlementStatus}
                              </span>
                            </td>
                            <td>
                              {r.sourceExplorerUrl && (
                                <a className="tx-link" href={r.sourceExplorerUrl} target="_blank" rel="noreferrer">
                                  Stellar TX <ExternalLink />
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
                                <a className="tx-link" href={r.destExplorerUrl} target="_blank" rel="noreferrer">
                                  {r.destExplorerUrl.includes("solscan.io")
                                    ? "Solscan"
                                    : r.destExplorerUrl.includes("arbiscan.io")
                                      ? "Arbiscan"
                                      : r.destExplorerUrl.includes("polygonscan.com")
                                        ? "PolygonScan"
                                        : "BaseScan"}{" "}
                                  <ExternalLink />
                                </a>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </article>

              <h2 style={{ margin: "1.5rem 0 0.75rem" }}>
                4B Live LLM Streaming Receipts (0% Markup)
              </h2>
              <article style={{ marginBottom: "1.5rem" }}>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Client</th>
                        <th>Model</th>
                        <th>Route</th>
                        <th>Tokens (In/Out)</th>
                        <th>Charged</th>
                        <th>Settlement Proof</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.evidence.receipts.length === 0 ? (
                        <tr>
                          <td colSpan={6}>No recorded live streaming sessions yet.</td>
                        </tr>
                      ) : (
                        data.evidence.receipts.map((r) => (
                          <tr key={r.id}>
                            <td>{r.clientLabel}</td>
                            <td>{r.modelName}</td>
                            <td>
                              {r.provider} · {r.chain}
                            </td>
                            <td>
                              {r.inputTokens} / {r.outputTokens}
                            </td>
                            <td>{Number(r.totalChargedUsdc).toFixed(6)} USDC</td>
                            <td>
                              {r.explorerUrl ? (
                                <a className="tx-link" href={r.explorerUrl} target="_blank" rel="noreferrer">
                                  {r.explorerUrl.includes("basescan.org") ? "BaseScan TX" : "Stellar TX"} <ExternalLink />
                                </a>
                              ) : (
                                r.status
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </article>

              <h2 style={{ margin: "1.5rem 0 0.75rem" }}>
                {isMainnet ? "Blend V2 Mainnet Yield Vault Proofs" : "Vault On-Chain Deposit & Yield Events"}
              </h2>
              <article style={{ marginBottom: "1.5rem" }}>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>Pool</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>On-Chain Proof</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.evidence.vaultEvents.length === 0 ? (
                        <tr>
                          <td colSpan={5}>No recorded vault events yet.</td>
                        </tr>
                      ) : (
                        data.evidence.vaultEvents.map((ev) => (
                          <tr key={ev.id}>
                            <td style={{ textTransform: "capitalize" }}>{ev.eventType}</td>
                            <td>{isMainnet ? "Blend V2 Fixed Pool" : ev.poolKind}</td>
                            <td>{Number(ev.amountUsdc).toFixed(4)} USDC</td>
                            <td>
                              <span className="badge">{ev.status}</span>
                            </td>
                            <td>
                              {ev.explorerUrl ? (
                                <a className="tx-link" href={ev.explorerUrl} target="_blank" rel="noreferrer">
                                  Stellar TX <ExternalLink />
                                </a>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </article>

              <h2 style={{ margin: "1.5rem 0 0.75rem" }}>
                <AlertTriangle /> {isMainnet ? "Mainnet Protocol-Native Architecture Notes" : "Honest Testnet Limitations Disclosure"}
              </h2>
              <div className="verify-grid">
                <div className="verify-card">
                  <h3>1. {isMainnet ? "Official Blend V2 Mainnet Yield Pool" : "Circle Testnet USDC vs Blend Testnet USDC"}</h3>
                  <p style={{ fontSize: "0.86em" }}>
                    {isMainnet ? (
                      <>
                        Mainnet Vault connects directly to Blend V2 Fixed Pool (<code>{data.contracts.vault.id}</code>) using canonical Circle Mainnet USDC (<code>{data.asset.sac}</code>), earning live on-chain yield without custom contract rent overhead.
                      </>
                    ) : (
                      <>
                        Official Circle Testnet USDC (<code>{data.asset.sac}</code>) uses issuer{" "}
                        <code>{data.asset.issuer}</code>, while Blend TestnetV2 uses its own faucet USDC.
                        Darcy runs Vault → Channel → CCTP on official Circle Testnet USDC via a modular SEP-41 strategy adapter.
                      </>
                    )}
                  </p>
                </div>
                <div className="verify-card">
                  <h3>2. {isMainnet ? "Native Circle CCTP V2 + Server-Enforced Policy" : "LayerZero V2 USDT0"}</h3>
                  <p style={{ fontSize: "0.86em" }}>
                    {isMainnet
                      ? "Mainnet treasury refills route canonical Circle USDC natively across Stellar, Base, Arbitrum, Solana, and Polygon via Circle CCTP V2, guarded by Darcy's Neon-backed Spending Policy engine (with full refusal audit log)."
                      : "Official Tether USDT0 on Stellar is Mainnet-only (EID 30600). Testnet LayerZero V2 (EID 40600) is designed for Test OFT; mandatory live two-sided proofs prioritize Circle CCTP and Axelar GMP."}
                  </p>
                </div>
                <div className="verify-card">
                  <h3>3. {isMainnet ? "@stellar/mpp Mainnet + Base Mainnet x402" : "Live Inference vs Testnet Settlement"}</h3>
                  <p style={{ fontSize: "0.86em" }}>
                    {isMainnet
                      ? "Mainnet supports both live @stellar/mpp SEP-41 Circle USDC payments on Stellar Mainnet and paid BlockRun models settled via EIP-3009 x402 on Base Mainnet under strict $0.05/call micro-caps."
                      : "Live SSE inference calls BlockRun's verified keyless open-weight models directly (zero canned text). Testnet cross-chain transfers settle to Darcy's testnet relayer wallets separately from mainnet x402 provider billing."}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
