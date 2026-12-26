// #1559 / #1550: one stored cash run beside the run that recalculated it, period by period, in exact minor units.
// Both runs are read and verified the same way. Nothing is recalculated here: the differences are subtractions of
// recorded closing balances. This is a change in inputs between two calculations. It is not new information about
// what happened, a measure of forecast accuracy, or evidence that a shortfall was avoided.
import { artifactResponse, sha256Hex, type CashPeriod, type CashRun } from "./authorized-cash.ts";
import { recordedNumericsVersion } from "./cash-reference.ts";
import { cashTiming } from "./cash-timing.ts";
import type { z } from "zod";

type ArtifactResult = z.infer<typeof artifactResponse>["result"];
export type VerifiedRunBytes =
  | { ok: true; text: string; document: Record<string, unknown>; result: ArtifactResult }
  /** integrity: the bytes are not the ones the receipt names. identity: they name another run, manifest or project. */
  | { ok: false; kind: "integrity" | "identity" };

/**
 * The digest, shape, identity and project checks every stored result passes before any figure from it is shown.
 * Bytes that are not JSON throw, as they always have; the caller treats that as an unexpected response.
 */
export async function verifyCashRunBytes(runId: string, projectId: string, record: CashRun, bytes: ArrayBuffer): Promise<VerifiedRunBytes> {
  const computed = await sha256Hex(bytes);
  const text = new TextDecoder().decode(bytes);
  const document = JSON.parse(text);
  const parsed = artifactResponse.safeParse(document);
  if (!record.receipt || computed !== record.receipt.artifact.sha256 || !parsed.success) return { ok: false, kind: "integrity" };
  if (document.runId !== runId || document.manifestId !== record.manifest.manifestId || document.scope?.projectId !== projectId) return { ok: false, kind: "identity" };
  return { ok: true, text, document, result: parsed.data.result };
}

export type ComparableRun = { runId: string; modelVersion: number; currency: string; minorDigits: number; periods: CashPeriod[]; document: unknown };
type Timing = { firstBelowZero: string; lowest: { date: string; closingMinor: string } | null; note: string };
export type CashRunComparison =
  | { state: "refused"; reason: string }
  | {
      state: "compared"; currency: string; minorDigits: number;
      rows: { startDate: string; endExclusive: string; originalMinor: string; recalculatedMinor: string; differenceMinor: string }[];
      original: Timing; recalculated: Timing;
    };

function timing(document: unknown): Timing {
  const read = cashTiming(document);
  if (read.state !== "read") return { firstBelowZero: "Unavailable", lowest: null, note: read.reason };
  const below = read.firstBelowZero;
  return {
    firstBelowZero: below.state === "withheld" ? "Unavailable" : below.first?.date ?? "None in this run",
    lowest: read.lowest, note: below.state === "withheld" ? below.reason : "",
  };
}
const threshold = (document: unknown) => {
  const value = (document as { input?: { thresholdMinor?: unknown } } | null)?.input?.thresholdMinor;
  return typeof value === "string" ? value : null;
};

/** Recalculated less original, per period. Refused, with the reason, unless both runs measure the same thing over the same periods. */
export function compareCashRuns(original: ComparableRun, recalculated: ComparableRun): CashRunComparison {
  const refuse = (reason: string): CashRunComparison => ({ state: "refused", reason });
  if (original.runId === recalculated.runId) return refuse("Both are the same run, so there is nothing to compare.");
  if (original.currency !== recalculated.currency) return refuse(`The currencies differ: ${original.currency} and ${recalculated.currency}.`);
  if (original.minorDigits !== recalculated.minorDigits) return refuse(`The number of decimal places differs: ${original.minorDigits} and ${recalculated.minorDigits}.`);
  const [first, second] = [original.periods, recalculated.periods];
  if (!first.length || !second.length) return refuse("One of the runs records no periods.");
  if (first[0].startDate !== second[0].startDate) return refuse(`The start dates differ: ${first[0].startDate} and ${second[0].startDate}.`);
  if (first.length !== second.length) return refuse(`The horizons differ: ${first.length} and ${second.length} periods.`);
  if (first.some((period, index) => period.startDate !== second[index].startDate || period.endExclusive !== second[index].endExclusive))
    return refuse("The period boundaries differ.");
  const [left, right] = [threshold(original.document), threshold(recalculated.document)];
  if (left === null || right === null) return refuse("One of the runs does not record its cash threshold.");
  if (left !== right) return refuse("The cash thresholds differ, so the two runs do not answer the same question.");
  const [was, now] = [recordedNumericsVersion(original.document), recordedNumericsVersion(recalculated.document)];
  if (!was || !now) return refuse("One of the runs does not name its calculation version.");
  if (was !== now) return refuse(`The calculation versions differ: ${was} and ${now}.`);
  return {
    state: "compared", currency: original.currency, minorDigits: original.minorDigits,
    rows: first.map((period, index) => ({
      startDate: period.startDate, endExclusive: period.endExclusive, originalMinor: period.closingMinor, recalculatedMinor: second[index].closingMinor,
      differenceMinor: (BigInt(second[index].closingMinor) - BigInt(period.closingMinor)).toString(),
    })),
    original: timing(original.document), recalculated: timing(recalculated.document),
  };
}
