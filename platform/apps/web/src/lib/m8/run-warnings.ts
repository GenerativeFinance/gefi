/**
 * G02-S09 warning state: calculation messages derived from a run's own periods in this browser.
 * No service returns warnings today, so each message is computed here and is never attributed to a
 * server. An empty list means the calculation produced no warning, not that warnings are unavailable.
 */
import type { RunSnapshot } from "./model-workspace.ts";

export type CalculationWarning = Readonly<{ code: "cash_below_zero_at_end"; message: string }>;

function span(first: string, last: string) {
  if (first === last) return first;
  const [firstMonth, firstYear] = first.split(" ");
  const [, lastYear] = last.split(" ");
  return firstYear === lastYear ? `${firstMonth} – ${last}` : `${first} – ${last}`;
}

/** Trailing month-ends below zero: how many, which months, and whether the shortfall grows each month. */
export function calculationWarnings(run: Pick<RunSnapshot, "periods">): CalculationWarning[] {
  const periods = run.periods;
  let count = 0;
  while (count < periods.length && periods[periods.length - 1 - count].cash < 0) count++;
  if (count === 0) return [];
  const tail = periods.slice(periods.length - count);
  const grows = count > 1 && tail.every((p, i) => i === 0 || p.cash < tail[i - 1].cash);
  const months = count === 1 ? "the last month-end" : `the last ${count} month-ends`;
  return [
    {
      code: "cash_below_zero_at_end",
      message:
        `Cash is below zero for ${months} of the period (${span(tail[0].label, tail.at(-1)!.label)})` +
        `${grows ? " and the shortfall grows each month" : ""}. No financing is modelled.`,
    },
  ];
}

export type RoleWarning = Readonly<{ role: "Base" | "Comparison"; runId: string; message: string }>;

/**
 * G02-S09.warning travels with a result into comparison: the base run's warnings, then the comparison
 * run's, each naming its role and run ID. A comparison that is missing or is the same run adds nothing.
 */
export function comparedRunWarnings(
  base: Pick<RunSnapshot, "id" | "periods">,
  comparison?: Pick<RunSnapshot, "id" | "periods">,
): RoleWarning[] {
  const sides: [RoleWarning["role"], Pick<RunSnapshot, "id" | "periods">][] = [["Base", base]];
  if (comparison && comparison.id !== base.id) sides.push(["Comparison", comparison]);
  return sides.flatMap(([role, run]) =>
    calculationWarnings(run).map((warning) => ({ role, runId: run.id, message: warning.message })),
  );
}
