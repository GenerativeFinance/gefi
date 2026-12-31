// #2267: what a reader can check about one stored GF-M38 run without an assistant. Every figure is copied from the result
// that `reopenRunway` has already verified, with its date, its unit and where it comes from. Nothing is generated or estimated.
import { z } from "zod";
import { formatMinor } from "./authorized-cash";
import { inputOrigin, readRunRecord } from "./run-record";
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

const minor = z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/), day = z.iso.date();
const storedInput = z.object({
  cash: z.object({ currency: z.string(), minorDigits: z.number().int(), startDate: day, horizonMonths: z.number().int(), openingCashMinor: minor, thresholdMinor: minor,
    monthlyReceiptsMinor: minor, monthlyPaymentsMinor: minor, growthPpm: z.number().int(), collectionDelayDays: z.number().int(),
    events: z.array(z.object({ id: z.string(), date: day, amountMinor: minor, currency: z.string() })) }),
  hires: z.array(z.object({ id: z.string(), startDate: day, endExclusive: day.nullable(), monthlyCostMinor: minor })),
  funding: z.array(z.object({ id: z.string(), date: day, amountMinor: minor })),
  fundingScenarioId: z.string(), sourceObservedOn: day, maxAgeDays: z.number().int(), stalePolicy: z.enum(["block", "allow_with_warning"]),
});
export type InputRow = { label: string; value: string };
export type RunInputs = { kind: "ok"; rows: InputRow[]; dated: InputRow[]; left: number } | { kind: "mismatch" };
/** A request may hold thousands of dated payments. The page shows this many and says how many it leaves out. */
export const DATED_ROWS = 50;

/** The inputs stored with a run, only when they belong to this result: each value that both records hold must be the same. */
export function runInputs({ output }: RunwayResult, stored: unknown): RunInputs {
  const parsed = storedInput.safeParse(stored), p = output.projection;
  if (!parsed.success) return { kind: "mismatch" };
  const input = parsed.data, { cash } = input, freshness = output.dataFreshness;
  const burn = (BigInt(cash.monthlyPaymentsMinor) - BigInt(cash.monthlyReceiptsMinor)).toString();
  if (cash.currency !== p.currency || cash.minorDigits !== p.minorDigits || cash.startDate !== p.startDate || cash.horizonMonths !== p.periods.length ||
    cash.openingCashMinor !== p.points[0]!.closingMinor || burn !== p.currentNetBurnMinor || cash.events.some((event) => event.currency !== p.currency) ||
    input.fundingScenarioId !== output.fundingScenarioId || input.sourceObservedOn !== freshness.sourceObservedOn || input.maxAgeDays !== freshness.maxAgeDays) return { kind: "mismatch" };
  const money = (value: string) => formatMinor(value, cash.minorDigits, cash.currency);
  const dated = [
    ...cash.events.map((row) => ({ label: `Dated payment or receipt ${row.id}`, value: `${money(row.amountMinor)} on ${row.date}` })),
    ...input.hires.map((row) => ({ label: `Hire ${row.id}`, value: `${money(row.monthlyCostMinor)} a month from ${row.startDate}${row.endExclusive ? ` until ${row.endExclusive} (end excluded)` : ""}` })),
    ...input.funding.map((row) => ({ label: `Funding ${row.id}`, value: `${money(row.amountMinor)} on ${row.date}` })),
  ];
  return { kind: "ok", left: Math.max(0, dated.length - DATED_ROWS), dated: dated.slice(0, DATED_ROWS), rows: [
    { label: "Opening cash", value: money(cash.openingCashMinor) },
    { label: "Receipts per month at the start", value: money(cash.monthlyReceiptsMinor) },
    { label: "Payments per month", value: money(cash.monthlyPaymentsMinor) },
    { label: "Growth of receipts per month", value: `${formatMinor(String(cash.growthPpm), 4, "%").replace(/\.?0+ %$/, " %")}` },
    { label: "Days until receipts are collected", value: String(cash.collectionDelayDays) },
    { label: "Cash threshold", value: money(cash.thresholdMinor) },
    { label: "Funding plan", value: input.fundingScenarioId },
    { label: "Source data observed on", value: `${input.sourceObservedOn}, at most ${input.maxAgeDays} days before the start` },
    { label: "When the source data is too old", value: input.stalePolicy === "block" ? "Refuse the run" : "Run with a warning" },
  ] };
}

/** Reads the inputs of the shown result again under the reader's current access. Throws a stable reason instead of showing part of them. */
export async function readRunInputs(result: RunwayResult, signal: AbortSignal): Promise<RunInputs & { origin?: string } | { kind: "none" }> {
  const { receipt } = result, state = await readRunRecord({ projectId: receipt.scope.projectId, runId: receipt.runId }, signal);
  if (state.kind !== "record") throw new Error(state.kind);
  const { run } = state;
  if (run.manifestId !== receipt.manifestId || run.modelVersionId !== receipt.modelVersionId) return { kind: "mismatch" };
  return run.input === null ? { kind: "none" } : { ...runInputs(result, run.input), origin: inputOrigin(run) };
}
