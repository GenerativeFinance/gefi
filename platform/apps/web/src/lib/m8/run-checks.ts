/**
 * G02-S11: what was checked for one run and what was not. Every row is computed from the run itself;
 * "not_checked" (a human judgement the system does not run) and "not_applicable" (no meaning for this
 * model type) are distinct statuses, and no row is ever an accuracy score.
 */
import { HORIZON_MONTHS, periodLabel, reconciles, runCashFlow, runwayMonths, type Assumption } from "./fixtures.ts";
import { signedUsd, type RunSnapshot } from "./model-workspace.ts";

export type RunCheckStatus = "passes" | "fails" | "not_checked" | "not_applicable";

export const RUN_CHECK_STATUS_LABEL: Readonly<Record<RunCheckStatus, string>> = {
  passes: "Passes",
  fails: "Fails",
  not_checked: "Not checked",
  not_applicable: "Not applicable",
};

export type RunCheck = Readonly<{
  id: "c01" | "coverage" | "deterministic" | "c02" | "realism" | "accuracy";
  label: string;
  status: RunCheckStatus;
  evidence: string;
}>;

const TOLERANCE = 0.5;
const plain = (n: number) => Math.round(n).toLocaleString("en-US");

/** C-01 figures: opening cash plus the sum of net cash flows, against the recorded closing cash. */
export function reconciliation(run: RunSnapshot) {
  const opening = run.assumptions.find((a) => a.id === "A-01")!.value;
  const netFlows = run.periods.reduce((sum, p) => sum + p.netCashFlow, 0);
  const closing = run.periods.at(-1)!.cash;
  return {
    opening,
    netFlows,
    expected: opening + netFlows,
    closing,
    reconciled: reconciles([...run.periods], opening),
  };
}

export function runChecks(run: RunSnapshot): RunCheck[] {
  const c01 = reconciliation(run);
  const arithmetic = `A-01 ${plain(c01.opening)} + (${signedUsd(c01.netFlows)}) = ${signedUsd(c01.expected)}`;

  const months = run.periods.map((p) => p.month);
  const consecutive = months.every((m, i) => m === i + 1);
  const covered = run.periods.length === HORIZON_MONTHS && consecutive;
  const span = `${periodLabel(1)} – ${periodLabel(HORIZON_MONTHS)}`;

  const recomputed = runCashFlow(run.assumptions.map((a) => ({ ...a }) as Assumption));
  const runway = runwayMonths([...run.periods]);
  const recomputedRunway = runwayMonths(recomputed);
  const first = run.periods.find((p) => p.cash < 0);
  const recomputedFirst = recomputed.find((p) => p.cash < 0);
  const recomputedClosing = recomputed.at(-1)?.cash ?? NaN;
  const same =
    recomputed.length === run.periods.length &&
    runway === recomputedRunway &&
    first?.month === recomputedFirst?.month &&
    Math.abs(recomputedClosing - c01.closing) < TOLERANCE;
  const reading = (r: number | null, f: { label: string } | undefined, closing: number) =>
    `runway ${r === null ? `${HORIZON_MONTHS}+` : r}, first below zero ${f ? f.label : "none"}, closing ${signedUsd(closing)}`;

  const currencies = run.assumptions.filter((a) => !a.unit.startsWith("%"));
  const unitsOk = currencies.length > 0 && currencies.every((a) => a.unit === "USD" || a.unit === "USD/month");

  return [
    {
      id: "c01",
      label: "C-01 reconciliation",
      status: c01.reconciled ? "passes" : "fails",
      evidence: c01.reconciled
        ? `${arithmetic}; tolerance 0.50 USD`
        : `${arithmetic}, but closing cash reads ${signedUsd(c01.closing)}; tolerance 0.50 USD`,
    },
    {
      id: "coverage",
      label: "Period coverage",
      status: covered ? "passes" : "fails",
      evidence: `${run.periods.length} of ${HORIZON_MONTHS}, ${span}${consecutive ? "" : "; months are not consecutive"}`,
    },
    {
      id: "deterministic",
      label: "Same inputs, same result",
      status: same ? "passes" : "fails",
      evidence: same
        ? `Recalculated in this browser: ${reading(recomputedRunway, recomputedFirst, recomputedClosing)} (within 0.50 USD)`
        : `Recalculated in this browser: ${reading(recomputedRunway, recomputedFirst, recomputedClosing)}; this run reads ${reading(runway, first, c01.closing)}`,
    },
    {
      id: "c02",
      label: "C-02 units",
      status: unitsOk ? "passes" : "fails",
      evidence: unitsOk ? "USD and USD per month only; rates in % per month or % of revenue" : "An amount is not declared in USD",
    },
    {
      id: "realism",
      label: "Assumption realism",
      status: "not_checked",
      evidence: "Whether your assumptions are realistic is not checked. That is your judgement",
    },
    {
      id: "accuracy",
      label: "Accuracy",
      status: "not_applicable",
      evidence: "No observed history exists to compare a plan with, so there is no accuracy score",
    },
  ];
}

/**
 * G02-S11.failed: while C-01 does not reconcile, every headline figure for the run (closing cash, runway,
 * a comparison difference) is withheld and this line is shown in its place. `undefined` when C-01 passes.
 */
export function c01Withheld(run: RunSnapshot, what: "Comparison" | "Result") {
  return reconciliation(run).reconciled ? undefined : `— ${what} withheld: C-01 does not reconcile for ${run.id}.`;
}
