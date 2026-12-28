// Reads the recorded credit outcome checks (#1561) for the allowance page. Nothing is calculated here beyond checking that
// the recorded counts and amounts agree with each other. The records come from platform/evaluation/credit_outcome_view.py.
// The concentration study is a retained attempt copied byte for byte; it is read separately and never re-run.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./credit-outcome-observed.json" with { type: "json" };
import { formatMinor } from "./report-format.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.string().regex(/^[a-f0-9]{40}$/);
const whole = z.string().regex(/^-?(0|[1-9]\d*)$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const count = z.number().int().min(0);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const exact = z.object({ numerator: whole, denominator: z.string().regex(/^[1-9]\d*$/) }).strict();
const refused = z.object({ status: z.literal("refused"), code: z.string(), field: z.string() }).strict();
const computed = <T extends z.ZodType>(result: T) => z.object({ status: z.literal("computed"), result }).strict();
const record = z.object({ id: z.string(), label: z.string(), changed: z.array(z.string()), input: blob, outcome: blob }).strict();

const exitsInput = z.object({ origin: day, horizonEnd: day, dataAsOf: day, loans: z.array(z.object({ loanId: z.string() }).passthrough()).min(1) }).strict();
const exitsResult = z.object({
  scope: z.literal("research_fixed_horizon"), denominator: count, defaults: count, prepayments: count, activeAtHorizon: count, unknownAtHorizon: count,
  riskSets: z.array(z.object({ date: day, atRisk: count, events: z.partialRecord(z.enum(["default", "prepay", "active", "censored"]), count) }).strict()),
  observedDefaultIncidence: exact.nullable(), incidenceStatus: z.enum(["complete", "inconclusive_incomplete_follow_up"]),
  hypotheticalNetDefaultUnderPrepaymentCensoring: exact.nullable(), netDefaultAssumption: z.string(),
}).strict();
const entry = z.object({ id: z.string(), kind: z.enum(["recovery", "expense"]), cashOn: day, availableOn: day, amountMinor: whole }).strict();
const workoutInput = z.object({
  currency: z.string(), minorDigits: z.number().int().min(0), exposureAtDefaultMinor: whole, defaultOn: day, asOf: day, annualRate: z.string().regex(/^0\.\d+$/),
  entries: z.array(entry), resolution: z.object({ resolvedOn: day, availableOn: day }).strict().nullable(),
}).strict();
const workoutResult = z.object({
  currency: z.string(), minorDigits: z.number().int().min(0), basis: z.literal("simple_act_365_at_default"), exposureAtDefaultMinor: whole,
  included: z.array(entry.extend({ presentValueMinor: exact }).strict()), excludedEntryIds: z.array(z.string()),
  nominalRecoveryMinor: whole, nominalExpenseMinor: whole, netPresentRecoveryMinor: exact,
  workoutStatus: z.enum(["resolved", "unresolved"]), realizedLossMinor: exact.nullable(), realizedLgd: exact.nullable(),
}).strict();
const ROW_STATUS = {
  observed: "Usable",
  borrower_group_outside_declared_split: "Withheld: the borrower group belongs to the other set",
  immature_horizon: "Withheld: the period had not finished by the data date",
  outcome_unavailable_at_cutoff: "Withheld: the outcome was not published in time",
  duplicate_facility: "Withheld: the facility appears twice",
  feature_amendment_after_origin: "Withheld: the loan details were changed after it started",
  future_origination: "Withheld: the loan starts after the data date",
} as const;
type RowStatus = keyof typeof ROW_STATUS;
const rowStatus = z.enum(Object.keys(ROW_STATUS) as [RowStatus, ...RowStatus[]]);
const split = z.enum(["training", "holdout"]);
const admissionInput = z.object({ trainingCutoff: day, dataAsOf: day, horizonMonths: z.number().int(), holdoutBorrowerGroupIds: z.array(z.string()), facilities: z.array(z.unknown()).min(1) }).strict();
const admissionResult = z.object({
  version: z.string(), scope: z.literal("research_population_audit"), horizonMonths: z.number().int(), trainingCutoff: day, dataAsOf: day,
  status: z.enum(["scoring_population_available", "inconclusive_empty_split"]),
  admittedBorrowerGroups: z.object({ training: z.array(z.string()), holdout: z.array(z.string()) }).strict(),
  byVintage: z.array(z.object({ split, vintage: z.string().regex(/^\d{4}-\d{2}$/), sourceRows: count, defaults: count.optional() }).catchall(count)),
  records: z.array(z.object({
    sourceIndex: count, facilityId: z.string(), borrowerGroupId: z.string(), vintage: z.string(), split, label: z.union([z.literal(0), z.literal(1)]).nullable(),
    status: rowStatus, labelAvailableOn: day.optional(),
  }).strict()),
}).strict();

const fraction = z.string().regex(/^(0|[1-9]\d*)(\/[1-9]\d*)?$/);
const measures = z.object({ expectedLoss: fraction, var99: fraction, expectedShortfall99: fraction }).strict();
const studyCase = z.object({
  status: z.enum(["passed", "failed"]), seed: z.number(), portfolioExposureMinor: z.number().int().positive(), largestExposureMinor: z.number().int().positive(),
  paths: z.number().int().positive(), exact: measures, observed: measures, absoluteError: measures, limits: measures,
  sampleDefaultedExposureHistogramMinor: z.record(z.string(), count),
}).strict();
const attemptSchema = z.object({
  id: z.literal("credit-concentration-v1"), scope: z.literal("synthetic_numerical_validation"), status: z.enum(["passed", "failed"]),
  cases: z.record(z.string(), studyCase), registrationRevision: revision, sourceRevision: revision, protocolSha256: digest, runnerSha256: digest,
  environment: z.object({ python: z.string(), platform: z.string() }).strict(),
}).strict();
const decimal = z.string().regex(/^(0|1)(\.\d+)?$/);
const protocolSchema = z.object({
  id: z.literal("credit-concentration-v1"), experimentId: z.literal("GF-M06-CC"), borrowerPd: decimal, lossSeverity: decimal,
  population: z.record(z.string(), z.array(z.number().int().positive()).min(1)), commonShockProbability: z.record(z.string(), decimal),
  sample: z.object({ seed: z.number().int(), pathsPerCase: z.number().int().positive() }).passthrough(),
}).passthrough();

const pinnedFile = z.object({ path: z.string(), sha256: digest }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.credit-outcome-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(pinnedFile.extend({ sourceRevision: revision }).strict()).min(2), admissionVersion: z.string(), plan: pinnedFile,
  exits: z.array(record).min(1), workouts: z.array(record).min(1), admission: z.object({ input: blob, outcome: blob }).strict(),
  retainedStudy: pinnedFile.extend({ json: z.string(), protocol: pinnedFile.extend({ json: z.string() }).strict(), runner: pinnedFile }).strict(),
}).strict();
type Report = z.infer<typeof reportSchema>;

export const CREDIT_CHECKS = [
  { id: "exits", label: "How 100 loans left: default, early repayment or still active" },
  { id: "recoveries", label: "When the recovery arrives" },
  { id: "rows", label: "Which rows may be counted" },
] as const;
export type CreditCheck = (typeof CREDIT_CHECKS)[number]["id"];
export const DEFAULT_CREDIT_CHECK: CreditCheck = "exits";
/** The allowance page's own two address values, carried so choosing a credit check leaves the allowance result as it is. */
export const allowanceValues = (params: Record<string, string | string[] | undefined>) =>
  (["case", "compare"] as const).flatMap((key): [string, string][] => { const value = params[key]; return typeof value === "string" ? [[key, value]] : []; });

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function unpack(value: { json: string; sha256: string }): unknown {
  if (sha(value.json) !== value.sha256) throw new Error("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}
const disagree = (): never => { throw new Error("The recorded figures do not agree with each other."); };
const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** An exact share as a percentage with at most two decimals, rounded half up: 1/5 → "20%", 2979/250000 → "1.19%". */
export function percentText(numerator: bigint, denominator: bigint): string {
  if (denominator <= 0n || numerator < 0n) throw new Error("Not a share.");
  const hundredths = (numerator * 20000n + denominator) / (2n * denominator);
  const text = hundredths.toString().padStart(3, "0");
  const decimals = text.slice(-2).replace(/0+$/, "");
  return `${group(text.slice(0, -2))}${decimals ? "." + decimals : ""}%`;
}
const parts = (value: string): [bigint, bigint] => { const [n, d = "1"] = value.split("/"); return [BigInt(n), BigInt(d)]; };
const decimalParts = (value: string): [bigint, bigint] => { const [w, f = ""] = value.split("."); return [BigInt(w + f), 10n ** BigInt(f.length)]; };
const shareOf = (value: z.infer<typeof exact>) => percentText(BigInt(value.numerator), BigInt(value.denominator));
function wholeAmount(value: z.infer<typeof exact>): string {
  if (value.denominator !== "1") throw new Error("A recorded amount is not a whole number of cents.");
  return value.numerator;
}

const EXIT_REFUSALS: Record<string, string> = {
  VINTAGE_NOT_MATURE: "Refused: the data date is before the end of the period, so no outcome is counted yet.",
  INPUT_FIELDS: "Refused: a loan carries a field this check does not define. A probability with no stated meaning is not read as a default rate.",
};

function decodeExits(report: Report) {
  const rows = report.exits.map((item) => {
    const input = exitsInput.parse(unpack(item.input));
    const outcome = z.discriminatedUnion("status", [computed(exitsResult), refused]).parse(unpack(item.outcome));
    const shared = { id: item.id, label: item.label, loans: input.loans.length, inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256 };
    if (outcome.status === "refused") {
      const reason = EXIT_REFUSALS[outcome.code];
      if (!reason) throw new Error("A recorded refusal has no plain explanation.");
      return { ...shared, status: "refused" as const, reason, code: outcome.code };
    }
    const r = outcome.result;
    const complete = r.incidenceStatus === "complete";
    if (r.denominator !== input.loans.length || r.defaults + r.prepayments + r.activeAtHorizon + r.unknownAtHorizon !== r.denominator) disagree();
    if (complete !== (r.unknownAtHorizon === 0) || complete !== (r.observedDefaultIncidence !== null) || complete !== (r.hypotheticalNetDefaultUnderPrepaymentCensoring !== null)) disagree();
    const seen = r.observedDefaultIncidence;
    if (seen && BigInt(seen.numerator) * BigInt(r.denominator) !== BigInt(r.defaults) * BigInt(seen.denominator)) disagree();
    const net = r.hypotheticalNetDefaultUnderPrepaymentCensoring;
    return {
      ...shared, status: "computed" as const, defaults: r.defaults, prepayments: r.prepayments, active: r.activeAtHorizon, unknown: r.unknownAtHorizon,
      // A null rate stays null. The page prints the reason, never 0%.
      observedShare: seen ? shareOf(seen) : null, hypotheticalShare: net ? shareOf(net) : null, assumption: r.netDefaultAssumption,
      atRisk: r.riskSets.map((set) => ({ date: set.date, atRisk: set.atRisk, defaults: set.events.default ?? 0, prepayments: set.events.prepay ?? 0,
        active: set.events.active ?? 0, unknown: set.events.censored ?? 0 })),
    };
  });
  const lead = rows[0];
  if (lead.status !== "computed" || lead.observedShare === null || lead.hypotheticalShare === null) throw new Error("The complete 100-loan case is not recorded.");
  return { check: "exits" as const, rows, lead: { ...lead, observedShare: lead.observedShare, hypotheticalShare: lead.hypotheticalShare } };
}

function decodeWorkouts(report: Report) {
  const rows = report.workouts.map((item) => {
    const input = workoutInput.parse(unpack(item.input));
    const r = computed(workoutResult).parse(unpack(item.outcome)).result;
    const money = (minor: string) => formatMinor(minor, input.minorDigits, input.currency);
    const exposure = BigInt(r.exposureAtDefaultMinor);
    const net = BigInt(wholeAmount(r.netPresentRecoveryMinor));
    const resolved = r.workoutStatus === "resolved";
    if (r.currency !== input.currency || r.exposureAtDefaultMinor !== input.exposureAtDefaultMinor) disagree();
    if (resolved !== (r.realizedLossMinor !== null) || resolved !== (r.realizedLgd !== null)) disagree();
    if (r.included.length + r.excludedEntryIds.length !== input.entries.length) disagree();
    const loss = r.realizedLossMinor, lgd = r.realizedLgd;
    if (loss && (BigInt(wholeAmount(loss)) !== exposure - net || !lgd || BigInt(lgd.numerator) * exposure !== BigInt(wholeAmount(loss)) * BigInt(lgd.denominator))) disagree();
    const cash = input.entries.map((line) => {
      const counted = r.included.find((row) => row.id === line.id);
      if (!counted && !r.excludedEntryIds.includes(line.id)) disagree();
      return { id: line.id, kind: line.kind === "recovery" ? "Recovery received" : "Workout cost paid", cashOn: line.cashOn, publishedOn: line.availableOn,
        amount: money(line.amountMinor), valueAtDefault: counted ? money(wholeAmount(counted.presentValueMinor)) : null };
    });
    const open = !resolved ? (r.excludedEntryIds.length ? "Not known yet: a recovery had not been published by the data date"
      : input.resolution === null ? "Not known yet: the workout is still open" : "Not known yet: the workout was not closed by the data date") : null;
    return {
      id: item.id, label: item.label, dataDate: input.asOf, defaultOn: input.defaultOn, exposure: money(r.exposureAtDefaultMinor), cash,
      discountRate: percentText(...decimalParts(input.annualRate)), netRecovery: resolved ? money(net.toString()) : null,
      // An open workout has no loss figure: not zero, not the full exposure.
      loss: loss ? money(wholeAmount(loss)) : null, lossShare: lgd ? shareOf(lgd) : null, open,
      inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256,
    };
  });
  return { check: "recoveries" as const, rows };
}

function decodeAdmission(report: Report) {
  const input = admissionInput.parse(unpack(report.admission.input));
  const r = computed(admissionResult).parse(unpack(report.admission.outcome)).result;
  if (r.version !== report.admissionVersion || r.records.length !== input.facilities.length) disagree();
  const months = r.byVintage.map(({ split: side, vintage, sourceRows, defaults, ...counts }) => {
    const reasons = Object.entries(counts).map(([status, rows]) => ({ status: rowStatus.parse(status), rows }));
    const usable = reasons.find((item) => item.status === "observed")?.rows ?? 0;
    if (reasons.reduce((sum, item) => sum + item.rows, 0) !== sourceRows || (defaults ?? 0) > usable) disagree();
    if (r.records.filter((row) => row.split === side && row.vintage === vintage).length !== sourceRows) disagree();
    return { key: `${side}-${vintage}`, set: side === "training" ? "Fitting set" : "Test set", month: vintage, received: sourceRows, usable, withheld: sourceRows - usable,
      reasons: reasons.filter((item) => item.status !== "observed").map((item) => `${ROW_STATUS[item.status].replace(/^Withheld: /, "")} (${item.rows})`) };
  });
  const received = months.reduce((sum, row) => sum + row.received, 0);
  const usable = months.reduce((sum, row) => sum + row.usable, 0);
  if (received !== r.records.length || usable !== r.records.filter((row) => row.status === "observed").length) disagree();
  const records = r.records.map((row) => {
    if ((row.status === "observed") !== (row.label !== null)) disagree();
    return { key: `row-${row.sourceIndex}`, position: row.sourceIndex + 1, facility: row.facilityId, borrowerGroup: row.borrowerGroupId, month: row.vintage,
      set: row.split === "training" ? "Fitting set" : "Test set", decision: ROW_STATUS[row.status],
      outcome: row.label === null ? "No outcome counted" : row.label === 1 ? "Defaulted" : "Did not default" };
  });
  return { check: "rows" as const, months, records, received, usable, withheld: received - usable, cutoff: r.trainingCutoff, dataDate: r.dataAsOf, horizonMonths: r.horizonMonths,
    bothSetsHaveRows: r.status === "scoring_population_available", inputSha256: report.admission.input.sha256, outcomeSha256: report.admission.outcome.sha256 };
}

export function decodeCreditOutcome(raw: unknown, selection?: string | string[]) {
  if (Array.isArray(selection)) throw new Error("The address names more than one credit check.");
  const report = reportSchema.parse(raw);
  const check = CREDIT_CHECKS.find((item) => item.id === (selection ?? DEFAULT_CREDIT_CHECK));
  if (!check) throw new Error("The address names a credit check that is not recorded.");
  const view = check.id === "exits" ? decodeExits(report) : check.id === "recoveries" ? decodeWorkouts(report) : decodeAdmission(report);
  return { ...view, label: check.label, producers: report.producers, plan: report.plan };
}
export type CreditOutcomeView = ReturnType<typeof decodeCreditOutcome>;

const unavailable = (error: unknown, fallback: string) =>
  // Schema and digest failures get one plain sentence; the page never shows part of a record.
  ({ kind: "unavailable" as const, message: error instanceof z.ZodError || !(error instanceof Error) ? fallback : error.message });

export function readCreditOutcome(selection?: string | string[]) {
  try { return { kind: "ready" as const, value: decodeCreditOutcome(observed, selection) }; }
  catch (error) { return unavailable(error, "The recorded credit check could not be read."); }
}

// The six cases the registered protocol names, in reading order. A case missing from the file is shown as missing.
const STUDY_CASES = ["equal-independent", "equal-mixed", "equal-fully_shared", "concentrated-independent", "concentrated-mixed", "concentrated-fully_shared"];
const MEASURES = ["expectedLoss", "var99", "expectedShortfall99"] as const;

export function decodeCreditConcentration(raw: unknown) {
  const { retainedStudy: study } = reportSchema.parse(raw);
  if (sha(study.json) !== study.sha256 || sha(study.protocol.json) !== study.protocol.sha256) throw new Error("The retained study does not match its digest.");
  const attempt = attemptSchema.parse(JSON.parse(study.json));
  const protocol = protocolSchema.parse(JSON.parse(study.protocol.json));
  if (attempt.protocolSha256 !== study.protocol.sha256 || attempt.runnerSha256 !== study.runner.sha256) throw new Error("The retained study names a different protocol or runner.");
  if (Object.keys(attempt.cases).some((name) => !STUDY_CASES.includes(name))) throw new Error("The retained study holds a case the protocol does not name.");
  const rows = STUDY_CASES.map((name) => {
    const [portfolio, link] = name.split(/-(.+)/);
    const shock = protocol.commonShockProbability[link], exposures = protocol.population[portfolio];
    if (shock === undefined || !exposures) throw new Error("The protocol does not describe a study case.");
    const total = exposures.reduce((sum, value) => sum + value, 0);
    const linked = shock === "0" ? "Defaults independent" : shock === "1" ? "All default together or not at all" : `One shared default draw in ${percentText(...decimalParts(shock))} of paths`;
    const title = `Largest borrower ${percentText(BigInt(Math.max(...exposures)), BigInt(total))} of exposure. ${linked}`;
    const item = attempt.cases[name];
    if (!item) return { name, title, recorded: false as const };
    if (item.portfolioExposureMinor !== total || item.largestExposureMinor !== Math.max(...exposures) || item.paths !== protocol.sample.pathsPerCase) disagree();
    const within = MEASURES.map((key) => {
      const [en, ed] = parts(item.absoluteError[key]), [ln, ld] = parts(item.limits[key]);
      return en * ld <= ln * ed;
    });
    // The file's own verdict must be the one its errors and limits give.
    if ((item.status === "passed") !== within.every(Boolean)) disagree();
    const cell = (key: (typeof MEASURES)[number]) => ({ exact: percentText(...parts(item.exact[key])), simulated: percentText(...parts(item.observed[key])) });
    return { name, title, recorded: true as const, passed: item.status === "passed", expectedLoss: cell("expectedLoss"), lossLevel99: cell("var99"), worstOnePercent: cell("expectedShortfall99") };
  });
  const allPassed = rows.every((row) => row.recorded && row.passed);
  if ((attempt.status === "passed") !== allPassed) disagree();
  const limits = Object.values(attempt.cases)[0]?.limits;
  if (!limits || Object.values(attempt.cases).some((item) => MEASURES.some((key) => item.limits[key] !== limits[key]))) disagree();
  const points = (value: string) => percentText(...parts(value)).replace("%", "");
  return {
    rows, allPassed, borrowers: Object.values(protocol.population)[0].length, defaultChance: percentText(...decimalParts(protocol.borrowerPd)),
    severity: percentText(...decimalParts(protocol.lossSeverity)), paths: group(String(protocol.sample.pathsPerCase)), seed: String(protocol.sample.seed),
    limitPoints: { expectedLoss: points(limits!.expectedLoss), lossLevel99: points(limits!.var99), worstOnePercent: points(limits!.expectedShortfall99) },
    file: { path: study.path, sha256: study.sha256 }, protocol: { path: study.protocol.path, sha256: study.protocol.sha256 }, runner: study.runner,
    sourceRevision: attempt.sourceRevision, registrationRevision: attempt.registrationRevision, python: attempt.environment.python, experimentId: protocol.experimentId,
  };
}
export type CreditConcentrationView = ReturnType<typeof decodeCreditConcentration>;

export function readCreditConcentration() {
  try { return { kind: "ready" as const, value: decodeCreditConcentration(observed) }; }
  catch (error) { return unavailable(error, "The retained concentration study could not be read."); }
}
