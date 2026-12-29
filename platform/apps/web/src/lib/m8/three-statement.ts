// Reads the recorded three-statement reference (#1542) for the builder page. Nothing is calculated here beyond checking
// that recorded totals agree. The records come from platform/evaluation/three_statement_view.py.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./three-statement-observed.json" with { type: "json" };
import { formatMinor } from "./report-format.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const minor = z.string().regex(/^-?(0|[1-9]\d*)$/);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const INCOME = ["revenueMinor", "costOfSalesMinor", "operatingExpenseMinor", "depreciationMinor", "operatingProfitMinor", "interestMinor", "taxMinor", "netIncomeMinor"] as const;
const FLOW = ["openingCashMinor", "netIncomeMinor", "depreciationMinor", "workingCapitalMinor", "operationsMinor", "investingMinor", "debtRepaymentMinor", "revolverMinor", "financingMinor", "closingCashMinor"] as const;
const POSITION = ["cashMinor", "receivablesMinor", "inventoryMinor", "ppeMinor", "payablesMinor", "termMinor", "revolverMinor", "paidInMinor", "retainedMinor"] as const;
const amounts = <K extends string>(keys: readonly K[]) =>
  z.object(Object.fromEntries(keys.map((key) => [key, minor])) as Record<K, typeof minor>).strict();
const SHEET = [...POSITION, "totalAssetsMinor", "totalLiabilitiesAndEquityMinor"] as const;

const inputSchema = z.object({
  modelId: z.string(), currency: z.literal("USD"), minorDigits: z.literal(0),
  sources: amounts(["newDebtMinor", "newEquityMinor", "cashUsedMinor"]),
  uses: amounts(["repayDebtMinor", "assetPurchaseMinor", "feesMinor"]),
  terms: z.object({ minimumCashMinor: minor, revolverLimitMinor: minor, interestBps: z.number().int() }).passthrough(),
  periods: z.array(z.object({ id: z.string() }).passthrough()).min(1),
}).passthrough();
const resultSchema = z.object({
  version: z.string(), modelId: z.string(), currency: z.literal("USD"), minorDigits: z.literal(0), sourcesAndUsesMinor: minor,
  opening: amounts(POSITION),
  periods: z.array(z.object({
    id: z.string(), income: amounts(INCOME), cashFlow: amounts(FLOW), balanceSheet: amounts(SHEET), interestIterations: z.number().int().min(0),
  }).strict()).min(1),
  assumptions: z.array(z.string()).min(1),
}).strict();
const outcomeSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("computed"), result: resultSchema }).strict(),
  z.object({
    status: z.literal("refused"), field: z.string(),
    code: z.enum(["SOURCES_USES_BREAK", "REVOLVER_LIMIT_EXCEEDED", "INTEREST_LOOP_NOT_CONVERGED"]),
  }).strict(),
]);
const reportSchema = z.object({
  schema: z.literal("gefi.three-statement-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producer: z.object({ path: z.string(), sourceRevision: z.string().regex(/^[a-f0-9]{40}$/), version: z.string(), sha256: digest }).strict(),
  plan: z.object({ path: z.string(), sha256: digest }).strict(),
  cases: z.array(z.object({ id: z.string(), label: z.string(), changed: z.array(z.string()), input: blob, outcome: blob }).strict()).min(1),
}).strict();

// The builder journey's own address values, including the way back from the worked example (learning-context.ts).
const JOURNEY_KEYS = ["run", "compare", "model", "source", "from-run", "from-view", "from-compare", "metric"];
/** The single-valued journey parameters to carry, so choosing a statement case changes nothing else on the page. */
export const journeyValues = (params: Record<string, string | string[] | undefined>) =>
  JOURNEY_KEYS.flatMap((key): [string, string][] => { const value = params[key]; return typeof value === "string" ? [[key, value]] : []; });

export type StatementResult = z.infer<typeof resultSchema>;
export type StatementCheck = { name: string; state: "Passes" | "Fails" | "Not reached"; detail: string };
export const DEFAULT_STATEMENT_CASE = "worked-case";
export const STATEMENT_CASES = observed.cases.map(({ id, label }) => ({ id, label }));

function unpack(value: z.infer<typeof blob>): unknown {
  if (createHash("sha256").update(value.json).digest("hex") !== value.sha256) throw new Error("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}
const total = (values: string[]) => values.reduce((sum, value) => sum + BigInt(value), 0n);

/** "Y1" → "Year 1". */
export const periodName = (id: string) => id.replace(/^Y(?=\d+$)/, "Year ");
/** Whole dollars, as recorded: "9875" → "USD 9,875". */
export const statementMoney = (value: string) => formatMinor(value, 0, "USD");

function assertAgrees(input: z.infer<typeof inputSchema>, result: StatementResult, version: string) {
  const fail = (): never => { throw new Error("The recorded statements do not agree with each other."); };
  if (result.version !== version || result.modelId !== input.modelId) fail();
  if (result.periods.map((row) => row.id).join() !== input.periods.map((row) => row.id).join()) fail();
  if (total(Object.values(input.sources)) !== BigInt(result.sourcesAndUsesMinor) || total(Object.values(input.uses)) !== BigInt(result.sourcesAndUsesMinor)) fail();
  let cash = result.opening.cashMinor;
  for (const { cashFlow, balanceSheet: sheet } of result.periods) {
    if (cashFlow.openingCashMinor !== cash || sheet.cashMinor !== cashFlow.closingCashMinor) fail();
    if (total([cashFlow.openingCashMinor, cashFlow.operationsMinor, cashFlow.investingMinor, cashFlow.financingMinor]) !== BigInt(cashFlow.closingCashMinor)) fail();
    if (total([sheet.cashMinor, sheet.receivablesMinor, sheet.inventoryMinor, sheet.ppeMinor]) !== BigInt(sheet.totalAssetsMinor)) fail();
    if (total([sheet.payablesMinor, sheet.termMinor, sheet.revolverMinor, sheet.paidInMinor, sheet.retainedMinor]) !== BigInt(sheet.totalLiabilitiesAndEquityMinor)) fail();
    if (sheet.totalAssetsMinor !== sheet.totalLiabilitiesAndEquityMinor) fail();
    cash = cashFlow.closingCashMinor;
  }
}

const CHECKS = ["Money raised equals money used", "Interest settles within the credit line", "Cash carries forward", "Balance sheet balances"];
const REFUSALS = {
  SOURCES_USES_BREAK: {
    failed: 0, heading: "Results withheld: money raised does not equal money used",
    reason: () => "The two sides must match before any statement is prepared.",
    detail: () => "The two sides differ",
  },
  REVOLVER_LIMIT_EXCEEDED: {
    failed: 1, heading: "Results withheld: the plan needs more than the credit line",
    reason: (period: string) => `In ${period}, holding the minimum cash needs more borrowing than the credit line allows.`,
    detail: (period: string) => `${period} needs more than the limit`,
  },
  INTEREST_LOOP_NOT_CONVERGED: {
    failed: 1, heading: "Results withheld: the interest calculation never settles",
    reason: (period: string) => `In ${period}, more borrowing adds interest, which needs still more borrowing. No last guess is shown.`,
    detail: (period: string) => `${period} does not settle`,
  },
} as const;

const INPUT_NAMES: Record<string, string> = {
  "terms.minimumCashMinor": "Minimum cash", "terms.revolverLimitMinor": "Credit line limit", "terms.interestBps": "Interest rate a year", "sources.newEquityMinor": "New equity",
};
function changedInputs(changed: string[], input: z.infer<typeof inputSchema>) {
  return changed.map((path) => {
    const [group, key] = path.split(".");
    const value = (input[group] as Record<string, string | number> | undefined)?.[key];
    if (value === undefined || !INPUT_NAMES[path]) throw new Error("A changed input is not recorded.");
    return { name: INPUT_NAMES[path], value: key === "interestBps" ? `${Number(value) / 100}%` : statementMoney(String(value)) };
  });
}

function computedChecks(result: StatementResult): StatementCheck[] {
  const settled = result.periods.filter((row) => row.interestIterations > 0)
    .map((row) => `${periodName(row.id)} after ${row.interestIterations} ${row.interestIterations === 1 ? "pass" : "passes"}`);
  const difference = (row: StatementResult["periods"][number]) =>
    statementMoney((BigInt(row.balanceSheet.totalAssetsMinor) - BigInt(row.balanceSheet.totalLiabilitiesAndEquityMinor)).toString());
  const details = [
    `${statementMoney(result.sourcesAndUsesMinor)} raised and used`,
    settled.length ? settled.join("; ") : "No borrowing on the credit line",
    result.periods.map((row) => `${periodName(row.id)} closes at ${statementMoney(row.cashFlow.closingCashMinor)}`).join("; "),
    result.periods.map((row) => `${periodName(row.id)} difference ${difference(row)}`).join("; "),
  ];
  return CHECKS.map((name, index) => ({ name, state: "Passes", detail: details[index] }));
}

export function decodeThreeStatement(raw: unknown, selection?: string | string[]) {
  if (Array.isArray(selection)) throw new Error("The address names more than one case.");
  const report = reportSchema.parse(raw);
  const record = report.cases.find((item) => item.id === (selection ?? DEFAULT_STATEMENT_CASE));
  if (!record) throw new Error("The address names a case that is not recorded.");
  const input = inputSchema.parse(unpack(record.input));
  const outcome = outcomeSchema.parse(unpack(record.outcome));
  const shared = { id: record.id, label: record.label, changes: changedInputs(record.changed, input), producer: report.producer, plan: report.plan,
    inputSha256: record.input.sha256, outcomeSha256: record.outcome.sha256 };
  if (outcome.status === "refused") {
    const refusal = REFUSALS[outcome.code];
    const period = periodName(outcome.field);
    const checks = CHECKS.map((name, index): StatementCheck => index === refusal.failed ? { name, state: "Fails", detail: refusal.detail(period) }
      : index < refusal.failed ? { name, state: "Passes", detail: "Checked before the refusal" } : { name, state: "Not reached", detail: "No figure is shown" });
    return { ...shared, status: "refused" as const, code: outcome.code, heading: refusal.heading, reason: refusal.reason(period), checks };
  }
  assertAgrees(input, outcome.result, report.producer.version);
  return { ...shared, status: "computed" as const, heading: "Yes: cash carries forward and the balance sheet balances",
    sources: input.sources, uses: input.uses, result: outcome.result, checks: computedChecks(outcome.result) };
}

export function readThreeStatement(selection?: string | string[]) {
  try { return { kind: "ready" as const, value: decodeThreeStatement(observed, selection) }; }
  catch (error) {
    // Schema and digest failures get one plain sentence; the page never shows part of a record.
    const message = error instanceof z.ZodError || !(error instanceof Error) ? "The recorded case could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}
