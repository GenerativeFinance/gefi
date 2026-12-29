import { createHash } from "node:crypto";
import { canonical } from "@gefi/schemas/domain/common";

/**
 * The six-input runway example (demo engine "example-runway-1").
 *
 * This is the public calculator's demo arithmetic, kept here so a server can recompute a
 * result from the six inputs instead of trusting one sent by a browser. It follows
 * runCashFlow and runwayMonths in apps/web/src/lib/m8/fixtures.ts operation for operation:
 * 24 months, binary floating point, no rounding inside the calculation.
 *
 * It is an illustration on synthetic data. It is not the GF-M38 runway slice (./runway.ts),
 * carries no model evidence and must not be labelled with that model's version.
 */
export const EXAMPLE_RUNWAY_ENGINE = "example-runway-1" as const;
export const EXAMPLE_RUNWAY_HORIZON_MONTHS = 24; // Jan 2027 to Dec 2028
export const EXAMPLE_RUNWAY_DATA_NOTICE = "Synthetic data only. Do not enter real company figures.";

/** A-01 opening cash (USD), A-02 first-month revenue (USD/month), A-03 revenue growth (fraction per month),
 * A-04 gross margin (fraction of revenue), A-05 first-month operating expenses (USD/month),
 * A-06 expense growth (fraction per month). Rates are fractions: 0.06 is 6%. */
export const EXAMPLE_RUNWAY_INPUT_KEYS = ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06"] as const;
export type ExampleRunwayInputKey = (typeof EXAMPLE_RUNWAY_INPUT_KEYS)[number];
export type ExampleRunwayInputs = Readonly<Record<ExampleRunwayInputKey, number>>;

/** The same limits the calculator form applies (apps/web/src/lib/m8/model-workspace.ts, parseInputs). */
export const EXAMPLE_RUNWAY_MAX_USD = 1e12;
/** No calculated figure may exceed this, so every figure is a safe integer in cents. */
export const EXAMPLE_RUNWAY_MAX_FIGURE = Number.MAX_SAFE_INTEGER / 100;

export type ExampleRunwayErrorCode =
  | "inputs_not_an_object"
  | "unknown_input"
  | "missing_input"
  | "non_numeric_input"
  | "input_out_of_range"
  | "calculation_out_of_range";

export class ExampleRunwayInputError extends Error {
  constructor(readonly code: ExampleRunwayErrorCode, readonly key: string) {
    super(`${code}: ${key}`);
    this.name = "ExampleRunwayInputError";
  }
}

export type ExampleRunwayPeriod = {
  month: number; // 1 = Jan 2027
  label: string;
  revenue: number;
  grossProfit: number;
  opex: number;
  netCashFlow: number;
  cash: number; // month-end balance, unrounded
};

export type ExampleRunwaySummary = {
  horizonMonths: number;
  /** Full months before the first month-end below zero; null means none inside the horizon ("24+"). */
  runwayMonths: number | null;
  firstNegativeMonth: number | null;
  firstNegativeLabel: string | null;
  closingLabel: string;
  /** Month-end cash of the last month, unrounded. Round only at display. */
  closingCash: number;
  /** Closing cash equals opening cash plus the sum of net cash flow, within half a dollar. */
  reconciles: boolean;
};

export type ExampleRunwayResult = {
  engine: typeof EXAMPLE_RUNWAY_ENGINE;
  inputs: ExampleRunwayInputs;
  periods: ExampleRunwayPeriod[];
  summary: ExampleRunwaySummary;
  /** SHA-256 over the engine name and the six inputs in canonical JSON. */
  inputDigest: string;
  /** SHA-256 over the engine name, the input digest and every calculated figure in whole cents. */
  resultDigest: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function exampleRunwayPeriodLabel(month: number): string {
  return `${MONTHS[(month - 1) % 12]} ${2027 + Math.floor((month - 1) / 12)}`;
}

/**
 * Accepts exactly the six keys, each a finite number inside its range. Anything else is refused:
 * no default is substituted, no text is coerced and no extra field is carried along.
 */
export function parseExampleRunwayInputs(value: unknown): ExampleRunwayInputs {
  if (typeof value !== "object" || value === null || Array.isArray(value)
    || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new ExampleRunwayInputError("inputs_not_an_object", "inputs");
  }
  const known: readonly string[] = EXAMPLE_RUNWAY_INPUT_KEYS;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !known.includes(key)) throw new ExampleRunwayInputError("unknown_input", String(key));
  }
  const out = {} as Record<ExampleRunwayInputKey, number>;
  for (const key of EXAMPLE_RUNWAY_INPUT_KEYS) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) throw new ExampleRunwayInputError("missing_input", key);
    const n: unknown = descriptor.value;
    if (typeof n !== "number" || !Number.isFinite(n)) throw new ExampleRunwayInputError("non_numeric_input", key);
    const usd = key === "A-01" || key === "A-02" || key === "A-05";
    const ok = usd ? n >= 0 && n <= EXAMPLE_RUNWAY_MAX_USD
      : key === "A-04" ? n >= 0 && n <= 1
      : n > -1 && n <= 1;
    if (!ok) throw new ExampleRunwayInputError("input_out_of_range", key);
    out[key] = n === 0 ? 0 : n; // negative zero is read as zero
  }
  return Object.freeze(out);
}

const sha256 = (domain: string, value: unknown) =>
  createHash("sha256").update(`gefi/calc/${EXAMPLE_RUNWAY_ENGINE}/${domain}\0${canonical(value)}`, "utf8").digest("hex");

/**
 * Whole cents, for the digest only. Half a cent rounds toward positive infinity (Math.round).
 * The digest is defined by this engine's binary arithmetic: where a figure is exactly half a cent
 * in decimal, the binary result decides the cent. Compare digests only between runs of this engine.
 */
const cents = (usd: number) => {
  const minor = Math.round(usd * 100);
  return minor === 0 ? 0 : minor;
};

/** The digest of the six inputs. Key order in the caller's object does not change it. */
export function exampleRunwayInputDigest(inputs: unknown): string {
  return sha256("inputs", { engine: EXAMPLE_RUNWAY_ENGINE, inputs: { ...parseExampleRunwayInputs(inputs) } });
}

/**
 * Recomputes the example from the six inputs. Deterministic: no clock, no random id.
 * Throws ExampleRunwayInputError instead of returning a partial or substituted result.
 */
export function exampleRunway(value: unknown): ExampleRunwayResult {
  const inputs = parseExampleRunwayInputs(value);
  const periods: ExampleRunwayPeriod[] = [];
  let cash = inputs["A-01"];
  for (let m = 1; m <= EXAMPLE_RUNWAY_HORIZON_MONTHS; m++) {
    const revenue = inputs["A-02"] * (1 + inputs["A-03"]) ** (m - 1);
    const grossProfit = revenue * inputs["A-04"];
    const opex = inputs["A-05"] * (1 + inputs["A-06"]) ** (m - 1);
    const netCashFlow = grossProfit - opex;
    cash += netCashFlow;
    for (const [name, figure] of Object.entries({ revenue, grossProfit, opex, netCashFlow, cash })) {
      if (!Number.isFinite(figure) || Math.abs(figure) > EXAMPLE_RUNWAY_MAX_FIGURE) {
        throw new ExampleRunwayInputError("calculation_out_of_range", `${name}/${m}`);
      }
    }
    periods.push({ month: m, label: exampleRunwayPeriodLabel(m), revenue, grossProfit, opex, netCashFlow, cash });
  }
  const firstNegative = periods.find((p) => p.cash < 0) ?? null;
  const last = periods[periods.length - 1];
  const netSum = periods.reduce((sum, p) => sum + p.netCashFlow, 0);
  const summary: ExampleRunwaySummary = {
    horizonMonths: EXAMPLE_RUNWAY_HORIZON_MONTHS,
    runwayMonths: firstNegative ? firstNegative.month - 1 : null,
    firstNegativeMonth: firstNegative ? firstNegative.month : null,
    firstNegativeLabel: firstNegative ? firstNegative.label : null,
    closingLabel: last.label,
    closingCash: last.cash,
    reconciles: Math.abs(inputs["A-01"] + netSum - last.cash) < 0.5,
  };
  const inputDigest = sha256("inputs", { engine: EXAMPLE_RUNWAY_ENGINE, inputs: { ...inputs } });
  const resultDigest = sha256("result", {
    engine: EXAMPLE_RUNWAY_ENGINE,
    inputDigest,
    periods: periods.map((p) => ({
      month: p.month,
      revenueCents: cents(p.revenue),
      grossProfitCents: cents(p.grossProfit),
      opexCents: cents(p.opex),
      netCashFlowCents: cents(p.netCashFlow),
      cashCents: cents(p.cash),
    })),
    summary: {
      horizonMonths: summary.horizonMonths,
      runwayMonths: summary.runwayMonths,
      firstNegativeMonth: summary.firstNegativeMonth,
      closingCashCents: cents(summary.closingCash),
      reconciles: summary.reconciles,
    },
  });
  return { engine: EXAMPLE_RUNWAY_ENGINE, inputs, periods, summary, inputDigest, resultDigest };
}
