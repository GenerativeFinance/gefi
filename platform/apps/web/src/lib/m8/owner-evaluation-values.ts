type RecordedCriterion = { expected?: unknown; actual?: unknown };
export type RecordedValueRow = { label: string; expected: string; observed: string };

const integer = (v: unknown): v is string => typeof v === "string" && /^(0|-?[1-9]\d*)$/.test(v);
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};

/** Presentation only: keep integer minor units exact, including amounts beyond Number's safe range. */
export function recordedMoney(value: unknown, unit: string): string | null {
  const currency = /^(USD|EUR) minor units$/.exec(unit)?.[1];
  return currency ? formatRecordedMinor(value, currency, 2) : null;
}

export function formatRecordedMinor(value: unknown, currency: string, minorDigits: number): string | null {
  if (!integer(value) || !/^[A-Z]{3}$/.test(currency) || !Number.isInteger(minorDigits) || minorDigits < 0 || minorDigits > 6) return null;
  const amount = BigInt(value), magnitude = amount < 0n ? -amount : amount;
  const scale = 10n ** BigInt(minorDigits);
  const whole = (magnitude / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = minorDigits ? "." + (magnitude % scale).toString().padStart(minorDigits, "0") : "";
  return `${amount < 0n ? "−" : ""}${whole}${fraction} ${currency} (${value} minor units)`;
}

const missing = (value: unknown) => value === undefined ? "Not recorded" : value === null ? "None recorded" : null;
const money = (value: unknown, unit: string) => missing(value) ?? recordedMoney(value, unit) ?? "Unsupported amount or unit; inspect the raw values";
function date(value: unknown): string {
  if (value === null) return "Not reached within the modeled horizon";
  if (missing(value)) return missing(value)!;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Unsupported date; inspect the raw values";
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value + " (UTC)" : "Unsupported date; inspect the raw values";
}
function staticRunway(value: unknown): string {
  if (value === "finite") return "Finite under the recorded static-burn definition";
  if (value === "unbounded") return "Unbounded under the recorded static-burn definition";
  return missing(value) ?? "Unsupported state; inspect the raw values";
}
function exactUnits(value: unknown): string {
  return missing(value) ?? (integer(value) ? value + " units" : "Unsupported units; inspect the raw values");
}
export function recordedMultiple(value: unknown): string {
  if (missing(value)) return missing(value)!;
  const ratio = record(value);
  if (!integer(ratio.numerator) || !integer(ratio.denominator)) return "Unsupported ratio; inspect the raw values";
  if (ratio.denominator === "0") return "Undefined: recorded denominator is zero";
  if (BigInt(ratio.denominator) < 0n) return "Unsupported ratio; inspect the raw values";
  return `${ratio.numerator}/${ratio.denominator} exact multiple`;
}

/** Read only documented fields; never derive a missing balance, date, currency or match decision. */
export function readableReferenceValues(id: string, item: RecordedCriterion, unit: string): RecordedValueRow[] | null {
  const expected = item.expected, observed = item.actual;
  if (expected === undefined && observed === undefined) return null;
  const row = (label: string, a: unknown, b: unknown, format: (v: unknown) => string): RecordedValueRow =>
    ({ label, expected: format(a), observed: format(b) });
  const cash = (v: unknown) => money(v, unit);
  if (id === "period-balances") {
    if (!Array.isArray(expected) && !Array.isArray(observed)) return null;
    const a = Array.isArray(expected) ? expected : [], b = Array.isArray(observed) ? observed : [];
    return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => row(`Recorded period ${i + 1}`, a[i], b[i], cash));
  }
  if (id === "pending-receipt-balance") return [row("Receipts scheduled beyond the modeled horizon", expected, observed, cash)];
  const a = record(expected), b = record(observed);
  if (id === "cash-crossing-and-runway-tags") return [
    row("First date strictly below the configured threshold", a.thresholdDate, b.thresholdDate, date),
    row("First date at or below zero cash", a.zeroDate, b.zeroDate, date),
    row("Static runway state", a.staticStatus, b.staticStatus, staticRunway),
  ];
  if (id === "exact-cash-and-nav") return [
    row("Fund cash", a.fundCashMinor, b.fundCashMinor, cash),
    row("Holding net asset value", a.holdingNavMinor, b.holdingNavMinor, cash),
    row("Fund net asset value", a.fundNavMinor, b.fundNavMinor, cash),
  ];
  if (id === "position-units-and-rational-multiples") {
    const ap = Array.isArray(a.positions) ? a.positions : [], bp = Array.isArray(b.positions) ? b.positions : [];
    const rows: RecordedValueRow[] = [];
    for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
      const av = record(ap[i]), bv = record(bp[i]), am = record(av.metrics), bm = record(bv.metrics);
      rows.push(row(`Recorded position ${i + 1} · units`, av.units, bv.units, exactUnits));
      for (const key of ["dpi", "tvpi"]) if (key in am || key in bm)
        rows.push(row(`Recorded position ${i + 1} · ${key.toUpperCase()}`, am[key], bm[key], recordedMultiple));
      if ("distributedMinor" in av || "distributedMinor" in bv) rows.push(row(
        `Recorded position ${i + 1} · distributions`, av.distributedMinor, bv.distributedMinor,
        v => missing(v) ?? (integer(v) ? `${v} minor units · currency not declared by this criterion` : "Unsupported amount; inspect the raw values"),
      ));
    }
    const af = record(a.fundMetrics), bf = record(b.fundMetrics);
    for (const key of ["dpi", "tvpi"]) if (key in af || key in bf)
      rows.push(row(`Fund ${key.toUpperCase()}`, af[key], bf[key], recordedMultiple));
    return rows.length ? rows : null;
  }
  return null;
}
