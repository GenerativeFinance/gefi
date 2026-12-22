/**
 * G02-S08 / G02-S16: what /models/[slug]/results answers, resolved from the slug before anything is rendered.
 * A calculator opens its selected run by an explicit link, a sample points to its sample evaluation, recorded
 * fixtures keep their own view, and a research specification says that no results exist. An unknown slug is null
 * (the route answers 404). A source other than the demo resolves to “saved runs are not connected”.
 */
import { definitions, findDefinition, type CatalogueDefinition } from "./catalogue.ts";
import { initialRuns, journeyQuery } from "./model-workspace.ts";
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

/**
 * Research definitions whose definition page already shows recorded reference outputs. They stay research
 * specifications (no run, no run history), but their results answer must not say that nothing exists.
 * The purchase review href matches purchaseReviewHref in purchase-review.ts (checked by the unit test).
 */
export const RECORDED_REFERENCES: Readonly<Record<string, { href: string; label: string }>> = {
  "vc-method-valuation": { href: "/models/vc-method-valuation#vc-result-heading", label: "Open the recorded valuation cases" },
  "purchase-price-allocation": { href: "/evaluation/owner-reference?profile=purchase-price-allocation", label: "Review recorded purchase price allocation" },
  "fraud-graph": { href: "/models/fraud-graph/alert-history", label: "Inspect retained alert decision histories" },
};
export const recordedReference = (slug: string) => Object.hasOwn(RECORDED_REFERENCES, slug) ? RECORDED_REFERENCES[slug] : null;
const REFERENCE_OPENS = "Recorded reference outputs on the definition page; no run results";

/** What the results link of a definition says it opens, including definitions with recorded reference outputs. */
export function resultsLinkFor(slug: string) {
  const type = recordType(slug) ?? "specification";
  const link = RESULTS_LINK[type];
  return type === "specification" && recordedReference(slug) ? { ...link, opens: REFERENCE_OPENS } : link;
}

export const resultsHref = (slug: string) => `/models/${slug}/results`;
export const persistedRunHref = (run?: string) =>
  `${resultsHref(CALCULATOR_SLUG)}?${new URLSearchParams(run ? { source: "persisted", run } : { source: "persisted" })}`;

/** What the results link of a definition opens, and the result-kind labels it can carry (empty: none). */
export const RESULTS_LINK: Readonly<Record<RecordType, { opens: string; kinds: readonly ResultKind[] }>> = {
  calculator: { opens: "The calculator and the selected run of MDL-0007 v1.3", kinds: ["demo_fixture", "browser_local"] },
  sample: { opens: `The sample evaluation ${SAMPLE_EVALUATION.id} on synthetic calibration data`, kinds: ["demo_fixture"] },
  recorded: { opens: "Recorded public fixtures; authorized execution unavailable", kinds: ["demo_fixture"] },
  specification: { opens: "No results for a research specification", kinds: [] },
};

export type ModelResults =
  /** `reference`: recorded reference outputs shown on the definition page, if any; null means none exist. */
  | { view: "specification"; recordType: "specification"; definition: CatalogueDefinition; reference: { href: string; label: string } | null }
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
