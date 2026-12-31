/**
 * Saved scenario comparisons of one model version (#2310). The service keeps the inputs, the changes and which run belongs to
 * each scenario. Every figure is read from that exact run, and a run that is not the recorded one is not shown.
 */
import { canonical, Digest, Id, Status, type Scope } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { cashCall, type CashCallResult } from "./authorized-cash.ts";
import { openModelRun, reasonText, runErrorText, type RunFailure, type RunOutcome, type ShownRun } from "./model-run.ts";
import type { Json } from "./model-run-form.ts";

const change = z.object({ path: z.string().min(1), value: z.union([z.string(), z.number(), z.boolean()]) });
const slot = z.object({
  id: z.string().min(1), name: z.string().min(1), changes: z.array(change), inputSha256: Digest, attempt: z.number().int().positive(),
  state: z.enum(["pending", "running", "completed", "failed", "withheld"]), reason: z.string().nullable(),
  run: z.object({ runId: Digest, attemptId: Id, manifestId: Digest, status: Status, receiptId: Id.nullable(), artifactSha256: Digest.nullable() }).nullable(),
});
const comparison = z.object({
  id: z.uuid(), projectId: Id, name: z.string().min(1), versionId: Id, modelId: z.string().min(1), modelVersion: z.number().int().positive(), revision: z.number().int().positive(),
  input: z.record(z.string(), z.json()), slots: z.array(slot).min(2), stale: z.string().nullable(), complete: z.boolean(), mayResume: z.boolean(), updatedAt: z.string(),
});
const listed = z.object({ comparisons: z.array(z.union([
  z.object({ id: z.uuid(), name: z.string(), versionId: Id, revision: z.number().int().positive(), scenarios: z.number().int().positive(), updatedAt: z.string() }),
  z.object({ id: z.uuid(), unavailable: z.string() }),
])) });
export type ScenarioChange = z.infer<typeof change>;
export type ScenarioSlot = z.infer<typeof slot>;
export type ScenarioComparison = z.infer<typeof comparison>;
export type SavedComparison = { id: string; name: string; revision: number; scenarios: number; updatedAt: string };
export type ScenarioPlan = { name: string; versionId: string; modelId: string; modelVersion: number; input: Record<string, Json>;
  variants: { slotId?: string; name: string; changes: ScenarioChange[] }[] };
/** What the page holds for one scenario: its exact run, or the reason why there are no figures. */
export type ShownSlot = { slot: ScenarioSlot; run: ShownRun | null; missing: string | null };

const mismatch: RunFailure = { ok: false, status: 502, code: "answer_mismatch" };
const base = (scope: Scope) => `/v1/projects/${encodeURIComponent(scope.projectId)}/scenario-comparisons`;
const failure = ({ status, error }: Extract<CashCallResult<unknown>, { ok: false }>): RunFailure => ({ ok: false, status, code: error });
const post = (body: string, signal: AbortSignal, key?: string): RequestInit => ({ method: "POST", signal, body, headers: { "Content-Type": "application/json", ...(key && { "Idempotency-Key": key }) } });

async function answer(scope: Scope, versionId: string, id: string | null, path: string, init: RequestInit): Promise<RunOutcome<ScenarioComparison>> {
  const read = await cashCall(path, comparison, init);
  if (!read.ok) return failure(read);
  const { data } = read;
  return data.projectId === scope.projectId && data.versionId === versionId && (id === null || data.id === id) ? { ok: true, data } : mismatch;
}
export const readComparison = (scope: Scope, versionId: string, id: string, signal: AbortSignal) => answer(scope, versionId, id, `${base(scope)}/${id}`, { signal });
/** Saves a new comparison, or the next revision of one. The same text and key give the same comparison. */
export const saveComparison = (scope: Scope, plan: ScenarioPlan, changed: { id: string; revision: number } | null, key: string, signal: AbortSignal) => changed
  ? answer(scope, plan.versionId, changed.id, `${base(scope)}/${changed.id}/revisions`, post(JSON.stringify({ expectedRevision: changed.revision, plan }), signal, key))
  : answer(scope, plan.versionId, null, base(scope), post(JSON.stringify(plan), signal, key));
/** Runs the next scenario that has no stored run. */
export const resumeComparison = (scope: Scope, { versionId, id, revision }: ScenarioComparison, retryFailed: boolean, signal: AbortSignal) =>
  answer(scope, versionId, id, `${base(scope)}/${id}/resumptions`, post(JSON.stringify({ revision, retryFailed }), signal));

/** The comparisons of this version, newest first, and how many cannot be shown. */
export async function listComparisons(scope: Scope, versionId: string, signal: AbortSignal): Promise<RunOutcome<{ saved: SavedComparison[]; unreadable: number }>> {
  const read = await cashCall(base(scope), listed, { signal });
  if (!read.ok) return failure(read);
  const saved = read.data.comparisons.flatMap(item => "name" in item && item.versionId === versionId ? [{ id: item.id, name: item.name, revision: item.revision, scenarios: item.scenarios, updatedAt: item.updatedAt }] : []);
  return { ok: true, data: { saved, unreadable: read.data.comparisons.filter(item => "unavailable" in item).length } };
}

const isGroup = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null;
export const valueAt = (input: Json, path: string): Json | undefined => path.split(".").reduce<Json | undefined>((at, part) => isGroup(at) && Object.hasOwn(at, part) ? at[part] : undefined, input);
/** The inputs of a scenario, as the service makes them: the base with each value replaced. Null when a place is not there. */
export function changedInput(input: Record<string, Json>, changes: ScenarioChange[]): Record<string, Json> | null {
  const next = structuredClone(input);
  for (const { path, value } of changes) {
    const parts = path.split("."), last = parts.pop()!, place = parts.length ? valueAt(next, parts.join(".")) : next;
    if (!isGroup(place) || !Object.hasOwn(place, last)) return null;
    place[last] = value;
  }
  return next;
}
/** The changes that turn the base into this input, or null when changing those places does not give it. */
export function changesFor(input: Record<string, Json>, wanted: Record<string, Json>, paths: string[]): ScenarioChange[] | null {
  const changes = paths.flatMap(path => { const value = valueAt(wanted, path); return ["string", "number", "boolean"].includes(typeof value) ? [{ path, value: value as string | number | boolean }] : []; });
  const made = changes.length === paths.length ? changedInput(input, changes) : null;
  return made && canonical(made) === canonical(wanted) ? changes : null;
}

const hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map(byte => byte.toString(16).padStart(2, "0")).join("");
const WAITING = { pending: "Not run yet", running: "Running now" } as const;

/** Reads the one run that a scenario points at. Its input, outcome and result must be the recorded ones. */
export async function readSlot(scope: Scope, versionId: string, item: ScenarioSlot, signal: AbortSignal): Promise<ShownSlot & { failure: RunFailure | null }> {
  if (!item.run) return { slot: item, run: null, failure: null, missing: item.state === "pending" || item.state === "running" ? WAITING[item.state] : comparisonReason(item.reason) };
  const { run } = item, read = await openModelRun(scope, versionId, run, signal);
  const lost = (failure: RunFailure) => ({ slot: item, run: null, failure, missing: `Not shown. ${comparisonErrorText(failure)}` });
  if (!read.ok) return lost(read);
  const { status, receipt, input } = read.data;
  if (status !== run.status || (receipt?.id ?? null) !== run.receiptId || (receipt?.artifact.sha256 ?? null) !== run.artifactSha256 || !input || await hex(canonical(input)) !== item.inputSha256) return lost(mismatch);
  return { slot: item, run: read.data, failure: null, missing: read.data.output ? null : `No result. ${reasonText(read.data.reason ?? "")}` };
}

const ERRORS: Record<string, string> = {
  invalid_comparison: "The service did not accept this comparison. Check the names and the inputs.",
  comparison_too_large: "The inputs are too large to save.",
  comparison_names_repeated: "Give each scenario its own name. “Base” is the form itself.",
  comparison_change_unknown: "A scenario changes an input that the base does not have.",
  comparison_change_repeated: "A scenario changes the same input twice.",
  comparison_changes_nothing: "A scenario changes nothing.",
  comparison_input_refused: "The inputs of a scenario do not fit this version.",
  comparison_slot_unknown: "The saved comparison has another set of scenarios now. Open it again.",
  comparison_revision_changed: "Another page saved a newer revision of this comparison. Open it again to go on.",
  comparison_model_fixed: "A saved comparison keeps its workspace model. Start a new comparison for another one.",
  comparison_model_revision_changed: "The workspace model has a newer revision. Finished runs stay as they are. To run the rest, put this comparison in the form and run it as a new revision.",
  comparison_engine_changed: "The model's calculation changed since this was saved. Finished runs stay as they are. To run the rest, put this comparison in the form and run it as a new revision.",
  comparison_running: "Another page is running a scenario of this comparison. Continue in a moment.",
  comparison_interrupted: "The last attempt gave no answer. Continue to look for its run.",
  comparison_run_changed: "The stored run is not the one that this comparison recorded",
  comparison_storage_full: "This project cannot save more comparisons or revisions.",
  comparison_history_changed: "The saved record could not be checked, so it is not shown.",
  comparison_content_deleted: "The content of this comparison was deleted.",
  comparison_not_yours: "Only the person who made a comparison can change or continue it.",
  dataset_binding_required: "This version runs only on a dataset of the project, so scenarios cannot be saved for it.",
  organization_frozen: "This organisation is leaving, so nothing new can be started.",
};
export const comparisonErrorText = (failure: { status: number; code: string }) => Object.hasOwn(ERRORS, failure.code) ? ERRORS[failure.code]! : runErrorText(failure);
export const comparisonReason = (reason: string | null) => reason && Object.hasOwn(ERRORS, reason) ? ERRORS[reason]! : reasonText(reason ?? "not_available");
