// My workspace (#1256): the browser's client for erasing a saved run (/v1/personal/runs/:runId/erasure), through the
// server-side proxy. It names the run and sends no figure. A run is called erased only from a record the service
// returned, this file could read and that covers every version the page showed; no refusal reads as erased.
// Owner's answer 5 of 25 Dec 2026, which counsel has not reviewed: the figures of every version are removed, the ids and
// digests stay. Closing a whole workspace, and how long database backups are kept, wait for the retention decision (#1253).
import { EraseRunRequest, RunErasure } from "@gefi/schemas/domain/personal-report";
import {
  PERSONAL_API, personalKeys, personalOutcome, saveRunBody, type Fetcher, type Outcome, type PersonalKeys, type Refusal, type RunVersionView,
} from "./personal-workspace.ts";

export type { RunErasure } from "@gefi/schemas/domain/personal-report";

/**
 * Read before the choice. What stays is said as plainly as what goes. A digest is a plain SHA-256 value: whoever knows five
 * of the six inputs finds the last one by trying, so the page does not say that a digest gives nothing away.
 */
export const ERASE_FACTS = [
  { label: "Removed", text: "The six inputs and the result of every version of this run." },
  { label: "Kept", text: "The run number, version numbers, record IDs, digests and times, in My workspace and in this deployment\u2019s audit log. None of them is a figure. A digest is a fingerprint of the figures: they cannot be read from it, but a guess of all six inputs can be checked against it." },
  { label: "Report drafts", text: "A draft that cites this run stays in your list, but it can no longer be reopened." },
  { label: "Not reached", text: "Files you downloaded or printed, a result you kept in this browser, another tab that still shows the run, and database backups made earlier." },
] as const;
/** Said before a run is saved, because the ids and digests of a run outlive its figures. */
export const ERASE_LATER_TEXT = "Open the saved run and go to \u201cErase this run\u201d at its end. Its figures are removed; its number, record IDs, digests (fingerprints of the figures) and times stay.";

const ERASE_REFUSALS: Record<string, string> = {
  personal_store_failed: "The workspace service could not do this just now. Nothing was erased. You can try again.",
  too_many_requests: "Too many changes in a short time. Nothing was erased. Wait a minute, then try again.",
  version_conflict: "A newer version of this run exists. Nothing was erased. Load the page again, so that you see every version before you choose.",
};
const UNCONFIRMED = "The request was cut off or the answer could not be read. The figures may or may not be removed. Trying again is safe: a repeat changes nothing.";
const NOT_THIS_RUN = "The service answered, but not with a record of every version of this run, so this page does not call it erased. Open All saved runs to check.";

/** The mapping every personal route shares, in the words of erasing. */
export function erasureOutcome(status: number, code: string): Refusal | { kind: "ok" } {
  const shared = personalOutcome("write", status, code);
  if (shared.kind === "unconfirmed") return { ...shared, reason: UNCONFIRMED };
  if (shared.kind !== "refused") return shared;
  return { ...shared, reason: ERASE_REFUSALS[code] ?? "The service could not read this request. Nothing was erased." };
}

/**
 * What the page says when it has no erased record. `unsure`: the answer to an earlier try was lost. That try may have
 * removed the figures, so no later refusal says that nothing was erased.
 */
export function erasureProblem(refusal: Refusal, runId: string, unsure: boolean): string {
  const outcome = unsure ? `An earlier try to erase ${runId} was not confirmed, so its figures may already be removed.` : `${runId} was not erased.`;
  if (refusal.kind === "refused" || refusal.kind === "unconfirmed") return unsure ? refusal.reason.replace(/Nothing was (sent and nothing was )?erased\./, outcome) : refusal.reason;
  return refusal.kind === "not_found" ? "The workspace service did not find this run." : outcome;
}

/**
 * Erases the figures of every version of one run. `versions` are the versions on the page, oldest first; `confirmed` must be
 * the state of the tick on screen: without it nothing is sent. The request names the latest version on the page and, through
 * `fetcher`, the open workspace, so the service erases nothing that was saved, or that belongs to someone who signed in, since
 * the page was read. "ok" only for a record that names this run and covers each of the versions.
 */
export async function eraseRun(
  versions: readonly RunVersionView[], confirmed: boolean, keys: PersonalKeys = personalKeys(), fetcher: Fetcher, signal?: AbortSignal,
): Promise<Outcome<RunErasure>> {
  const latest = versions.at(-1), runId = latest?.displayId;
  if (!confirmed || !latest || !runId) return { kind: "refused", status: 0, code: "confirmation_required", reason: "Tick the box to confirm. Nothing was sent and nothing was erased." };
  let status: number, body: unknown;
  try {
    const response = await fetcher(`${PERSONAL_API}/runs/${encodeURIComponent(runId)}/erasure`, {
      method: "POST", cache: "no-store", signal, body: JSON.stringify(EraseRunRequest.parse({ erase: "figures_of_every_version", latestVersion: latest.version })),
      headers: { accept: "application/json", "content-type": "application/json" },
    });
    status = response.status;
    body = await response.json().catch(() => null);
  } catch { return { kind: "unconfirmed", status: null, reason: UNCONFIRMED }; }
  const error = (body as { error?: unknown } | null)?.error;
  const outcome = erasureOutcome(status, typeof error === "string" ? error : "");
  if (outcome.kind !== "ok") return outcome;
  const record = RunErasure.safeParse(body);
  const covers = (row: RunVersionView) => record.data?.versions.some((left) => left.version === row.version && left.recordId === row.recordId
    && left.inputDigest === row.inputDigest && left.resultDigest === row.resultDigest);
  if (!record.success || record.data.displayId !== runId || !versions.every(covers)) return { kind: "unconfirmed", status, reason: NOT_THIS_RUN };
  // The service still knows the request keys of the erased saves. Once this tab forgets them, the same six inputs can be
  // saved again as a new run. If that fails, the service refuses the first such save by name and the next one is new.
  await Promise.all(versions.map((row) => keys.forgetRequest("/runs", saveRunBody(row.inputs, row.previousVersion === null ? undefined : { runId, version: row.previousVersion })))).catch(() => {});
  return { kind: "ok", data: record.data, replayed: false };
}

/** "v1", "v1 and v2" or "v1 to v4", for the versions an erasure covers. */
export function versionsText(versions: readonly { version: number }[]): string {
  const first = versions[0]?.version, last = versions.at(-1)?.version;
  if (first === last) return `v${first}`;
  return `v${first} ${versions.length === 2 ? "and" : "to"} v${last}`;
}
