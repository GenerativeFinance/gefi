// My workspace (#1256): what the personal routes do, as functions over the state of one personal unit of work
// (packages/db/src/personal-store.ts). That state holds the caller's own rows only, so nothing here can reach another
// person's record or any organisation data. Synthetic figures only: six bounded numbers, recalculated by the server.
//
// Owner's answers of 25 Dec 2026 that this file carries out (counsel has not reviewed any of them): a personal
// workspace is keyed by the verified identity and visible to no organisation member (answers 1 and 6), and it is off by
// default with a cap of 25 workspaces for the pilot (answer 2).
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import { ExampleRunwayInputError, exampleRunway } from "@gefi/calc";
import type { PersonalRunRow, PersonalState, PersonalWorkspaceRow } from "@gefi/db";
import { canonical } from "@gefi/schemas/domain/common";
import {
  CreateWorkspaceRequest, INPUT_IDS, NOTICE_VERSION, PERSONAL_DATA_CLASS, PERSONAL_ENGINE, PERSONAL_ERRORS, RUN_VERSION_LIMIT, RunId, RunSummary,
  SaveRunRequest, SixInputs, WORKSPACE_NAME, displayRunId,
  type FirstVisit, type PersonalErrorCode, type RunList, type RunVersionView, type WorkspaceView,
} from "@gefi/schemas/domain/personal-workspace";

/** The owner's cap for the pilot (answer 2 of 25 Dec 2026; counsel has not reviewed). A deployment may lower it, never raise it. */
export const WORKSPACE_CAP = 25;
/** Refusals outside the contract's list: a request the service could not read. Nothing is stored for any of them. */
export type RequestErrorCode = "invalid_request" | "idempotency_key_required";
export type Refusal = { status: 400 | 401 | 403 | 404 | 409 | 503; body: { error: PersonalErrorCode | RequestErrorCode } };
export type Answer<T> = { status: 200 | 201; body: T } | Refusal;

const refuse = (error: PersonalErrorCode): Refusal => ({ status: PERSONAL_ERRORS[error], body: { error } });
const invalid = (error: RequestErrorCode = "invalid_request"): Refusal => ({ status: 400, body: { error } });
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
/** The same form the web client and the browser check's fake owner use for a request key. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,128}$/;
/** A notice version of the right form that is not the current one: the person read an older notice. */
const NOTICE_FORM = /^pilot-notice-[1-9][0-9]{0,5}$/;
const staleNotice = (body: unknown) => {
  const version = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as { noticeVersion?: unknown }).noticeVersion : undefined;
  return typeof version === "string" && NOTICE_FORM.test(version) && version !== NOTICE_VERSION;
};

/**
 * Whether this deployment offers personal workspaces. Off unless the deployment sets the switch to exactly "synthetic",
 * and refused in production mode whatever the switch says: real figures wait for the production decision (#1287).
 * Nothing in this repository sets the switch outside tests.
 */
export function personalWorkspacesOffered(env: Record<string, string | undefined> = process.env): boolean {
  return env.GEFI_PERSONAL_WORKSPACES === "synthetic" && env.GEFI_MODE !== "production";
}

/** GEFI_PERSONAL_WORKSPACE_LIMIT: a whole number from 0 to the cap. Unset means the cap; anything unreadable means none. */
export function workspaceLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.GEFI_PERSONAL_WORKSPACE_LIMIT;
  if (raw === undefined || raw === "") return WORKSPACE_CAP;
  if (!/^(0|[1-9][0-9]{0,8})$/.test(raw)) return 0;
  return Math.min(Number(raw), WORKSPACE_CAP);
}

/**
 * The session rule of the personal scope. A GitHub token (`gho_`, a command-line caller) needs no session, as on the
 * organisation routes. Any other token must name an open session of the same identity: a personal session, or the
 * person's organisation browser session, which is how an organisation member reaches their own workspace. The unit of
 * work loads the named row only when it is this identity's, so another person's session id reads as revoked.
 */
export function checkPersonalSession(state: Pick<PersonalState, "subject" | "sessions" | "browserSession">,
  request: { sessionId: string | undefined; githubToken: boolean }, now = new Date()): Refusal | null {
  if (request.sessionId === undefined) return request.githubToken ? null : refuse("session_required");
  const id = request.sessionId.toLowerCase();
  const open = (row: { id: string; identitySubject: string; expiresAt: Date; revokedAt: Date | null } | null | undefined) =>
    !!row && row.id.toLowerCase() === id && row.identitySubject === state.subject && !row.revokedAt && new Date(row.expiresAt).getTime() > now.getTime();
  return state.sessions.some(open) || open(state.browserSession) ? null : refuse("session_revoked");
}

const iso = (value: Date | string) => new Date(value).toISOString();

export function workspaceView(row: PersonalWorkspaceRow): WorkspaceView {
  return { workspaceId: row.id, name: WORKSPACE_NAME, visibility: "only_you", dataClass: PERSONAL_DATA_CLASS, noticeVersion: row.noticeVersion, createdAt: iso(row.createdAt) };
}

/**
 * A digest as this row keeps it: keyed with the row's own random key. The figures are a few round numbers, so a plain digest
 * would let someone who knows five of them find the sixth by trying. An erasure removes the key. Null once it is gone.
 */
export const keyedDigest = (row: Pick<PersonalRunRow, "digestKey">, digest: string) =>
  row.digestKey ? createHmac("sha256", Buffer.from(row.digestKey, "hex")).update(digest, "utf8").digest("hex") : null;

/** One stored version as the contract shows it, calculated again from the stored inputs. Null for a version whose figures were erased. */
export function runView(row: PersonalRunRow): RunVersionView | null {
  const inputs = SixInputs.safeParse(row.inputs), summary = RunSummary.safeParse(row.summary);
  if (row.erasedAt || !inputs.success || !summary.success) return null;
  let reproduced = false;
  try {
    const again = exampleRunway(inputs.data);
    reproduced = keyedDigest(row, again.inputDigest) === row.inputDigest && keyedDigest(row, again.resultDigest) === row.resultDigest && canonical(again.summary) === canonical(summary.data);
  } catch { /* stored inputs the engine no longer accepts are shown as not reproduced */ }
  return {
    displayId: displayRunId(row.runNumber), version: row.version, recordId: row.id, engine: PERSONAL_ENGINE, dataClass: PERSONAL_DATA_CLASS,
    savedAt: iso(row.createdAt), inputs: inputs.data, summary: summary.data, inputDigest: row.inputDigest, resultDigest: row.resultDigest,
    previousVersion: row.version === 1 ? null : row.version - 1, reproduced,
  };
}

/**
 * An opaque mark of the person, for a page that has no workspace id to name yet. One person always gets the same one. These
 * routes never return the hosting organization id in it, so the mark cannot be worked out from an account number alone.
 */
export const visitorMark = (state: Pick<PersonalState, "organizationId" | "subject">) => sha256(`gefi/personal-visitor\0${state.organizationId}\0${state.subject}`);

export function readWorkspace(state: PersonalState): Answer<WorkspaceView> | { status: 404; body: FirstVisit } {
  return state.workspace ? { status: 200, body: workspaceView(state.workspace) } : { status: 404, body: { error: "not_found", visitor: visitorMark(state) } };
}

/** One workspace for each identity. A repeat returns the existing one; a new one is refused at the cap. */
export function createWorkspace(state: PersonalState, request: { idempotencyKey: string | undefined; body: unknown },
  options: { limit?: number; now?: Date; newId?: () => string } = {}): Answer<WorkspaceView> {
  if (!IDEMPOTENCY_KEY.test(request.idempotencyKey ?? "")) return invalid("idempotency_key_required");
  if (staleNotice(request.body)) return refuse("notice_required");
  const parsed = CreateWorkspaceRequest.safeParse(request.body);
  if (!parsed.success) return invalid();
  if (state.workspace) return { status: 200, body: workspaceView(state.workspace) };
  if (state.workspaceCount >= Math.min(options.limit ?? workspaceLimit(), WORKSPACE_CAP)) return refuse("workspace_limit_reached");
  const row: PersonalWorkspaceRow = { id: (options.newId ?? randomUUID)(), organizationId: state.organizationId, identitySubject: state.subject,
    name: WORKSPACE_NAME, noticeVersion: parsed.data.noticeVersion, createdAt: options.now ?? new Date() };
  state.workspace = row;
  // Ids and the notice version only. The event names no person; the unit of work refuses one that does.
  appendAuditEvent(state, { organizationId: state.organizationId, actorId: row.id, kind: "personal_workspace.created",
    subjectType: "personal_workspace", subjectId: row.id, payload: { noticeVersion: row.noticeVersion, dataClass: PERSONAL_DATA_CLASS }, createdAt: row.createdAt });
  return { status: 201, body: workspaceView(row) };
}

/**
 * Saves one version. The server calculates from the six inputs and stores its own result; the request has no result
 * field. Without `basedOn` it is version 1 of the next run; with it, the next version of that run, and the version it
 * follows is never rewritten.
 */
export function saveRun(state: PersonalState, request: { idempotencyKey: string | undefined; body: unknown },
  options: { now?: Date; newId?: () => string } = {}): Answer<RunVersionView> {
  const workspace = state.workspace;
  if (!IDEMPOTENCY_KEY.test(request.idempotencyKey ?? "")) return invalid("idempotency_key_required");
  // Without a workspace there is no record to name.
  if (!workspace) return refuse("not_found");
  const requestKeyDigest = sha256(request.idempotencyKey!);
  let requestDigest: string;
  try { requestDigest = sha256(canonical(request.body)); } catch { return invalid(); }
  const held = state.runs.find(row => row.requestKeyDigest === requestKeyDigest);
  if (held) {
    const view = held.requestDigest === keyedDigest(held, requestDigest) ? runView(held) : null;
    return view ? { status: 200, body: view } : refuse("idempotency_conflict");
  }
  if (staleNotice(request.body)) return refuse("notice_required");
  const parsed = SaveRunRequest.safeParse(request.body);
  if (!parsed.success) return invalid();
  if (state.runs.length >= RUN_VERSION_LIMIT) return refuse("run_limit_reached");

  let runNumber: number, version = 1, previousId: string | null = null;
  if (parsed.data.basedOn) {
    const { runId, version: basedOn } = parsed.data.basedOn;
    const versions = state.runs.filter(row => displayRunId(row.runNumber) === runId).sort((a, b) => a.version - b.version);
    const latest = versions.at(-1);
    if (!latest || !versions.some(row => row.version === basedOn)) return refuse("not_found");
    // A run is erased whole. Saving into it again would put figures back under a number the person was told is empty.
    if (latest.erasedAt) return refuse("run_erased");
    if (latest.version !== basedOn) return refuse("version_conflict");
    if (latest.inputs && INPUT_IDS.every(id => latest.inputs![id] === parsed.data.inputs[id])) return refuse("unchanged_inputs");
    runNumber = latest.runNumber; version = latest.version + 1; previousId = latest.id;
  } else {
    runNumber = Math.max(0, ...state.runs.map(row => row.runNumber)) + 1;
  }

  let calculated: ReturnType<typeof exampleRunway>;
  try { calculated = exampleRunway(parsed.data.inputs); }
  catch (error) { if (error instanceof ExampleRunwayInputError) return invalid(); throw error; }
  const summary = RunSummary.safeParse(calculated.summary);
  if (!summary.success) throw new Error("personal_run_summary_outside_contract");
  const now = options.now ?? new Date();
  const digestKey = randomBytes(32).toString("hex"), keyed = (digest: string) => keyedDigest({ digestKey }, digest)!;
  const row: PersonalRunRow = {
    id: (options.newId ?? randomUUID)(), organizationId: state.organizationId, workspaceId: workspace.id, identitySubject: state.subject,
    runNumber, version, previousId, engine: PERSONAL_ENGINE,
    inputs: Object.fromEntries(INPUT_IDS.map(id => [id, calculated.inputs[id]])), summary: { ...summary.data },
    digestKey, inputDigest: keyed(calculated.inputDigest), resultDigest: keyed(calculated.resultDigest),
    dataClass: PERSONAL_DATA_CLASS, noticeVersion: parsed.data.noticeVersion, consentedAt: now,
    requestKeyDigest, requestDigest: keyed(requestDigest), createdAt: now, erasedAt: null,
  };
  const view = runView(row);
  if (!view) throw new Error("personal_run_view_outside_contract");
  state.runs.push(row);
  // Ids, numbers, the notice version and digests only: no input, no figure, no person.
  appendAuditEvent(state, { organizationId: state.organizationId, actorId: workspace.id, kind: "personal_run.saved", subjectType: "personal_run",
    subjectId: row.id, payload: { workspaceId: workspace.id, runNumber, version, previousId, engine: PERSONAL_ENGINE, dataClass: PERSONAL_DATA_CLASS,
      noticeVersion: row.noticeVersion, inputDigest: row.inputDigest, resultDigest: row.resultDigest }, createdAt: now });
  return { status: 201, body: view };
}

const views = (rows: PersonalRunRow[]) => rows.map(runView).filter((view): view is RunVersionView => view !== null);

/** The latest version of each run, newest first. A run whose latest version was erased is not listed. */
export function listRuns(state: PersonalState): Answer<RunList> {
  if (!state.workspace) return refuse("not_found");
  const latest = new Map<number, PersonalRunRow>();
  for (const row of state.runs) if ((latest.get(row.runNumber)?.version ?? 0) < row.version) latest.set(row.runNumber, row);
  const rows = [...latest.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.runNumber - a.runNumber);
  return { status: 200, body: { runs: views(rows) } };
}

const versionsOf = (state: PersonalState, runId: string) => !state.workspace || !RunId.safeParse(runId).success ? []
  : state.runs.filter(row => displayRunId(row.runNumber) === runId).sort((a, b) => a.version - b.version);

/** Every version of one run, oldest first. An unknown id and another person's id give the same answer. */
export function readRun(state: PersonalState, runId: string): Answer<RunList> {
  const rows = views(versionsOf(state, runId));
  return rows.length ? { status: 200, body: { runs: rows } } : refuse("not_found");
}

export function readRunVersion(state: PersonalState, runId: string, version: string): Answer<RunVersionView> {
  const row = /^[1-9][0-9]{0,6}$/.test(version) ? versionsOf(state, runId).find(candidate => candidate.version === Number(version)) : undefined;
  const view = row && runView(row);
  return view ? { status: 200, body: view } : refuse("not_found");
}
