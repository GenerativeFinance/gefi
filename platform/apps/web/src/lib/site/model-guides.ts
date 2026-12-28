/**
 * The text of each version's guide (#1533), and what is read from its source records instead of typed here: limits, units,
 * rounding, prohibited uses, owner and the worked example. model-guides.test.mjs compares every input and output path with
 * the version's own schema and recorded reference case, so a guide cannot leave out a field or describe one that is gone.
 */
import register from "../../../../../docs/financial/model-evidence-register.json" with { type: "json" };
import runwayDeclaration from "../../../../../services/quant-engine/declarations/runway-1.0.0.json" with { type: "json" };
import startupDeclaration from "../../../../../services/quant-engine/declarations/startup-1.0.0.json" with { type: "json" };
import vcDeclaration from "../../../../../services/quant-engine/declarations/vc-valuation-1.0.0.json" with { type: "json" };
import runwayAccount from "../../../../../services/quant-engine/declarations/accountability/runway-1.0.0.json" with { type: "json" };
import startupAccount from "../../../../../services/quant-engine/declarations/accountability/startup-1.0.0.json" with { type: "json" };
import vcAccount from "../../../../../services/quant-engine/declarations/accountability/vc-valuation-1.0.0.json" with { type: "json" };
import runwayStudy from "../../../../../services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json" with { type: "json" };
import startupStudy from "../../../../../services/quant-engine/tests/reference_studies/startup-2026-12-04-observed.json" with { type: "json" };
import vcStudy from "../../../../../services/quant-engine/tests/reference_studies/vc-valuation-2026-12-04-observed.json" with { type: "json" };
import { INVENTORY } from "./inventory.ts";
import type { GuideHit } from "./guide-search.ts";
import { guideEntry, guideHref, guideState, type GuideSection } from "./model-guide-index.ts";

/** `path` is the field's address in the model's input or output; `[]` is any row of a list. `also` holds other words people search for. */
export type GuideField = { path: string; label: string; unit: string; help: string; also?: string };
export type GuideText = {
  question: string; notFor: string[]; inputs: GuideField[]; steps: string[]; outputs: GuideField[];
  refusals: { code: string; when: string; fix: string }[];
  uncertainty: string; timeBasis: string; exampleCase: string; examplePaths: string[];
};

/** Unit examples are worked out here, so a printed percentage cannot disagree with the number beside it. */
const asPercent = (value: number, digits = 0) => `${(value * 100).toFixed(digits)}%`;
const ppmExample = (ppm: number) => `${ppm.toLocaleString("en-US")} is ${asPercent(ppm / 1_000_000)}`;
const MONEY = "Money, in the currency's smallest unit", PPM = `Parts per million: ${ppmExample(1_000_000)}`, DATE = "Calendar date";
const CURRENCY: GuideField[] = [
  { path: "currency", label: "Currency", unit: "Three-letter code", help: "One currency for the whole run. Nothing is converted." },
  { path: "minorDigits", label: "Decimal places", unit: "Whole number, 0 to 6", help: "2 for US dollars, so 12345 means 123.45." },
];
const FRESHNESS: GuideField[] = [
  { path: "sourceObservedOn", label: "Cash balance seen on", unit: DATE, help: "The day somebody read the opening balance from its source." },
  { path: "maxAgeDays", label: "Oldest balance allowed", unit: "Whole days", help: "The balance is stale when it is more than this many days old on the start date." },
  { path: "stalePolicy", label: "If the balance is stale", unit: "block or allow_with_warning", help: "Block refuses the run. The other choice runs it and keeps a warning with the result." },
];
const HIRES: GuideField[] = [
  { path: "hires[].id", label: "Hire name", unit: "Text", help: "Different for every hire." },
  { path: "hires[].startDate", label: "Hire starts", unit: DATE, help: "Cost counts from this day. A part month is charged by its days." },
  { path: "hires[].endExclusive", label: "Hire ends", unit: `${DATE}, or empty`, help: "The first day no longer paid. Empty means until the end of the run." },
  { path: "hires[].monthlyCostMinor", label: "Cost of the hire", unit: `${MONEY}, per month`, help: "The full monthly cost, not the salary alone, if that is what you pay." },
];
const FUNDING: GuideField[] = [
  { path: "funding[].id", label: "Funding name", unit: "Text", help: "Different for every payment." },
  { path: "funding[].date", label: "Funding arrives", unit: DATE, help: "The day the money is in the bank. It must fall inside the run." },
  { path: "funding[].amountMinor", label: "Funding amount", unit: MONEY, help: "Above zero." },
];

export const GUIDE_TEXT: Readonly<Record<string, GuideText>> = {
  "vc-valuation-1_0_0": {
    question: "What is the most I can pay today and still reach my target return, given an exit value and the dilution before it?",
    notFor: ["Finding a fair or market price. The answer depends entirely on the exit and target you type.", "Comparing with a real price without saying where each input came from."],
    timeBasis: "Two dates: the valuation date and the exit date. A yearly target works only when they are a whole number of 365-day years apart, which is not always the same calendar day.",
    inputs: [
      ...CURRENCY,
      { path: "valuationDate", label: "Valuation date", unit: DATE, help: "The day the investment is priced." },
      { path: "exitDate", label: "Exit date", unit: DATE, help: "After the valuation date." },
      { path: "investmentMinor", label: "Investment", unit: MONEY, help: "What this investor pays now. Above zero." },
      { path: "exitMetricMinor", label: "Exit revenue or EBITDA", unit: MONEY, help: "Your assumption for the exit year. The model does not forecast it." },
      { path: "metricBasis", label: "What the exit figure is", unit: "revenue or ebitda", help: "Must match the multiple. The arithmetic is the same for both." },
      { path: "exitMultiplePpm", label: "Exit multiple", unit: "Parts per million: 1,000,000 is 1x", help: "Enterprise value divided by the exit figure." },
      { path: "exitNetDebtMinor", label: "Net debt at exit", unit: MONEY, help: "Debt less cash. A negative number is net cash and raises the equity value." },
      { path: "equityPolicy", label: "Equity rule", unit: "Fixed", help: "Equity is enterprise value less net debt, and never below zero. This version has no other rule." },
      { path: "target.kind", label: "Kind of target", unit: "moic or annual_rate", help: "A multiple of money, or a yearly return." },
      { path: "target.valuePpm", label: "Target", unit: "Parts per million", help: `10,000,000 is 10x for a multiple. ${ppmExample(250_000)} a year for a yearly return.` },
      { path: "target.dayCount", label: "Day count", unit: "Fixed by the kind of target", help: "A multiple has none. A yearly return uses whole 365-day years." },
      { path: "dilutionRounds[].date", label: "Later round date", unit: DATE, help: "In order, after the valuation date and before the exit." },
      { path: "dilutionRounds[].dilutionPpm", label: "Dilution in that round", unit: PPM, help: "The share of the company sold to others in that round." },
    ],
    steps: [
      "Exit enterprise value = exit figure × exit multiple.",
      "Exit equity value = enterprise value − net debt, or zero if that is negative.",
      "Retention = the product of (1 − dilution) over the later rounds. It is the part of today's stake that is left at exit.",
      "Target multiple = the multiple you typed, or (1 + yearly return) to the power of the number of years.",
      "Post-money today = exit equity value × retention ÷ target multiple.",
      "Pre-money today = post-money − investment. Ownership needed today = investment ÷ post-money.",
    ],
    outputs: [
      { path: "computationStatus", label: "Was there an answer", unit: "computed or undefined", help: "Undefined when nothing is left at exit. The valuation fields are then empty, not zero." },
      { path: "feasibility", label: "Can the target be met", unit: "feasible or infeasible_ownership_above_one", help: "Infeasible means the investor would need more than the whole company. The figures are kept so you can see why." },
      { path: "impliedPreMoneyMinor", label: "Implied pre-money", unit: MONEY, help: "The most the company can be worth before this investment. It is negative when the target cannot be met." },
      { path: "impliedPostMoneyMinor", label: "Implied post-money", unit: MONEY, help: "Pre-money plus the investment." },
      { path: "impliedPreMoneyExactMinor", label: "Pre-money before rounding", unit: "Exact fraction", help: "For checking. Compare exact values, not rounded ones." },
      { path: "impliedPostMoneyExactMinor", label: "Post-money before rounding", unit: "Exact fraction", help: "For checking." },
      { path: "requiredCurrentOwnership", label: "Ownership needed today", unit: `Exact fraction: 1/6 is ${asPercent(1 / 6, 2)}`, help: "The stake the investment must buy." },
      { path: "requiredExitOwnership", label: "Ownership left at exit", unit: "Exact fraction", help: "Today's stake after the later rounds." },
      { path: "exitEnterpriseValueExactMinor", label: "Exit enterprise value", unit: "Exact fraction", help: "Step 1." },
      { path: "exitEquityValueExactMinor", label: "Exit equity value", unit: "Exact fraction", help: "Step 2." },
      { path: "targetMoic", label: "Target as a multiple", unit: "Exact fraction", help: "Step 4." },
      { path: "retention", label: "Retention", unit: "Exact fraction", help: "Step 3." },
      { path: "dilutionPath", label: "Retention after each round", unit: "List of date and fraction", help: "Shows which round costs the most." },
      { path: "prePlusInvestmentResidualMinor", label: "Check: pre-money plus investment", unit: MONEY, help: "Zero when the rounded figures add up." },
      { path: "targetProceedsResidualExactMinor", label: "Check: proceeds against target", unit: "Exact fraction", help: "Zero when the stake returns exactly the target." },
    ],
    refusals: [
      { code: "EXIT_DATE_ORDER", when: "The exit is not after the valuation date.", fix: "Correct one of the dates." },
      { code: "WHOLE_365_DAY_YEARS_REQUIRED", when: "The target is a yearly return and the dates are not whole 365-day years apart, or are more than 50 years apart.", fix: "Move the exit date, or use a multiple as the target." },
      { code: "DILUTION_DATE_ORDER", when: "A later round is out of order, or is not between the two dates.", fix: "Put the rounds in date order, before the exit." },
      { code: "TARGET_TERMS_REQUIRED", when: "A multiple was given a day count, or a yearly return was not.", fix: "Choose the kind of target again." },
      { code: "POSITIVE_INVESTMENT_REQUIRED", when: "The investment is zero.", fix: "Enter an amount above zero." },
    ],
    uncertainty: "None is measured. The result is one exact answer to one set of assumptions, so change the exit, the multiple and the dilution to see how far it moves. A range made that way is a sensitivity, not a confidence interval.",
    exampleCase: "reference-two-round-dilution",
    examplePaths: ["impliedPreMoneyMinor", "impliedPostMoneyMinor", "retention", "requiredCurrentOwnership", "requiredExitOwnership"],
  },
  "runway-1_0_0": {
    question: "On which day does cash first run short, given the hires and funding I plan?",
    notFor: ["Predicting revenue. Receipts change only by the monthly growth you type.", "Confirming a bank balance. The opening cash is what you entered."],
    timeBasis: "Whole calendar months from the first day of a month, and every payment on its own day. The end date is the first day not included. Month-end figures can hide a shortfall inside a month, so read the crossing date.",
    inputs: [
      ...CURRENCY.map((field) => ({ ...field, path: `cash.${field.path}` })),
      { path: "cash.startDate", label: "Start", unit: DATE, help: "The first day of a month." },
      { path: "cash.horizonMonths", label: "Months to project", unit: "Whole number, 1 to 120", help: "A shortfall after the last month is not reported." },
      { path: "cash.openingCashMinor", label: "Opening cash", unit: MONEY, help: "Cash at the start of the first day." },
      { path: "cash.thresholdMinor", label: "Cash floor", unit: MONEY, help: "The lowest balance you accept. The crossing is the first day strictly below it." },
      { path: "cash.monthlyReceiptsMinor", label: "Monthly receipts", unit: `${MONEY}, per month`, help: "First month. Received at month end, plus any delay." },
      { path: "cash.monthlyPaymentsMinor", label: "Monthly payments", unit: `${MONEY}, per month`, help: "Paid at every month end. Leave out the hires you list below." },
      { path: "cash.growthPpm", label: "Monthly growth of receipts", unit: PPM, help: `${ppmExample(30_000)} a month. Payments do not grow.` },
      { path: "cash.collectionDelayDays", label: "Days customers take to pay", unit: "Whole days", help: "Receipts due after the last day are reported as pending, not as cash." },
      { path: "cash.events[].id", label: "One-off name", unit: "Text", help: "Different for every one-off." },
      { path: "cash.events[].currency", label: "One-off currency", unit: "Three-letter code", help: "Must be the run's currency." },
      { path: "cash.events[].date", label: "One-off date", unit: DATE, help: "Must fall inside the run." },
      { path: "cash.events[].amountMinor", label: "One-off amount", unit: MONEY, help: "Positive for money in, negative for money out." },
      ...HIRES, ...FUNDING,
      { path: "fundingScenarioId", label: "Scenario name", unit: "Text", help: "A label only. It changes no figure and carries no probability." },
      ...FRESHNESS,
    ],
    steps: [
      "Check the age of the opening balance against the oldest you allow.",
      "Charge each hire by the days worked in each month, rounded half to even, and post it at month end.",
      "Post funding and one-offs on their own days.",
      "Post payments at each month end. Post receipts at month end plus the delay, then grow them for the next month.",
      "Walk the days in order. Closing balance = opening balance + money in − money out.",
      "Report the first day below the floor, and the first day at or below zero.",
    ],
    outputs: [
      { path: "projection.thresholdCrossing", label: "First day below the floor", unit: "Date, or not_reached", help: "A later recovery does not change it. Not reached means not within the months projected.", also: "cash short shortfall threshold" },
      { path: "projection.zeroCashCrossing", label: "First day with no cash", unit: "Date, or not_reached", help: "A balance of exactly zero counts.", also: "cash turns negative runs out shortfall broke" },
      { path: "projection.staticRunway", label: "Simple runway", unit: "Months, as a fraction", help: "Opening cash ÷ (monthly payments − monthly receipts). It ignores hires, funding and growth, so it can disagree with the dates above. Unbounded when receipts cover payments." },
      { path: "projection.currentNetBurnMinor", label: "Monthly burn", unit: `${MONEY}, per month`, help: "Payments less receipts in the first month, before hires." },
      { path: "projection.periods", label: "Each month", unit: "List", help: "Opening balance, money in, money out and closing balance." },
      { path: "projection.points", label: "Each day with a payment", unit: "List", help: "The daily record the crossing dates come from." },
      { path: "projection.pendingReceiptsMinor", label: "Receipts still owed at the end", unit: MONEY, help: "Earned, but due after the last day." },
      { path: "projection.reconciliationResidualMinor", label: "Check: balances add up", unit: MONEY, help: "Zero when opening cash plus all payments equals closing cash." },
      { path: "hiringCostByPeriodMinor", label: "Hiring cost in each month", unit: MONEY, help: "Already included in money out." },
      { path: "dataFreshness", label: "Age of the balance", unit: "Days, and fresh or stale", help: "How old the opening balance was on the start date." },
      { path: "warnings", label: "Warnings", unit: "List", help: "Says when a stale balance was allowed." },
      { path: "alertDeliveryStatus", label: "Alerts", unit: "Always not_measured", help: "This version sends no alert." },
      { path: "fundingScenarioId", label: "Scenario name", unit: "Text", help: "Repeated from the input." },
      { path: "staticRunwayBasis", label: "What the simple runway counts", unit: "Fixed text", help: "Recurring receipts and payments only." },
    ],
    refusals: [
      { code: "STALE_INPUT", when: "The balance is older than you allow and the choice is block.", fix: "Enter a newer balance and its date." },
      { code: "FUTURE_OBSERVATION", when: "The balance was seen after the start date.", fix: "Correct the date, or start the run later." },
      { code: "PERIOD_START_REQUIRED", when: "The start is not the first of a month.", fix: "Use the first day of the month." },
      { code: "HIRING_DATES", when: "A hire ends before starting, or falls outside the run.", fix: "Correct the hire's dates." },
      { code: "EVENT_OUTSIDE_HORIZON", when: "Funding or a one-off is dated outside the run.", fix: "Correct its date, or project more months." },
      { code: "FUNDING_AMOUNT", when: "A funding amount is zero or negative.", fix: "Enter an amount above zero, or remove the row." },
    ],
    uncertainty: "None is measured. Run a second scenario, such as later funding, and compare the two dates. Neither is more likely than the other as far as this model knows.",
    exampleCase: "reference-hires-and-seed",
    examplePaths: ["projection.thresholdCrossing.date", "projection.zeroCashCrossing.status", "projection.currentNetBurnMinor", "projection.staticRunway"],
  },
  "startup-1_0_0": {
    question: "How do customers, price, churn and hiring turn into revenue and cash for a monthly subscription business funded only by equity?",
    notFor: ["Annual contracts, deferred revenue, debt, taxes or capital spending.", "A forecast. Growth comes only from the leads and conversion you type."],
    timeBasis: "Whole calendar months from the first day of a month. Revenue is recognised in the month; cash arrives at month end plus the days customers take to pay.",
    inputs: [
      ...CURRENCY,
      { path: "startDate", label: "Start", unit: DATE, help: "The first day of a month." },
      { path: "openingCashMinor", label: "Opening cash", unit: MONEY, help: "Cash at the start of the first day." },
      { path: "thresholdMinor", label: "Cash floor", unit: MONEY, help: "The lowest balance you accept." },
      { path: "openingInvoices[].id", label: "Unpaid invoice", unit: "Text", help: "An invoice sent before the start." },
      { path: "openingInvoices[].dueDate", label: "Invoice due", unit: `${DATE}, or empty`, help: "Empty keeps it as money owed. It is never assumed to be paid." },
      { path: "openingInvoices[].unpaidMinor", label: "Invoice amount unpaid", unit: MONEY, help: "What is still owed." },
      { path: "openingInvoices[].currency", label: "Invoice currency", unit: "Three-letter code", help: "Must be the run's currency." },
      { path: "openingCustomers", label: "Opening customers", unit: "Whole customers", help: "Billed in the first month without churn." },
      { path: "monthlyPriceMinor", label: "Price per customer", unit: `${MONEY}, per month`, help: "The same for every customer." },
      { path: "churnPpm", label: "Monthly churn", unit: PPM, help: "Applied to every group of customers from the second month." },
      { path: "grossMarginPpm", label: "Gross margin", unit: PPM, help: "The rest of revenue is the cost of revenue." },
      { path: "collectionDelayDays", label: "Days customers take to pay", unit: "Whole days", help: "Counted from the end of the month billed." },
      { path: "periods[].leads", label: "Leads in the month", unit: "Whole number", help: "One row for each month projected." },
      { path: "periods[].conversionPpm", label: "Share of leads that buy", unit: PPM, help: "New customers are leads × this share, rounded half to even." },
      { path: "periods[].operatingExpenseMinor", label: "Operating expense", unit: `${MONEY}, for the month`, help: "Leave out the hires you list below." },
      ...HIRES, ...FUNDING,
      { path: "scenarioId", label: "Scenario name", unit: "Text", help: "A label only. It carries no probability." },
      ...FRESHNESS,
      { path: "contractPolicy", label: "Contract rule", unit: "Fixed", help: "Monthly, paid after the month, no deferred revenue." },
      { path: "financingPolicy", label: "Financing rule", unit: "Fixed", help: "Equity only, no debt." },
    ],
    steps: [
      "Keep each month's new customers as a group. From the second month, reduce every group by churn.",
      "Revenue = active customers × price. Cost of revenue = revenue × (1 − gross margin).",
      "Send one invoice at each month end and collect it after the delay.",
      "Pay the cost of revenue, operating expenses and hires at month end. Add funding on its day.",
      "Walk the days in order, as the runway model does, to find the first day below the floor.",
      "Net income = revenue − cost of revenue − operating expense − hires. Cash and money owed must equal equity every month.",
    ],
    outputs: [
      { path: "periods", label: "Each month", unit: "List", help: "Customers, bookings, revenue, costs, net income, cash collected, money owed, closing cash and equity. Three checks in each row are zero when the statements agree." },
      { path: "projection", label: "Cash by day", unit: "As in the runway guide", help: "Holds the first day below the floor and the first day with no cash." },
      { path: "additionalFundingToThresholdMinor", label: "Extra funding needed", unit: MONEY, help: "What would keep the lowest daily balance at the floor. Zero if it never goes below." },
      { path: "staticRunwayBasis", label: "What the simple runway counts", unit: "Fixed text", help: "The first month's operating cash, without equity." },
      { path: "openingInvoiceStates", label: "Earlier invoices", unit: "List", help: "When each is collected, or why it is not." },
      { path: "generatedInvoiceStates", label: "Invoices from this plan", unit: "List", help: "Those due after the last day stay as money owed." },
      { path: "dataFreshness", label: "Age of the balance", unit: "Days, and fresh or stale", help: "How old the opening balance was on the start date." },
      { path: "warnings", label: "Warnings", unit: "List", help: "Says when a stale balance was allowed." },
      { path: "forecastError", label: "Forecast error", unit: "Always unavailable", help: "There are no actual results to compare with." },
      { path: "scenarioId", label: "Scenario name", unit: "Text", help: "Repeated from the input." },
    ],
    refusals: [
      { code: "UNSUPPORTED_STARTUP_POLICY", when: "The plan has debt or deferred revenue.", fix: "This version cannot model it. Do not hide debt in another field." },
      { code: "STALE_INPUT", when: "The balance is older than you allow and the choice is block.", fix: "Enter a newer balance and its date." },
      { code: "PERIOD_START_REQUIRED", when: "The start is not the first of a month.", fix: "Use the first day of the month." },
      { code: "PERIOD_LIMIT", when: "There is no month, or more than 120.", fix: "Enter 1 to 120 months." },
    ],
    uncertainty: "None is measured. The model has never been fitted to a company's history, so it reports forecast error as unavailable rather than as zero.",
    exampleCase: "reference-cohorts-hire-equity",
    examplePaths: ["periods.0.recognizedRevenueMinor", "periods.0.closingCashMinor", "periods.1.recognizedRevenueMinor", "periods.1.receiptsMinor", "periods.1.closingCashMinor"],
  },
};

type Case = { id: string; input: Record<string, unknown>; observed?: unknown; reference?: string };
const SOURCES = {
  "vc-valuation-1_0_0": { declaration: vcDeclaration, account: vcAccount, study: vcStudy, studyId: "vc-valuation-2026-12-04" },
  "runway-1_0_0": { declaration: runwayDeclaration, account: runwayAccount, study: runwayStudy, studyId: "runway-2026-12-04" },
  "startup-1_0_0": { declaration: startupDeclaration, account: startupAccount, study: startupStudy, studyId: "startup-2026-12-04" },
} as const;

export function guideSources(versionId: string) {
  const source = Object.hasOwn(SOURCES, versionId) ? SOURCES[versionId as keyof typeof SOURCES] : null;
  if (!source) return null;
  const study = source.study as unknown as { cases: Case[] };
  const example = study.cases.find((row) => row.id === GUIDE_TEXT[versionId]!.exampleCase)!;
  return { declaration: source.declaration, account: source.account, studyId: source.studyId, example };
}

export const valueAt = (value: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | null | undefined)?.[key], value);

type Row = { definitionId: string; experimentId: string; slug: string; name: string; evidenceState: string; owner: string;
  declaredVersions: { version: string; sha256: string; owner: string | null }[]; routedApiVersions: string[] };
export type GuideMapRow = { catalogueId: string; slug: string; name: string; versionId: string | null; owner: string | null; page: string; pageShowsAnother: boolean;
  actions: "read" | "run"; guide: "current" | "withheld" | "none"; revision: number | null; revisedOn: string | null };

/** `vc-valuation-1.0.0` in a declaration is `vc-valuation-1_0_0` in the project API. */
export const apiVersion = (version: string) => version.replaceAll(".", "_");

/** One row for each version the project API can run, and one for every catalogue model it cannot. Nothing is typed by hand. */
export function guideMap(rows = (register as unknown as { models: Row[] }).models): GuideMapRow[] {
  return rows.flatMap((row) => (row.routedApiVersions.length ? row.routedApiVersions : [null]).map((versionId) => {
    const declared = row.declaredVersions.find((version) => apiVersion(version.version) === versionId);
    const entry = versionId ? guideEntry(versionId) : null, guide = versionId ? guideState(versionId, declared?.sha256 ?? null) : "none" as const;
    // A version shows its own owner, never the model's or another version's (#2324).
    const owner = versionId ? declared?.owner ?? "unassigned" : row.owner;
    return { catalogueId: row.experimentId, slug: row.slug, name: row.name, versionId, owner: owner === "unassigned" ? null : owner,
      // GF-M38's place in the public catalogue holds MDL-0007's calculator, which is another model (#1533 keeps them apart).
      page: INVENTORY.find((model) => model.sourceSlug === row.slug)?.slug ?? "", pageShowsAnother: row.experimentId === "GF-M38",
      actions: versionId ? "run" as const : "read" as const, guide, revision: entry?.revision ?? null, revisedOn: entry?.revisedOn ?? null };
  }));
}

export function guidePassages(): GuideHit[] {
  return guideMap().filter((row) => row.guide === "current").flatMap(({ versionId, catalogueId }, index) => {
    const text = GUIDE_TEXT[versionId!]!, entry = guideEntry(versionId!)!;
    const hit = (section: GuideSection, title: string, body: string, also?: string): GuideHit =>
      ({ title, also, where: `${entry.name} · ${catalogueId} · ${versionId}`, href: guideHref(versionId!, section), text: body });
    return [hit("purpose", `When to use it: ${entry.name}`, `${text.question} ${text.notFor.join(" ")}`),
      ...text.inputs.map((field) => hit("inputs", field.label, `Enter this input. ${field.unit}. ${field.help}`)),
      hit("steps", "How it is calculated", text.steps.join(" ")),
      ...text.outputs.map((field) => hit("outputs", field.label, `Result. ${field.unit}. ${field.help}`, field.also)),
      ...text.refusals.map((row) => hit("refusals", `Refused: ${row.code}`, `${row.when} ${row.fix}`)),
      hit("limits", "Limits and uncertainty", `${text.uncertainty} ${text.timeBasis}`),
      hit("example", "Worked example", "A recorded synthetic case with its inputs and result."),
      // The same steps for every version, so one answer is enough.
      ...(index === 0 ? [hit("reproduce", "Export and reproduce a run", "Export the evidence archive, verify it offline and run it again. Compare every output byte.")] : [])];
  });
}
