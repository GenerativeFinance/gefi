/** Exact numerical domain API. Shared service envelopes remain @gefi/schemas. */
export const CASH_NUMERICS_VERSION = "cashflow-1.0.0";
const MIN = -(2n ** 63n), MAX = 2n ** 63n - 1n;

export class NumericalError extends Error {
  constructor(public code: string, public field: string) { super(`${code}: ${field}`); }
}
export function checked(value: bigint, field = "amountMinor"): bigint {
  if (value < MIN || value > MAX) throw new NumericalError("AMOUNT_RANGE", field);
  return value;
}
export function amount(value: unknown, field = "amountMinor"): bigint {
  if (typeof value !== "string" || !/^(0|-?[1-9][0-9]{0,18})$(?![\s\S])/.test(value)) throw new NumericalError("INVALID_AMOUNT", field);
  return checked(BigInt(value), field);
}
function integer(value: unknown, lo: number, hi: number, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < lo || value > hi) throw new NumericalError("INVALID_INTEGER", field);
  return value;
}
function currencyCode(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Z]{3}$(?![\s\S])/.test(value)) throw new NumericalError("INVALID_CURRENCY", "currency");
  return value;
}
function day(value: unknown, field: string): Date {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$(?![\s\S])/.test(value) || value.startsWith("0000")) throw new NumericalError("INVALID_DATE", field);
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new NumericalError("INVALID_DATE", field);
  return date;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
function month(start: Date, offset: number): Date {
  const total = start.getUTCFullYear() * 12 + start.getUTCMonth() + offset;
  const year = Math.floor(total / 12);
  if (year < 1 || year > 9999) throw new NumericalError("DATE_RANGE", "horizonMonths");
  const result = new Date(0);
  result.setUTCFullYear(year, total % 12, 1);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}
export function roundEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new NumericalError("INVALID_DENOMINATOR", "denominator");
  let q = numerator / denominator, r = numerator % denominator;
  if (r < 0n) { q -= 1n; r += denominator; }
  return q + (2n * r > denominator || (2n * r === denominator && q % 2n !== 0n) ? 1n : 0n);
}
export function formatMoney(value: unknown, currency: unknown, minorDigits: unknown, displayCurrency?: string): string {
  const n = amount(value), code = currencyCode(currency), scale = integer(minorDigits, 0, 6, "minorDigits");
  if (displayCurrency !== undefined && displayCurrency !== code) throw new NumericalError("FX_REQUIRED", "displayCurrency");
  const digits = (n < 0n ? -n : n).toString().padStart(scale + 1, "0");
  const text = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return `${code} ${n < 0n ? "-" : ""}${text}`;
}
export type CashInput = {
  currency: string; minorDigits: number; startDate: string; horizonMonths: number;
  openingCashMinor: string; thresholdMinor: string; monthlyReceiptsMinor: string;
  monthlyPaymentsMinor: string; growthPpm: number; collectionDelayDays: number;
  events: Array<{ id: string; date: string; amountMinor: string; currency: string }>;
};
function fields(value: unknown, expected: string[], code: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
      || Object.keys(value).sort().join("|") !== [...expected].sort().join("|")) throw new NumericalError(code, code === "INPUT_FIELDS" ? "config" : "events");
  return value as Record<string, unknown>;
}
export function projectCash(input: unknown) {
  const config = fields(input, ["currency", "minorDigits", "startDate", "horizonMonths", "openingCashMinor", "thresholdMinor", "monthlyReceiptsMinor", "monthlyPaymentsMinor", "growthPpm", "collectionDelayDays", "events"], "INPUT_FIELDS");
  const currency = currencyCode(config.currency), minorDigits = integer(config.minorDigits, 0, 6, "minorDigits");
  const start = day(config.startDate, "startDate");
  if (start.getUTCDate() !== 1) throw new NumericalError("PERIOD_START_REQUIRED", "startDate");
  const horizon = integer(config.horizonMonths, 1, 600, "horizonMonths"), end = month(start, horizon);
  const growth = integer(config.growthPpm, -1_000_000, 1_000_000, "growthPpm"), delay = integer(config.collectionDelayDays, 0, 3660, "collectionDelayDays");
  const opening = amount(config.openingCashMinor, "openingCashMinor"), threshold = amount(config.thresholdMinor, "thresholdMinor"), baseReceipts = amount(config.monthlyReceiptsMinor, "monthlyReceiptsMinor"), payments = amount(config.monthlyPaymentsMinor, "monthlyPaymentsMinor");
  for (const [field, value] of [["openingCashMinor", opening], ["thresholdMinor", threshold], ["monthlyReceiptsMinor", baseReceipts], ["monthlyPaymentsMinor", payments]] as const) if (value < 0n) throw new NumericalError("NEGATIVE_DOMAIN", field);
  if (!Array.isArray(config.events) || config.events.length > 10_000) throw new NumericalError("EVENT_LIMIT", "events");
  const ledger = new Map<string, [bigint, bigint]>();
  function post(when: Date, value: bigint) {
    checked(value);
    const key = iso(when);
    const row: [bigint, bigint] = ledger.get(key) ?? [0n, 0n];
    const side = value >= 0n ? 0 : 1;
    row[side] = checked(row[side] + (value < 0n ? -value : value), "dailyFlowMinor");
    ledger.set(key, row);
  }
  const seen = new Set<string>();
  for (const raw of config.events) {
    const event = fields(raw, ["id", "date", "amountMinor", "currency"], "EVENT_FIELDS");
    if (typeof event.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$(?![\s\S])/.test(event.id) || seen.has(event.id)) throw new NumericalError("EVENT_ID", "events");
    seen.add(event.id);
    if (event.currency !== currency) throw new NumericalError("CURRENCY_MISMATCH", event.id);
    const when = day(event.date, event.id);
    if (when < start || when >= end) throw new NumericalError("EVENT_OUTSIDE_HORIZON", event.id);
    post(when, amount(event.amountMinor, event.id));
  }
  let receipts = baseReceipts, pending = 0n;
  for (let i = 0; i < horizon; i++) {
    const closing = new Date(month(start, i + 1).getTime() - 86_400_000);
    post(closing, -payments);
    const collection = new Date(closing.getTime() + delay * 86_400_000);
    if (collection.getUTCFullYear() > 9999) throw new NumericalError("DATE_RANGE", "collectionDelayDays");
    if (collection < end) post(collection, receipts);
    else pending = checked(pending + receipts, "pendingReceiptsMinor");
    if (i + 1 < horizon) receipts = checked(roundEven(receipts * BigInt(1_000_000 + growth), 1_000_000n), "monthlyReceiptsMinor");
  }
  let balance = opening;
  const points = [{ date: iso(start), kind: "opening", openingMinor: opening.toString(), inflowsMinor: "0", outflowsMinor: "0", closingMinor: opening.toString() }];
  for (const [date, [inflows, outflows]] of [...ledger.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const closing = checked(balance + inflows - outflows, "closingMinor");
    points.push({ date, kind: "posting", openingMinor: balance.toString(), inflowsMinor: inflows.toString(), outflowsMinor: outflows.toString(), closingMinor: closing.toString() });
    balance = closing;
  }
  function crossing(limit: bigint, inclusive: boolean) {
    const index = points.findIndex((point) => BigInt(point.closingMinor) < limit || (inclusive && BigInt(point.closingMinor) === limit));
    return index < 0 ? { status: "not_reached", date: null, pointIndex: null } : { status: "observed", date: points[index].date, pointIndex: index };
  }
  const net = checked(payments - baseReceipts, "currentNetBurnMinor");
  let periodOpening = opening;
  const periods = [];
  for (let i = 0; i < horizon; i++) {
    const a = iso(month(start, i)), b = iso(month(start, i + 1));
    const rows = points.filter(p => p.kind === "posting" && a <= p.date && p.date < b);
    const inflows = checked(rows.reduce((sum, p) => sum + BigInt(p.inflowsMinor), 0n)), outflows = checked(rows.reduce((sum, p) => sum + BigInt(p.outflowsMinor), 0n));
    const closing = checked(periodOpening + inflows - outflows, "periodClosingMinor");
    periods.push({ startDate: a, endExclusive: b, openingMinor: periodOpening.toString(), inflowsMinor: inflows.toString(), outflowsMinor: outflows.toString(), closingMinor: closing.toString() });
    periodOpening = closing;
  }
  const residual = balance - opening - points.reduce((sum, p) => sum + BigInt(p.inflowsMinor) - BigInt(p.outflowsMinor), 0n);
  return { numericsVersion: CASH_NUMERICS_VERSION, method: "deterministic_calendar_cash", currency, minorDigits, startDate: iso(start), endExclusive: iso(end), currentNetBurnMinor: net.toString(),
    staticRunway: net > 0n ? { status: "finite", numerator: opening.toString(), denominator: net.toString(), unit: "months" } : { status: "unbounded", numerator: null, denominator: null, unit: "months" },
    thresholdCrossing: crossing(threshold, false), zeroCashCrossing: crossing(0n, true), points, periods, pendingReceiptsMinor: pending.toString(), reconciliationResidualMinor: residual.toString() };
}
