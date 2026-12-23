/**
 * G02-S02 / G02-S17: which state a public model page is in, and the result-kind label beside its h1.
 * Pure functions with no React, so the page and the tests read the same rules.
 */
import { RESULT_KINDS } from "../m8/result-kind.ts";
import { SOURCES } from "../m8/report-builder.ts";
import type { InventoryEntry } from "./inventory.ts";

export type ModelPageState = "spec" | "nosummary" | "sample";

/** A sample entry is "sample"; a specification without a written summary is "nosummary"; otherwise "spec". */
export function modelPageState(entry: Pick<InventoryEntry, "availability">, lead: string | undefined): ModelPageState {
  if (entry.availability === "sample") return "sample";
  return lead ? "spec" : "nosummary";
}

/** Label beside the h1, in the G02-S06 vocabulary. */
export function modelResultKind(entry: Pick<InventoryEntry, "availability">): string {
  if (entry.availability === "sample") return `${RESULT_KINDS.demo_fixture.label} · synthetic sample`;
  if (entry.availability === "run" || entry.availability === "down") return RESULT_KINDS.browser_local.chipText;
  return RESULT_KINDS.research_specification.chipText;
}

/** Label for a recorded study kept for reading on a model page. */
export const HISTORICAL_STUDY_LABEL = RESULT_KINDS.historical_study.label;

export const CREDIT_ORACLE_SAMPLE_ID = "EVAL-0440";

/**
 * G02-S17: the sample evaluation can be opened when its fixture record exists ("sample"); otherwise the
 * page says it is temporarily unavailable ("down") and shows no figures. There is no evaluation service:
 * the state is read from the same fixture record the demo workspace uses.
 */
export function creditOracleSampleState(record: { exists: boolean } | null = SOURCES[CREDIT_ORACLE_SAMPLE_ID]): "sample" | "down" {
  return record?.exists === true ? "sample" : "down";
}

/** G02-S17: the chip beside the h1; while the sample is unavailable it says so instead of naming the sample. */
export function creditOracleKind(entry: Pick<InventoryEntry, "availability">, state: "sample" | "down"): string {
  return state === "down" ? CREDIT_ORACLE_COPY.down.chip : modelResultKind(entry);
}

export const CREDIT_ORACLE_COPY = {
  sample: {
    title: "A sample evaluation, not a working model",
    body: "EVAL-0440 was made on a synthetic calibration set. It is not a score for any borrower and no borrower inputs are requested. There is no confirmed price for this model.",
  },
  down: {
    chip: "Sample temporarily unavailable",
    availability: "Sample available · temporarily unavailable",
    title: "The sample evaluation is temporarily unavailable",
    body: "The page and its status are still readable. No figures from the sample are shown until it can be loaded again, and nothing else is shown in its place.",
  },
} as const;
