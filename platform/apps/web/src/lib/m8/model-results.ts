/**
 * G02-S08 / G02-S16: what /models/[slug]/results answers, resolved from the slug before anything is rendered.
 * A calculator opens its selected run by an explicit link, a sample points to its sample evaluation, recorded
 * fixtures keep their own view, and a research specification points to its recorded results or says that there are
 * none to open here. An unknown slug is null (the route answers 404). A source other than the demo resolves to
 * “saved runs are not connected”.
 */
import { definitions, findDefinition, type CatalogueDefinition } from "./catalogue.ts";
import { MODELS, initialRuns, journeyQuery } from "./model-workspace.ts";
import type { ResultKind } from "./result-kind.ts";

export type RecordType = "calculator" | "sample" | "recorded" | "specification";

export const CALCULATOR_SLUG = "startup-runway-tracker";
export const SAMPLE_SLUG = "credit-oracle";
export const RECORDED_SLUG = "renewable-project-modeler";
export const SAMPLE_EVALUATION = { id: "EVAL-0440", href: "/evaluation#h-pred" } as const;
export const DEFAULT_RUN = "RUN-2291";
/** Same identifier rule as the version route: letters, digits, hyphens and underscores, up to 128 characters. */
const RUN_ID = /^[A-Za-z0-9_-]{1,128}$/;
const LOCAL_RUN = /^LOCAL-RUN-[0-9a-f-]+$/;

export function recordType(slug: string): RecordType | null {
  if (!findDefinition(slug)) return null;
  return slug === CALCULATOR_SLUG ? "calculator" : slug === SAMPLE_SLUG ? "sample" : slug === RECORDED_SLUG ? "recorded" : "specification";
}

export type RecordedReference = Readonly<{ href: string; label: string; opens: string }>;
const recorded = (href: string, what: string): RecordedReference =>
  ({ href, label: `Open the recorded ${what}`, opens: `Recorded ${what} · no run of yours` });

/**
 * Research definitions with recorded results that can be read on this site, by the page that shows them. They stay
 * research specifications (no run, no run history), but no answer about them may say that nothing exists. All of them
 * use synthetic data. Add an entry only after checking that the page shows recorded output of that exact model; the
 * unit test checks that every page exists, and model-results-browser-check.mjs opens each address and looks for its
 * heading there. The purchase review href matches purchaseReviewHref.
 */
export const RECORDED_REFERENCES: Readonly<Record<string, RecordedReference>> = {
  "portfolio-optimiser": recorded("/portfolio#pf-model-transition", "portfolio proposals"),
  "yield-curve-forecaster": recorded("/evaluation/evidence#yield-curve-heading", "yield curve study"),
  "commodities-flow-nowcast": recorded("/evidence/experiment#commodity-flow-title", "commodity flow study"),
  "liquidity-stress-engine": recorded("/evaluation/liquidity-stress", "liquidity stress cases"),
  "vendor-risk-aiops": recorded("/governance/vendor-cases", "vendor cases"),
  "fraud-graph": recorded("/models/fraud-graph/alert-history", "alert decisions"),
  "claim-fraud-vision": recorded("/models/claim-fraud-vision/screening", "claim screening"),
  "trade-finance-doc-ai": recorded("/reports/trade-document-evidence", "trade document discrepancies"),
  "cross-border-payment-router": recorded("/models/cross-border-payment-router#payment-readback-heading", "payment route example"),
  "kyb-graph": recorded("/models/kyb-graph#kyb-corrections-heading", "company registry corrections"),
  "real-options-valuation": recorded("/resources/methods/real-options-valuation#evidence", "option value cases"),
  "spin-off-model": recorded("/evaluation/evidence#spin-off-heading", "spin-off cases"),
  "carve-out-model": recorded("/evaluation/owner-reference?profile=carve-out-reference#case-result", "carve-out cases"),
  "recapitalization-model": recorded("/evaluation/recapitalization-reference#recap-heading", "refinancing case"),
  "purchase-price-allocation": recorded("/evaluation/owner-reference?profile=purchase-price-allocation", "purchase price allocations"),
  "growth-equity-model": recorded("/evaluation/growth-equity-reference", "financing and exit cases"),
  "ipo-model": recorded("/evaluation/owner-reference?ipoScenario=mixed-conversion-endpoints#ipo-scenario-result", "IPO scenarios"),
  "startup-financial-model": recorded("/evaluation/startup-funding#startup-funding", "startup funding scenarios"),
  "vc-method-valuation": recorded("/models/vc-method-valuation#vc-result-heading", "valuation cases"),
  "vc-portfolio-tracker": recorded("/evaluation/owner-reference?profile=vc-portfolio-owner-reference#case-result", "venture portfolio cases"),
  "project-finance-modeler": recorded("/evaluation/project-finance-reference#project-result", "project finance cases"),
  "infrastructure-investment-modeler": recorded("/evaluation/infrastructure-reference", "maintenance and handback cases"),
  "re-development-modeler": recorded("/models/re-development-modeler/compare#development-compare", "development scenarios"),
  "re-acquisition-underwriter": recorded("/models/re-acquisition-underwriter/refinance#refi-heading", "property refinance cases"),
  "lease-vs-buy-analyzer": recorded("/models/lease-vs-buy-analyzer#lease-buy-result-heading", "lease and purchase comparisons"),
  "debt-schedule-engine": recorded("/evaluation/debt-maturities#maturity-result", "debt maturity cases"),
  "working-capital-forecaster": recorded("/evaluation/evidence#gf-m49-fa-heading", "cash-gap study"),
  "securitization-modeler": recorded("/evaluation/evidence#gf-m50-sc-heading", "payment priority study"),
  "global-macro-signal-engine": recorded("/evidence/experiment#macro-theme-heading", "macro theme cases"),
  "merger-arbitrage-tracker": recorded("/evaluation/evidence#merger-heading", "deal timelines"),
  "fx-triangular-arbitrage-scanner": recorded("/evaluation/fx-reference", "currency cash bridge"),
  "calendar-spread-optimizer": recorded("/evaluation/calendar-reference", "futures contract cases"),
  "options-vol-arb-engine": recorded("/evaluation/evidence#options-research", "options studies"),
  "market-making-engine": recorded("/evaluation/quoting-reference", "paper quoting cases"),
  "hft-signal-research-engine": recorded("/evidence/experiment#hft-diagnostics", "replay timing"),
  "multifactor-ranking-engine": recorded("/evaluation/ranking-backtest#ranking-outcome", "ranking study"),
  "momentum-factor-screener": recorded("/evaluation/momentum-reference", "momentum rankings"),
  "rl-execution-agent": recorded("/evidence/execution", "paper execution results"),
  "board-lp-report-generator": recorded("/models/board-lp-report-generator#report-figures", "report figures"),
  "disclosure-drafter": recorded("/reports/disclosure-lineage", "disclosure drafts"),
  "cecl-ifrs9-ecl-engine": recorded("/evaluation/allowance-bridge#allowance-result", "credit loss allowances"),
};
export const recordedReference = (slug: string) => Object.hasOwn(RECORDED_REFERENCES, slug) ? RECORDED_REFERENCES[slug] : null;

/** What the results link of a definition says it opens, including definitions with recorded reference outputs. */
export function resultsLinkFor(slug: string) {
  const link = RESULTS_LINK[recordType(slug) ?? "specification"];
  const reference = recordedReference(slug);
  return reference ? { ...link, opens: reference.opens } : link;
}

const calculable = MODELS.find((model) => model.capability === "local_fixture");
/** The one demo model a visitor can calculate, with the address that opens it; null when the demo list has none. */
export const DEMO_CALCULATOR = calculable
  ? { id: calculable.id, version: calculable.version, href: `/models/builder?source=demo&model=${calculable.id}` } : null;

/** What a visitor can do with a definition on this site, in the words every list row and filter uses. */
export const MODEL_AVAILABILITY = Object.freeze({
  calculate: "Can be calculated now",
  recorded: "Recorded results only",
  specification: "Specification only",
});
export type ModelAvailability = keyof typeof MODEL_AVAILABILITY;
export function modelAvailability(slug: string): ModelAvailability {
  const type = recordType(slug);
  if (type === "calculator") return "calculate";
  return type === "sample" || type === "recorded" || recordedReference(slug) ? "recorded" : "specification";
}

export const resultsHref = (slug: string) => `/models/${slug}/results`;
export const persistedRunHref = (run?: string) =>
  `${resultsHref(CALCULATOR_SLUG)}?${new URLSearchParams(run ? { source: "persisted", run } : { source: "persisted" })}`;

/** What the results link of a definition opens, and the result-kind labels it can carry (empty: none). */
export const RESULTS_LINK: Readonly<Record<RecordType, { opens: string; kinds: readonly ResultKind[] }>> = {
  calculator: { opens: "The calculator and the selected run of MDL-0007 v1.3", kinds: ["demo_fixture", "browser_local"] },
  sample: { opens: `The sample evaluation ${SAMPLE_EVALUATION.id} on synthetic calibration data`, kinds: ["demo_fixture"] },
  recorded: { opens: "Recorded public fixtures; authorized execution unavailable", kinds: ["demo_fixture"] },
  specification: { opens: "No results to open on this site", kinds: [] },
};

export type ModelResults =
  /** `reference`: recorded results another page on this site shows, if any; null means that no page shows any. */
  | { view: "specification"; recordType: "specification"; definition: CatalogueDefinition; reference: RecordedReference | null }
  | { view: "sample"; recordType: "sample"; definition: CatalogueDefinition }
  | { view: "recorded"; recordType: "recorded"; definition: CatalogueDefinition }
  | { view: "calculator"; recordType: "calculator"; definition: CatalogueDefinition; run: string; kind: "demo_fixture" | "browser_local"; href: string }
  | { view: "run_unresolved"; recordType: "calculator"; definition: CatalogueDefinition; run: string | null }
  /** S16: a non-demo source. `run` is the requested ID only when it is well formed, otherwise null. */
  | { view: "saved_runs_unavailable"; recordType: "calculator"; definition: CatalogueDefinition; run: string | null; runSupplied: boolean };

export type ResultsQuery = { source?: string; run?: string };

export function resolveModelResults(slug: string, query: ResultsQuery = {}): ModelResults | null {
  const type = recordType(slug);
  const definition = findDefinition(slug);
  if (!type || !definition) return null;
  if (type === "specification") return { view: type, recordType: type, definition, reference: recordedReference(slug) };
  if (type === "sample") return { view: type, recordType: type, definition };
  if (type === "recorded") return { view: type, recordType: type, definition };
  const valid = query.run !== undefined && RUN_ID.test(query.run) ? query.run : null;
  if (query.source !== undefined && query.source !== "demo")
    return { view: "saved_runs_unavailable", recordType: type, definition, run: valid, runSupplied: query.run !== undefined };
  const run = query.run ?? DEFAULT_RUN;
  const fixture = initialRuns().some(item => item.id === run);
  if (!fixture && !LOCAL_RUN.test(run)) return { view: "run_unresolved", recordType: type, definition, run: valid };
  return { view: "calculator", recordType: type, definition, run, kind: fixture ? "demo_fixture" : "browser_local", href: `/models/builder?${journeyQuery(run)}` };
}

/** Definitions covered by record type; the counts come from the catalogue, never typed by hand. */
export function resultsCoverage() {
  const counts: Record<RecordType, number> = { calculator: 0, sample: 0, recorded: 0, specification: 0 };
  for (const model of definitions) counts[recordType(model.slug)!]++;
  return { ...counts, total: definitions.length };
}
