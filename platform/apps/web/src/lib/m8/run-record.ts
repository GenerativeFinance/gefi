import { z } from "zod";
import { statusMapping } from "@gefi/schemas";
import { canonical, Digest, Id, Revision, Status } from "@gefi/schemas/domain/common";
import { Attempt, ManifestBodyV2, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { cashCall, projectsResponse, sha256Hex } from "./authorized-cash.ts";

// Run record adapter (#1292). Reads one run through the same-origin /api/control proxy with GET requests only,
// checks that every record belongs to the run and project in the URL, and describes the twelve definition-of-done
// items (#1262). It renders nothing. Until #1262 PR 2 merges, items the run read does not return are "Not recorded
// for this run" with the record that will supply them; nothing is inferred.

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
export type RunRecordItemKey = (typeof RUN_RECORD_ITEMS)[number]["key"];
export type RunRecordItem = { key: RunRecordItemKey; label: string } &
  ({ recorded: true; value: string } | { recorded: false; text: typeof NOT_RECORDED; reason: string });

const runRead = z.object({
  runId: Id, manifestId: Digest, modelDefinitionId: Id, modelVersionId: Id, sourceRevision: Revision,
  sourceDigest: Digest, environmentDigest: Digest, requestedAssurance: z.enum(["none", "simulation", "genuine_proof"]),
  pin: z.object({ status: z.string() }).passthrough(),
  attempts: z.array(Attempt).min(1),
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

/**
 * "Read stored evidence": retrieval only. Every request is a GET of a stored record; no run is requested.
 * A project absent from GET /v1/projects is the no-current-access state (revoked, expired and never granted
 * look alike). A missing run and another project's run are the same 404 `not_found`, so they share one state.
 */
export async function readRunRecord(link: RecordLink, signal?: AbortSignal): Promise<RunRecordState> {
  const projects = await cashCall("/v1/projects", currentProjects, { signal });
  if (!projects.ok) return { kind: "unavailable", status: projects.status, code: projects.error };
  if (!projects.data.projectIds.includes(link.projectId)) return { kind: "no_current_access", projectId: link.projectId };
  const run = await cashCall(path(link, "runs", link.runId), runRead, { signal });
  if (!run.ok) {
    if (run.status === 404) return { kind: "not_found", text: NOT_FOUND_OR_NOT_SHARED };
    if (run.status === 400 && run.error === "invalid_evidence_identity") return { kind: "invalid_link" };
    return { kind: "unavailable", status: run.status, code: run.error };
  }
  try {
    checkRun(link, run.data);
    const attempts: AttemptRead[] = [];
    for (const attempt of run.data.attempts) {
      const read = await cashCall(path(link, "attempts", attempt.id), attemptRead, { signal });
      if (!read.ok) return { kind: "unavailable", status: read.status, code: read.error };
      checkAttempt(link, projects.data.organizationId, run.data, attempt, read.data);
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

  const projects = await cashCall("/v1/projects", currentProjects, { signal });
  if (!projects.ok || projects.data.organizationId !== receipt.scope.tenantId ||
      !projects.data.projectIds.includes(link.projectId)) {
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

/** Input origin from a version-2 manifest body (#1266); any other body reads "Not recorded for this run". */
export function inputOrigin(manifestBody: unknown) {
  const parsed = ManifestBodyV2.safeParse(manifestBody);
  if (!parsed.success) return { recorded: false as const, text: NOT_RECORDED, reason: "Input origin is recorded only in version-2 manifests (#1266)." };
  if (parsed.data.inputs.length === 0) return { recorded: false as const, text: NOT_RECORDED, reason: "The manifest names no inputs." };
  return { recorded: true as const, value: parsed.data.inputs.map((input) => `${input.name}: ${ORIGIN_TEXT[input.origin]}`).join("; ") };
}

const absent = (key: RunRecordItemKey, reason: string): RunRecordItem => ({
  key, label: RUN_RECORD_ITEMS.find((item) => item.key === key)!.label, recorded: false, text: NOT_RECORDED, reason,
});
const present = (key: RunRecordItemKey, value: string): RunRecordItem => ({
  key, label: RUN_RECORD_ITEMS.find((item) => item.key === key)!.label, recorded: true, value,
});

/**
 * The twelve items for one run, from the run read alone. Items 1 and 5 are fields of the run read; every other item
 * names the record that will supply it. #1262 PR 2's builder replaces this function without changing its output type.
 */
export function runRecordItems(run: RunRead): RunRecordItem[] {
  const bundle = "The evidence bundle (#1262) that records this item has not merged.";
  return [
    present("model_version", `${run.modelDefinitionId} · ${run.modelVersionId} · source ${run.sourceRevision}`),
    absent("dataset_rights", bundle),
    absent("cutoff_split", bundle),
    absent("configuration", bundle),
    present("runtime_dependencies", `source ${run.sourceDigest} · environment ${run.environmentDigest}`),
    absent("seed_runtime_profile", bundle),
    absent("schema_validation", bundle),
    absent("redacted_logs", "No run kind records redacted logs yet."),
    absent("baseline", bundle),
    absent("limitations", bundle),
    absent("reviewer_decision", "Review decisions for this run kind are not recorded yet (#1264)."),
    absent("reproduction_command", "No reproduction command is recorded for this run kind yet (#1265)."),
  ];
}
