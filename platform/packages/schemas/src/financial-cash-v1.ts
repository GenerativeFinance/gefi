import { z } from "zod";
import { Int64Schema } from "./service-contracts";
import { Digest, Id, Revision, Scope, authorize, digest, type Admission } from "./domain/common";

export const CASHFLOW_NUMERICS = "cashflow-1.0.0" as const;
export const CashMinorV1 = Int64Schema;
const nonnegative = CashMinorV1.refine((v) => Int64Schema.safeParse(v).success && BigInt(v) >= 0n, "nonnegative minor units required");
const positive = CashMinorV1.refine((v) => Int64Schema.safeParse(v).success && BigInt(v) > 0n, "positive minor units required");
const currency = z.string().regex(/^[A-Z]{3}$/);
const date = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/).refine((value) => {
  const parsed = new Date(value + "T00:00:00Z");
  return !value.startsWith("0000") && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "real Gregorian date required");
const calendarEnd = (start: string, months: number) => {
  const end = new Date(start + "T00:00:00Z"); end.setUTCMonth(end.getUTCMonth() + months);
  return end.getUTCFullYear() <= 9999 ? end.toISOString().slice(0, 10) : null;
};
export const CashInputV1 = z.object({
  currency, minorDigits: z.number().int().min(0).max(6), startDate: date, horizonMonths: z.number().int().min(1).max(600),
  openingCashMinor: nonnegative, thresholdMinor: nonnegative, monthlyReceiptsMinor: nonnegative, monthlyPaymentsMinor: nonnegative,
  growthPpm: z.number().int().min(-1_000_000).max(1_000_000), collectionDelayDays: z.number().int().min(0).max(3660),
  events: z.array(z.object({ id: Id, date, amountMinor: CashMinorV1, currency }).strict()).max(10000),
}).strict().superRefine((input, ctx) => {
  const end = calendarEnd(input.startDate, input.horizonMonths);
  if (!input.startDate.endsWith("-01") || !end) ctx.addIssue({ code: "custom", message: "complete calendar-month horizon required" });
  if (new Set(input.events.map((e) => e.id)).size !== input.events.length || input.events.some((e) => e.currency !== input.currency || e.date < input.startDate || !end || e.date >= end)) ctx.addIssue({ code: "custom", message: "event identity/currency/horizon mismatch" });
});
const flow = { openingMinor: CashMinorV1, inflowsMinor: nonnegative, outflowsMinor: nonnegative, closingMinor: CashMinorV1 };
const crossing = z.discriminatedUnion("status", [
  z.object({ status: z.literal("observed"), date, pointIndex: z.number().int().nonnegative() }).strict(),
  z.object({ status: z.literal("not_reached"), date: z.null(), pointIndex: z.null() }).strict(),
]);
export const CashResultV1 = z.object({
  numericsVersion: z.literal(CASHFLOW_NUMERICS), method: z.literal("deterministic_calendar_cash"), currency,
  minorDigits: z.number().int().min(0).max(6), startDate: date, endExclusive: date, currentNetBurnMinor: CashMinorV1,
  staticRunway: z.discriminatedUnion("status", [z.object({ status: z.literal("finite"), numerator: nonnegative, denominator: positive, unit: z.literal("months") }).strict(),
    z.object({ status: z.literal("unbounded"), numerator: z.null(), denominator: z.null(), unit: z.literal("months") }).strict()]),
  thresholdCrossing: crossing, zeroCashCrossing: crossing,
  points: z.array(z.object({ date, kind: z.enum(["opening", "posting"]), ...flow }).strict()).min(1).max(12000),
  periods: z.array(z.object({ startDate: date, endExclusive: date, ...flow }).strict()).min(1).max(600),
  pendingReceiptsMinor: nonnegative, reconciliationResidualMinor: CashMinorV1,
}).strict().superRefine((result, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  if (result.points[0].kind !== "opening" || result.points[0].date !== result.startDate || result.periods[0].startDate !== result.startDate || result.periods.at(-1)!.endExclusive !== result.endExclusive) reject("opening/calendar identity mismatch");
  for (let i = 1; i < result.points.length; i++) if (result.points[i].kind !== "posting" || result.points[i].date < result.startDate || result.points[i].date >= result.endExclusive || (i > 1 && result.points[i].date <= result.points[i - 1].date)) reject("posting order/horizon mismatch");
  for (let i = 0; i < result.periods.length; i++) if (result.periods[i].endExclusive !== calendarEnd(result.periods[i].startDate, 1) || (i > 0 && result.periods[i].startDate !== result.periods[i - 1].endExclusive)) reject("period continuity mismatch");
  for (const value of [result.thresholdCrossing, result.zeroCashCrossing]) if (value.status === "observed" && (!result.points[value.pointIndex] || result.points[value.pointIndex].date !== value.date)) reject("crossing point identity mismatch");
});
export const CashFlowArtifactV1 = z.object({ schemaVersion: z.literal("gefi.financial-result.v1"), scope: Scope, runId: Id, attemptId: Id, manifestId: Digest,
  sourceRevision: Revision, engineDigest: Digest, environmentDigest: Digest, input: CashInputV1, result: CashResultV1,
}).strict().superRefine((artifact, ctx) => {
  const { input, result } = artifact;
  if (input.currency !== result.currency || input.minorDigits !== result.minorDigits || input.startDate !== result.startDate || calendarEnd(input.startDate, input.horizonMonths) !== result.endExclusive || input.horizonMonths !== result.periods.length || input.openingCashMinor !== result.points[0].openingMinor) ctx.addIssue({ code: "custom", message: "financial input/result context mismatch" });
});
export type CashFlowArtifactV1 = z.infer<typeof CashFlowArtifactV1>;
export async function admitCashFlowArtifactV1(input: unknown, context: Admission, trusted: { manifestId: string; engineDigest: string; sourceRevision: string; environmentDigest: string; inputDigest: string }) {
  const artifact = CashFlowArtifactV1.parse(input); authorize(context, artifact.scope, "runs:write");
  if (artifact.manifestId !== trusted.manifestId || artifact.engineDigest !== trusted.engineDigest || artifact.sourceRevision !== trusted.sourceRevision || artifact.environmentDigest !== trusted.environmentDigest || await digest("cash-input-v1", artifact.input) !== trusted.inputDigest) throw new Error("financial_artifact_binding_mismatch");
  return artifact;
}
