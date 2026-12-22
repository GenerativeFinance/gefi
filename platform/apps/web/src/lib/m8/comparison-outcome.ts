// #99: answer "which assumption moved cash below zero, when, and by how much" from the two exact run snapshots.
// Every figure comes from the runs' own periods; nothing is interpolated or rounded before it is compared.
import { summarizeRun, type RunSnapshot } from "./model-workspace.ts";

export interface OutcomeRow {
  role: "Base" | "Comparison";
  runId: string;
  scenario: string;
  closing: number;
  runway: string;
  /** Label of the first period with negative cash, or null if cash stays at or above zero. */
  firstNegative: string | null;
  firstNegativeMonth: number | null;
}

export interface ComparisonOutcome {
  sameRun: boolean;
  rows: [OutcomeRow, OutcomeRow];
  changed: { id: string; name: string }[];
  shortfall: string;
}

function row(role: OutcomeRow["role"], run: RunSnapshot): OutcomeRow {
  const summary = summarizeRun(run);
  return {
    role,
    runId: run.id,
    scenario: run.scenario,
    closing: summary.closing,
    runway: summary.runway,
    firstNegative: summary.firstNegative?.label ?? null,
    firstNegativeMonth: summary.firstNegative?.month ?? null,
  };
}

const list = (items: { id: string; name: string }[]) => items.map((a) => `${a.id} ${a.name}`).join(", ");

export function comparisonOutcome(base: RunSnapshot, comparison: RunSnapshot): ComparisonOutcome {
  const rows: [OutcomeRow, OutcomeRow] = [row("Base", base), row("Comparison", comparison)];
  const changed = base.assumptions
    .filter((a) => comparison.assumptions.find((b) => b.id === a.id)?.value !== a.value)
    .map(({ id, name }) => ({ id, name }));
  const sameRun = base.id === comparison.id;
  const [b, c] = rows;
  let shortfall: string;
  if (sameRun)
    shortfall = `Base and comparison are both ${base.id}. A comparison needs two different runs, so no difference is calculated and no zero is shown as a result.`;
  else if (b.firstNegativeMonth === null && c.firstNegativeMonth === null)
    shortfall = "Neither run goes below zero cash through Dec 2028.";
  else if (b.firstNegativeMonth === null || c.firstNegativeMonth === null) {
    const [short, other] = b.firstNegativeMonth === null ? [c, b] : [b, c];
    shortfall =
      `Cash first goes below zero in ${short.firstNegative} under ${short.runId} (${short.role.toLowerCase()}) only; ` +
      `${other.runId} stays at or above zero through Dec 2028. ` +
      (changed.length ? `The only inputs that differ: ${list(changed)}.` : "No input differs, so the inputs do not explain the shortfall.");
  } else {
    const gap = c.firstNegativeMonth! - b.firstNegativeMonth!;
    shortfall =
      `Both runs go below zero: ${b.runId} in ${b.firstNegative}, ${c.runId} in ${c.firstNegative}` +
      (gap === 0 ? " (the same month)." : ` (${Math.abs(gap)} month${Math.abs(gap) === 1 ? "" : "s"} ${gap > 0 ? "later" : "earlier"} for the comparison).`) +
      (changed.length ? ` Inputs that differ: ${list(changed)}.` : "");
  }
  return { sameRun, rows, changed, shortfall };
}
