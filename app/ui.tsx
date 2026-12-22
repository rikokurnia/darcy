import { ArrowRight, ChevronDown, Copy, Check } from "lucide-react";
import { useState, type ReactNode } from "react";
export function Panel({
  tabs,
  value,
  change,
  children,
}: {
  tabs: string[];
  value: string;
  change: (s: string) => void;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="switch">
        <div>
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={t === value}
              onClick={() => change(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="content">{children}</div>
    </section>
  );
}
export function Select({
  value,
  options,
  change,
  label,
  icon,
}: {
  value: string;
  options: string[];
  change: (s: string) => void;
  label: string;
  icon?: ReactNode;
}) {
  return (
    <div className="select">
      {icon}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {options.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <ChevronDown size={18} />
    </div>
  );
}
export function Metrics({ items }: { items: string[][] }) {
  return (
    <div className="metrics">
      {items.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function CopyButton({ text }: { text: string }) {
  const [state, set] = useState("");
  return (
    <button
      className="copy"
      aria-label={"Copy " + text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("Copied");
        } catch {
          set("Copy failed");
        }
        setTimeout(() => set(""), 1800);
      }}
    >
      {state === "Copied" ? <Check /> : <Copy />}
      <span role="status">{state}</span>
    </button>
  );
}
export const providers = ["BlockRun", "Venice AI", "LibertAI"],
  chains = ["Base", "Solana", "Base"];
export function Brand({ name }: { name: string }) {
  const src: Record<string, string> = {
    Llama: "meta-color",
    Google: "google-color",
    GPT: "openai",
  };
  const marks: Record<string, string> = {
    BlockRun: "blockrun.png",
    "Venice AI": "venice.png",
    LibertAI: "libertai.ico",
    Stellar: "XLM.svg",
    Solana: "SOL.svg",
  };
  return (
    <span className="brand">
      {src[name] ? (
        <img alt="" className={name} src={"/" + src[name] + ".svg"} />
      ) : marks[name] ? (
        <img alt="" src={"/marks/" + marks[name]} />
      ) : (
        <i aria-hidden className={name.split(" ")[0]}>
          {
            (
              {
                BlockRun: "▞",
                "Venice AI": "V",
                LibertAI: "Λ",
                Stellar: "⊘",
                Blend: "≡",
              } as Record<string, string>
            )[name]
          }
        </i>
      )}
      {!src[name] && name}
    </span>
  );
}
export function Route({ from, to }: { from: string; to: string }) {
  return (
    <span className="route">
      <Brand name={from} />
      <ArrowRight aria-hidden />
      <Brand name={to} />
    </span>
  );
}
export const models = [
  {
    name: "Llama 3.3 70B",
    id: "meta-llama/llama-3.3-70b-instruct",
    brand: "Llama",
    context: "128K",
    rates: [
      [40, 60],
      [45, 65],
      [50, 70],
    ],
  },
  {
    name: "GPT-4o mini",
    id: "openai/gpt-4o-mini",
    brand: "GPT",
    context: "128K",
    rates: [
      [15, 60],
      [18, 65],
    ],
  },
  {
    name: "Gemini 2.5 Flash",
    id: "google/gemini-2.5-flash",
    brand: "Google",
    context: "1M",
    rates: [[30, 250]],
  },
];
