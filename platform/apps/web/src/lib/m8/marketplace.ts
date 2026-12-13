import { MODELS, filterModels, type ModelRecord } from "./model-workspace.ts";

/**
 * Marketplace listing facts for the six demo descriptors (#106). Each states the financial
 * question, the output a user would get and the evidence that exists today. Entitlements are
 * demo records: one expired record shows how an expired entitlement differs from an
 * unavailable price. No listing carries a price, because none has been approved.
 */
export type MarketListing = {
  question: string;
  /** Orthogonal facets: what the output answers, which business area, which method family. */
  task: string;
  domain: string;
  family: string;
  output: string;
  evidence: string;
  /** The matching record on /evaluation, or null when no evaluation record exists. */
  evaluation: { href: string; label: string } | null;
  /** What the listing cannot support today, stated before any licence action. */
  limitations: string;
  entitlement: { state: "none" } | { state: "expired"; id: string; ended: string };
};

const NONE = { state: "none" } as const;

export const MARKET_LISTINGS: Readonly<Record<string, MarketListing>> = {
  "MDL-0007": {
    question: "How many months of cash do we have, and what changes it?",
    task: "Cash forecasting",
    domain: "Company finance",
    family: "Cash-flow model",
    output: "Monthly cash balance, runway in months and the assumption that moves it most.",
    evidence: "Deterministic calculation on demo assumption set ASM-0007 v4; reconciles period by period.",
    evaluation: { href: "/evaluation#fin", label: "Financial validation · MDL-0007 v1.3 · RUN-2291 / RUN-2292" },
    limitations: "Demo assumptions only. A bounded local fixture calculator, not a persisted financial service; assumption reasonableness is user-asserted, not platform-checked.",
    entitlement: NONE,
  },
  "MDL-0009": {
    question: "What is this company worth under a discounted cash-flow method?",
    task: "Valuation",
    domain: "Company finance",
    family: "Discounted cash flow",
    output: "Enterprise value range from projected free cash flow and a discount rate (planned).",
    evidence: "None yet. Draft template; no evaluation or review.",
    evaluation: null,
    limitations: "Draft template. The DCF runtime is not connected, so no valuation can be produced.",
    entitlement: NONE,
  },
  "MDL-0010": {
    question: "What does each repayment look like over the life of an SME loan?",
    task: "Loan scheduling",
    domain: "Lending",
    family: "Amortisation schedule",
    output: "Amortisation schedule of interest, principal and balance per period (planned).",
    evidence: "Historical approved review record only; the loan engine is not connected.",
    evaluation: null,
    limitations: "Historical demo review record only. The loan engine is not connected, so no schedule can be produced.",
    entitlement: NONE,
  },
  "MDL-0012": {
    question: "Which SME borrowers are likely to default within 12 months?",
    task: "Credit risk scoring",
    domain: "Lending",
    family: "Binary classifier",
    output: "Default probability per borrower with a calibration note (planned).",
    evidence: "Demo evaluation record EVAL-0440 (AUC 0.781 on a fixture split); not a validated result.",
    evaluation: { href: "/evaluation#pred", label: "EVAL-0440 · MDL-0012 v0.5" },
    limitations: "Fixture split only; not a validated result. EVAL-0440 describes v0.5 only, and training and deployment are not connected.",
    entitlement: { state: "expired", id: "ENT-DEMO-0012", ended: "Nov 30, 2026" },
  },
  "MDL-0015": {
    question: "Which revenue paths are plausible under stated conditions?",
    task: "Scenario generation",
    domain: "Company finance",
    family: "Conditional generator",
    output: "Synthetic revenue scenarios labelled as generated, not forecast (planned).",
    evidence: "Demo evaluation record EVAL-0452 (500 held-out fixture series, 12-month backcasts); synthetic fixture outputs, not a validated result.",
    evaluation: { href: "/evaluation#gen", label: "EVAL-0452 · MDL-0015 v0.2" },
    limitations: "Generated scenarios, not forecasts. EVAL-0452 bands are slightly too narrow (86.4% coverage against a 90% target), privacy tests were not run, and the generation runtime is not connected.",
    entitlement: NONE,
  },
  "MDL-0018": {
    question: "How would we explain a runway change in plain language, with sources?",
    task: "Result explanation",
    domain: "Company finance",
    family: "Grounded narrative",
    output: "A cited narrative of the drivers behind a runway result (planned).",
    evidence: "None yet. Narrative provider not configured.",
    evaluation: null,
    limitations: "The narrative provider is not configured, so no narrative can be produced.",
    entitlement: NONE,
  },
};

export const MARKET_CLASSES = ["deterministic", "predictive", "generative", "grounded_narrative"] as const;

export function marketListing(id: string): MarketListing {
  const listing = MARKET_LISTINGS[id];
  if (!listing) throw new Error(`No marketplace listing for ${id}`);
  return listing;
}

/**
 * Filters (#106). Each facet is independent of the others and of model class: task is what the
 * output answers, domain the business area, family the method, runtime whether this demo can run
 * it, and licence the entitlement record. Every descriptor has exactly one value per facet, so the
 * counts within a facet add up to the results the other filters leave.
 */
export const FACETS = [
  { key: "task", label: "Task" },
  { key: "domain", label: "Domain" },
  { key: "family", label: "Model family" },
  { key: "runtime", label: "Runtime" },
  { key: "licence", label: "Licence state" },
] as const;
export type FacetKey = (typeof FACETS)[number]["key"];
export type FacetFilters = Record<FacetKey, string>;
export const NO_FACETS: FacetFilters = { task: "", domain: "", family: "", runtime: "", licence: "" };

export function facetValue(record: ModelRecord, key: FacetKey): string {
  const listing = marketListing(record.id);
  if (key === "runtime") return record.capability === "local_fixture" ? "Local fixture calculator" : "Not connected";
  if (key === "licence") return listing.entitlement.state === "expired" ? "Expired entitlement" : "No entitlement";
  return listing[key];
}

export function facetValues(key: FacetKey): string[] {
  return [...new Set(MODELS.map((record) => facetValue(record, key)))].sort((a, b) => a.localeCompare(b, "en-US"));
}

export type MarketFilters = { q: string; class: string } & FacetFilters;

export function filterMarket(filters: MarketFilters): ModelRecord[] {
  return filterModels({ q: filters.q, class: filters.class }).filter((record) =>
    FACETS.every(({ key }) => !filters[key] || facetValue(record, key) === filters[key]),
  );
}

/** Count per option with every other filter applied, so choosing it gives exactly that many. */
export function facetCounts(filters: MarketFilters, key: FacetKey | "class"): Array<{ value: string; count: number }> {
  const others = filterMarket({ ...filters, [key]: "" });
  const values = key === "class" ? [...MARKET_CLASSES] : facetValues(key);
  const of = (record: ModelRecord) => (key === "class" ? record.modelClass : facetValue(record, key));
  return values.map((value) => ({ value, count: others.filter((record) => of(record) === value).length }));
}

export function activeFilterCount(filters: MarketFilters): number {
  return [filters.class, ...FACETS.map(({ key }) => filters[key])].filter(Boolean).length;
}

export type MarketState = MarketFilters & { model: string };

/** Read search, class and selection from a URL query; unknown values fall back to defaults. */
export function marketQuery(search: string): MarketState {
  const params = new URLSearchParams(search);
  const cls = params.get("class") ?? "";
  const model = params.get("model") ?? "";
  const facets = Object.fromEntries(FACETS.map(({ key }) => {
    const value = params.get(key) ?? "";
    return [key, facetValues(key).includes(value) ? value : ""];
  })) as FacetFilters;
  return {
    q: (params.get("q") ?? "").slice(0, 200),
    class: (MARKET_CLASSES as readonly string[]).includes(cls) ? cls : "",
    ...facets,
    model: MODELS.some((record) => record.id === model) ? model : "",
  };
}

/** Write the state back as a query string, omitting empty values. */
export function marketSearch(state: MarketState): string {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.class) params.set("class", state.class);
  for (const { key } of FACETS) if (state[key]) params.set(key, state[key]);
  if (state.model) params.set("model", state.model);
  const text = params.toString();
  return text ? `?${text}` : "";
}
