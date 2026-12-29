// #82: one Idempotency-Key per runway request, kept in this tab so a reload or a tab switch cannot create a second run.
// Only the key, a SHA-256 of the canonical request and the stored receipt ID are kept. The financial inputs never are.
import { sha256Hex } from "./authorized-cash";
import { EXECUTION_REASONS } from "./project-model-registry";
import { RunwayRequestError } from "./runway-run";

/** "sent": no answer was confirmed. "no_result": the service stored an attempt without a result. */
export type RunwayAttempt = { key: string; digest: string; status: "sent" | "no_result" | "stored"; receiptId: string | null };
export type AttemptScope = { tenantId: string; userId: string; projectId: string; versionId: string };
type Store = Pick<Storage, "getItem" | "setItem">;

const limit = 20;
// Keys for this page only, used when the browser refuses session storage.
const memory = new Map<string, RunwayAttempt[]>();
const isAttempt = (row: Partial<RunwayAttempt> | null): row is RunwayAttempt => typeof row === "object" && row !== null &&
  typeof row.key === "string" && /^[0-9a-f]{64}$/.test(row.digest ?? "") &&
  ["sent", "no_result", "stored"].includes(row.status ?? "") && (row.receiptId === null || typeof row.receiptId === "string") &&
  (row.status === "stored") === (row.receiptId !== null);

export const runwayRequestDigest = (body: string) => sha256Hex(new TextEncoder().encode(body).buffer as ArrayBuffer);

function browserStore(): Store | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}

export function runwayAttempts(scope: AttemptScope, store: Store | null = browserStore(), newKey: () => string = () => crypto.randomUUID()) {
  const name = "gefi.runway-attempts." + JSON.stringify([scope.tenantId, scope.userId, scope.projectId, scope.versionId]);
  const load = (): RunwayAttempt[] => {
    try {
      const saved: unknown = JSON.parse(store?.getItem(name) ?? "null");
      if (Array.isArray(saved)) return saved.filter(isAttempt);
    } catch { /* fall through to the copy held by this page */ }
    return memory.get(name) ?? [];
  };
  const save = (rows: RunwayAttempt[]) => {
    const kept = rows.slice(-limit);
    memory.set(name, kept);
    try { store?.setItem(name, JSON.stringify(kept)); } catch { /* storage unavailable: keys live for this page only */ }
  };
  return {
    last: () => load().at(-1) ?? null,
    lastStored: () => load().findLast((row) => row.status === "stored") ?? null,
    /** Reuses the key of an identical request unless the person asked for a new attempt. Saved before anything is sent. */
    begin(digest: string, startNew = false) {
      const rows = load();
      const earlier = rows.find((row) => row.digest === digest) ?? null;
      const known = startNew ? null : earlier;
      const attempt: RunwayAttempt = known ?? { key: newKey(), digest, status: "sent", receiptId: null };
      save([...rows.filter((row) => row.digest !== digest), attempt]);
      return { attempt, earlier, reused: known !== null };
    },
    settle(key: string, receiptId: string | null) {
      save(load().map((row) => row.key !== key ? row : { ...row, status: receiptId ? "stored" : "no_result", receiptId }));
    },
    /** Only for a new key the service refused before storing anything. The key it replaced, if any, comes back. */
    drop: (key: string, earlier: RunwayAttempt | null = null) =>
      save(load().flatMap((row) => row.key !== key ? [row] : earlier ? [earlier] : [])),
  };
}

/** retry "same_or_new": the outcome is unknown. "new": only a new attempt can help. null: change something first. */
export type RunwayProblem = { text: string; retry: "same_or_new" | "new" | null };

export function runwaySubmitProblem(status: number, code: string): RunwayProblem {
  if (status === 401) return { text: "Sign in again to access this project's runway runs.", retry: null };
  if (status === 403 || status === 404) return { text: "This request is not available under the current project access. No result was returned.", retry: null };
  if (status === 409) {
    if (code === "idempotency_conflict") return { text: "The service already holds a different request under this request key. Start a new attempt to run this one.", retry: "new" };
    if (code === "valuation_model_revision_changed") return { text: "The workspace model has changed since this request was written. Use its current revision, check the inputs, then run again.", retry: null };
    if (code === "valuation_activation_unavailable") return { text: "This model version is not active for new runs. Stored runs can still be opened. Recheck execution and access after it is active again.", retry: null };
    if (code === "model_version_suspended" || code === "model_use_not_current") return { text: EXECUTION_REASONS[code]!, retry: null };
    return { text: "The service refused this request. Recheck execution and access before you try again.", retry: null };
  }
  if (status === 413) return { text: "This request is too large to run.", retry: null };
  if (status === 400) return { text: "The service could not read this request. Check the inputs and run again.", retry: null };
  if (status === 502) return { text: "The service answered, but its result could not be verified. The run may be stored.", retry: "same_or_new" };
  return { text: "The result of this request was not confirmed. It was cut off or the service did not answer in time. A run may or may not be stored.", retry: "same_or_new" };
}

/**
 * Sends one request under its saved key and records the answer. A failure here is about the submission only: reading the
 * stored receipt afterwards is a separate step, so a failed read can never drop the key of a stored run.
 */
export async function submitRunway<Run extends { receipt: { id: string } | null }>(
  attempts: ReturnType<typeof runwayAttempts>, digest: string, startNew: boolean, request: (key: string) => Promise<Run>,
): Promise<{ kind: "answered"; run: Run } | { kind: "problem"; problem: RunwayProblem; code: string; refused: boolean }> {
  const { attempt, earlier, reused } = attempts.begin(digest, startNew);
  try {
    const run = await request(attempt.key);
    attempts.settle(attempt.key, run.receipt?.id ?? null);
    return { kind: "answered", run };
  } catch (error) {
    const [status, code] = error instanceof RunwayRequestError ? [error.status, error.code] : [0, ""];
    const problem = runwaySubmitProblem(status, code);
    const refused = !reused && problem.retry === null;
    if (refused) attempts.drop(attempt.key, earlier);
    // The service checks access and the model before it looks for a stored run, so this refusal says nothing about the earlier send.
    if (problem.retry === null && earlier?.status === "sent")
      problem.text += " Your earlier request was not confirmed and may already be stored. Look in Saved valuations.";
    return { kind: "problem", problem, code, refused };
  }
}

export function runwayReadProblem(status: number) {
  if (status === 401) return "Sign in again to access this project's runway runs.";
  if (status === 403 || status === 404) return "This run or receipt is unavailable under the current project access.";
  if (status === 400) return "Check the receipt identifier and retry.";
  if (status === 502) return "The runway receipt, artifact or balances could not be verified.";
  return "The stored run could not be read. Try again.";
}
