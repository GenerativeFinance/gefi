// Pilot notice and pilot entries for the staging mode (#1293). Text and keys only. The notice is drawn by
// components/pilot-notice.tsx; the API (apps/api/src/pilot-notice.ts) records the acknowledgement and refuses a run without it.

export type WebMode = "demo" | "staging" | "production";

export const PILOT_NOTICE = {
  /** Bump the version whenever the text changes, so an earlier acknowledgement no longer counts. */
  version: "pilot-notice-1",
  text: "Synthetic data only. Do not enter real company figures.",
} as const;

/** Text printed next to the title of a non-pilot page opened by URL in staging. */
export const PROTOTYPE_LABEL = "Prototype";

/**
 * Navigation keys (lib/m8/navigation.ts) that stay visible in staging, in the order of the pilot journey: Projects, the
 * venture round pack (#1294), the run record (#1292), and review and export (#1295). `/reviews` is the demo queue, so the
 * pilot's review entry is the evidence review page.
 */
export const PILOT_ENTRY_KEYS: readonly string[] = ["projects", "round-pack", "run-record", "evidence-review"];

/** Whether a navigation entry is shown in a mode. Demo and production keep every entry unchanged. */
export function entryVisible(mode: WebMode, key: string) {
  return mode !== "staging" || PILOT_ENTRY_KEYS.includes(key);
}

/** Whether a page prints the prototype label beside its title in a mode. */
export function prototypeLabel(mode: WebMode, key: string | null) {
  return mode === "staging" && (key === null || !PILOT_ENTRY_KEYS.includes(key)) ? PROTOTYPE_LABEL : null;
}

/** Whether pages print the synthetic-data notice in a mode. */
export function showsNotice(mode: WebMode) {
  return mode === "staging";
}

/** The API's refusal of a run before the acknowledgement, in words. Null for every other code. */
export function noticeRefusal(code: string): string | null {
  return code === "pilot_notice_not_acknowledged" ? "Accept the synthetic-data notice at the top of the page first, then try again. No run was made." : null;
}

/** Where the API's answer leaves the acknowledgement. No answer counts as accepted unless it names this exact text. */
export type NoticeState = "per-save" | "checking" | "accepted" | "needed" | "signed-out" | "sign-in-again" | "reload" | "unavailable";
/** My workspace (#1256) keeps no answer for a session: each save carries this notice's version, and the API refuses one without it. */
export const acceptsPerSave = (pathname: string) => pathname === "/workspace/personal";
export function noticeState(status: number, body: unknown): NoticeState {
  if (status === 401 || status === 400) return "signed-out";
  const error = (body as { error?: unknown } | null)?.error;
  if (status === 409) return error === "pilot_notice_version_changed" ? "reload" : error === "pilot_notice_sign_in_again" ? "sign-in-again" : "unavailable";
  if (status !== 200 && status !== 201) return "unavailable";
  const notice = (body as { notice?: { version?: unknown; acknowledgedVersion?: unknown } } | null)?.notice;
  if (typeof notice?.version !== "string") return "unavailable";
  if (notice.version !== PILOT_NOTICE.version) return "reload";
  if (notice.acknowledgedVersion === PILOT_NOTICE.version) return "accepted";
  return notice.acknowledgedVersion === null ? "needed" : "sign-in-again";
}

export const NOTICE_TEXT: Record<NoticeState, string> = {
  "per-save": "My workspace asks you to accept this each time you save a run.",
  checking: "Checking whether you accepted this notice.",
  accepted: "You accepted this notice for this session.",
  needed: "Accept this before your first run. It lasts until you sign out.",
  "signed-out": "Sign in to accept this notice. Runs are refused until you do.",
  "sign-in-again": "You accepted an earlier version of this notice. Sign out and in again to accept this one.",
  reload: "This notice has changed. Reload the page to read the current one.",
  unavailable: "Your answer could not be checked or saved. Runs may be refused until it is.",
};
