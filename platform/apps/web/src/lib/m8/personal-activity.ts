// My workspace (#1256): the browser's client for the owner's own history (GET /v1/personal/activity), and its words.
// The service names what was done, when, and to which record. It sends no figure, so none can be shown here.
import { PersonalActivity, type PersonalActivityEvent } from "@gefi/schemas/domain/personal-report";
import { PERSONAL_API, personalOutcome, type Fetcher, type Outcome } from "./personal-workspace.ts";

const UNREAD = "Your history could not be read just now. Nothing is shown rather than something out of date.";

export async function readActivity(signal: AbortSignal | undefined, fetcher: Fetcher): Promise<Outcome<PersonalActivity>> {
  try {
    const response = await fetcher(`${PERSONAL_API}/activity`, { method: "GET", cache: "no-store", headers: { accept: "application/json" }, signal });
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    const outcome = personalOutcome("read", response.status, typeof body?.error === "string" ? body.error : "");
    if (outcome.kind !== "ok") return outcome.kind === "unconfirmed" ? { ...outcome, reason: UNREAD } : outcome;
    const parsed = PersonalActivity.safeParse(body);
    return parsed.success ? { kind: "ok", data: parsed.data, replayed: false } : { kind: "unconfirmed", status: response.status, reason: UNREAD };
  } catch {
    return { kind: "unconfirmed", status: null, reason: UNREAD };
  }
}

/** One line of the history: what was done, and the run it can be opened from. An erased run has nothing left to open. */
export function activityLine(event: PersonalActivityEvent): { text: string; run: { id: string; version: number } | null } {
  if (event.kind === "workspace_created") return { text: "Created My workspace", run: null };
  const named = `${event.displayId} v${event.version}`;
  switch (event.kind) {
    case "run_saved": return { text: `Saved run ${named}`, run: { id: event.displayId, version: event.version } };
    case "run_erased": return { text: `Erased the figures of run ${event.displayId}, up to v${event.version}`, run: null };
    case "report_saved": return { text: `Kept report draft ${named}`, run: null };
    case "report_self_checked": return { text: `Recorded your own checks of report ${named}`, run: null };
  }
}

/** The runs whose figures were erased: a link to one of their versions would open nothing. */
export const erasedRuns = (events: readonly PersonalActivityEvent[]) =>
  new Set(events.flatMap((event) => (event.kind === "run_erased" ? [event.displayId] : [])));
