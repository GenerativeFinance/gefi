// Reads the recorded GF-M78 number check (#1552) for the Board and LP Report Generator page. The records come from
// platform/evaluation/report_figures_view.py. The page shows the recorded text; the arithmetic here only refuses a
// record whose figures do not follow from its own input.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./report-figures-observed.json" with { type: "json" };

export const REPORT_FIGURES_SLUG = "board-lp-report-generator";
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.string().regex(/^[a-f0-9]{40}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ident = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const whole = z.string().regex(/^(0|-?[1-9]\d*)$/);
const positive = z.string().regex(/^(0|[1-9]\d*)$/);
const decimal = z.string().regex(/^-?(0|[1-9]\d*)(\.\d*[1-9])?$/);
const currency = z.string().regex(/^[A-Z]{3}$/);

const blob = z.object({ json: z.string(), sha256: digest }).strict();
const source = z.object({ path: z.string(), sourceRevision: revision, sha256: digest }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.report-figures-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(source).min(1),
  study: z.object({ id: z.literal("lp-report-facts-2026-12-04"), inputs: source, observed: source }).strict(),
  plan: z.object({ path: z.string(), sha256: digest }).strict(),
  cases: z.array(z.object({ id: ident, label: z.string().min(1), input: blob, outcome: blob }).strict()).length(6),
}).strict();

const flow = z.object({ id: ident, date: day, contributionMinor: positive, distributionMinor: positive, currency }).strict();
const side = <T extends string>(basis: T) =>
  z.object({ basis: z.literal(basis), residualValueMinor: positive, markDate: day, flows: z.array(flow).min(1) }).strict();
const period = z.object({ start: day, end: day }).strict();
const inputSchema = z.object({
  requestedAssurance: z.enum(["none", "proof_required"]), reportingPeriod: period, investorScope: ident,
  markSnapshot: z.object({ id: ident, supersededId: ident.nullable(), supersededNetResidualValueMinor: positive.nullable() }).strict(),
  performance: z.object({
    currency, minorDigits: z.number().int().min(0).max(6), asOfDate: day, maxMarkAgeDays: z.number().int().min(0),
    stalePolicy: z.literal("block"), markPolicy: z.literal("carry_mark_to_asof_with_age"),
    gross: side("portfolio_before_fund_fees_expenses_carry"), net: side("investor_after_all_fees_expenses_carry"),
  }).strict(),
  investors: z.array(z.object({ id: ident, paidInMinor: positive, distributedMinor: positive, residualValueMinor: positive }).strict()).min(1),
  ratioPlaces: z.number().int().min(0).max(12),
}).strict();
type Input = z.infer<typeof inputSchema>;

const METRICS = {
  paid_in: "Paid in",
  distributed: "Paid out",
  residual_value: "Value still held, as marked",
  dpi: "Paid out ÷ paid in (DPI)",
  rvpi: "Value still held ÷ paid in (RVPI)",
  tvpi: "Paid out plus value still held ÷ paid in (TVPI)",
  irr: "Annual rate of return (IRR)",
  reconciliation_residual: "Difference between investor amounts and the fund total",
  mark_correction: "Change from the replaced mark",
} as const;
const fact = z.object({
  id: ident, metric: z.enum(Object.keys(METRICS) as [keyof typeof METRICS]), value: decimal,
  unit: z.enum(["currency_amount", "multiple", "annual_rate_decimal"]), currency: currency.nullable(),
  basis: z.literal("historical"), severity: z.enum(["normal", "critical"]), missingReason: z.null(), qualifiers: z.array(z.string()),
}).strict();
type Fact = z.infer<typeof fact>;

const meta = {
  model: z.literal("GF-M78"), modelVersion: z.literal("lp-report-facts-1.0.0"), configurationSha256: digest,
  experimentStatus: z.literal("not_run"), assurance: z.literal("unsupported_complete_workload"),
  sourceIdentityStatus: z.literal("caller_declared_not_registry_verified"),
};
const computedSchema = z.object({
  ...meta, projectionVersion: z.string(), computationStatus: z.literal("computed"), performanceModelVersion: z.string(),
  currency, minorDigits: z.number().int(), investorScope: ident, markSnapshotId: ident, supersededMarkSnapshotId: ident.nullable(),
  markCorrectionMinor: whole.nullable(),
  allocationResidualsMinor: z.object({ paidIn: whole, distributed: whole, residualValue: whole }).strict(),
  reconciliationStatus: z.enum(["engine_reconciled", "failed"]),
  periodAlignment: z.object({ status: z.literal("same_dates"), grossOnly: z.array(z.string()).length(0), netOnly: z.array(z.string()).length(0) }).strict(),
  groundingPayload: z.object({ period, facts: z.array(fact).min(1), paragraphs: z.array(z.unknown()).length(0), limitations: z.array(z.string()).min(1) }).strict(),
  groundingPayloadSha256: digest, distribution: z.literal("not_performed"), standardsCertification: z.literal("not_established"),
}).strict();
const outcomeSchema = z.union([
  computedSchema,
  z.object({ ...meta, computationStatus: z.literal("blocked"), code: z.literal("UNSUPPORTED_CAPABILITY") }).strict(),
  z.object({ errorCode: z.literal("INVESTOR_SCOPE_UNKNOWN"), field: ident }).strict(),
]);

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function unpack(value: { json: string; sha256: string }): unknown {
  if (sha(value.json) !== value.sha256) throw new Error("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}
const disagree = (): never => { throw new Error("The recorded figures do not agree with their input."); };
const absolute = (value: bigint) => (value < 0n ? -value : value);

/** n / d as decimal text with at most `places` places, half to even, without trailing zeros. `exact` is false when rounded. */
export function ratioDecimal(n: bigint, d: bigint, places: number): { text: string; exact: boolean } {
  const scaled = absolute(n) * 10n ** BigInt(places);
  let q = scaled / d;
  const rest = scaled % d;
  if (2n * rest > d || (2n * rest === d && q % 2n === 1n)) q += 1n;
  const digits = q.toString().padStart(places + 1, "0");
  const fraction = digits.slice(digits.length - places).replace(/0+$/, "");
  const text = digits.slice(0, digits.length - places) + (places && fraction ? `.${fraction}` : "");
  return { text: n < 0n && q !== 0n ? `-${text}` : text, exact: rest === 0n };
}

type Totals = { paidIn: bigint; distributed: bigint; residualValue: bigint };
const KEYS = ["paidIn", "distributed", "residualValue"] as const;
const PLAIN: Record<(typeof KEYS)[number], string> = { paidIn: "paid in", distributed: "paid out", residualValue: "value still held" };

/** The recorded rate must be where the present value of the dated cash flows changes sign. */
function rateFits(flows: Input["performance"]["net"]["flows"], residual: bigint, asOf: string, rate: string, places: number) {
  const at = (r: number) => {
    const from = Date.parse(flows[0].date);
    const years = (date: string) => (Date.parse(date) - from) / 86_400_000 / 365;
    return flows.reduce((sum, row) => sum + Number(BigInt(row.distributionMinor) - BigInt(row.contributionMinor)) * (1 + r) ** -years(row.date), 0)
      + Number(residual) * (1 + r) ** -years(asOf);
  };
  const step = 0.51 * 10 ** -places;
  return at(Number(rate) - step) > 0 && at(Number(rate) + step) < 0;
}

/** Every fact the record must hold, worked out from the case's own input. Rates are checked separately. */
function expectedFacts(input: Input, series: Record<"gross" | "net", Totals>, difference: bigint) {
  const { minorDigits, currency: code } = input.performance;
  const snapshot = input.markSnapshot.id;
  const money = (minor: bigint) => ratioDecimal(minor, 10n ** BigInt(minorDigits), minorDigits).text;
  type Expected = Pick<Fact, "id" | "metric" | "unit" | "currency" | "severity" | "qualifiers"> & { value: string | null };
  const rows: Expected[] = [];
  const add = (id: string, metric: Fact["metric"], value: string | null, unit: Fact["unit"], qualifiers: string[], severity: Fact["severity"] = "normal") =>
    rows.push({ id: `${id}-${snapshot}`, metric, value, unit, currency: unit === "currency_amount" ? code : null, severity, qualifiers: qualifiers.sort() });
  const addSeries = (name: string, fees: "gross" | "net", totals: Totals) => {
    const split = { distributed: ["performance_metric", "realised"], residual_value: ["performance_metric", "unrealised"], none: [] };
    add(`paid_in-${name}`, "paid_in", money(totals.paidIn), "currency_amount", [fees]);
    add(`distributed-${name}`, "distributed", money(totals.distributed), "currency_amount", [fees, ...split.distributed]);
    add(`residual_value-${name}`, "residual_value", money(totals.residualValue), "currency_amount", [fees, ...split.residual_value]);
    for (const [metric, top, labels] of [
      ["dpi", totals.distributed, split.distributed], ["rvpi", totals.residualValue, split.residual_value],
      ["tvpi", totals.distributed + totals.residualValue, ["realised_plus_unrealised"]],
    ] as const) {
      if (totals.paidIn <= 0n) return disagree();
      const ratio = ratioDecimal(top, totals.paidIn, input.ratioPlaces);
      add(`${metric}-${name}`, metric, ratio.text, "multiple", [fees, ...labels, ...(ratio.exact ? [] : [`rounded_half_even_${input.ratioPlaces}dp`])]);
    }
  };
  for (const fees of ["gross", "net"] as const) {
    if (input.investorScope === "fund") addSeries(`fund-${fees}`, fees, series[fees]);
    add(`irr-fund-${fees}`, "irr", null, "annual_rate_decimal", [fees, "realised_plus_unrealised", "act365f", "bracketed_root_midpoint", `rounded_half_even_${input.ratioPlaces}dp`]);
  }
  const investor = input.investors.find((row) => row.id === input.investorScope);
  if (investor) addSeries(`${investor.id}-net`, "net", { paidIn: BigInt(investor.paidInMinor), distributed: BigInt(investor.distributedMinor), residualValue: BigInt(investor.residualValueMinor) });
  add("reconciliation-residual", "reconciliation_residual", money(difference), "currency_amount",
    ["investor_allocations_vs_net_fund", ...(difference ? ["adverse", "reconciliation_failed"] : [])], difference ? "critical" : "normal");
  const { supersededId, supersededNetResidualValueMinor: old } = input.markSnapshot;
  if (supersededId !== null && old !== null)
    add("mark-correction", "mark_correction", money(series.net.residualValue - BigInt(old)), "currency_amount", ["corrected_mark", "net", "unrealised", `supersedes_${supersededId}`], "critical");
  return rows;
}

function figureRow(item: Fact, scope: string) {
  const has = (label: string) => item.qualifiers.includes(label);
  const rounded = item.qualifiers.find((label) => /^rounded_half_even_\d+dp$/.test(label))?.match(/\d+/)?.[0];
  const fundRate = item.metric === "irr";
  const check = item.metric === "reconciliation_residual";
  return {
    id: item.id,
    figure: METRICS[item.metric],
    value: item.value,
    unit: item.unit === "currency_amount" ? item.currency! : item.unit === "multiple" ? "times paid in" : "a year, as a decimal",
    whose: check ? "All investors against the fund" : fundRate || scope === "fund" || item.metric === "mark_correction" ? "Fund" : `Investor ${scope}`,
    fees: has("gross") ? "Gross: before fund fees and carry" : "Net: after fees and carry",
    cash: has("realised_plus_unrealised") ? "Both: cash paid out and marked value" : has("realised") ? "Realised: cash paid out" : has("unrealised") ? "Unrealised: a marked value" : "Not split",
    rounding: rounded ? `Rounded to ${rounded} decimal places, an exact half to the even digit` : "Exact",
    finding: item.severity !== "critical" ? "None" : check ? "Critical: amounts do not add up" : "Critical: the mark was corrected",
  };
}

function decodeCase(item: z.infer<typeof reportSchema>["cases"][number]) {
  const input = inputSchema.parse(unpack(item.input));
  const outcome = outcomeSchema.parse(unpack(item.outcome));
  const { performance, investorScope: scope, markSnapshot } = input;
  const shared = {
    id: item.id, label: item.label, inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256,
    period: input.reportingPeriod, scope: scope === "fund" ? "The whole fund" : `Investor ${scope}`, mark: markSnapshot.id,
  };
  const known = scope === "fund" || input.investors.some((row) => row.id === scope);
  if ("errorCode" in outcome) {
    if (known || input.requestedAssurance !== "none" || outcome.field !== scope) disagree();
    return { ...shared, kind: "refused" as const, reason: `Refused: ${scope} is not one of the investors in this case, so no figures were produced.` };
  }
  if (outcome.computationStatus === "blocked") {
    if (input.requestedAssurance !== "proof_required") disagree();
    return { ...shared, kind: "blocked" as const, reason: "Blocked: a full proof of the calculation was asked for. The code does not support that, so no figures were produced." };
  }
  if (!known || input.requestedAssurance !== "none") disagree();
  const totals = (from: Input["performance"]["gross"] | Input["performance"]["net"]): Totals => ({
    paidIn: from.flows.reduce((sum, row) => sum + BigInt(row.contributionMinor), 0n),
    distributed: from.flows.reduce((sum, row) => sum + BigInt(row.distributionMinor), 0n),
    residualValue: BigInt(from.residualValueMinor),
  });
  const series = { gross: totals(performance.gross), net: totals(performance.net) };
  const invested: Totals = { paidIn: 0n, distributed: 0n, residualValue: 0n };
  for (const row of input.investors) for (const key of KEYS) invested[key] += BigInt(row[`${key}Minor`]);
  const gaps = KEYS.map((key) => ({ key, gap: invested[key] - series.net[key] }));
  // The recorded difference is the sum of the absolute gaps, so opposite gaps never cancel.
  const difference = gaps.reduce((sum, row) => sum + absolute(row.gap), 0n);
  if (gaps.some(({ key, gap }) => outcome.allocationResidualsMinor[key] !== gap.toString())) disagree();
  if ((outcome.reconciliationStatus === "failed") !== (difference !== 0n)) disagree();
  const correction = markSnapshot.supersededNetResidualValueMinor === null ? null : series.net.residualValue - BigInt(markSnapshot.supersededNetResidualValueMinor);
  if ((correction === null) !== (markSnapshot.supersededId === null) || outcome.markCorrectionMinor !== (correction?.toString() ?? null)) disagree();
  const { period: reported, facts } = outcome.groundingPayload;
  if (outcome.currency !== performance.currency || outcome.minorDigits !== performance.minorDigits || outcome.investorScope !== scope
    || outcome.markSnapshotId !== markSnapshot.id || outcome.supersededMarkSnapshotId !== markSnapshot.supersededId
    || reported.start !== input.reportingPeriod.start || reported.end !== input.reportingPeriod.end || performance.asOfDate !== reported.end) disagree();
  const expected = expectedFacts(input, series, difference);
  if (expected.length !== facts.length) disagree();
  facts.forEach((item, index) => {
    const want = expected[index];
    if (item.id !== want.id || item.metric !== want.metric || item.unit !== want.unit || item.currency !== want.currency || item.severity !== want.severity
      || item.qualifiers.join() !== want.qualifiers.join() || (want.value !== null && item.value !== want.value)) disagree();
    if (want.value === null) {
      const from = performance[item.qualifiers.includes("gross") ? "gross" : "net"];
      if (!rateFits(from.flows, BigInt(from.residualValueMinor), performance.asOfDate, item.value, input.ratioPlaces)) disagree();
    }
  });
  const money = (minor: bigint) => `${ratioDecimal(minor, 10n ** BigInt(performance.minorDigits), performance.minorDigits).text} ${performance.currency}`;
  return {
    ...shared, kind: "computed" as const,
    rows: facts.map((item) => figureRow(item, scope)),
    investorOnly: scope !== "fund",
    mismatch: difference === 0n ? null : {
      apart: money(difference),
      lines: gaps.filter((row) => row.gap !== 0n).map(({ key }) => ({ key, text: `${PLAIN[key][0].toUpperCase()}${PLAIN[key].slice(1)}: investors add up to ${money(invested[key])}, the fund total is ${money(series.net[key])}.` })),
    },
    correction: correction === null ? null : {
      amount: money(correction), replaces: markSnapshot.supersededId!, before: money(BigInt(markSnapshot.supersededNetResidualValueMinor!)), after: money(series.net.residualValue),
    },
  };
}

export function decodeReportFigures(raw: unknown, selection?: string | string[]) {
  if (Array.isArray(selection)) throw new Error("The address names more than one report figure case.");
  const report = reportSchema.parse(raw);
  // Every case is checked, so a page never shows one good case from a file that fails elsewhere.
  const cases = report.cases.map(decodeCase);
  if (new Set(cases.map((item) => item.id)).size !== cases.length) throw new Error("A report figure case is recorded twice.");
  const shown = selection === undefined ? cases[0] : cases.find((item) => item.id === selection);
  if (!shown) throw new Error("The address names a report figure case that is not recorded.");
  return { shown, producers: report.producers, study: report.study, plan: report.plan };
}
export type ReportFigures = ReturnType<typeof decodeReportFigures>;

/** The choices, for the form. They stay available when the address names a case that is not recorded. */
export const REPORT_FIGURE_CASES = observed.cases.map(({ id, label }) => ({ id, label }));

export function readReportFigures(selection?: string | string[]) {
  try { return { kind: "ready" as const, value: decodeReportFigures(observed, selection) }; }
  catch (error) {
    const message = error instanceof z.ZodError || !(error instanceof Error) ? "The recorded report figures could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}
