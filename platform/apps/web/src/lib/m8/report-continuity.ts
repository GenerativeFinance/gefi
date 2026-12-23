import { runwayMonths } from "./fixtures.ts";
import type { RunSnapshot } from "./model-workspace.ts";

/**
 * Report continuity (#108). `/reports` opened without `?run=` shows the demo baseline. When this
 * browser tab holds a run the user calculated, the page must say so and offer that run's report
 * instead of silently showing a different result.
 */
export type RunSummary = {
  id: string;
  scenario: string;
  assumptionVersion: string;
  closingCash: number;
  runway: number | null;
  href: string;
};

/** The most recent run calculated in this tab, or null when only demo fixtures exist. */
export function latestLocalRun(runs: readonly RunSnapshot[]): RunSnapshot | null {
  for (let index = runs.length - 1; index >= 0; index -= 1) {
    if (runs[index].origin === "local_session") return runs[index];
  }
  return null;
}

export function summarizeRun(run: RunSnapshot): RunSummary {
  const last = run.periods[run.periods.length - 1];
  return {
    id: run.id,
    scenario: run.scenario,
    assumptionVersion: run.assumptionVersion,
    closingCash: last ? last.cash : Number.NaN,
    runway: runwayMonths([...run.periods]),
    // G02-S13: the pinned report compares the run with the demo baseline it is reported against.
    href: `/reports?model=${run.modelId}&source=demo&run=${encodeURIComponent(run.id)}&compare=RUN-2291`,
  };
}

/** Whole US dollars with an explicit minus sign, e.g. "USD −927,715". */
export function formatUsd(value: number): string {
  const whole = Math.round(value);
  const digits = Math.abs(whole).toLocaleString("en-US");
  return `USD ${whole < 0 ? "−" : ""}${digits}`;
}
