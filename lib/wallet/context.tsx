"use client";

import { Keypair } from "@stellar/stellar-sdk";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { claimUsdc, FundingError, readMainnetWallet, readWallet } from "./testnet";
import {
  connectStellarWallet,
  demoSession,
  type WalletSession,
} from "./signing";
import { useNetwork } from "../network-context";
import type { NetworkMode } from "../config";

const demoKey = "darcy:wallet:demo-secret:testnet";
const demoActive = "darcy:wallet:demo-active:testnet";
const firstClaim = (address: string) => `darcy:wallet:first-claim:${address}`;
type PrepareMppChannel = typeof import("./mpp").prepareMppChannel;
type Snapshot = Awaited<ReturnType<typeof readWallet>>;

type WalletContextValue = {
  address: string | null;
  mode: WalletSession["mode"] | null;
  network: NetworkMode;
  usdcBalance: string | null;
  isConnected: boolean;
  signTransaction: WalletSession["signTransaction"];
  /** SEP-53 over encodeWalletAuthPayload(bytes). This is not a raw Ed25519 voucher signature. */
  signAuthPayload: WalletSession["signAuthPayload"];
  refreshBalance: () => Promise<void>;
  prepareMppChannel: (
    options: Parameters<PrepareMppChannel>[1],
  ) => ReturnType<PrepareMppChannel>;
  connect: (mode: WalletSession["mode"]) => Promise<void>;
  claim: () => Promise<void>;
  disconnect: () => void;
  resetDemo: () => void;
  cooldownUntil: number;
  busy: boolean;
  message: string;
  offerCircleFaucet: boolean;
};

const WalletContext = createContext<WalletContextValue | null>(null);

function restoreDemo() {
  const secret = localStorage.getItem(demoKey);
  return secret ? demoSession(Keypair.fromSecret(secret)) : null;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const { network } = useNetwork();
  const session = useRef<WalletSession | null>(null);
  const pending = useRef(false);
  const [identity, setIdentity] = useState<Pick<
    WalletSession,
    "address" | "mode"
  > | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [offerCircleFaucet, setOfferCircleFaucet] = useState(false);

  const select = useCallback((next: WalletSession | null) => {
    session.current = next;
    setIdentity(next ? { address: next.address, mode: next.mode } : null);
    setSnapshot(null);
  }, []);

  useEffect(() => {
    // Switching between Testnet and Mainnet disconnects any wallet bound to the other network.
    if (session.current && session.current.network !== network) {
      select(null);
      setMessage("");
      setOfferCircleFaucet(false);
    }
    if (network === "testnet" && !session.current) {
      try {
        if (localStorage.getItem(demoActive)) select(restoreDemo());
      } catch {
        setMessage("The saved demo account could not be opened in this browser.");
      }
    }
  }, [network, select]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (
        session.current?.mode === "demo" &&
        ((event.key === demoKey && !event.newValue) ||
          (event.key === demoActive && !event.newValue))
      ) {
        select(null);
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [select]);

  const refresh = useCallback(async () => {
    const active = session.current;
    if (!active) return null;
    const next =
      active.network === "mainnet"
        ? await readMainnetWallet(active.address)
        : await readWallet(active.address);
    if (session.current === active) setSnapshot(next);
    return next;
  }, []);

  const refreshBalance = useCallback(async () => {
    const active = session.current;
    try {
      await refresh();
    } catch {
      if (session.current === active) setSnapshot(null);
    }
  }, [refresh]);

  useEffect(() => {
    if (!identity) return;
    void refreshBalance();
    const timer = window.setInterval(() => {
      if (!document.hidden && !pending.current) void refreshBalance();
    }, 15_000);
    return () => clearInterval(timer);
  }, [identity, refreshBalance]);

  function requireSession() {
    if (!session.current)
      throw new FundingError("Connect a Stellar Testnet wallet first.");
    return session.current;
  }

  async function run(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    setOfferCircleFaucet(false);
    try {
      await work();
    } catch (error) {
      setMessage(
        error instanceof FundingError
          ? error.message
          : "Stellar Testnet is temporarily unavailable. Try again shortly.",
      );
      setOfferCircleFaucet(
        error instanceof FundingError && error.offerCircleFaucet,
      );
      await refreshBalance();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function fund(active: WalletSession) {
    await claimUsdc({
      address: active.address,
      demo: active.mode === "demo",
      sign: async (transactionXdr) => {
        if (session.current !== active)
          throw new FundingError("The wallet session changed.");
        return active.signTransaction(transactionXdr);
      },
      progress: setMessage,
    });
    if (active.mode === "demo")
      localStorage.setItem(firstClaim(active.address), "1");
    setMessage("Received 10.00 Circle Testnet USDC.");
    await refreshBalance();
  }

  function connect(mode: WalletSession["mode"]) {
    return run(async () => {
      if (mode === "stellar") {
        const active = await connectStellarWallet(network);
        if (network === "testnet") localStorage.removeItem(demoActive);
        select(active);
        await refreshBalance();
        return;
      }

      if (network === "mainnet") {
        throw new FundingError(
          "Demo accounts are Testnet-only. Connect Freighter or Varial on Stellar Mainnet.",
        );
      }

      // Two tabs opening the demo at once must reuse the same wallet.
      if (!navigator.locks)
        throw new FundingError(
          "This browser cannot safely create a demo account.",
        );
      const active = await navigator.locks.request(demoKey, () => {
        let existing = restoreDemo();
        if (!existing) {
          const keypair = Keypair.random();
          localStorage.setItem(demoKey, keypair.secret());
          existing = demoSession(keypair);
        }
        localStorage.setItem(demoActive, "1");
        return existing;
      });
      select(active);
      if (!localStorage.getItem(firstClaim(active.address))) {
        await fund(active);
      } else {
        await refreshBalance();
      }
    });
  }

  function disconnect() {
    if (pending.current) return;
    if (session.current?.mode === "demo") localStorage.removeItem(demoActive);
    select(null);
    setMessage("");
    setOfferCircleFaucet(false);
  }

  function resetDemo() {
    if (pending.current || session.current?.mode !== "demo") return;
    localStorage.removeItem(firstClaim(session.current.address));
    disconnect();
    localStorage.removeItem(demoKey);
  }

  return (
    <WalletContext.Provider
      value={{
        address: identity?.address ?? null,
        mode: identity?.mode ?? null,
        network,
        isConnected: identity !== null,
        usdcBalance: snapshot?.balance ?? null,
        cooldownUntil: snapshot?.cooldownUntil ?? 0,
        signTransaction: (transactionXdr) =>
          requireSession().signTransaction(transactionXdr),
        signAuthPayload: (bytes) => requireSession().signAuthPayload(bytes),
        prepareMppChannel: async (options) => {
          const active = requireSession();
          const { prepareMppChannel } = await import("./mpp");
          return prepareMppChannel(
            {
              address: active.address,
              signTransaction: (xdr) => {
                if (session.current !== active)
                  throw new FundingError("The wallet session changed.");
                return active.signTransaction(xdr);
              },
            },
            options,
          );
        },
        refreshBalance,
        connect,
        claim: () => run(() => fund(requireSession())),
        disconnect,
        resetDemo,
        message,
        busy,
        offerCircleFaucet,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const wallet = useContext(WalletContext);
  if (!wallet) throw new Error("useWallet requires WalletProvider.");
  return wallet;
}
