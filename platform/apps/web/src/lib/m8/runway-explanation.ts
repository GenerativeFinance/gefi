// #2267: what a reader can check about one stored GF-M38 run without an assistant. Every figure is copied from the result
// that `reopenRunway` has already verified, with its date, its unit and where it comes from. Nothing is generated or estimated.
import { formatMinor } from "./authorized-cash";
import { crossingText, staticRunwayText } from "./runway-compare";
import type { RunwayResult } from "./runway-run";

export type FigureKind = "Supplied" | "Calculated" | "Projected";
export const FIGURE_KINDS: Readonly<Record<FigureKind, string>> = {
  Supplied: "entered with the request",
  Calculated: "worked out from supplied amounts",
  Projected: "a dated projection, not something that has happened",
};
export type ExplainedFigure = { id: string; label: string; value: string; kind: FigureKind; when: string };

/** Complete months only, with the exact stored fraction beside them: most fractions have no finite decimal. */
function monthsText(value: RunwayResult["output"]["projection"]["staticRunway"]) {
  if (value.status === "unbounded") return staticRunwayText(value);
  const months = BigInt(value.numerator) / BigInt(value.denominator);
  return `${months} complete month${months === 1n ? "" : "s"} (exactly ${value.numerator} / ${value.denominator})`;
}

export function explainedFigures({ output }: RunwayResult): ExplainedFigure[] {
  const p = output.projection, first = p.periods[0]!, last = p.periods.at(-1)!;
  const money = (minor: string) => formatMinor(minor, p.minorDigits, p.currency);
  const span = (start: string, end: string) => `${start} to ${end} (end excluded)`, horizon = span(p.startDate, p.endExclusive);
  const hiring = output.hiringCostByPeriodMinor.reduce((sum, minor) => sum + BigInt(minor), 0n).toString();
  return [
    { id: "opening-cash", label: "Opening cash", value: money(p.points[0]!.closingMinor), kind: "Supplied", when: `On ${p.startDate}` },
    { id: "net-burn", label: "Net burn per month, before growth, hiring and funding", value: money(p.currentNetBurnMinor), kind: "Calculated", when: span(first.startDate, first.endExclusive) },
    { id: "static-runway", label: "Runway at that net burn", value: monthsText(p.staticRunway), kind: "Calculated", when: `From ${p.startDate}` },
    { id: "hiring-cost", label: "Planned hiring cost, all months", value: money(hiring), kind: "Projected", when: horizon },
    { id: "closing-cash", label: "Closing cash, last month", value: money(last.closingMinor), kind: "Projected", when: span(last.startDate, last.endExclusive) },
    { id: "zero-cash", label: "First day with zero cash or below", value: crossingText(p.zeroCashCrossing), kind: "Projected", when: horizon },
  ];
}

/** The limits that the declaration of `runway-1.0.0` records, in the same words. The test compares them with that file. */
export const RUNWAY_LIMITS = [
  "Supplied timestamps and amounts do not establish bank, payroll or external source truth.",
] as const;

/** What stands behind an explanation today. `model-assistant.ts` holds the number of approvals; the test fails here when it is not zero. */
export const EXPLANATION_STATES = [
  { id: "calculation", name: "Stored calculation", state: "Shown here", text: "Read again from the service with your current access. Its contents match the receipt." },
  { id: "rehearsal", name: "Rehearsal with made-up data", state: "Not shown here", text: "A rehearsal never uses a project's own results, and its text is never shown beside them." },
  { id: "ai", name: "AI explanation", state: "Unavailable", text: "No AI model is approved, so there is nothing to ask and nothing is sent. The calculation does not depend on it." },
  { id: "draft", name: "Reviewed draft", state: "None", text: "A draft could only appear after an AI model is approved, and a person would have to review it first." },
] as const;
