import { z } from "zod";
import { statusMapping } from "@gefi/schemas";
import { canonical, Digest, Id, Revision, Status } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { cashCall, projectsResponse, sha256Hex } from "./authorized-cash.ts";

// Run record adapter (#1292). Reads one run through the same-origin /api/control proxy with GET requests only,
// checks that every record belongs to the run and project in the URL, and describes the twelve definition-of-done
// items (#1262). It renders nothing. The items themselves come from the evidence bundle (`run-bundle.ts`); this module
// reads the run, its attempts and stored output, lists saved runs, and asks for a new run or an exact replay.

export const NOT_RECORDED = "Not recorded for this run";
export const NOT_FOUND_OR_NOT_SHARED = "Not found or not shared with you";
export const REPLAYED_LABEL = "Stored result for a repeated request";
export const RUN_AGAIN_LABEL = "New run, not a reproduction";

/** Printed outcome from the shared evidence vocabulary. */
export function statusText(value: unknown) {
  const outcome = Status.safeParse(value);
  if (!outcome.success) return { label: "Not recorded", meaning: "No status of this kind is recorded for this run." };
  const { label, meaning } = statusMapping("outcome", outcome.data);
  return { label, meaning };
}

export const RUN_RECORD_ITEMS = [
  { key: "model_version", label: "Model and version" },
  { key: "dataset_rights", label: "Dataset snapshot and rights record" },
  { key: "cutoff_split", label: "Cutoff and split" },
  { key: "configuration", label: "Configuration and assumptions" },
  { key: "runtime_dependencies", label: "Runtime and dependencies" },
  { key: "seed_runtime_profile", label: "Seed and runtime profile" },
  { key: "schema_validation", label: "Schema validation" },
  { key: "redacted_logs", label: "Redacted logs" },
  { key: "baseline", label: "Baseline and benchmark" },
  { key: "limitations", label: "Limitations and failure state" },
  { key: "reviewer_decision", label: "Reviewer decision" },
  { key: "reproduction_command", label: "Reproduction command" },
] as const;
const runRead = z.object({
  runId: Id, manifestId: Digest, modelDefinitionId: Id, modelVersionId: Id, sourceRevision: Revision,
  sourceDigest: Digest, environmentDigest: Digest, requestedAssurance: z.enum(["none", "simulation", "genuine_proof"]),
  pin: z.object({ status: z.string() }).passthrough(),
  attempts: z.array(Attempt).min(1),
  /** The inputs a valuation run stored; null when it stored none or the reader may not see its model. */
  input: z.record(z.string(), z.json()).nullable().default(null),
  /** Where each input came from; null for a version 1 manifest, which did not record it. */
  inputs: z.array(z.object({ name: z.string(), origin: z.enum(["source_snapshot", "generated", "caller_supplied", "synthetic"]) })).nullable().default(null),
});
const currentProjects = projectsResponse.extend({ organizationId: Id });
const attemptRead = z.object({
  attempt: Attempt,
  receipts: z.array(OutputReceipt),
  evidence: z.object({ id: Id, status: Status }).nullable(),
});
export type RunRead = z.infer<typeof runRead>;
export type AttemptRead = z.infer<typeof attemptRead>;

export type RecordLink = { projectId: string; runId: string };
export type RunRecordState =
  | { kind: "invalid_link" }
  | { kind: "no_current_access"; projectId: string }
  | { kind: "not_found"; text: typeof NOT_FOUND_OR_NOT_SHARED }
  | { kind: "unavailable"; status: number; code: string }
  | { kind: "record"; link: RecordLink; run: RunRead; attempts: AttemptRead[] };

/** The URL names one project and one run; anything else is the invalid-link state, and nothing is requested. */
export function parseRecordLink(projectId: unknown, runId: unknown): RecordLink | null {
  return Id.safeParse(projectId).success && Id.safeParse(runId).success ? { projectId: projectId as string, runId: runId as string } : null;
}

const path = (link: RecordLink, resource: string, id: string) =>
  "/v1/projects/" + encodeURIComponent(link.projectId) + "/" + resource + "/" + encodeURIComponent(id);

class RecordMismatch extends Error {}

function checkRun(link: RecordLink, run: RunRead) {
  if (run.runId !== link.runId || run.attempts.some((attempt) => attempt.runId !== run.runId || attempt.manifestId !== run.manifestId)) {
    throw new RecordMismatch("run_identity_mismatch");
  }
}

function checkAttempt(link: RecordLink, organizationId: string, run: RunRead, expected: z.infer<typeof Attempt>, read: AttemptRead) {
  if (read.attempt.id !== expected.id || read.attempt.runId !== run.runId || read.attempt.manifestId !== run.manifestId ||
      read.attempt.parentAttemptId !== expected.parentAttemptId || read.attempt.createdAt !== expected.createdAt) {
    throw new RecordMismatch("attempt_identity_mismatch");
  }
  for (const receipt of read.receipts) {
    if (receipt.runId !== run.runId || receipt.attemptId !== read.attempt.id || receipt.manifestId !== run.manifestId ||
      receipt.modelVersionId !== run.modelVersionId || receipt.scope.projectId !== link.projectId ||
      receipt.scope.tenantId !== organizationId) {
      throw new RecordMismatch("receipt_identity_mismatch");
    }
  }
}

type Access = { ok: true; organizationId: string | null } | { ok: false; state: Extract<RunRecordState, { kind: "no_current_access" | "unavailable" }> };
/**
 * The reader's current access to the project. The API does not let a reviewer list projects, though a grant lets them read a
 * project's records. For them the organization stays unknown and each record's own route decides access.
 */
export async function currentAccess(projectId: string, signal?: AbortSignal): Promise<Access> {
  const projects = await cashCall("/v1/projects", currentProjects, { signal });
  if (!projects.ok) return projects.status === 403 && projects.error === "permission_denied" ? { ok: true, organizationId: null }
    : { ok: false, state: { kind: "unavailable", status: projects.status, code: projects.error } };
  return projects.data.projectIds.includes(projectId) ? { ok: true, organizationId: projects.data.organizationId }
    : { ok: false, state: { kind: "no_current_access", projectId } };
}
/**
 * "Read stored evidence": retrieval only. Every request is a GET of a stored record; no run is requested.
 * A project absent from GET /v1/projects is the no-current-access state (revoked, expired and never granted
 * look alike). A missing run and another project's run are the same 404 `not_found`, so they share one state.
 */
export async function readRunRecord(link: RecordLink, signal?: AbortSignal): Promise<RunRecordState> {
  const access = await currentAccess(link.projectId, signal);
  if (!access.ok) return access.state;
  const run = await cashCall(path(link, "runs", link.runId), runRead, { signal });
  if (!run.ok) {
    if (run.status === 404) return { kind: "not_found", text: NOT_FOUND_OR_NOT_SHARED };
    if (run.status === 400 && run.error === "invalid_evidence_identity") return { kind: "invalid_link" };
    return { kind: "unavailable", status: run.status, code: run.error };
  }
  try {
    checkRun(link, run.data);
    const attempts: AttemptRead[] = [];
    let organizationId = access.organizationId;
    for (const attempt of run.data.attempts) {
      const read = await cashCall(path(link, "attempts", attempt.id), attemptRead, { signal });
      if (!read.ok) return { kind: "unavailable", status: read.status, code: read.error };
      // With no organization to compare with, every receipt must at least name the same one.
      organizationId ??= read.data.receipts[0]?.scope.tenantId ?? null;
      checkAttempt(link, organizationId ?? "", run.data, attempt, read.data);
      attempts.push(read.data);
    }
    return { kind: "record", link, run: run.data, attempts };
  } catch (error) {
    if (error instanceof RecordMismatch) return { kind: "unavailable", status: 502, code: error.message };
    throw error;
  }
}

/** Recheck the current project and exact stored receipt before retrieving the artifact. */
export async function readArtifact(link: RecordLink, receipt: OutputReceipt, signal?: AbortSignal) {
  if (receipt.runId !== link.runId || receipt.scope.projectId !== link.projectId)
    return { ok: false as const, code: "artifact_identity_mismatch" };

  const access = await currentAccess(link.projectId, signal);
  if (!access.ok || (access.organizationId ?? receipt.scope.tenantId) !== receipt.scope.tenantId) {
    return { ok: false as const, code: "artifact_access_unavailable" };
  }

  const receiptPath = path(link, "receipts", receipt.id);
  const read = await cashCall(receiptPath, OutputReceipt, { signal });
  if (!read.ok) return { ok: false as const, code: "artifact_unavailable" };
  if (canonical(read.data) !== canonical(receipt)) return { ok: false as const, code: "artifact_identity_mismatch" };

  try {
    const response = await fetch(`/api/control${receiptPath}/artifact`, { cache: "no-store", signal });
    if (!response.ok || response.headers.get("x-content-sha256") !== receipt.artifact.sha256) {
      await response.body?.cancel().catch(() => {});
      return { ok: false as const, code: response.ok ? "artifact_digest_header_mismatch" : "artifact_unavailable" };
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== receipt.artifact.bytes || await sha256Hex(bytes) !== receipt.artifact.sha256) {
      return { ok: false as const, code: "artifact_bytes_mismatch" };
    }
    return { ok: true as const, bytes: new Uint8Array(bytes) };
  } catch {
    return { ok: false as const, code: "artifact_unavailable" };
  }
}

/** Attempts in creation order, each exact-replay attempt listed under the attempt it replays (#1265). */
export function attemptTree(attempts: readonly AttemptRead[]) {
  const children = new Map<string, AttemptRead[]>();
  const roots: AttemptRead[] = [];
  const ids = new Set(attempts.map((read) => read.attempt.id));
  for (const read of [...attempts].sort((a, b) => a.attempt.createdAt.localeCompare(b.attempt.createdAt))) {
    const parent = read.attempt.parentAttemptId;
    if (parent && ids.has(parent)) children.set(parent, [...(children.get(parent) ?? []), read]);
    else roots.push(read);
  }
  const walk = (read: AttemptRead, depth: number): { read: AttemptRead; depth: number }[] =>
    [{ read, depth }, ...(children.get(read.attempt.id) ?? []).flatMap((child) => walk(child, depth + 1))];
  return roots.flatMap((root) => walk(root, 0));
}

/** Label for a run-creating response: a replay is a stored result, never a new calculation. */
export function runResponseLabel(response: { runId: string; replayed: boolean }, originalRunId: string) {
  if (response.replayed) return REPLAYED_LABEL;
  if (response.runId === originalRunId) throw new Error("run_again_returned_original_run");
  return RUN_AGAIN_LABEL;
}

const ORIGIN_TEXT = {
  source_snapshot: "Source snapshot", generated: "Generated", caller_supplied: "Entered by the caller", synthetic: "Synthetic",
} as const;

/** Where the inputs came from (#1266), from the run read. */
export function inputOrigin(run: Pick<RunRead, "inputs">) {
  if (run.inputs === null) return `${NOT_RECORDED}. Input origin is recorded only in version-2 manifests.`;
  if (run.inputs.length === 0) return `${NOT_RECORDED}. The manifest names no inputs.`;
  return run.inputs.map((input) => `${input.name.replaceAll("_", " ")}: ${ORIGIN_TEXT[input.origin]}`).join("; ");
}

// ---- Saved runs, a new run, and an exact replay ----------------------------------------------------------------------

const pinned = z.object({ status: z.literal("pinned"), modelId: z.uuid(), modelVersion: z.number().int().positive(), scenarioId: z.uuid().nullable() });
/** The model a valuation run was made on; null for any other run, or when the reader may not see the model. */
export const runModel = (run: RunRead) => pinned.safeParse(run.pin).data ?? null;

const history = z.object({ runs: z.array(z.object({ runId: Id, createdAt: z.string(), status: Status.nullable(), scenarioId: z.uuid().nullable(),
  revision: z.object({ status: z.string() }) })), next: Id.nullable() });
export type SavedRun = z.infer<typeof history>["runs"][number];

const runsPath = (projectId: string, versionId: string) =>
  `/v1/projects/${encodeURIComponent(projectId)}/model-registry/${encodeURIComponent(versionId)}/runs`;

/** Runs of one model version on one project model, newest first. */
export function savedRuns(projectId: string, versionId: string, modelId: string, signal?: AbortSignal) {
  return cashCall(`${runsPath(projectId, versionId)}?${new URLSearchParams({ modelId, limit: "20" })}`, history, { signal });
}

const newRun = z.object({ runId: Id, replayed: z.boolean(), result: z.object({ wire: z.object({ runId: Id, status: Status, reason: z.string().optional() }) }) });

/** Asks the owner to run the same stored inputs again as a new run. The caller keeps the key and sends it again only to retry. */
export function runAgain(link: RecordLink, run: RunRead, key: string, signal?: AbortSignal) {
  const model = runModel(run);
  if (!model || !run.input) throw new Error("run_input_not_stored");
  return cashCall(runsPath(link.projectId, run.modelVersionId), newRun, { method: "POST", signal,
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: canonical({ modelId: model.modelId, modelVersion: model.modelVersion, input: run.input, proofRequired: false,
      ...(model.scenarioId ? { scenarioId: model.scenarioId } : {}) }) });
}

const replay = z.object({ replay: z.object({ status: Status, reason: z.string(), outputMatch: z.boolean().nullable() }) });

/** Runs the pinned engine again on this run's own inputs (#1265). The outcome belongs to the new attempt, never to the run. */
export function replayRun(link: RecordLink, run: RunRead, key: string, signal?: AbortSignal) {
  return cashCall(`${runsPath(link.projectId, run.modelVersionId)}/${encodeURIComponent(link.runId)}/replays`, replay, { method: "POST", signal,
    headers: { "Content-Type": "application/json", "Idempotency-Key": key }, body: canonical({ mode: "exact_replay" }) });
}

/** The pages of one stored run: its record, and its review with the approved evidence file. */
export const recordHref = (projectId: string, runId: string, compare?: string) =>
  `/workspace/runs?${new URLSearchParams({ project: projectId, run: runId, ...(compare ? { compare } : {}) })}`;
export const reviewHref = (projectId: string, kind: string, id: string) => `/reviews/bundle?${new URLSearchParams({ project: projectId, kind, id })}`;
