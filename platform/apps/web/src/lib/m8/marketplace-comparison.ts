import { LISTING, VERSIONS, type ModelVersion } from "./listing-publication.ts";
import { marketQuery, marketSearch, type MarketState } from "./marketplace.ts";

type Pair = { first: ModelVersion; second: ModelVersion };

export function marketplaceComparisonHref(state: MarketState, first = "0.5", second = "0.6") {
  const query = new URLSearchParams(marketSearch(state));
  query.set("first", first);
  query.set("second", second);
  return "/marketplace/compare?" + query.toString();
}

/** `chosen` is what the address asks for, for the two menus. `pair` is null when there is nothing to compare. */
export function marketplaceComparison(query: URLSearchParams) {
  const listing = { ...marketQuery(query.toString()), model: LISTING.model };
  const first = VERSIONS.find((version) => version.version === (query.get("first") ?? "0.5"));
  const second = VERSIONS.find((version) => version.version === (query.get("second") ?? "0.6"));
  const pair: Pair | null = first && second && first !== second ? { first, second } : null;
  return { listing, pair, chosen: { first: first?.version ?? "0.5", second: second?.version ?? "0.6" } };
}

export function comparisonEvidence(version: ModelVersion): string {
  const evaluation = version.evaluation;
  if (!evaluation) return "No evaluation is recorded for this version.";
  if (evaluation.evaluates !== version.version) {
    return `No evaluation of v${version.version}. ${evaluation.id} covers v${evaluation.evaluates} only.`;
  }
  return `${evaluation.id} · ${evaluation.result}. Demo evidence only.`;
}
