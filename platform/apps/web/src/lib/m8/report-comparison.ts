// #108: a comparison report names both runs, checks that they can be compared at all, and only then
// states the difference and its direction. Every value comes from the two run snapshots; nothing is
// estimated, rounded before comparison, or carried over from a different horizon or currency.
import {
  comparisonSummary,
  formatAssumptionValue,
  reportExport,
  summarizeRun,
  type DecisionDraft,
  type RunSnapshot,
} from "./model-workspace.ts";

export type ReportRole = "Base" | "Comparison";

export interface ReportRun {
  role: ReportRole;
  runId: string;
  scenario: string;
  origin: RunSnapshot["origin"];
  modelId: string;
  modelVersion: string;
  assumptionVersion: string;
  closing: number;
  runway: string;
  firstNegative: string | null;
}

export interface FieldCheck {
  field: "model" | "modelVersion" | "currency" | "horizon" | "periodBasis" | "assumptionVersion" | "origin";
  label: string;
  base: string;
  comparison: string;
  same: boolean;
  /** Required fields must match before any difference is computed. The others are recorded, not blocking. */
  required: boolean;
}

export interface ChangedInput {
  id: string;
  name: string;
  base: string;
  comparison: string;
}

export type ComparisonReport =
  | { state: "same_run"; runId: string; message: string }
  | {
      state: "incompatible";
      runs: [ReportRun, ReportRun];
      checks: FieldCheck[];
      mismatches: FieldCheck[];
      message: string;
    }
  | {
      state: "comparable";
      runs: [ReportRun, ReportRun];
      checks: FieldCheck[];
      convention: string;
      closingDifference: number;
      direction: "base_higher" | "base_lower" | "equal";
      headline: string;
      changedInputs: ChangedInput[];
    };

/** Monetary inputs declare their unit; a run is in USD only if at least one does and none declares another currency. */
function currencyOf(run: RunSnapshot) {
  const money = run.assumptions.filter((a) => !a.unit.startsWith("%"));
  return money.length > 0 && money.every((a) => a.unit.startsWith("USD")) ? "USD" : "undeclared";
}

function horizonOf(run: RunSnapshot) {
  const first = run.periods[0];
  const last = run.periods.at(-1);
  if (!first || !last) return "no periods";
  return `${first.label}–${last.label} (${run.periods.length} periods)`;
}

function basisOf(run: RunSnapshot) {
  const monthly = run.periods.every((p, i) => i === 0 || p.month === run.periods[i - 1].month + 1);
  return monthly ? "consecutive monthly periods" : "non-consecutive periods";
}

function reportRun(role: ReportRole, run: RunSnapshot): ReportRun {
  const summary = summarizeRun(run);
  return {
    role,
    runId: run.id,
    scenario: run.scenario,
    origin: run.origin,
    modelId: run.modelId,
    modelVersion: run.modelVersion,
    assumptionVersion: run.assumptionVersion,
    closing: summary.closing,
    runway: summary.runway,
    firstNegative: summary.firstNegative?.label ?? null,
  };
}

const ORIGIN: Record<RunSnapshot["origin"], string> = {
  demo_fixture: "demo fixture",
  local_session: "this browser tab only",
};

export function compatibilityChecks(base: RunSnapshot, comparison: RunSnapshot): FieldCheck[] {
  const check = (
    field: FieldCheck["field"],
    label: string,
    read: (run: RunSnapshot) => string,
    required: boolean,
  ): FieldCheck => {
    const b = read(base);
    const c = read(comparison);
    return { field, label, base: b, comparison: c, same: b === c, required };
  };
  return [
    check("model", "Model", (r) => r.modelId, true),
    check("modelVersion", "Model version", (r) => r.modelVersion, true),
    check("currency", "Currency", currencyOf, true),
    check("horizon", "Horizon", horizonOf, true),
    check("periodBasis", "Period basis", basisOf, true),
    check("assumptionVersion", "Assumption snapshot", (r) => r.assumptionVersion, false),
    check("origin", "Origin", (r) => ORIGIN[r.origin], false),
  ];
}

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven"];

/**
 * G02-S10.comparable: the compatibility sentence. Required fields that match, then each recorded
 * difference; the assumption snapshot names the input values that differ, not only the version strings.
 */
export function compatibilitySentence(base: RunSnapshot, comparison: RunSnapshot) {
  const checks = compatibilityChecks(base, comparison);
  const required = checks.filter((check) => check.required).map((check) => check.label.toLowerCase());
  const matched = `${required.join(", ").replace(/^./, (c) => c.toUpperCase())} match.`;
  const recorded = checks.filter((check) => !check.required && !check.same);
  if (!recorded.length) return `${matched} Nothing else differs.`;
  const inputs = changedInputsBetween(base, comparison);
  const items = recorded.map((check) => {
    const label = check.label.toLowerCase();
    if (check.field === "assumptionVersion" && inputs.length)
      return `${label} (${inputs.map((c) => `${c.id} is ${c.base} against ${c.comparison}`).join(", ")})`;
    return `${label} (${check.base} against ${check.comparison})`;
  });
  const count = COUNT_WORDS[recorded.length] ?? String(recorded.length);
  return `${matched} ${count} ${recorded.length === 1 ? "thing differs and is" : "things differ and are"} recorded: ${items.join("; ")}.`;
}

function changedInputsBetween(base: RunSnapshot, comparison: RunSnapshot): ChangedInput[] {
  return base.assumptions.flatMap((a) => {
    const other = comparison.assumptions.find((b) => b.id === a.id);
    if (!other || other.value === a.value) return [];
    return [{ id: a.id, name: a.name, base: formatAssumptionValue(a), comparison: formatAssumptionValue(other) }];
  });
}

export type CheckStatus = "matches" | "differs, recorded" | "differs, blocks comparison";
/** G02-S10: each compatibility check in words. Only a required field that differs blocks the comparison. */
export function checkStatus(check: Pick<FieldCheck, "same" | "required">): CheckStatus {
  if (check.same) return "matches";
  return check.required ? "differs, blocks comparison" : "differs, recorded";
}

export function comparisonReport(base: RunSnapshot, comparison: RunSnapshot): ComparisonReport {
  if (base.id === comparison.id)
    return {
      state: "same_run",
      runId: base.id,
      message: `Base and comparison are both ${base.id}. A comparison report needs two different runs.`,
    };
  const runs: [ReportRun, ReportRun] = [reportRun("Base", base), reportRun("Comparison", comparison)];
  const checks = compatibilityChecks(base, comparison);
  const mismatches = checks.filter((c) => c.required && !c.same);
  if (mismatches.length)
    return {
      state: "incompatible",
      runs,
      checks,
      mismatches,
      message:
        `${base.id} and ${comparison.id} cannot be compared: ` +
        mismatches.map((m) => `${m.label.toLowerCase()} differs (${m.base} vs ${m.comparison})`).join("; ") +
        ". No difference is calculated.",
    };
  const summary = comparisonSummary(base, comparison);
  const amount = Math.abs(Math.round(summary.closingDifference)).toLocaleString("en-US");
  const direction =
    Math.round(summary.closingDifference) > 0 ? "base_higher" : Math.round(summary.closingDifference) < 0 ? "base_lower" : "equal";
  const last = base.periods.at(-1)!.label;
  const headline =
    direction === "equal"
      ? `Base ${base.id} and comparison ${comparison.id} close ${last} with the same cash.`
      : `Base ${base.id} closes ${last} USD ${amount} ${direction === "base_higher" ? "higher" : "lower"} than comparison ${comparison.id}.`;
  const changedInputs = changedInputsBetween(base, comparison);
  return {
    state: "comparable",
    runs,
    checks,
    convention: summary.convention,
    closingDifference: summary.closingDifference,
    direction,
    headline,
    changedInputs,
  };
}

/**
 * The exact file a comparison download writes: the single-run export plus the comparison report.
 * When the two runs are not comparable the file carries the reasons and no difference.
 */
export function comparisonReportExport(
  run: RunSnapshot,
  decision: DecisionDraft | undefined,
  includeDraft: boolean,
  comparison?: RunSnapshot,
) {
  const report = comparison ? comparisonReport(run, comparison) : null;
  const base = reportExport(run, decision, includeDraft, comparison);
  return {
    ...base,
    comparison: report?.state === "comparable" ? base.comparison : null,
    comparisonReport: report,
  };
}
