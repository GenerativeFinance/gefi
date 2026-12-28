// What an analyst types on the venture round pack (#1294), and the exact model inputs it becomes. Every amount is moved by
// decimal places in the text, never through a float. Nothing is filled in for the reader: an empty field is an error.

export type Round = { id: string; date: string; dilution: string };
export type Hire = { id: string; date: string; cost: string };
export type RoundForm = { investment: string; metricBasis: "revenue" | "ebitda"; exitMetric: string; exitMultiple: string; exitNetDebt: string;
  valuationDate: string; exitDate: string; targetKind: "moic" | "annual_rate"; target: string; rounds: Round[] };
export type CashForm = { startDate: string; observedOn: string; maxAgeDays: string; stalePolicy: "block" | "allow_with_warning"; horizonMonths: string;
  openingCash: string; floor: string; receipts: string; payments: string; growth: string; delay: string; hires: Hire[] };
export type PlanForm = { customers: string; price: string; churn: string; margin: string; leads: string; conversion: string; expense: string };
export type FieldError = { field: string; message: string };
export type Parsed = { ok: true; input: Record<string, unknown> } | { ok: false; errors: FieldError[] };

export const CURRENCY = "USD", MINOR_DIGITS = 2;
export const emptyRound = (): RoundForm => ({ investment: "", metricBasis: "revenue", exitMetric: "", exitMultiple: "", exitNetDebt: "", valuationDate: "",
  exitDate: "", targetKind: "moic", target: "", rounds: [] });
export const emptyCash = (): CashForm => ({ startDate: "", observedOn: "", maxAgeDays: "", stalePolicy: "block", horizonMonths: "", openingCash: "", floor: "",
  receipts: "", payments: "", growth: "", delay: "", hires: [] });
export const emptyPlan = (): PlanForm => ({ customers: "", price: "", churn: "", margin: "", leads: "", conversion: "", expense: "" });

/** "2.5" with 6 places → "2500000". Commas between thousands are accepted; anything else is refused. */
export function scaled(text: string, places: number): string | null {
  const match = /^([-−])?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match || (match[3]?.length ?? 0) > places) return null;
  const digits = (match[2]!.replaceAll(",", "") + (match[3] ?? "").padEnd(places, "0")).replace(/^0+(?=\d)/, "");
  if (digits.length > 19) return null;
  return match[1] && digits !== "0" ? `-${digits}` : digits;
}
/** The text a field shows for a stored integer: scaled("2.5", 6) read back. */
export function unscaled(value: string | number, places: number) {
  const text = String(value), negative = text.startsWith("-"), digits = text.replace("-", "").padStart(places + 1, "0");
  const fraction = digits.slice(digits.length - places).replace(/0+$/, "");
  return `${negative ? "-" : ""}${digits.slice(0, digits.length - places)}${places && fraction ? `.${fraction}` : ""}`;
}

class Reader {
  errors: FieldError[] = [];
  private add(field: string, message: string) { this.errors.push({ field, message }); }
  date(field: string, text: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) this.add(field, "Enter a date.");
    return text;
  }
  number(field: string, text: string, places: number, { min = 0n, max = 10n ** 19n - 1n, what }: { min?: bigint; max?: bigint; what: string }) {
    const value = scaled(text, places);
    if (value === null || BigInt(value) < min || BigInt(value) > max) { this.add(field, `Enter ${what}.`); return "0"; }
    return value;
  }
  money(field: string, text: string, options: { min?: bigint } = {}) {
    return this.number(field, text, MINOR_DIGITS, { ...options, what: options.min === 1n ? "an amount above zero, with at most two decimals"
      : options.min === undefined ? "an amount of zero or more, with at most two decimals" : "an amount with at most two decimals" });
  }
  percent(field: string, text: string, options: { min?: bigint; max?: bigint; what?: string } = {}) {
    return Number(this.number(field, text, 4, { max: 1_000_000n, what: "a percentage from 0 to 100", ...options }));
  }
  whole(field: string, text: string, min: number, max: number) {
    return Number(this.number(field, text, 0, { min: BigInt(min), max: BigInt(max), what: `a whole number from ${min} to ${max.toLocaleString("en-US")}` }));
  }
  done(input: Record<string, unknown>): Parsed { return this.errors.length ? { ok: false, errors: this.errors } : { ok: true, input }; }
}

export function roundInput(form: RoundForm): Parsed {
  const read = new Reader(), moic = form.targetKind === "moic";
  return read.done({
    currency: CURRENCY, minorDigits: MINOR_DIGITS,
    investmentMinor: read.money("investment", form.investment, { min: 1n }),
    exitMetricMinor: read.money("exitMetric", form.exitMetric), metricBasis: form.metricBasis,
    exitMultiplePpm: Number(read.number("exitMultiple", form.exitMultiple, 6, { min: 1n, max: 1_000_000_000n, what: "a multiple above 0 and up to 1,000" })),
    exitNetDebtMinor: read.money("exitNetDebt", form.exitNetDebt, { min: -(10n ** 19n - 1n) }),
    valuationDate: read.date("valuationDate", form.valuationDate), exitDate: read.date("exitDate", form.exitDate),
    equityPolicy: "enterprise_less_net_debt_floor_zero",
    target: moic ? { kind: "moic", valuePpm: Number(read.number("target", form.target, 6, { min: 1n, max: 1_000_000_000n, what: "a multiple above 0 and up to 1,000" })), dayCount: "not_applicable" }
      : { kind: "annual_rate", valuePpm: read.percent("target", form.target, { min: -999_999n, max: 10_000_000n, what: "a yearly return above −100% and up to 1,000%" }), dayCount: "ACT/365F_whole_years" },
    dilutionRounds: form.rounds.map((round, index) => ({ date: read.date(`round-${index + 1}-date`, round.date), dilutionPpm: read.percent(`round-${index + 1}-dilution`, round.dilution) })),
  });
}

/** The stored label names the round date the cash run was made for, so a later change of that date can be seen. */
export const fundingScenario = (nextRound: string | null) => nextRound ? `no-new-funding-before-${nextRound}` : "no-new-funding";
export const roundOfScenario = (id: unknown) => /^no-new-funding-before-(\d{4}-\d{2}-\d{2})$/.exec(String(id))?.[1] ?? null;

function cashParts(read: Reader, form: CashForm) {
  return { startDate: read.date("startDate", form.startDate), horizonMonths: read.whole("horizonMonths", form.horizonMonths, 1, 120),
    openingCashMinor: read.money("openingCash", form.openingCash), thresholdMinor: read.money("floor", form.floor),
    collectionDelayDays: read.whole("delay", form.delay, 0, 3660), sourceObservedOn: read.date("observedOn", form.observedOn),
    maxAgeDays: read.whole("maxAgeDays", form.maxAgeDays, 0, 3660),
    hires: form.hires.map((hire, index) => ({ id: hire.id, startDate: read.date(`hire-${index + 1}-date`, hire.date), endExclusive: null,
      monthlyCostMinor: read.money(`hire-${index + 1}-cost`, hire.cost) })) };
}

export function runwayInput(form: CashForm, nextRound: string | null): Parsed {
  const read = new Reader(), { hires, sourceObservedOn, maxAgeDays, ...cash } = cashParts(read, form);
  return read.done({ cash: { currency: CURRENCY, minorDigits: MINOR_DIGITS, ...cash, monthlyReceiptsMinor: read.money("receipts", form.receipts),
      monthlyPaymentsMinor: read.money("payments", form.payments),
      growthPpm: read.percent("growth", form.growth, { min: -1_000_000n, what: "a percentage from −100 to 100" }), events: [] },
    hires, funding: [], fundingScenarioId: fundingScenario(nextRound), sourceObservedOn, maxAgeDays, stalePolicy: form.stalePolicy });
}

/** GF-M31 on the same cash balance, hires and dates, with receipts built from customers instead of one monthly amount. */
export function planInput(cash: CashForm, form: PlanForm): Parsed {
  const read = new Reader(), { horizonMonths, ...shared } = cashParts(read, cash);
  const period = { leads: read.whole("leads", form.leads, 0, 1_000_000_000), conversionPpm: read.percent("conversion", form.conversion),
    operatingExpenseMinor: read.money("expense", form.expense) };
  return read.done({ currency: CURRENCY, minorDigits: MINOR_DIGITS, ...shared, openingInvoices: [], openingCustomers: read.whole("customers", form.customers, 0, 1_000_000_000),
    monthlyPriceMinor: read.money("price", form.price), churnPpm: read.percent("churn", form.churn), grossMarginPpm: read.percent("margin", form.margin),
    periods: read.errors.length ? [] : Array.from({ length: horizonMonths }, () => ({ ...period })), funding: [], scenarioId: "round-pack", stalePolicy: cash.stalePolicy,
    contractPolicy: "monthly_postpaid_no_deferred_revenue", financingPolicy: "equity_only_no_debt" });
}

// ---- Stored inputs back into the form ------------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any -- a stored input; each reader takes only the fields its model requires. */
const money = (value: string) => unscaled(value, MINOR_DIGITS);
export function roundForm(input: any): RoundForm {
  return { investment: money(input.investmentMinor), metricBasis: input.metricBasis, exitMetric: money(input.exitMetricMinor), exitMultiple: unscaled(input.exitMultiplePpm, 6),
    exitNetDebt: money(input.exitNetDebtMinor), valuationDate: input.valuationDate, exitDate: input.exitDate, targetKind: input.target.kind,
    target: unscaled(input.target.valuePpm, input.target.kind === "moic" ? 6 : 4),
    rounds: input.dilutionRounds.map((round: any, index: number) => ({ id: String(index + 1), date: round.date, dilution: unscaled(round.dilutionPpm, 4) })) };
}
function sharedForm(cash: any, whole: any): Omit<CashForm, "receipts" | "payments" | "growth" | "horizonMonths"> {
  return { startDate: cash.startDate, openingCash: money(cash.openingCashMinor), floor: money(cash.thresholdMinor), delay: String(cash.collectionDelayDays),
    observedOn: whole.sourceObservedOn, maxAgeDays: String(whole.maxAgeDays), stalePolicy: whole.stalePolicy,
    hires: whole.hires.map((hire: any) => ({ id: hire.id, date: hire.startDate, cost: money(hire.monthlyCostMinor) })) };
}
export function cashForm(input: any): CashForm {
  return { ...sharedForm(input.cash, input), horizonMonths: String(input.cash.horizonMonths), receipts: money(input.cash.monthlyReceiptsMinor),
    payments: money(input.cash.monthlyPaymentsMinor), growth: unscaled(input.cash.growthPpm, 4) };
}
export function planForm(input: any): PlanForm {
  const [period] = input.periods;
  return { customers: String(input.openingCustomers), price: money(input.monthlyPriceMinor), churn: unscaled(input.churnPpm, 4), margin: unscaled(input.grossMarginPpm, 4),
    leads: String(period.leads), conversion: unscaled(period.conversionPpm, 4), expense: money(period.operatingExpenseMinor) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
