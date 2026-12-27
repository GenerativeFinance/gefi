// #1549: what the backtest screen reads from and sends to the project backtest API (#1548). The API decides approval,
// permissions and every figure; this file checks the shape of its answers and turns its refusal codes into sentences.
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { failureFor, type Failure } from "./project-model-registry.ts";

const Amount = z.string().regex(/^-?\d+(\.\d+)?$/), Sha = z.string().regex(/^[a-f0-9]{64}$/), Version = z.number().int().positive();
export const RULES = { time_series_momentum: "Time-series momentum", moving_average_crossover: "Moving-average crossover", channel_breakout: "Channel breakout" } as const;
export type Rule = keyof typeof RULES;
const Strategy = z.object({ rule: z.enum(Object.keys(RULES) as [Rule, ...Rule[]]), fastBars: z.number(), slowBars: z.number(), quantity: z.string(), holdBars: z.number(), shortAllowed: z.boolean() });
const Costs = z.object({ id: z.string(), feeBps: z.string(), halfSpreadBps: z.string(), impactBpsPerParticipation: z.string(), latencyBars: z.number(), fundingBpsAnnual: z.string(), borrowBpsAnnual: z.string() });
const Plan = z.object({ informationCutoff: z.string(), benchmarks: z.array(z.string()), openingCash: z.string(), maxParticipation: z.string(), blockLength: z.number(), costs: Costs });
const Feed = z.object({ id: Id, vintage: z.string(), currency: z.string(), classification: z.string() });
export const BacktestInput = z.strictObject({ schemaVersion: z.literal("gefi.backtest-input.v1"), feed: Feed, strategy: Strategy, plan: Plan, maxOrders: z.number(),
  bars: z.record(z.string(), z.array(z.object({ date: z.string(), mid: z.string(), volume: z.string() }))), universe: z.record(z.string(), z.array(z.string())) });
export type BacktestInput = z.infer<typeof BacktestInput>;

const Approval = z.enum(["draft", "approved", "rejected", "withdrawn"]);
const Exclusions = z.array(z.object({ id: z.string(), reason: z.string() }));
const Interval = z.object({ lower: z.number(), upper: z.number(), level: z.number() }).nullable();
export const Preview = z.object({ decisions: z.number(), states: z.record(z.string(), z.number()), exclusions: Exclusions, orders: z.number(), maxOrders: z.number(), bars: z.number(), blocks: z.number(), blocksNeeded: z.number(),
  spend: z.object({ amount: Amount, currency: z.string(), reason: z.string() }) });
export const Studies = z.object({ studies: z.array(z.object({ definitionId: Id, version: Version, name: z.string(), createdAt: z.string(), approval: Approval })) });
const RunStatus = z.enum(["succeeded", "failed", "running", "abandoned"]);
export const Study = z.object({ definitionId: Id, version: Version, name: z.string(), editorId: z.string(), changeReason: z.string(), inputSha256: Sha, input: BacktestInput,
  approval: z.object({ status: Approval, onVersion: Version.optional(), reviewerId: z.string().optional(), reason: z.string().optional() }),
  versions: z.array(z.object({ version: Version, editorId: z.string(), changeReason: z.string(), createdAt: z.string(), approval: Approval, materialSha256: Sha })),
  reviews: z.array(z.object({ version: Version, decision: Approval, reason: z.string(), createdAt: z.string() })),
  runs: z.array(z.object({ requestKey: Id, version: Version, attempt: z.number(), startedAt: z.string(), status: RunStatus, reason: z.string().nullable() })).nullable() });
export type Study = z.infer<typeof Study>;
const Slot = z.object({ id: z.string(), date: z.string(), signal: z.number().nullable(), state: z.string(), net: z.string().regex(/^-?\d+(\/[1-9]\d*)?$/).nullable() });
const Result = z.object({ strategy: Strategy, feed: Feed, dataSha256: Sha, limitations: z.array(z.string()), slots: z.array(Slot),
  summary: z.object({ gross: Amount, net: Amount, closingCash: Amount, costs: z.record(z.string(), Amount) }),
  setup: z.object({ plan: Plan, from: z.string(), to: z.string() }),
  result: z.object({ status: z.string(), statusReason: z.string(), counts: z.object({ planned: z.number(), observed: z.number(), excluded: z.number() }), exclusions: Exclusions,
    benchmarks: z.record(z.string(), z.object({ status: z.string(), statusReason: z.string(), uncertainty: z.object({ interval: Interval }) })) }) });
const Attempt = z.object({ definitionId: Id, version: Version, attempt: z.number(), status: RunStatus, reason: z.string().nullable(), startedAt: z.string(), finishedAt: z.string().nullable(),
  inputSha256: Sha, resultSha256: Sha.nullable(), producerSha256: Sha, environmentSha256: Sha, approvalNow: Approval, result: Result.nullable() })
  .refine(attempt => (attempt.status === "succeeded") === (attempt.result !== null), "a completed attempt has a result and no other does");
export type Attempt = z.infer<typeof Attempt>;
const Checked = z.object({ attempts: z.array(Attempt).min(1) });
/** Checked, then kept whole: a download holds the stored record, not only the fields this page shows. */
export const Attempts = z.unknown().transform((given, context) => {
  if (Checked.safeParse(given).success) return given as z.infer<typeof Checked>;
  context.addIssue({ code: "custom", message: "not a list of attempts" });
  return z.NEVER;
});
export const Compared = z.object({ comparison: z.object({ builds: z.array(Strategy).length(2), currency: z.string(), directionChanges: z.boolean(), pooled: z.null(), pooledReason: z.string(),
  feeds: z.array(z.object({ feed: z.object({ id: Id, vintage: z.string() }), runs: z.array(Id).length(2), net: z.array(Amount).length(2), difference: Amount, meanDifferenceInterval: Interval, leader: Id.nullable(), undecided: z.string().nullable(),
    matchedSlots: z.number(), matchedDates: z.number(), leftOut: z.array(z.string()), largest: z.array(z.object({ slot: z.string(), difference: Amount, signals: z.array(z.number().nullable()).length(2) })) })) }),
  runs: z.array(z.object({ key: Id, approvalNow: Approval })) });
export type Compared = z.infer<typeof Compared>;

export type Refused = { kind: "refused"; code: string; text: string };
export type Problem = { kind: Failure } | Refused;
export type Answer<T> = { kind: "ok"; data: T } | Problem;
/** An answer that means this session may no longer see the project. Everything read from it leaves the screen. */
export const lostAccess = (answer: { kind: string }) => answer.kind === "signed_out" || answer.kind === "denied";

const REASONS: Record<string, string> = {
  definition_not_approved: "This version is not approved now, so it was not run. A reviewer has to approve it first.",
  independent_reviewer_required: "You saved this content, so someone else has to approve it.",
  version_conflict: "Someone saved a newer version while you were editing. Your entries are kept.",
  nothing_changed: "Nothing differs from the version you started from.",
  already_decided: "That decision is already recorded.", nothing_to_withdraw: "There is no approval to withdraw.",
  run_in_progress: "This run has already started.", definition_of_another_kind: "That study ID belongs to another kind of model. Choose a different one.",
  request_invalid: "Some entries are missing or have the wrong format.", backtest_request_too_large: "This study has too much price data.",
  INPUT_TOO_LARGE: "This study has too much price data.", DATA_NOT_PERMITTED: "Only synthetic feeds can be used.", COSTS_REQUIRED: "Declare a fee, spread or impact cost. A free backtest is not accepted.",
  SAME_BAR_FILL: "Set the fill delay to at least one bar. A signal cannot be filled at the price that produced it.", AFTER_CUTOFF: "Some prices are later than the information cut-off.",
  BENCHMARK_REQUIRED: "Choose at least one supported benchmark.", OVERLAP_NOT_COVERED: "The block length must be at least the number of trades open at once. A longer block needs more trades to decide anything.",
  BUDGET_EXCEEDED: "The strategy would place more orders than you allowed.", FAST_NOT_BELOW_SLOW: "The fast window must be shorter than the slow one.",
  STRATEGY_INVALID: "Check the quantity and holding period.", PLAN_INVALID: "Check the cut-off (written like 2027-12-31T00:00:00Z), participation and block length.", CALENDAR_MISMATCH: "Every asset needs the same dates, in order.",
  SETUP_DIFFERS: "These runs used different costs, dates, benchmarks or sizes, so their results cannot be compared.", RUNTIME_DIFFERS: "These runs were calculated by different software, so they cannot be compared.",
  too_many_requests: "You have made many changes in a short time. Wait a minute, then try again. Your entries are kept.",
  backtest_busy: "Several previews are running already. Try again in a moment.", NUMBER_INVALID: "One of the amounts is not a plain number.",
  COMPARISON_INVALID: "Choose exactly two strategies, and run both on every feed.", RUN_INCOMPLETE: "One of these runs is incomplete.", RUN_NOT_FINISHED: "One of these runs has no result.",
};
const FIELDS: Record<string, string> = { "strategy.fastBars": "Fast window", "strategy.slowBars": "Slow window", "strategy.quantity": "Units per trade", "strategy.holdBars": "Holding period",
  "plan.costs.feeBps": "Fee", "plan.costs.halfSpreadBps": "Half spread", "plan.costs.impactBpsPerParticipation": "Impact at 100% of volume", "plan.costs.fundingBpsAnnual": "Funding, yearly",
  "plan.costs.borrowBpsAnnual": "Borrowing, yearly", "plan.costs.latencyBars": "Fill delay", "plan.informationCutoff": "Information cut-off", "plan.openingCash": "Opening cash",
  "plan.maxParticipation": "Largest share of a day's volume", "plan.blockLength": "Block length", maxOrders: "Most orders allowed" };
/** A refusal code in words. A refused entry is named as the form names it. */
export const reasonText = (code: string, field?: string) => code === "FIELD_INVALID" ? `Check “${FIELDS[field ?? ""] ?? (field || "the input")}”. Use a plain number of zero or more, such as 1.5, with no comma.`
  : REASONS[code] ?? `The request was refused (${code}).`;

export async function call<T>(projectId: string, path: string, schema: z.ZodType<T>, signal: AbortSignal, send?: { body: unknown; key?: string }, fetcher: typeof fetch = fetch): Promise<Answer<T>> {
  let response: Response;
  try {
    response = await fetcher(`/api/control/v1/projects/${encodeURIComponent(projectId)}/backtests${path}`, { cache: "no-store", signal,
      ...(send ? { method: "POST", body: JSON.stringify(send.body), headers: { accept: "application/json", "Content-Type": "application/json", ...(send.key ? { "Idempotency-Key": send.key } : {}) } } : { headers: { accept: "application/json" } }) });
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable" };
  }
  const body: unknown = await response.json().catch(() => undefined);
  signal.throwIfAborted();
  if (response.ok) { const parsed = schema.safeParse(body); return parsed.success ? { kind: "ok", data: parsed.data } : { kind: "malformed" }; }
  const refusal = z.object({ error: z.string(), detail: z.object({ code: z.string(), field: z.string().optional() }).optional().catch(undefined) }).safeParse(body);
  if ([400, 409, 413, 429].includes(response.status) && refusal.success) { const code = refusal.data.detail?.code ?? refusal.data.error; return { kind: "refused", code, text: reasonText(code, refusal.data.detail?.field) }; }
  return { kind: failureFor(response.status) };
}
const versionPath = (study: string, version: number) => `/studies/${encodeURIComponent(study)}/versions/${version}`;
export const listStudies = (project: string, signal: AbortSignal) => call(project, "", Studies, signal);
export async function openStudy(project: string, study: string, version: number, signal: AbortSignal): Promise<Answer<Study>> {
  const answer = await call(project, versionPath(study, version), Study, signal);
  return answer.kind === "ok" && (answer.data.definitionId !== study || answer.data.version !== version) ? { kind: "malformed" } : answer;
}
export const previewStudy = (project: string, input: BacktestInput, signal: AbortSignal) => call(project, "/previews", Preview, signal, { body: input });
export const saveStudy = (project: string, study: string, body: { name: string; input: BacktestInput; changeReason: string; headVersion: number | null; derivedFrom: number | null }, signal: AbortSignal) =>
  call(project, `/studies/${encodeURIComponent(study)}/versions`, z.object({ version: Version }), signal, { body });
export const reviewStudy = (project: string, study: string, version: number, body: { decision: string; reason: string }, signal: AbortSignal) =>
  call(project, `${versionPath(study, version)}/reviews`, z.object({ version: Version }), signal, { body });
export const startRun = (project: string, study: string, version: number, key: string, signal: AbortSignal) => call(project, `${versionPath(study, version)}/runs`, z.object({ status: RunStatus }), signal, { body: {}, key });
export const readRun = (project: string, key: string, signal: AbortSignal) => call(project, `/runs/${encodeURIComponent(key)}`, Attempts, signal);
export const compareRuns = (project: string, runs: string[], signal: AbortSignal) => call(project, "/comparisons", Compared, signal, { body: { runs } });

export const RUN_LABEL: Record<z.infer<typeof RunStatus>, string> = { succeeded: "Completed", failed: "Blocked", running: "Running", abandoned: "Interrupted" };
export const APPROVAL_LABEL: Record<z.infer<typeof Approval>, string> = { draft: "Awaiting review", approved: "Approved", rejected: "Rejected", withdrawn: "Approval withdrawn" };
const STATES: Record<string, string> = { traded: "Traded", fillable: "Could be filled, if cash is free", flat: "No position", no_signal_yet: "Not enough prices yet", no_eligible_price: "Excluded: no later price to fill at", over_capacity: "Excluded: too large for the day's volume", not_funded: "Excluded: not enough free cash", not_in_universe_at_entry: "Excluded: not in the universe that day" };
export const stateText = (state: string) => STATES[state] ?? `Excluded: ${state.replaceAll("_", " ")}`;
export const COST_LABEL: Record<string, string> = { fees: "Fees", spread_slippage: "Spread and slippage", funding_borrow: "Funding and borrowing", latency: "Cost of fill delay" };
export const describe = (s: z.infer<typeof Strategy>) => `${RULES[s.rule]} ${s.fastBars}/${s.slowBars}, ${s.shortAllowed ? "long and short" : "long only"}`;

/** An exact decimal or fraction rounded half away from zero to cents, without passing through a float. */
export function money(value: string, currency: string): string {
  const negative = value.startsWith("-"), [top = "0", bottom = "1"] = value.replace("-", "").split("/"), [whole = "0", part = ""] = top.split(".");
  const over = BigInt(bottom) * 10n ** BigInt(part.length), cents = (BigInt(whole + part) * 200n + over) / (2n * over);
  const digits = String(cents).padStart(3, "0");
  return `${negative && cents ? "−" : ""}${digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ",")}.${digits.slice(-2)} ${currency}`;
}
export const range = (interval: z.infer<typeof Interval>, currency: string) => interval === null ? "Not enough data for an interval"
  : `${interval.lower.toFixed(2)} to ${interval.upper.toFixed(2)} ${currency} (${Math.round(interval.level * 100)}%)`.replaceAll("-", "−");

/** The run keys in an address, at most eight and each once. */
export const comparedKeys = (value: string | null) => [...new Set((value ?? "").split(",").filter(key => Id.safeParse(key).success))].slice(0, 8);

/** Two made-up price paths for a first study: long swings, and a short cycle that a delayed fill misses. */
export function samplePath(kind: "steady" | "delayed", days = 121) {
  const start = Date.UTC(2027, 0, 4), [step, top] = kind === "steady" ? [1, 12] : [3, 2];
  return Array.from({ length: days }, (_, i) => {
    const place = i % (2 * top);
    return { date: new Date(start + i * 86_400_000).toISOString().slice(0, 10), mid: String(100 + step * (place <= top ? place : 2 * top - place)), volume: "100000" };
  });
}
export function sampleInput(kind: "steady" | "delayed"): BacktestInput {
  const bars = samplePath(kind);
  return { schemaVersion: "gefi.backtest-input.v1", feed: { id: kind, vintage: "2027-05-05", currency: "USD", classification: "synthetic" },
    strategy: { rule: "time_series_momentum", fastBars: 1, slowBars: 2, quantity: "10", holdBars: 2, shortAllowed: true },
    plan: { informationCutoff: "2027-12-31T00:00:00Z", benchmarks: ["cash"], openingCash: "100000", maxParticipation: "0.1", blockLength: 2,
      costs: { id: "declared", feeBps: "1", halfSpreadBps: "2", impactBpsPerParticipation: "10", latencyBars: 1, fundingBpsAnnual: "300", borrowBpsAnnual: "500" } },
    bars: { AAA: bars }, universe: { AAA: [bars[0]!.date, bars.at(-1)!.date] }, maxOrders: 100 };
}
