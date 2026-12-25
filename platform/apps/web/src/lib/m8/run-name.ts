/**
 * G10-S02 naming rule: a run calculated in this tab is called by a short human name first ("Custom 3% growth").
 * Its exact ID is shown once with Copy ID and never stands in for the name. The name is worked out from the run's
 * own inputs, so snapshots, downloaded files and addresses keep their format. Demo fixtures keep their short IDs.
 */
import { ASM_0007_V4 } from "./fixtures.ts";
import { isPercent, percentText, type RunSnapshot } from "./model-workspace.ts";

type NamedRun = Pick<RunSnapshot, "id" | "origin" | "assumptions" | "assumptionVersion">;

const INPUT: Readonly<Record<string, string>> = {
  "A-01": "opening cash", "A-02": "first-month revenue", "A-03": "growth",
  "A-04": "gross margin", "A-05": "first-month opex", "A-06": "opex growth",
};

/** One or two changed inputs are named. With more, the count and the session revision tell two runs apart. */
export function runName(run: NamedRun): string {
  if (run.origin !== "local_session") return run.id;
  const changed = run.assumptions.filter((a) => ASM_0007_V4.find((sample) => sample.id === a.id)?.value !== a.value);
  if (!changed.length) return "Custom run, sample inputs";
  if (changed.length > 2) {
    const revision = /revision (\d+)$/.exec(run.assumptionVersion)?.[1];
    return `Custom run${revision ? ` ${revision}` : ""}, ${changed.length} inputs changed`;
  }
  return `Custom ${changed
    .map((a) => `${isPercent(a.unit) ? `${percentText(a.value)}%` : `USD ${a.value.toLocaleString("en-US")}`} ${INPUT[a.id]}`)
    .join(", ")}`;
}

/** A sentence built from exact IDs, with each local run's ID replaced by its name. Fixture IDs stay. */
export const withRunNames = (text: string, runs: readonly NamedRun[]): string =>
  runs.reduce((sentence, run) => sentence.replaceAll(run.id, runName(run)), text);

/** "RUN-2291/D-05/24" for a fixture; "D-05/24" for a local run, whose exact ID is already on the page once. */
export const citation = (run: Pick<RunSnapshot, "id" | "origin">, node: string): string =>
  run.origin === "local_session" ? node : `${run.id}/${node}`;
