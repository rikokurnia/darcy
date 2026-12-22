"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { useWallet } from "./wallet-context";

function Current() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    ctx.resetTransform();
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const shape = new Path2D(
      "M90 91 Q130 0 225 0 H505 L418 80 H282 Q235 91 205 161 L237 169 H107 Q67 142 90 91 M339 94 H554 L420 232 H112 L161 181 H300 Q356 181 367 118Z",
    );
    const gradient = ctx.createLinearGradient(10, 0, 500, 0);
    ["#fffde4", "#caffef", "#45e6d6", "#cbff36", "#faff00"].forEach(
      (color, i) => gradient.addColorStop(i / 4, color),
    );
    const cells: { x: number; y: number }[] = [];
    for (let y = 6; y < 232; y += 11)
      for (let x = 0; x < 550; x += 8) {
        const edge = 85 + 32 * Math.cos(y * 0.027);
        if (
          ctx.isPointInPath(shape, x, y) ||
          (x < edge + 45 &&
            x > edge - 35 - 53 * Math.cos(y * 0.17) &&
            y > 15 &&
            y < 215)
        )
          cells.push({ x, y });
      }
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.textBaseline = "middle";
    ctx.fillStyle = gradient;
    ctx.font = "bold 12px monospace";
    function draw() {
      const t = performance.now() / 650;
      ctx.clearRect(0, 0, 550, 232);
      for (const { x, y } of cells) {
        const wave = Math.sin(x / 44 + y / 29 - t);
        ctx.globalAlpha = 0.78 + 0.22 * wave;
        const chars = x < 135 + wave * 25 ? "..::+/=;" : "0010101001#";
        ctx.fillText(
          chars[Math.floor(x * 7.37 + y * 2.19 + t * 2 + wave) % chars.length],
          x,
          y,
        );
      }
    }
    draw();
    const timer = setInterval(() => {
      if (!motion.matches && !document.hidden) draw();
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return <canvas ref={ref} width="1100" height="464" aria-hidden="true" />;
}

export default function Header() {
  const path = usePathname();
  const modal = useRef<HTMLDialogElement>(null);
  const {
    wallet,
    mode,
    busy,
    message,
    connectFreighter,
    connectTestnetDemo,
    disconnect,
  } = useWallet();

  if (path === "/") return null;

  return (
    <header>
      <Current />
      <Link className="word" href="/">
        <img src="/marks/darcy.webp" alt="" width={240} height={198} />
        Darcy
      </Link>
      <nav>
        {["Models", "Vault", "Treasury"].map((name) => (
          <Link
            key={name}
            aria-current={
              path === "/" + name.toLowerCase() ? "page" : undefined
            }
            href={"/" + name.toLowerCase()}
          >
            {name}
          </Link>
        ))}
      </nav>
      <button
        className="lime wallet"
        onClick={() => modal.current?.showModal()}
      >
        {wallet
          ? wallet.slice(0, 4) + "…" + wallet.slice(-4)
          : "Connect Wallet"}
      </button>
      <dialog aria-label="Stellar wallet" ref={modal}>
        <button
          aria-label="Close"
          className="close"
          onClick={() => modal.current?.close()}
        >
          <X />
        </button>
        <h2>Stellar wallet</h2>
        <p>
          {wallet
            ? `${wallet} (${mode === "freighter" ? "Freighter · Stellar Testnet" : "Read-only Testnet Demo Account"})`
            : "Connect Freighter on Stellar Testnet (Protocol 30) to deposit Circle Testnet USDC, issue scoped API credentials, and sign vault transactions."}
        </p>
        <div className="dialog-actions">
          <button
            disabled={busy}
            className="lime"
            onClick={async () => {
              if (wallet) {
                disconnect();
                modal.current?.close();
              } else {
                const ok = await connectFreighter();
                if (ok) modal.current?.close();
              }
            }}
          >
            {wallet ? "Disconnect" : busy ? "Connecting…" : "Connect Freighter"}
          </button>
          {!wallet && process.env.NEXT_PUBLIC_DEMO_USER_STELLAR_ADDRESS && (
            <button
              className="outline-btn"
              onClick={() => {
                connectTestnetDemo();
                modal.current?.close();
              }}
            >
              Inspect Testnet Account
            </button>
          )}
        </div>
        <div role="status">{message}</div>
      </dialog>
    </header>
  );
}
