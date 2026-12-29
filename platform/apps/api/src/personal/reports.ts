// My workspace (#1256): stored private report drafts and erasing a run, as functions over the state of one personal
// unit of work (packages/db/src/personal-store.ts). That state holds the caller's own rows only, so an id of another
// person's report or run is simply not there and answers 404, exactly as an id that does not exist.
//
// A stored report version is a record of choices: the saved run version it cites, that version's result digest and
// the fixed parts. It holds no figure and no free text. The document is rebuilt here from the stored inputs of the
// cited run each time it is exported, and it is labelled private, synthetic and not independently reviewed. The
// owner's own self-check opens the export of exactly one version; it is not the independent review that the
// organisation's cash reports need (cash-reviews.ts), and nothing here uses or changes that rule.
//
// Owner's answers of 25 Dec 2026 that this file carries out (counsel has not reviewed any of them): reports are
// stored for the "Only you" audience only (answer 4); a person may erase a saved run, with the figures removed and
// the ids and digests kept (answer 5); a report for a named project audience stays unavailable (answer 7).
import { createHash, randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import { exampleRunway } from "@gefi/calc";
import type { PersonalReportCheckRow, PersonalReportRow, PersonalRunRow, PersonalState } from "@gefi/db";
import { canonical } from "@gefi/schemas/domain/common";
import {
  CreateReportRequest, EraseRunRequest, NewReportVersionRequest, PERSONAL_ACTIVITY_LIMIT, REPORT_ERRORS, REPORT_EXPORT_LABELS, REPORT_EXPORT_METHOD_AND_LIMITS,
  REPORT_EXPORT_NOT_RECONCILED, REPORT_EXPORT_SCHEMA, REPORT_OMISSIONS, REPORT_VERSION_LIMIT, ReportContents, ReportExport, ReportId, SELF_CHECK_IDS,
  STORED_REPORT_AUDIENCE, STORED_REPORT_REVIEW, STORED_REPORT_STATE, SelfCheckRequest, displayReportId,
  type PersonalActivity, type PersonalActivityEvent, type ReportErrorCode, type ReportExportBlock, type ReportList, type ReportVersionView, type RunErasure,
} from "@gefi/schemas/domain/personal-report";
import {
  INPUT_IDS, PERSONAL_DATA_CLASS, PERSONAL_ENGINE, PERSONAL_ERRORS, RunId, WORKSPACE_NAME, displayRunId, type PersonalErrorCode, type RunVersionView,
} from "@gefi/schemas/domain/personal-workspace";
import { keyedDigest, runView, type RequestErrorCode } from "./workspace.js";

export type ReportRefusal = { status: 400 | 401 | 403 | 404 | 409 | 503; body: { error: PersonalErrorCode | ReportErrorCode | RequestErrorCode } };
export type ReportAnswer<T> = { status: 200 | 201; body: T } | ReportRefusal;
/** The exported document as the bytes that are sent, with the SHA-256 of exactly those bytes. */
export type ReportFile = { status: 200; file: { name: string; text: string; sha256: string } };

const refuse = (error: PersonalErrorCode | ReportErrorCode): ReportRefusal =>
  ({ status: error in REPORT_ERRORS ? REPORT_ERRORS[error as ReportErrorCode] : PERSONAL_ERRORS[error as PersonalErrorCode], body: { error } });
const invalid = (error: RequestErrorCode = "invalid_request"): ReportRefusal => ({ status: 400, body: { error } });
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
/** The same form as for a saved run (workspace.ts). */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,128}$/;
const VERSION = /^[1-9][0-9]{0,6}$/;
const iso = (value: Date | string) => new Date(value).toISOString();

/** The state of a store that has the report tables. Without them every report route answers 503: nothing is kept in memory. */
type Stored = PersonalState & { reports: PersonalReportRow[]; reportChecks: PersonalReportCheckRow[] };
const stored = (state: PersonalState): state is Stored => Array.isArray(state.reports) && Array.isArray(state.reportChecks);

/** A string audience other than "Only you". Asked for before the request is read strictly, so it gets its own answer. */
const otherAudience = (value: unknown) => typeof value === "string" && value !== STORED_REPORT_AUDIENCE;
const audienceOf = (body: unknown) => typeof body === "object" && body !== null && !Array.isArray(body) ? (body as { audience?: unknown }).audience : undefined;

/** The cited run version, calculated again from its stored inputs. Null when it was erased or does not give the stored result. */
function reproduce(run: PersonalRunRow | undefined): { view: RunVersionView; result: ReturnType<typeof exampleRunway> } | null {
  const view = run ? runView(run) : null;
  if (!view || !view.reproduced) return null;
  try {
    const result = exampleRunway(view.inputs);
    return keyedDigest(run!, result.resultDigest) === view.resultDigest ? { view, result } : null;
  } catch { return null; }
}

/** Why the run version a report cites gives no figure now. Null when it still reproduces with the digest the report cites. */
function sourceBlock(run: PersonalRunRow | undefined, citedDigest: string): Exclude<ReportExportBlock, "self_check_required"> | null {
  if (run?.erasedAt) return "run_erased";
  return run && run.resultDigest === citedDigest && reproduce(run) ? null : "run_not_reproduced";
}

const checkOf = (state: Stored, row: PersonalReportRow) => {
  const check = state.reportChecks.find(candidate => candidate.reportId === row.id);
  // Only the four fixed checks, all of them, count as a self-check.
  return check && Array.isArray(check.checks) && check.checks.length === SELF_CHECK_IDS.length && SELF_CHECK_IDS.every((id, index) => check.checks[index] === id) ? check : null;
};

/** One stored version as the contract shows it. Null for a row that does not read as a stored private draft. */
export function reportView(state: PersonalState, row: PersonalReportRow): ReportVersionView | null {
  const contents = ReportContents.safeParse(row.contents);
  if (!stored(state) || row.audience !== STORED_REPORT_AUDIENCE || !contents.success) return null;
  const run = state.runs.find(candidate => candidate.id === row.runId), check = checkOf(state, row);
  const block: ReportExportBlock | null = sourceBlock(run, row.runResultDigest) ?? (check ? null : "self_check_required");
  return {
    displayId: displayReportId(row.reportNumber), version: row.version, recordId: row.id, state: STORED_REPORT_STATE, audience: STORED_REPORT_AUDIENCE,
    dataClass: PERSONAL_DATA_CLASS, review: STORED_REPORT_REVIEW,
    source: { runId: displayRunId(row.runNumber), version: row.runVersion, recordId: row.runId, resultDigest: row.runResultDigest, erased: !!run?.erasedAt },
    contents: contents.data, savedAt: iso(row.createdAt), previousVersion: row.version === 1 ? null : row.version - 1,
    selfCheck: check ? { checkedAt: iso(check.createdAt), checks: [...SELF_CHECK_IDS] } : null,
    export: block ? { available: false, reason: block } : { available: true },
  };
}

const views = (state: Stored, rows: PersonalReportRow[]) => rows.map(row => reportView(state, row)).filter((view): view is ReportVersionView => view !== null);
const versionsOf = (state: Stored, reportId: string) => !state.workspace || !ReportId.safeParse(reportId).success ? []
  : state.reports.filter(row => displayReportId(row.reportNumber) === reportId).sort((a, b) => a.version - b.version);
const versionOf = (state: Stored, reportId: string, version: string) =>
  VERSION.test(version) ? versionsOf(state, reportId).find(candidate => candidate.version === Number(version)) : undefined;

/** The latest version of each stored report, newest first. */
export function listReports(state: PersonalState): ReportAnswer<ReportList> {
  if (!stored(state)) return refuse("personal_workspace_unavailable");
  if (!state.workspace) return refuse("not_found");
  const latest = new Map<number, PersonalReportRow>();
  for (const row of state.reports) if ((latest.get(row.reportNumber)?.version ?? 0) < row.version) latest.set(row.reportNumber, row);
  const rows = [...latest.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.reportNumber - a.reportNumber);
  return { status: 200, body: { reports: views(state, rows) } };
}

/** Every version of one report, oldest first. An unknown id and another person's id give the same answer. */
export function readReport(state: PersonalState, reportId: string): ReportAnswer<ReportList> {
  if (!stored(state)) return refuse("personal_workspace_unavailable");
  const rows = views(state, versionsOf(state, reportId));
  return rows.length ? { status: 200, body: { reports: rows } } : refuse("not_found");
}

type Write = { idempotencyKey: string | undefined; body: unknown };
type WriteOptions = { now?: Date; newId?: () => string };

/**
 * Stores one report version: version 1 of the next report, or the next version of `reportId`, which must be based on
 * its latest version. The request names a saved run version and fixed parts and nothing else; the result digest is
 * copied from the run, never taken from the caller. The version it follows is never rewritten.
 */
function store(state: PersonalState, reportId: string | null, request: Write, options: WriteOptions): ReportAnswer<ReportVersionView> {
  if (!stored(state)) return refuse("personal_workspace_unavailable");
  const workspace = state.workspace;
  if (!IDEMPOTENCY_KEY.test(request.idempotencyKey ?? "")) return invalid("idempotency_key_required");
  if (!workspace) return refuse("not_found");
  const requestKeyDigest = sha256(request.idempotencyKey!);
  let requestDigest: string;
  // The key answers for one request to one place: the same body sent for another report is another request.
  try { requestDigest = sha256(canonical({ report: reportId, body: request.body })); } catch { return invalid(); }
  const held = state.reports.find(row => row.requestKeyDigest === requestKeyDigest);
  if (held) {
    const view = held.requestDigest === requestDigest ? reportView(state, held) : null;
    return view ? { status: 200, body: view } : refuse("idempotency_conflict");
  }
  const versions = reportId === null ? [] : versionsOf(state, reportId);
  const latest = versions.at(-1);
  if (reportId !== null && !latest) return refuse("not_found");
  // Owner's answers 4 and 7 (counsel has not reviewed): "Only you" and no other audience.
  if (otherAudience(audienceOf(request.body))) return refuse("audience_unavailable");
  const parsed = reportId === null ? CreateReportRequest.safeParse(request.body) : NewReportVersionRequest.safeParse(request.body);
  if (!parsed.success) return invalid();
  if (state.reports.length >= REPORT_VERSION_LIMIT) return refuse("report_limit_reached");
  if (latest) {
    const basedOn = (parsed.data as NewReportVersionRequest).basedOn;
    if (!versions.some(row => row.version === basedOn)) return refuse("not_found");
    if (latest.version !== basedOn) return refuse("version_conflict");
  }

  const { source, contents } = parsed.data;
  const run = state.runs.find(row => displayRunId(row.runNumber) === source.runId && row.version === source.version);
  if (!run) return refuse("not_found");
  // A report is stored only for a run version that still holds its figures and still gives its stored result.
  const block = sourceBlock(run, run.resultDigest);
  if (block) return refuse(block);
  if (latest && latest.runId === run.id && canonical(latest.contents) === canonical(contents)) return refuse("unchanged_report");

  const now = options.now ?? new Date();
  const row: PersonalReportRow = {
    id: (options.newId ?? randomUUID)(), organizationId: state.organizationId, workspaceId: workspace.id, identitySubject: state.subject,
    reportNumber: latest ? latest.reportNumber : Math.max(0, ...state.reports.map(candidate => candidate.reportNumber)) + 1,
    version: latest ? latest.version + 1 : 1, previousId: latest ? latest.id : null,
    runId: run.id, runNumber: run.runNumber, runVersion: run.version, runResultDigest: run.resultDigest,
    contents: [...contents], audience: STORED_REPORT_AUDIENCE, requestKeyDigest, requestDigest, createdAt: now,
  };
  state.reports.push(row);
  const view = reportView(state, row);
  if (!view) throw new Error("personal_report_view_outside_contract");
  // Ids, numbers, a digest and the fixed choices only: no input, no figure, no person.
  appendAuditEvent(state, { organizationId: state.organizationId, actorId: workspace.id, kind: "personal_report.saved", subjectType: "personal_report",
    subjectId: row.id, payload: { workspaceId: workspace.id, reportNumber: row.reportNumber, version: row.version, previousId: row.previousId,
      runRecordId: run.id, runNumber: run.runNumber, runVersion: run.version, runResultDigest: run.resultDigest, contents: row.contents,
      audience: row.audience, dataClass: PERSONAL_DATA_CLASS }, createdAt: now });
  return { status: 201, body: view };
}

export function createReport(state: PersonalState, request: Write, options: WriteOptions = {}): ReportAnswer<ReportVersionView> {
  return store(state, null, request, options);
}

export function saveReportVersion(state: PersonalState, reportId: string, request: Write, options: WriteOptions = {}): ReportAnswer<ReportVersionView> {
  return store(state, reportId, request, options);
}

/**
 * Records the owner's own checks for exactly one version: the four fixed checks, all of them, once. A repeat returns
 * the version as it is. The owner compares figures with the saved run, so none is recorded once that run is erased or
 * no longer reproduces. It is not an independent review and it opens nothing but this version's export to its owner.
 */
export function selfCheckReport(state: PersonalState, reportId: string, version: string, request: { body: unknown }, options: WriteOptions = {}): ReportAnswer<ReportVersionView> {
  if (!stored(state)) return refuse("personal_workspace_unavailable");
  const workspace = state.workspace, row = versionOf(state, reportId, version);
  const before = row && reportView(state, row);
  if (!workspace || !row || !before) return refuse("not_found");
  if (!SelfCheckRequest.safeParse(request.body).success) return invalid();
  if (before.selfCheck) return { status: 200, body: before };
  const block = sourceBlock(state.runs.find(candidate => candidate.id === row.runId), row.runResultDigest);
  if (block) return refuse(block);
  const now = options.now ?? new Date();
  const check: PersonalReportCheckRow = { id: (options.newId ?? randomUUID)(), organizationId: state.organizationId, identitySubject: state.subject,
    reportId: row.id, checks: [...SELF_CHECK_IDS], createdAt: now };
  state.reportChecks.push(check);
  const view = reportView(state, row);
  if (!view?.selfCheck) throw new Error("personal_report_view_outside_contract");
  appendAuditEvent(state, { organizationId: state.organizationId, actorId: workspace.id, kind: "personal_report.self_checked", subjectType: "personal_report",
    subjectId: row.id, payload: { workspaceId: workspace.id, reportNumber: row.reportNumber, version: row.version, checkId: check.id, checks: check.checks,
      review: STORED_REPORT_REVIEW }, createdAt: now });
  return { status: 201, body: view };
}

/**
 * The document of one stored version, for its owner. Refused for any audience other than "Only you", when the cited
 * run was erased or no longer reproduces, and until a self-check exists for exactly this version. Every figure is
 * calculated here from the stored inputs; nothing is copied from a request. Reading it stores nothing.
 */
export function exportReport(state: PersonalState, reportId: string, version: string, request: { audience?: string } = {}): ReportRefusal | ReportFile {
  if (!stored(state)) return refuse("personal_workspace_unavailable");
  const row = versionOf(state, reportId, version);
  if (!row) return refuse("not_found");
  if (otherAudience(request.audience) || row.audience !== STORED_REPORT_AUDIENCE) return refuse("audience_unavailable");
  const view = reportView(state, row);
  if (!view) return refuse("not_found");
  const run = state.runs.find(candidate => candidate.id === row.runId);
  const block = sourceBlock(run, row.runResultDigest);
  if (block) return refuse(block);
  const check = checkOf(state, row), cited = reproduce(run);
  if (!check) return refuse("self_check_required");
  if (!run || !cited) return refuse("run_not_reproduced");

  const included: ReportExport["contents"] = [], omitted: ReportExport["omitted"] = [];
  const parts: Pick<ReportExport, "inputs" | "monthly" | "difference"> = {};
  for (const id of view.contents) {
    if (id === "inputs") parts.inputs = cited.view.inputs;
    else if (id === "monthly") parts.monthly = cited.result.periods.map(period => ({ month: period.month, label: period.label, cash: period.cash }));
    else if (id === "difference") {
      const before = state.runs.find(candidate => candidate.runNumber === run.runNumber && candidate.version === run.version - 1);
      const earlier = before && !before.erasedAt ? reproduce(before) : null;
      // The earlier version's figures enter the document too, so it must still hold them and reproduce as well.
      if (!before || !earlier) {
        omitted.push({ id, reason: !before ? REPORT_OMISSIONS.no_earlier_version : before.erasedAt ? REPORT_OMISSIONS.earlier_version_erased : REPORT_OMISSIONS.earlier_version_not_reproduced });
        continue;
      }
      parts.difference = {
        fromVersion: before.version, fromRecordId: before.id,
        inputs: INPUT_IDS.filter(key => earlier.view.inputs[key] !== cited.view.inputs[key]).map(key => ({ id: key, earlier: earlier.view.inputs[key], later: cited.view.inputs[key] })),
        earlier: earlier.view.summary,
        closingCashChange: cited.view.summary.closingCash - earlier.view.summary.closingCash,
      };
    }
    included.push(id);
  }
  const document: ReportExport = {
    schema: REPORT_EXPORT_SCHEMA, reportKind: "private report", state: STORED_REPORT_STATE, audience: STORED_REPORT_AUDIENCE, dataClass: PERSONAL_DATA_CLASS,
    review: STORED_REPORT_REVIEW, sharing: "unavailable", labels: { ...REPORT_EXPORT_LABELS },
    report: { displayId: view.displayId, version: view.version, recordId: view.recordId, savedAt: view.savedAt, previousVersion: view.previousVersion },
    source: { workspace: WORKSPACE_NAME, displayId: cited.view.displayId, version: cited.view.version, recordId: cited.view.recordId, engine: PERSONAL_ENGINE,
      savedAt: cited.view.savedAt, inputDigest: cited.view.inputDigest, resultDigest: cited.view.resultDigest, recalculated: true },
    contents: included, omitted, answer: cited.view.summary, ...parts,
    methodAndLimits: [...REPORT_EXPORT_METHOD_AND_LIMITS, ...(cited.view.summary.reconciles ? [] : [REPORT_EXPORT_NOT_RECONCILED])],
    selfCheck: { by: "owner", checkedAt: iso(check.createdAt), checks: [...SELF_CHECK_IDS] },
  };
  // Nothing leaves that the contract does not describe.
  if (!ReportExport.safeParse(document).success) throw new Error("personal_report_export_outside_contract");
  // No clock and no random value enters the document, so the same version gives the same bytes and the same digest.
  const text = `${JSON.stringify(document, null, 2)}\n`;
  return { status: 200, file: { name: `gefi-private-report-${view.displayId}-v${view.version}.json`, text, sha256: sha256(text) } };
}

/**
 * Erases a saved run: the inputs and the summary of every version are removed, while its number, record ids, digests
 * and the time of the erasure stay. It cannot be undone. A repeat changes nothing and returns what is left. A run with a
 * later version than the one the request names is left as it is, so nothing is erased that the person was not shown. Reports
 * that cite the run keep their record and can no longer be exported, because no figure is left to rebuild them from.
 * Closing a whole workspace is a different thing and waits for the retention decision (#1253).
 */
export function eraseRun(state: PersonalState, runId: string, request: { body: unknown }, options: { now?: Date } = {}): ReportAnswer<RunErasure> {
  const workspace = state.workspace;
  const versions = !workspace || !RunId.safeParse(runId).success ? []
    : state.runs.filter(row => displayRunId(row.runNumber) === runId).sort((a, b) => a.version - b.version);
  if (!workspace || !versions.length) return refuse("not_found");
  const parsed = EraseRunRequest.safeParse(request.body);
  if (!parsed.success) return invalid();
  if (parsed.data.latestVersion !== versions.at(-1)!.version) return refuse("version_conflict");
  const now = options.now ?? new Date();
  for (const row of versions) {
    if (row.erasedAt) continue;
    row.inputs = null; row.summary = null; row.digestKey = null; row.erasedAt = now;
    // Ids, numbers and digests only. The figures are gone from the record and were never in an event.
    appendAuditEvent(state, { organizationId: state.organizationId, actorId: workspace.id, kind: "personal_run.erased", subjectType: "personal_run",
      subjectId: row.id, payload: { workspaceId: workspace.id, runNumber: row.runNumber, version: row.version, inputDigest: row.inputDigest,
        resultDigest: row.resultDigest, dataClass: PERSONAL_DATA_CLASS }, createdAt: now });
  }
  return { status: 200, body: { displayId: displayRunId(versions[0]!.runNumber), erased: true,
    versions: versions.map(row => ({ version: row.version, recordId: row.id, inputDigest: row.inputDigest, resultDigest: row.resultDigest, erasedAt: iso(row.erasedAt!) })) } };
}

/**
 * What the owner did here, from their own stored rows: nothing is read from the audit chain, which holds other people's events.
 * Erasing a run removes the figures of all its versions at once, so it is one event, named by the last of them.
 */
export function listActivity(state: PersonalState): ReportAnswer<PersonalActivity> {
  if (!stored(state)) return refuse("personal_workspace_unavailable");
  const workspace = state.workspace;
  if (!workspace) return refuse("not_found");
  const events: PersonalActivityEvent[] = [{ kind: "workspace_created", at: iso(workspace.createdAt) }];
  const erased = new Map<number, PersonalRunRow>();
  for (const row of state.runs) {
    events.push({ kind: "run_saved", at: iso(row.createdAt), displayId: displayRunId(row.runNumber), version: row.version });
    if (row.erasedAt && (erased.get(row.runNumber)?.version ?? 0) < row.version) erased.set(row.runNumber, row);
  }
  for (const row of erased.values()) events.push({ kind: "run_erased", at: iso(row.erasedAt!), displayId: displayRunId(row.runNumber), version: row.version });
  for (const row of state.reports) {
    const named = { displayId: displayReportId(row.reportNumber), version: row.version }, check = state.reportChecks.find(item => item.reportId === row.id);
    events.push({ kind: "report_saved", at: iso(row.createdAt), ...named });
    if (check) events.push({ kind: "report_self_checked", at: iso(check.createdAt), ...named });
  }
  // Events of one moment keep their stored order, so the later one comes first.
  events.reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { status: 200, body: { total: events.length, events: events.slice(0, PERSONAL_ACTIVITY_LIMIT) } };
}
