import { z } from "zod";
import { formatMinor } from "./report-format.ts";

const minor = z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/);
const nonnegative = z.string().regex(/^(?:0|[1-9][0-9]{0,18})$/);
const date = z.iso.date();
const ratio = z.object({
  numerator: z.string().regex(/^(?:0|-?[1-9][0-9]*)$/),
  denominator: z.string().regex(/^[1-9][0-9]*$/),
}).strict();
const money = { currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6) };
const result = z.object({
  model: z.literal("GF-M47"),
  modelVersion: z.literal("lease-buy-1.0.0"),
  ...money,
  rateUnit: z.literal("ratio_per_explicit_period"),
  cashFlows: z.array(z.object({ date, leaseCostMinor: minor, buyCostMinor: minor })).min(2).max(121),
  leasePresentCostMinor: minor,
  buyPresentCostMinor: minor,
  leasePresentCostExactMinor: ratio,
  buyPresentCostExactMinor: ratio,
  leaseMinusBuyExactMinor: ratio,
  lowerPresentCost: z.enum(["lease", "buy", "equal"]),
  breakEvenTerminalResidualExactMinor: ratio,
  accounting: z.object({
    status: z.literal("unavailable"),
    reason: z.literal("no_reviewed_dated_accounting_policy_pack"),
  }).strict(),
  tax: z.object({ status: z.literal("excluded_by_explicit_pre_tax_policy") }).strict(),
  flexibilityValue: z.object({
    status: z.literal("unpriced"),
    reason: z.literal("no_option_value_model"),
  }).strict(),
});
const terms = z.object({
  ...money,
  valuationDate: date,
  periodDays: z.number().int().min(1).max(366),
  purchaseResidualMinor: nonnegative,
  terminationPeriodIndex: z.number().int().min(1).max(120).nullable(),
  terminationFeeMinor: nonnegative,
  leaseDepositRefundMinor: nonnegative,
  periods: z.array(z.object({ date, replacementServiceMinor: nonnegative })).min(1).max(120),
});

const direction = {
  lease: "Lease has the lower present cost.",
  buy: "Buy has the lower present cost.",
  equal: "Both alternatives have the same exact present cost.",
} as const;

const missingResidual = "A terminal purchase residual is required. An explicit zero is a valid assumption.";
const invalidResult = "This result or its matching assumptions could not be verified.";

/** Project accepted output into display values. The matching input supplies terms absent from the output. */
export function leaseBuyResultView(output: unknown, input?: unknown) {
  const missing = input != null && typeof input === "object"
    && (!("purchaseResidualMinor" in input) || input.purchaseResidualMinor == null || input.purchaseResidualMinor === "");
  if (missing) return { kind: "unavailable", reason: missingResidual } as const;
  const parsed = result.safeParse(output);
  const matched = input == null ? null : terms.safeParse(input);
  if (!parsed.success || matched?.success === false) return { kind: "unavailable", reason: invalidResult } as const;
  const value = parsed.data;
  const assumptions = matched?.data;
  const dates = value.cashFlows.map(row => row.date);
  if (dates.some((day, index) => index > 0 && day <= dates[index - 1])
      || (assumptions && (assumptions.currency !== value.currency || assumptions.minorDigits !== value.minorDigits
        || assumptions.valuationDate !== dates[0] || assumptions.periods.length !== dates.length - 1
        || (assumptions.terminationPeriodIndex ?? 0) >= dates.length
        || assumptions.periods.some((period, index) => period.date !== dates[index + 1])))) {
    return { kind: "unavailable", reason: invalidResult } as const;
  }

  const l = value.leasePresentCostExactMinor, b = value.buyPresentCostExactMinor, d = value.leaseMinusBuyExactMinor;
  const [ln, ld, bn, bd, dn, dd] = [l.numerator, l.denominator, b.numerator, b.denominator, d.numerator, d.denominator].map(BigInt);
  const exactDirection = dn > 0n ? "buy" : dn < 0n ? "lease" : "equal";
  if ((ln * bd - bn * ld) * dd !== dn * ld * bd || value.lowerPresentCost !== exactDirection) {
    return { kind: "unavailable", reason: invalidResult } as const;
  }

  const monetary = (amount: string) => formatMinor(amount, value.minorDigits, value.currency);
  const exactMoney = ({ numerator, denominator }: z.infer<typeof ratio>) => {
    const n = BigInt(numerator), d = BigInt(denominator);
    if (n % d === 0n) return monetary((n / d).toString());
    return `${numerator.replace("-", "−")}/${denominator} ${value.currency} minor units`;
  };
  const terminationIndex = assumptions?.terminationPeriodIndex;
  const termination = !assumptions || terminationIndex == null ? null : {
    date: dates[terminationIndex],
    period: terminationIndex,
    fee: monetary(assumptions.terminationFeeMinor),
    refund: monetary(assumptions.leaseDepositRefundMinor),
    replacements: assumptions.periods.filter(period => period.replacementServiceMinor !== "0")
      .map(period => ({ date: period.date, amount: monetary(period.replacementServiceMinor) })),
  };
  return {
    kind: "result",
    lease: monetary(value.leasePresentCostMinor),
    buy: monetary(value.buyPresentCostMinor),
    difference: exactMoney(value.leaseMinusBuyExactMinor),
    direction: direction[value.lowerPresentCost],
    start: dates[0],
    end: dates[dates.length - 1],
    periods: dates.length - 1,
    periodDays: assumptions?.periodDays,
    residual: assumptions ? monetary(assumptions.purchaseResidualMinor) : null,
    breakEven: exactMoney(value.breakEvenTerminalResidualExactMinor),
    breakEvenOutsideRange: value.breakEvenTerminalResidualExactMinor.numerator.startsWith("-"),
    termsAvailable: assumptions !== undefined,
    termination,
  } as const;
}
