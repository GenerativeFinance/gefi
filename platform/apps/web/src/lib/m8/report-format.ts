/**
 * Readable, exact formatting for the private cash report (#108).
 *
 * Amounts arrive as signed integer strings in the currency's minor unit and can exceed
 * JavaScript's safe integer range, so every calculation here uses BigInt and string slicing.
 * The preview shows the formatted value; the downloaded JSON keeps the original strings.
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "−9007199254740993", 2 → "−90,071,992,547,409.93" (for columns whose heading names the currency). */
export function formatAmount(minor: string, minorDigits: number): string {
  if (!/^-?\d+$/.test(minor)) throw new Error(`Not an integer minor-unit amount: ${minor}`);
  const value = BigInt(minor);
  const digits = (value < 0n ? -value : value).toString().padStart(minorDigits + 1, "0");
  const whole = group(minorDigits ? digits.slice(0, -minorDigits) : digits);
  const fraction = minorDigits ? "." + digits.slice(-minorDigits) : "";
  return `${value < 0n ? "−" : ""}${whole}${fraction}`;
}

/** "−9007199254740993", 2, "USD" → "USD −90,071,992,547,409.93". */
export function formatMinor(minor: string, minorDigits: number, currency: string): string {
  return `${currency} ${formatAmount(minor, minorDigits)}`;
}

/** "2027-01-01" → "Jan 2027". */
export function monthLabel(date: string): string {
  const [year, month] = date.split("-").map(Number);
  return `${MONTHS[month - 1]} ${year}`;
}

/** The last full month before an exclusive end date: "2029-01-01" → "Dec 2028". */
export function lastMonthLabel(endExclusive: string): string {
  const [year, month] = endExclusive.split("-").map(Number);
  return month === 1 ? `Dec ${year - 1}` : `${MONTHS[month - 2]} ${year}`;
}

export function periodLabel(startDate: string, endExclusive: string): string {
  return `${monthLabel(startDate)} – ${lastMonthLabel(endExclusive)}`;
}

/** Exact ratio to one decimal place, rounding half to even. */
export function ratioText(numerator: string, denominator: string): string {
  const n = BigInt(numerator) * 10n;
  const d = BigInt(denominator);
  let q = n / d;
  const r = n % d;
  if (2n * r > d || (2n * r === d && q % 2n !== 0n)) q += 1n;
  const text = q.toString().padStart(2, "0");
  return `${group(text.slice(0, -1))}.${text.slice(-1)}`;
}

type Crossing = { status: "observed"; date: string } | { status: "not_reached"; date: null };
type Runway =
  | { status: "finite"; numerator: string; denominator: string }
  | { status: "unbounded"; numerator: null; denominator: null };

export type ReportResult = {
  currency: string;
  minorDigits: number;
  startDate: string;
  endExclusive: string;
  staticRunway?: Runway;
  thresholdCrossing: Crossing;
  zeroCashCrossing: Crossing;
  periods: ReadonlyArray<{ startDate: string; endExclusive: string; closingMinor: string }>;
};

export function runwayText(runway: Runway | undefined): string {
  if (!runway) return "Not in this artifact";
  return runway.status === "finite"
    ? `${ratioText(runway.numerator, runway.denominator)} months`
    : "Not limited: current net burn is zero or negative";
}

export function growthText(growthPpm: number): string {
  return `${+(growthPpm / 10_000).toFixed(4)}% per month`;
}

/**
 * The report's financial conclusion, from the result alone. The wording follows the
 * calculator's definitions (packages/calc/src/cash-flow.ts `crossing`): the zero-cash crossing
 * is the first closing balance at or below zero; the threshold crossing is the first closing
 * balance strictly below the threshold.
 */
export function reportConclusion(result: ReportResult, thresholdMinor?: string): string {
  const money = (minor: string) => formatMinor(minor, result.minorDigits, result.currency);
  const closing = result.periods[result.periods.length - 1].closingMinor;
  const lines = [
    `Over ${periodLabel(result.startDate, result.endExclusive)}, cash closes at ${money(closing)}.`,
    result.zeroCashCrossing.status === "observed"
      ? `Cash reaches zero or below on ${result.zeroCashCrossing.date}.`
      : "Cash stays above zero for the whole period.",
  ];
  if (thresholdMinor !== undefined) {
    lines.push(
      result.thresholdCrossing.status === "observed"
        ? `It falls below the ${money(thresholdMinor)} threshold on ${result.thresholdCrossing.date}.`
        : `It stays at or above the ${money(thresholdMinor)} threshold.`,
    );
  }
  return lines.join(" ");
}

/**
 * Field categories disclosed for the local report. Both audience labels use the same
 * local content; neither implies a recipient or sharing authorization. The JSON retains
 * exact machine values; the print preview presents summaries, not identical serialization.
 */
export const REPORT_CONTENTS = [
  "Purpose, intended audience, review and sharing state, source classification",
  "Financial conclusion with closing cash, static runway, threshold and zero-cash crossings",
  "Reporting period in UTC",
  "Readable assumption summary; complete supplied assumptions in the JSON download",
  "Cash by period: opening, inflows, outflows and closing for every month",
  "Method and limitations",
  "Provenance: run, receipt, model version, scenario, manifest, artifact digest and source revision",
] as const;
