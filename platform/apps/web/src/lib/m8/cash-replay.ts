// #82: reproduce an opened authorized cash run through the owner API. Historical retrieval reads stored evidence and
// computes nothing; a replay asks the owner to execute again. "Reproduced" is shown only when the owner reports an
// exact match AND the returned output digest equals the digest this browser verified for the run's receipt.
import { z } from "zod";
import { API_BASE } from "../utils.ts";
import { NO_ANSWER, SIGNED_OUT } from "./service-state-copy.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const artifactIdentity = z.object({ id: z.string(), sha256: digest, mediaType: z.string(), bytes: z.number().int().nonnegative() });
const outputReceipt = z.object({
  id: z.string(), runId: z.string(), attemptId: z.string(), manifestId: z.string(), modelVersionId: z.string(),
  artifact: artifactIdentity, createdAt: z.string(),
}).passthrough();

export const historicalResponse = z.object({
  mode: z.literal("retrieve_evidence"),
  executed: z.literal(false),
  output: outputReceipt,
  sourceRevision: z.string(),
  engine: artifactIdentity,
  artifactDigestVerified: z.boolean(),
}).passthrough();
export type Historical = z.infer<typeof historicalResponse>;

export const replayReceipt = z.object({
  mode: z.enum(["exact_replay", "approximate_rerun"]),
  status: z.enum(["blocked", "failed", "passed", "inconclusive"]),
  requestAttemptId: z.string(),
  originalReceiptId: z.string(),
  originalAttemptId: z.string(),
  newAttemptId: z.string().nullable(),
  manifestId: z.string(),
  engineDigest: z.string().nullable(),
  inputMatch: z.boolean().nullable(),
  outputMatch: z.boolean().nullable(),
  outputDigest: digest.nullable(),
  reason: z.string(),
  limitations: z.array(z.string()),
});
export const replayView = z.object({
  replay: replayReceipt,
  attempt: z.object({ id: z.string(), runId: z.string(), parentAttemptId: z.string().nullable() }).passthrough(),
  output: outputReceipt.nullable(),
  completedAt: z.string().nullable(),
});
export type ReplayView = z.infer<typeof replayView>;
export type ReplayMode = ReplayView["replay"]["mode"];

export type ReplayCall =
  | { ok: true; status: number; view: ReplayView }
  | { ok: false; status: number; error: string };

/** The owner answers a replay with its receipt on 200, 202, 422 and 503; anything else is an error with no receipt. */
const RECEIPT_STATUSES = new Set([200, 202, 422, 503]);

export async function replayCall(path: string, init?: RequestInit): Promise<ReplayCall> {
  let response: Response;
  try {
    response = await fetch(API_BASE + path, { cache: "no-store", ...init });
  } catch {
    return { ok: false, status: 0, error: "control_api_unavailable" };
  }
  const body = await response.json().catch(() => null);
  if (!RECEIPT_STATUSES.has(response.status)) {
    return { ok: false, status: response.status, error: typeof body?.error === "string" ? body.error : "unknown" };
  }
  const parsed = replayView.safeParse(body);
  return parsed.success ? { ok: true, status: response.status, view: parsed.data } : { ok: false, status: 502, error: "unexpected_response_shape" };
}

export function requestReplay(runId: string, mode: ReplayMode, idempotencyKey: string) {
  return replayCall(`/v1/financial/cash-runs/${encodeURIComponent(runId)}/replays`, {
    method: "POST",
    headers: { "content-type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ mode }),
  });
}

export function readReplay(runId: string, replayId: string) {
  return replayCall(`/v1/financial/cash-runs/${encodeURIComponent(runId)}/replays/${encodeURIComponent(replayId)}`);
}

const REASON: Record<string, string> = {
  exact_output_digest_match: "The new output's digest equals the original receipt's digest.",
  output_digest_mismatch: "The new output's digest differs from the original receipt's digest.",
  new_attempt_no_exact_reproduction_claim: "A new attempt ran. A re-run makes no claim that it reproduces the original.",
  no_company_could_be_ranked: "No company had what one of the two screens needs, so neither made a ranking. The result names the reason for each company.",
  no_portfolio_was_formed: "No group had names on both sides, so nothing was bought or sold. The result is zero for that reason only.",
  abstained_insufficient_data: "No day of a test period has a signal that can be scored. The result shows the period, without a score.",
  unavailable_no_resolved_bars: "No day of a training period or of a test period has enough days before and after it to say whether it was a turn.",
  no_week_with_enough_coverage: "The sources saw too few ships in every requested week, or their share is not known. The result shows what was seen, without an estimate.",
  no_section_could_be_read: "No section of the filing could be read. The result gives the reason for each section.",
  documents_need_review: "No difference was found, but some texts could not be used. A person must read them first.",
  route_search_stopped_early: "The search stopped at its largest number of routes, so a better route may exist.",
  execution_in_progress: "The owner is still executing the replay.",
  original_input_or_context_mismatch: "The stored input no longer matches the digest recorded for the original run.",
  replay_feature_snapshot_binding_unavailable: "This run uses more than one dataset snapshot, which replay cannot bind yet.",
  exact_engine_environment_or_determinism_unavailable:
    "The engine, source revision or environment that produced the original is not the one available now, so an exact replay cannot run.",
  runner_or_output_admission_failed: "The engine ran but its output could not be admitted.",
  rerun_policy_denied: "Your access changed while the replay was running. Its result was not recorded.",
  original_artifact_unavailable_or_corrupt: "The original artifact changed or became unavailable during the replay.",
  backend_or_original_binding_unavailable: "The owner has no runner or original binding for this run.",
};
export const reasonText = (reason: string) => REASON[reason] ?? `The owner reported “${reason}”.`;

export type ReplayOutcome = {
  kind: "reproduced" | "not_reproduced" | "rerun_recorded" | "blocked" | "failed" | "in_progress" | "integrity";
  title: string;
  detail: string;
};

/**
 * What the user may conclude. The owner's "passed" is not enough on its own: the output digest it returns must also
 * equal the receipt digest this browser verified when it opened the run.
 */
export function interpretReplay(view: ReplayView, verifiedReceiptSha: string): ReplayOutcome {
  const r = view.replay;
  const detail = reasonText(r.reason);
  if (view.completedAt === null || (r.status === "inconclusive" && r.reason === "execution_in_progress")) {
    return { kind: "in_progress", title: "Replay still running · no result yet", detail };
  }
  if (r.status === "blocked") return { kind: "blocked", title: "Replay blocked · nothing was executed", detail };
  if (r.status === "failed") {
    if (r.reason === "output_digest_mismatch") return { kind: "not_reproduced", title: "Not reproduced · the output differs", detail };
    return { kind: "failed", title: "Replay failed · no output was recorded", detail };
  }
  if (r.status === "passed") {
    if (r.mode === "exact_replay" && r.outputMatch === true && r.outputDigest === verifiedReceiptSha) {
      return { kind: "reproduced", title: "Reproduced · identical output", detail };
    }
    return {
      kind: "integrity",
      title: "Owner reported a match this browser could not confirm",
      detail: `The returned output digest ${r.outputDigest ?? "(none)"} does not equal the verified receipt digest ${verifiedReceiptSha}. Treat this result as unconfirmed.`,
    };
  }
  // inconclusive and complete: a re-run with a new attempt.
  return { kind: "rerun_recorded", title: "Re-run recorded · not a reproduction claim", detail };
}

/** How a request that returned no receipt should be presented. Nothing is reported as executed. */
export function replayErrorText(status: number, error: string): { title: string; detail: string; retrySameKey: boolean } {
  if (status === 0)
    return { title: "No answer from the owner", detail: "The request may or may not have reached the owner. Retrying reuses the same request key, so it cannot start a second replay.", retrySameKey: true };
  if (status === 401) return { title: SIGNED_OUT.title, detail: `${SIGNED_OUT.text} Nothing was replayed.`, retrySameKey: true };
  if (status === 403) return { title: "Replay is not permitted for your access", detail: "Replaying needs replay:read, replay:run and runs:write on this project. Nothing was executed.", retrySameKey: false };
  if (status === 404) return { title: "Run or replay not found", detail: "The owner answers “not found” both when a record does not exist and when your access no longer covers it.", retrySameKey: false };
  if (status === 429) return { title: "Too many requests · nothing new was started", detail: "Wait, then retry with the same request key.", retrySameKey: true };
  if (error === "idempotency_conflict")
    return { title: "Request key already used for a different replay", detail: "Start a new request instead.", retrySameKey: false };
  if (status === 502) return { title: "Unexpected answer from the owner", detail: "The response did not match the replay contract, so it is not shown as a result.", retrySameKey: true };
  return { title: "The owner did not complete the request", detail: `Error ${status}: ${error}.`, retrySameKey: true };
}

/** Reading stored evidence executes nothing, so its errors never mention a replay. */
export function historicalErrorText(status: number, error: string): { title: string; detail: string } {
  if (status === 0) return { title: NO_ANSWER.title, detail: NO_ANSWER.readText };
  if (status === 401) return { title: SIGNED_OUT.title, detail: SIGNED_OUT.text };
  if (status === 403) return { title: "Reading stored evidence is not permitted for your access", detail: "It needs replay:read on this project." };
  if (status === 404) return { title: "Stored evidence not found", detail: "The owner answers “not found” both when a record does not exist and when your access no longer covers it." };
  if (status === 502) return { title: "Unexpected answer from the owner", detail: "The response did not match the historical-evidence contract, so it is not shown." };
  return { title: "The owner did not return the stored evidence", detail: `Error ${status}: ${error}.` };
}
