/**
 * G01-S08 (#82): one named run of one model version in one project, kept in the address as `run`. A project run is
 * read from the owner cash-run reader after access is checked; a browser-local run exists only in this tab. Every
 * answer maps to one state with its own wording. Nothing here invents a figure: a project run's verified figures stay
 * in the authorized cash review, and a local run's figures come from the fixed demo graph it was calculated with.
 */
import { periodLabel, runwayMonths, type Period } from "./fixtures.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LOCAL = /^LOCAL-RUN-[A-Za-z0-9-]{1,64}$/;

export type RunParam =
  | { kind: "none" }
  | { kind: "badid"; runId: string }
  | { kind: "local"; runId: string }
  | { kind: "project"; runId: string };

/**
 * Reads the `run` parameter. A `run` that travels with a valuation `model` belongs to the saved-valuation history on
 * the same page, so it is not a selected cash run.
 */
export function runParamState(runId: string | null, valuationModel: string | null = null): RunParam {
  if (runId === null || valuationModel !== null) return { kind: "none" };
  if (LOCAL.test(runId)) return { kind: "local", runId };
  if (UUID.test(runId)) return { kind: "project", runId };
  return { kind: "badid", runId };
}

export type RunState = "authoritative" | "revoked" | "missing" | "stale" | "expired" | "unavailable" | "offline";

type Answer<T> = { ok: true; data: T } | { ok: false; status: number };
type ListedRuns = { runs: { runId: string }[] };
type RunRecord = {
  runId: string;
  manifest: { body?: { scope: { projectId: string }; modelVersionId: string } };
  receipt: { modelVersionId: string } | null;
  revision?: { status: "current" | "stale" };
};

/** A failed answer. Only 401 and 403 are access decisions; a missing run never says whether it exists elsewhere. */
export function runFailureState(status: number, online: boolean): RunState {
  if (status === 0) return online ? "unavailable" : "offline";
  if (status === 401) return "expired";
  if (status === 403) return "revoked";
  if (status === 404 || status === 400) return "missing";
  if (status === 409) return "stale";
  return "unavailable";
}

/** Which failed answer decides the state: an access decision first, then no answer, then not found or conflict. */
function failureRank(status: number): number {
  if (status === 401) return 0;
  if (status === 403) return 1;
  if (status === 0 || status >= 500) return 2;
  return 3;
}

/**
 * Both answers are needed: the project's run list and the run record. A run that is not listed, that names another
 * project, or that was produced by another model version is "missing" in this project, with no figure.
 */
export function runReadState(input: {
  list: Answer<ListedRuns>; record: Answer<RunRecord>; online: boolean; runId: string; projectId: string; versionId: string;
}): RunState {
  const { list, record, online, runId, projectId, versionId } = input;
  if (!record.ok || !list.ok) {
    const statuses = [list, record].flatMap((answer) => (answer.ok ? [] : [answer.status]));
    const decisive = statuses.reduce((a, b) => (failureRank(b) < failureRank(a) ? b : a));
    return runFailureState(decisive, online);
  }
  const body = record.data.manifest.body;
  if (!list.data.runs.some((item) => item.runId === runId) || record.data.runId !== runId || !body ||
    body.scope.projectId !== projectId || body.modelVersionId !== versionId ||
    (record.data.receipt && record.data.receipt.modelVersionId !== versionId)) return "missing";
  if (record.data.revision?.status === "stale") return "stale";
  return "authoritative";
}

/** Headings reuse service-recovery.ts wording; the second sentence binds the state to this run. */
export function runStateCopy(state: RunState | "loading", ctx: {
  runId: string; projectId: string; versionId: string; checkedAt?: string | null; afterShown?: boolean;
}): { title: string; detail: string } {
  const { runId, projectId, versionId, checkedAt, afterShown } = ctx;
  switch (state) {
    case "loading":
      return { title: `Loading ${runId}…`, detail: `Your access to ${projectId} is checked first, then the run is read. No figure is shown while either answer is pending, and a late answer for a run you have left is ignored.` };
    case "authoritative":
      return { title: `${runId} read from project ${projectId}`, detail: `Read after your access was checked${checkedAt ? ` at ${checkedAt}` : ""}. The run, model version and dataset versions are exactly those named here.` };
    case "revoked":
      return { title: "Access to this was refused", detail: afterShown
        ? `Your grant for ${projectId} was removed after you opened the run. The run was cleared from the page; nothing was exported or changed.`
        : `Reading this run in ${projectId} was refused. Nothing is shown; nothing was exported or changed.` };
    case "stale":
      return { title: "This changed while loading", detail: checkedAt
        ? `The service reported a newer version than the one requested. ${runId} on ${versionId} is still shown and labelled as the version you asked for.`
        : `The service reported a newer version than the one requested. Nothing is shown for ${runId}; go back to the model versions to choose the current one.` };
    case "missing":
      return { title: "Not found in this project", detail: `${runId} may never have existed in ${projectId}, or this session no longer has it. No number is shown, and none is shown as zero.` };
    case "expired":
      return { title: "Your session has ended", detail: afterShown
        ? "The result was cleared. The address keeps project, version and run so you return to the same place after sign-in."
        : "Sign in through your organization to read this run. The address keeps project, version and run." };
    case "unavailable":
      return { title: "The run could not be read right now", detail: `The service did not answer. ${runId} is neither missing nor refused: nothing is known, so no figure is shown and none is shown as zero. The address keeps project, version and run.` };
    case "offline":
      return { title: "You are offline", detail: checkedAt
        ? `The run was loaded at ${checkedAt} and is now marked "not rechecked". It stays readable in this tab; access-dependent actions are disabled until you are online.`
        : `${runId} cannot be read. Nothing is shown as current; the address keeps project, version and run.` };
  }
}

/** Whole dollars with an explicit sign and a true minus (U+2212). A value that rounds to zero is "0". */
export function signedWhole(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toLocaleString("en-US")}`;
}

export type LocalRunSummary = {
  runway: string;
  firstNegative: { label: string; cash: number } | null;
  closing: number;
  /** The 12 month-ends of 2028 (months 13–24 of the horizon). */
  chart: { label: string; cash: number }[];
  /** This run's Dec 2028 closing cash minus the comparison's, from unrounded values; null without a comparison. */
  difference: number | null;
};

export function localRunSummary(periods: readonly Period[], comparison?: readonly Period[]): LocalRunSummary {
  const list = [...periods];
  const months = runwayMonths(list);
  const negative = list.find((p) => p.cash < 0);
  const closing = list.at(-1)!.cash;
  return {
    runway: months === null ? "24+" : `${months} months`,
    firstNegative: negative ? { label: periodLabel(negative.month), cash: negative.cash } : null,
    closing,
    chart: list.filter((p) => p.month > 12 && p.month <= 24).map((p) => ({ label: periodLabel(p.month), cash: p.cash })),
    difference: comparison?.length ? closing - comparison[comparison.length - 1].cash : null,
  };
}
