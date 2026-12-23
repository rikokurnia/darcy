"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { parseNetwork, type NetworkMode } from "./config";

const STORAGE_KEY = "darcy:network:v1";

type NetworkContextValue = {
  network: NetworkMode;
  isMainnet: boolean;
  setNetwork: (next: NetworkMode) => void;
};

const NetworkContext = createContext<NetworkContextValue>({
  network: "testnet",
  isMainnet: false,
  setNetwork: () => {},
});

export function NetworkProvider({ children }: { children: ReactNode }) {
  const [network, setNetworkState] = useState<NetworkMode>("testnet");

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlNet = params.get("network");
      if (urlNet === "mainnet" || urlNet === "testnet") {
        setNetworkState(urlNet);
        localStorage.setItem(STORAGE_KEY, urlNet);
        return;
      }
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "mainnet" || saved === "testnet") {
        setNetworkState(saved);
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  const setNetwork = useCallback((next: NetworkMode) => {
    const clean = parseNetwork(next);
    setNetworkState(clean);
    try {
      localStorage.setItem(STORAGE_KEY, clean);
    } catch {
      // ignore
    }
  }, []);

  return (
    <NetworkContext.Provider
      value={{
        network,
        isMainnet: network === "mainnet",
        setNetwork,
      }}
    >
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork() {
  return useContext(NetworkContext);
}
