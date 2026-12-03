import { amount, checked, formatMoney, NumericalError } from "./cash-flow.js";

export type DaysRatio =
  | { status: "finite"; numerator: string; denominator: string; unit: "days" }
  | {
      status: "undefined" | "unavailable";
      reason: string;
      numerator: null;
      denominator: null;
      unit: "days";
    };
function rational(n: bigint, d: bigint): DaysRatio {
  let a = n < 0n ? -n : n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return {
    status: "finite",
    numerator: (n / a).toString(),
    denominator: (d / a).toString(),
    unit: "days",
  };
}
export function ratioDays(
  opening: string | null,
  closing: string | null,
  flow: string | null,
  periodDays: number,
): DaysRatio {
  if (!Number.isInteger(periodDays) || periodDays < 1 || periodDays > 366)
    throw new NumericalError("INVALID_INTEGER", "periodDays");
  const values = [opening, closing, flow].map((v, i) => {
    const n =
      v === null
        ? null
        : amount(v, ["opening", "closing", "denominatorFlow"][i]);
    if (n !== null && n < 0n)
      throw new NumericalError(
        "NEGATIVE_DOMAIN",
        ["opening", "closing", "denominatorFlow"][i],
      );
    return n;
  });
  if (values.some((v) => v === null))
    return {
      status: "unavailable",
      reason: "missing_observation",
      numerator: null,
      denominator: null,
      unit: "days",
    };
  const [a, b, f] = values as bigint[];
  if (f === 0n)
    return {
      status: "undefined",
      reason: "zero_denominator",
      numerator: null,
      denominator: null,
      unit: "days",
    };
  return rational((a + b) * BigInt(periodDays), 2n * f);
}
const FLOWS = [
  "creditSalesMinor",
  "collectionsMinor",
  "receivableWriteoffsMinor",
  "inventoryPurchasesMinor",
  "costOfSalesMinor",
  "inventoryWritedownsMinor",
  "creditPurchasesMinor",
  "supplierPaymentsMinor",
] as const;
const BALANCES = [
  "receivablesMinor",
  "inventoryMinor",
  "payablesMinor",
] as const;
type Flow = (typeof FLOWS)[number];
type Balance = (typeof BALANCES)[number];
export type WorkingCapitalInput = Record<Flow, string> & {
  currency: string;
  minorDigits: number;
  startDate: string;
  endExclusive: string;
  opening: Record<Balance, string>;
};
function fields(value: unknown, keys: readonly string[], field: string) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).sort().join("|") !== [...keys].sort().join("|")
  )
    throw new NumericalError("INPUT_FIELDS", field);
}
function date(value: unknown, field: string): Date {
  if (
    typeof value !== "string" ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$(?![\s\S])/.test(value)
  )
    throw new NumericalError("INVALID_DATE", field);
  const d = new Date(`${value}T00:00:00Z`);
  if (
    !Number.isFinite(d.getTime()) ||
    d.getUTCFullYear() < 1 ||
    d.toISOString().slice(0, 10) !== value
  )
    throw new NumericalError("INVALID_DATE", field);
  return d;
}
export function workingCapitalPeriod(input: WorkingCapitalInput) {
  fields(
    input,
    [
      "currency",
      "minorDigits",
      "startDate",
      "endExclusive",
      "opening",
      ...FLOWS,
    ],
    "workingCapital",
  );
  formatMoney("0", input.currency, input.minorDigits);
  const start = date(input.startDate, "startDate"),
    end = date(input.endExclusive, "endExclusive"),
    days = (end.getTime() - start.getTime()) / 86_400_000;
  if (days < 1 || days > 366)
    throw new NumericalError("INVALID_INTEGER", "periodDays");
  fields(input.opening, BALANCES, "opening");
  const v = {} as Record<Flow | Balance, bigint>;
  for (const name of [...FLOWS, ...BALANCES]) {
    const raw = FLOWS.includes(name as Flow)
      ? input[name as Flow]
      : input.opening[name as Balance];
    if (raw === null || raw === undefined)
      throw new NumericalError("MISSING_OBSERVATION", name);
    v[name] = amount(raw, name);
    if (v[name] < 0n) throw new NumericalError("NEGATIVE_DOMAIN", name);
  }
  if (v.creditPurchasesMinor > v.inventoryPurchasesMinor)
    throw new NumericalError(
      "CREDIT_PURCHASES_EXCEED_TOTAL",
      "creditPurchasesMinor",
    );
  const ar = checked(
    v.receivablesMinor +
      v.creditSalesMinor -
      v.collectionsMinor -
      v.receivableWriteoffsMinor,
  );
  const inv = checked(
    v.inventoryMinor +
      v.inventoryPurchasesMinor -
      v.costOfSalesMinor -
      v.inventoryWritedownsMinor,
  );
  const ap = checked(
    v.payablesMinor + v.creditPurchasesMinor - v.supplierPaymentsMinor,
  );
  if ([ar, inv, ap].some((n) => n < 0n))
    throw new NumericalError("NEGATIVE_CLOSING_BALANCE", "closing");
  const dso = ratioDays(
    v.receivablesMinor.toString(),
    ar.toString(),
    v.creditSalesMinor.toString(),
    days,
  );
  const dio = ratioDays(
    v.inventoryMinor.toString(),
    inv.toString(),
    v.costOfSalesMinor.toString(),
    days,
  );
  const dpo = ratioDays(
    v.payablesMinor.toString(),
    ap.toString(),
    v.creditPurchasesMinor.toString(),
    days,
  );
  let ccc: DaysRatio;
  if (
    dso.status === "finite" &&
    dio.status === "finite" &&
    dpo.status === "finite"
  ) {
    const [an, ad, bn, bd, cn, cd] = [
      dso.numerator,
      dso.denominator,
      dio.numerator,
      dio.denominator,
      dpo.numerator,
      dpo.denominator,
    ].map(BigInt);
    ccc = rational(an * bd * cd + bn * ad * cd - cn * ad * bd, ad * bd * cd);
  } else
    ccc = {
      status: "undefined",
      reason: "component_undefined",
      numerator: null,
      denominator: null,
      unit: "days",
    };
  const openingWC = checked(
      v.receivablesMinor + v.inventoryMinor - v.payablesMinor,
    ),
    closingWC = checked(ar + inv - ap),
    delta = checked(closingWC - openingWC);
  const cashPurchases = v.inventoryPurchasesMinor - v.creditPurchasesMinor;
  const cash = checked(
      v.collectionsMinor - v.supplierPaymentsMinor - cashPurchases,
    ),
    income = checked(
      v.creditSalesMinor -
        v.costOfSalesMinor -
        v.receivableWriteoffsMinor -
        v.inventoryWritedownsMinor,
    );
  return {
    model: "GF-M49",
    modelVersion: "working-capital-1.0.0",
    method: "deterministic_operating_cycle_baseline",
    experimentStatus: "not_run",
    currency: input.currency,
    minorDigits: input.minorDigits,
    startDate: input.startDate,
    endExclusive: input.endExclusive,
    periodDays: days,
    closing: {
      receivablesMinor: ar.toString(),
      inventoryMinor: inv.toString(),
      payablesMinor: ap.toString(),
    },
    ratios: { dso, dio, dpo, cashConversionCycle: ccc },
    denominators: {
      dso: "creditSalesMinor",
      dio: "costOfSalesMinor",
      dpo: "creditPurchasesMinor",
    },
    openingWorkingCapitalMinor: openingWC.toString(),
    closingWorkingCapitalMinor: closingWC.toString(),
    changeWorkingCapitalMinor: delta.toString(),
    workingCapitalCashEffectMinor: (-delta).toString(),
    cashGeneratedMinor: cash.toString(),
    operatingIncomeBeforeOtherExpensesMinor: income.toString(),
    fundingGapLevelMinor: (closingWC > 0n ? closingWC : 0n).toString(),
    incrementalFundingNeedMinor: (delta > 0n ? delta : 0n).toString(),
    reconciliationResidualMinor: checked(cash - income + delta).toString(),
    cashEvent: {
      date: new Date(end.getTime() - 86_400_000).toISOString().slice(0, 10),
      amountMinor: cash.toString(),
      currency: input.currency,
    },
  };
}

export type CollectionsInput = {
  currency: string;
  minorDigits: number;
  asOfDate: string;
  endExclusive: string;
  delayDays: number;
  invoices: Array<{
    id: string;
    dueDate: string | null;
    unpaidMinor: string;
    currency: string;
  }>;
};
export function scheduleCollections(input: CollectionsInput) {
  fields(
    input,
    [
      "currency",
      "minorDigits",
      "asOfDate",
      "endExclusive",
      "delayDays",
      "invoices",
    ],
    "collections",
  );
  formatMoney("0", input.currency, input.minorDigits);
  const start = date(input.asOfDate, "asOfDate"),
    end = date(input.endExclusive, "endExclusive");
  if (end <= start) throw new NumericalError("INVALID_HORIZON", "endExclusive");
  if (
    !Number.isInteger(input.delayDays) ||
    input.delayDays < 0 ||
    input.delayDays > 3660
  )
    throw new NumericalError("INVALID_INTEGER", "delayDays");
  if (!Array.isArray(input.invoices) || input.invoices.length > 10000)
    throw new NumericalError("INVOICE_LIMIT", "invoices");
  const values = {
      scheduled: 0n,
      deferred: 0n,
      overdue_unresolved: 0n,
      missing_due_date: 0n,
      settled: 0n,
    },
    seen = new Set<string>(),
    rows = [];
  let total = 0n;
  for (const invoice of input.invoices) {
    fields(invoice, ["id", "dueDate", "unpaidMinor", "currency"], "invoices");
    if (
      typeof invoice.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$(?![\s\S])/.test(invoice.id) ||
      seen.has(invoice.id)
    )
      throw new NumericalError("INVOICE_ID", "invoices");
    seen.add(invoice.id);
    if (invoice.currency !== input.currency)
      throw new NumericalError("CURRENCY_MISMATCH", invoice.id);
    const value = amount(invoice.unpaidMinor, invoice.id);
    if (value < 0n) throw new NumericalError("NEGATIVE_DOMAIN", invoice.id);
    total = checked(total + value);
    const due =
      invoice.dueDate === null ? null : date(invoice.dueDate, invoice.id);
    const collection =
      due === null
        ? null
        : new Date(due.getTime() + input.delayDays * 86_400_000);
    if (collection && collection.getUTCFullYear() > 9999)
      throw new NumericalError("DATE_RANGE", invoice.id);
    const status =
      value === 0n
        ? "settled"
        : collection === null
          ? "missing_due_date"
          : collection < start
            ? "overdue_unresolved"
            : collection >= end
              ? "deferred"
              : "scheduled";
    values[status] = checked(values[status] + value);
    rows.push({
      id: invoice.id,
      status,
      collectionDate:
        status === "scheduled" ? collection!.toISOString().slice(0, 10) : null,
      unpaidMinor: value.toString(),
      assumedCollectionDate: collection?.toISOString().slice(0, 10) ?? null,
      ageDaysPastDue:
        due === null
          ? null
          : Math.max(0, (start.getTime() - due.getTime()) / 86_400_000),
    });
  }
  return {
    method: "explicit_delay_scenario",
    experimentStatus: "not_run",
    rows,
    amountByStatusMinor: Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, v.toString()]),
    ),
    openingReceivablesMinor: total.toString(),
    ageingReconciliationResidualMinor: (
      total - Object.values(values).reduce((a, b) => a + b, 0n)
    ).toString(),
  };
}

export type WorkingCapitalForecast = {
  currency: string;
  minorDigits: number;
  opening: WorkingCapitalInput["opening"];
  periods: Array<
    Omit<WorkingCapitalInput, "currency" | "minorDigits" | "opening">
  >;
};
export function forecastWorkingCapital(input: WorkingCapitalForecast) {
  fields(
    input,
    ["currency", "minorDigits", "opening", "periods"],
    "workingCapitalForecast",
  );
  if (
    !Array.isArray(input.periods) ||
    input.periods.length < 1 ||
    input.periods.length > 120
  )
    throw new NumericalError("PERIOD_LIMIT", "periods");
  let opening = input.opening,
    priorEnd: string | undefined;
  const results = [];
  for (const period of input.periods) {
    fields(period, ["startDate", "endExclusive", ...FLOWS], "period");
    if (priorEnd !== undefined && period.startDate !== priorEnd)
      throw new NumericalError("NONCONTIGUOUS_PERIODS", "startDate");
    const result = workingCapitalPeriod({
      ...period,
      currency: input.currency,
      minorDigits: input.minorDigits,
      opening,
    });
    results.push(result);
    opening = result.closing;
    priorEnd = result.endExclusive;
  }
  return {
    model: "GF-M49",
    modelVersion: "working-capital-1.0.0",
    experimentStatus: "not_run",
    method: "explicit_driver_accounting_baseline",
    periods: results,
    closing: opening,
  };
}
