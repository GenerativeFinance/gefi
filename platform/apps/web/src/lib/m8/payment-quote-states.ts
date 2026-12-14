// #127: user-facing quote availability states, read from retained GF-M14
// quote-decision conformance cases. Synthetic and display-only: no state here
// authorizes, prices or initiates a payment.
import fixture from "./payment-quote-states-fixture.json" with { type: "json" };

export type QuoteState = (typeof fixture.states)[number];
export const quoteStateSource = fixture.source;
export const quoteStates: readonly QuoteState[] = fixture.states;

const REASONS: Record<string, string> = {
  expired_quote: "quote expired before this hop could start",
  declared_outage: "provider declared unavailable",
  missed_cutoff: "missed the provider cut-off",
  insufficient_liquidity: "insufficient declared liquidity",
  fees_exceed_amount: "fees exceed the amount",
  hop_unavailable: "hop unavailable",
};

export type QuoteStateSelection =
  | { kind: "none" }
  | { kind: "state"; state: QuoteState }
  | { kind: "unknown"; requested: string };

/** Resolve the `quote` search parameter. Unknown values are refused, never mapped to a state. */
export function selectQuoteState(param: string | string[] | undefined): QuoteStateSelection {
  if (param === undefined) return { kind: "none" };
  const requested = Array.isArray(param) ? param.join(",") : param;
  const state = quoteStates.find((item) => item.id === requested);
  return state ? { kind: "state", state } : { kind: "unknown", requested };
}

export function rejectionLabel(reason: string): string {
  return REASONS[reason] ?? reason.replaceAll("_", " ");
}

/** Hops of a route excluded because their quote had expired. */
export function expiredHops(route: QuoteState["rejectedRoutes"][number]) {
  const ids = new Set(route.rejections.filter((r) => r.reason === "expired_quote").map((r) => r.hopId));
  return route.hops.filter((hop) => ids.has(hop.hopId));
}

export type QuoteStateView = {
  heading: string;
  outcome: "recommended" | "unavailable" | "undetermined";
  summary: string;
  showsLandedAmount: boolean;
  recovery: string;
};

export function describeQuoteState(state: QuoteState): QuoteStateView {
  const expired = state.rejectedRoutes.some((route) => route.rejections.some((r) => r.reason === "expired_quote"));
  switch (state.result) {
    case "route_recommended":
      return {
        heading: expired ? "Expired quote excluded" : "Route available",
        outcome: "recommended",
        summary: expired
          ? `Route ${state.recommendedRoute?.routeId} is shown. Route ${state.rejectedRoutes.map((route) => route.routeId).join(", ")} was excluded because its quote had expired. The expired quote is not priced or offered.`
          : `Route ${state.recommendedRoute?.routeId} is the recommended synthetic route.`,
        showsLandedAmount: true,
        recovery: "This remains a recommendation only. Read a fresh quote before relying on the amount.",
      };
    case "no_feasible_route":
      return {
        heading: expired ? "Quote expired" : "Route unavailable",
        outcome: "unavailable",
        summary: expired
          ? "Every quoted route had expired by the request time. No landed amount or arrival is available."
          : "Every evaluated route is declared unavailable. No landed amount or arrival is available.",
        showsLandedAmount: false,
        recovery: expired
          ? "Request a new quote. An expired quote is never reused or extended."
          : "Retry after the declared outage ends, or request quotes from other providers.",
      };
    case "undetermined_search_truncated":
      return {
        heading: "Availability undetermined",
        outcome: "undetermined",
        summary: `The search stopped after ${state.search.candidatesEvaluated} of at most ${state.search.maxPaths} candidate route(s) without finding a feasible one. Other routes were not checked, so this is not a finding that no route exists.`,
        showsLandedAmount: false,
        recovery: "Rerun with a wider search limit before concluding that no route is available.",
      };
    default:
      throw new Error(`Unsupported quote decision result: ${state.result}`);
  }
}
