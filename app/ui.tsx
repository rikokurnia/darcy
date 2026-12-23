import { ArrowRight, ChevronDown, Copy, Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CHAIN_LOGOS, PROVIDER_LOGOS } from "../lib/model-logos";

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

type Metric = {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
};

export function Metrics({ items }: { items: Metric[] }) {
  return (
    <dl className="stat-cards">
      {items.map(({ label, value, detail }) => (
        <div className="stat-card" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          {detail && <dd className="stat-detail">{detail}</dd>}
        </div>
      ))}
    </dl>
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

export const SUPPORTED_PROVIDERS = ["BlockRun", "Venice AI", "LibertAI"] as const;
export const SUPPORTED_CHAINS = ["Base", "Solana", "Arbitrum", "Polygon"] as const;

const MONOCHROME_LOGOS = new Set([
  "/models/openai.svg",
  "/models/anthropic.svg",
  "/models/grok.svg",
  "/models/xai.svg",
  "/models/moonshot.svg",
  "/models/zai.svg",
  "/models/ibm.svg",
  "/models/elevenlabs.svg",
  "/models/liquid.svg",
  "/models/nousresearch.svg",
  "/models/inception.svg",
  "/models/openrouter.svg",
]);

export function ModelLogo({
  src,
  alt = "",
  className = "",
}: {
  src: string;
  alt?: string;
  className?: string;
}) {
  const mono = MONOCHROME_LOGOS.has(src);
  return (
    <img
      src={src}
      alt={alt}
      className={`model-logo ${mono ? "mono-logo" : ""} ${className}`.trim()}
      loading="lazy"
    />
  );
}

export function Brand({
  name,
  logoSrc,
  hideLabel = false,
}: {
  name: string;
  logoSrc?: string;
  hideLabel?: boolean;
}) {
  if (logoSrc) {
    return (
      <span className="brand">
        <ModelLogo src={logoSrc} alt="" />
        {!hideLabel && name}
      </span>
    );
  }

  const imgSrc = name === "Blend" ? "/marks/blend.svg" : PROVIDER_LOGOS[name] || CHAIN_LOGOS[name];
  if (imgSrc) {
    return (
      <span className="brand">
        <img
          alt=""
          className={`brand-img ${name === "Stellar" ? "mono-logo" : ""}`}
          src={imgSrc}
        />
        {!hideLabel && name}
      </span>
    );
  }

  return (
    <span className="brand">
      <i aria-hidden className={name.split(" ")[0]}>
        {
          (
            {
              BlockRun: "▞",
              "Venice AI": "V",
              LibertAI: "Λ",
              Stellar: "⊘",
            } as Record<string, string>
          )[name]
        }
      </i>
      {!hideLabel && name}
    </span>
  );
}
