/**
 * G10-S02 naming rule: a run calculated in this tab is called by a short human name first ("Custom 3% growth").
 * Its exact ID is shown once with Copy ID and never stands in for the name. The name is worked out from the run's
 * own inputs, so snapshots, downloaded files and addresses keep their format. Demo fixtures keep their short IDs.
 */
import { ASM_0007_V4 } from "./fixtures.ts";
import { isPercent, percentText, type RunSnapshot } from "./model-workspace.ts";

type NamedRun = Pick<RunSnapshot, "id" | "origin" | "assumptions">;

const INPUT: Readonly<Record<string, string>> = {
  "A-01": "opening cash", "A-02": "first-month revenue", "A-03": "growth",
  "A-04": "gross margin", "A-05": "first-month opex", "A-06": "opex growth",
};

/** The first six characters of a local run's own ID, for a name that its inputs alone do not make unique. */
const shortId = (id: string) => id.replace(/^LOCAL-RUN-/, "").slice(0, 6);

/**
 * One or two changed inputs are named with their values. With more, the name is a count and the first characters of
 * the run's ID: the calculator and the model builder each count their own revisions, so a revision can occur twice.
 */
export function runName(run: NamedRun): string {
  if (run.origin !== "local_session") return run.id;
  const changed = run.assumptions.filter((a) => ASM_0007_V4.find((sample) => sample.id === a.id)?.value !== a.value);
  if (!changed.length) return "Custom run, sample inputs";
  if (changed.length > 2) return `Custom run ${shortId(run.id)}, ${changed.length} inputs changed`;
  return `Custom ${changed
    .map((a) => `${isPercent(a.unit) ? `${percentText(a.value)}%` : `USD ${a.value.toLocaleString("en-US", { maximumFractionDigits: 20 })}`} ${INPUT[a.id]}`)
    .join(", ")}`;
}

/** A sentence built from exact IDs, with each local run's ID replaced by its name. Fixture IDs stay. */
export const withRunNames = (text: string, runs: readonly NamedRun[]): string =>
  runs.reduce((sentence, run) => sentence.replaceAll(run.id, runName(run)), text);

/** An input that is not the sample value: typed in this browser or read from a file opened in it. Nobody verified it. */
export const isEntered = (input: { source: string }): boolean => input.source.startsWith("User-defined demo override");

/** Only untouched sample runs hold synthetic demo data. A report of entered figures must not carry that label. */
export const hasEnteredFigures = (...runs: readonly (Pick<RunSnapshot, "assumptions"> | undefined)[]): boolean =>
  runs.some((run) => run?.assumptions.some(isEntered));

/** "RUN-2291/D-05/24" for a fixture; "D-05/24" for a local run, whose exact ID is already on the page once. */
export const citation = (run: Pick<RunSnapshot, "id" | "origin">, node: string): string =>
  run.origin === "local_session" ? node : `${run.id}/${node}`;
