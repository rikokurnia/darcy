import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/manrope/index.css";
import "./style.css";
import Header from "./header";
import { NetworkProvider } from "../lib/network-context";
import { WalletProvider } from "../lib/wallet/context";

export const metadata = { title: "Darcy | AI Inference on Stellar" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <NetworkProvider>
          <WalletProvider>
            <Header />
            {children}
          </WalletProvider>
        </NetworkProvider>
      </body>
    </html>
  );
}
