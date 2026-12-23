"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Wallet, X } from "lucide-react";
import { useWallet } from "../lib/wallet/context";
import { useNetwork } from "../lib/network-context";
import { stellarAccountUrl } from "../lib/config";
import { atFundingCap, CIRCLE_FAUCET } from "../lib/wallet/testnet";

import { Usdc } from "./usdc";

export default function WalletMenu() {
  const wallet = useWallet();
  const { network, isMainnet } = useNetwork();
  const networkLabel = isMainnet ? "Stellar Mainnet" : "Stellar Testnet";
  const popover = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const cooldown = Math.max(0, Math.ceil((wallet.cooldownUntil - now) / 1_000));
  const capped =
    wallet.usdcBalance !== null && atFundingCap(wallet.usdcBalance);

  useEffect(() => {
    if (!wallet.cooldownUntil) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1_000);
    return () => clearInterval(timer);
  }, [wallet.cooldownUntil]);

  return (
    <div className="wallet-slot">
      <button
        className="lime wallet"
        popoverTarget="stellar-wallet"
        aria-label={
          wallet.isConnected ? `Open ${networkLabel} wallet` : undefined
        }
        onClick={() => {
          setConfirmReset(false);
          if (wallet.isConnected) void wallet.refreshBalance();
        }}
      >
        {wallet.isConnected ? (
          <>
            <Usdc value={wallet.usdcBalance} compact />
            <ChevronDown aria-hidden />
          </>
        ) : (
          "Connect Wallet"
        )}
      </button>
      <div
        ref={popover}
        className="wallet-menu"
        id="stellar-wallet"
        popover="auto"
        aria-labelledby="wallet-menu-title"
      >
        <div className="wallet-menu-header">
          <div>
            <small>{networkLabel}</small>
            <h2 id="wallet-menu-title">
              {wallet.isConnected ? "Your wallet" : "Connect wallet"}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close wallet menu"
            onClick={() => popover.current?.hidePopover()}
          >
            <X />
          </button>
        </div>
        {wallet.address ? (
          <>
            <div className="wallet-identity">
              <span>
                {wallet.mode === "demo"
                  ? "Demo account — key stays in this browser"
                  : "Freighter / Varial"}
              </span>
              <a
                href={stellarAccountUrl(wallet.address, network)}
                target="_blank"
                rel="noreferrer"
                aria-label={`View ${wallet.address} on Stellar Expert`}
              >
                {wallet.address.slice(0, 7)}…{wallet.address.slice(-5)}{" "}
                <ArrowUpRight aria-hidden />
              </a>
            </div>
            <div className="wallet-balance">
              <span>{isMainnet ? "Circle Mainnet USDC" : "Circle Testnet USDC"}</span>
              <strong>
                {wallet.usdcBalance === null
                  ? "Balance unavailable"
                  : <Usdc value={wallet.usdcBalance} />}
              </strong>
            </div>
            {!isMainnet && (
              <>
                <button
                  className="lime wallet-claim"
                  onClick={() => void wallet.claim()}
                  disabled={
                    wallet.busy ||
                    capped ||
                    cooldown > 0 ||
                    wallet.usdcBalance === null
                  }
                >
                  Get 10 USDC
                </button>
                <p className="wallet-note">
                  {capped
                    ? "Claims are disabled at 20.00 USDC or more."
                    : cooldown > 0
                      ? `Next claim in ${cooldown}s.`
                      : "Swaps Testnet XLM for exactly 10.00 USDC. Claims have a 60-second cooldown."}
                </p>
              </>
            )}
            {wallet.usdcBalance === null && !wallet.busy && (
              <button
                className="wallet-link"
                onClick={() => void wallet.refreshBalance()}
              >
                Refresh balance
              </button>
            )}
            {wallet.mode === "demo" &&
              (confirmReset ? (
                <div className="wallet-reset">
                  <p>
                    Deleting this key permanently removes your access to this
                    demo account and its testnet balance.
                  </p>
                  <button
                    className="wallet-link"
                    onClick={() => {
                      wallet.resetDemo();
                      setConfirmReset(false);
                    }}
                    disabled={wallet.busy}
                  >
                    Delete demo key
                  </button>
                  <button
                    className="wallet-link"
                    onClick={() => setConfirmReset(false)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <p className="wallet-note">
                  Disconnect keeps this demo key on this device.
                </p>
              ))}
            <div className="wallet-actions">
              <button
                onClick={() => {
                  wallet.disconnect();
                  popover.current?.hidePopover();
                }}
                disabled={wallet.busy}
              >
                Disconnect
              </button>
              {wallet.mode === "demo" && !confirmReset && (
                <button
                  onClick={() => setConfirmReset(true)}
                  disabled={wallet.busy}
                >
                  Reset demo
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="wallet-choices">
            <button
              onClick={() => void wallet.connect("stellar")}
              disabled={wallet.busy}
            >
              <Wallet aria-hidden />
              <span>
                <strong>Stellar Wallet</strong>
                <small>
                  Use Freighter or Varial on {isMainnet ? "Mainnet (real USDC)" : "Testnet"}.
                </small>
              </span>
            </button>
            {!isMainnet && (
              <button
                onClick={() => void wallet.connect("demo")}
                disabled={wallet.busy}
              >
                <Wallet aria-hidden />
                <span>
                  <strong>Demo Account</strong>
                  <small>
                    Create a local wallet and fund it with Testnet XLM and Circle
                    USDC.
                  </small>
                </span>
              </button>
            )}
          </div>
        )}
        <p className="wallet-feedback" role="status">
          {wallet.message}
        </p>
        {wallet.offerCircleFaucet && (
          <a
            className="wallet-link"
            href={CIRCLE_FAUCET}
            target="_blank"
            rel="noreferrer"
          >
            Open Circle’s Testnet Faucet <ArrowUpRight aria-hidden />
          </a>
        )}
      </div>
    </div>
  );
}
