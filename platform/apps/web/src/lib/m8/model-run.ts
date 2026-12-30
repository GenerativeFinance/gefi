/**
 * Runs of one model version in one project (#1542): its served contract, a new run, its stored result, a replay and exports.
 * Every answer is matched to the request that asked for it. A result is shown only when its bytes match their receipt.
 */
import { canonical, Digest, Id, Status, type Scope } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { refusedPlace, rowField, type ResultTable } from "@gefi/schemas/domain/model-contract";
import { z } from "zod";
import { cashCall } from "./authorized-cash.ts";
import { moneyOf, unitText, type Json } from "./model-run-form.ts";
import { RESULT_REASONS } from "./run-reasons.ts";
import { readProjectResponse, type Outcome } from "./project-model-registry.ts";
import { readValuationArtifact } from "./valuation-history.ts";

const record = z.record(z.string(), z.json());
const field = z.object({ name: z.string().min(1), kind: z.enum(["integer", "decimal", "fraction", "text"]),
  unit: z.enum(["currency_minor", "ppm", "basis_points"]).nullable() });
const servedContract = z.object({
  id: Id, version: z.string().min(1),
  execution: z.object({ status: z.enum(["available", "blocked"]), reason: z.string().optional() }),
  contract: z.object({
    contractVersion: z.literal("gefi.model-contract.v1"), modelVersionId: Id, modelDefinitionId: Id, experimentId: z.string().min(1),
    permittedUse: z.array(z.string()), limitations: z.array(z.string()),
    units: z.json(), horizon: z.json(), rounding: z.json(), missingValues: z.json(),
    dataRequirement: z.enum(["none", "snapshot", "undeclared"]), inputSchema: record,
    validation: z.object({ refusalCodes: z.array(z.string()).nullable(), refusalNotes: z.json() }),
    result: z.object({ tables: z.array(z.object({ path: z.string().min(1),
      axis: z.object({ field: z.string(), kind: z.enum(["date", "index"]) }).nullable(), fields: z.array(field) })) }),
  }),
  run: z.object({ maxRequestBytes: z.number().int().positive() }),
});
export type ServedContract = z.infer<typeof servedContract>;

const runAnswer = z.object({
  runId: Digest, attempt: Attempt, receipt: OutputReceipt.nullable(),
  result: z.object({ wire: z.object({ runId: Digest, status: Status, reason: z.string().optional() }), attemptId: Id, manifestId: Digest, limitations: z.array(z.string()).optional() }),
  replayed: z.boolean(),
});
const storedRun = z.object({ runId: Digest, manifestId: Digest, modelVersionId: Id, input: record.nullable() });
const storedAttempt = z.object({ attempt: Attempt, receipts: z.array(OutputReceipt), evidence: z.object({ status: Status, reason: z.string().nullish(), refusedAt: z.string().nullish() }).nullable() });
const artifact = z.object({ runId: Digest, attemptId: Id, manifestId: Digest, modelVersionId: Id, output: record });
const replayAnswer = z.object({ runId: Digest, completedAt: z.string().nullable(),
  replay: z.object({ mode: z.enum(["exact_replay", "approximate_rerun"]), status: Status, reason: z.string(), manifestId: Digest,
    outputMatch: z.boolean().nullable(), outputDigest: Digest.nullable() }) });

export type RunContext = { scope: Scope; versionId: string; modelId: string; modelVersion: number };
/** A run as the screen holds it. `output` is null when the model gave no result: `reason` then says why, and `refusedAt` where in the input, if the model named a place. */
export type ShownRun = {
  runId: string; manifestId: string; status: z.infer<typeof Status>; reason: string | null; refusedAt: string | null; createdAt: string;
  input: Record<string, Json> | null; receipt: OutputReceipt | null; output: Record<string, Json> | null; bytes: ArrayBuffer | null;
};
export type RunFailure = { ok: false; status: number; code: string };
export type RunOutcome<T> = { ok: true; data: T } | RunFailure;
export type Replay = z.infer<typeof replayAnswer>["replay"] & { finished: boolean };

const mismatch: RunFailure = { ok: false, status: 502, code: "answer_mismatch" };
const project = (scope: Scope) => `/v1/projects/${encodeURIComponent(scope.projectId)}`;
const runsOf = (scope: Scope, versionId: string) => `${project(scope)}/model-registry/${encodeURIComponent(versionId)}/runs`;

export async function readModelContract(scope: Scope, versionId: string, signal: AbortSignal, fetcher = fetch): Promise<Outcome<ServedContract>> {
  const answer = await readProjectResponse(`/api/control${project(scope)}/model-registry/${encodeURIComponent(versionId)}/contract`, servedContract, signal, fetcher);
  if (answer.kind !== "ok") return answer;
  return answer.data.id === versionId && answer.data.contract.modelVersionId === versionId ? answer : { kind: "malformed", status: 200 };
}

/** The exact request text. One text belongs to one idempotency key, so sending it again never starts a second run. */
export function modelRunBody(context: Pick<RunContext, "modelId" | "modelVersion">, input: Record<string, Json>, maxBytes: number) {
  const body = canonical({ modelId: context.modelId, modelVersion: context.modelVersion, input, proofRequired: false });
  return new TextEncoder().encode(body).byteLength > maxBytes ? null : body;
}

const ofReceipt = (scope: Scope, versionId: string, receipt: OutputReceipt, ids: { runId: string; attemptId: string; manifestId: string }) =>
  receipt.scope.projectId === scope.projectId && receipt.scope.tenantId === scope.tenantId && receipt.modelVersionId === versionId &&
  receipt.runId === ids.runId && receipt.attemptId === ids.attemptId && receipt.manifestId === ids.manifestId;

/**
 * The stored output as the screen shows it. A ratio sent with its rounded number becomes the exact ratio, and the echo of the
 * inputs is left out, because the form holds them. The saved file keeps every byte.
 */
export function shownOutput({ input: _echo, ...output }: Record<string, Json>): Record<string, Json> {
  const exact = (value: Json): Json => Array.isArray(value) ? value.map(exact) : !isRecord(value) ? value
    : isFraction(value.exact) && typeof value.value === "number" && Object.keys(value).length === 2 ? value.exact as Json
      : Object.fromEntries(Object.entries(value).map(([name, child]) => [name, exact(child as Json)]));
  return exact(output) as Record<string, Json>;
}

async function readOutput(receipt: OutputReceipt, signal: AbortSignal): Promise<RunOutcome<{ output: Record<string, Json>; bytes: ArrayBuffer }>> {
  const read = await readValuationArtifact(receipt, signal);
  if (read.kind !== "ok") return { ok: false, status: read.status ?? 0, code: read.kind === "malformed" ? "artifact_mismatch" : "artifact_unavailable" };
  let parsed;
  try { parsed = artifact.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.data))); } catch { return { ...mismatch, code: "artifact_mismatch" }; }
  if (!parsed.success || parsed.data.runId !== receipt.runId || parsed.data.attemptId !== receipt.attemptId ||
      parsed.data.manifestId !== receipt.manifestId || parsed.data.modelVersionId !== receipt.modelVersionId) return { ...mismatch, code: "artifact_mismatch" };
  return { ok: true, data: { output: shownOutput(parsed.data.output), bytes: read.data } };
}

/** Starts one run and reads its stored result back. If only the read back fails, the run is still returned, without a result. */
export async function startModelRun(context: RunContext, body: string, key: string, signal: AbortSignal): Promise<RunOutcome<ShownRun & { unread: string | null }>> {
  const answer = await cashCall(runsOf(context.scope, context.versionId), runAnswer, { method: "POST", signal, body,
    headers: { "Content-Type": "application/json", "Idempotency-Key": key } });
  if (!answer.ok) return { ok: false, status: answer.status, code: answer.error };
  const { runId, attempt, receipt, result } = answer.data;
  if (attempt.runId !== runId || result.wire.runId !== runId || attempt.id !== result.attemptId || attempt.manifestId !== result.manifestId ||
      result.wire.status === "passed" && !receipt ||
      receipt && !ofReceipt(context.scope, context.versionId, receipt, { runId, attemptId: attempt.id, manifestId: attempt.manifestId })) return mismatch;
  const read = receipt ? await readOutput(receipt, signal) : null;
  return { ok: true, data: { runId, manifestId: attempt.manifestId, status: result.wire.status, reason: result.wire.reason ?? null, refusedAt: refusedPlace(result.limitations ?? []), createdAt: attempt.createdAt,
    input: (JSON.parse(body) as { input: Record<string, Json> }).input, receipt, output: read?.ok ? read.data.output : null, bytes: read?.ok ? read.data.bytes : null,
    unread: read && !read.ok ? read.code : null } };
}

/** Reopens a stored run with the input it kept. A run on a dataset snapshot keeps only the input's digest, so its input is null. */
export async function openModelRun(scope: Scope, versionId: string, row: { runId: string; attemptId: string; manifestId: string }, signal: AbortSignal): Promise<RunOutcome<ShownRun>> {
  const [run, kept] = await Promise.all([
    cashCall(`${project(scope)}/runs/${row.runId}`, storedRun, { signal }),
    cashCall(`${project(scope)}/attempts/${encodeURIComponent(row.attemptId)}`, storedAttempt, { signal }),
  ]);
  if (!run.ok) return { ok: false, status: run.status, code: run.error };
  if (!kept.ok) return { ok: false, status: kept.status, code: kept.error };
  const { attempt, receipts, evidence } = kept.data, [receipt = null] = receipts;
  if (run.data.runId !== row.runId || run.data.manifestId !== row.manifestId || run.data.modelVersionId !== versionId || attempt.id !== row.attemptId ||
      attempt.runId !== row.runId || attempt.manifestId !== row.manifestId || receipts.length > 1 || receipt && !ofReceipt(scope, versionId, receipt, row)) return mismatch;
  // Without the recorded outcome the screen could not say whether the figures are a passed result.
  if (!evidence) return { ok: false, status: 403, code: "outcome_unavailable" };
  const read = receipt ? await readOutput(receipt, signal) : null;
  if (read && !read.ok) return read;
  return { ok: true, data: { runId: row.runId, manifestId: row.manifestId, status: evidence.status, reason: evidence.reason ?? null, refusedAt: evidence.refusedAt ?? null, createdAt: attempt.createdAt,
    input: run.data.input, receipt, output: read?.data.output ?? null, bytes: read?.data.bytes ?? null } };
}

export async function replayModelRun(scope: Scope, versionId: string, run: Pick<ShownRun, "runId" | "manifestId">, key: string, signal: AbortSignal): Promise<RunOutcome<Replay>> {
  const path = `${runsOf(scope, versionId)}/${run.runId}/replays`;
  let response: Response;
  try {
    response = await fetch(`/api/control${path}`, { method: "POST", cache: "no-store", signal, body: JSON.stringify({ mode: "exact_replay" }),
      headers: { "Content-Type": "application/json", "Idempotency-Key": key } });
  } catch (error) {
    if (signal.aborted) throw error;
    return { ok: false, status: 0, code: "control_api_unavailable" };
  }
  const body: unknown = await response.json().catch(() => null), parsed = replayAnswer.safeParse(body);
  // A finished replay that did not reproduce the run answers 422 or 503, with the same record.
  if (!parsed.success) {
    const error = z.object({ error: z.string() }).safeParse(body);
    return response.ok || !error.success ? { ...mismatch, status: response.ok ? 502 : response.status } : { ok: false, status: response.status, code: error.data.error };
  }
  const { runId, replay, completedAt } = parsed.data;
  if (runId !== run.runId || replay.manifestId !== run.manifestId || replay.mode !== "exact_replay" ||
      replay.status === "passed" && replay.outputMatch !== true) return mismatch;
  return { ok: true, data: { ...replay, finished: completedAt !== null } };
}

const RUN_ERRORS: Record<string, string> = {
  invalid_valuation_request: "The service did not accept the request. Check the inputs.",
  dataset_binding_required: "This version runs only on a dataset of the project. Start it from the project's datasets page.",
  dataset_use_denied: "The rights of the dataset do not allow this now.",
  not_found: "The version, the workspace model or the run is not available to this session.",
  idempotency_conflict: "This request was already used for other inputs. Start the run again.",
  valuation_activation_unavailable: "This version has no current activation in this project, so no run was started.",
  model_version_suspended: "This version is suspended in this project, so no run was started. Stored runs can still be opened.",
  model_use_not_current: "No approved use of this version is current in this project, so no run was started. Stored runs can still be opened.",
  valuation_version_unsupported: "The service cannot run this version.",
  valuation_version_binding_mismatch: "The service's model does not match this version, so no run was started.",
  valuation_model_revision_changed: "The workspace model changed. Check access again, then start the run again.",
  valuation_request_too_large: "The inputs are too large for one run.",
  valuation_runtime_unavailable: "The service that calculates is not configured. No run was started.",
  valuation_integrity_unavailable: "The service could not store or check the run.",
  replay_input_already_stored: "The run already holds its input.",
  outcome_unavailable: "This session may not read the run's recorded outcome, so its figures are not shown.",
  answer_mismatch: "The answer does not belong to this request, so nothing from it is shown.",
  artifact_mismatch: "The stored result does not match its receipt, so it is not shown.",
  artifact_unavailable: "The stored result could not be read. Open the run from the saved runs to try again.",
  control_api_unavailable: "The service could not be reached. It is not known whether the run was stored. Starting it again with the same inputs does not make a second one.",
};
export function runErrorText({ status, code }: { status: number; code: string }) {
  if (Object.hasOwn(RUN_ERRORS, code)) return RUN_ERRORS[code]!;
  if (status === 401) return "Your session has ended. Sign in again.";
  if (status === 403) return "This session may not do this in the project.";
  return "The service could not complete this. Try again.";
}

/** Why a run gives no complete result, without the full stop: a sentence when there is one, else the model's own refusal code,
 * such as MISSING_POOL_OUTCOME, in words. The page shows the code itself beside it. */
export const reasonText = (reason: string) => Object.hasOwn(RESULT_REASONS, reason) ? RESULT_REASONS[reason]!.replace(/\.$/, "")
  : reason.replace(/_/g, " ").toLowerCase().replace(/^./, letter => letter.toUpperCase());

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isScalar = (value: unknown) => typeof value === "string" || typeof value === "number";
/** A ratio, alone or with the model's word on it: `{"status": "finite", "numerator": "5", "denominator": "4"}`. */
export const isFraction = (value: unknown): value is Record<"numerator" | "denominator", Json> & { status?: Json } => isRecord(value) &&
  ["numerator", "denominator"].every(key => value[key] === null || isScalar(value[key])) &&
  Object.keys(value).every(key => ["numerator", "denominator"].includes(key) || ["status", "unit"].includes(key) && typeof value[key] === "string");

/** One stored value as text, unchanged: a fraction stays a fraction. */
export function exactText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (isFraction(value)) return value.numerator === null || value.denominator === null ? value.status === undefined ? null : String(value.status) : `${value.numerator}/${value.denominator}`;
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
}

/** A stored value as a number for a chart only, or null when it is not one. */
export function plotOf(value: unknown): number | null {
  const text = exactText(value), ratio = text && /^(-?\d+)\/(\d+)$/.exec(text);
  const number = ratio ? Number(ratio[1]) / Number(ratio[2]) : text && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(text) ? Number(text) : NaN;
  return Number.isFinite(number) ? number : null;
}

export type Money = { currency: string; minorDigits: number } | null;
/** The money that a run's amounts are in: the result's own, or its input's. */
export const moneyOfRun = (run: Pick<ShownRun, "input" | "output">): Money => moneyOf(run.output) ?? moneyOf(run.input);

const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** An exact value longer than this hides its size, so the rounded value stands first. */
export const LONG = 24;
/** A stored value for reading. No digit is dropped; an amount gets its decimals only when the run states its currency. */
export function readable(name: string, value: unknown, money: Money): string {
  const text = exactText(value);
  if (text === null) return "No value";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (text === "") return "None";
  const ratio = isFraction(value) ? /^(-?\d+)\/(\d+)$/.exec(text) : null;
  if (ratio && Number(ratio[2]) !== 0) {
    const about = Number((Number(ratio[1]) / Number(ratio[2])).toPrecision(6));
    const exact = ratio[2] === "1" ? ratio[1]!.replace("-", "−") : text.length > LONG && Number.isFinite(about) ? `about ${about} (exactly ${text})` : `${text} (about ${about})`;
    // A fraction of a cent has no decimals to show, so it stays in minor units and says so.
    return unitText(name) === "minor units" ? `${exact} minor units` : exact;
  }
  if (/^[a-z]+(_[a-z0-9]+)+$/.test(text)) return reasonText(text);
  if (!/^-?\d+$/.test(text)) return text;
  const negative = text.startsWith("-"), digits = negative ? text.slice(1) : text, sign = negative ? "−" : "";
  const unit = unitText(name);
  if (unit === "minor units" && money) {
    const padded = digits.padStart(money.minorDigits + 1, "0"), cut = padded.length - money.minorDigits;
    return `${sign}${grouped(padded.slice(0, cut))}${money.minorDigits ? `.${padded.slice(cut)}` : ""} ${money.currency}`;
  }
  if (unit === "parts per million") {
    const padded = digits.padStart(5, "0"), cut = padded.length - 4, rest = padded.slice(cut).replace(/0+$/, "");
    return `${sign}${grouped(padded.slice(0, cut))}${rest ? `.${rest}` : ""}%`;
  }
  return unit ? `${sign}${grouped(digits)} ${unit}` : typeof value === "number" && Math.abs(value) >= 10_000 ? `${sign}${grouped(digits)}` : `${sign}${digits}`;
}

/** The name whose unit a table value has: its own, or that of its group when only the group states one ("calledMinor.min"). */
export const unitName = ({ name, unit }: { name: string; unit: unknown }): string => unit !== null && unitText(name) === null ? name.split(".")[0]! : name;

export type Fact = { path: string; name: string; value: Json };
/** Every single value of a result that stands outside its tables, in the order the model gave them. */
export function resultFacts(output: Record<string, Json>): Fact[] {
  const facts: Fact[] = [];
  const visit = (value: Json, path: string, name: string) => {
    if (isRecord(value) && !isFraction(value)) for (const [key, child] of Object.entries(value)) visit(child as Json, path ? `${path}.${key}` : key, key);
    else if (Array.isArray(value)) { if (value.every(item => !isRecord(item) || isFraction(item))) facts.push({ path, name, value: value.map(item => exactText(item) ?? "none").join(", ") }); }
    else facts.push({ path, name, value });
  };
  visit(output, "", "");
  return facts;
}

export type TableRow = { group: string; row: Record<string, Json> };
/** The rows of one result table. Rows below separate parents keep the parent's place as their group. */
export function tableRows(table: Pick<ResultTable, "path">, output: unknown): TableRow[] {
  const walk = (value: unknown, [step, ...rest]: string[], group: string): TableRow[] => {
    if (step === undefined || !isRecord(value)) return [];
    const list = step.endsWith("[]"), name = list ? step.slice(0, -2) : step, child = value[name];
    if (!list) return walk(child, rest, group);
    if (!Array.isArray(child)) return [];
    return rest.length ? child.flatMap((item, index) => walk(item, rest, `${group ? `${group} / ` : ""}${parentName(item, name, index)}`))
      : child.filter(isRecord).map(row => ({ group, row: row as Record<string, Json> }));
  };
  return walk(output, table.path.split("."), "");
}
const parentName = (item: unknown, name: string, index: number) => {
  const id = isRecord(item) ? [item.id, item.scenarioId, item.facilityId, item.name].find(value => typeof value === "string") : undefined;
  return `${name} ${id ?? index + 1}`;
};

/** One value for a CSV cell. Text that a spreadsheet would run as a formula gets a leading apostrophe; numbers stay as they are. */
export function csvCell(value: unknown) {
  const text = exactText(value) ?? "";
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?(\/\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function tableCsv(table: ResultTable, output: unknown) {
  const rows = tableRows(table, output), parents = rows.some(row => row.group);
  const names = table.fields.map(item => item.name);
  return [[...(parents ? ["parent"] : []), ...names], ...rows.map(({ group, row }) => [...(parents ? [group] : []), ...names.map(name => rowField(row, name))])]
    .map(cells => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export type Difference = { path: string; name: string; before: Json | undefined; after: Json | undefined; change: string | null };
/** The single values of two results side by side. The change is exact, and is given only for whole numbers. */
export function factDifferences(before: Record<string, Json>, after: Record<string, Json>): Difference[] {
  const left = new Map(resultFacts(before).map(fact => [fact.path, fact])), right = new Map(resultFacts(after).map(fact => [fact.path, fact]));
  return [...new Set([...left.keys(), ...right.keys()])].map(path => {
    const a = left.get(path), b = right.get(path), [x, y] = [exactText(a?.value), exactText(b?.value)];
    const whole = x !== null && y !== null && /^-?\d+$/.test(x) && /^-?\d+$/.test(y);
    return { path, name: (a ?? b)!.name, before: a?.value, after: b?.value, change: whole ? (BigInt(y) - BigInt(x)).toString() : null };
  }).filter(row => exactText(row.before) !== exactText(row.after));
}
