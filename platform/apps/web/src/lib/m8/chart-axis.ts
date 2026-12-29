/** Axis values and labels for the workspace charts, so each one is read against round numbers without its table. */

const STEPS = [1, 2, 2.5, 5, 10, 20];

/** Round, evenly spaced values that hold zero and every number of the data: at most five steps. */
export function axisTicks(values: readonly number[]): number[] {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const power = 10 ** Math.floor(Math.log10((hi - lo || 1) / 5));
  const step = STEPS.map((s) => s * power).find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 5)!;
  const ticks: number[] = [];
  for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step); i++) ticks.push(i * step || 0);
  return ticks;
}

/** One text per axis value, all in one style: "−1,000", "2.5%", or "−2.5M" on an axis that reaches 10,000. */
export function axisLabels(ticks: readonly number[], unit = ""): string[] {
  const notation = Math.max(...ticks.map(Math.abs)) >= 10_000 ? "compact" : "standard";
  const format = new Intl.NumberFormat("en-US", { notation, maximumSignificantDigits: 3 });
  return ticks.map((value) => `${format.format(value).replace("-", "−")}${unit}`);
}

/** Which of `count` evenly spaced points can carry a centred label of `width` px: an even step, and always the last point. */
export function labelledPoints(count: number, plot: number, width: number): number[] {
  const last = count - 1;
  const gap = plot / Math.max(last, 1);
  const every = [1, 2, 3, 6, 12].find((n) => n * gap >= width) ?? count;
  return [...Array(count).keys()].filter((i) => i === last || (i % every === 0 && (last - i) * gap >= width));
}
