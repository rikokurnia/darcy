"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

interface WalletContextValue {
  wallet: string;
  mode: "none" | "freighter" | "testnet-demo";
  busy: boolean;
  message: string;
  connectFreighter: () => Promise<boolean>;
  connectTestnetDemo: () => void;
  disconnect: () => void;
  signXdr: (xdr: string, networkPassphrase: string) => Promise<string>;
}

const WalletContext = createContext<WalletContextValue>({
  wallet: "",
  mode: "none",
  busy: false,
  message: "",
  connectFreighter: async () => false,
  connectTestnetDemo: () => {},
  disconnect: () => {},
  signXdr: async () => {
    throw new Error("Wallet not connected");
  },
});

const STORAGE_KEY = "darcy_wallet_v1";

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState("");
  const [mode, setMode] = useState<"none" | "freighter" | "testnet-demo">("none");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.wallet && parsed?.mode) {
          setWallet(parsed.wallet);
          setMode(parsed.mode);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function persist(nextWallet: string, nextMode: "none" | "freighter" | "testnet-demo") {
    setWallet(nextWallet);
    setMode(nextMode);
    try {
      if (nextWallet) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ wallet: nextWallet, mode: nextMode }));
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }

  async function connectFreighter(): Promise<boolean> {
    setBusy(true);
    setMessage("");
    try {
      const api = await import("@stellar/freighter-api");
      const conn = await api.isConnected();
      if (!conn.isConnected) {
        setMessage("Freighter extension was not detected in this browser.");
        return false;
      }
      const { address, error } = await api.requestAccess();
      if (error || !address) {
        setMessage("Wallet access was not granted.");
        return false;
      }
      persist(address, "freighter");
      return true;
    } catch {
      setMessage("Wallet access was not granted.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function connectTestnetDemo() {
    const demoAddr = process.env.NEXT_PUBLIC_DEMO_USER_STELLAR_ADDRESS || "";
    if (!demoAddr) {
      setMessage("Testnet demo account address is not configured.");
      return;
    }
    setMessage("");
    persist(demoAddr, "testnet-demo");
  }

  function disconnect() {
    setMessage("");
    persist("", "none");
  }

  async function signXdr(xdr: string, networkPassphrase: string): Promise<string> {
    if (mode !== "freighter") {
      throw new Error(
        "Direct transaction signing requires Freighter wallet. Connect Freighter to sign Soroban transactions.",
      );
    }
    const api = await import("@stellar/freighter-api");
    const res = await api.signTransaction(xdr, { networkPassphrase });
    if (res.error || !res.signedTxXdr) {
      throw new Error(res.error || "Freighter did not return a signed XDR");
    }
    return res.signedTxXdr;
  }

  return (
    <WalletContext.Provider
      value={{
        wallet,
        mode,
        busy,
        message,
        connectFreighter,
        connectTestnetDemo,
        disconnect,
        signXdr,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
