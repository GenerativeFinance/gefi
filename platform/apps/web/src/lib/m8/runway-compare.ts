// #82: two stored runway runs side by side. Both results were already verified by reopenRunway; nothing is estimated here.
import { formatMinor } from "./authorized-cash";
import { NO_NET_BURN } from "./runway-outcome-text";
import type { RunwayResult } from "./runway-run";

export type ComparisonRow = { label: string; open: string; other: string; difference: string };
export type RunwayComparison = { kind: "mismatch"; reasons: string[] } | { kind: "ok"; rows: ComparisonRow[]; summary: string };
type Projection = RunwayResult["output"]["projection"];

export function staticRunwayText(value: Projection["staticRunway"]) {
  return value.status === "unbounded" ? NO_NET_BURN : `${value.numerator} / ${value.denominator} months`;
}
export const crossingText = (value: Projection["zeroCashCrossing"]) =>
  value.status === "observed" ? value.date : "Not reached within the horizon";

function dateDifference(open: Projection["zeroCashCrossing"], other: Projection["zeroCashCrossing"]) {
  if (open.status !== "observed" && other.status !== "observed") return "Same";
  if (open.status !== "observed") return "Reached only in the compared run";
  if (other.status !== "observed") return "Reached only in the open run";
  const days = (Date.parse(open.date) - Date.parse(other.date)) / 86_400_000;
  if (days === 0) return "Same";
  return `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ${days > 0 ? "later" : "earlier"} in the open run`;
}

function sameRunway(a: Projection["staticRunway"], b: Projection["staticRunway"]) {
  if (a.status === "unbounded" || b.status === "unbounded") return a.status === b.status;
  return BigInt(a.numerator) * BigInt(b.denominator) === BigInt(b.numerator) * BigInt(a.denominator);
}

/** Differences are "open run minus compared run", in exact minor units. */
export function compareRunways(open: RunwayResult, other: RunwayResult): RunwayComparison {
  const a = open.output.projection, b = other.output.projection;
  const reasons: string[] = [];
  if (a.currency !== b.currency) reasons.push(`The runs use different currencies (${a.currency} and ${b.currency}).`);
  if (a.minorDigits !== b.minorDigits) reasons.push("The runs record amounts with a different number of decimal places.");
  if (a.startDate !== b.startDate) reasons.push(`The runs start on different dates (${a.startDate} and ${b.startDate}).`);
  if (a.endExclusive !== b.endExclusive || a.periods.length !== b.periods.length)
    reasons.push(`The runs cover different periods (ending before ${a.endExclusive} and ${b.endExclusive}).`);
  if (reasons.length) return { kind: "mismatch", reasons };

  const money = (value: string) => formatMinor(value, a.minorDigits, a.currency);
  const closingA = a.periods[a.periods.length - 1].closingMinor, closingB = b.periods[b.periods.length - 1].closingMinor;
  const difference = BigInt(closingA) - BigInt(closingB);
  const size = money((difference < 0n ? -difference : difference).toString());
  const zero = dateDifference(a.zeroCashCrossing, b.zeroCashCrossing);
  const warnings = (value: RunwayResult) => value.output.warnings.length ? value.output.warnings.map(runwayWarningText).join(" ") : "None reported";
  const rows: ComparisonRow[] = [
    { label: "Closing cash, last month", open: money(closingA), other: money(closingB),
      difference: difference === 0n ? "Same" : `${size} ${difference > 0n ? "higher" : "lower"} in the open run` },
    { label: "First zero cash or below", open: crossingText(a.zeroCashCrossing), other: crossingText(b.zeroCashCrossing), difference: zero },
    { label: "First threshold crossing", open: crossingText(a.thresholdCrossing), other: crossingText(b.thresholdCrossing),
      difference: dateDifference(a.thresholdCrossing, b.thresholdCrossing) },
    { label: "Static runway", open: staticRunwayText(a.staticRunway), other: staticRunwayText(b.staticRunway),
      difference: sameRunway(a.staticRunway, b.staticRunway) ? "Same" : "Different" },
    { label: "Stored warnings", open: warnings(open), other: warnings(other), difference: warnings(open) === warnings(other) ? "Same" : "Different" },
  ];
  const cash = difference === 0n ? `Both runs close with ${money(closingA)}.`
    : `The open run closes with ${size} ${difference > 0n ? "more" : "less"} cash than the compared run.`;
  const first = a.zeroCashCrossing.status === "observed" || b.zeroCashCrossing.status === "observed"
    ? `First zero cash or below: ${crossingText(a.zeroCashCrossing)} in the open run, ${crossingText(b.zeroCashCrossing)} in the compared run.`
    : "Neither run reaches zero cash within the horizon.";
  return { kind: "ok", rows, summary: `${cash} ${first}` };
}

/** Plain wording for the warning codes the runway engine stores; any other code is shown exactly as it was recorded. */
export function runwayWarningText(code: string) {
  return code === "stale_source_observation"
    ? "The source data was older than the age limit set for this run."
    : `The model reported: ${code}`;
}

type HrefChange = Partial<Record<"runwayReceipt" | "compareReceipt" | "model" | "scenario" | "run" | "after", string | null>>;

/** Keeps the page's known parameters, drops anything else, and applies the named changes (null removes one). */
export function runwayHref(pathname: string, current: string, change: HrefChange) {
  const from = new URLSearchParams(current), query = new URLSearchParams();
  for (const name of ["project", "version", "history", "model", "scenario", "run", "after", "runwayReceipt", "compareReceipt"]) {
    const value = name in change ? change[name as keyof HrefChange] : from.get(name);
    if (value) query.set(name, value);
  }
  return `${pathname}?${query}`;
}
