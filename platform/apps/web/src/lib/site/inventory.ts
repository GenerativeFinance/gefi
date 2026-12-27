/**
 * Public model inventory (website catalogue).
 *
 * One source for every count on the public site: the 92 research definitions in
 * lib/m8/catalogue-definitions.json, each given exactly one availability state.
 * Only the overrides below change availability, and they point at things that exist:
 * - startup-runway-tracker → the local cash-flow/runway calculation (MDL-0007 fixture)
 * - credit-oracle          → the EVAL-0440 sample evaluation (fixture, not runnable)
 * Both mappings are a design proposal awaiting owner confirmation (see PR notes).
 */
import definitions from "../m8/catalogue-definitions.json" with { type: "json" };
import { RESULT_KINDS } from "../m8/result-kind.ts";

export type Availability = "run" | "sample" | "spec" | "down";
export type Job = "forecast-cash" | "valuations" | "portfolio" | "risk" | "credit" | "deals" | "other";
export type OutputKind = "Calculated result" | "Forecast" | "Generated scenarios" | "Explanation";

export type InventoryEntry = {
  slug: string;
  sourceSlug: string;
  name: string;
  family: string;
  job: Job;
  availability: Availability;
  output: OutputKind;
  question: string | null;
};

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  run: "Available to run",
  sample: "Sample available",
  spec: "Research specification",
  down: "Temporarily unavailable",
};

export const JOBS: { id: Job; label: string }[] = [
  { id: "forecast-cash", label: "Forecast cash" },
  { id: "valuations", label: "Compare valuations" },
  { id: "portfolio", label: "Portfolio exposure" },
  { id: "risk", label: "Understand risk" },
  { id: "credit", label: "Credit" },
  { id: "deals", label: "Deals & M&A" },
  { id: "other", label: "Other" },
];

const FORECAST_CASH = new Set([
  "startup-runway-tracker", "working-capital-forecaster", "fund-cash-flow-modeler",
  "debt-schedule-engine", "lp-treasury-cash-management",
]);

function jobFor(slug: string, category: string): Job {
  if (FORECAST_CASH.has(slug)) return "forecast-cash";
  if (category === "Valuation" || slug.includes("dcf") || slug.includes("comparable")) return "valuations";
  if (category === "M&A" || category.startsWith("Venture")) return "deals";
  if (category.startsWith("Credit") || category.startsWith("Banking")) return "credit";
  if (category.startsWith("Trading") || category.includes("Investing") || category === "ESG") return "portfolio";
  if (/Risk|Fraud|AML|Compliance|Insurance|Payments/.test(category)) return "risk";
  return "other";
}

function outputFor(category: string): OutputKind {
  if (category.startsWith("Generative / Narrative") || category.startsWith("Generative / Documents") || category.includes("Copilot"))
    return "Explanation";
  if (category.startsWith("Generative") || category.includes("Simulation")) return "Generated scenarios";
  if (category.startsWith("Trading") || /Risk|Fraud|AML|Credit|Macro|NLP|ESG/.test(category)) return "Forecast";
  return "Calculated result";
}

const QUESTIONS: Record<string, string> = {
  "startup-runway-tracker": "How many months will our cash last, and which assumption moves that most?",
  "working-capital-forecaster": "How much cash will receivables, payables and inventory tie up next quarter?",
  "fund-cash-flow-modeler": "When will capital calls and distributions hit an LP's cash?",
  "debt-schedule-engine": "What will interest and principal payments be, period by period?",
  "lp-treasury-cash-management": "How much liquidity buffer covers upcoming fund obligations?",
  "credit-oracle": "How likely is a small-business borrower to default within 12 months?",
  "vendor-risk-aiops": "Which vendors and shared dependencies warrant a risk review, and why?",
  "waterfall-distribution": "How much does each holder receive when a company is sold?",
  "securitization-modeler": "How do collateral collections, credit losses and transaction triggers change the cash paid to each note class — and when does the waterfall switch priorities?",
};

const OVERRIDES: Record<string, Partial<InventoryEntry>> = {
  "startup-runway-tracker": { slug: "cash-flow-runway", name: "Cash-flow & runway", availability: "run", output: "Calculated result" },
  "credit-oracle": { availability: "sample", output: "Forecast" },
  // The documented GF-M09 reference is a deterministic rule score, not a calibrated event forecast.
  "vendor-risk-aiops": { output: "Calculated result" },
};

export const INVENTORY: readonly InventoryEntry[] = definitions.map((d) => ({
  slug: d.slug,
  sourceSlug: d.slug,
  name: d.name,
  family: d.category,
  job: jobFor(d.slug, d.category),
  availability: "spec" as Availability,
  output: outputFor(d.category),
  question: QUESTIONS[d.slug] ?? null,
  ...OVERRIDES[d.slug],
}));

export function findEntry(slug: string) {
  return INVENTORY.find((e) => e.slug === slug || e.sourceSlug === slug);
}

export function countBy(entries: readonly InventoryEntry[]) {
  const counts: Record<Availability, number> = { run: 0, sample: 0, spec: 0, down: 0 };
  for (const e of entries) counts[e.availability] += 1;
  return counts;
}

export type CatalogueQuery = { q?: string; job?: string; availability?: string };

export function filterInventory({ q = "", job = "", availability = "" }: CatalogueQuery) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const byQueryAndJob = INVENTORY.filter((e) =>
    (!job || e.job === job) &&
    words.every((w) => [e.name, e.family, e.slug, e.question ?? ""].some((v) => v.toLowerCase().includes(w))));
  const results = byQueryAndJob.filter((e) => !availability || e.availability === availability);
  const order: Availability[] = ["run", "sample", "spec", "down"];
  results.sort((a, b) => order.indexOf(a.availability) - order.indexOf(b.availability) || a.name.localeCompare(b.name));
  return { results, facetCounts: countBy(byQueryAndJob), facetTotal: byQueryAndJob.length };
}

/** G02-S01 summary: available to run + sample available + research specification (+ temporarily unavailable) = total. */
export function catalogueSummary(entries: readonly InventoryEntry[] = INVENTORY) {
  const c = countBy(entries);
  return { ...c, total: c.run + c.sample + c.spec + c.down };
}

/**
 * The result kind a card's result would carry if opened (G02-S06 labels). A temporarily unavailable
 * calculator is still browser-local; a research specification has no result, so null.
 */
export function catalogueResultKind(entry: Pick<InventoryEntry, "availability">): string | null {
  if (entry.availability === "run" || entry.availability === "down") return RESULT_KINDS.browser_local.label;
  if (entry.availability === "sample") return `${RESULT_KINDS.demo_fixture.label} · synthetic sample`;
  return null;
}

export type CatalogueState = "all" | "filtered" | "empty";

/** Count line and filter sentences for the catalogue; `matches` is the length of the same filterInventory result the cards use. */
export function describeCatalogueQuery({ q = "", job = "", availability = "" }: CatalogueQuery, matches: number, total = INVENTORY.length) {
  const jobLabel = JOBS.find((j) => j.id === job)?.label.toLowerCase();
  const availLabel = (AVAILABILITY_LABEL as Record<string, string | undefined>)[availability]?.toLowerCase();
  const query = q.trim();
  const parts = [query, jobLabel, availLabel].filter(Boolean) as string[];
  if (!parts.length) return { state: "all" as CatalogueState, countLine: `${matches} of ${total} models shown`, describe: "", appliedLine: "", remainingLine: "" };
  const describe = `“${parts.join(" · ")}”`;
  const applied = [query && `search “${query}”`, jobLabel && `job “${jobLabel}”`, availLabel && `availability “${availLabel}”`].filter(Boolean);
  const remaining = total - matches;
  return {
    state: (matches === 0 ? "empty" : "filtered") as CatalogueState,
    countLine: `${matches} of ${total} models match ${describe}`,
    describe,
    appliedLine: `Filters applied: ${applied.join(", ")}.`,
    remainingLine: remaining > 0
      ? `The other ${remaining} ${remaining === 1 ? "record is" : "records are"} still in the catalogue and ${remaining === 1 ? "comes" : "come"} back when you clear the filters.`
      : "",
  };
}

/** G02-S01 "Model records, example rows": a few records shown as a table, in catalogue order. */
export const EXAMPLE_ROW_SLUGS = [
  "cash-flow-runway", "credit-oracle", "renewable-project-modeler", "fund-cash-flow-modeler", "lp-treasury-cash-management",
] as const;

const OPENABLE: Record<Availability, string> = {
  run: "Calculator and worked example",
  sample: "Synthetic evaluation EVAL-0440",
  spec: "Specification page",
  down: "Worked example and method (calculator temporarily unavailable)",
};

/**
 * Example rows drawn from the same filtered results the cards use, so a search or filter narrows the
 * table too and an empty search shows no rows. Result kind is "None" for a research specification.
 */
export function catalogueExampleRows(results: readonly InventoryEntry[]) {
  return results
    .filter((e) => (EXAMPLE_ROW_SLUGS as readonly string[]).includes(e.slug))
    .map((e) => ({ entry: e, openable: OPENABLE[e.availability], resultKind: catalogueResultKind(e) ?? "None" }));
}
