import type { LiveRoute } from "./providers";

type Quote = Pick<LiveRoute, "inputPerMillion" | "outputPerMillion" | "estTotal1kIn1kOut">
  & Partial<Pick<LiveRoute, "isFreeUpstream">>;

// Rates are always per million. Only the estimate changes with the token counts.
export function routeCost(route: Quote | null, scale: "1K" | "1M") {
  if (!route) return null;
  if (route.isFreeUpstream) return 0;
  return scale === "1K"
    ? route.estTotal1kIn1kOut
    : route.inputPerMillion + route.outputPerMillion;
}
