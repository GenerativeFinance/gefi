// #1529: what a fresh access check allows /reviews/cash to show again after the tab was hidden or restored.
import type { CashCallResult, CashRun, Recovery } from "./authorized-cash.ts";

type Listed = { runId: string; modelId: string; scenarioId: string; status: string };
type Failed = { ok: false; status: number; error: string };
const signedOut = (result: Failed) => result.status === 401 || result.error === "verified_identity_required" || result.error === "unauthorized";

/** A check with no answer by then stops and offers the reader another try, instead of waiting without a control. */
export const ACCESS_CHECK_MS = 15_000;

export type ProjectAccess =
  | { state: "granted"; projectIds: string[]; runs: Listed[] | null }
  | { state: "lost" }
  | { state: "signed_out"; status: number; error: string }
  | { state: "unanswered" };

/** The run list needs the same permissions as the figures, so a refused list means the project may no longer be shown. */
export function projectAccess(projectId: string, projects: CashCallResult<{ projectIds: string[] }>,
  runs: CashCallResult<{ runs: Listed[] }> | null): ProjectAccess {
  for (const result of [projects, runs]) if (result && !result.ok && signedOut(result)) return { state: "signed_out", status: result.status, error: result.error };
  if (!projects.ok) return projects.status === 403 ? { state: "lost" } : { state: "unanswered" };
  if (projectId && !projects.data.projectIds.includes(projectId)) return { state: "lost" };
  if (runs && !runs.ok) return runs.status === 403 ? { state: "lost" } : { state: "unanswered" };
  return { state: "granted", projectIds: projects.data.projectIds, runs: runs?.ok ? runs.data.runs : null };
}

export type RunAccess = "kept" | "refused" | "changed" | "signed_out" | "unanswered";
/** Is the run on the page still the run the owner returns for this reader? */
export function runAccess(open: { runId: string; manifestId: string; receiptSha: string }, projectId: string, read: CashCallResult<CashRun>): RunAccess {
  if (!read.ok) return signedOut(read) ? "signed_out" : read.status === 403 || read.status === 404 ? "refused" : "unanswered";
  const { runId, manifest, receipt, input } = read.data;
  return runId === open.runId && manifest.manifestId === open.manifestId && receipt?.artifact.sha256 === open.receiptSha &&
    input?.projectId === projectId && manifest.body?.scope.projectId === projectId ? "kept" : "changed";
}

/**
 * One check per absence. Leaving cancels a check in progress; the several events a browser sends on return start one
 * check only; an unanswered check waits for the reader instead of repeating by itself.
 */
export function accessGate() {
  let token = 0;
  let away = false;
  let checking = false;
  return {
    /** Returns true when this is the start of the absence. */
    leave() { const first = !away; token++; away = true; checking = false; return first; },
    begin() { if (!away || checking) return null; checking = true; return ++token; },
    isCurrent: (check: number) => check === token,
    finish(check: number, answered: boolean) {
      if (check !== token) return false;
      checking = false;
      if (answered) away = false;
      return true;
    },
  };
}

export const accessLostRecovery = (projectId: string): Recovery => ({
  kind: "access_revoked", title: "Access to this project is no longer granted",
  detail: `The owner no longer returns ${projectId ? `project ${projectId}` : "your projects"} for you. Its runs, figures, reviews and any text you had not sent were removed from this page. Ask a project owner to restore your access.`,
  action: "Check project access again",
});

/** The project is still granted, but the owner refuses or changed this one run. */
export const runWithheldRecovery = (runId: string, projectId: string, reason: "refused" | "changed"): Recovery => ({
  kind: "not_found",
  title: reason === "refused" ? `Run ${runId} can no longer be shown to you` : `Run ${runId} no longer matches its record`,
  detail: reason === "refused"
    ? `The owner refused this run. Its data use terms may have ended or changed. Your access to project ${projectId} was checked and is current. Nothing from the run is shown.`
    : "The owner returned a different record from the one that was open. Nothing from the run is shown. Open it again to read the current record.",
  action: "Choose a run",
});
