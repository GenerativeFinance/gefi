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
        "The authenticated, durable model-version API is not connected. Demo fixtures have not been substituted. Required: #58, #59, #81 and #82.",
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
export function parseInputs(
  raw: Record<string, string>,
):
  { ok: true; assumptions: Assumption[] } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  if (Object.keys(raw).some((id) => !ASM_0007_V4.some((a) => a.id === id)))
    errors._form = "This fixed graph does not support additional assumptions.";
  const assumptions = ASM_0007_V4.map((a) => {
    const text = raw[a.id]?.trim();
    const value = text ? Number(text) : NaN;
    if (!Number.isFinite(value))
      errors[a.id] = "Enter a finite number; this input cannot be blank.";
    else if (
      (a.id === "A-01" || a.id === "A-02" || a.id === "A-05") &&
      (value < 0 || value > 1e12)
    )
      errors[a.id] = "Use a USD amount between 0 and 1,000,000,000,000.";
    else if (a.id === "A-04" && (value < 0 || value > 1))
      errors[a.id] = "Use a fraction from 0 to 1 (0.72 = 72%).";
    else if ((a.id === "A-03" || a.id === "A-06") && (value <= -1 || value > 1))
      errors[a.id] =
        "Use monthly growth greater than -1 and at most 1 (0.06 = 6%).";
    return {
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
    };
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
  return `${rounded > 0 ? "+" : "-"}${Math.abs(rounded).toLocaleString("en-US")}`;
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
    assumptions: run.assumptions,
    periods: run.periods,
    summary: summarizeRun(run),
    explanation: sourceBoundExplanation(run),
    comparison: comparison ? comparisonSummary(run, comparison) : null,
  };
}
