/**
 * Run record adapter (#1292): reads one run's stored evidence through the same-origin `/api/control` proxy.
 *
 * Reading is retrieval only: every call here is a GET, so opening a record never asks for a run. Access is checked on
 * every open: a malformed link is refused before any request; a project absent from `GET /v1/projects` is the
 * no-current-access state (revoked, expired and never granted look alike); and a missing run and another project's
 * run are one "Not found or not shared with you" state, because the API answers both with 404 `not_found`. None of
 * these states carries record content.
 *
 * Not here yet: the twelve-item bundle (#1262's builder) and the printed status labels (#1289). Items whose source
 * records do not exist (input origin #1266, reviewer decision #1264, reproduction command #1265) read
 * "Not recorded for this run" with the reason.
 */
import { z } from "zod";
import { Digest, Id } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt } from "@gefi/schemas/domain/manifests";
import { cashCall, projectsResponse, sha256Hex } from "./authorized-cash";
import { parseRunRecordLink, type RunRecordLink } from "./run-record-link";

export const NOT_RECORDED = "Not recorded for this run";
const MAX_ARTIFACT = 4 * 1024 * 1024;

export const runReadResponse = z.object({
  runId: Id, manifestId: Digest, modelDefinitionId: Id, modelVersionId: Id, sourceRevision: z.string().min(1),
  sourceDigest: Digest, environmentDigest: Digest, requestedAssurance: z.string().min(1), attempts: z.array(Attempt).min(1),
});
export const attemptReadResponse = z.object({
  attempt: Attempt, receipts: z.array(OutputReceipt),
  evidence: z.object({ id: Id, status: z.string() }).nullable(),
});

export type RecordState =
  | { kind: "invalid_link"; title: string; detail: string }
  | { kind: "no_current_access"; title: string; detail: string }
  | { kind: "not_found_or_not_shared"; title: string; detail: string }
  | { kind: "unavailable"; title: string; detail: string; code: string }
  | { kind: "integrity"; title: string; detail: string; code: string }
  | { kind: "record"; projectId: string; run: z.infer<typeof runReadResponse>; attempts: AttemptView[] };

export type AttemptView = z.infer<typeof attemptReadResponse> & { origin: string };

const invalid = (): RecordState => ({ kind: "invalid_link", title: "This run link is not valid",
  detail: "The link does not name one project and one run. Open the run again from its project." });
const noAccess = (): RecordState => ({ kind: "no_current_access", title: "You do not currently have access to this project",
  detail: "Your access may have been revoked or expired, or was never granted. A project owner can grant access." });
const notFound = (): RecordState => ({ kind: "not_found_or_not_shared", title: "Not found or not shared with you",
  detail: "No run with this id is available to you in this project." });

function failed(status: number, error: string): RecordState {
  if (status === 400 && error === "invalid_evidence_identity") return invalid();
  if (status === 404) return notFound();
  if (status === 401 || status === 403) return noAccess();
  if (status === 502 || error === "evidence_integrity_unavailable") return { kind: "integrity", code: error,
    title: "The stored record did not pass its integrity check", detail: "Nothing from it is shown." };
  return { kind: "unavailable", code: error, title: "The evidence service did not answer; nothing is shown in its place",
    detail: "Reading again sends no run request." };
}

/** How an attempt came to exist, from stored fields only. */
export function attemptOrigin(attempt: z.infer<typeof Attempt>, attempts: readonly z.infer<typeof Attempt>[]): string {
  if (attempt.parentAttemptId === null) return "Original attempt";
  if (!attempts.some((row) => row.id === attempt.parentAttemptId)) return `Linked to attempt ${attempt.parentAttemptId}, which is not in this run`;
  return `Exact replay of attempt ${attempt.parentAttemptId}`;
}

const base = (projectId: string) => "/v1/projects/" + encodeURIComponent(projectId);

/** Opens one run record. GET requests only. */
export async function openRunRecord(query: URLSearchParams | Record<string, string | string[] | undefined>, signal: AbortSignal): Promise<RecordState> {
  const link: RunRecordLink = parseRunRecordLink(query);
  if (link.kind === "invalid_link") return invalid();
  const projects = await cashCall("/v1/projects", projectsResponse, { signal });
  if (!projects.ok) return failed(projects.status, projects.error);
  if (!projects.data.projectIds.includes(link.projectId)) return noAccess();
  const run = await cashCall(`${base(link.projectId)}/runs/${encodeURIComponent(link.runId)}`, runReadResponse, { signal });
  if (!run.ok) return failed(run.status, run.error);
  if (run.data.runId !== link.runId) return failed(502, "run_identity_mismatch");
  const attempts: AttemptView[] = [];
  for (const listed of run.data.attempts) {
    if (listed.runId !== link.runId || listed.manifestId !== run.data.manifestId) return failed(502, "run_identity_mismatch");
    const read = await cashCall(`${base(link.projectId)}/attempts/${encodeURIComponent(listed.id)}`, attemptReadResponse, { signal });
    if (!read.ok) return failed(read.status, read.error);
    const row = read.data;
    if (JSON.stringify(row.attempt) !== JSON.stringify(listed) || row.receipts.some((receipt) => receipt.runId !== link.runId ||
      receipt.attemptId !== listed.id || receipt.manifestId !== run.data.manifestId || receipt.modelVersionId !== run.data.modelVersionId ||
      receipt.scope.projectId !== link.projectId)) return failed(502, "run_identity_mismatch");
    attempts.push({ ...row, origin: attemptOrigin(listed, run.data.attempts) });
  }
  return { kind: "record", projectId: link.projectId, run: run.data, attempts };
}

export type ArtifactCheck = { kind: "verified"; sha256: string; bytes: number } | { kind: "mismatch" | "unavailable"; code: string };

/** Reads stored artifact bytes and checks them against the receipt digest and the response header. GET only. */
export async function verifyStoredArtifact(projectId: string, receipt: z.infer<typeof OutputReceipt>, signal: AbortSignal): Promise<ArtifactCheck> {
  if (receipt.artifact.bytes > MAX_ARTIFACT) return { kind: "unavailable", code: "artifact_too_large_for_view" };
  let response: Response;
  try {
    response = await fetch(`/api/control${base(projectId)}/receipts/${encodeURIComponent(receipt.id)}/artifact`, { cache: "no-store", signal });
  } catch {
    return { kind: "unavailable", code: "control_api_unavailable" };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return { kind: "unavailable", code: (await response.json().catch(() => null))?.error ?? String(response.status) };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = await sha256Hex(bytes.buffer);
  if (bytes.byteLength !== receipt.artifact.bytes || digest !== receipt.artifact.sha256 ||
    response.headers.get("x-content-sha256") !== receipt.artifact.sha256) return { kind: "mismatch", code: "artifact_bytes_mismatch" };
  return { kind: "verified", sha256: digest, bytes: bytes.byteLength };
}

/** Labels for the three ways a result reaches the page. None is a reproduction. */
export const RESULT_ORIGIN = {
  stored: "Stored evidence, read again",
  repeated: "Stored result for a repeated request",
  newRun: "New run, not a reproduction",
} as const;

/** Labels a run response: `replayed: true` is the stored run for a repeated request; a different run id is a new run. */
export function runResponseOrigin(row: { runId: string; replayed: boolean }, originalRunId: string | null) {
  if (row.replayed) return RESULT_ORIGIN.repeated;
  if (originalRunId !== null && row.runId === originalRunId) throw new Error("new_run_reused_original_id");
  return RESULT_ORIGIN.newRun;
}

/** Items whose source records do not exist yet. Each shows its reason; none is inferred from another field. */
export const UNRECORDED_ITEMS = [
  { item: "input_origin", value: NOT_RECORDED, reason: "Input origin is recorded by manifest v2 (#1266), which this run predates." },
  { item: "reviewer_decision", value: NOT_RECORDED, reason: "Bundle reviews (#1264) are not recorded yet. The stored review state is shown separately." },
  { item: "reproduction_command", value: NOT_RECORDED, reason: "Exact replay and the reproduce command (#1265) are not available yet." },
] as const;

