// My workspace (#1256): the personal service functions and the guard of /v1/personal, without a database. The store
// here is a small in-memory stand-in for the personal unit of work, used by this file only; the PostgreSQL suite
// (packages/db/tests/personal-workspace.test.ts) proves the same routes against forced row-level security.
// Every identity and figure is synthetic. The personal switch is set inside this file only and restored after each case.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { exampleRunway } from "@gefi/calc";
import { createMemoryStore, memoryRepository, type MemoryAudit, type PersonalRunRow, type PersonalSessionRow, type PersonalState,
  type PersonalUnitOfWork, type PersonalWorkspaceRow, type Repository } from "@gefi/db";
import { FirstVisit, NOTICE_VERSION, PERSONAL_ERRORS, PersonalError, RunList, RunVersionView, WorkspaceView } from "@gefi/schemas/domain/personal-workspace";
import { createApp } from "../index.js";
import { createRequestQuota, type RequestQuota } from "../request-quota.js";
import { isPersonalRoute } from "./routes.js";
import { WORKSPACE_CAP, checkPersonalSession, createWorkspace, keyedDigest, listRuns, personalWorkspacesOffered, readRun, readRunVersion, readWorkspace, saveRun,
  visitorMark, workspaceLimit } from "./workspace.js";

const TENANT = "12560000-0000-4000-8000-0000000000aa";
const SIX = { "A-01": 250000, "A-02": 40000, "A-03": 0.06, "A-04": 0.7, "A-05": 90000, "A-06": 0.01 };
const save = (inputs: Record<string, number> = SIX, basedOn?: { runId: string; version: number }) => ({ engine: "example-runway-1", inputs,
  dataClass: "synthetic", noticeVersion: NOTICE_VERSION, consent: { copies: "six_inputs", destination: "my_workspace" }, ...(basedOn ? { basedOn } : {}) });
/** The text without record ids and digests: their random digits can hold any short number, such as a person's account number. */
const withoutIds = (text: string) => text.replace(/\b(?:[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g, "id");
/** None of these values is in the text. A bare number is looked for outside the ids and digests. */
const hides = (text: string, values: string[], label = "") => {
  for (const value of values) expect(/^\d+$/.test(value) ? withoutIds(text) : text, `${label}: ${value}`).not.toContain(value);
};
const key = () => randomUUID();

type Person = { workspace: PersonalWorkspaceRow | null; runs: PersonalRunRow[]; sessions: PersonalSessionRow[] };
/** A stand-in for the PostgreSQL personal unit of work: each identity sees its own rows and one count, and a failed request stores nothing. */
function personalStore() {
  const people = new Map<string, Person>(), audit: MemoryAudit[] = [];
  const control = { failAudit: false };
  const person = (subject: string) => people.get(subject) ?? { workspace: null, runs: [], sessions: [] };
  const personal: PersonalUnitOfWork = async (tenantId, caller, work) => {
    const mine = person(caller.subject);
    const state: PersonalState = { organizationId: tenantId!, subject: caller.subject, workspace: structuredClone(mine.workspace),
      workspaceCount: [...people.values()].filter(row => row.workspace).length, runs: structuredClone(mine.runs),
      sessions: structuredClone(mine.sessions.filter(row => row.id === caller.sessionId)), browserSession: null, auditEvents: structuredClone(audit.slice(-1)) };
    const value = await work(state);
    const added = state.auditEvents.filter(event => !audit.some(old => old.id === event.id));
    if (control.failAudit && added.length) throw Object.assign(new Error("audit insert refused"), { code: "P0001" });
    people.set(caller.subject, { workspace: state.workspace, runs: state.runs, sessions: mine.sessions });
    audit.push(...added);
    return value;
  };
  return { personal, people, audit, control, person, openSession(subject: string, over: Partial<PersonalSessionRow> = {}) {
    const createdAt = new Date(), row: PersonalSessionRow = { id: randomUUID(), organizationId: TENANT, identitySubject: subject, signInDigest: "0".repeat(64),
      createdAt, expiresAt: new Date(createdAt.getTime() + 3_600_000), revokedAt: null, revokedReason: null, ...over };
    people.set(subject, { ...person(subject), sessions: [...person(subject).sessions, row] });
    return row;
  } };
}
const emptyState = (subject = "github|9001", over: Partial<PersonalState> = {}): PersonalState => ({ organizationId: TENANT, subject, workspace: null,
  workspaceCount: 0, runs: [], sessions: [], browserSession: null, auditEvents: [], ...over });

/** Synthetic callers. `gho_` words are command-line tokens; the three-part word stands for a browser's identity token. */
const OIDC = "Bearer synthetic.identity.token";
const SUBJECTS: Record<string, { iss: string; sub: string; verified: boolean }> = {
  "Bearer gho_A": { iss: "https://github.com", sub: "github|9001", verified: true },
  "Bearer gho_B": { iss: "https://github.com", sub: "github|9002", verified: true },
  "Bearer gho_U": { iss: "https://github.com", sub: "github|9003", verified: false },
  [OIDC]: { iss: "https://accounts.google.com", sub: "google|1001", verified: true },
};
const security = { mode: "authenticated" as const, audience: "personal:test", identityEnvironment: "dev",
  verifyIdentity: async (request: Request) => {
    const who = SUBJECTS[request.headers.get("authorization") ?? ""];
    if (!who) return { active: false };
    const now = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: who.iss, sub: who.sub, aud: "personal:test", iat: now - 1, exp: now + 60, email_verified: who.verified } };
  } };

const ROUTES: [string, string][] = [["GET", "/v1/personal/workspace"], ["POST", "/v1/personal/workspace"], ["POST", "/v1/personal/runs"], ["GET", "/v1/personal/runs"],
  ["GET", "/v1/personal/runs/RUN-0001"], ["GET", "/v1/personal/runs/RUN-0001/versions/1"]];
const UNKNOWN: [string, string][] = [["GET", "/v1/personal"], ["GET", "/v1/personal/"], ["GET", "/v1/personal/unknown"], ["DELETE", "/v1/personal/runs/RUN-0001"],
  ["PUT", "/v1/personal/runs/RUN-0001/versions/1"], ["POST", "/v1/personal/runs/RUN-0001/erasures"], ["GET", "/v1/personal/workspace/members"]];

const SWITCHES = ["GEFI_PERSONAL_WORKSPACES", "GEFI_PERSONAL_WORKSPACE_LIMIT", "GEFI_MODE"] as const;
let before: Record<string, string | undefined>;
beforeEach(() => { before = Object.fromEntries(SWITCHES.map(name => [name, process.env[name]])); for (const name of SWITCHES) delete process.env[name]; });
afterEach(() => { for (const name of SWITCHES) if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; });

function setup(options: { store?: ReturnType<typeof personalStore>; withPersonal?: boolean; tenant?: string | null; quota?: RequestQuota } = {}) {
  const store = options.store ?? personalStore(), memory = createMemoryStore();
  // The organisation side is an empty store with no user and no membership; the shipped memory repository serves demo mode only.
  const repository: Repository = { kind: "memory", transaction: async (_tenant, work) => work(memory), close: async () => {},
    ...(options.withPersonal === false ? {} : { personal: store.personal }) };
  const app = createApp(repository, options.tenant === undefined ? TENANT : options.tenant, { ...security, quota: options.quota });
  const call = async (method: string, path: string, authorization?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await app.request(path, { method, headers: { ...(authorization ? { authorization } : {}), "content-type": "application/json",
      ...(method === "GET" ? {} : { "idempotency-key": key() }), ...headers }, ...(method === "GET" ? {} : { body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }) });
    const text = await response.text();
    let json: unknown; try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, json: json as Record<string, unknown>, text, cache: response.headers.get("cache-control") };
  };
  return { app, call, store, memory };
}
const on = () => { process.env.GEFI_PERSONAL_WORKSPACES = "synthetic"; };

describe("the personal switch and the cap", () => {
  it("is off unless the switch is exactly `synthetic`, and refused in production mode whatever the switch says", () => {
    expect(personalWorkspacesOffered({})).toBe(false);
    for (const value of ["", "1", "true", "on", "Synthetic", "synthetic ", "real"]) expect(personalWorkspacesOffered({ GEFI_PERSONAL_WORKSPACES: value }), value).toBe(false);
    expect(personalWorkspacesOffered({ GEFI_PERSONAL_WORKSPACES: "synthetic" })).toBe(true);
    expect(personalWorkspacesOffered({ GEFI_PERSONAL_WORKSPACES: "synthetic", GEFI_MODE: "staging" })).toBe(true);
    expect(personalWorkspacesOffered({ GEFI_PERSONAL_WORKSPACES: "synthetic", GEFI_MODE: "production" })).toBe(false);
  });

  it("no source file outside tests sets the switch", () => {
    for (const file of ["./routes.ts", "./workspace.ts", "../index.ts", "../serve.ts", "../runtime.ts", "../runtime-config.ts"]) {
      const text = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(text, file).not.toMatch(/GEFI_PERSONAL_WORKSPACES\s*(=|:)\s*["'`]/);
      expect(text, file).not.toMatch(/env(\.|\[["'])GEFI_PERSONAL_WORKSPACES["'\]]*\s*=[^=]/);
    }
  });

  it("the cap is 25; a deployment can lower it and cannot raise it; an unreadable value means none", () => {
    expect(WORKSPACE_CAP).toBe(25);
    expect(workspaceLimit({})).toBe(25);
    expect(workspaceLimit({ GEFI_PERSONAL_WORKSPACE_LIMIT: "" })).toBe(25);
    expect(workspaceLimit({ GEFI_PERSONAL_WORKSPACE_LIMIT: "3" })).toBe(3);
    expect(workspaceLimit({ GEFI_PERSONAL_WORKSPACE_LIMIT: "0" })).toBe(0);
    expect(workspaceLimit({ GEFI_PERSONAL_WORKSPACE_LIMIT: "1000" })).toBe(25);
    for (const value of ["-1", "2.5", "many", "1e3", " 5", "05"]) expect(workspaceLimit({ GEFI_PERSONAL_WORKSPACE_LIMIT: value }), value).toBe(0);
    // An option above the cap is cut to the cap as well.
    expect(createWorkspace(emptyState("github|9001", { workspaceCount: 25 }), { idempotencyKey: key(), body: { noticeVersion: NOTICE_VERSION } }, { limit: 1000 }))
      .toEqual({ status: 403, body: { error: "workspace_limit_reached" } });
  });

  it("names the prefix and nothing beside it", () => {
    for (const path of ["/v1/personal", "/v1/personal/", "/v1/personal/workspace", "/v1/personal/runs/RUN-0001/versions/1"]) expect(isPersonalRoute(path), path).toBe(true);
    for (const path of ["/v1/personalities", "/v1/personal-data", "/v1/Personal/runs", "/v1/members", "/v2/personal/runs", "/personal", "/v1/projects/personal/x", "/v1//personal"])
      expect(isPersonalRoute(path), path).toBe(false);
  });
});

describe("the request limit", () => {
  it("refuses a burst of one person before anything is read or stored, and leaves reading, sign-out and everyone else alone", async () => {
    process.env.GEFI_PERSONAL_WORKSPACES = "synthetic";
    const quota = createRequestQuota({ principal: { burst: 2, perMinute: 6 }, institution: { burst: 4, perMinute: 6 } }, () => 0);
    const store = personalStore(), { call, app } = setup({ store, quota });
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", save())).status).toBe(201);
    const refused = await app.request("/v1/personal/runs", { method: "POST", headers: { authorization: "Bearer gho_A", "content-type": "application/json", "idempotency-key": key() }, body: JSON.stringify(save()) });
    expect([refused.status, await refused.json(), refused.headers.get("retry-after"), refused.headers.get("cache-control")]).toEqual([429, { error: "too_many_requests" }, "10", "private, no-store"]);
    expect(store.person("github|9001").runs).toHaveLength(1);
    expect((await call("GET", "/v1/personal/runs", "Bearer gho_A")).status).toBe(200);
    expect((await call("POST", "/v1/personal/sessions/current/revocations", "Bearer gho_A", { reason: "signed_out" })).status).not.toBe(429);
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_B", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    // The organisation's own allowance is untouched.
    expect(quota.take({ userId: "member", organizationId: TENANT })).toBeNull();
    expect(quota.size()).toBe(6);
  });
});

describe("the session rule", () => {
  const session = (over: Partial<PersonalSessionRow> = {}): PersonalSessionRow => ({ id: randomUUID(), organizationId: TENANT, identitySubject: "google|1001",
    signInDigest: "0".repeat(64), createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000), revokedAt: null, revokedReason: null, ...over });
  const state = (rows: PersonalSessionRow[], browser: PersonalState["browserSession"] = null) => ({ subject: "google|1001", sessions: rows, browserSession: browser });

  it("a command-line token needs no session; any other token needs an open session of the same identity", () => {
    expect(checkPersonalSession(state([]), { sessionId: undefined, githubToken: true })).toBeNull();
    expect(checkPersonalSession(state([]), { sessionId: undefined, githubToken: false })).toEqual({ status: 401, body: { error: "session_required" } });
    const open = session();
    expect(checkPersonalSession(state([open]), { sessionId: open.id, githubToken: false })).toBeNull();
    expect(checkPersonalSession(state([open]), { sessionId: open.id.toUpperCase(), githubToken: false })).toBeNull();
    const revoked = { status: 401, body: { error: "session_revoked" } };
    expect(checkPersonalSession(state([open]), { sessionId: randomUUID(), githubToken: false })).toEqual(revoked);
    expect(checkPersonalSession(state([]), { sessionId: open.id, githubToken: false })).toEqual(revoked);
    expect(checkPersonalSession(state([session({ id: open.id, revokedAt: new Date(), revokedReason: "signed_out" })]), { sessionId: open.id, githubToken: false })).toEqual(revoked);
    expect(checkPersonalSession(state([session({ id: open.id, expiresAt: new Date(Date.now() - 1) })]), { sessionId: open.id, githubToken: false })).toEqual(revoked);
    expect(checkPersonalSession(state([session({ id: open.id, identitySubject: "google|1002" })]), { sessionId: open.id, githubToken: false })).toEqual(revoked);
    // A presented session is checked even for a command-line token.
    expect(checkPersonalSession(state([]), { sessionId: "not-a-session", githubToken: true })).toEqual(revoked);
  });

  it("accepts the person's own organisation browser session, so a member reaches their own workspace", () => {
    const browser = { id: randomUUID(), identitySubject: "google|1001", createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000), revokedAt: null, revokedReason: null };
    expect(checkPersonalSession(state([], browser), { sessionId: browser.id, githubToken: false })).toBeNull();
    expect(checkPersonalSession(state([], { ...browser, revokedAt: new Date(), revokedReason: "membership_removed" }), { sessionId: browser.id, githubToken: false })?.body.error).toBe("session_revoked");
    expect(checkPersonalSession(state([], { ...browser, identitySubject: "google|1002" }), { sessionId: browser.id, githubToken: false })?.body.error).toBe("session_revoked");
    expect(checkPersonalSession(state([], browser), { sessionId: randomUUID(), githubToken: false })?.body.error).toBe("session_revoked");
  });
});

describe("the service functions", () => {
  const withWorkspace = () => {
    const state = emptyState();
    expect(createWorkspace(state, { idempotencyKey: key(), body: { noticeVersion: NOTICE_VERSION } }).status).toBe(201);
    return state;
  };

  it("makes one workspace for a person, labelled Only you, and returns the same one again", () => {
    const state = emptyState();
    expect(readWorkspace(state)).toEqual({ status: 404, body: { error: "not_found", visitor: visitorMark(state) } });
    const made = createWorkspace(state, { idempotencyKey: key(), body: { noticeVersion: NOTICE_VERSION } });
    expect(made.status).toBe(201);
    const view = WorkspaceView.parse(made.body);
    expect(view).toMatchObject({ name: "My workspace", visibility: "only_you", dataClass: "synthetic", noticeVersion: NOTICE_VERSION });
    // The view carries no subject, no email and no organisation id.
    expect(withoutIds(JSON.stringify(view))).not.toMatch(/github\||9001|@/);
    expect(JSON.stringify(view)).not.toContain(TENANT);
    expect(createWorkspace(state, { idempotencyKey: key(), body: { noticeVersion: NOTICE_VERSION } })).toEqual({ status: 200, body: view });
    expect(readWorkspace(state)).toEqual({ status: 200, body: view });
    expect(state.auditEvents.map(event => [event.kind, event.subjectType, event.actorId, event.subjectId]))
      .toEqual([["personal_workspace.created", "personal_workspace", view.workspaceId, view.workspaceId]]);
  });

  it("refuses a workspace without a request key, with another body, with an old notice, and at the cap", () => {
    const body = { noticeVersion: NOTICE_VERSION };
    for (const idempotencyKey of [undefined, "", "short", "has space in it", "x".repeat(129)])
      expect(createWorkspace(emptyState(), { idempotencyKey, body })).toEqual({ status: 400, body: { error: "idempotency_key_required" } });
    for (const other of [undefined, null, [], "text", {}, { noticeVersion: 1 }, { noticeVersion: NOTICE_VERSION, name: "Mine" }, { noticeVersion: "v1" }])
      expect(createWorkspace(emptyState(), { idempotencyKey: key(), body: other }), JSON.stringify(other)).toEqual({ status: 400, body: { error: "invalid_request" } });
    expect(createWorkspace(emptyState(), { idempotencyKey: key(), body: { noticeVersion: "pilot-notice-999" } })).toEqual({ status: 409, body: { error: "notice_required" } });
    const full = emptyState("github|9001", { workspaceCount: 2 });
    expect(createWorkspace(full, { idempotencyKey: key(), body }, { limit: 2 })).toEqual({ status: 403, body: { error: "workspace_limit_reached" } });
    expect(full.workspace).toBeNull();
    expect(full.auditEvents).toEqual([]);
    expect(createWorkspace(emptyState("github|9001", { workspaceCount: 1 }), { idempotencyKey: key(), body }, { limit: 2 }).status).toBe(201);
    expect(createWorkspace(emptyState(), { idempotencyKey: key(), body }, { limit: 0 }).status).toBe(403);
  });

  it("stores the server's own calculation as RUN-0001 v1 and never a figure in the audit event", () => {
    const state = withWorkspace();
    const saved = saveRun(state, { idempotencyKey: key(), body: save() });
    expect(saved.status).toBe(201);
    const view = RunVersionView.parse(saved.body), engine = exampleRunway(SIX);
    expect(view).toMatchObject({ displayId: "RUN-0001", version: 1, previousVersion: null, reproduced: true, inputs: SIX, summary: engine.summary });
    // The digests are the engine's, keyed with a random value that no answer and no event holds.
    const { digestKey } = state.runs[0]!;
    expect(digestKey).toMatch(/^[a-f0-9]{64}$/);
    expect([view.inputDigest, view.resultDigest]).toEqual([keyedDigest({ digestKey }, engine.inputDigest), keyedDigest({ digestKey }, engine.resultDigest)]);
    for (const plain of [engine.inputDigest, engine.resultDigest, digestKey!]) expect(JSON.stringify([saved.body, state.auditEvents])).not.toContain(plain);
    expect(state.runs).toHaveLength(1);
    expect(state.runs[0]).toMatchObject({ runNumber: 1, version: 1, previousId: null, dataClass: "synthetic", engine: "example-runway-1", noticeVersion: NOTICE_VERSION,
      workspaceId: state.workspace!.id, identitySubject: "github|9001", erasedAt: null });
    const event = state.auditEvents.at(-1)!;
    expect([event.kind, event.subjectType, event.subjectId, event.actorId]).toEqual(["personal_run.saved", "personal_run", view.recordId, state.workspace!.id]);
    expect(Object.keys(event.payload).sort()).toEqual(["dataClass", "engine", "inputDigest", "noticeVersion", "previousId", "resultDigest", "runNumber", "version", "workspaceId"]);
    expect(withoutIds(JSON.stringify(event))).not.toMatch(/250000|40000|90000|A-0|closingCash|github\||9001|@/);
  });

  it("two saves of the same figures carry different digests, so neither tells that the other holds the same figures", () => {
    const state = withWorkspace();
    for (let n = 0; n < 2; n++) expect(saveRun(state, { idempotencyKey: key(), body: save() }).status).toBe(201);
    for (const name of ["inputDigest", "resultDigest", "requestDigest", "digestKey"] as const) expect(state.runs[0]![name], name).not.toBe(state.runs[1]![name]);
  });

  it("every vector of the engine saves with the engine's digests, keyed", () => {
    const vectors = JSON.parse(readFileSync(new URL("../../../../packages/calc/src/example-runway.vectors.json", import.meta.url), "utf8")) as { cases: { id: string; inputs: Record<string, number> }[] };
    expect(vectors.cases.length).toBeGreaterThan(0);
    const state = withWorkspace();
    for (const vector of vectors.cases) {
      const saved = saveRun(state, { idempotencyKey: key(), body: save(vector.inputs) });
      expect(saved.status, vector.id).toBe(201);
      expect(RunVersionView.parse(saved.body)).toMatchObject({ resultDigest: keyedDigest(state.runs.at(-1)!, exampleRunway(vector.inputs).resultDigest), reproduced: true });
    }
  });

  it("the same key and body returns the stored version; the same key with another body is a conflict", () => {
    const state = withWorkspace(), idempotencyKey = key();
    const first = saveRun(state, { idempotencyKey, body: save() });
    expect(saveRun(state, { idempotencyKey, body: save() })).toEqual({ status: 200, body: first.body });
    // Key order does not make another request.
    expect(saveRun(state, { idempotencyKey, body: Object.fromEntries(Object.entries(save()).reverse()) })).toEqual({ status: 200, body: first.body });
    expect(saveRun(state, { idempotencyKey, body: save({ ...SIX, "A-03": 0.08 }) })).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
    expect(saveRun(state, { idempotencyKey, body: { anything: "else" } })).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
    expect(state.runs).toHaveLength(1);
    expect(state.auditEvents.filter(event => event.kind === "personal_run.saved")).toHaveLength(1);
  });

  it("a change is a new version that follows the latest one; the earlier version is never rewritten", () => {
    const state = withWorkspace();
    saveRun(state, { idempotencyKey: key(), body: save() });
    const v1 = structuredClone(state.runs[0]!);
    const second = saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 1 }) });
    expect(second.status).toBe(201);
    expect(RunVersionView.parse(second.body)).toMatchObject({ displayId: "RUN-0001", version: 2, previousVersion: 1, reproduced: true });
    expect(state.runs[0]).toEqual(v1);
    expect(state.runs[1]).toMatchObject({ runNumber: 1, version: 2, previousId: v1.id });
    // Not the latest version, the same inputs, and an unknown run.
    expect(saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-03": 0.09 }, { runId: "RUN-0001", version: 1 }) })).toEqual({ status: 409, body: { error: "version_conflict" } });
    expect(saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 2 }) })).toEqual({ status: 409, body: { error: "unchanged_inputs" } });
    expect(saveRun(state, { idempotencyKey: key(), body: save(SIX, { runId: "RUN-0002", version: 1 }) })).toEqual({ status: 404, body: { error: "not_found" } });
    expect(saveRun(state, { idempotencyKey: key(), body: save(SIX, { runId: "RUN-0001", version: 3 }) })).toEqual({ status: 404, body: { error: "not_found" } });
    // A save without basedOn is a new run.
    expect(RunVersionView.parse(saveRun(state, { idempotencyKey: key(), body: save() }).body)).toMatchObject({ displayId: "RUN-0002", version: 1 });
    expect(state.runs).toHaveLength(3);
  });

  it("refuses a posted result, free text, an extra field, another data class or engine, and figures outside the limits", () => {
    const state = withWorkspace(), good = save();
    const bad: unknown[] = [undefined, null, [], "text", {}, { ...good, summary: exampleRunway(SIX).summary }, { ...good, result: { closingCash: 1 } },
      { ...good, resultDigest: "a".repeat(64) }, { ...good, note: "our real Q3 numbers" }, { ...good, name: "Board case" }, { ...good, dataClass: "real" },
      { ...good, dataClass: "confidential" }, { ...good, engine: "gf-m38" }, { ...good, consent: { copies: "six_inputs" } },
      { ...good, consent: { copies: "everything", destination: "my_workspace" } }, { ...good, consent: undefined }, { ...good, noticeVersion: undefined },
      { ...good, inputs: { ...SIX, "A-07": 1 } }, { ...good, inputs: { ...SIX, label: "x" } }, { ...good, inputs: { ...SIX, "A-01": "250000" } },
      { ...good, inputs: { ...SIX, "A-01": -1 } }, { ...good, inputs: { ...SIX, "A-01": 1e13 } }, { ...good, inputs: { ...SIX, "A-03": 1.5 } },
      { ...good, inputs: { ...SIX, "A-04": 2 } }, { ...good, inputs: { ...SIX, "A-06": -1 } }, { ...good, inputs: { ...SIX, "A-01": -0 } },
      { ...good, inputs: { "A-01": 1 } }, { ...good, inputs: { ...SIX, "A-02": 1e12, "A-03": 1 } },
      { ...good, basedOn: { runId: "RUN-0000", version: 1 } }, { ...good, basedOn: { runId: "RUN-0001", version: 0 } }, { ...good, basedOn: { runId: randomUUID(), version: 1 } }];
    for (const body of bad) expect(saveRun(state, { idempotencyKey: key(), body }), JSON.stringify(body)).toEqual({ status: 400, body: { error: "invalid_request" } });
    expect(saveRun(state, { idempotencyKey: key(), body: { ...good, noticeVersion: "pilot-notice-2" } })).toEqual({ status: 409, body: { error: "notice_required" } });
    expect(saveRun(state, { idempotencyKey: undefined, body: good })).toEqual({ status: 400, body: { error: "idempotency_key_required" } });
    expect(state.runs).toEqual([]);
    expect(state.auditEvents.filter(event => event.kind === "personal_run.saved")).toEqual([]);
    // Without a workspace there is nothing to save into.
    expect(saveRun(emptyState(), { idempotencyKey: key(), body: good })).toEqual({ status: 404, body: { error: "not_found" } });
  });

  it("keeps at most 200 versions in a workspace", () => {
    const state = withWorkspace();
    for (let n = 0; n < 200; n++) expect(saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-01": 1000 + n }) }).status).toBe(201);
    expect(saveRun(state, { idempotencyKey: key(), body: save() })).toEqual({ status: 409, body: { error: "run_limit_reached" } });
    expect(saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-01": 5 }, { runId: "RUN-0001", version: 1 }) })).toEqual({ status: 409, body: { error: "run_limit_reached" } });
    expect(state.runs).toHaveLength(200);
    expect(RunList.parse(listRuns(state).body).runs).toHaveLength(200);
  });

  it("lists the latest version of each run, newest first, and reads every version", () => {
    const state = withWorkspace(), at = (seconds: number) => ({ now: new Date(Date.UTC(2026, 11, 25, 9, 0, seconds)) });
    saveRun(state, { idempotencyKey: key(), body: save() }, at(1));
    saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-01": 1 }) }, at(2));
    saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 1 }) }, at(3));
    expect(RunList.parse(listRuns(state).body).runs.map(run => [run.displayId, run.version])).toEqual([["RUN-0001", 2], ["RUN-0002", 1]]);
    expect(RunList.parse(readRun(state, "RUN-0001").body).runs.map(run => run.version)).toEqual([1, 2]);
    expect(RunVersionView.parse(readRunVersion(state, "RUN-0001", "1").body)).toMatchObject({ version: 1, inputs: SIX, savedAt: "2026-12-25T09:00:01.000Z" });
    const missing = { status: 404, body: { error: "not_found" } };
    for (const [runId, version] of [["RUN-0003", "1"], ["RUN-0001", "3"], ["RUN-0001", "0"], ["RUN-0001", "1.0"], ["RUN-0001", "01"], ["RUN-1", "1"], ["run-0001", "1"], [state.runs[0]!.id, "1"]] as const)
      expect(readRunVersion(state, runId, version), `${runId} v${version}`).toEqual(missing);
    expect(readRun(state, "RUN-0009")).toEqual(missing);
    // A person without a workspace gets the same answer for every run route.
    for (const answer of [listRuns(emptyState()), readRun(emptyState(), "RUN-0001"), readRunVersion(emptyState(), "RUN-0001", "1")]) expect(answer).toEqual(missing);
  });

  it("shows a stored version whose result no longer reproduces as not reproduced, and shows no erased version", () => {
    const state = withWorkspace();
    saveRun(state, { idempotencyKey: key(), body: save() });
    saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-01": 2 }) });
    state.runs[0] = { ...state.runs[0]!, resultDigest: "f".repeat(64) };
    expect(RunVersionView.parse(readRunVersion(state, "RUN-0001", "1").body).reproduced).toBe(false);
    state.runs[1] = { ...state.runs[1]!, inputs: null, summary: null, digestKey: null, erasedAt: new Date() };
    expect(readRunVersion(state, "RUN-0002", "1")).toEqual({ status: 404, body: { error: "not_found" } });
    expect(RunList.parse(listRuns(state).body).runs.map(run => run.displayId)).toEqual(["RUN-0001"]);
  });
});

describe("the guard of /v1/personal", () => {
  it("answers 401 to an anonymous caller on every personal path, known or not, and stores nothing", async () => {
    on();
    const { call, store } = setup();
    for (const [method, path] of [...ROUTES, ...UNKNOWN]) {
      for (const authorization of [undefined, "Bearer not-a-token", "Basic abc", "Bearer gho_unknown"]) {
        const response = await call(method, path, authorization, save());
        expect([response.status, response.json], `${method} ${path} ${authorization}`).toEqual([401, { error: "unauthorized" }]);
        expect(response.cache).toBe("private, no-store");
      }
    }
    expect(store.people.size).toBe(0);
    expect(store.audit).toEqual([]);
  });

  it("is off by default: 403 for everyone, signed in or not, on every personal path", async () => {
    const { call, store } = setup();
    for (const value of [undefined, "1", "true", "real"]) {
      if (value === undefined) delete process.env.GEFI_PERSONAL_WORKSPACES; else process.env.GEFI_PERSONAL_WORKSPACES = value;
      for (const [method, path] of [...ROUTES, ...UNKNOWN]) for (const authorization of [undefined, "Bearer gho_A"])
        expect([(await call(method, path, authorization, save())).json, value], `${method} ${path}`).toEqual([{ error: "personal_workspace_not_offered" }, value]);
    }
    expect((await call("GET", "/v1/personal/workspace", "Bearer gho_A")).status).toBe(403);
    // The session rule of every /v1 route comes first (#1273): a browser's identity token without a session id is 401,
    // switch or no switch. With a session id it gets the same 403 as everyone else.
    delete process.env.GEFI_PERSONAL_WORKSPACES;
    for (const [method, path] of [...ROUTES, ...UNKNOWN]) {
      expect((await call(method, path, OIDC, save())).json, `${method} ${path}`).toEqual({ error: "session_required" });
      expect((await call(method, path, "Bearer unverified.identity.token", save())).status, `${method} ${path}`).toBe(401);
      expect((await call(method, path, OIDC, save(), { "x-gefi-session": randomUUID() })).json, `${method} ${path}`).toEqual({ error: "personal_workspace_not_offered" });
    }
    expect(store.people.size).toBe(0);
  });

  it("is refused in production mode even with the switch on", async () => {
    on();
    const { call, store } = setup();
    process.env.GEFI_MODE = "production";
    for (const [method, path] of ROUTES) {
      const response = await call(method, path, "Bearer gho_A", method === "POST" && path.endsWith("workspace") ? { noticeVersion: NOTICE_VERSION } : save());
      expect([response.status, response.json], `${method} ${path}`).toEqual([403, { error: "personal_workspace_not_offered" }]);
    }
    expect(store.people.size).toBe(0);
    process.env.GEFI_MODE = "staging";
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
  });

  it("answers 409 in demo mode and 503 without a durable store or a tenant, before anything else", async () => {
    on();
    const demoApp = createApp(createMemoryStore());
    const explicitDemo = createApp({ ...memoryRepository(createMemoryStore()), personal: personalStore().personal }, TENANT, { mode: "demo" });
    for (const app of [demoApp, explicitDemo]) for (const [method, path] of [...ROUTES, ...UNKNOWN]) {
      const response = await app.request(path, { method, headers: { authorization: "Bearer gho_A", "idempotency-key": key(), "content-type": "application/json" }, ...(method === "GET" ? {} : { body: JSON.stringify(save()) }) });
      expect([response.status, await response.json()], `${method} ${path}`).toEqual([409, { error: "authenticated_mode_required" }]);
    }
    for (const options of [{ withPersonal: false }, { tenant: null }]) {
      const { call } = setup(options);
      for (const [method, path] of ROUTES) for (const authorization of [undefined, "Bearer gho_A"])
        expect([(await call(method, path, authorization, save())).status, (await call(method, path, authorization, save())).json]).toEqual([503, { error: "personal_workspace_unavailable" }]);
    }
    // The contract's statuses are the ones answered.
    expect([PERSONAL_ERRORS.authenticated_mode_required, PERSONAL_ERRORS.personal_workspace_unavailable, PERSONAL_ERRORS.personal_workspace_not_offered]).toEqual([409, 503, 403]);
  });

  it("refuses an identity whose email is not verified", async () => {
    on();
    const { call, store } = setup();
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_U", { noticeVersion: NOTICE_VERSION })).json).toEqual({ error: "verified_email_required" });
    expect((await call("GET", "/v1/personal/workspace", "Bearer gho_U")).status).toBe(403);
    expect(store.people.size).toBe(0);
  });

  it("a browser's identity token needs an open session of the same person", async () => {
    on();
    const { call, store } = setup();
    expect([(await call("GET", "/v1/personal/workspace", OIDC)).status, (await call("GET", "/v1/personal/workspace", OIDC)).json]).toEqual([401, { error: "session_required" }]);
    expect((await call("POST", "/v1/personal/workspace", OIDC, { noticeVersion: NOTICE_VERSION })).json).toEqual({ error: "session_required" });
    expect(store.people.get("google|1001")?.workspace ?? null).toBeNull();
    const mine = store.openSession("google|1001"), theirs = store.openSession("github|9002");
    for (const id of [theirs.id, randomUUID(), "not-a-session"])
      expect((await call("GET", "/v1/personal/workspace", OIDC, undefined, { "x-gefi-session": id })).json, id).toEqual({ error: "session_revoked" });
    expect(FirstVisit.parse((await call("GET", "/v1/personal/workspace", OIDC, undefined, { "x-gefi-session": mine.id })).json).error).toBe("not_found");
    expect((await call("POST", "/v1/personal/workspace", OIDC, { noticeVersion: NOTICE_VERSION }, { "x-gefi-session": mine.id })).status).toBe(201);
    const expired = store.openSession("google|1001", { expiresAt: new Date(Date.now() - 1000) }), revoked = store.openSession("google|1001", { revokedAt: new Date(), revokedReason: "signed_out" });
    for (const row of [expired, revoked]) expect((await call("GET", "/v1/personal/workspace", OIDC, undefined, { "x-gefi-session": row.id })).status).toBe(401);
  });

  it("two people: neither reads, lists or changes the other's records, and every refusal is the same 404", async () => {
    on();
    const { call, store, memory } = setup();
    const made = await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION });
    expect(made.status).toBe(201);
    WorkspaceView.parse(made.json);
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(200);
    const idempotencyKey = key();
    const v1 = await call("POST", "/v1/personal/runs", "Bearer gho_A", save(), { "idempotency-key": idempotencyKey });
    expect(v1.status).toBe(201);
    const run = RunVersionView.parse(v1.json);
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", save(), { "idempotency-key": idempotencyKey })).status).toBe(200);
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", save({ ...SIX, "A-01": 2 }), { "idempotency-key": idempotencyKey })).json).toEqual({ error: "idempotency_conflict" });
    const v2 = await call("POST", "/v1/personal/runs", "Bearer gho_A", save({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 1 }));
    expect(RunVersionView.parse(v2.json)).toMatchObject({ displayId: "RUN-0001", version: 2, previousVersion: 1 });
    expect(RunList.parse((await call("GET", "/v1/personal/runs", "Bearer gho_A")).json).runs.map(row => row.version)).toEqual([2]);
    expect(RunList.parse((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_A")).json).runs.map(row => row.version)).toEqual([1, 2]);
    expect(RunVersionView.parse((await call("GET", "/v1/personal/runs/RUN-0001/versions/1", "Bearer gho_A")).json)).toEqual(run);

    const snapshot = JSON.stringify(store.person("github|9001"));
    const secrets = [run.recordId, run.inputDigest, run.resultDigest, (made.json as { workspaceId: string }).workspaceId, "250000"];
    const sees = async (label: string) => {
      const answers = [await call("GET", "/v1/personal/workspace", "Bearer gho_B"), await call("GET", "/v1/personal/runs", "Bearer gho_B"),
        await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_B"), await call("GET", "/v1/personal/runs/RUN-0001/versions/1", "Bearer gho_B"),
        await call("GET", `/v1/personal/runs/${run.recordId}`, "Bearer gho_B"), await call("GET", "/v1/personal/runs/RUN-0001/versions/2", "Bearer gho_B"),
        await call("POST", "/v1/personal/runs", "Bearer gho_B", save({ ...SIX, "A-01": 7 }, { runId: "RUN-0001", version: 2 })),
        await call("DELETE", "/v1/personal/runs/RUN-0001", "Bearer gho_B"), await call("PUT", "/v1/personal/runs/RUN-0001/versions/1", "Bearer gho_B", save())];
      for (const answer of answers) hides(answer.text, secrets, label);
      return answers;
    };
    // B has no workspace: everything is the one 404. The first question's answer adds B's own mark, and nothing of A's.
    const [firstVisit, ...records] = await sees("no workspace");
    expect([firstVisit!.status, FirstVisit.parse(firstVisit!.json).visitor]).toEqual([404, visitorMark({ organizationId: TENANT, subject: "github|9002" })]);
    for (const answer of records) { expect([answer.status, answer.json]).toEqual([404, { error: "not_found" }]); PersonalError.parse(answer.json); }
    // B has a workspace of their own: still nothing of A's, and B's list is empty.
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_B", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    const [workspaceB, listB, ...rest] = await sees("own workspace");
    expect(workspaceB!.status).toBe(200);
    expect(listB!.json).toEqual({ runs: [] });
    for (const answer of rest) expect([answer.status, answer.json]).toEqual([404, { error: "not_found" }]);
    expect(JSON.stringify(store.person("github|9001"))).toBe(snapshot);
    expect(store.person("github|9002").runs).toEqual([]);
    // B's first run is B's RUN-0001, not A's next version.
    const own = RunVersionView.parse((await call("POST", "/v1/personal/runs", "Bearer gho_B", save({ ...SIX, "A-01": 7 }))).json);
    expect([own.displayId, own.version]).toEqual(["RUN-0001", 1]);
    expect(JSON.stringify(store.person("github|9001"))).toBe(snapshot);
    // Nothing personal entered the organisation's store, and the events hold ids and digests only.
    expect(JSON.stringify(memory)).not.toMatch(/personal_|RUN-0001/);
    expect(store.audit.map(event => event.kind)).toEqual(["personal_workspace.created", "personal_run.saved", "personal_run.saved", "personal_workspace.created", "personal_run.saved"]);
    expect(withoutIds(JSON.stringify(store.audit))).not.toMatch(/github\||9001|9002|250000|A-01|@/);
  });

  it("a request that names a workspace is answered only for the person it belongs to, so a page left open by one person changes nothing of the next", async () => {
    on();
    const { call, store } = setup();
    const idOf = async (authorization: string) => WorkspaceView.parse((await call("POST", "/v1/personal/workspace", authorization, { noticeVersion: NOTICE_VERSION })).json).workspaceId;
    const a = await idOf("Bearer gho_A"), names = (id: string) => `?workspace=${id}`;
    // A's page is still open while B, who has no workspace yet, signs in; then B makes one and saves a run with the same number.
    const requests: [string, string, unknown][] = [["GET", "/v1/personal/workspace", undefined], ["GET", "/v1/personal/runs", undefined], ["GET", "/v1/personal/runs/RUN-0001", undefined],
      ["GET", "/v1/personal/runs/RUN-0001/versions/1", undefined], ["POST", "/v1/personal/workspace", { noticeVersion: NOTICE_VERSION }], ["POST", "/v1/personal/runs", save()],
      ["POST", "/v1/personal/runs", save({ ...SIX, "A-01": 7 }, { runId: "RUN-0001", version: 1 })], ["GET", "/v1/personal/reports", undefined],
      ["POST", "/v1/personal/runs/RUN-0001/erasure", { erase: "figures_of_every_version", latestVersion: 1 }], ["GET", "/v1/personal/unknown", undefined]];
    const refusedFor = async (id: string, label: string) => {
      const before = JSON.stringify([store.person("github|9002"), store.audit]);
      for (const [method, path, body] of requests) {
        const answer = await call(method, path + names(id), "Bearer gho_B", body);
        expect([answer.status, answer.json], `${label}: ${method} ${path}`).toEqual([409, { error: "workspace_changed" }]);
        PersonalError.parse(answer.json);
      }
      expect(JSON.stringify([store.person("github|9002"), store.audit]), label).toBe(before);
    };
    await refusedFor(a, "B has no workspace");
    const b = await idOf("Bearer gho_B");
    expect((await call("POST", "/v1/personal/runs" + names(b), "Bearer gho_B", save())).status).toBe(201);
    await refusedFor(a, "B has a workspace");
    for (const id of ["", "none", b.toUpperCase(), `${a}&workspace=${b}`]) await refusedFor(id, `named ${id || "nothing"}`);
    // Named rightly, or not named at all, every request is answered as before.
    for (const query of ["", names(b), "?x=1"]) {
      expect(RunList.parse((await call("GET", "/v1/personal/runs" + query, "Bearer gho_B")).json).runs.map(run => [run.displayId, run.version]), query).toEqual([["RUN-0001", 1]]);
      expect((await call("GET", "/v1/personal/unknown" + query, "Bearer gho_B")).json, query).toEqual({ error: "not_found" });
    }
    // Who is asking is settled first: a signed-out caller learns nothing about an id.
    for (const id of [a, b, "none"]) expect((await call("GET", "/v1/personal/runs" + names(id))).json).toEqual({ error: "unauthorized" });
  });

  it("a page of a person without a workspace makes and opens none for the next person who signs in", async () => {
    on();
    const { call, store } = setup();
    const create = { noticeVersion: NOTICE_VERSION }, path = "/v1/personal/workspace";
    const markOf = async (authorization: string) => FirstVisit.parse((await call("GET", path, authorization)).json).visitor;
    const a = await markOf("Bearer gho_A"), b = await markOf("Bearer gho_B");
    // One mark for one person, whatever they ask; it tells nobody who that is or where the rows are kept.
    expect([await markOf("Bearer gho_A"), a === b, a]).toEqual([a, false, visitorMark({ organizationId: TENANT, subject: "github|9001" })]);
    expect(visitorMark({ organizationId: randomUUID(), subject: "github|9001" })).not.toBe(a);
    // A's page is open on a first visit, and B signs in. Whatever that page asks is refused, before and after B has a workspace.
    const refusedFor = async (mark: string, label: string) => {
      const before = JSON.stringify([[...store.people], store.audit]);
      for (const [method, at, body] of [["GET", path, undefined], ["POST", path, create], ["GET", "/v1/personal/runs", undefined], ["POST", "/v1/personal/runs", save()]] as const) {
        const answer = await call(method, `${at}?visitor=${mark}`, "Bearer gho_B", body);
        expect([answer.status, answer.json], `${label}: ${method} ${at}`).toEqual([409, { error: "workspace_changed" }]);
      }
      expect(JSON.stringify([[...store.people], store.audit]), label).toBe(before);
    };
    await refusedFor(a, "B has no workspace");
    expect(store.person("github|9002").workspace).toBeNull();
    expect((await call("POST", `${path}?visitor=${b}`, "Bearer gho_B", create)).status).toBe(201);
    await refusedFor(a, "B has a workspace");
    for (const mark of ["", "none", b.toUpperCase(), `${a}&visitor=${b}`]) await refusedFor(mark, `named ${mark || "nothing"}`);
    // The same page still works for A: it makes A's workspace, and a repeat or a second tab opens that one.
    const made = await call("POST", `${path}?visitor=${a}`, "Bearer gho_A", create), id = WorkspaceView.parse(made.json).workspaceId;
    expect(made.status).toBe(201);
    for (const again of [await call("POST", `${path}?visitor=${a}`, "Bearer gho_A", create), await call("GET", `${path}?visitor=${a}`, "Bearer gho_A"), await call("GET", `${path}?workspace=${id}`, "Bearer gho_A")])
      expect([again.status, (again.json as WorkspaceView).workspaceId]).toEqual([200, id]);
    // Named wrongly in one of the two ways is refused as well, and a signed-out caller learns nothing about a mark.
    expect((await call("GET", `${path}?workspace=${id}&visitor=${b}`, "Bearer gho_A")).json).toEqual({ error: "workspace_changed" });
    for (const mark of [a, b, "none"]) expect((await call("GET", `${path}?visitor=${mark}`)).json).toEqual({ error: "unauthorized" });
  });

  it("a person without a membership is still refused on the organisation's routes", async () => {
    on();
    const { call } = setup();
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    for (const [method, path] of [["GET", "/v1/models"], ["GET", "/v1/audit"], ["GET", "/v1/projects"], ["GET", "/v1/auth/me"],
      ["POST", "/v1/models"], ["POST", "/v1/browser-sessions"], ["GET", "/v1/personalities"], ["GET", "/v1/personal-data"]] as const)
      expect([(await call(method, path, "Bearer gho_A")).status, (await call(method, path, "Bearer gho_A")).json], `${method} ${path}`).toEqual([403, { error: "membership_required" }]);
  });

  it("the cap refuses a further workspace and leaves the existing ones working", async () => {
    on();
    process.env.GEFI_PERSONAL_WORKSPACE_LIMIT = "1";
    const { call, store } = setup();
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    const refused = await call("POST", "/v1/personal/workspace", "Bearer gho_B", { noticeVersion: NOTICE_VERSION });
    expect([refused.status, refused.json]).toEqual([403, { error: "workspace_limit_reached" }]);
    expect(store.person("github|9002").workspace).toBeNull();
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(200);
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", save())).status).toBe(201);
  });

  it("stores nothing and says so when the audit event cannot be written", async () => {
    on();
    const { call, store } = setup();
    store.control.failAudit = true;
    const refused = await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION });
    expect([refused.status, refused.json]).toEqual([503, { error: "personal_store_failed" }]);
    expect(store.person("github|9001").workspace).toBeNull();
    store.control.failAudit = false;
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    store.control.failAudit = true;
    const save1 = await call("POST", "/v1/personal/runs", "Bearer gho_A", save());
    expect([save1.status, save1.json]).toEqual([503, { error: "personal_store_failed" }]);
    expect(save1.text).not.toContain("RUN-0001");
    expect(store.person("github|9001").runs).toEqual([]);
    // Reading still works: a read writes no event.
    expect((await call("GET", "/v1/personal/runs", "Bearer gho_A")).json).toEqual({ runs: [] });
  });

  it("reads the body before the unit of work opens, so a slow or endless body never holds the partition's lock", async () => {
    on();
    const store = personalStore(), inner = store.personal, encode = (text: string) => new TextEncoder().encode(text);
    let opened = 0;
    store.personal = ((tenant, caller, work) => { opened += 1; return inner(tenant, caller, work); }) as PersonalUnitOfWork;
    const { app } = setup({ store });
    const post = (path: string, body: ReadableStream<Uint8Array>) => app.request(path, { method: "POST", body, duplex: "half",
      headers: { authorization: "Bearer gho_A", "content-type": "application/json", "idempotency-key": key() } } as RequestInit);
    // A body that stops half way: nothing is opened while the server waits for the rest.
    let finish!: () => void;
    const slow = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(encode('{"noticeVersion":'));
      finish = () => { controller.enqueue(encode(`"${NOTICE_VERSION}"}`)); controller.close(); };
    } });
    const pending = post("/v1/personal/workspace", slow);
    await new Promise(resolve => setTimeout(resolve, 60));
    expect(opened).toBe(0);
    finish();
    expect((await pending).status).toBe(201);
    expect(opened).toBe(1);
    // A body with no declared length that never ends is dropped at the limit, and no unit of work is opened for it.
    const endless = new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(encode("x".repeat(4096))); } });
    const refused = await post("/v1/personal/runs", endless);
    expect([refused.status, await refused.json(), refused.headers.get("cache-control")]).toEqual([413, { error: "payload_too_large" }, "private, no-store"]);
    expect(opened).toBe(1);
    expect(store.person("github|9001").runs).toEqual([]);
    // Nobody but a verified person gets as far as the body: an anonymous caller with the same endless body is answered 401 at once.
    const anonymous = await app.request("/v1/personal/runs", { method: "POST", duplex: "half", headers: { "content-type": "application/json" },
      body: new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(encode("x".repeat(4096))); } }) } as RequestInit);
    expect(anonymous.status).toBe(401);
  });

  it("no spelling of a personal path gets round the guard, and none reaches an organisation route", async () => {
    const { app, store } = setup();
    const call = async (method: string, path: string, authorization?: string) => {
      const bodiless = method === "GET" || method === "HEAD";
      const response = await app.request(path, { method, headers: { ...(authorization ? { authorization } : {}), ...(bodiless ? {} : { "content-type": "application/json", "idempotency-key": key() }) },
        ...(bodiless ? {} : { body: JSON.stringify(save()) }) });
      return { status: response.status, text: await response.text() };
    };
    const SPELLINGS: [string, string][] = [["HEAD", "/v1/personal/workspace"], ["HEAD", "/v1/personal/runs"], ["PATCH", "/v1/personal/workspace"], ["DELETE", "/v1/personal/workspace"],
      ["GET", "/v1/personal/workspace/"], ["GET", "/v1/personal//workspace"], ["GET", "/v1/%70ersonal/workspace"], ["GET", "/v1/personal/%77orkspace"],
      ["GET", "/v1/personal/runs/RUN-0001%2Fversions%2F1"], ["GET", "/v1/personal/..%2Fmodels"], ["GET", "/v1/personal/%2e%2e/models"], ["GET", "/v1/personal/workspace?x=1"],
      ["GET", "/v1/personal;x=1/workspace"], ["GET", "/v1/Personal/workspace"], ["GET", "/V1/personal/workspace"], ["GET", "//v1/personal/workspace"], ["GET", "/v1/personal%2Fworkspace"],
      ["GET", "/v1/personalities"], ["GET", "/v1/personal-data/runs"]];
    for (const value of [undefined, "synthetic"]) {
      if (value === undefined) delete process.env.GEFI_PERSONAL_WORKSPACES; else on();
      for (const [method, path] of SPELLINGS) for (const authorization of [undefined, "Bearer gho_A"]) {
        const answer = await call(method, path, authorization);
        // Signed out: never an answer. Signed in without a membership: the personal answers, or the organisation's refusal.
        const allowed = authorization === undefined ? [401, 403, 404] : value === undefined ? [403, 404] : [200, 403, 404];
        expect(allowed, `${value} ${method} ${path} ${authorization} gave ${answer.status}`).toContain(answer.status);
        if (answer.status === 200) expect(value === "synthetic" && authorization === "Bearer gho_A" && path.toLowerCase().includes("personal")).toBe(true);
        if (answer.status === 404 && authorization === undefined) expect(path.startsWith("/v1/personal/") || path === "/v1/personal", path).toBe(false);
        expect(answer.text).not.toMatch(/RUN-|workspaceId|recordId/);
      }
    }
    expect(store.people.size).toBe(0);
  });

  it("refuses a body over 16 KiB or one that is not JSON, and every answer is private and uncached", async () => {
    on();
    const { call, store } = setup();
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    const large = await call("POST", "/v1/personal/runs", "Bearer gho_A", JSON.stringify({ ...save(), pad: "x".repeat(17 * 1024) }));
    expect([large.status, large.json, large.cache]).toEqual([413, { error: "payload_too_large" }, "private, no-store"]);
    const broken = await call("POST", "/v1/personal/runs", "Bearer gho_A", "{not json");
    expect([broken.status, broken.json]).toEqual([400, { error: "invalid_request" }]);
    const noKey = await call("POST", "/v1/personal/runs", "Bearer gho_A", save(), { "idempotency-key": "x" });
    expect([noKey.status, noKey.json]).toEqual([400, { error: "idempotency_key_required" }]);
    const posted = await call("POST", "/v1/personal/runs", "Bearer gho_A", { ...save(), summary: { closingCash: 999999999 } });
    expect([posted.status, posted.json]).toEqual([400, { error: "invalid_request" }]);
    expect(store.person("github|9001").runs).toEqual([]);
    for (const [method, path] of [...ROUTES, ...UNKNOWN]) expect((await call(method, path, "Bearer gho_A", save())).cache, `${method} ${path}`).toBe("private, no-store");
    const unknown = await call("GET", "/v1/personal/unknown", "Bearer gho_A");
    expect([unknown.status, unknown.json]).toEqual([404, { error: "not_found" }]);
  });
});
