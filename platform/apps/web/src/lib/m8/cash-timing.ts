// #82 / #1530: first date below zero, lowest dated balance and the producer's zero-cash date of one stored cash run.
// Everything is read from the verified result bytes in exact minor units; nothing is rounded or recalculated.
import { z } from "zod";

const minor = z.string().regex(/^-?(0|[1-9][0-9]*)$/);
const crossing = z.discriminatedUnion("status", [
  z.object({ status: z.literal("observed"), date: z.iso.date(), pointIndex: z.number().int().nonnegative() }),
  z.object({ status: z.literal("not_reached"), date: z.null(), pointIndex: z.null() }),
]);
const datedResult = z.object({
  points: z.array(z.object({ date: z.iso.date(), closingMinor: minor })).min(1),
  periods: z.array(z.object({ startDate: z.iso.date(), endExclusive: z.iso.date(), closingMinor: minor })).min(1),
});

export type DatedBalance = { date: string; closingMinor: string };
export type CashTiming =
  | { state: "unavailable"; reason: string }
  | {
      state: "read";
      startDate: string;
      endExclusive: string;
      lowest: DatedBalance;
      /** Strictly below zero. Withheld when the producer's own zero-cash date disagrees with the balances. */
      firstBelowZero: { state: "withheld"; reason: string } | { state: "read"; first: DatedBalance | null };
      /** The producer's crossing is inclusive (packages/calc cash-flow.ts): it fires at exactly zero as well as below. */
      zeroOrBelow: string | null;
      /** The first zero-or-below balance is exactly zero, and no balance on that date is below zero. */
      zeroFirst: string | null;
    };

export function cashTiming(document: unknown): CashTiming {
  const result = (document as { result?: unknown } | null)?.result;
  const parsed = datedResult.safeParse(result);
  if (!parsed.success) return { state: "unavailable", reason: "The recorded result has no usable dated balances." };
  const { points, periods } = parsed.data;
  if (points.at(-1)!.closingMinor !== periods.at(-1)!.closingMinor || points.some((point, index) => index > 1 && point.date <= points[index - 1].date))
    return { state: "unavailable", reason: "The recorded dated balances do not agree with the recorded periods." };
  const balance = (index: number): DatedBalance => ({ date: points[index].date, closingMinor: points[index].closingMinor });
  let lowest = 0;
  points.forEach((point, index) => { if (BigInt(point.closingMinor) < BigInt(points[lowest].closingMinor)) lowest = index; });
  const inclusive = points.findIndex((point) => BigInt(point.closingMinor) <= 0n);
  const strict = points.findIndex((point) => BigInt(point.closingMinor) < 0n);
  const recorded = crossing.safeParse((result as { zeroCashCrossing?: unknown }).zeroCashCrossing);
  const agrees = recorded.success && (recorded.data.status === "observed"
    ? recorded.data.pointIndex === inclusive && recorded.data.date === points[inclusive]?.date
    : inclusive === -1);
  return {
    state: "read", startDate: periods[0].startDate, endExclusive: periods.at(-1)!.endExclusive, lowest: balance(lowest),
    firstBelowZero: agrees ? { state: "read", first: strict === -1 ? null : balance(strict) }
      : { state: "withheld", reason: "The recorded zero-cash date does not agree with the recorded balances." },
    zeroOrBelow: agrees && inclusive !== -1 ? points[inclusive].date : null,
    zeroFirst: agrees && inclusive !== -1 && inclusive !== strict && points[strict]?.date !== points[inclusive].date ? points[inclusive].date : null,
  };
}
