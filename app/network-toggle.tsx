"use client";

import { useNetwork } from "../lib/network-context";

export default function NetworkToggle() {
  const { network, setNetwork } = useNetwork();

  return (
    <div
      className="network-toggle"
      role="group"
      aria-label="Stellar network"
    >
      <button
        type="button"
        aria-pressed={network === "testnet"}
        onClick={() => setNetwork("testnet")}
      >
        <i className="net-dot" aria-hidden />
        Testnet
      </button>
      <button
        type="button"
        aria-pressed={network === "mainnet"}
        onClick={() => setNetwork("mainnet")}
      >
        <i className="net-dot" aria-hidden />
        Mainnet
      </button>
    </div>
  );
}
