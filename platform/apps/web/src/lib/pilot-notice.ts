// Pilot notice and pilot entries for the staging mode (#1293). Text and keys only: this module renders nothing,
// records no acknowledgement and gates no run. Those wait on #1273 (session record) and the navigation wiring.

export type WebMode = "demo" | "staging" | "production";

export const PILOT_NOTICE = {
  /** Bump the version whenever the text changes, so an earlier acknowledgement no longer counts. */
  version: "pilot-notice-1",
  text: "Synthetic data only. Do not enter real company figures.",
} as const;

/** Text printed next to the title of a non-pilot page opened by URL in staging. */
export const PROTOTYPE_LABEL = "Prototype";

/**
 * Navigation keys (lib/m8/navigation.ts) that stay visible in staging. #1293 keeps Projects and Reviews; the run
 * record (#1292), the venture round pack (#1294) and review and export (#1295) each add their own key when they merge.
 */
export const PILOT_ENTRY_KEYS: readonly string[] = ["projects", "review"];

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
