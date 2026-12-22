import { resolveModelBrand } from "./model-logos";
import { getDb, modelsCache } from "../db";
import { desc } from "drizzle-orm";

export interface LiveRoute {
  provider: "BlockRun" | "Venice AI" | "LibertAI";
  chain: "Base" | "Solana" | "Arbitrum" | "Polygon";
  providerModelId: string;
  inputPerMillion: number; // USDC per 1M tokens
  outputPerMillion: number; // USDC per 1M tokens
  estTotal1kIn1kOut: number; // USDC for 1K input + 1K output
  isFreeUpstream: boolean;
  paymentMethod: string;
  status: "Ready" | "Free Upstream" | "Policy Blocked";
  rail: "CCTP" | "Axelar GMP";
}

export interface LiveModelEntry {
  id: string;
  canonicalId: string;
  name: string;
  family: string;
  logo: string;
  contextLength: number;
  contextLabel: string;
  modality: string;
  isFreeUpstream: boolean;
  routes: LiveRoute[];
  openrouterBenchmark?: {
    modelId: string;
    inputPerMillion: number;
    outputPerMillion: number;
    estTotal1kIn1kOut: number;
  } | null;
  fetchedAt: string;
}

export interface CatalogResponse {
  models: LiveModelEntry[];
  fetchedAt: string;
  isStale: boolean;
  sources: {
    blockrun: { ok: boolean; count: number; error?: string };
    venice: { ok: boolean; count: number; error?: string };
    libertai: { ok: boolean; count: number; error?: string };
    openrouter: { ok: boolean; count: number; error?: string };
  };
}

const STALE_MS = 5 * 60 * 1000; // 5 minutes

function formatContext(ctx: number): string {
  if (!ctx || ctx <= 0) return "128K";
  if (ctx >= 1_000_000) return `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(ctx / 1000)}K`;
}

function normalizeSlug(raw: string): string {
  let s = raw.toLowerCase().trim();
  // Strip provider prefix like openai/, google/, anthropic/, deepseek/, zai-org/, z-ai/, meta-llama/, nvidia/
  if (s.includes("/")) {
    s = s.split("/").slice(1).join("/");
  }
  s = s
    .replace(/^z-ai-/, "")
    .replace(/^zai-org-/, "")
    .replace(/^deepseek-ai-/, "")
    .replace(/^qwen-/, "qwen")
    .replace(/-instruct$/, "")
    .replace(/-chat$/, "")
    .replace(/:free$/, "")
    .replace(/(\d+)-(\d+)/g, "$1.$2")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-|-$/g, "");
  return s;
}

function cleanDisplayName(name: string, id: string): string {
  if (name && name.trim().length > 0) {
    return name.replace(/^[A-Za-z0-9 .]+:\s+/, "").trim();
  }
  return id.split("/").pop() || id;
}

async function fetchJsonSafe(url: string, timeoutMs = 9000): Promise<{ ok: boolean; data: any; error?: string }> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Darcy-Gateway/1.2" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) {
      return { ok: false, data: null, error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, data: null, error: err?.message || "Network error" };
  }
}

export async function fetchLiveCatalogFromProviders(): Promise<CatalogResponse> {
  const [brRes, venRes, libRes, orRes] = await Promise.all([
    fetchJsonSafe("https://blockrun.ai/api/v1/models"),
    fetchJsonSafe("https://api.venice.ai/api/v1/models"),
    fetchJsonSafe("https://api.libertai.io/v1/models"),
    fetchJsonSafe("https://openrouter.ai/api/v1/models"),
  ]);

  const nowIso = new Date().toISOString();

  // Build OpenRouter market benchmark lookup by normalized slug (reference only, never a 4C target)
  const orBench = new Map<string, { modelId: string; inputPerMillion: number; outputPerMillion: number; estTotal1kIn1kOut: number }>();
  const orList: any[] = Array.isArray(orRes.data?.data) ? orRes.data.data : [];
  for (const m of orList) {
    if (!m?.id || !m?.pricing) continue;
    const inp = Number(m.pricing.prompt ?? 0) * 1_000_000;
    const out = Number(m.pricing.completion ?? 0) * 1_000_000;
    if (!Number.isFinite(inp) || !Number.isFinite(out) || inp < 0 || out < 0) continue;
    const slug = normalizeSlug(m.id);
    if (!orBench.has(slug)) {
      orBench.set(slug, {
        modelId: m.id,
        inputPerMillion: Number(inp.toFixed(4)),
        outputPerMillion: Number(out.toFixed(4)),
        estTotal1kIn1kOut: Number(((inp + out) / 1000).toFixed(6)),
      });
    }
  }

  const bySlug = new Map<string, LiveModelEntry>();

  function upsertModel(
    slug: string,
    id: string,
    name: string,
    ownedBy: string,
    ctx: number,
    modality: string,
    route: LiveRoute,
  ) {
    const existing = bySlug.get(slug);
    const brand = resolveModelBrand(id, name, ownedBy);
    if (!existing) {
      bySlug.set(slug, {
        id,
        canonicalId: slug,
        name: cleanDisplayName(name, id),
        family: brand.family,
        logo: brand.logo,
        contextLength: ctx || 128000,
        contextLabel: formatContext(ctx || 128000),
        modality,
        isFreeUpstream: route.isFreeUpstream,
        routes: [route],
        openrouterBenchmark: orBench.get(slug) ?? null,
        fetchedAt: nowIso,
      });
    } else {
      // Avoid duplicate provider+chain route
      if (!existing.routes.some((r) => r.provider === route.provider && r.chain === route.chain)) {
        existing.routes.push(route);
      }
      if (route.isFreeUpstream) {
        existing.isFreeUpstream = true;
      }
      if (ctx > existing.contextLength) {
        existing.contextLength = ctx;
        existing.contextLabel = formatContext(ctx);
      }
      if (existing.logo === "/models/huggingface-color.svg" && brand.logo !== "/models/huggingface-color.svg") {
        existing.logo = brand.logo;
        existing.family = brand.family;
      }
    }
  }

  // 1. BlockRun (Base + Solana USDC via x402 / Circle Gateway; includes 9 verified free models)
  const brList: any[] = Array.isArray(brRes.data?.data) ? brRes.data.data : [];
  let brCount = 0;
  for (const m of brList) {
    if (!m?.id || m.available === false) continue;
    // Skip non-chat/image-only/audio-only entries if no token pricing and not free
    const isFree =
      m.billing_mode === "free" ||
      (m.pricing && Number(m.pricing.input) === 0 && Number(m.pricing.output) === 0);
    const inp = Number(m.pricing?.input ?? 0);
    const out = Number(m.pricing?.output ?? 0);
    if (!isFree && (!Number.isFinite(inp) || !Number.isFinite(out) || (inp === 0 && out === 0))) {
      continue;
    }
    const cats: string[] = Array.isArray(m.categories) ? m.categories : [];
    if (cats.includes("image") && !cats.includes("chat")) continue;
    if (cats.includes("audio") && !cats.includes("chat")) continue;

    brCount++;
    const slug = normalizeSlug(m.id);
    const est = Number(((inp + out) / 1000).toFixed(6));
    const ctx = Number(m.context_window || m.context_length || 128000);

    // BlockRun supports Base USDC (CCTP Domain 27->6) and Solana USDC (CCTP Domain 27->5)
    upsertModel(slug, m.id, m.name || m.id, m.owned_by || "", ctx, "text->text", {
      provider: "BlockRun",
      chain: "Base",
      providerModelId: m.id,
      inputPerMillion: Number(inp.toFixed(4)),
      outputPerMillion: Number(out.toFixed(4)),
      estTotal1kIn1kOut: est,
      isFreeUpstream: isFree,
      paymentMethod: isFree ? "Keyless Open-Weight (0 USDC)" : "x402 / Circle Gateway (USDC)",
      status: isFree ? "Free Upstream" : "Ready",
      rail: "CCTP",
    });
    upsertModel(slug, m.id, m.name || m.id, m.owned_by || "", ctx, "text->text", {
      provider: "BlockRun",
      chain: "Solana",
      providerModelId: m.id,
      inputPerMillion: Number(inp.toFixed(4)),
      outputPerMillion: Number(out.toFixed(4)),
      estTotal1kIn1kOut: est,
      isFreeUpstream: isFree,
      paymentMethod: isFree ? "Keyless Open-Weight (0 USDC)" : "x402 Solana USDC",
      status: isFree ? "Free Upstream" : "Ready",
      rail: "CCTP",
    });
  }

  // 2. Venice AI (Base + Solana USDC via x402 Sign-In-With-X)
  const venList: any[] = Array.isArray(venRes.data?.data) ? venRes.data.data : [];
  let venCount = 0;
  for (const m of venList) {
    if (!m?.id || m.type !== "text") continue;
    const spec = m.model_spec || {};
    const inp = Number(spec.pricing?.input?.usd ?? 0);
    const out = Number(spec.pricing?.output?.usd ?? 0);
    if (!Number.isFinite(inp) || !Number.isFinite(out) || (inp === 0 && out === 0)) continue;
    venCount++;
    const slug = normalizeSlug(m.id);
    const est = Number(((inp + out) / 1000).toFixed(6));
    const ctx = Number(m.context_length || spec.availableContextTokens || 128000);
    const displayName = spec.name || m.id;

    upsertModel(slug, m.id, displayName, "", ctx, "text->text", {
      provider: "Venice AI",
      chain: "Solana",
      providerModelId: m.id,
      inputPerMillion: Number(inp.toFixed(4)),
      outputPerMillion: Number(out.toFixed(4)),
      estTotal1kIn1kOut: est,
      isFreeUpstream: false,
      paymentMethod: "x402 Sign-In-With-X (USDC)",
      status: "Ready",
      rail: "CCTP",
    });
    upsertModel(slug, m.id, displayName, "", ctx, "text->text", {
      provider: "Venice AI",
      chain: "Base",
      providerModelId: m.id,
      inputPerMillion: Number(inp.toFixed(4)),
      outputPerMillion: Number(out.toFixed(4)),
      estTotal1kIn1kOut: est,
      isFreeUpstream: false,
      paymentMethod: "x402 Base USDC",
      status: "Ready",
      rail: "CCTP",
    });
  }

  // 3. LibertAI (Base USDC via libertai-x402 Permit2, Arbitrum/Polygon via Axelar GMP escrow)
  const libList: any[] = Array.isArray(libRes.data?.data) ? libRes.data.data : [];
  let libCount = 0;
  for (const m of libList) {
    if (!m?.id || !m?.architecture?.modality?.includes("->text")) continue;
    const inp = Number(m.pricing?.prompt ?? 0) * 1_000_000;
    const out = Number(m.pricing?.completion ?? 0) * 1_000_000;
    if (!Number.isFinite(inp) || !Number.isFinite(out) || (inp === 0 && out === 0)) continue;
    libCount++;
    const slug = normalizeSlug(m.id);
    const est = Number(((inp + out) / 1000).toFixed(6));
    const ctx = Number(m.context_length || 128000);
    const hfOwner = (m.hugging_face_id || "").split("/")[0] || "";

    upsertModel(slug, m.hugging_face_id || m.id, m.name || m.id, hfOwner, ctx, m.architecture.modality, {
      provider: "LibertAI",
      chain: "Base",
      providerModelId: m.id,
      inputPerMillion: Number(inp.toFixed(4)),
      outputPerMillion: Number(out.toFixed(4)),
      estTotal1kIn1kOut: est,
      isFreeUpstream: false,
      paymentMethod: "libertai-x402 Permit2 (Base USDC)",
      status: "Ready",
      rail: "CCTP",
    });
    // Axelar GMP multi-chain settlement routes on Arbitrum & Polygon (4 supported chains)
    upsertModel(slug, m.hugging_face_id || m.id, m.name || m.id, hfOwner, ctx, m.architecture.modality, {
      provider: "LibertAI",
      chain: "Arbitrum",
      providerModelId: m.id,
      inputPerMillion: Number(inp.toFixed(4)),
      outputPerMillion: Number(out.toFixed(4)),
      estTotal1kIn1kOut: est,
      isFreeUpstream: false,
      paymentMethod: "Axelar GMP Escrow (Arbitrum USDC)",
      status: "Ready",
      rail: "Axelar GMP",
    });
    upsertModel(slug, m.hugging_face_id || m.id, m.name || m.id, hfOwner, ctx, m.architecture.modality, {
      provider: "LibertAI",
      chain: "Polygon",
      providerModelId: m.id,
      inputPerMillion: Number(inp.toFixed(4)),
      outputPerMillion: Number(out.toFixed(4)),
      estTotal1kIn1kOut: est,
      isFreeUpstream: false,
      paymentMethod: "Axelar GMP Escrow (Polygon USDC)",
      status: "Ready",
      rail: "Axelar GMP",
    });
  }

  // Sort: multi-provider models first, then verified free upstream models, then cheapest routes
  const models = Array.from(bySlug.values())
    .map((m) => ({
      ...m,
      routes: m.routes.sort((a, b) => a.estTotal1kIn1kOut - b.estTotal1kIn1kOut),
    }))
    .sort((a, b) => {
      const aProviders = new Set(a.routes.map((r) => r.provider)).size;
      const bProviders = new Set(b.routes.map((r) => r.provider)).size;
      if (bProviders !== aProviders) return bProviders - aProviders;
      if (a.isFreeUpstream !== b.isFreeUpstream) return a.isFreeUpstream ? -1 : 1;
      const aMin = a.routes[0]?.estTotal1kIn1kOut ?? 999;
      const bMin = b.routes[0]?.estTotal1kIn1kOut ?? 999;
      return aMin - bMin;
    });

  // Persist snapshot to Neon Postgres cache (best effort; non-blocking if DB temporarily unreachable)
  if (models.length > 0 && process.env.DATABASE_URL) {
    try {
      const db = getDb();
      const now = new Date();
      // Upsert top 150 active models in batches to keep Neon writes fast
      const slice = models.slice(0, 150);
      for (const m of slice) {
        await db
          .insert(modelsCache)
          .values({
            id: m.id,
            canonicalId: m.canonicalId,
            name: m.name,
            family: m.family,
            logoFile: m.logo,
            contextLength: m.contextLength,
            modality: m.modality,
            isFreeUpstream: m.isFreeUpstream,
            routesJson: m.routes,
            openrouterBenchmarkJson: m.openrouterBenchmark,
            fetchedAt: now,
          })
          .onConflictDoUpdate({
            target: modelsCache.id,
            set: {
              name: m.name,
              family: m.family,
              logoFile: m.logo,
              contextLength: m.contextLength,
              isFreeUpstream: m.isFreeUpstream,
              routesJson: m.routes,
              openrouterBenchmarkJson: m.openrouterBenchmark,
              fetchedAt: now,
            },
          });
      }
    } catch {
      // Cache persistence is best-effort; live data is still returned directly
    }
  }

  return {
    models,
    fetchedAt: nowIso,
    isStale: false,
    sources: {
      blockrun: { ok: brRes.ok, count: brCount, error: brRes.error },
      venice: { ok: venRes.ok, count: venCount, error: venRes.error },
      libertai: { ok: libRes.ok, count: libCount, error: libRes.error },
      openrouter: { ok: orRes.ok, count: orList.length, error: orRes.error },
    },
  };
}

export async function getCatalog(forceRefresh = false): Promise<CatalogResponse> {
  if (!forceRefresh && process.env.DATABASE_URL) {
    try {
      const db = getDb();
      const cached = await db
        .select()
        .from(modelsCache)
        .orderBy(desc(modelsCache.fetchedAt))
        .limit(150);
      if (cached.length > 0) {
        const newest = cached[0].fetchedAt.getTime();
        const ageMs = Date.now() - newest;
        if (ageMs < STALE_MS) {
          const models: LiveModelEntry[] = cached.map((row) => ({
            id: row.id,
            canonicalId: row.canonicalId,
            name: row.name,
            family: row.family,
            logo: row.logoFile,
            contextLength: row.contextLength,
            contextLabel: formatContext(row.contextLength),
            modality: row.modality,
            isFreeUpstream: row.isFreeUpstream,
            routes: (row.routesJson as LiveRoute[]) || [],
            openrouterBenchmark: (row.openrouterBenchmarkJson as any) || null,
            fetchedAt: row.fetchedAt.toISOString(),
          }));
          // Re-sort consistently
          models.sort((a, b) => {
            const aP = new Set(a.routes.map((r) => r.provider)).size;
            const bP = new Set(b.routes.map((r) => r.provider)).size;
            if (bP !== aP) return bP - aP;
            if (a.isFreeUpstream !== b.isFreeUpstream) return a.isFreeUpstream ? -1 : 1;
            return (a.routes[0]?.estTotal1kIn1kOut ?? 999) - (b.routes[0]?.estTotal1kIn1kOut ?? 999);
          });
          return {
            models,
            fetchedAt: cached[0].fetchedAt.toISOString(),
            isStale: false,
            sources: {
              blockrun: { ok: true, count: models.filter((m) => m.routes.some((r) => r.provider === "BlockRun")).length },
              venice: { ok: true, count: models.filter((m) => m.routes.some((r) => r.provider === "Venice AI")).length },
              libertai: { ok: true, count: models.filter((m) => m.routes.some((r) => r.provider === "LibertAI")).length },
              openrouter: { ok: true, count: models.filter((m) => Boolean(m.openrouterBenchmark)).length },
            },
          };
        }
      }
    } catch {
      // Fall through to live fetch
    }
  }

  const live = await fetchLiveCatalogFromProviders();
  if (live.models.length > 0) return live;

  // If all upstream APIs fail, serve last cached snapshot explicitly flagged isStale: true
  if (process.env.DATABASE_URL) {
    try {
      const db = getDb();
      const cached = await db.select().from(modelsCache).orderBy(desc(modelsCache.fetchedAt)).limit(150);
      if (cached.length > 0) {
        return {
          models: cached.map((row) => ({
            id: row.id,
            canonicalId: row.canonicalId,
            name: row.name,
            family: row.family,
            logo: row.logoFile,
            contextLength: row.contextLength,
            contextLabel: formatContext(row.contextLength),
            modality: row.modality,
            isFreeUpstream: row.isFreeUpstream,
            routes: (row.routesJson as LiveRoute[]) || [],
            openrouterBenchmark: (row.openrouterBenchmarkJson as any) || null,
            fetchedAt: row.fetchedAt.toISOString(),
          })),
          fetchedAt: cached[0].fetchedAt.toISOString(),
          isStale: true,
          sources: live.sources,
        };
      }
    } catch {
      // return empty live response
    }
  }

  return live;
}
