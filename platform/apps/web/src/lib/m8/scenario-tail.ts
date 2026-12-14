import { ranked, type PairOutput } from "./scenario-controlled-comparison";

/**
 * #99 tail view over one recorded 40-path synthetic population. Values are exact integer minor
 * units from the recorded paths; nothing is resampled, smoothed or extrapolated.
 */
export type TailPath = { path: number; closingMinor: bigint };
export type ClosingTail = {
  month: string;
  paths: number;
  sorted: TailPath[];
  lowest: TailPath[];
  highest: TailPath[];
  p5: bigint;
  p50: bigint;
  p95: bigint;
  beyondP5: TailPath[];
  beyondP95: TailPath[];
  atOrBelowZero: number;
  range: bigint;
};

const byValueThenPath = (a: TailPath, b: TailPath) =>
  a.closingMinor < b.closingMinor ? -1 : a.closingMinor > b.closingMinor ? 1 : a.path - b.path;

/** Closing cash in one horizon month (default: the last) across every recorded path. */
export function closingTail(output: PairOutput, monthIndex = output.horizonMonths.length - 1, count = 3): ClosingTail {
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex >= output.horizonMonths.length) throw new Error("Horizon month is outside the recorded output.");
  if (!output.paths.length) throw new Error("No recorded paths.");
  const sorted = output.paths.map((path, i) => ({ path: i + 1, closingMinor: BigInt(path.closingCashMinor[monthIndex]) })).sort(byValueThenPath);
  const values = sorted.map(item => item.closingMinor);
  const p5 = ranked(values, .05), p95 = ranked(values, .95);
  return {
    month: output.horizonMonths[monthIndex],
    paths: sorted.length,
    sorted,
    lowest: sorted.slice(0, count),
    highest: sorted.slice(-count).reverse(),
    p5,
    p50: ranked(values, .5),
    p95,
    beyondP5: sorted.filter(item => item.closingMinor < p5),
    beyondP95: sorted.filter(item => item.closingMinor > p95).reverse(),
    atOrBelowZero: sorted.filter(item => item.closingMinor <= 0n).length,
    range: values[values.length - 1] - values[0],
  };
}
