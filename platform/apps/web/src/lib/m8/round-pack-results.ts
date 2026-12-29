// What the venture round pack shows for a stored run (#1294). Figures are read only from output bytes whose digest was
// checked; a run without such bytes has none. A run opened by its id stays that run: nothing here asks for "the latest".
import { z } from "zod";
import { canonical, Id, Status } from "@gefi/schemas/domain/common";
import { cashCall, formatMinor } from "./authorized-cash.ts";
import { sameModel, type PackModel } from "./round-pack-identity.ts";
import { NO_NET_BURN } from "./runway-outcome-text.ts";
import { currentAccess, readArtifact, readRunRecord, runModel, type RunRecordState } from "./run-record.ts";
import { output as runwayOutput, reconciles, runwayVersionId } from "./runway-run.ts";
import { vcRefusal } from "./vc-valuation-refusals.ts";
import { gridCellInput, newRequestKey, packRequestBody, PackRequestError, planVersionId, requestPackRun, vcVersionId, type GridSpec, type PackVersion } from "./venture-round-pack.ts";
import { roundOfScenario } from "./round-pack-inputs.ts";

const integer = z.string().regex(/^-?\d+$/);
const Fraction = z.object({ numerator: integer, denominator: z.string().regex(/^[1-9]\d*$/) });
type Fraction = z.infer<typeof Fraction>;
const crossing = z.object({ status: z.enum(["observed", "not_reached"]), date: z.iso.date().nullable() });
const VcOutput = z.object({
  model: z.literal("GF-M32"), experimentStatus: z.literal("not_run"), currency: z.string(), minorDigits: z.number(),
  exitEnterpriseValueExactMinor: Fraction, exitEquityValueExactMinor: Fraction, retention: Fraction,
  dilutionPath: z.array(z.object({ date: z.iso.date(), retention: Fraction })), computationStatus: z.enum(["computed", "undefined"]),
  feasibility: z.string().nullish(), reason: z.string().nullish(), impliedPostMoneyMinor: integer.nullish(), impliedPreMoneyMinor: integer.nullish(),
  requiredCurrentOwnership: Fraction.nullish(), requiredExitOwnership: Fraction.nullish(),
});
const PlanOutput = z.object({
  model: z.literal("GF-M31"), experimentStatus: z.literal("not_run"), currency: z.string(), minorDigits: z.number(),
  periods: z.array(z.object({ activeCustomers: z.number(), recognizedRevenueMinor: integer, closingCashMinor: integer, cashResidualMinor: z.literal("0") })).min(1),
  projection: z.object({ endExclusive: z.iso.date(), zeroCashCrossing: crossing, thresholdCrossing: crossing, reconciliationResidualMinor: z.literal("0") }),
  additionalFundingToThresholdMinor: integer, warnings: z.array(z.string()),
});
export type VcOutput = z.infer<typeof VcOutput>;
export type PlanOutput = z.infer<typeof PlanOutput>;
export type RunwayOutput = z.infer<typeof runwayOutput>;
const OUTPUTS = { [vcVersionId]: VcOutput, [planVersionId]: PlanOutput, [runwayVersionId]: runwayOutput.refine(reconciles) } as const;
type OutputOf = { [vcVersionId]: VcOutput; [planVersionId]: PlanOutput; [runwayVersionId]: RunwayOutput };

export type StoredRun<V extends PackVersion = PackVersion> = { runId: string; versionId: V; createdAt: string; status: z.infer<typeof Status>; reason: string;
  input: Record<string, unknown>; model: PackModel; output: OutputOf[V] | null };
export type Opened<V extends PackVersion> = { ok: true; run: StoredRun<V> } | { ok: false; state: Exclude<RunRecordState, { kind: "record" }> };

const outcome = z.object({ wire: z.object({ runId: Id, status: Status, reason: z.string().default("no_reason_recorded") }) });
const failed = (code: string, status = 502): Opened<never> => ({ ok: false, state: { kind: "unavailable", status, code } });

/** Reads one stored run of one model back: its inputs, outcome and digest-checked output. Only GET requests are sent. */
export async function openStoredRun<V extends PackVersion>(projectId: string, runId: string, versionId: V, signal?: AbortSignal): Promise<Opened<V>> {
  const state = await readRunRecord({ projectId, runId }, signal);
  if (state.kind !== "record") return { ok: false, state };
  const { run, link } = state, model = runModel(run);
  const root = state.attempts.find((read) => read.attempt.parentAttemptId === null);
  if (run.modelVersionId !== versionId) return failed("run_of_another_model");
  if (!root?.evidence || !run.input || !model) return failed("run_input_not_stored");
  const read = await cashCall(`/v1/projects/${encodeURIComponent(projectId)}/evidence/${encodeURIComponent(root.evidence.id)}`, outcome, { signal });
  if (!read.ok) return failed(read.error, read.status);
  if (read.data.wire.runId !== runId || read.data.wire.status !== root.evidence.status) return failed("run_identity_mismatch");
  let output: OutputOf[V] | null = null;
  const receipt = root.receipts[0];
  if (receipt) {
    const bytes = await readArtifact(link, receipt, signal);
    if (!bytes.ok) return failed(bytes.code);
    try {
      const file = z.object({ runId: z.literal(runId), attemptId: z.literal(root.attempt.id), manifestId: z.literal(run.manifestId), modelVersionId: z.literal(versionId),
        output: z.unknown() }).parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.bytes)));
      output = OUTPUTS[versionId].parse(file.output) as OutputOf[V];
    } catch { return failed("stored_output_not_understood"); }
  }
  return { ok: true, run: { runId, versionId, createdAt: root.attempt.createdAt, status: read.data.wire.status, reason: read.data.wire.reason, input: run.input, model, output } };
}

const projectModel = z.object({ id: z.uuid(), projectId: z.string().nullish(), name: z.string(), version: z.number().int().positive() });
export type ProjectModel = z.infer<typeof projectModel>;
/** The reader's organization and the project models a run could be stored on. No models means that this reader cannot calculate. */
export async function openProject(projectId: string, signal?: AbortSignal) {
  const access = await currentAccess(projectId, signal);
  if (!access.ok) return access;
  const models = await cashCall("/v1/models", z.object({ items: z.array(projectModel) }), { signal });
  if (!models.ok && models.status !== 403) return { ok: false as const, state: { kind: "unavailable" as const, status: models.status, code: models.error } };
  return { ok: true as const, tenantId: access.organizationId, models: models.ok ? models.data.items.filter((row) => row.projectId === projectId) : [] };
}

export type Workbench = { projectId: string; tenantId: string; model: ProjectModel };
/**
 * Asks the owner for one new run, then reads it back as stored. `keys` holds the key of every request that got no answer, so
 * the same inputs sent again cannot make a second run. An answered request drops its key: the next one is a new run.
 */
export async function calculate<V extends PackVersion>({ projectId, tenantId, model }: Workbench, versionId: V, input: Record<string, unknown>,
  keys: Map<string, string>, signal: AbortSignal): Promise<Opened<V>> {
  const body = packRequestBody(model.id, model.version, input), request = `${versionId}\n${body}`, key = keys.get(request) ?? newRequestKey();
  keys.set(request, key);
  try {
    const { runId } = await requestPackRun({ tenantId, projectId }, versionId, body, key, signal);
    const opened = await openStoredRun(projectId, runId, versionId, signal);
    if (opened.ok && !sameModel(opened.run.model, { modelId: model.id, modelVersion: model.version })) return failed("run_of_another_saved_model");
    if (opened.ok) keys.delete(request);
    return opened;
  } catch (error) {
    if (!(error instanceof PackRequestError)) throw error;
    if (error.status >= 400 && error.status < 499) keys.delete(request);
    return failed(error.code, error.status);
  }
}

export const sameInput = (left: unknown, right: unknown) => canonical(left as never) === canonical(right as never);

// ---- Printing ------------------------------------------------------------------------------------------------------

const minus = (text: string) => text.replace("-", "−");
export function printMoney(value: string, digits = 2, currency = "USD") {
  return `${currency} ${minus(formatMinor(value, digits, "").trim())}`;
}
/** Half away from zero, for display only. */
function rounded({ numerator, denominator }: Fraction, scale: bigint) {
  const top = BigInt(numerator) * scale, bottom = BigInt(denominator), size = top < 0n ? -top : top;
  const value = (2n * size + bottom) / (2n * bottom);
  return { value: top < 0n ? -value : value, exact: top % bottom === 0n };
}
export function printMoneyFraction(fraction: Fraction, digits: number, currency: string) {
  const { value, exact } = rounded(fraction, 1n);
  return `${printMoney(String(value), digits, currency)}${exact ? "" : " (rounded to the cent)"}`;
}
const oneDecimal = (fraction: Fraction, scale: bigint) => minus(formatMinor(String(rounded(fraction, scale * 10n).value), 1, "").trim());
export const printShare = (share: Fraction) => `${oneDecimal(share, 100n)}% (${share.numerator}/${share.denominator})`;
export const printMonths = (runway: RunwayOutput["projection"]["staticRunway"]) =>
  runway.status === "finite" ? `${oneDecimal(runway, 1n)} months` : NO_NET_BURN;

// ---- Refusals ------------------------------------------------------------------------------------------------------

export type Refusal = { code: string; rule: string; message: string; state: string; /** The field to change; null when no one field is at fault. */ field: string | null };
type Rule = Omit<Refusal, "code" | "field"> & { field: (input: Record<string, unknown>) => string | null };
type Rounds = { date: string; dilutionPpm: number }[];
const rounds = (input: Record<string, unknown>) => (input.dilutionRounds ?? []) as Rounds;
const at = (index: number, part: string) => (index < 0 ? null : `round-${index + 1}-${part}`);
const vc = (code: string, state: string, field: Rule["field"]): [string, Rule] => [code, { ...vcRefusal(code)!, state, field }];
/** The six messages the #1261 board proposed, beside the four in vc-valuation-refusals.ts. */
const RULES = new Map<string, Rule>([
  vc("full_future_dilution", "G11-S22.fullfuturedilution", (input) => at(rounds(input).findIndex((round) => round.dilutionPpm === 1_000_000), "dilution")),
  vc("infeasible_ownership_above_one", "G11-S22.ownershipabove100", () => "investment"),
  vc("DILUTION_DATE_ORDER", "G11-S22.dilutionafterexit", (input) => at(rounds(input).findIndex((round, index, all) =>
    round.date >= String(input.exitDate) || round.date <= String(input.valuationDate) || (index > 0 && round.date <= all[index - 1]!.date)), "date")),
  vc("TARGET_TERMS_REQUIRED", "G11-S22.fixedmultiplewithdaycount", () => "target"),
  ["WHOLE_365_DAY_YEARS_REQUIRED", { rule: "Annual target with a part year", state: "G11-S22.annualtargetpartyear", field: () => "exitDate",
    message: "An annual target needs a whole number of 365-day years between the valuation and exit dates. This case produced no valuation." }],
  ["no_exit_equity", { rule: "Zero exit equity", state: "G11-S22.zeroexitequity", field: () => "exitNetDebt",
    message: "Net debt at exit is at least the exit enterprise value, so nothing is left for shareholders. Valuation and ownership are undefined." }],
  ["DILUTION_LIMIT", { rule: "Too many rounds", state: "G11-S22.toomanyrounds", field: (input) => at(rounds(input).length - 1, "date"),
    message: "There are more future rounds than the model accepts. This case produced no valuation." }],
  ["FUTURE_OBSERVATION", { rule: "Future-dated cash balance", state: "G11-S24.futuredatedinput", field: () => "observedOn",
    message: "The cash balance is dated after the start date. This case produced no runway." }],
  ["STALE_INPUT", { rule: "Cash balance too old", state: "G11-S24.staleinputblocked", field: () => "observedOn",
    message: "The cash balance is older than the age you allow. This case produced no runway." }],
]);
/** Null for a passed run. An unknown reason prints its code and names no field. */
export function refusalOf(run: StoredRun): Refusal | null {
  if (run.status === "passed") return null;
  const rule = RULES.get(run.reason);
  if (!rule) return { code: run.reason, rule: `The run ended as ${run.status}`, state: "G11-S22.failedrun", field: null,
    message: `Recorded reason: ${run.reason}. Your inputs are kept.` };
  return { code: run.reason, rule: rule.rule, message: rule.message, state: rule.state, field: rule.field(run.input) };
}

// ---- Cash against the next round -----------------------------------------------------------------------------------

export type CashAnswer = { state: string; text: string };
export const nextRoundOf = (input: Record<string, unknown> | null | undefined) => (input ? rounds(input)[0]?.date ?? null : null);

/** Compares two dates from two stored runs. It is not a third calculation, and it makes no claim about a same-day crossing. */
export function cashAnswer(valuation: StoredRun<typeof vcVersionId> | null, runway: StoredRun<typeof runwayVersionId>): CashAnswer {
  const projection = runway.output!.projection, zero = projection.zeroCashCrossing.date;
  const recorded = roundOfScenario(runway.input.fundingScenarioId), round = nextRoundOf(valuation?.input);
  if (!round) return { state: "G11-S24.noround", text: "The valuation names no future round, so cash is not compared with one." };
  if (recorded && recorded !== round) return { state: "G11-S24.datesdiffer", text: "These two runs use different dates for the next round, so they are not compared." };
  if (round <= projection.startDate) return { state: "G11-S24.before", text: "The next round is not after the day the cash projection starts, so they are not compared." };
  const floor = projection.thresholdCrossing.date;
  const second = floor && floor !== zero ? ` It falls below your floor on ${floor}.` : "";
  if (zero && zero < round) return { state: "G11-S24.short", text: `Cash reaches zero on ${zero}, before the next round on ${round}.${second}` };
  if (zero === round) return { state: "G11-S24.sameday", text: "Cash runs out on the day of the next round. This page does not say whether that is enough." };
  if (round >= projection.endExclusive) return { state: "G11-S24.beyond", text: "The projection ends before the next round, so it cannot say whether cash lasts." };
  return { state: "G11-S24.reaches", text: zero ? `Cash reaches zero on ${zero}, after the next round on ${round}.${second}`
    : `Cash does not reach zero before the next round on ${round}.${second}` };
}

// ---- Range ---------------------------------------------------------------------------------------------------------

/** Finds the cell a stored run belongs to from its own inputs; null when it differs from the base in anything else. */
export function cellOf(base: Record<string, unknown>, grid: GridSpec, input: Record<string, unknown>) {
  for (const exitMultiplePpm of grid.exitMultiplePpm) for (const roundCount of grid.roundCounts)
    if (sameInput(gridCellInput(base, grid, exitMultiplePpm, roundCount), input)) return { exitMultiplePpm, roundCount };
  return null;
}
/** The range that a set of stored runs came from, so that a reopened pack shows the same rows and columns. */
export function gridOf(base: Record<string, unknown>, inputs: Record<string, unknown>[]): GridSpec {
  const all = [base, ...inputs], schedule = all.map(rounds).reduce((longest, next) => (next.length > longest.length ? next : longest));
  return { exitMultiplePpm: [...new Set(all.map((input) => input.exitMultiplePpm as number))].sort((a, b) => a - b),
    roundCounts: Array.from({ length: schedule.length + 1 }, (_, count) => count), roundSchedule: schedule };
}
