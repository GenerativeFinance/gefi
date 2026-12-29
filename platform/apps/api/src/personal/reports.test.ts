// My workspace (#1256): stored private report drafts and erasing a run, without a database. The store here is a small
// in-memory stand-in for the personal unit of work, used by this file only; the PostgreSQL suite
// (packages/db/tests/personal-workspace.test.ts) proves the same routes against forced row-level security.
// Every identity and figure is synthetic. The personal switch is set inside this file only and restored after each case.
// Owner's answers of 25 Dec 2026 exercised here (counsel has not reviewed any of them): reports are stored for "Only
// you" only (4); a person may erase a saved run, figures removed, ids and digests kept (5); no project audience (7).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { exampleRunway } from "@gefi/calc";
import { createMemoryStore, type MemoryAudit, type PersonalReportCheckRow, type PersonalReportRow, type PersonalRunRow, type PersonalState, type PersonalUnitOfWork,
  type PersonalWorkspaceRow, type Repository } from "@gefi/db";
import { PERSONAL_ACTIVITY_LIMIT, PersonalActivity, REPORT_ERRORS, REPORT_EXPORT_LABELS, REPORT_OMISSIONS, REPORT_VERSION_LIMIT, ReportExport, ReportList, ReportVersionView, RunErasure, SELF_CHECK_IDS,
} from "@gefi/schemas/domain/personal-report";
import { NOTICE_VERSION, PERSONAL_ERRORS } from "@gefi/schemas/domain/personal-workspace";
import { createApp } from "../index.js";
import { createReport, eraseRun, exportReport, listActivity, listReports, readReport, reportView, saveReportVersion, selfCheckReport } from "./reports.js";
import { createWorkspace, keyedDigest, saveRun } from "./workspace.js";

const TENANT = "12560000-0000-4000-8000-0000000000ab";
const SIX = { "A-01": 250000, "A-02": 40000, "A-03": 0.06, "A-04": 0.7, "A-05": 90000, "A-06": 0.01 };
const save = (inputs: Record<string, number> = SIX, basedOn?: { runId: string; version: number }) => ({ engine: "example-runway-1", inputs,
  dataClass: "synthetic", noticeVersion: NOTICE_VERSION, consent: { copies: "six_inputs", destination: "my_workspace" }, ...(basedOn ? { basedOn } : {}) });
const draft = (runId: string, version: number, contents: unknown[] = ["answer", "limits"], extra: Record<string, unknown> = {}) =>
  ({ source: { runId, version }, contents, audience: "only_you", ...extra });
const CHECKS = { checks: [...SELF_CHECK_IDS] }, ERASE = { erase: "figures_of_every_version", latestVersion: 2 };
/** The text without record ids and digests: their random digits can hold any short number, such as a person's account number. */
const withoutIds = (text: string) => text.replace(/\b(?:[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g, "id");
/** None of these values is in the text. A bare number is looked for outside the ids and digests. */
const hides = (text: string, values: string[], label = "") => {
  for (const value of values) expect(/^\d+$/.test(value) ? withoutIds(text) : text, `${label}: ${value}`).not.toContain(value);
};
const key = () => randomUUID();
const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

type Person = { workspace: PersonalWorkspaceRow | null; runs: PersonalRunRow[]; reports: PersonalReportRow[]; reportChecks: PersonalReportCheckRow[] };
/**
 * A stand-in for the PostgreSQL personal unit of work: each identity sees its own rows and one count, and a failed
 * request stores nothing. `reports: false` stands for a store without the report tables.
 */
function personalStore(options: { reports?: boolean } = {}) {
  const people = new Map<string, Person>(), audit: MemoryAudit[] = [];
  const control = { failAudit: false };
  const person = (subject: string): Person => people.get(subject) ?? { workspace: null, runs: [], reports: [], reportChecks: [] };
  const personal: PersonalUnitOfWork = async (tenantId, caller, work) => {
    const mine = person(caller.subject);
    const state: PersonalState = { organizationId: tenantId!, subject: caller.subject, workspace: structuredClone(mine.workspace),
      workspaceCount: [...people.values()].filter(row => row.workspace).length, runs: structuredClone(mine.runs),
      ...(options.reports === false ? {} : { reports: structuredClone(mine.reports), reportChecks: structuredClone(mine.reportChecks) }),
      sessions: [], browserSession: null, auditEvents: structuredClone(audit.slice(-1)) };
    const value = await work(state);
    const added = state.auditEvents.filter(event => !audit.some(old => old.id === event.id));
    if (control.failAudit && added.length) throw Object.assign(new Error("audit insert refused"), { code: "P0001" });
    people.set(caller.subject, { workspace: state.workspace, runs: state.runs, reports: state.reports ?? mine.reports, reportChecks: state.reportChecks ?? mine.reportChecks });
    audit.push(...added);
    return value;
  };
  return { personal, people, audit, control, person };
}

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

/** The eight routes of this slice, each with a body a signed-in owner could send. */
const ROUTES: [string, string, unknown][] = [["POST", "/v1/personal/reports", draft("RUN-0001", 1)], ["GET", "/v1/personal/reports", undefined],
  ["GET", "/v1/personal/reports/RPT-0001", undefined], ["POST", "/v1/personal/reports/RPT-0001/versions", { ...draft("RUN-0001", 2), basedOn: 1 }],
  ["POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", CHECKS], ["GET", "/v1/personal/reports/RPT-0001/versions/1/export", undefined],
  ["GET", "/v1/personal/activity", undefined], ["POST", "/v1/personal/runs/RUN-0001/erasure", ERASE]];
const UNKNOWN: [string, string][] = [["DELETE", "/v1/personal/reports/RPT-0001"], ["PUT", "/v1/personal/reports/RPT-0001/versions/1"], ["GET", "/v1/personal/reports/RPT-0001/versions/1"],
  ["GET", "/v1/personal/reports/RPT-0001/versions/1/self-check"], ["POST", "/v1/personal/reports/RPT-0001/versions/1/export"], ["POST", "/v1/personal/reports/RPT-0001/share"],
  ["POST", "/v1/personal/reports/RPT-0001/versions/1/approval"], ["DELETE", "/v1/personal/runs/RUN-0001/erasure"], ["GET", "/v1/personal/runs/RUN-0001/erasure"],
  ["POST", "/v1/personal/runs/RUN-0001/erasures"], ["POST", "/v1/personal/workspace/erasure"]];

const SWITCHES = ["GEFI_PERSONAL_WORKSPACES", "GEFI_PERSONAL_WORKSPACE_LIMIT", "GEFI_MODE"] as const;
let before: Record<string, string | undefined>;
beforeEach(() => { before = Object.fromEntries(SWITCHES.map(name => [name, process.env[name]])); for (const name of SWITCHES) delete process.env[name]; });
afterEach(() => { for (const name of SWITCHES) if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; });
const on = () => { process.env.GEFI_PERSONAL_WORKSPACES = "synthetic"; };

function setup(options: { store?: ReturnType<typeof personalStore>; withPersonal?: boolean } = {}) {
  const store = options.store ?? personalStore(), memory = createMemoryStore();
  // The organisation side is an empty store with no user and no membership.
  const repository: Repository = { kind: "memory", transaction: async (_tenant, work) => work(memory), close: async () => {},
    ...(options.withPersonal === false ? {} : { personal: store.personal }) };
  const app = createApp(repository, TENANT, security);
  const call = async (method: string, path: string, authorization?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await app.request(path, { method, headers: { ...(authorization ? { authorization } : {}), "content-type": "application/json",
      ...(method === "GET" ? {} : { "idempotency-key": key() }), ...headers }, ...(method === "GET" ? {} : { body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }) });
    const text = await response.text();
    let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, json, text, headers: response.headers };
  };
  return { app, call, store, memory };
}
/** A workspace with RUN-0001 v1 and v2 for one caller, saved through the routes. */
async function withRuns(call: ReturnType<typeof setup>["call"], authorization = "Bearer gho_A", opening = 250000) {
  expect((await call("POST", "/v1/personal/workspace", authorization, { noticeVersion: NOTICE_VERSION })).status).toBe(201);
  const v1 = (await call("POST", "/v1/personal/runs", authorization, save({ ...SIX, "A-01": opening }))).json;
  const v2 = (await call("POST", "/v1/personal/runs", authorization, save({ ...SIX, "A-01": opening, "A-03": 0.08 }, { runId: "RUN-0001", version: 1 }))).json;
  expect([v1.displayId, v1.version, v2.version]).toEqual(["RUN-0001", 1, 2]);
  return { v1, v2 };
}
/** The same, as a state for the functions: one workspace, RUN-0001 v1 and v2, an empty report store. */
function stateWithRuns(subject = "github|9001"): PersonalState {
  const state: PersonalState = { organizationId: TENANT, subject, workspace: null, workspaceCount: 0, runs: [], reports: [], reportChecks: [], sessions: [], browserSession: null, auditEvents: [] };
  expect(createWorkspace(state, { idempotencyKey: key(), body: { noticeVersion: NOTICE_VERSION } }).status).toBe(201);
  expect(saveRun(state, { idempotencyKey: key(), body: save() }).status).toBe(201);
  expect(saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 1 }) }).status).toBe(201);
  return state;
}
/** An audit payload of this slice: ids, small whole numbers, digests and fixed words. No figure and no person. */
const figureFree = (payload: Record<string, unknown>) => Object.values(payload).every(value => value === null
  || (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1_000_000)
  || (typeof value === "string" && /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-f0-9]{64}|only_you|synthetic|not_independently_reviewed)$/.test(value))
  || (Array.isArray(value) && value.every(word => typeof word === "string" && /^(answer|inputs|monthly|difference|limits|source|figures|synthetic|unreviewed)$/.test(word))));

describe("the guard holds for the report and erasure routes", () => {
  it("is off without the switch and refused in production mode, for anyone, and stores nothing", async () => {
    const { call, store } = setup();
    on();
    await withRuns(call);
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 1))).status).toBe(201);
    const stored = JSON.stringify(store.person("github|9001"));
    for (const mode of ["off", "other value", "production"] as const) {
      for (const name of SWITCHES) delete process.env[name];
      if (mode === "other value") process.env.GEFI_PERSONAL_WORKSPACES = "1";
      if (mode === "production") { on(); process.env.GEFI_MODE = "production"; }
      for (const [method, path, body] of ROUTES) for (const authorization of ["Bearer gho_A", "Bearer gho_B"]) {
        const answer = await call(method, path, authorization, body);
        expect([answer.status, answer.json, answer.headers.get("cache-control")], `${mode} ${method} ${path}`)
          .toEqual([403, { error: "personal_workspace_not_offered" }, "private, no-store"]);
      }
    }
    expect(JSON.stringify(store.person("github|9001"))).toBe(stored);
  });

  it("answers 401 to an anonymous caller, 401 to a browser token without a session, 403 to an unverified email, 409 in demo mode and 503 without a personal store", async () => {
    on();
    const { call } = setup();
    for (const [method, path, body] of ROUTES) {
      for (const authorization of [undefined, "Bearer gho_unknown", "Bearer not-a-token"])
        expect([(await call(method, path, authorization, body)).status, (await call(method, path, authorization, body)).json], `${method} ${path}`).toEqual([401, { error: "unauthorized" }]);
      expect((await call(method, path, OIDC, body)).json, `${method} ${path}`).toEqual({ error: "session_required" });
      expect((await call(method, path, "Bearer gho_U", body)).json, `${method} ${path}`).toEqual({ error: "verified_email_required" });
    }
    const demo = createApp({ kind: "memory", transaction: async (_tenant, work) => work(createMemoryStore()), close: async () => {} }, TENANT, { mode: "demo" });
    for (const [method, path, body] of ROUTES) {
      const response = await demo.request(path, { method, headers: { authorization: "Bearer gho_A", "content-type": "application/json", "idempotency-key": key() },
        ...(method === "GET" ? {} : { body: JSON.stringify(body) }) });
      expect([response.status, await response.json()], `demo ${method} ${path}`).toEqual([409, { error: "authenticated_mode_required" }]);
    }
    const none = setup({ withPersonal: false });
    for (const [method, path, body] of ROUTES)
      expect((await none.call(method, path, "Bearer gho_A", body)).json, `no store ${method} ${path}`).toEqual({ error: "personal_workspace_unavailable" });
  });

  it("answers 503 on every report route when the store has no report tables, keeps nothing in memory, and still erases a run", async () => {
    on();
    const store = personalStore({ reports: false }), { call } = setup({ store });
    await withRuns(call);
    for (const [method, path, body] of ROUTES.slice(0, 6)) {
      const answer = await call(method, path, "Bearer gho_A", body);
      expect([answer.status, answer.json], `${method} ${path}`).toEqual([503, { error: "personal_workspace_unavailable" }]);
    }
    expect([store.person("github|9001").reports, store.person("github|9001").reportChecks]).toEqual([[], []]);
    expect(store.audit.filter(event => event.kind.startsWith("personal_report"))).toEqual([]);
    // Erasing a run needs the run table only.
    expect((await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_A", ERASE)).status).toBe(200);
    expect(store.person("github|9001").runs.map(row => [row.inputs, row.summary])).toEqual([[null, null], [null, null]]);
  });

  it("gives an unknown path or method under the new routes the same 404 as an unknown record, and never an approval or a share route", async () => {
    on();
    const { call } = setup();
    await withRuns(call);
    for (const [method, path] of UNKNOWN) {
      const answer = await call(method, path, "Bearer gho_A", {});
      expect([answer.status, answer.json, answer.headers.get("cache-control")], `${method} ${path}`).toEqual([404, { error: "not_found" }, "private, no-store"]);
    }
  });

  it("no source file of this slice sets the switch, and the report module does not use the independent-review rule of the cash reports", () => {
    for (const file of ["./reports.ts", "./routes.ts"]) {
      const text = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(text, file).not.toMatch(/GEFI_PERSONAL_WORKSPACES\s*(=|:)\s*["'`]/);
      expect(text, file).not.toMatch(/env(\.|\[["'])GEFI_PERSONAL_WORKSPACES["'\]]*\s*=[^=]/);
      expect(text, file).not.toMatch(/from\s+["'][^"']*cash-reviews/);
    }
    const reports = readFileSync(new URL("./reports.ts", import.meta.url), "utf8");
    // A self-check is the owner's own; nothing in the module calls a report reviewed, approved or shared.
    expect(reports.split("\n").filter(line => !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*") && !line.trimStart().startsWith("/*")).join("\n"))
      .not.toMatch(/approved|reviewedBy|independently_reviewed"|shared/);
  });
});

describe("a stored report draft", () => {
  it("is a record of choices: the cited run version, that version's digest and the fixed parts, with no figure", async () => {
    on();
    const { call, store } = setup();
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_A")).json).toEqual({ error: "not_found" });
    const { v1, v2 } = await withRuns(call);
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_A")).json).toEqual({ reports: [] });
    const parts = ["answer", "inputs", "difference", "limits"];
    const made = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2, parts));
    expect(made.status).toBe(201);
    expect(ReportVersionView.parse(made.json)).toEqual(made.json);
    expect(made.json).toMatchObject({ displayId: "RPT-0001", version: 1, previousVersion: null, state: "private_draft", audience: "only_you", dataClass: "synthetic",
      review: "not_independently_reviewed", source: { runId: "RUN-0001", version: 2, recordId: v2.recordId, resultDigest: v2.resultDigest, erased: false }, contents: parts,
      selfCheck: null, export: { available: false, reason: "self_check_required" } });
    expect(made.headers.get("cache-control")).toBe("private, no-store");
    const [row] = store.person("github|9001").reports;
    expect(Object.keys(row!).sort()).toEqual(["audience", "contents", "createdAt", "id", "identitySubject", "organizationId", "previousId", "reportNumber", "requestDigest",
      "requestKeyDigest", "runId", "runNumber", "runResultDigest", "runVersion", "version", "workspaceId"]);
    expect(row).toMatchObject({ organizationId: TENANT, identitySubject: "github|9001", runId: v2.recordId, runNumber: 1, runVersion: 2, runResultDigest: v2.resultDigest,
      contents: parts, audience: "only_you", previousId: null });
    expect(withoutIds(JSON.stringify(row))).not.toMatch(/250000|closingCash|runwayMonths|A-0[1-6]/);
    // The answer names neither the partition nor the person.
    hides(made.text, [TENANT, "github|", "9001", "@"]);
    expect(v1.resultDigest).not.toBe(v2.resultDigest);
  });

  it("takes nothing but a saved run version and fixed parts: no title, note, figure or digest from the caller", async () => {
    on();
    const { call, store } = setup();
    const { v1 } = await withRuns(call);
    for (const body of [draft("RUN-0001", 1, ["answer", "limits"], { title: "Board pack" }), draft("RUN-0001", 1, ["answer", "limits"], { note: "our real third-quarter figures" }),
      draft("RUN-0001", 1, ["answer", "limits"], { resultDigest: "a".repeat(64) }), draft("RUN-0001", 1, ["answer", "limits"], { runResultDigest: "a".repeat(64) }),
      draft("RUN-0001", 1, ["answer", "limits"], { figures: { closingCash: 1 } }), draft("RUN-0001", 1, ["answer", "limits"], { recipient: "person@example.test" }),
      draft("RUN-0001", 1, ["answer", "a part typed by a person", "limits"]), draft("RUN-0001", 1, ["limits", "answer"]), draft("RUN-0001", 1, ["answer"]),
      draft("RUN-0001", 1, ["answer", "answer", "limits"]), draft("RUN-0001", 1, ["answer", "difference", "limits"]), draft(v1.recordId, 1), draft("RUN-0001", 0),
      draft("RUN-0001", 1, ["answer", "limits"], { audience: 7 }), draft("RUN-0001", 1, ["answer", "limits"], { audience: null }),
      { source: { runId: "RUN-0001", version: 1 }, contents: ["answer", "limits"] }, { ...draft("RUN-0001", 1), basedOn: 1 }, [], null, "text"]) {
      const answer = await call("POST", "/v1/personal/reports", "Bearer gho_A", body);
      expect([answer.status, answer.json], JSON.stringify(body)).toEqual([400, { error: "invalid_request" }]);
    }
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_A", "{not json")).json).toEqual({ error: "invalid_request" });
    for (const idempotencyKey of ["x", "", "short", "has space in it", "k".repeat(129)])
      expect((await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 1), { "idempotency-key": idempotencyKey })).json, idempotencyKey).toEqual({ error: "idempotency_key_required" });
    for (const [runId, version] of [["RUN-0009", 1], ["RUN-0001", 3]] as const)
      expect((await call("POST", "/v1/personal/reports", "Bearer gho_A", draft(runId, version))).json).toEqual({ error: "not_found" });
    const large = await call("POST", "/v1/personal/reports", "Bearer gho_A", { ...draft("RUN-0001", 1), pad: "x".repeat(17 * 1024) });
    expect([large.status, large.json]).toEqual([413, { error: "payload_too_large" }]);
    expect(store.person("github|9001").reports).toEqual([]);
    expect(store.audit.filter(event => event.kind.startsWith("personal_report"))).toEqual([]);
  });

  it("refuses the audience `project` and every other audience with 409 audience_unavailable, on save, on a new version and on export", async () => {
    on();
    const { call, store } = setup();
    await withRuns(call);
    for (const audience of ["project", "organization", "public", "client", "Only you", ""]) {
      const answer = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 1, ["answer", "limits"], { audience }));
      expect([answer.status, answer.json], audience).toEqual([409, { error: "audience_unavailable" }]);
    }
    expect(store.person("github|9001").reports).toEqual([]);
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 1))).status).toBe(201);
    const version = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", { ...draft("RUN-0001", 2), basedOn: 1, audience: "project" });
    expect([version.status, version.json]).toEqual([409, { error: "audience_unavailable" }]);
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_A", CHECKS)).status).toBe(201);
    for (const audience of ["project", "organization", "public"]) {
      const answer = await call("GET", `/v1/personal/reports/RPT-0001/versions/1/export?audience=${audience}`, "Bearer gho_A");
      expect([answer.status, answer.json], audience).toEqual([409, { error: "audience_unavailable" }]);
    }
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A")).status).toBe(200);
    expect(store.person("github|9001").reports).toHaveLength(1);
    // A stored row with another audience cannot exist in the database (CHECK). If one did, it would be neither shown nor exported.
    const state = stateWithRuns();
    expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 1) }).status).toBe(201);
    state.reportChecks!.push({ id: randomUUID(), organizationId: TENANT, identitySubject: state.subject, reportId: state.reports![0]!.id, checks: [...SELF_CHECK_IDS], createdAt: new Date() });
    expect("file" in exportReport(state, "RPT-0001", "1")).toBe(true);
    state.reports![0]!.audience = "project";
    expect(exportReport(state, "RPT-0001", "1")).toEqual({ status: 409, body: { error: "audience_unavailable" } });
    expect(reportView(state, state.reports![0]!)).toBeNull();
    expect(readReport(state, "RPT-0001")).toEqual({ status: 404, body: { error: "not_found" } });
  });

  it("a replay returns the stored version, another body on the key conflicts, and a changed draft is a new version that leaves the old one alone", async () => {
    on();
    const { call, store } = setup();
    const { v1 } = await withRuns(call);
    const first = key();
    const made = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2), { "idempotency-key": first });
    const replay = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2), { "idempotency-key": first });
    expect([replay.status, replay.json]).toEqual([200, made.json]);
    const conflict = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 1), { "idempotency-key": first });
    expect([conflict.status, conflict.json]).toEqual([409, { error: "idempotency_conflict" }]);
    // The same key and body sent as a new version of a report is another request.
    const elsewhere = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", draft("RUN-0001", 2), { "idempotency-key": first });
    expect([elsewhere.status, elsewhere.json]).toEqual([409, { error: "idempotency_conflict" }]);
    expect(store.person("github|9001").reports).toHaveLength(1);

    const stored1 = JSON.stringify(store.person("github|9001").reports[0]);
    const second = key(), body = { ...draft("RUN-0001", 1, ["answer", "inputs", "limits"]), basedOn: 1 };
    const next = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", body, { "idempotency-key": second });
    expect([next.status, next.json.displayId, next.json.version, next.json.previousVersion, next.json.source.recordId]).toEqual([201, "RPT-0001", 2, 1, v1.recordId]);
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", body, { "idempotency-key": second })).json).toEqual(next.json);
    expect(JSON.stringify(store.person("github|9001").reports[0])).toBe(stored1);
    expect(store.person("github|9001").reports[1]).toMatchObject({ reportNumber: 1, version: 2, previousId: made.json.recordId });
    for (const [request, error] of [[{ ...draft("RUN-0001", 2), basedOn: 1 }, "version_conflict"], [body && { ...body, basedOn: 2 }, "unchanged_report"],
      [{ ...draft("RUN-0001", 2), basedOn: 9 }, "not_found"], [draft("RUN-0001", 2), "invalid_request"], [{ ...draft("RUN-0001", 2), basedOn: "2" }, "invalid_request"]] as const)
      expect((await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", request)).json, error).toEqual({ error });
    for (const id of ["RPT-0002", "RPT-1", "rpt-0001", made.json.recordId, "RUN-0001"])
      expect((await call("POST", `/v1/personal/reports/${id}/versions`, "Bearer gho_A", { ...draft("RUN-0001", 2), basedOn: 2 })).json, id).toEqual({ error: "not_found" });
    expect(store.person("github|9001").reports).toHaveLength(2);
    // A second report gets the next number. The list shows the latest version of each, newest first; a read shows every version, oldest first.
    const other = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2, ["answer", "monthly", "limits"]));
    expect([other.status, other.json.displayId, other.json.version]).toEqual([201, "RPT-0002", 1]);
    const list = ReportList.parse((await call("GET", "/v1/personal/reports", "Bearer gho_A")).json);
    expect(list.reports.map(report => [report.displayId, report.version]).sort()).toEqual([["RPT-0001", 2], ["RPT-0002", 1]]);
    expect(ReportList.parse((await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_A")).json).reports.map(report => report.version)).toEqual([1, 2]);
  });

  it("keeps at most the limit of report versions in one workspace", () => {
    expect(REPORT_VERSION_LIMIT).toBe(200);
    const state = stateWithRuns();
    expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 1) }).status).toBe(201);
    const [row] = state.reports!;
    state.reports = Array.from({ length: REPORT_VERSION_LIMIT }, (_, index) => ({ ...row!, id: randomUUID(), reportNumber: index + 1, requestKeyDigest: sha(`k${index}`) }));
    expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 2) })).toEqual({ status: 409, body: { error: "report_limit_reached" } });
    expect(saveReportVersion(state, "RPT-0001", { idempotencyKey: key(), body: { ...draft("RUN-0001", 2), basedOn: 1 } })).toEqual({ status: 409, body: { error: "report_limit_reached" } });
    expect(state.reports).toHaveLength(REPORT_VERSION_LIMIT);
    expect(listReports(state).status).toBe(200);
  });
});

describe("the self-check and the export", () => {
  it("refuses the export with 409 self_check_required until a self-check exists for exactly that version; a self-check for v1 does not open v2", async () => {
    on();
    const { call, store } = setup();
    await withRuns(call);
    await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2));
    await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", { ...draft("RUN-0001", 1), basedOn: 1 });
    const versions = "/v1/personal/reports/RPT-0001/versions";
    for (const version of [1, 2]) {
      const answer = await call("GET", `${versions}/${version}/export`, "Bearer gho_A");
      expect([answer.status, answer.json, answer.headers.get("x-content-sha256")], `v${version}`).toEqual([409, { error: "self_check_required" }, null]);
    }
    // The four fixed checks, all of them, in their order, and no comment or reviewer.
    for (const body of [{}, { checks: [] }, { checks: ["source", "figures", "synthetic"] }, { checks: ["figures", "source", "synthetic", "unreviewed"] },
      { checks: [...SELF_CHECK_IDS, "approved"] }, { ...CHECKS, comment: "looks right" }, { ...CHECKS, reviewer: "someone else" }, { ...CHECKS, approved: true }, null, "checked"]) {
      const answer = await call("POST", `${versions}/1/self-check`, "Bearer gho_A", body);
      expect([answer.status, answer.json], JSON.stringify(body)).toEqual([400, { error: "invalid_request" }]);
    }
    expect(store.person("github|9001").reportChecks).toEqual([]);
    const checked = await call("POST", `${versions}/1/self-check`, "Bearer gho_A", CHECKS);
    expect([checked.status, checked.json.version, checked.json.selfCheck.checks, checked.json.export, checked.json.review, checked.json.state])
      .toEqual([201, 1, [...SELF_CHECK_IDS], { available: true }, "not_independently_reviewed", "private_draft"]);
    // Once for a version: a repeat returns the version as it is and stores no second check.
    const again = await call("POST", `${versions}/1/self-check`, "Bearer gho_A", CHECKS);
    expect([again.status, again.json]).toEqual([200, checked.json]);
    expect(store.person("github|9001").reportChecks).toHaveLength(1);
    expect(store.person("github|9001").reportChecks[0]).toMatchObject({ reportId: checked.json.recordId, checks: [...SELF_CHECK_IDS], identitySubject: "github|9001" });

    expect((await call("GET", `${versions}/1/export`, "Bearer gho_A")).status).toBe(200);
    const second = await call("GET", `${versions}/2/export`, "Bearer gho_A");
    expect([second.status, second.json]).toEqual([409, { error: "self_check_required" }]);
    const read = ReportList.parse((await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_A")).json);
    expect(read.reports.map(report => [report.version, report.selfCheck !== null, report.export]))
      .toEqual([[1, true, { available: true }], [2, false, { available: false, reason: "self_check_required" }]]);
    for (const path of [`${versions}/3/self-check`, `${versions}/0/self-check`, `${versions}/1x/self-check`, "/v1/personal/reports/RPT-0002/versions/1/self-check"])
      expect((await call("POST", path, "Bearer gho_A", CHECKS)).json, path).toEqual({ error: "not_found" });
    for (const path of [`${versions}/3/export`, `${versions}/0/export`, `${versions}/01/export`, "/v1/personal/reports/RPT-0002/versions/1/export", `/v1/personal/reports/${checked.json.recordId}/versions/1/export`])
      expect((await call("GET", path, "Bearer gho_A")).json, path).toEqual({ error: "not_found" });
  });

  it("rebuilds the document from the stored inputs, labels it private, synthetic and not independently reviewed, and sends the digest of exactly its bytes", async () => {
    on();
    const { call, store } = setup();
    const { v1, v2 } = await withRuns(call);
    const made = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2, ["answer", "inputs", "monthly", "difference", "limits"]));
    await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_A", CHECKS);
    const exported = await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A");
    expect(exported.status).toBe(200);
    // The digest matches the body: the SHA-256 of the bytes that were sent.
    const digest = sha(exported.text);
    expect(exported.headers.get("x-content-sha256")).toBe(digest);
    expect(exported.headers.get("etag")).toBe(`"sha256-${digest}"`);
    expect(exported.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(exported.headers.get("content-disposition")).toBe('attachment; filename="gefi-private-report-RPT-0001-v1.json"');
    expect(exported.headers.get("x-content-type-options")).toBe("nosniff");
    expect(exported.headers.get("cache-control")).toBe("private, no-store");
    expect(exported.text.endsWith("}\n")).toBe(true);

    const document = ReportExport.parse(exported.json);
    expect(document.labels).toEqual(REPORT_EXPORT_LABELS);
    expect([document.state, document.audience, document.dataClass, document.review, document.sharing]).toEqual(["private_draft", "only_you", "synthetic", "not_independently_reviewed", "unavailable"]);
    expect(document.report).toEqual({ displayId: "RPT-0001", version: 1, recordId: made.json.recordId, savedAt: made.json.savedAt, previousVersion: null });
    expect(document.source).toEqual({ workspace: "My workspace", displayId: "RUN-0001", version: 2, recordId: v2.recordId, engine: "example-runway-1", savedAt: v2.savedAt,
      inputDigest: v2.inputDigest, resultDigest: v2.resultDigest, recalculated: true });
    // Every figure is the engine's own calculation from the stored inputs.
    const again = exampleRunway(v2.inputs), earlier = exampleRunway(v1.inputs);
    expect(keyedDigest(store.person("github|9001").runs.find(row => row.id === v2.recordId)!, again.resultDigest)).toBe(v2.resultDigest);
    expect(document.answer).toEqual(again.summary);
    expect(document.inputs).toEqual(v2.inputs);
    expect(document.monthly).toEqual(again.periods.map(period => ({ month: period.month, label: period.label, cash: period.cash })));
    expect(document.difference).toEqual({ fromVersion: 1, fromRecordId: v1.recordId, inputs: [{ id: "A-03", earlier: 0.06, later: 0.08 }], earlier: earlier.summary,
      closingCashChange: again.summary.closingCash - earlier.summary.closingCash });
    expect([document.contents, document.omitted]).toEqual([["answer", "inputs", "monthly", "difference", "limits"], []]);
    expect(document.selfCheck).toMatchObject({ by: "owner", checks: [...SELF_CHECK_IDS] });
    // The document names neither the partition nor the person, and claims no review by anyone else.
    hides(exported.text, [TENANT, "github|", "9001", "@"]);
    expect(exported.text).not.toMatch(/approved|verified by|signed off|certified|reviewed by/i);
    // Reading it stores nothing and writes no event; the same version gives the same bytes.
    const events = store.audit.length, rows = JSON.stringify(store.person("github|9001"));
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A")).text).toBe(exported.text);
    expect([store.audit.length, JSON.stringify(store.person("github|9001"))]).toEqual([events, rows]);
    // Only the chosen parts are in a document.
    await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 1));
    await call("POST", "/v1/personal/reports/RPT-0002/versions/1/self-check", "Bearer gho_A", CHECKS);
    const small = ReportExport.parse((await call("GET", "/v1/personal/reports/RPT-0002/versions/1/export", "Bearer gho_A")).json);
    expect([small.contents, small.inputs, small.monthly, small.difference, small.answer]).toEqual([["answer", "limits"], undefined, undefined, undefined, exampleRunway(v1.inputs).summary]);
  });

  it("refuses a report, a self-check and the export when the cited run no longer reproduces, and leaves out a change from a version that does not", async () => {
    const tampered = (edit: (state: PersonalState) => void) => {
      const state = stateWithRuns();
      expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 2, ["answer", "difference", "limits"]) }).status).toBe(201);
      expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 2) }).status).toBe(201);
      expect(selfCheckReport(state, "RPT-0001", "1", { body: CHECKS }).status).toBe(201);
      expect("file" in exportReport(state, "RPT-0001", "1")).toBe(true);
      edit(state);
      return state;
    };
    const refused = { status: 409, body: { error: "run_not_reproduced" } };
    // The stored inputs, the stored summary or a stored digest of the cited version no longer agree with the calculation.
    for (const edit of [
      (state: PersonalState) => { state.runs[1]!.inputs = { ...state.runs[1]!.inputs!, "A-01": 1 }; },
      (state: PersonalState) => { state.runs[1]!.summary = { ...state.runs[1]!.summary!, closingCash: 999999999 }; },
      (state: PersonalState) => { state.runs[1]!.resultDigest = "f".repeat(64); },
      (state: PersonalState) => { state.runs[1]!.inputs = { ...state.runs[1]!.inputs!, note: 1 } as never; },
      // The report cites another digest than the run carries.
      (state: PersonalState) => { state.reports![0]!.runResultDigest = "e".repeat(64); state.reports![1]!.runResultDigest = "e".repeat(64); },
    ]) {
      const state = tampered(edit), events = state.auditEvents.length;
      expect(exportReport(state, "RPT-0001", "1")).toEqual(refused);
      expect(selfCheckReport(state, "RPT-0002", "1", { body: CHECKS })).toEqual(refused);
      expect(reportView(state, state.reports![0]!)!.export).toEqual({ available: false, reason: "run_not_reproduced" });
      expect([state.reportChecks, state.auditEvents.length].map(value => Array.isArray(value) ? value.length : value)).toEqual([1, events]);
    }
    const state = tampered(edited => { edited.runs[1]!.summary = { ...edited.runs[1]!.summary!, closingCash: 999999999 }; });
    expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 2) })).toEqual(refused);
    expect(saveReportVersion(state, "RPT-0001", { idempotencyKey: key(), body: { ...draft("RUN-0001", 2), basedOn: 1 } })).toEqual(refused);
    expect(state.reports).toHaveLength(2);

    // The version before the cited one does not reproduce: the cited figures are exported, the change is left out with its reason.
    const earlier = tampered(edited => { edited.runs[0]!.summary = { ...edited.runs[0]!.summary!, closingCash: 999999999 }; });
    const file = exportReport(earlier, "RPT-0001", "1");
    if (!("file" in file)) throw new Error("expected a document");
    const document = ReportExport.parse(JSON.parse(file.file.text));
    expect([document.contents, document.omitted, document.difference]).toEqual([["answer", "limits"], [{ id: "difference", reason: REPORT_OMISSIONS.earlier_version_not_reproduced }], undefined]);
    expect(file.file.text).not.toContain("999999999");
    expect(file.file.sha256).toBe(sha(file.file.text));
  });
});

describe("two people", () => {
  it("B cannot list, read, change, self-check or export A's report, nor erase A's run: every id of A answers the same 404, and nothing of A changes", async () => {
    on();
    const { call, store } = setup();
    const { v1, v2 } = await withRuns(call);
    const made = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2, ["answer", "inputs", "limits"]));
    await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_A", CHECKS);
    const second = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", { ...draft("RUN-0001", 1), basedOn: 1 });
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A")).status).toBe(200);
    const ofA = JSON.stringify(store.person("github|9001")), events = store.audit.length;
    const secrets = [made.json.recordId, second.json.recordId, v1.recordId, v2.recordId, v1.resultDigest, v2.resultDigest, v2.inputDigest, store.person("github|9001").workspace!.id, "github|9001", "250000"];

    const probe = async (label: string) => {
      const answers = [
        await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_B"), await call("GET", `/v1/personal/reports/${made.json.recordId}`, "Bearer gho_B"),
        await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_B"), await call("GET", "/v1/personal/reports/RPT-0001/versions/2/export", "Bearer gho_B"),
        await call("GET", `/v1/personal/reports/${made.json.recordId}/versions/1/export`, "Bearer gho_B"),
        await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_B", CHECKS), await call("POST", "/v1/personal/reports/RPT-0001/versions/2/self-check", "Bearer gho_B", CHECKS),
        await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_B", { ...draft("RUN-0001", 2), basedOn: 2 }),
        await call("POST", "/v1/personal/reports", "Bearer gho_B", draft("RUN-0001", 2)),
        await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_B", ERASE), await call("POST", `/v1/personal/runs/${v1.recordId}/erasure`, "Bearer gho_B", ERASE),
        // Forged headers change nothing.
        await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_B", undefined, { "x-identity-subject": "github|9001", "x-workspace-id": store.person("github|9001").workspace!.id }),
      ];
      for (const answer of answers) {
        expect([answer.status, answer.json], label).toEqual([404, { error: "not_found" }]);
        hides(answer.text, secrets, label);
      }
    };
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_B")).json).toEqual({ error: "not_found" });
    await probe("B without a workspace");
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_B", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_B")).json).toEqual({ reports: [] });
    await probe("B with a workspace");
    expect([JSON.stringify(store.person("github|9001")), store.audit.length]).toEqual([ofA, events + 1]); // B's workspace event only
    expect([store.person("github|9002").reports, store.person("github|9002").reportChecks, store.person("github|9002").runs]).toEqual([[], [], []]);

    // B's first report is B's own RPT-0001 about B's own RUN-0001. Each exports their own and reads nothing of the other.
    const runB = (await call("POST", "/v1/personal/runs", "Bearer gho_B", save({ ...SIX, "A-01": 7 }))).json;
    const own = await call("POST", "/v1/personal/reports", "Bearer gho_B", draft("RUN-0001", 1, ["answer", "inputs", "limits"]));
    expect([own.status, own.json.displayId, own.json.source.recordId]).toEqual([201, "RPT-0001", runB.recordId]);
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_B", CHECKS)).status).toBe(201);
    const exportB = await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_B");
    expect([exportB.status, exportB.json.report.recordId, exportB.json.inputs["A-01"]]).toEqual([200, own.json.recordId, 7]);
    hides(exportB.text, secrets);
    for (const path of ["/v1/personal/reports", "/v1/personal/reports/RPT-0001", "/v1/personal/reports/RPT-0001/versions/1/export"]) {
      const answer = await call("GET", path, "Bearer gho_A");
      expect(answer.status, path).toBe(200);
      for (const secret of [own.json.recordId, runB.recordId, runB.resultDigest, "github|9002"]) expect(answer.text, `${path}: ${secret}`).not.toContain(secret);
    }
    // B's self-check opened B's version, not A's unchecked second version.
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/2/export", "Bearer gho_A")).json).toEqual({ error: "self_check_required" });
    expect(JSON.stringify(store.person("github|9001"))).toBe(ofA);
  });
});

describe("erasing a run", () => {
  it("removes the figures of every version, keeps ids and digests, blocks the export and says why", async () => {
    on();
    const { call, store } = setup();
    const { v1, v2 } = await withRuns(call);
    await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2, ["answer", "inputs", "limits"]));
    await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_A", CHECKS);
    await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", { ...draft("RUN-0001", 1), basedOn: 1 });
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A")).status).toBe(200);
    // The request names what is erased and can choose nothing else.
    for (const body of [{}, { ...ERASE, erase: "figures" }, { erase: ERASE.erase }, { ...ERASE, version: 1 }, { ...ERASE, keep: "inputs" }, { confirm: true }, null, "figures_of_every_version"]) {
      const answer = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_A", body);
      expect([answer.status, answer.json], JSON.stringify(body)).toEqual([400, { error: "invalid_request" }]);
    }
    // It names the latest version the person was shown. A run with another latest version is left as it is.
    for (const latestVersion of [1, 3]) {
      const answer = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_A", { ...ERASE, latestVersion });
      expect([answer.status, answer.json], `latest version ${latestVersion}`).toEqual([409, { error: "version_conflict" }]);
    }
    for (const id of ["RUN-0002", "RUN-1", v1.recordId, "RPT-0001"])
      expect((await call("POST", `/v1/personal/runs/${id}/erasure`, "Bearer gho_A", ERASE)).json, id).toEqual({ error: "not_found" });
    expect(store.person("github|9001").runs.every(row => row.inputs && row.summary && !row.erasedAt)).toBe(true);

    const erased = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_A", ERASE);
    expect(erased.status).toBe(200);
    expect(RunErasure.parse(erased.json)).toEqual(erased.json);
    expect(erased.json.versions.map((version: Record<string, unknown>) => [version.version, version.recordId, version.inputDigest, version.resultDigest]))
      .toEqual([[1, v1.recordId, v1.inputDigest, v1.resultDigest], [2, v2.recordId, v2.inputDigest, v2.resultDigest]]);
    const rows = store.person("github|9001").runs;
    expect(rows.map(row => [row.id, row.runNumber, row.version, row.inputs, row.summary, row.erasedAt instanceof Date, row.inputDigest, row.resultDigest, row.previousId])).toEqual([
      [v1.recordId, 1, 1, null, null, true, v1.inputDigest, v1.resultDigest, null], [v2.recordId, 1, 2, null, null, true, v2.inputDigest, v2.resultDigest, v1.recordId]]);
    expect(withoutIds(JSON.stringify(store.person("github|9001")))).not.toMatch(/250000|closingCash|runwayMonths|"A-0[1-6]"/);

    // The export that worked a moment ago is refused, and says why. The report stays, as a record that cites a run without figures.
    const blocked = await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A");
    expect([blocked.status, blocked.json, blocked.headers.get("x-content-sha256")]).toEqual([409, { error: "run_erased" }, null]);
    expect(ReportList.parse((await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_A")).json).reports.map(report => [report.version, report.source.erased, report.export]))
      .toEqual([[1, true, { available: false, reason: "run_erased" }], [2, true, { available: false, reason: "run_erased" }]]);
    for (const [method, path, body] of [["POST", "/v1/personal/reports/RPT-0001/versions/2/self-check", CHECKS], ["POST", "/v1/personal/reports", draft("RUN-0001", 1)],
      ["POST", "/v1/personal/reports/RPT-0001/versions", { ...draft("RUN-0001", 2), basedOn: 2 }]] as const)
      expect((await call(method, path, "Bearer gho_A", body)).json, path).toEqual({ error: "run_erased" });
    expect(store.person("github|9001").reportChecks).toHaveLength(1);
    expect(store.person("github|9001").reports).toHaveLength(2);
    // The run is no longer listed or read.
    expect((await call("GET", "/v1/personal/runs", "Bearer gho_A")).json).toEqual({ runs: [] });
    expect((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_A")).json).toEqual({ error: "not_found" });

    // A repeat changes nothing, returns what is left and writes no second event.
    const events = store.audit.length, stored = JSON.stringify(store.person("github|9001"));
    const again = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_A", ERASE);
    expect([again.status, again.json, store.audit.length, JSON.stringify(store.person("github|9001"))]).toEqual([200, erased.json, events, stored]);
    // The number is not given to another run; a new version of the report can cite the new run and be exported again.
    const fresh = await call("POST", "/v1/personal/runs", "Bearer gho_A", save({ ...SIX, "A-01": 300000 }));
    expect([fresh.status, fresh.json.displayId]).toEqual([201, "RUN-0002"]);
    const third = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", { ...draft("RUN-0002", 1), basedOn: 2 });
    expect([third.status, third.json.version, third.json.source.erased]).toEqual([201, 3, false]);
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/3/self-check", "Bearer gho_A", CHECKS)).status).toBe(201);
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/3/export", "Bearer gho_A")).status).toBe(200);
  });

  it("leaves nothing that tells a right guess at the erased figures from a wrong one", () => {
    const state = stateWithRuns(), figures = state.runs.map(row => row.inputs as typeof SIX), requests = state.runs.map(row => row.requestDigest);
    // While the run holds its figures the key is there, and the right figures do match.
    expect(keyedDigest(state.runs[0]!, exampleRunway(figures[0]!).inputDigest)).toBe(state.runs[0]!.inputDigest);
    expect(eraseRun(state, "RUN-0001", { body: ERASE }).status).toBe(200);
    // Everything that stays: the rows, the report rows and the events.
    const kept = JSON.stringify([state.runs, state.reports, state.auditEvents]);
    for (const row of state.runs) expect(keyedDigest(row, "0".repeat(64))).toBeNull();
    for (const inputs of figures) {
      const right = exampleRunway(inputs);
      for (const digest of [right.inputDigest, right.resultDigest, sha(JSON.stringify(inputs))]) expect(kept).not.toContain(digest);
    }
    // The digests themselves stay, as the owner decided.
    for (const digest of requests) expect(kept).toContain(digest);
  });

  it("erases a run once: a repeat keeps the first time, and an erased run gets no new version", () => {
    const state = stateWithRuns(), first = new Date("2026-12-25T10:00:00.000Z"), later = new Date("2026-12-25T11:00:00.000Z");
    expect(eraseRun(state, "RUN-0001", { body: ERASE }, { now: first }).status).toBe(200);
    // A page left open in another tab can still ask for one.
    for (const version of [1, 2]) expect(saveRun(state, { idempotencyKey: key(), body: save({ ...SIX, "A-01": 5 }, { runId: "RUN-0001", version }) }))
      .toEqual({ status: 409, body: { error: "run_erased" } });
    expect(state.runs).toHaveLength(2);
    // A page that shows other versions than there are erases nothing.
    expect(eraseRun(state, "RUN-0001", { body: { ...ERASE, latestVersion: 3 } }, { now: later })).toEqual({ status: 409, body: { error: "version_conflict" } });
    const answer = eraseRun(state, "RUN-0001", { body: ERASE }, { now: later });
    if (answer.status !== 200) throw new Error("expected the erasure");
    expect(answer.body.versions.map(version => [version.version, version.erasedAt])).toEqual([[1, first.toISOString()], [2, first.toISOString()]]);
    expect(state.auditEvents.filter(event => event.kind === "personal_run.erased").map(event => event.payload.version)).toEqual([1, 2]);
    expect(state.runs.map(row => [row.inputs, row.summary, row.digestKey])).toEqual([[null, null, null], [null, null, null]]);
    // The same figures as a new run are a new record with its own number.
    expect(saveRun(state, { idempotencyKey: key(), body: save() })).toMatchObject({ status: 201, body: { displayId: "RUN-0002", version: 1 } });
    // Without a workspace there is no run to name.
    expect(eraseRun({ ...state, workspace: null }, "RUN-0001", { body: ERASE })).toEqual({ status: 404, body: { error: "not_found" } });
  });
});

describe("the owner's own history", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 10, minute));
  it("names what was done, newest first, with no figure, digest, record id or person, and an erasure once", () => {
    const state = stateWithRuns(), report = { ...draft("RUN-0001", 2) };
    state.workspace!.createdAt = at(0); state.runs[0]!.createdAt = at(1); state.runs[1]!.createdAt = at(2);
    expect(createReport(state, { idempotencyKey: key(), body: report }, { now: at(3) }).status).toBe(201);
    expect(selfCheckReport(state, "RPT-0001", "1", { body: CHECKS }, { now: at(4) }).status).toBe(201);
    expect(eraseRun(state, "RUN-0001", { body: ERASE }, { now: at(5) }).status).toBe(200);
    const answer = listActivity(state), run = { displayId: "RUN-0001" }, stored = { displayId: "RPT-0001", version: 1 };
    expect(answer).toEqual({ status: 200, body: { total: 6, events: [
      { kind: "run_erased", at: at(5).toISOString(), ...run, version: 2 }, { kind: "report_self_checked", at: at(4).toISOString(), ...stored },
      { kind: "report_saved", at: at(3).toISOString(), ...stored }, { kind: "run_saved", at: at(2).toISOString(), ...run, version: 2 },
      { kind: "run_saved", at: at(1).toISOString(), ...run, version: 1 }, { kind: "workspace_created", at: at(0).toISOString() }] } });
    expect(PersonalActivity.safeParse(answer.body).success).toBe(true);
    hides(JSON.stringify(answer.body), [state.subject, state.workspace!.id, state.runs[0]!.id, state.runs[0]!.inputDigest, state.reports![0]!.id]);
  });
  it("puts the later of two events of one moment first, and lists the latest up to the limit with the full count", () => {
    const state = stateWithRuns(), now = at(1);
    state.workspace!.createdAt = now;
    for (const row of state.runs) row.createdAt = now;
    expect((listActivity(state).body as PersonalActivity).events.map(event => "version" in event ? event.version : event.kind)).toEqual([2, 1, "workspace_created"]);
    const last = state.runs[1]!;
    for (let version = 3; version <= PERSONAL_ACTIVITY_LIMIT + 5; version++) state.runs.push({ ...last, id: randomUUID(), version, createdAt: at(version) });
    const body = listActivity(state).body as PersonalActivity;
    expect([body.total, body.events.length, body.events[0]]).toEqual([PERSONAL_ACTIVITY_LIMIT + 6, PERSONAL_ACTIVITY_LIMIT,
      { kind: "run_saved", at: at(PERSONAL_ACTIVITY_LIMIT + 5).toISOString(), displayId: "RUN-0001", version: PERSONAL_ACTIVITY_LIMIT + 5 }]);
    expect(PersonalActivity.safeParse(body).success).toBe(true);
  });
  it("is each person's own, and not found for someone without a workspace", async () => {
    on();
    const { call } = setup();
    await withRuns(call);
    expect((await call("GET", "/v1/personal/activity", "Bearer gho_B")).json).toEqual({ error: "not_found" });
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_B", { noticeVersion: NOTICE_VERSION })).status).toBe(201);
    const [a, b] = [await call("GET", "/v1/personal/activity", "Bearer gho_A"), await call("GET", "/v1/personal/activity", "Bearer gho_B")];
    expect([a.json.total, b.json.total, b.json.events[0].kind]).toEqual([3, 1, "workspace_created"]);
    expect(a.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("the audit trail", () => {
  it("holds ids, numbers, digests and fixed words only: no figure and no person, for a save, a self-check and an erasure", async () => {
    on();
    const { call, store } = setup();
    const { v2 } = await withRuns(call);
    const made = await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2, ["answer", "inputs", "monthly", "difference", "limits"]));
    await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_A", CHECKS);
    await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_A", { ...draft("RUN-0001", 1), basedOn: 1 });
    await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A");
    await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_A", ERASE);
    const workspaceId = store.person("github|9001").workspace!.id;
    const events = store.audit.filter(event => /^personal_report\.|^personal_run\.erased$/.test(event.kind));
    expect(events.map(event => [event.kind, event.subjectType])).toEqual([["personal_report.saved", "personal_report"], ["personal_report.self_checked", "personal_report"],
      ["personal_report.saved", "personal_report"], ["personal_run.erased", "personal_run"], ["personal_run.erased", "personal_run"]]);
    for (const event of events) {
      expect(event.actorId, event.kind).toBe(workspaceId);
      expect(event.organizationId).toBe(TENANT);
      expect(figureFree(event.payload), JSON.stringify(event.payload)).toBe(true);
      expect(withoutIds(JSON.stringify([event.actorId, event.subjectId, event.payload]))).not.toMatch(/github\||9001|closingCash|runwayMonths|A-0[1-6]|@/);
    }
    expect(events[0]).toMatchObject({ subjectId: made.json.recordId, payload: { workspaceId, reportNumber: 1, version: 1, previousId: null, runRecordId: v2.recordId, runNumber: 1, runVersion: 2,
      runResultDigest: v2.resultDigest, contents: ["answer", "inputs", "monthly", "difference", "limits"], audience: "only_you", dataClass: "synthetic" } });
    expect(Object.keys(events[1]!.payload).sort()).toEqual(["checkId", "checks", "reportNumber", "review", "version", "workspaceId"]);
    expect(Object.keys(events[3]!.payload).sort()).toEqual(["dataClass", "inputDigest", "resultDigest", "runNumber", "version", "workspaceId"]);
    // A refusal and a read write no event.
    const count = store.audit.length;
    await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 1, ["answer", "limits"], { audience: "project" }));
    await call("GET", "/v1/personal/reports", "Bearer gho_A");
    await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_A");
    expect(store.audit.length).toBe(count);
  });

  it("rolls a report, a new version, a self-check and an erasure back when the audit event cannot be written", async () => {
    on();
    const { call, store } = setup();
    await withRuns(call);
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_A", draft("RUN-0001", 2))).status).toBe(201);
    const stored = JSON.stringify(store.person("github|9001")), events = store.audit.length;
    store.control.failAudit = true;
    for (const [method, path, body] of [["POST", "/v1/personal/reports", draft("RUN-0001", 1)], ["POST", "/v1/personal/reports/RPT-0001/versions", { ...draft("RUN-0001", 1), basedOn: 1 }],
      ["POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", CHECKS], ["POST", "/v1/personal/runs/RUN-0001/erasure", ERASE]] as const) {
      const answer = await call(method, path, "Bearer gho_A", body);
      expect([answer.status, answer.json], path).toEqual([503, { error: "personal_store_failed" }]);
      expect(answer.text, path).not.toMatch(/RPT-|recordId|erased/);
      expect([JSON.stringify(store.person("github|9001")), store.audit.length], path).toEqual([stored, events]);
    }
    // Reading writes no event and still works; nothing was checked and nothing erased.
    expect((await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_A")).json.reports.map((report: ReportVersionView) => report.export)).toEqual([{ available: false, reason: "self_check_required" }]);
    expect((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_A")).json.runs).toHaveLength(2);
    store.control.failAudit = false;
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_A", CHECKS)).status).toBe(201);
    expect((await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_A", ERASE)).status).toBe(200);
  });

  it("gives every refusal of this slice its status from the contract", () => {
    const state = stateWithRuns();
    expect(readReport(state, "RPT-0001")).toEqual({ status: 404, body: { error: "not_found" } });
    expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 1, ["answer", "limits"], { audience: "project" }) }))
      .toEqual({ status: REPORT_ERRORS.audience_unavailable, body: { error: "audience_unavailable" } });
    expect(createReport(state, { idempotencyKey: key(), body: draft("RUN-0001", 1) }).status).toBe(201);
    expect(exportReport(state, "RPT-0001", "1")).toEqual({ status: REPORT_ERRORS.self_check_required, body: { error: "self_check_required" } });
    expect(eraseRun(state, "RUN-0001", { body: ERASE }).status).toBe(200);
    expect(exportReport(state, "RPT-0001", "1")).toEqual({ status: PERSONAL_ERRORS.run_erased, body: { error: "run_erased" } });
    // A state without the report tables.
    const { reports: _reports, reportChecks: _checks, ...bare } = state;
    for (const answer of [listReports(bare), readReport(bare, "RPT-0001"), createReport(bare, { idempotencyKey: key(), body: draft("RUN-0001", 1) }),
      saveReportVersion(bare, "RPT-0001", { idempotencyKey: key(), body: {} }), selfCheckReport(bare, "RPT-0001", "1", { body: CHECKS }), exportReport(bare, "RPT-0001", "1")])
      expect(answer).toEqual({ status: 503, body: { error: "personal_workspace_unavailable" } });
  });
});
