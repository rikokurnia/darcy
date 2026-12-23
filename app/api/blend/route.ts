import { parseBlendRates, type BlendSnapshot } from "../../../lib/blend-markets";

export const dynamic = "force-dynamic";

// Keep the full cross-chain feed off the client and out of the Next data cache.
// Share a single upstream request across concurrent Vault and Treasury visitors.
let latest: BlendSnapshot | undefined;
let inFlight: Promise<BlendSnapshot> | undefined;
const ttlSeconds = 300;

async function fetchRates(): Promise<BlendSnapshot> {
  const response = await fetch("https://yields.llama.fi/pools", {
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error("DefiLlama unavailable");
  const rates = parseBlendRates(await response.json());
  if (!rates.length) throw new Error("Missing Stellar USDC markets");
  return { rates, checkedAt: Date.now() };
}

export async function GET() {
  try {
    if (!latest || Date.now() - latest.checkedAt >= ttlSeconds * 1000) {
      inFlight ??= fetchRates().finally(() => { inFlight = undefined; });
      latest = await inFlight;
    }
    const age = Math.ceil((Date.now() - latest.checkedAt) / 1000);
    return Response.json(latest, {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=" + Math.max(0, ttlSeconds - age) },
    });
  } catch {
    return Response.json({ error: "Blend market data unavailable" }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
