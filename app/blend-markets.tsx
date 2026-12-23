"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { blendPools, formatApy, formatTvl, type BlendSnapshot } from "../lib/blend-markets";
import { useNetwork } from "../lib/network-context";
import { Brand } from "./ui";
import "./blend-markets.css";

const interval = 5 * 60_000;
const time = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", timeZone: "UTC",
});

export function BlendMarkets() {
  const { isMainnet } = useNetwork();
  const [snapshot, setSnapshot] = useState<BlendSnapshot | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    let nextCheck = 0;
    let timer: number | undefined;

    async function load() {
      if (document.hidden || busy || Date.now() < nextCheck) return;
      window.clearTimeout(timer);
      busy = true;
      setStatus("loading");
      try {
        const response = await fetch("/api/blend", { signal });
        if (!response.ok) throw new Error("Unavailable");
        const data: BlendSnapshot = await response.json();
        if (signal.aborted) return;
        setSnapshot(data);
        setStatus("ready");
        nextCheck = Date.now() + interval;
      } catch {
        if (signal.aborted) return;
        setSnapshot(null);
        setStatus("error");
      } finally {
        busy = false;
        if (!signal.aborted) timer = window.setTimeout(load, interval);
      }
    }

    void load();
    document.addEventListener("visibilitychange", load);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", load);
      controller.abort();
    };
  }, [attempt]);

  return (
    <section className="blend-markets" aria-label="Blend V2 USDC market rates">
      <div className="blend-heading">
        <Brand name="Blend" hideLabel />
        <div>
          <h2>Blend V2 <span>USDC</span></h2>
          <p>
            {isMainnet
              ? "Stellar mainnet · Live pool APY from DefiLlama."
              : "Stellar mainnet · Rates don’t apply to testnet funds."}
          </p>
        </div>
      </div>
      {blendPools.map(({ id, name }) => {
        const rate = snapshot?.rates.find((item) => item.id === id);
        return (
          <a key={id} className="blend-pool" href={"https://defillama.com/yields/pool/" + id}
            target="_blank" rel="noopener noreferrer">
            <span>{name} <ArrowUpRight aria-hidden /></span>
            {rate ? (
              <div>
                <strong>{formatApy(rate.apy)} <small>APY</small></strong>
                <span title={"$" + rate.tvlUsd.toLocaleString("en-US")}>
                  {formatTvl.format(rate.tvlUsd)} TVL
                </span>
              </div>
            ) : (
              <div>{status === "loading" ? "Checking rates…" : "Rate unavailable"}</div>
            )}
          </a>
        );
      })}
      <div className="blend-source">
        <span>DefiLlama</span>
        <div role="status">
          {status === "error" ? (
            <button onClick={() => setAttempt((count) => count + 1)} aria-label="Retry Blend rates"><RefreshCw aria-hidden /> Retry</button>
          ) : status === "loading" ? "Checking…" : snapshot && (
            <time dateTime={new Date(snapshot.checkedAt).toISOString()}>
              Checked {time.format(snapshot.checkedAt)} UTC
            </time>
          )}
        </div>
      </div>
    </section>
  );
}
