import { z } from "zod";
import { canonical, Id } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { cashCall } from "./authorized-cash.ts";
import { currentAccess, NOT_FOUND_OR_NOT_SHARED, type RunRecordState } from "./run-record.ts";

// #2313: the stored results of one experiment, opened from one stored result. The reader never types an experiment ID and no
// project is searched: the opened result names both. GET requests only, and every answer must belong to that experiment.

export const HISTORY_PAGE = 20;
export type HistoryLink = { projectId: string; resultId: string };
export type ExperimentHistory = { kind: "history"; link: HistoryLink; organizationId: string; opened: ExperimentResult; rows: ExperimentResult[]; next: string | null };
export type HistoryState = Exclude<RunRecordState, { kind: "record" }> | ExperimentHistory;

export const historyHref = (projectId: string, resultId: string) =>
  `/evidence/experiment?${new URLSearchParams({ project: projectId, result: resultId })}#experiment-history`;

export function parseHistoryLink(projectId: unknown, resultId: unknown): HistoryLink | null {
  return Id.safeParse(projectId).success && Id.safeParse(resultId).success ? { projectId: projectId as string, resultId: resultId as string } : null;
}

const page = z.strictObject({ results: z.array(ExperimentResult), next: Id.nullable() });
const mismatch = (code: string): HistoryState => ({ kind: "unavailable", status: 502, code });

function refused(answer: { status: number; error: string }): HistoryState {
  if (answer.status === 404) return { kind: "not_found", text: NOT_FOUND_OR_NOT_SHARED };
  return answer.status === 400 && answer.error === "invalid_evidence_identity" ? { kind: "invalid_link" }
    : { kind: "unavailable", status: answer.status, code: answer.error };
}

async function readPage(opened: ExperimentResult, before: readonly ExperimentResult[], after: string | null, signal?: AbortSignal) {
  const { scope, experimentId } = opened;
  const answer = await cashCall(`/v1/projects/${encodeURIComponent(scope.projectId)}/experiments/${encodeURIComponent(experimentId)}?${
    new URLSearchParams({ limit: String(HISTORY_PAGE), ...(after ? { after } : {}) })}`, page, { signal });
  if (!answer.ok) return refused(answer);
  const { results, next } = answer.data;
  if (results.some((row) => canonical(row.scope) !== canonical(scope) || row.experimentId !== experimentId)) return mismatch("history_identity_mismatch");
  const rows = [...before, ...results];
  if (new Set(rows.map((row) => row.id)).size !== rows.length || results.length > HISTORY_PAGE ||
    (next !== null && next !== results.at(-1)?.id)) return mismatch("history_page_mismatch");
  // The same record must read the same in both answers.
  if (rows.some((row) => row.id === opened.id && canonical(row) !== canonical(opened))) return mismatch("history_record_mismatch");
  return { rows, next };
}

/** Reads the opened result and the newest page of its experiment. Any refusal leaves nothing to show. */
export async function readExperimentHistory(link: HistoryLink, signal?: AbortSignal): Promise<HistoryState> {
  const access = await currentAccess(link.projectId, signal);
  if (!access.ok) return access.state;
  const answer = await cashCall(`/v1/projects/${encodeURIComponent(link.projectId)}/evidence/${encodeURIComponent(link.resultId)}`, ExperimentResult, { signal });
  if (!answer.ok) return refused(answer);
  const opened = answer.data;
  if (opened.id !== link.resultId || opened.scope.projectId !== link.projectId ||
    (access.organizationId !== null && opened.scope.tenantId !== access.organizationId)) return mismatch("result_identity_mismatch");
  const read = await readPage(opened, [], null, signal);
  return "kind" in read ? read : { kind: "history", link, organizationId: opened.scope.tenantId, opened, ...read };
}

/** Adds the next older page, or returns the refusal that replaces everything shown. */
export async function readOlder(history: ExperimentHistory, signal?: AbortSignal): Promise<HistoryState> {
  const read = await readPage(history.opened, history.rows, history.next, signal);
  return "kind" in read ? read : { ...history, ...read };
}

/** One sentence for each recorded status. It describes the stored outcome and nothing after it. */
export const STATUS_TEXT: Record<ExperimentResult["wire"]["status"], string> = {
  passed: "The recorded measurements met the criteria of this version.",
  failed: "The attempt failed, or its measurements did not meet the criteria.",
  inconclusive: "The measurements could not settle the criteria.",
  blocked: "The attempt was stopped before a result.",
  not_run: "No attempt was made.",
};

export type MetricDifference = { id: string; unit: string; denominator: number | null; first: number; second: number; difference: number };
export type HistoryComparison = { ok: false; reason: string } | { ok: true; metrics: MetricDifference[] };

/**
 * Two results are compared only when everything that gives their numbers a meaning is recorded and equal. A version label alone
 * is not enough, so the digests are compared too. `difference` is the second result minus the first; neither is called better.
 */
export function compareHistory(first: ExperimentResult, second: ExperimentResult): HistoryComparison {
  const no = (reason: string): HistoryComparison => ({ ok: false, reason });
  if (canonical(first.scope) !== canonical(second.scope) || first.experimentId !== second.experimentId) return no("The results belong to different experiments or projects.");
  if (first.id === second.id || (first.attemptId !== null && first.attemptId === second.attemptId)) return no("Choose two different attempts.");
  if (first.experimentVersion !== second.experimentVersion) return no("The experiment versions differ.");
  if (first.criteriaDigest !== second.criteriaDigest) return no("The criteria differ, although the version has the same name.");
  if (canonical(first.dataVersions) !== canonical(second.dataVersions)) return no("The data versions differ, so the data windows may differ too.");
  if (first.configurationDigest !== second.configurationDigest) return no("The configurations differ. Currency, horizon or another setting may not be the same.");
  if (first.manifestId !== second.manifestId || first.environmentDigest !== second.environmentDigest ||
    first.wire.sourceRevision !== second.wire.sourceRevision) return no("The run manifest, environment or source revision differs.");
  const silent = [first, second].find((row) => row.metrics.length === 0);
  if (silent) return no(`Attempt ${silent.attemptId ?? "not recorded"} has no measurements.`);
  const others = new Map(second.metrics.map((metric) => [metric.id, metric]));
  if (first.metrics.length !== second.metrics.length || first.metrics.some((metric) => !others.has(metric.id))) return no("The two attempts did not record the same measurements.");
  const metrics: MetricDifference[] = [];
  for (const metric of first.metrics) {
    const other = others.get(metric.id)!;
    if (metric.unit !== other.unit) return no(`${metric.id} has different units.`);
    if (metric.denominator !== other.denominator) return no(`${metric.id} was measured on different counts.`);
    if (metric.value === null || other.value === null) return no(`${metric.id} has no value in one of the attempts.`);
    metrics.push({ id: metric.id, unit: metric.unit, denominator: metric.denominator, first: metric.value, second: other.value,
      difference: Number((other.value - metric.value).toPrecision(12)) });
  }
  return { ok: true, metrics };
}
