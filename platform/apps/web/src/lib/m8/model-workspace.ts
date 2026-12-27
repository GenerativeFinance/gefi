import {
  ASM_0007_V4,
  BASELINE,
  DOWNSIDE,
  runCashFlow,
  runwayMonths,
  reconciles,
  type Assumption,
  type Period,
  type ModelClass,
  type LifecycleStatus,
  type ReviewStatus,
} from "./fixtures.ts";

export type ModelRecord = {
  id: string;
  name: string;
  project: string;
  owner: string;
  version: string;
  modelClass: ModelClass;
  lifecycle: LifecycleStatus;
  review: ReviewStatus;
  capability: "local_fixture" | "unavailable";
  reason: string;
};
/** Describes fixture execution capability independently of the review or licence. */
export function demoResearchAvailability(capability: ModelRecord["capability"]): string {
  return capability === "local_fixture" ? "Local research sample available" : "Research runtime unavailable";
}

export const MODELS: readonly ModelRecord[] = [
  {
    id: "MDL-0007",
    name: "Atlas cash-flow & runway",
    project: "PRJ-014",
    owner: "Ana Ribeiro",
    version: "1.3",
    modelClass: "deterministic",
    lifecycle: "validated",
    review: "in_review",
    capability: "local_fixture",
    reason:
      "Bounded local fixture calculator; not a persisted financial service",
  },
  {
    id: "MDL-0009",
    name: "Atlas DCF valuation",
    project: "PRJ-014",
    owner: "Priya Nair",
    version: "0.2",
    modelClass: "deterministic",
    lifecycle: "draft",
    review: "not_requested",
    capability: "unavailable",
    reason: "DCF template runtime not connected",
  },
  {
    id: "MDL-0010",
    name: "SME loan amortisation",
    project: "PRJ-011",
    owner: "Ana Ribeiro",
    version: "1.0",
    modelClass: "deterministic",
    lifecycle: "approved",
    review: "approved",
    capability: "unavailable",
    reason: "Historical demo record; loan engine not connected",
  },
  {
    id: "MDL-0012",
    name: "SME 12-month default classifier",
    project: "PRJ-011",
    owner: "Kenji Mori",
    version: "0.5",
    modelClass: "predictive",
    lifecycle: "deployed",
    review: "approved_with_conditions",
    capability: "unavailable",
    reason: "Evaluation fixture EVAL-0440; training/deployment not connected",
  },
  {
    id: "MDL-0015",
    name: "Conditional revenue path generator",
    project: "PRJ-016",
    owner: "Priya Nair",
    version: "0.2",
    modelClass: "generative",
    lifecycle: "validated",
    review: "not_requested",
    capability: "unavailable",
    reason: "Synthetic fixture outputs only; generation runtime not connected",
  },
  {
    id: "MDL-0018",
    name: "Runway narrative explainer",
    project: "PRJ-014",
    owner: "Ana Ribeiro",
    version: "0.1",
    modelClass: "grounded_narrative",
    lifecycle: "draft",
    review: "not_requested",
    capability: "unavailable",
    reason: "Narrative provider not configured",
  },
];
export type RegistryQuery = {
  q?: string;
  class?: string;
  sort?: string;
  project?: string;
};
export function filterModels(query: RegistryQuery) {
  const words = (query.q ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return MODELS.filter(
    (model) =>
      (!query.class || model.modelClass === query.class) &&
      (!query.project || model.project === query.project) &&
      words.every((word) =>
        `${model.name} ${model.id} ${model.owner}`.toLowerCase().includes(word),
      ),
  ).toSorted((a, b) =>
    query.sort === "name"
      ? a.name.localeCompare(b.name, "en-US")
      : a.id.localeCompare(b.id),
  );
}
export type WorkspaceSource =
  | { kind: "demo"; items: readonly ModelRecord[] }
  | { kind: "unavailable"; reason: string };
/** Fail closed: current persisted model-version/tenant contract has not landed. */
export function readRegistry(
  source: string,
  query: RegistryQuery,
): WorkspaceSource {
  if (source !== "demo")
    return {
      kind: "unavailable",
      reason:
        "The authenticated, durable model-version API is not connected. Demo fixtures have not been substituted.",
    };
  return { kind: "demo", items: filterModels(query) };
}

export type FieldErrors = Record<string, string>;
export type RunSnapshot = Readonly<{
  id: string;
  modelId: "MDL-0007";
  modelVersion: "1.3";
  assumptionVersion: string;
  origin: "demo_fixture" | "local_session";
  scenario: string;
  signature: string;
  assumptions: readonly Readonly<Assumption>[];
  periods: readonly Readonly<Period>[];
}>;
export function inputSignature(values: readonly Assumption[]) {
  return JSON.stringify(
    values.map((a) => [a.id, a.value, a.unit, a.source, a.owner]),
  );
}
function snapshot(
  id: string,
  assumptions: Assumption[],
  periods: Period[],
  scenario: string,
  version: string,
  origin: RunSnapshot["origin"],
): RunSnapshot {
  return Object.freeze({
    id,
    modelId: "MDL-0007",
    modelVersion: "1.3",
    assumptionVersion: version,
    origin,
    scenario,
    signature: inputSignature(assumptions),
    assumptions: Object.freeze(assumptions.map((a) => Object.freeze({ ...a }))),
    periods: Object.freeze(periods.map((p) => Object.freeze({ ...p }))),
  });
}
export function initialRuns(): RunSnapshot[] {
  const scenarioInputs = (growth: number, name: string) => ASM_0007_V4.map(a =>
    a.id === "A-03" ? { ...a, value: growth, source: name + " fixture override", owner: "Demo scenario author" } : a);
  const upside = scenarioInputs(0.08, "Upside");
  return [
    snapshot(
      "RUN-2291",
      ASM_0007_V4,
      BASELINE,
      "Baseline",
      "ASM-0007 v4",
      "demo_fixture",
    ),
    snapshot(
      "RUN-2292",
      scenarioInputs(0.02, "Downside"),
      DOWNSIDE,
      "Downside (user-defined)",
      "ASM-0007 v4 + A-03 override",
      "demo_fixture",
    ),
    snapshot("DEMO-UPSIDE-08", upside, runCashFlow(upside), "Upside (8% monthly growth)",
      "ASM-0007 v4 + upside A-03 override", "demo_fixture"),
  ];
}
/** Rates are entered in percentage points and stored as canonical fractions (3 → 0.03). */
export function isPercent(unit: Assumption["unit"]) {
  return unit.startsWith("%");
}
/**
 * Parses a percentage-point entry ("3", "2.5", "-1", "0", optional trailing "%") into its exact
 * fraction by shifting the decimal point two places in the text, never by dividing a float
 * (14.3 / 100 would give 0.14300000000000002). Returns NaN for blank or malformed text.
 */
export function parsePercent(text: string) {
  const match = /^(-)?(\d+)(?:\.(\d+))?\s*%?$/.exec(text.trim());
  if (!match) return NaN;
  const [, sign = "", whole, fraction = ""] = match;
  // At least three integer digits so the point can always move two places left.
  const digits = whole.padStart(3, "0") + fraction;
  const shifted = digits.slice(0, digits.length - fraction.length - 2);
  const decimals = digits.slice(digits.length - fraction.length - 2);
  return Number(`${sign}${shifted}.${decimals}`);
}
/** Exact percentage-point text for a canonical fraction (0.0625 → "6.25"). */
export function percentText(fraction: number) {
  return String(Number((fraction * 100).toPrecision(12)));
}
export function formatAssumptionValue(a: Pick<Assumption, "value" | "unit">) {
  if (a.unit === "%/month") return `${percentText(a.value)}% per month`;
  if (a.unit === "% of revenue") return `${percentText(a.value)}% of revenue`;
  return `${a.unit.replace("/month", "")} ${a.value.toLocaleString("en-US")}${a.unit.endsWith("/month") ? " per month" : ""}`;
}
/** The text a form field shows for an assumption: percentage points for rates. */
export function draftText(a: Pick<Assumption, "value" | "unit">) {
  return isPercent(a.unit) ? percentText(a.value) : String(a.value);
}
export function baselineDraft() {
  return Object.fromEntries(ASM_0007_V4.map((a) => [a.id, draftText(a)]));
}
// Both editors use period decimals in every browser locale. Validate USD grouping
// while the commas are still present. A rate never uses grouping.
const usdEntry = /^-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?$/;

export function readRunwayInput(
  assumption: Pick<Assumption, "id" | "unit">,
  input: string = "",
): { ok: true; value: number } | { ok: false; message: string } {
  const text = input.trim();
  const rate = isPercent(assumption.unit);
  if (!text) {
    return { ok: false, message: rate
      ? "Enter a percentage; this input cannot be blank."
      : "Enter a USD amount; this input cannot be blank." };
  }
  const value = rate
    ? (/\s/.test(text) ? NaN : parsePercent(text))
    : (usdEntry.test(text) ? Number(text.replaceAll(",", "")) : NaN);
  if (!Number.isFinite(value)) {
    return { ok: false, message: rate
      ? "Enter a percentage such as 3 or 2.5. Use a period for decimals, with no commas or internal spaces."
      : "Enter USD such as 5400000 or 5,400,000. Use a period for decimals and group digits in threes if using commas." };
  }
  if (!rate && (value < 0 || value > 1e12)) {
    return { ok: false, message: "Use a USD amount between 0 and 1,000,000,000,000." };
  }
  if (assumption.id === "A-04" && (value < 0 || value > 1)) {
    return { ok: false, message: "Use a percentage from 0 to 100 (72 = 72% of revenue)." };
  }
  if ((assumption.id === "A-03" || assumption.id === "A-06") && (value <= -1 || value > 1)) {
    return { ok: false, message: "Use monthly growth above -100% and at most 100% (6 = 6% per month)." };
  }
  return { ok: true, value: value === 0 ? 0 : value };
}

/** How a valid entry was read, shown before calculation. USD keeps every decimal that is calculated. */
export function readingText(a: Pick<Assumption, "value" | "unit">) {
  if (isPercent(a.unit)) return `Read as ${formatAssumptionValue(a)}`;
  const amount = a.value.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(a.value) ? 0 : 2,
    maximumFractionDigits: 20,
  });
  return `Read as USD ${amount}${a.unit.endsWith("/month") ? " per month" : ""}`;
}

/**
 * The period version of a rate typed with a decimal comma ("2,5" → "2.5"), offered as a button and never
 * applied by itself. Null for USD, where a comma may be grouping, for a signed entry or more than two decimals,
 * and when the period version is not valid.
 */
export function decimalCommaFix(assumption: Pick<Assumption, "id" | "unit">, input: string = "") {
  if (!isPercent(assumption.unit)) return null;
  const match = /^(\d+),(\d{1,2})%?$/.exec(input.trim());
  if (!match) return null;
  const text = `${match[1]}.${match[2]}`;
  return readRunwayInput(assumption, text).ok ? text : null;
}

export function parseInputs(
  raw: Record<string, string>,
): { ok: true; assumptions: Assumption[] } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  if (Object.keys(raw).some((id) => !ASM_0007_V4.some((a) => a.id === id)))
    errors._form = "This fixed graph does not support additional assumptions.";
  const assumptions = ASM_0007_V4.flatMap((a) => {
    const parsed = readRunwayInput(a, raw[a.id]);
    if (!parsed.ok) {
      errors[a.id] = parsed.message;
      return [];
    }
    const { value } = parsed;
    return [{
      ...a,
      value,
      source:
        value === a.value
          ? a.source
          : `User-defined demo override (baseline source: ${a.source})`,
      owner:
        value === a.value
          ? a.owner
          : "Local demo editor (identity not verified)",
    }];
  });
  return Object.keys(errors).length
    ? { ok: false, errors }
    : { ok: true, assumptions };
}
export function calculateSessionRun(
  raw: Record<string, string>,
  sequence: number,
): { ok: true; run: RunSnapshot } | { ok: false; errors: FieldErrors } {
  const parsed = parseInputs(raw);
  if (!parsed.ok) return parsed;
  const periods = runCashFlow(parsed.assumptions);
  if (
    periods.some((p) =>
      Object.values(p).some(
        (v) => typeof v === "number" && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER / 100),
      ),
    )
  )
    return {
      ok: false,
      errors: {
        _form: "Calculation exceeded the local numeric range. Reduce inputs.",
      },
    };
  return {
    ok: true,
    run: snapshot(
      `LOCAL-RUN-${crypto.randomUUID()}`,
      parsed.assumptions,
      periods,
      "User-defined local calculation",
      `ASM-0007 session revision ${sequence}`,
      "local_session",
    ),
  };
}
export function summarizeRun(run: RunSnapshot) {
  const periods = [...run.periods];
  const opening = run.assumptions.find((a) => a.id === "A-01")!.value;
  const runway = runwayMonths(periods);
  return {
    closing: periods.at(-1)!.cash,
    runway: runway === null ? "24+" : String(runway),
    firstNegative: periods.find((p) => p.cash < 0),
    reconciled: reconciles(periods, opening),
    opening,
  };
}
export function sourceBoundExplanation(run: RunSnapshot) {
  const summary = summarizeRun(run);
  const growth = run.assumptions.find((a) => a.id === "A-03")!.value;
  return {
    runId: run.id,
    modelVersion: run.modelVersion,
    assumptionVersion: run.assumptionVersion,
    growth,
    closing: summary.closing,
    runway: summary.runway,
    firstNegative: summary.firstNegative,
    citations: [`${run.id}/D-05/24`, `${run.id}/A-03`, `${run.id}/O-02`],
  };
}
export function signedUsd(value: number) {
  const rounded = Math.round(value);
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "\u2212"}${Math.abs(rounded).toLocaleString("en-US")}`;
}

/** Signed closing-cash difference: base minus comparison. Swapping the runs reverses the sign. */
export function comparisonSummary(base: RunSnapshot, comparison: RunSnapshot) {
  const baseClosing = summarizeRun(base).closing;
  const comparisonClosing = summarizeRun(comparison).closing;
  return {
    baseRunId: base.id,
    comparisonRunId: comparison.id,
    baseClosing,
    comparisonClosing,
    closingDifference: baseClosing - comparisonClosing,
    convention: "base closing cash minus comparison closing cash, Dec 2028, USD",
  };
}

export function journeyQuery(runId: string, compareId?: string) {
  const query = new URLSearchParams({ model: "MDL-0007", source: "demo", run: runId });
  if (compareId) query.set("compare", compareId);
  return query.toString();
}

export function reportBundle(run: RunSnapshot, comparison?: RunSnapshot) {
  return {
    format: "gefi.local-demo-report.v1",
    classification: "local demo; no approval or verification",
    source: "browser-memory-only",
    modelId: run.modelId,
    modelVersion: run.modelVersion,
    runId: run.id,
    assumptionVersion: run.assumptionVersion,
    unit: "USD",
    period: "Jan 2027–Dec 2028",
    engine: "M8 bounded local fixture calculator",
    verification: "not_integrated",
    review: "not_recorded",
    // Canonical values stay fractions; display and valueBasis make the percent reading explicit.
    assumptions: run.assumptions.map((a) => ({
      ...a,
      display: formatAssumptionValue(a),
      valueBasis: isPercent(a.unit) ? "fraction (0.03 = 3%)" : "USD amount",
    })),
    periods: run.periods,
    summary: summarizeRun(run),
    explanation: sourceBoundExplanation(run),
    comparison: comparison ? comparisonSummary(run, comparison) : null,
  };
}
export type DecisionDraft = Readonly<{ choice: string; reason: string }>;
/**
 * The exact local report a download writes. An unsubmitted review decision and its
 * rationale are included only when the user explicitly opts in; otherwise the file
 * records that a draft exists but carries none of its text.
 */
export function reportExport(
  run: RunSnapshot,
  decision: DecisionDraft | undefined,
  includeDraft: boolean,
  comparison?: RunSnapshot,
) {
  const included = Boolean(decision) && includeDraft;
  return {
    ...reportBundle(run, comparison),
    unsubmittedDecisionDraft: included
      ? {
          runId: run.id,
          choice: decision!.choice,
          reason: decision!.reason,
          status: "unsubmitted; not a review decision",
        }
      : null,
    unsubmittedDecisionDraftInclusion: !decision
      ? "none_in_session"
      : included
        ? "included_by_user_choice"
        : "excluded",
  };
}

/** G02-S09 result sentence, built from the run summary: runway and the first month-end below zero. */
export function resultSentence(run: RunSnapshot) {
  const summary = summarizeRun(run);
  if (!summary.firstNegative) return `Cash stays above zero through ${run.periods.at(-1)!.label}.`;
  const months = summary.runway === "1" ? "1 full month" : `${summary.runway} full months`;
  return `Cash lasts ${months}. It first goes below zero in ${summary.firstNegative.label} (${signedUsd(summary.firstNegative.cash)} USD).`;
}

export type BaselineChange = Readonly<{ id: string; name: string; baseline: string; value: string }>;
/** Assumptions whose value differs from the baseline run, as "baseline → this run" text. */
export function changedInputs(run: RunSnapshot, baseline: RunSnapshot): BaselineChange[] {
  return run.assumptions.flatMap((a) => {
    const before = baseline.assumptions.find((b) => b.id === a.id);
    if (!before || before.value === a.value) return [];
    return [{ id: a.id, name: a.name, baseline: formatAssumptionValue(before), value: formatAssumptionValue(a) }];
  });
}

/**
 * Difference of the two closing figures after each is rounded to whole dollars. The comparison itself
 * subtracts unrounded values; this is shown only as a footnote where the two readings differ.
 */
export function roundedFigureDifference(base: RunSnapshot, comparison: RunSnapshot) {
  return Math.round(summarizeRun(base).closing) - Math.round(summarizeRun(comparison).closing);
}
/** The one sentence shown beside a difference where the two readings differ; null where they agree. */
export function roundingNote(base: RunSnapshot, comparison: RunSnapshot): string | null {
  const rounded = roundedFigureDifference(base, comparison);
  if (rounded === Math.round(comparisonSummary(base, comparison).closingDifference)) return null;
  return `The difference above is computed from unrounded values and then rounded. Subtracting the two rounded closing figures gives ${signedUsd(rounded)} USD instead.`;
}
