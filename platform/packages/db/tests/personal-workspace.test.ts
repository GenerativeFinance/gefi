// #1256 My workspace: the three personal tables and the personal unit of work, against PostgreSQL through the restricted
// application role (gefi_app), so forced row-level security is what answers. Two synthetic identities; no real person,
// no real figure. The storage suites do not read the personal switch (GEFI_PERSONAL_WORKSPACES); the route suite at the end sets it for itself.
//   TEST_PERSONAL_WORKSPACE_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
// The URL must name a superuser: the suite migrates the database and runs scripts/setup-database-roles.sql.
// The last suite in this file covers the two report tables of migration 0061 (stored private report drafts) and erasing a run.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { appendAuditEvent, auditEventHash } from "@gefi/audit-events";
import { memoryRepository, postgresRepository, repositoryRules } from "../src/repository";
import { createMemoryStore } from "../src/index";
import { verifyAuditChains } from "../src/audit-chain";
import { DATABASE_ROLES, RLS_POLICY_NAME } from "../src/row-level-security";
import type { PersonalReportCheckRow, PersonalReportRow, PersonalRunRow, PersonalSessionRow, PersonalState, PersonalWorkspaceRow } from "../src/personal-store";
import { createApp } from "../../../apps/api/src/index";
import { REPORT_EXPORT_LABELS, ReportExport, ReportList, ReportVersionView, RunErasure } from "../../schemas/src/domain/personal-report";

const url = process.env.TEST_PERSONAL_WORKSPACE_DATABASE_URL;
const ORG = "12560000-0000-4000-8000-00000000000a", OTHER = "12560000-0000-4000-8000-00000000000b";
const MEMBER = "12560000-0000-4000-8000-0000000001c1";
/** Two people with no users row and no membership. */
const A = "google|synthetic-person-a", B = "google|synthetic-person-b";
const PERSONAL_TABLES = ["personal_runs", "personal_sessions", "personal_workspaces"];
/** Migration 0061: stored private report drafts and their self-checks. */
const REPORT_TABLES = ["personal_report_checks", "personal_reports"];
/** Every personal table, in the order the catalogue lists them. */
const ALL_PERSONAL_TABLES = [...REPORT_TABLES, ...PERSONAL_TABLES];
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
/** The text without record ids and digests: their random digits can hold any short number, such as a person's account number. */
const withoutIds = (text: string) => text.replace(/\b(?:[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g, "id");
/** None of these values is in the text. A bare number is looked for outside the ids and digests. */
const hides = (text: string, values: string[], label = "") => {
  for (const value of values) expect(/^\d+$/.test(value) ? withoutIds(text) : text, `${label}: ${value}`).not.toContain(value);
};
const SIX = { "A-01": 250000, "A-02": 40000, "A-03": 0.06, "A-04": 0.7, "A-05": 90000, "A-06": 0.01 };
const SUMMARY = { horizonMonths: 24, runwayMonths: 7, firstNegativeMonth: 8, closingCash: -123456.5 };

let admin: ReturnType<typeof postgres>, app: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>;
let unpinnedBeforeRoleScript: string[] = [];
const personal = <T>(subject: string, work: (state: PersonalState) => Promise<T>, options: { tenant?: string; sessionId?: string } = {}) =>
  repo.personal!(options.tenant ?? ORG, { subject, sessionId: options.sessionId }, work);
/** Raw SQL as gefi_app, with exactly the settings given. Always rolled back, so a probe never changes the fixture. */
async function probe<T>(settings: { org?: string; subject?: string }, work: (sql: postgres.TransactionSql) => Promise<T>): Promise<T> {
  let value: T;
  await app.begin(async sql => {
    if (settings.org) await sql`select set_config('gefi.organization_id', ${settings.org}, true)`;
    if (settings.subject) await sql`select set_config('gefi.personal_subject', ${settings.subject}, true)`;
    value = await work(sql);
    throw new Error("probe_rollback");
  }).catch(error => { if ((error as Error).message !== "probe_rollback") throw error; });
  return value!;
}
const code = async (work: () => Promise<unknown>) => {
  try { await work(); return "accepted"; } catch (error) { return (error as { code?: string }).code ?? (error as Error).message; }
};
/** The SQLSTATE of one statement as gefi_app under the given settings. */
const refused = (settings: { org?: string; subject?: string }, work: (sql: postgres.TransactionSql) => Promise<unknown>) =>
  code(() => probe(settings, work));
const counts = (settings: { org?: string; subject?: string }) => probe(settings, async sql => (await sql`select
  (select count(*) from personal_workspaces)::int as workspaces, (select count(*) from personal_runs)::int as runs,
  (select count(*) from personal_sessions)::int as sessions`)[0]);

const workspaceRow = (subject: string, over: Partial<PersonalWorkspaceRow> = {}): PersonalWorkspaceRow =>
  ({ id: randomUUID(), organizationId: ORG, identitySubject: subject, name: "My workspace", noticeVersion: "pilot-notice-1", createdAt: new Date(), ...over });
const runRow = (workspace: PersonalWorkspaceRow, over: Partial<PersonalRunRow> = {}): PersonalRunRow => ({
  id: randomUUID(), organizationId: workspace.organizationId, workspaceId: workspace.id, identitySubject: workspace.identitySubject,
  runNumber: 1, version: 1, previousId: null, engine: "example-runway-1", inputs: { ...SIX }, summary: { ...SUMMARY },
  digestKey: sha(randomUUID()), inputDigest: sha("inputs"), resultDigest: sha("result"), dataClass: "synthetic", noticeVersion: "pilot-notice-1", consentedAt: new Date(),
  requestKeyDigest: sha(randomUUID()), requestDigest: sha("request"), createdAt: new Date(), erasedAt: null, ...over });
const sessionRow = (subject: string, over: Partial<PersonalSessionRow> = {}): PersonalSessionRow => {
  const createdAt = new Date();
  return { id: randomUUID(), organizationId: ORG, identitySubject: subject, signInDigest: sha(randomUUID()), createdAt,
    expiresAt: new Date(createdAt.getTime() + 3_600_000), revokedAt: null, revokedReason: null, ...over };
};
const stored = async (id: string) => JSON.stringify((await admin`select * from personal_runs where id = ${id}`)[0]);

// Fixture written by the first case and read by the others.
let workspaceA: PersonalWorkspaceRow, workspaceB: PersonalWorkspaceRow, runA1: PersonalRunRow, runA2: PersonalRunRow, runB1: PersonalRunRow;
let sessionA: PersonalSessionRow, sessionB: PersonalSessionRow;

describe("personal workspace storage (no database needed)", () => {
  it("keeps the personal tables out of the organisation table map, and the demo store has no personal unit of work", () => {
    const mapped = Object.values(repositoryRules.tables) as string[];
    expect(mapped.filter(table => table.startsWith("personal_"))).toEqual([]);
    expect(Object.keys(repositoryRules.tables).filter(key => /personal/i.test(key))).toEqual([]);
    expect(Object.keys(createMemoryStore()).filter(key => /personal/i.test(key))).toEqual([]);
    // Without a durable store the API has nothing to call and answers 503; nothing is kept in memory.
    expect(memoryRepository(createMemoryStore()).personal).toBeUndefined();
  });

  it("the migration adds no SECURITY DEFINER function, no RESTRICTIVE policy and no grant, and pins every trigger function", () => {
    const migration = readFileSync(fileURLToPath(new URL("../drizzle/0060_personal_workspace.sql", import.meta.url)), "utf8");
    const statements = migration.split("\n").filter(line => !line.trimStart().startsWith("--")).join("\n");
    expect(statements).not.toMatch(/SECURITY\s+DEFINER/i);
    expect(statements).not.toMatch(/RESTRICTIVE/i);
    expect(statements).not.toMatch(/\bGRANT\b|\bBYPASSRLS\b|DISABLE\s+ROW/i);
    const functions = statements.match(/CREATE FUNCTION[^$]*\$\$/g) ?? [];
    expect(functions).toHaveLength(3);
    for (const header of functions) expect(header).toContain("SET search_path = pg_catalog, public, pg_temp");
    for (const table of PERSONAL_TABLES) {
      expect(statements).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      expect(statements.split(`CREATE POLICY "${RLS_POLICY_NAME}" ON "${table}"`)).toHaveLength(2);
    }
    expect(statements.match(/CREATE POLICY/g)).toHaveLength(3);
  });

  it("the report migration does the same: no SECURITY DEFINER, no RESTRICTIVE policy, no grant, pinned trigger functions, one policy per table", () => {
    const migration = readFileSync(fileURLToPath(new URL("../drizzle/0061_personal_reports.sql", import.meta.url)), "utf8");
    const statements = migration.split("\n").filter(line => !line.trimStart().startsWith("--")).join("\n");
    expect(statements).not.toMatch(/SECURITY\s+DEFINER/i);
    expect(statements).not.toMatch(/RESTRICTIVE/i);
    expect(statements).not.toMatch(/\bGRANT\b|\bBYPASSRLS\b|DISABLE\s+ROW/i);
    const functions = statements.match(/CREATE FUNCTION[^$]*\$\$/g) ?? [];
    expect(functions).toHaveLength(2);
    for (const header of functions) expect(header).toContain("SET search_path = pg_catalog, public, pg_temp");
    for (const table of REPORT_TABLES) {
      expect(statements).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      expect(statements).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      expect(statements.split(`CREATE POLICY "${RLS_POLICY_NAME}" ON "${table}"`)).toHaveLength(2);
      expect(statements).toMatch(new RegExp(`CREATE TABLE "${table}" \\([^;]*"organization_id" uuid NOT NULL REFERENCES "public"\\."organizations"\\("id"\\)`));
    }
    expect(statements.match(/CREATE POLICY/g)).toHaveLength(2);
    expect(statements.match(/CREATE TABLE/g)).toHaveLength(2);
    // One audience, and no column that could hold a figure or free text: every text column is an id, a digest or a fixed word.
    expect(statements).toContain(`CHECK ("audience" = 'only_you')`);
    expect(statements).not.toMatch(/"(title|note|name|comment|summary|inputs|figures|body|text)" (text|jsonb|numeric|double)/);
  });
});

describe.skipIf(!url)("personal workspace storage against PostgreSQL as the application role", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    // drizzle's migrator makes this client pass timestamps as text, so the cases give it ISO strings.
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await admin.unsafe("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    // Read before the role script, which would pin any function a migration forgot.
    unpinnedBeforeRoleScript = (await admin<{ name: string }[]>`select p.proname::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'gefi_personal%'
        and not coalesce(p.proconfig @> array['search_path=pg_catalog, public, pg_temp'], false)`).map(row => row.name);
    await admin`insert into organizations(id, name, slug) values (${ORG}, 'Synthetic partition', 'pw-a'), (${OTHER}, 'Synthetic other', 'pw-b')`;
    await admin`insert into users(id, email, display_name, identity_subject) values (${MEMBER}, 'member@example.test', 'Synthetic member', 'github|1256')`;
    await admin`insert into memberships(organization_id, user_id, role) values (${ORG}, ${MEMBER}, 'owner')`;
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await admin.unsafe(`alter role ${DATABASE_ROLES.application} password 'fixture-only'`);
    const restricted = new URL(url!); restricted.username = DATABASE_ROLES.application; restricted.password = "fixture-only";
    repo = postgresRepository(restricted.toString());
    app = postgres(restricted.toString(), { max: 1, onnotice: () => {}, transform: { column: postgres.camel.column } });
  }, 120_000);
  afterAll(async () => { await repo?.close(); await app?.end(); await admin?.end(); });

  it("runs as a role without superuser or BYPASSRLS", async () => {
    expect(await app`select current_user as role, (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as privileged`)
      .toEqual([{ role: "gefi_app", privileged: false }]);
  });

  it("stores each person's workspace, runs and session, and reads them back in a later unit of work", async () => {
    expect(await personal(A, async state => ({ ...state }))).toEqual({ organizationId: ORG, subject: A, workspace: null, workspaceCount: 0,
      runs: [], reports: [], reportChecks: [], sessions: [], browserSession: null, auditEvents: [] });
    workspaceA = workspaceRow(A); runA1 = runRow(workspaceA); sessionA = sessionRow(A);
    await personal(A, async state => { state.workspace = workspaceA; state.runs.push(runA1); state.sessions.push(sessionA); });
    // A changed input is a new row that names the version before it.
    runA2 = runRow(workspaceA, { version: 2, previousId: runA1.id, inputs: { ...SIX, "A-03": 0.08 }, inputDigest: sha("inputs-2") });
    const before = await stored(runA1.id);
    await personal(A, async state => { state.runs.push(runA2); });
    expect(await stored(runA1.id)).toBe(before);
    workspaceB = workspaceRow(B); runB1 = runRow(workspaceB, { inputs: { ...SIX, "A-01": 1 } }); sessionB = sessionRow(B);
    await personal(B, async state => { state.workspace = workspaceB; state.runs.push(runB1); state.sessions.push(sessionB); });

    const fresh = postgresRepository((() => { const u = new URL(url!); u.username = DATABASE_ROLES.application; u.password = "fixture-only"; return u.toString(); })());
    try {
      const seen = await fresh.personal!(ORG, { subject: A, sessionId: sessionA.id }, async state => structuredClone({ ...state }));
      expect(seen.workspace).toEqual(workspaceA);
      expect(seen.runs).toEqual([runA1, runA2]);
      expect(seen.sessions).toEqual([sessionA]);
      expect(seen.workspaceCount).toBe(2);
    } finally { await fresh.close(); }
  });

  it("with no personal subject set, the application role reads no personal row and can write none", async () => {
    // This is every organisation request: the tenant setting alone.
    expect(await counts({ org: ORG })).toEqual({ workspaces: 0, runs: 0, sessions: 0 });
    expect(await counts({})).toEqual({ workspaces: 0, runs: 0, sessions: 0 });
    expect(await counts({ subject: A })).toEqual({ workspaces: 0, runs: 0, sessions: 0 });
    expect(await refused({ org: ORG }, sql => sql`insert into personal_runs ${sql(runRow(workspaceA, { runNumber: 9 }) as never)}`)).toBe("42501");
    expect(await refused({ org: ORG }, sql => sql`insert into personal_sessions ${sql(sessionRow(A))}`)).toBe("42501");
    expect(await refused({ org: ORG }, sql => sql`insert into personal_workspaces ${sql(workspaceRow("google|synthetic-person-z"))}`)).toBe("42501");
    expect(await probe({ org: ORG }, async sql => [
      (await sql`update personal_sessions set revoked_at = now(), revoked_reason = 'signed_out'`).count,
      (await sql`update personal_runs set erased_at = now(), inputs = null, summary = null`).count,
      (await sql`delete from personal_runs`).count, (await sql`delete from personal_sessions`).count, (await sql`delete from personal_workspaces`).count,
    ])).toEqual([0, 0, 0, 0, 0]);
    // The owner setting ends with its transaction: the same pooled connection carries nothing into the next request.
    await app.begin(async sql => {
      await sql`select set_config('gefi.organization_id', ${ORG}, true), set_config('gefi.personal_subject', ${A}, true)`;
      expect((await sql`select count(*)::int as n from personal_runs`)[0]!.n).toBe(2);
    });
    expect((await app`select current_setting('gefi.personal_subject', true) as subject, (select count(*)::int from personal_runs) as runs`)[0])
      .toEqual({ subject: "", runs: 0 });
    expect(await counts({ org: ORG })).toEqual({ workspaces: 0, runs: 0, sessions: 0 });
  });

  it("one person cannot read, list, change, erase or write another person's records", async () => {
    // Through the unit of work: B names A's session and still gets only B's rows and a count.
    const seen = await personal(B, async state => structuredClone({ ...state }), { sessionId: sessionA.id });
    expect(seen.workspace).toEqual(workspaceB);
    expect(seen.runs).toEqual([runB1]);
    expect(seen.sessions).toEqual([]);
    expect(seen.browserSession).toBeNull();
    expect(JSON.stringify(seen)).not.toContain(A);
    for (const id of [workspaceA.id, runA1.id, runA2.id, sessionA.id]) expect(JSON.stringify(seen)).not.toContain(id);
    // B cannot save into A's workspace, under either name.
    await expect(personal(B, async state => { state.runs.push(runRow(workspaceA, { runNumber: 2 })); })).rejects.toThrow("personal_owner_mismatch");
    await expect(personal(B, async state => { state.runs.push(runRow(workspaceB, { runNumber: 2, workspaceId: workspaceA.id })); })).rejects.toThrow("personal_owner_mismatch");
    await expect(personal(B, async state => { state.sessions.push(sessionRow(A)); })).rejects.toThrow("personal_owner_mismatch");
    await expect(personal(B, async state => { state.workspace = workspaceRow(A); })).rejects.toThrow("personal_workspace_immutable");

    // Straight SQL as the application role with B's settings, in both directions.
    for (const [me, mine, theirs, theirSession, theirWorkspace] of [[B, runB1, runA1, sessionA, workspaceA], [A, runA1, runB1, sessionB, workspaceB]] as const) {
      const own = { org: ORG, subject: me };
      expect(await probe(own, async sql => (await sql`select distinct identity_subject from personal_runs`).map(row => row.identitySubject))).toEqual([me]);
      expect(await probe(own, async sql => (await sql`select distinct identity_subject from personal_sessions`).map(row => row.identitySubject))).toEqual([me]);
      expect(await probe(own, async sql => (await sql`select id from personal_runs where id = ${theirs.id}`).length)).toBe(0);
      expect(await probe(own, async sql => (await sql`select id from personal_runs where id = ${mine.id}`).length)).toBe(1);
      expect(await probe(own, async sql => [
        (await sql`update personal_runs set erased_at = now(), inputs = null, summary = null where id = ${theirs.id}`).count,
        (await sql`delete from personal_runs where id = ${theirs.id}`).count,
        (await sql`update personal_sessions set revoked_at = now(), revoked_reason = 'signed_out' where id = ${theirSession.id}`).count,
        (await sql`delete from personal_sessions where id = ${theirSession.id}`).count,
      ])).toEqual([0, 0, 0, 0]);
      // Writing a row that names the other person is refused by the policy; the foreign key refuses a borrowed workspace.
      expect(await refused(own, sql => sql`insert into personal_runs ${sql(runRow(theirWorkspace, { runNumber: 7 }) as never)}`)).toBe("42501");
      expect(await refused(own, sql => sql`insert into personal_runs ${sql(runRow(theirWorkspace, { runNumber: 7, identitySubject: me }) as never)}`)).toBe("23503");
      expect(await refused(own, sql => sql`insert into personal_sessions ${sql(sessionRow(theirs.identitySubject))}`)).toBe("42501");
      expect(await refused(own, sql => sql`insert into personal_workspaces ${sql(workspaceRow(theirs.identitySubject, { id: randomUUID() }))}`)).toBe("42501");
    }
    // Nothing above changed a row.
    expect((await admin`select count(*)::int as n from personal_runs where erased_at is not null`)[0]!.n).toBe(0);
    expect((await admin`select count(*)::int as n from personal_sessions where revoked_at is not null`)[0]!.n).toBe(0);
    expect((await admin`select count(*)::int as n from personal_runs`)[0]!.n).toBe(3);
  });

  it("another organisation's setting sees nothing, with or without the same person", async () => {
    expect(await counts({ org: OTHER })).toEqual({ workspaces: 0, runs: 0, sessions: 0 });
    expect(await counts({ org: OTHER, subject: A })).toEqual({ workspaces: 0, runs: 0, sessions: 0 });
    expect(await personal(A, async state => ({ ...state }), { tenant: OTHER, sessionId: sessionA.id })).toEqual({ organizationId: OTHER, subject: A,
      workspace: null, workspaceCount: 0, runs: [], reports: [], reportChecks: [], sessions: [], browserSession: null, auditEvents: [] });
    // A row cannot be written into another partition from this one.
    expect(await refused({ org: OTHER, subject: A }, sql => sql`insert into personal_runs ${sql(runRow(workspaceA, { runNumber: 8 }) as never)}`)).toBe("42501");
    await expect(personal(A, async state => { state.workspace = workspaceRow(A); }, { tenant: OTHER })).rejects.toThrow("personal_owner_mismatch");
    await expect(repo.personal!(randomUUID(), { subject: A }, async () => 1)).rejects.toThrow("tenant_not_provisioned");
    await expect(repo.personal!(null, { subject: A }, async () => 1)).rejects.toThrow("tenant_required");
    for (const subject of ["", "no-issuer", "Google|x", `google|${"x".repeat(300)}`, undefined as unknown as string])
      await expect(repo.personal!(ORG, { subject }, async () => 1)).rejects.toThrow("personal_subject_required");
  });

  it("an ordinary organisation unit of work holds no personal row, for any of its three forms", async () => {
    const needles = [A, B, "synthetic-person", workspaceA.id, workspaceB.id, runA1.id, runA2.id, runB1.id, sessionA.id, sessionB.id, sha("inputs"), "personal"];
    // A personal request has just run on the same pool.
    await personal(A, async () => {});
    for (const unit of [repo.transaction, repo.administer!, repo.administerMembers!] as (typeof repo.transaction)[]) {
      const state = await unit(ORG, async loaded => structuredClone(loaded));
      expect(state.organizations.map(row => row.id)).toEqual([ORG]);
      expect(Object.keys(state).filter(key => /personal/i.test(key))).toEqual([]);
      const text = JSON.stringify(state);
      for (const needle of needles) expect(text.includes(needle), needle).toBe(false);
    }
  });

  it("refuses every rewrite or deletion of a saved run; only erasing its figures once is allowed", async () => {
    const own = { org: ORG, subject: A };
    for (const change of ["summary = '{}'::jsonb", `inputs = '{"A-01":1,"A-02":1,"A-03":0,"A-04":0,"A-05":1,"A-06":0}'::jsonb`, "version = 5", "result_digest = repeat('f', 64)",
      "created_at = now()", "data_class = 'synthetic', run_number = 3", "erased_at = now()", "inputs = null, summary = null", "digest_key = null", "digest_key = repeat('a', 64)", "erased_at = now(), inputs = null, summary = null", "identity_subject = 'google|synthetic-person-b'"])
      expect(await refused(own, sql => sql.unsafe(`update personal_runs set ${change} where id = '${runA1.id}'`)), change).toBe("23514");
    expect(await refused(own, sql => sql`delete from personal_runs where id = ${runA1.id}`)).toBe("23514");
    // The superuser is refused by the same trigger.
    await expect(admin`delete from personal_runs where id = ${runA1.id}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`update personal_runs set summary = '{}'::jsonb where id = ${runA1.id}`).rejects.toMatchObject({ code: "23514" });
    // The one transition, tried inside a probe that rolls back: figures gone, ids and digests kept, and no second change.
    expect(await probe(own, async sql => {
      const erased = await sql`update personal_runs set erased_at = now(), inputs = null, summary = null, digest_key = null where id = ${runA1.id}
        returning inputs, summary, digest_key, result_digest, run_number, version`;
      await sql`savepoint erased`;
      const again = await code(() => sql`update personal_runs set erased_at = now() where id = ${runA1.id}`);
      await sql`rollback to savepoint erased`;
      const restore = await code(() => sql`update personal_runs set erased_at = null, inputs = '{}'::jsonb, summary = '{}'::jsonb where id = ${runA1.id}`);
      return { erased: erased[0], again, restore };
    })).toEqual({ erased: { inputs: null, summary: null, digestKey: null, resultDigest: runA1.resultDigest, runNumber: 1, version: 1 }, again: "23514", restore: "23514" });
    // The unit of work writes no change to a stored run and drops none. The one exception is erasing a whole run (the last
    // suite in this file): this run has a second version that keeps its figures, so erasing version 1 alone is refused.
    await expect(personal(A, async state => { state.runs[0]!.summary = { closingCash: 0 }; })).rejects.toThrow("personal_run_append_only");
    await expect(personal(A, async state => { state.runs[0]!.erasedAt = new Date(); state.runs[0]!.inputs = null; state.runs[0]!.summary = null; }))
      .rejects.toThrow("personal_run_append_only");
    await expect(personal(A, async state => { state.runs.pop(); })).rejects.toThrow("personal_deletion_not_supported");
    await expect(personal(A, async state => { state.workspace = null; })).rejects.toThrow("personal_workspace_immutable");
    await expect(personal(A, async state => { state.workspace!.noticeVersion = "pilot-notice-2"; })).rejects.toThrow("personal_workspace_immutable");
    expect(await stored(runA1.id)).toContain(`"version":1`);
    expect((await admin`select count(*)::int as n from personal_runs where erased_at is not null or inputs is null`)[0]!.n).toBe(0);
  });

  it("refuses anything but a synthetic six-number run of the example engine, and every duplicate", async () => {
    const own = { org: ORG, subject: A };
    const insert = (over: Partial<PersonalRunRow>) => refused(own, sql => sql`insert into personal_runs ${sql(runRow(workspaceA, { runNumber: 2, ...over }) as never)}`);
    expect(await insert({})).toBe("accepted"); // the probe rolls back
    for (const dataClass of ["real", "confidential", "Synthetic", ""]) expect(await insert({ dataClass }), dataClass).toBe("23514");
    expect(await insert({ dataClass: null as never })).toBe("23502");
    expect(await insert({ engine: "gf-m38" })).toBe("23514");
    expect(await insert({ noticeVersion: null as never })).toBe("23502");
    expect(await insert({ noticeVersion: "A note typed by a person" })).toBe("23514");
    expect(await insert({ consentedAt: null as never })).toBe("23502");
    expect(await insert({ inputs: { ...SIX, note: "free text" } as never })).toBe("23514");
    expect(await insert({ inputs: { ...SIX, "A-07": 1 } })).toBe("23514");
    expect(await insert({ inputs: { ...SIX, "A-02": "40000" } as never })).toBe("23514");
    expect(await insert({ inputs: { "A-01": 1 } })).toBe("23514");
    expect(await insert({ inputs: null })).toBe("23514");
    expect(await insert({ summary: null })).toBe("23514");
    expect(await insert({ summary: ["text"] as never })).toBe("23514");
    // The summary is the engine's flat answer: no note, no name, no nested value, nothing long. Inputs stay in the example's range.
    expect(await insert({ summary: { ...SUMMARY, firstNegativeLabel: "Aug 2027", closingLabel: "Dec 2028", reconciles: true, runwayMonths: null } })).toBe("accepted");
    expect(await insert({ summary: { ...SUMMARY, note: "Acme treasury, real figures" } })).toBe("23514");
    expect(await insert({ summary: { ...SUMMARY, closingLabel: "member@example.test" } })).toBe("23514");
    expect(await insert({ summary: { ...SUMMARY, periods: [{ month: 1, cash: 1 }] } })).toBe("23514");
    expect(await insert({ summary: { ...SUMMARY, detail: { text: "x" } } })).toBe("23514");
    expect(await insert({ summary: Object.fromEntries(Array.from({ length: 200 }, (_, index) => [`k${index}`, index])) })).toBe("23514");
    expect(await insert({ inputs: { ...SIX, "A-01": 1e12 } })).toBe("accepted");
    expect(await insert({ inputs: { ...SIX, "A-01": 1e13 } })).toBe("23514");
    expect(await insert({ inputs: { ...SIX, "A-03": -1.5 } })).toBe("23514");
    expect(await insert({ erasedAt: new Date(), inputs: null, summary: null })).toBe("23514");
    expect(await insert({ resultDigest: "not-a-digest" })).toBe("23514");
    expect(await insert({ runNumber: 0 })).toBe("23514");
    // Versions: the first has no predecessor, a later one follows the version before it in the same run.
    expect(await insert({ version: 2 })).toBe("23514");
    expect(await insert({ version: 1, previousId: runA1.id })).toBe("23514");
    expect(await insert({ runNumber: 2, version: 2, previousId: runA1.id })).toBe("23514");
    expect(await insert({ runNumber: 1, version: 4, previousId: runA2.id })).toBe("23514");
    expect(await insert({ runNumber: 1, version: 3, previousId: runA1.id })).toBe("23514");
    expect(await insert({ runNumber: 1, version: 3, previousId: runA2.id })).toBe("accepted");
    // Duplicates.
    expect(await insert({ runNumber: 1, version: 2, previousId: runA1.id })).toBe("23505");
    expect(await insert({ runNumber: 1, version: 1 })).toBe("23505");
    expect(await insert({ requestKeyDigest: runA1.requestKeyDigest })).toBe("23505");
    expect(await insert({ id: runA1.id })).toBe("23505");
    expect(await refused(own, sql => sql`insert into personal_workspaces ${sql(workspaceRow(A))}`)).toBe("23505");
    expect(await refused(own, sql => sql`insert into personal_workspaces ${sql(workspaceRow("google|synthetic-person-q", { name: "Acme treasury" }))}`)).toBe("42501");
    expect(await refused({ org: ORG, subject: "google|synthetic-person-q" }, sql => sql`insert into personal_workspaces ${sql(workspaceRow("google|synthetic-person-q", { name: "Acme treasury" }))}`)).toBe("23514");
    // The unit of work reports the backstop constraints by name and stores nothing.
    await expect(personal(A, async state => { state.runs.push(runRow(workspaceA, { version: 2, previousId: runA1.id })); })).rejects.toThrow("personal_run_version_exists");
    await expect(personal(A, async state => { state.runs.push(runRow(workspaceA, { runNumber: 2, requestKeyDigest: runA2.requestKeyDigest })); })).rejects.toThrow("personal_run_request_exists");
    await expect(personal(A, async state => { state.runs.push(runRow(workspaceA, { runNumber: 2, dataClass: "real" })); })).rejects.toMatchObject({ code: "23514" });
    expect((await admin`select count(*)::int as n from personal_runs`)[0]!.n).toBe(3);
  });

  it("a workspace row never changes and is never deleted", async () => {
    const own = { org: ORG, subject: A };
    expect(await refused(own, sql => sql`update personal_workspaces set notice_version = 'pilot-notice-2' where id = ${workspaceA.id}`)).toBe("23514");
    expect(await refused(own, sql => sql`delete from personal_workspaces where id = ${workspaceA.id}`)).toBe("23514");
    await expect(admin`delete from personal_workspaces where id = ${workspaceA.id}`).rejects.toMatchObject({ code: "23514" });
    // Two first visits at once give one workspace: the second waits for the lock and finds the first.
    const C = "google|synthetic-person-c";
    const created = await Promise.all([1, 2, 3].map(() => personal(C, async state => {
      if (state.workspace) return false;
      state.workspace = workspaceRow(C); return true;
    })));
    expect(created.filter(Boolean)).toHaveLength(1);
    expect((await admin`select count(*)::int as n from personal_workspaces where identity_subject = ${C}`)[0]!.n).toBe(1);
  });

  it("a session is revoked once by its owner, never edited and never deleted", async () => {
    const own = { org: ORG, subject: A };
    expect(await refused(own, sql => sql`delete from personal_sessions where id = ${sessionA.id}`)).toBe("23514");
    expect(await refused(own, sql => sql`update personal_sessions set expires_at = expires_at - interval '1 minute' where id = ${sessionA.id}`)).toBe("23514");
    expect(await refused(own, sql => sql`update personal_sessions set sign_in_digest = repeat('e', 64) where id = ${sessionA.id}`)).toBe("23514");
    expect(await refused(own, sql => sql`insert into personal_sessions ${sql(sessionRow(A, { expiresAt: new Date(Date.now() + 2 * 3_600_000) }))}`)).toBe("23514");
    expect(await refused(own, sql => sql`insert into personal_sessions ${sql(sessionRow(A, { revokedAt: new Date(), revokedReason: "administrator" as never }))}`)).toBe("23514");
    // A sign-in opens one session, for anyone.
    await expect(personal(A, async state => { state.sessions.push(sessionRow(A, { signInDigest: sessionA.signInDigest })); })).rejects.toThrow("personal_sign_in_already_used");
    await expect(personal(B, async state => { state.sessions.push(sessionRow(B, { signInDigest: sessionA.signInDigest })); })).rejects.toThrow("personal_sign_in_already_used");
    // Without the session id, or with someone else's, there is no session to end.
    expect(await personal(A, async state => state.sessions.length)).toBe(0);
    expect(await personal(A, async state => state.sessions.length, { sessionId: sessionB.id })).toBe(0);
    expect(await personal(A, async state => state.sessions.length, { sessionId: "not-a-uuid" })).toBe(0);
    await expect(personal(A, async state => { state.sessions[0]!.expiresAt = new Date(Date.now() + 60_000); }, { sessionId: sessionA.id })).rejects.toThrow("personal_session_immutable");
    await expect(personal(A, async state => { state.sessions.length = 0; }, { sessionId: sessionA.id })).rejects.toThrow("personal_deletion_not_supported");
    const at = new Date();
    await personal(A, async state => { state.sessions[0]!.revokedAt = at; state.sessions[0]!.revokedReason = "signed_out"; }, { sessionId: sessionA.id });
    expect(await personal(A, async state => state.sessions, { sessionId: sessionA.id })).toEqual([{ ...sessionA, revokedAt: at, revokedReason: "signed_out" }]);
    await expect(personal(A, async state => { state.sessions[0]!.revokedAt = new Date(); state.sessions[0]!.revokedReason = "replaced"; }, { sessionId: sessionA.id }))
      .rejects.toThrow("personal_session_revocation_conflict");
    expect(await refused(own, sql => sql`update personal_sessions set revoked_at = null, revoked_reason = null where id = ${sessionA.id}`)).toBe("23514");
    expect((await admin`select revoked_at is null as open from personal_sessions where id = ${sessionB.id}`)[0]!.open).toBe(true);
  });

  it("names an organisation browser session only to the identity it belongs to", async () => {
    const id = randomUUID(), createdAt = new Date();
    await admin`insert into browser_sessions(id, organization_id, user_id, identity_subject, sign_in_digest, created_at, expires_at)
      values (${id}, ${ORG}, ${MEMBER}, 'github|1256', ${sha(id)}, ${createdAt.toISOString()}, ${new Date(createdAt.getTime() + 600_000).toISOString()})`;
    const seen = await personal("github|1256", async state => state.browserSession, { sessionId: id });
    expect(seen).toEqual({ id, identitySubject: "github|1256", createdAt, expiresAt: new Date(createdAt.getTime() + 600_000), revokedAt: null, revokedReason: null });
    expect(Object.isFrozen(seen)).toBe(true);
    expect(await personal(A, async state => state.browserSession, { sessionId: id })).toBeNull();
    // The sign-in that opened the organisation session opens no personal session as well: one identity token, one session.
    await expect(personal("github|1256", async state => { state.sessions.push(sessionRow("github|1256", { signInDigest: sha(id) })); }))
      .rejects.toThrow("personal_sign_in_already_used");
    expect(await refused({ org: ORG, subject: "github|1256" }, sql => sql`insert into personal_sessions ${sql(sessionRow("github|1256", { signInDigest: sha(id) }))}`)).toBe("23505");
    expect(await refused({ org: ORG, subject: "github|1256" }, sql => sql`insert into personal_sessions ${sql(sessionRow("github|1256"))}`)).toBe("accepted");
    // A session is opened unrevoked.
    expect(await refused({ org: ORG, subject: "github|1256" }, sql => sql`insert into personal_sessions ${sql(sessionRow("github|1256", { revokedAt: new Date(), revokedReason: "signed_out" }))}`)).toBe("23514");
    expect((await admin`select count(*)::int as n from personal_sessions where identity_subject = 'github|1256'`)[0]!.n).toBe(0);
    expect(await personal("github|1256", async state => state.browserSession, { tenant: OTHER, sessionId: id })).toBeNull();
    // The personal unit of work reads the member's session and changes nothing of the organisation's.
    expect(await personal("github|1256", async state => [state.workspace, state.runs.length])).toEqual([null, 0]);
  });

  it("rolls everything back when the work fails, and appends audit events to the partition's one chain", async () => {
    const D = "google|synthetic-person-d";
    await expect(personal(D, async state => {
      state.workspace = workspaceRow(D);
      state.runs.push(runRow(state.workspace));
      appendAuditEvent(state, { organizationId: ORG, actorId: state.workspace.id, kind: "personal_workspace.created", subjectType: "personal_workspace",
        subjectId: state.workspace.id, payload: { noticeVersion: "pilot-notice-1" } });
      throw new Error("audit_unavailable");
    })).rejects.toThrow("audit_unavailable");
    expect((await admin`select (select count(*) from personal_workspaces where identity_subject = ${D})::int
      + (select count(*) from personal_runs where identity_subject = ${D})::int
      + (select count(*) from audit_events where kind like 'personal_%')::int as n`)[0]!.n).toBe(0);

    // An organisation event, a personal event, an organisation event: one chain, each loaded from the last link only.
    const organisationEvent = () => repo.transaction(ORG, async state => appendAuditEvent(state, { organizationId: ORG, actorId: MEMBER, kind: "fixture.organisation",
      subjectType: "model", subjectId: randomUUID(), payload: {} }).sequence);
    // The organisation's last event is the chain's last link. A personal request gets its sequence and hash, not its content.
    const marker = randomUUID();
    await repo.transaction(ORG, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: MEMBER, kind: "fixture.organisation.private",
      subjectType: "model", subjectId: marker, payload: { marker, amount: 987654321 } }); });
    const link = await personal(D, async state => structuredClone(state.auditEvents));
    expect(link).toHaveLength(1);
    expect(link[0]).toMatchObject({ actorId: null, payload: {}, hash: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(JSON.stringify(link)).not.toMatch(new RegExp(`${marker}|987654321|${MEMBER}|fixture|model`));
    const first = await organisationEvent();
    const workspace = workspaceRow(D), run = runRow(workspace);
    const personalEvent = await personal(D, async state => {
      expect(state.auditEvents).toHaveLength(1);
      state.workspace = workspace; state.runs.push(run);
      return appendAuditEvent(state, { organizationId: ORG, actorId: workspace.id, kind: "personal_run.saved", subjectType: "personal_run", subjectId: run.id,
        payload: { version: 1, noticeVersion: run.noticeVersion, inputDigest: run.inputDigest, resultDigest: run.resultDigest } });
    });
    expect(personalEvent.sequence).toBe(first + 1);
    expect(await organisationEvent()).toBe(first + 2);
    const report = await verifyAuditChains(url!);
    expect(report.ok).toBe(true);
    // The event holds ids and digests only: no figure, no subject.
    const [event] = await admin`select payload::text as payload, actor_id from audit_events where id = ${personalEvent.id}`;
    expect(withoutIds(event!.payload)).not.toMatch(/synthetic-person|250000|A-01/);
    expect(event!.actor_id).toBe(workspace.id);
    // A stored event cannot be rewritten or dropped from the personal unit of work, and none can be written for another partition.
    await expect(personal(D, async state => { state.auditEvents[0]!.kind = "edited"; })).rejects.toThrow("personal_audit_append_only");
    await expect(personal(D, async state => { state.auditEvents.length = 0; })).rejects.toThrow("personal_deletion_not_supported");
    await expect(personal(D, async state => { state.auditEvents.push({ ...state.auditEvents[0]!, id: randomUUID(), organizationId: OTHER }); })).rejects.toThrow("personal_owner_mismatch");
    // A personal request appends personal events only: none an organisation's audit readers are shown, none naming the person.
    const eventsBefore = (await admin`select count(*)::int as n from audit_events`)[0]!.n;
    for (const [kind, subjectType] of [["member.removed", "member"], ["personal_run.saved", "project"], ["organization.created", "personal_run"], ["personal_run.saved", "organization"]] as const)
      await expect(personal(D, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: workspace.id, kind, subjectType, subjectId: run.id, payload: {} }); }),
        `${kind} ${subjectType}`).rejects.toThrow("personal_audit_scope");
    await expect(personal(D, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: workspace.id, kind: "personal_run.saved", subjectType: "personal_run",
      subjectId: run.id, payload: { owner: D } }); })).rejects.toThrow("personal_audit_names_person");
    await expect(personal(D, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: D, kind: "personal_run.saved", subjectType: "personal_run",
      subjectId: run.id, payload: {} }); })).rejects.toThrow("personal_audit_names_person");
    await expect(personal(D, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: workspace.id, kind: "personal_run.saved", subjectType: "personal_run",
      subjectId: run.id, payload: { contact: "person@example.test" } }); })).rejects.toThrow("personal_audit_names_person");
    // Only what the one writer made is stored: a row added by hand, or changed after it was made, does not continue the chain.
    const saved = { organizationId: ORG, actorId: workspace.id, kind: "personal_run.saved", subjectType: "personal_run", subjectId: run.id, payload: { version: 1 } };
    const rehashed = <T extends Parameters<typeof auditEventHash>[0]>(event: T, change: Partial<T>) => { Object.assign(event, change); event.hash = auditEventHash(event); };
    for (const [name, work] of Object.entries<(state: PersonalState) => void>({
      "added by hand": state => { state.auditEvents.push({ ...saved, id: randomUUID(), createdAt: new Date() }); },
      "changed after it was made": state => { Object.assign(appendAuditEvent(state, saved).payload, { version: 2 }); },
      "a gap in the sequence": state => { const event = appendAuditEvent(state, saved); rehashed(event, { sequence: event.sequence + 1 }); },
      "another previous hash": state => { rehashed(appendAuditEvent(state, saved), { previousHash: "0".repeat(64) }); },
      "the second of two": state => { appendAuditEvent(state, saved); appendAuditEvent(state, saved).hash = "f".repeat(64); },
    })) await expect(personal(D, async state => work(state)), name).rejects.toThrow("personal_audit_unchained");
    expect((await admin`select count(*)::int as n from audit_events`)[0]!.n).toBe(eventsBefore);
    // Two events of one request are two links.
    const [one, two] = await personal(D, async state => [appendAuditEvent(state, saved), appendAuditEvent(state, saved)] as const);
    expect([two.sequence, two.previousHash]).toEqual([one.sequence + 1, one.hash]);
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });

  it("the catalogue shows forced row-level security, one permissive policy per table, pinned trigger functions and no new privilege", async () => {
    const tables = await admin`select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'personal_%' order by 1`;
    expect(tables).toEqual(ALL_PERSONAL_TABLES.map(name => ({ name, rls: true, forced: true })));
    const policies = await admin`select tablename::text as table, policyname::text as name, permissive::text, cmd::text, qual, with_check from pg_policies
      where schemaname = 'public' and tablename like 'personal_%' order by 1`;
    expect(policies.map(row => [row.table, row.name, row.permissive, row.cmd])).toEqual(ALL_PERSONAL_TABLES.map(table => [table, RLS_POLICY_NAME, "PERMISSIVE", "ALL"]));
    for (const policy of policies) {
      expect(policy.qual).toContain("gefi.organization_id");
      expect(policy.qual).toContain("gefi.personal_subject");
      expect(policy.with_check).toContain("gefi.organization_id");
      expect(policy.with_check).toMatch(/identity_subject = NULLIF\(current_setting\('gefi\.personal_subject'/);
    }
    for (const policy of policies.filter(row => row.table !== "personal_workspaces"))
      expect(policy.qual).toMatch(/identity_subject = NULLIF\(current_setting\('gefi\.personal_subject'/);
    // No RESTRICTIVE policy on a personal table. The list for the whole schema is pinned in row-level-security.test.ts.
    expect(await admin`select tablename::text as tablename, cmd::text as cmd from pg_policies
      where schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename in ${admin([...ALL_PERSONAL_TABLES])}`).toEqual([]);
    expect(unpinnedBeforeRoleScript).toEqual([]);
    const functions = await admin`select p.proname::text as name, p.prosecdef as definer from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'gefi_personal%' order by 1`;
    expect(functions).toEqual(["gefi_personal_report_check_guard", "gefi_personal_report_guard", "gefi_personal_run_guard", "gefi_personal_session_guard",
      "gefi_personal_workspace_guard"].map(name => ({ name, definer: false })));
    // The application role owns nothing and may not truncate or disable a trigger.
    for (const table of ALL_PERSONAL_TABLES) {
      const [grant] = await admin`select has_table_privilege('gefi_app', ${`public.${table}`}, 'TRUNCATE') as truncate,
        has_table_privilege('gefi_app', ${`public.${table}`}, 'TRIGGER') as trigger, pg_get_userbyid(c.relowner)::text as owner from pg_class c where c.relname = ${table}`;
      expect(grant).toEqual({ truncate: false, trigger: false, owner: DATABASE_ROLES.migration });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// #1256, the routes under /v1/personal (apps/api/src/personal), served through gefi_app against the database the suite
// above migrated. Callers are synthetic: two people with no users row and no membership, one organisation owner, one
// organisation analyst. The personal switch is set here, for this suite only, and restored afterwards.
// Owner's answers of 25 Dec 2026 exercised here (counsel has not reviewed any of them): a workspace is keyed by the
// verified identity and visible to no organisation member (1), capped for the pilot (2), and an organisation member may
// have one that the organisation's admins cannot open (6).
// ---------------------------------------------------------------------------------------------------------------------
const ROUTE_ORG = "12560000-0000-4000-8000-00000000000c";
const OWNER_C = "12560000-0000-4000-8000-0000000003c1", ANALYST_M = "12560000-0000-4000-8000-0000000003c2";
const NOTICE = "pilot-notice-1";
/** The answer to a person without a workspace: an opaque mark of that person beside the refusal. */
const FIRST_VISIT = { error: "not_found", visitor: expect.stringMatching(/^[0-9a-f]{64}$/) };
/** A browser's identity token is three dot-separated parts; these stand for one. */
const OIDC_D = "Bearer pw.person.d", OIDC_M = "Bearer pw.member.m";
const CALLERS: Record<string, { iss: string; sub: string; verified?: boolean }> = {
  "Bearer gho_A": { iss: "https://github.com", sub: "github|125601" },
  "Bearer gho_B": { iss: "https://github.com", sub: "github|125602" },
  "Bearer gho_C": { iss: "https://github.com", sub: "github|125603" },
  "Bearer gho_E": { iss: "https://github.com", sub: "github|125606" },
  "Bearer gho_U": { iss: "https://github.com", sub: "github|125607", verified: false },
  [OIDC_D]: { iss: "https://accounts.google.com", sub: "google|125604" },
  [OIDC_M]: { iss: "https://accounts.google.com", sub: "google|125605" },
};
const routeSecurity = {
  mode: "authenticated" as const, audience: "personal:test", identityEnvironment: "dev",
  // Forged tenant and role claims, as in route-authorization.test.ts: nothing but the verified subject counts.
  verifyIdentity: async (request: Request) => {
    const who = CALLERS[request.headers.get("authorization") ?? ""];
    if (!who) return { active: false };
    const now = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: who.iss, sub: who.sub, aud: "personal:test", iat: now - 1, exp: now + 60,
      email_verified: who.verified !== false, roles: ["owner"], tenant_id: ROUTE_ORG } };
  },
};
const saveBody = (inputs: Record<string, number> = SIX, basedOn?: { runId: string; version: number }) => ({ engine: "example-runway-1", inputs, dataClass: "synthetic",
  noticeVersion: NOTICE, consent: { copies: "six_inputs", destination: "my_workspace" }, ...(basedOn ? { basedOn } : {}) });
const PERSONAL_ROUTES = ["GET /v1/personal/workspace", "POST /v1/personal/workspace", "POST /v1/personal/runs", "GET /v1/personal/runs",
  "GET /v1/personal/runs/:runId", "GET /v1/personal/runs/:runId/versions/:version",
  // Sign-in for a person without a membership (apps/api/src/personal/sessions.ts).
  "POST /v1/personal/sessions", "POST /v1/personal/sessions/current/revocations",
  // Stored private report drafts and erasing a run (apps/api/src/personal/reports.ts).
  "POST /v1/personal/reports", "GET /v1/personal/reports", "GET /v1/personal/reports/:reportId", "POST /v1/personal/reports/:reportId/versions",
  "POST /v1/personal/reports/:reportId/versions/:version/self-check", "GET /v1/personal/reports/:reportId/versions/:version/export",
  "POST /v1/personal/runs/:runId/erasure", "GET /v1/personal/activity"];
/** A browser's identity token for one sign-in, registered with the stub verifier: three parts, the middle one carrying `nonce` and `exp`. Synthetic. */
function browserToken(subject: string, claims: { nonce?: string; exp?: number } = {}) {
  const payload = { sub: subject, nonce: claims.nonce ?? randomUUID(), exp: claims.exp ?? Math.floor(Date.now() / 1000) + 3600 };
  const bearer = `Bearer pw.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
  CALLERS[bearer] = { iss: "https://accounts.google.com", sub: subject };
  return { bearer, ...payload };
}
const PERSONAL_PATHS: [string, string][] = [...PERSONAL_ROUTES.map(route => route.replace(":runId", "RUN-0001").replace(":reportId", "RPT-0001").replace(":version", "1").split(" ") as [string, string]),
  ["GET", "/v1/personal"], ["GET", "/v1/personal/unknown"], ["DELETE", "/v1/personal/runs/RUN-0001"], ["PUT", "/v1/personal/runs/RUN-0001/versions/1"],
  ["POST", "/v1/personal/runs/RUN-0001/erasures"]];

describe.skipIf(!url)("personal routes against PostgreSQL as the application role", () => {
  let sql: ReturnType<typeof postgres>, routeRepo: ReturnType<typeof postgresRepository>, api: ReturnType<typeof createApp>;
  let restrictedUrl: string;
  const SWITCHES = ["GEFI_PERSONAL_WORKSPACES", "GEFI_PERSONAL_WORKSPACE_LIMIT", "GEFI_MODE"] as const;
  const savedEnv: Record<string, string | undefined> = {};
  const reset = () => { delete process.env.GEFI_PERSONAL_WORKSPACE_LIMIT; delete process.env.GEFI_MODE; process.env.GEFI_PERSONAL_WORKSPACES = "synthetic"; };

  beforeAll(async () => {
    for (const name of SWITCHES) savedEnv[name] = process.env[name];
    reset();
    sql = postgres(url!, { max: 2, onnotice: () => {} });
    await sql`insert into organizations(id, name, slug) values (${ROUTE_ORG}, 'Synthetic route partition', 'pw-c')`;
    await sql`insert into users(id, email, display_name, identity_subject) values (${OWNER_C}, 'owner-c@example.test', 'Synthetic owner', 'github|125603'),
      (${ANALYST_M}, 'analyst-m@example.test', 'Synthetic analyst', 'google|125605')`;
    await sql`insert into memberships(organization_id, user_id, role) values (${ROUTE_ORG}, ${OWNER_C}, 'owner'), (${ROUTE_ORG}, ${ANALYST_M}, 'analyst')`;
    const restricted = new URL(url!); restricted.username = DATABASE_ROLES.application; restricted.password = "fixture-only";
    restrictedUrl = restricted.toString();
    routeRepo = postgresRepository(restrictedUrl);
    api = createApp(routeRepo, ROUTE_ORG, routeSecurity);
  }, 120_000);
  afterAll(async () => {
    for (const name of SWITCHES) if (savedEnv[name] === undefined) delete process.env[name]; else process.env[name] = savedEnv[name];
    await routeRepo?.close(); await sql?.end();
  });

  const request = async (app: ReturnType<typeof createApp>, method: string, path: string, authorization?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await app.request(path, { method, headers: { ...(authorization ? { authorization } : {}), "content-type": "application/json",
      ...(method === "GET" ? {} : { "idempotency-key": randomUUID() }), ...headers }, ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }) });
    const text = await response.text();
    let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, json, text, cache: response.headers.get("cache-control") };
  };
  const call = (method: string, path: string, authorization?: string, body?: unknown, headers: Record<string, string> = {}) => request(api, method, path, authorization, body, headers);
  /** One stored version, read by the fixture superuser on this suite's own connection. */
  const storedRow = async (id: string) => JSON.stringify((await sql`select * from personal_runs where id = ${id}`)[0]);
  const rowsOf = async (subject: string) => JSON.stringify(await sql`select * from personal_runs where identity_subject = ${subject} order by run_number, version`);
  const count = async (table: "personal_workspaces" | "personal_runs", subject: string) =>
    (await sql`select count(*)::int as n from ${sql(table)} where identity_subject = ${subject}`)[0]!.n as number;

  // Written by the second case and read by the others.
  let markA: string, workspaceIdA: string, runA: { recordId: string; inputDigest: string; resultDigest: string }, runA2: { recordId: string };
  const secretsOfA = () => [workspaceIdA, runA.recordId, runA2.recordId, runA.inputDigest, runA.resultDigest, "github|125601", "125601", "250000"];

  it("registers exactly the fifteen personal routes, all below the guard", () => {
    const routes = (api as unknown as { routes: { method: string; path: string }[] }).routes;
    expect([...new Set(routes.filter(route => route.method !== "ALL" && route.path.startsWith("/v1/personal")).map(route => `${route.method} ${route.path}`))].sort())
      .toEqual([...PERSONAL_ROUTES].sort());
    // The guard is registered for the whole prefix before any personal handler.
    const first = routes.findIndex(route => route.path.startsWith("/v1/personal"));
    expect(routes[first]).toMatchObject({ method: "ALL", path: "/v1/personal/*" });
  });

  it("answers 401 to an anonymous caller on every personal path, known or not", async () => {
    for (const [method, path] of PERSONAL_PATHS) for (const authorization of [undefined, "Bearer gho_unknown", "Bearer not-a-token"]) {
      const response = await call(method, path, authorization, saveBody());
      expect([response.status, response.json, response.cache], `${method} ${path} ${authorization}`).toEqual([401, { error: "unauthorized" }, "private, no-store"]);
    }
    expect((await sql`select count(*)::int as n from personal_workspaces where organization_id = ${ROUTE_ORG}`)[0]!.n).toBe(0);
  });

  it("A makes a workspace and saves v1; a replay returns it; another body on the key conflicts; v2 follows v1, which SQL shows unchanged", async () => {
    const first = (await call("GET", "/v1/personal/workspace", "Bearer gho_A")).json;
    expect(first).toEqual(FIRST_VISIT);
    markA = first.visitor;
    const made = await call("POST", `/v1/personal/workspace?visitor=${markA}`, "Bearer gho_A", { noticeVersion: NOTICE });
    expect(made.status).toBe(201);
    expect(made.json).toMatchObject({ name: "My workspace", visibility: "only_you", dataClass: "synthetic", noticeVersion: NOTICE });
    workspaceIdA = made.json.workspaceId;
    const again = await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE });
    expect([again.status, again.json]).toEqual([200, made.json]);
    expect(await count("personal_workspaces", "github|125601")).toBe(1);

    const key1 = randomUUID();
    const v1 = await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody(), { "idempotency-key": key1 });
    expect(v1.status).toBe(201);
    expect(v1.json).toMatchObject({ displayId: "RUN-0001", version: 1, previousVersion: null, engine: "example-runway-1", dataClass: "synthetic", inputs: SIX, reproduced: true });
    runA = v1.json;
    // The server's own calculation is what is stored: the database row matches the answer, and nothing names the partition or the person.
    const [row] = await sql`select * from personal_runs where id = ${runA.recordId}`;
    expect(row).toMatchObject({ organization_id: ROUTE_ORG, workspace_id: workspaceIdA, identity_subject: "github|125601", run_number: 1, version: 1, previous_id: null,
      data_class: "synthetic", engine: "example-runway-1", notice_version: NOTICE, inputs: SIX, summary: v1.json.summary, input_digest: runA.inputDigest,
      result_digest: runA.resultDigest, erased_at: null });
    for (const answer of [made, v1]) hides(answer.text, [ROUTE_ORG, "github|", "125601", "@"]);
    const stored1 = await storedRow(runA.recordId);

    const replay = await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody(), { "idempotency-key": key1 });
    expect([replay.status, replay.json]).toEqual([200, v1.json]);
    const conflict = await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody({ ...SIX, "A-01": 1 }), { "idempotency-key": key1 });
    expect([conflict.status, conflict.json]).toEqual([409, { error: "idempotency_conflict" }]);
    expect(await count("personal_runs", "github|125601")).toBe(1);

    const v2 = await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 1 }));
    expect(v2.status).toBe(201);
    expect(v2.json).toMatchObject({ displayId: "RUN-0001", version: 2, previousVersion: 1, reproduced: true });
    expect(v2.json.resultDigest).not.toBe(runA.resultDigest);
    runA2 = v2.json;
    expect((await sql`select previous_id from personal_runs where id = ${runA2.recordId}`)[0]!.previous_id).toBe(runA.recordId);
    expect(await storedRow(runA.recordId)).toBe(stored1);
    // Not the latest version, and inputs equal to the latest version.
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody({ ...SIX, "A-03": 0.09 }, { runId: "RUN-0001", version: 1 }))).json).toEqual({ error: "version_conflict" });
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 2 }))).json).toEqual({ error: "unchanged_inputs" });
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", { ...saveBody(), noticeVersion: "pilot-notice-2" })).json).toEqual({ error: "notice_required" });
    expect(await count("personal_runs", "github|125601")).toBe(2);
    expect(await storedRow(runA.recordId)).toBe(stored1);

    const list = await call("GET", "/v1/personal/runs", "Bearer gho_A");
    expect(list.json.runs.map((run: { displayId: string; version: number }) => [run.displayId, run.version])).toEqual([["RUN-0001", 2]]);
    expect((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_A")).json.runs.map((run: { version: number }) => run.version)).toEqual([1, 2]);
    expect((await call("GET", "/v1/personal/runs/RUN-0001/versions/1", "Bearer gho_A")).json).toEqual(v1.json);
  });

  it("a fresh application instance on a new connection reads the same run", async () => {
    const freshRepo = postgresRepository(restrictedUrl);
    try {
      const fresh = createApp(freshRepo, ROUTE_ORG, routeSecurity);
      const read = await request(fresh, "GET", "/v1/personal/runs/RUN-0001/versions/1", "Bearer gho_A");
      expect([read.status, read.json]).toEqual([200, expect.objectContaining({ recordId: runA.recordId, resultDigest: runA.resultDigest, inputs: SIX, reproduced: true })]);
      expect((await request(fresh, "GET", "/v1/personal/workspace", "Bearer gho_A")).json.workspaceId).toBe(workspaceIdA);
    } finally { await freshRepo.close(); }
  });

  it("B reads, lists and changes nothing of A: every id of A answers the same 404, with or without a workspace of B's own", async () => {
    const before = await rowsOf("github|125601");
    const probe = async (label: string) => {
      const answers = [
        await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_B"), await call("GET", "/v1/personal/runs/RUN-0001/versions/1", "Bearer gho_B"),
        await call("GET", "/v1/personal/runs/RUN-0001/versions/2", "Bearer gho_B"), await call("GET", `/v1/personal/runs/${runA.recordId}`, "Bearer gho_B"),
        await call("GET", `/v1/personal/runs/${runA.recordId}/versions/1`, "Bearer gho_B"), await call("GET", `/v1/personal/runs/${workspaceIdA}`, "Bearer gho_B"),
        await call("POST", "/v1/personal/runs", "Bearer gho_B", saveBody({ ...SIX, "A-01": 7 }, { runId: "RUN-0001", version: 2 })),
        await call("DELETE", "/v1/personal/runs/RUN-0001", "Bearer gho_B"), await call("DELETE", `/v1/personal/runs/${runA.recordId}`, "Bearer gho_B"),
        await call("PUT", "/v1/personal/runs/RUN-0001/versions/1", "Bearer gho_B", saveBody()), await call("POST", "/v1/personal/runs/RUN-0001/erasures", "Bearer gho_B"),
        // Forged headers change nothing.
        await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_B", undefined, { "x-identity-subject": "github|125601", "x-workspace-id": workspaceIdA, "x-organization-id": ROUTE_ORG }),
      ];
      for (const answer of answers) {
        expect([answer.status, answer.json], label).toEqual([404, { error: "not_found" }]);
        hides(answer.text, secretsOfA(), label);
      }
    };
    expect((await call("GET", "/v1/personal/workspace", "Bearer gho_B")).json).toEqual(FIRST_VISIT);
    expect((await call("GET", "/v1/personal/runs", "Bearer gho_B")).json).toEqual({ error: "not_found" });
    await probe("B without a workspace");
    // A page that A left open on a first visit names A, so it makes nothing for B.
    const events = async () => (await sql`select count(*)::int as n from audit_events`)[0]!.n as number, eventsBefore = await events();
    const fromA = await call("POST", `/v1/personal/workspace?visitor=${markA}`, "Bearer gho_B", { noticeVersion: NOTICE });
    expect([fromA.status, fromA.json, await count("personal_workspaces", "github|125602"), await events()]).toEqual([409, { error: "workspace_changed" }, 0, eventsBefore]);
    const made = await call("POST", "/v1/personal/workspace", "Bearer gho_B", { noticeVersion: NOTICE });
    expect(made.status).toBe(201);
    expect(made.json.workspaceId).not.toBe(workspaceIdA);
    expect((await call("GET", "/v1/personal/runs", "Bearer gho_B")).json).toEqual({ runs: [] });
    await probe("B with a workspace");
    expect(await count("personal_runs", "github|125602")).toBe(0);
    // B's first run is B's own RUN-0001 v1, not a version of A's run.
    const own = await call("POST", "/v1/personal/runs", "Bearer gho_B", saveBody({ ...SIX, "A-01": 7 }));
    expect(own.json).toMatchObject({ displayId: "RUN-0001", version: 1, previousVersion: null });
    expect((await sql`select workspace_id, identity_subject from personal_runs where id = ${own.json.recordId}`)[0]).toEqual({ workspace_id: made.json.workspaceId, identity_subject: "github|125602" });
    // And the reverse: A sees nothing of B.
    for (const path of ["/v1/personal/runs", "/v1/personal/runs/RUN-0001", "/v1/personal/workspace"]) {
      const answer = await call("GET", path, "Bearer gho_A");
      for (const secret of [own.json.recordId, made.json.workspaceId, own.json.resultDigest, "125602"]) expect(answer.text).not.toContain(secret);
    }
    expect((await call("GET", `/v1/personal/runs/${own.json.recordId}`, "Bearer gho_A")).json).toEqual({ error: "not_found" });
    expect(await rowsOf("github|125601")).toBe(before);
  });

  it("an organisation owner sees nothing of A: not in the audit feed, the members, the projects, or through the personal routes", async () => {
    // The events exist in the partition's chain, and hold ids and digests only.
    const events = await sql`select kind, subject_type, actor_id, payload::text as payload from audit_events where organization_id = ${ROUTE_ORG} and kind like 'personal_%' order by sequence`;
    expect(events.map(event => event.kind)).toEqual(["personal_workspace.created", "personal_run.saved", "personal_run.saved", "personal_workspace.created", "personal_run.saved"]);
    for (const event of events) expect(withoutIds(`${event.actor_id} ${event.payload}`)).not.toMatch(/github\||125601|125602|250000|A-0[1-6]|closingCash|@/);
    expect(events[1]).toMatchObject({ subject_type: "personal_run", actor_id: workspaceIdA });
    expect((await verifyAuditChains(url!)).ok).toBe(true);

    for (const path of ["/v1/audit", "/v1/members", "/v1/projects", "/v1/auth/me", "/v1/models", "/v1/invitations", "/v1/financial/cash-runs", "/v1/financial/cash-projects"]) {
      const answer = await call("GET", path, "Bearer gho_C");
      expect(answer.status === 503 || answer.status < 500, `${path} returned ${answer.status}`).toBe(true);
      hides(answer.text, [...secretsOfA(), "personal_", "RUN-0001", "My workspace"], path);
    }
    const feed = await call("GET", "/v1/audit", "Bearer gho_C");
    expect(feed.status).toBe(200);
    expect(feed.json.items.filter((event: { kind: string; subjectType: string }) => /personal/.test(event.kind + event.subjectType))).toEqual([]);
    expect((await call("GET", "/v1/members", "Bearer gho_C")).json.items.map((member: { userId: string }) => member.userId).sort()).toEqual([OWNER_C, ANALYST_M].sort());
    // The owner is a person like any other on the personal routes: no workspace of their own yet, and none of A's records.
    expect((await call("GET", "/v1/personal/workspace", "Bearer gho_C")).json).toEqual(FIRST_VISIT);
    for (const path of ["/v1/personal/runs", "/v1/personal/runs/RUN-0001", `/v1/personal/runs/${runA.recordId}`, "/v1/personal/runs/RUN-0001/versions/1"])
      expect((await call("GET", path, "Bearer gho_C", undefined, { "x-role": "owner", "x-organization-id": ROUTE_ORG })).json, path).toEqual({ error: "not_found" });
    // An organisation member may have a workspace of their own; it starts empty and is theirs only.
    const made = await call("POST", "/v1/personal/workspace", "Bearer gho_C", { noticeVersion: NOTICE });
    expect(made.status).toBe(201);
    expect((await call("GET", "/v1/personal/runs", "Bearer gho_C")).json).toEqual({ runs: [] });
    expect((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_C")).json).toEqual({ error: "not_found" });
    // The ordinary unit of work, which serves every organisation route, holds no personal row.
    const organisationState = await routeRepo.transaction(ROUTE_ORG, async state => JSON.stringify(Object.fromEntries(Object.entries(state).filter(([name]) => name !== "auditEvents"))));
    hides(organisationState, secretsOfA());
  });

  it("a person without a membership is refused on the organisation's routes with 403", async () => {
    for (const [method, path] of [["GET", "/v1/models"], ["GET", "/v1/audit"], ["GET", "/v1/members"], ["GET", "/v1/projects"], ["GET", "/v1/auth/me"], ["GET", "/v1/invitations"],
      ["GET", "/v1/financial/cash-runs"], ["GET", "/v1/entitlements"], ["POST", "/v1/models"], ["POST", "/v1/projects"], ["POST", "/v1/browser-sessions"],
      ["GET", "/v1/personalities"], ["GET", "/v1/personal-data/runs"]] as const) for (const authorization of ["Bearer gho_A", "Bearer gho_B"]) {
      const answer = await call(method, path, authorization, { organizationId: ROUTE_ORG, name: "x" });
      expect([answer.status, answer.json], `${method} ${path}`).toEqual([403, { error: "membership_required" }]);
    }
  });

  it("a browser's identity token needs an open session of the same person; a member's organisation session also opens their own workspace", async () => {
    const noSession = await call("GET", "/v1/personal/workspace", OIDC_D);
    expect([noSession.status, noSession.json]).toEqual([401, { error: "session_required" }]);
    expect((await call("POST", "/v1/personal/workspace", OIDC_D, { noticeVersion: NOTICE })).json).toEqual({ error: "session_required" });
    expect(await count("personal_workspaces", "google|125604")).toBe(0);

    // A personal session row, as the sign-in slice (S6) will open it. Opened here through the personal unit of work.
    const open = async (subject: string, over: Partial<PersonalSessionRow> = {}) => {
      const row = { ...sessionRow(subject), organizationId: ROUTE_ORG, ...over };
      await routeRepo.personal!(ROUTE_ORG, { subject }, async state => { state.sessions.push(row); });
      return row;
    };
    const mine = await open("google|125604"), theirs = await open("github|125602");
    for (const id of [theirs.id, randomUUID(), "not-a-session"]) {
      const answer = await call("GET", "/v1/personal/workspace", OIDC_D, undefined, { "x-gefi-session": id });
      expect([answer.status, answer.json], id).toEqual([401, { error: "session_revoked" }]);
    }
    const session = { "x-gefi-session": mine.id };
    expect((await call("GET", "/v1/personal/workspace", OIDC_D, undefined, session)).json).toEqual(FIRST_VISIT);
    expect((await call("POST", "/v1/personal/workspace", OIDC_D, { noticeVersion: NOTICE }, session)).status).toBe(201);
    const saved = await call("POST", "/v1/personal/runs", OIDC_D, saveBody({ ...SIX, "A-01": 41 }), { ...session, "idempotency-key": randomUUID() });
    expect([saved.status, saved.json.displayId]).toEqual([201, "RUN-0001"]);
    // Once revoked, the same session opens nothing.
    await routeRepo.personal!(ROUTE_ORG, { subject: "google|125604", sessionId: mine.id }, async state => {
      state.sessions[0] = { ...state.sessions[0]!, revokedAt: new Date(), revokedReason: "signed_out" };
    });
    expect((await call("GET", "/v1/personal/runs", OIDC_D, undefined, session)).json).toEqual({ error: "session_revoked" });

    // The analyst's organisation browser session: it opens the analyst's own workspace and nobody else's.
    const browserSession = randomUUID(), now = new Date();
    await sql`insert into browser_sessions(id, organization_id, user_id, identity_subject, sign_in_digest, created_at, expires_at)
      values (${browserSession}, ${ROUTE_ORG}, ${ANALYST_M}, 'google|125605', ${sha(randomUUID())}, ${now.toISOString()}, ${new Date(now.getTime() + 600_000).toISOString()})`;
    expect((await call("GET", "/v1/personal/workspace", OIDC_M)).json).toEqual({ error: "session_required" });
    expect((await call("GET", "/v1/personal/workspace", OIDC_D, undefined, { "x-gefi-session": browserSession })).json).toEqual({ error: "session_revoked" });
    const member = { "x-gefi-session": browserSession };
    expect((await call("POST", "/v1/personal/workspace", OIDC_M, { noticeVersion: NOTICE }, member)).status).toBe(201);
    expect((await call("GET", "/v1/personal/runs", OIDC_M, undefined, member)).json).toEqual({ runs: [] });
    expect((await call("GET", "/v1/personal/runs/RUN-0001", OIDC_M, undefined, member)).json).toEqual({ error: "not_found" });
    // The same member still reaches the organisation's routes with that session, and finds nothing personal there.
    const models = await call("GET", "/v1/models", OIDC_M, undefined, member);
    expect(models.status).toBe(200);
    expect(models.text).not.toMatch(/personal_|My workspace/);
  });

  // Slice S6: the session of a person who signs in with a browser and has no membership. Owner's answers of 25 Dec 2026
  // exercised here (counsel has not reviewed any of them): any verified Google account, up to the cap (2); no MFA change (8).
  const SESSIONS = "/v1/personal/sessions", REVOCATIONS = "/v1/personal/sessions/current/revocations";
  const F = "google|125608", G = "google|125609";
  const sessionRowOf = async (id: string) => (await sql`select * from personal_sessions where id = ${id}`)[0];
  const sessionCount = async (subject: string) => (await sql`select count(*)::int as n from personal_sessions where identity_subject = ${subject}`)[0]!.n as number;

  it("a person without a membership opens a personal session with a browser token, and it opens their workspace and nothing of the organisation", async () => {
    const signIn = browserToken(F, { exp: Math.floor(Date.now() / 1000) + 7200 });
    // The organisation's session route refuses this person, which is when the web app turns to the personal one.
    expect((await call("POST", "/v1/browser-sessions", signIn.bearer)).json).toEqual({ error: "membership_required" });
    const opened = await call("POST", SESSIONS, signIn.bearer);
    expect([opened.status, Object.keys(opened.json).sort(), opened.cache]).toEqual([201, ["expiresAt", "id"], "private, no-store"]);
    // At most an hour, even though the token lasts two.
    expect(Date.parse(opened.json.expiresAt)).toBeLessThanOrEqual(Date.now() + 3_600_000);
    expect(Date.parse(opened.json.expiresAt)).toBeGreaterThan(Date.now() + 3_500_000);
    const row = await sessionRowOf(opened.json.id);
    expect(row).toMatchObject({ organization_id: ROUTE_ORG, identity_subject: F, sign_in_digest: sha(signIn.nonce), revoked_at: null, revoked_reason: null });
    // No bearer and no email is stored.
    expect(JSON.stringify(row)).not.toContain(signIn.bearer.split(".")[1]);
    expect(JSON.stringify(row)).not.toContain("@");

    const session = { "x-gefi-session": opened.json.id };
    expect((await call("GET", "/v1/personal/workspace", signIn.bearer)).json).toEqual({ error: "session_required" });
    // Past the guard: this person has no workspace yet, which is what the answer says. (None is made here; the cap case below counts them.)
    expect((await call("GET", "/v1/personal/workspace", signIn.bearer, undefined, session)).json).toEqual(FIRST_VISIT);
    expect((await call("GET", "/v1/personal/runs/RUN-0001", signIn.bearer, undefined, session)).json).toEqual({ error: "not_found" });
    // The person of the case above, who has a workspace and one run, signs in the same way and reads and saves with the session.
    const d = browserToken("google|125604"), ofD = { "x-gefi-session": (await call("POST", SESSIONS, d.bearer)).json.id as string };
    const workspace = await call("GET", "/v1/personal/workspace", d.bearer, undefined, ofD);
    expect([workspace.status, workspace.json.name, workspace.json.visibility]).toEqual([200, "My workspace", "only_you"]);
    expect((await call("POST", "/v1/personal/runs", d.bearer, saveBody({ ...SIX, "A-01": 61 }), ofD)).status).toBe(201);
    expect((await call("GET", "/v1/personal/runs", d.bearer, undefined, ofD)).json.runs).toHaveLength(2);
    // F's session reads none of it.
    expect((await call("GET", "/v1/personal/runs", signIn.bearer, undefined, session)).json).toEqual({ error: "not_found" });
    // The session opens no organisation route, and no organisation request holds it.
    for (const path of ["/v1/auth/me", "/v1/models", "/v1/members"]) expect((await call("GET", path, signIn.bearer, undefined, session)).status, path).not.toBe(200);
    expect((await sql`select count(*)::int as n from users where identity_subject = ${F}`)[0]!.n).toBe(0);
    expect((await sql`select count(*)::int as n from browser_sessions where identity_subject = ${F}`)[0]!.n).toBe(0);
    const organisationState = await routeRepo.transaction(ROUTE_ORG, async state => JSON.stringify(Object.fromEntries(Object.entries(state).filter(([name]) => name !== "auditEvents"))));
    for (const secret of [opened.json.id, row!.sign_in_digest, F]) expect(organisationState).not.toContain(secret);
    const audit = await call("GET", "/v1/audit", "Bearer gho_C");
    expect(audit.status).toBe(200);
    for (const secret of [opened.json.id, row!.sign_in_digest, F]) expect(audit.text).not.toContain(secret);

    // A session never outlives the token; an expired token opens none; a command-line token has no sign-in to bind.
    const exp = Math.floor(Date.now() / 1000) + 90;
    const short = await call("POST", SESSIONS, browserToken(F, { exp }).bearer);
    expect([short.status, Date.parse(short.json.expiresAt)]).toEqual([201, exp * 1000]);
    const before = await sessionCount(F);
    expect([(await call("POST", SESSIONS, browserToken(F, { exp: Math.floor(Date.now() / 1000) - 5 }).bearer)).status]).toEqual([401]);
    const unbound = await call("POST", SESSIONS, "Bearer gho_A");
    expect([unbound.status, unbound.json]).toEqual([400, { error: "identity_token_required" }]);
    expect((await sql`select count(*)::int as n from personal_sessions where identity_subject = 'github|125601'`)[0]!.n).toBe(0);
    expect(await sessionCount(F)).toBe(before);
  });

  it("one sign-in opens one session: a reused nonce answers 409, also after sign-out and after it opened an organisation session", async () => {
    const signIn = browserToken(F);
    const first = await call("POST", SESSIONS, signIn.bearer);
    expect(first.status).toBe(201);
    const before = await sessionCount(F);
    const again = await call("POST", SESSIONS, signIn.bearer);
    expect([again.status, again.json]).toEqual([409, { error: "sign_in_already_used" }]);
    // The same nonce in a token of another person is refused as well: the digest is unique in the table.
    expect((await call("POST", SESSIONS, browserToken(G, { nonce: signIn.nonce }).bearer)).json).toEqual({ error: "sign_in_already_used" });
    expect((await call("POST", REVOCATIONS, signIn.bearer, {}, { "x-gefi-session": first.json.id })).status).toBe(200);
    expect((await call("POST", SESSIONS, signIn.bearer)).status).toBe(409);
    // A sign-in that opened the analyst's organisation session opens no personal one.
    const nonce = randomUUID(), now = new Date();
    await sql`insert into browser_sessions(id, organization_id, user_id, identity_subject, sign_in_digest, created_at, expires_at)
      values (${randomUUID()}, ${ROUTE_ORG}, ${ANALYST_M}, 'google|125605', ${sha(nonce)}, ${now.toISOString()}, ${new Date(now.getTime() + 600_000).toISOString()})`;
    const member = await call("POST", SESSIONS, browserToken("google|125605", { nonce }).bearer);
    expect([member.status, member.json]).toEqual([409, { error: "sign_in_already_used" }]);
    expect([await sessionCount(F), await sessionCount(G), await sessionCount("google|125605")]).toEqual([before, 0, 0]);
  });

  it("two people: neither uses, ends or learns of the other's session; an ended or expired session answers 401", async () => {
    const f = browserToken(F), g = browserToken(G);
    const ofF = (await call("POST", SESSIONS, f.bearer)).json.id as string, ofG = (await call("POST", SESSIONS, g.bearer)).json.id as string;
    expect([typeof ofF, typeof ofG]).toEqual(["string", "string"]);
    const unknown = randomUUID();
    // Another person's session id answers exactly as an id that does not exist, on every personal route.
    for (const [bearer, theirs] of [[f.bearer, ofG], [g.bearer, ofF]] as const) for (const [method, path] of PERSONAL_PATHS) {
      const other = await call(method, path, bearer, saveBody({ ...SIX, "A-01": 62 }), { "x-gefi-session": theirs });
      const none = await call(method, path, bearer, saveBody({ ...SIX, "A-01": 62 }), { "x-gefi-session": unknown });
      expect([other.status, other.json], `${method} ${path}`).toEqual([401, { error: "session_revoked" }]);
      expect(other.text).toBe(none.text);
    }
    // Neither session was ended by the other person's attempts.
    expect([(await sessionRowOf(ofF))!.revoked_at, (await sessionRowOf(ofG))!.revoked_at]).toEqual([null, null]);
    expect((await call("GET", "/v1/personal/workspace", g.bearer, undefined, { "x-gefi-session": ofG })).json).toEqual(FIRST_VISIT);
    // Each still uses their own.
    expect((await call("GET", "/v1/personal/runs/RUN-0001", g.bearer, undefined, { "x-gefi-session": ofG })).json).toEqual({ error: "not_found" });
    expect((await call("GET", "/v1/personal/workspace", f.bearer, undefined, { "x-gefi-session": ofF })).json).toEqual(FIRST_VISIT);

    // F signs out: the session is ended once, with its reason, and opens nothing afterwards. G's stays open.
    const ended = await call("POST", REVOCATIONS, f.bearer, { reason: "signed_out" }, { "x-gefi-session": ofF });
    expect([ended.status, ended.json]).toEqual([200, { revoked: 1 }]);
    const row = await sessionRowOf(ofF);
    expect([row!.revoked_reason, row!.revoked_at === null]).toEqual(["signed_out", false]);
    for (const [method, path] of [["GET", "/v1/personal/workspace"], ["GET", "/v1/personal/runs"], ["POST", REVOCATIONS]] as const)
      expect((await call(method, path, f.bearer, {}, { "x-gefi-session": ofF })).json, path).toEqual({ error: "session_revoked" });
    expect(JSON.stringify(await sessionRowOf(ofF))).toBe(JSON.stringify(row));
    expect((await sessionRowOf(ofG))!.revoked_at).toBeNull();
    // A replaced session records that reason; anything else is recorded as a sign-out.
    const replaced = await call("POST", REVOCATIONS, g.bearer, { reason: "replaced" }, { "x-gefi-session": ofG });
    expect([replaced.status, (await sessionRowOf(ofG))!.revoked_reason]).toEqual([200, "replaced"]);
    const g2 = browserToken(G), ofG2 = (await call("POST", SESSIONS, g2.bearer)).json.id as string;
    expect((await call("POST", REVOCATIONS, g2.bearer, { reason: "administrator" }, { "x-gefi-session": ofG2 })).status).toBe(200);
    expect((await sessionRowOf(ofG2))!.revoked_reason).toBe("signed_out");

    // An expired session that nobody ended.
    const expired = randomUUID(), past = Date.now() - 7_200_000;
    await sql`insert into personal_sessions(id, organization_id, identity_subject, sign_in_digest, created_at, expires_at)
      values (${expired}, ${ROUTE_ORG}, ${F}, ${sha(randomUUID())}, ${new Date(past).toISOString()}, ${new Date(past + 3_600_000).toISOString()})`;
    expect((await call("GET", "/v1/personal/workspace", browserToken(F).bearer, undefined, { "x-gefi-session": expired })).json).toEqual({ error: "session_revoked" });

    // A member's organisation session is not a personal session: this route does not end it.
    const browserSession = randomUUID(), now = new Date(), m = browserToken("google|125605");
    await sql`insert into browser_sessions(id, organization_id, user_id, identity_subject, sign_in_digest, created_at, expires_at)
      values (${browserSession}, ${ROUTE_ORG}, ${ANALYST_M}, 'google|125605', ${sha(randomUUID())}, ${now.toISOString()}, ${new Date(now.getTime() + 600_000).toISOString()})`;
    const notPersonal = await call("POST", REVOCATIONS, m.bearer, {}, { "x-gefi-session": browserSession });
    expect([notPersonal.status, notPersonal.json]).toEqual([400, { error: "personal_session_required" }]);
    expect((await sql`select revoked_at from browser_sessions where id = ${browserSession}`)[0]!.revoked_at).toBeNull();
    // A command-line caller has no session to end.
    expect((await call("POST", REVOCATIONS, "Bearer gho_A")).json).toEqual({ error: "personal_session_required" });
  });

  // Review of slice S6: the ways round the session rules that the cases above do not try.
  it("only the exact create route opens a session without a session id, the caller chooses nothing about it, and no organisation route ends it", async () => {
    const rawToken = (payload: Record<string, unknown>) => {
      const bearer = `Bearer pw.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
      CALLERS[bearer] = { iss: "https://accounts.google.com", sub: F };
      return bearer;
    };
    const exp = Math.floor(Date.now() / 1000) + 3600, before = await sessionCount(F), ofG = await sessionCount(G);
    // Without a session id, a browser token is let through on POST /v1/personal/sessions and on nothing that looks like it.
    const near: [string, string][] = [["POST", `${SESSIONS}/`], ["POST", `${SESSIONS}/current`], ["POST", REVOCATIONS], ["POST", `${SESSIONS}/${randomUUID()}`],
      ["PUT", SESSIONS], ["PATCH", SESSIONS], ["DELETE", SESSIONS], ["GET", SESSIONS], ["HEAD", SESSIONS], ["POST", "/v1/personal/Sessions"], ["POST", "/v1/personal//sessions"]];
    for (const [method, path] of near) {
      const response = await api.request(path, { method, headers: { authorization: browserToken(F).bearer, "content-type": "application/json" },
        ...(method === "GET" || method === "HEAD" ? {} : { body: "{}" }) });
      expect(response.status, `${method} ${path}`).toBe(401);
      if (method !== "HEAD") expect(await response.json(), `${method} ${path}`).toEqual({ error: "session_required" });
    }
    // A session id that names nothing does not turn the create route into a session-less one.
    for (const id of ["", "not-a-session", randomUUID()]) {
      const response = await call("POST", SESSIONS, browserToken(F).bearer, {}, { "x-gefi-session": id });
      expect([response.status, response.json], JSON.stringify(id)).toEqual([401, { error: "session_revoked" }]);
    }
    // A token without a usable nonce or expiry binds no sign-in.
    for (const payload of [{ exp }, { nonce: "", exp }, { nonce: 7, exp }, { nonce: ["n"], exp }, { nonce: randomUUID() }, { nonce: randomUUID(), exp: String(exp) },
      { nonce: randomUUID(), exp: exp + 0.5 }, { nonce: randomUUID(), exp: null }]) {
      const response = await call("POST", SESSIONS, rawToken(payload));
      expect([response.status, response.json], JSON.stringify(payload)).toEqual([400, { error: "identity_token_required" }]);
    }
    expect(await sessionCount(F)).toBe(before);

    // The body chooses nothing: not the owner, the partition, the id, the lifetime or the revocation.
    const chosen = randomUUID(), signIn = browserToken(F, { exp: exp + 86_400 });
    const opened = await call("POST", SESSIONS, signIn.bearer, { id: chosen, subject: G, identitySubject: G, organizationId: OTHER, expiresAt: "2099-01-01T00:00:00.000Z",
      expiresInSeconds: 86_400, signInDigest: sha("chosen"), revokedAt: null, kind: "organization" }, { "x-gefi-subject": G, "x-gefi-organization": OTHER });
    expect(opened.status).toBe(201);
    const row = (await sessionRowOf(opened.json.id))!;
    expect(opened.json.id).not.toBe(chosen);
    expect([row.identity_subject, row.organization_id, row.sign_in_digest]).toEqual([F, ROUTE_ORG, sha(signIn.nonce)]);
    expect(new Date(row.expires_at).getTime() - new Date(row.created_at).getTime()).toBeLessThanOrEqual(3_600_000);
    expect([await sessionCount(G), (await sql`select count(*)::int as n from personal_sessions where organization_id = ${OTHER}`)[0]!.n]).toEqual([ofG, 0]);

    // Two requests with one sign-in at the same moment: one session.
    const twice = browserToken(F), together = await Promise.all([call("POST", SESSIONS, twice.bearer), call("POST", SESSIONS, twice.bearer)]);
    expect(together.map(answer => answer.status).sort()).toEqual([201, 409]);
    expect((await sql`select count(*)::int as n from personal_sessions where sign_in_digest = ${sha(twice.nonce)}`)[0]!.n).toBe(1);

    // The organisation's own revocation routes do not know the personal session and leave it open.
    const session = { "x-gefi-session": opened.json.id as string };
    expect((await call("POST", "/v1/browser-sessions/current/revocations", signIn.bearer, {}, session)).status).toBe(401);
    expect((await call("POST", `/v1/users/${OWNER_C}/browser-sessions/revocations`, "Bearer gho_C")).status).toBe(200);
    expect((await sessionRowOf(opened.json.id))!.revoked_at).toBeNull();
    // Another partition's API, with the same person and the same session id, opens nothing.
    const elsewhere = createApp(routeRepo, OTHER, routeSecurity);
    expect((await request(elsewhere, "GET", "/v1/personal/workspace", signIn.bearer, undefined, session)).json).toEqual({ error: "session_revoked" });
    expect((await request(elsewhere, "POST", REVOCATIONS, signIn.bearer, {}, session)).json).toEqual({ error: "session_revoked" });
    expect((await sessionRowOf(opened.json.id))!.revoked_at).toBeNull();

    // Ending it twice at the same moment ends it once; the id is of no use afterwards, in any letter case.
    const ends = await Promise.all([call("POST", REVOCATIONS, signIn.bearer, {}, session), call("POST", REVOCATIONS, signIn.bearer, {}, session)]);
    expect(ends.map(answer => answer.status).sort()).toEqual([200, 401]);
    const ended = JSON.stringify(await sessionRowOf(opened.json.id));
    for (const id of [session["x-gefi-session"], session["x-gefi-session"].toUpperCase()]) {
      expect((await call("GET", "/v1/personal/workspace", signIn.bearer, undefined, { "x-gefi-session": id })).json).toEqual({ error: "session_revoked" });
      expect((await call("POST", SESSIONS, browserToken(F).bearer, {}, { "x-gefi-session": id })).json).toEqual({ error: "session_revoked" });
    }
    expect(JSON.stringify(await sessionRowOf(opened.json.id))).toBe(ended);
  });

  it("opens no personal session where personal workspaces are not offered, and none in production mode", async () => {
    const before = (await sql`select count(*)::int as n from personal_sessions`)[0]!.n;
    try {
      for (const mode of ["off", "production"] as const) {
        reset();
        if (mode === "off") delete process.env.GEFI_PERSONAL_WORKSPACES; else process.env.GEFI_MODE = "production";
        const signIn = browserToken(F);
        // Without a session id the rule of every /v1 route answers (#1273); with one, the switch does. Either way nothing opens.
        expect((await call("POST", SESSIONS, signIn.bearer)).json, mode).toEqual({ error: "session_required" });
        const answer = await call("POST", SESSIONS, signIn.bearer, {}, { "x-gefi-session": randomUUID() });
        expect([answer.status, answer.json], mode).toEqual([403, { error: "personal_workspace_not_offered" }]);
        expect((await call("POST", SESSIONS, "Bearer gho_A")).json, mode).toEqual({ error: "personal_workspace_not_offered" });
        expect((await call("POST", REVOCATIONS, signIn.bearer, {}, { "x-gefi-session": randomUUID() })).json, mode).toEqual({ error: "personal_workspace_not_offered" });
      }
    } finally { reset(); }
    expect((await sql`select count(*)::int as n from personal_sessions`)[0]!.n).toBe(before);
  });

  it("is off without the switch, refused in production mode, 409 in demo mode, 503 without a personal store, and capped", async () => {
    const before = [await rowsOf("github|125601"), await count("personal_workspaces", "github|125606")];
    try {
      for (const value of [undefined, "1", "real"]) {
        if (value === undefined) delete process.env.GEFI_PERSONAL_WORKSPACES; else process.env.GEFI_PERSONAL_WORKSPACES = value;
        for (const [method, path] of PERSONAL_PATHS) for (const authorization of [undefined, "Bearer gho_A", "Bearer gho_C"]) {
          const answer = await call(method, path, authorization, saveBody({ ...SIX, "A-01": 11 }));
          expect([answer.status, answer.json], `${value} ${method} ${path}`).toEqual([403, { error: "personal_workspace_not_offered" }]);
        }
      }
      // The session rule of every /v1 route comes before the switch (#1273, browser-sessions.test.ts).
      delete process.env.GEFI_PERSONAL_WORKSPACES;
      for (const [method, path] of PERSONAL_PATHS) {
        const answer = await call(method, path, OIDC_D, saveBody({ ...SIX, "A-01": 11 }));
        expect([answer.status, answer.json], `${method} ${path}`).toEqual([401, { error: "session_required" }]);
      }
      reset();
      process.env.GEFI_MODE = "production";
      for (const [method, path] of PERSONAL_PATHS) {
        const answer = await call(method, path, "Bearer gho_A", saveBody({ ...SIX, "A-01": 12 }));
        expect([answer.status, answer.json], `production ${method} ${path}`).toEqual([403, { error: "personal_workspace_not_offered" }]);
      }
      reset();
      const demo = createApp(routeRepo, ROUTE_ORG, { mode: "demo" });
      for (const [method, path] of PERSONAL_PATHS) {
        const answer = await request(demo, method, path, "Bearer gho_A", saveBody({ ...SIX, "A-01": 13 }));
        expect([answer.status, answer.json], `demo ${method} ${path}`).toEqual([409, { error: "authenticated_mode_required" }]);
      }
      const { personal: _personal, ...withoutPersonal } = routeRepo;
      const noStore = createApp(withoutPersonal, ROUTE_ORG, routeSecurity);
      for (const [method, path] of PERSONAL_PATHS) {
        const answer = await request(noStore, method, path, "Bearer gho_A", saveBody({ ...SIX, "A-01": 14 }));
        expect([answer.status, answer.json], `no store ${method} ${path}`).toEqual([503, { error: "personal_workspace_unavailable" }]);
      }
      // The cap: with the limit at the number of workspaces in this partition, one more person is refused; the others keep working.
      const existing = (await sql`select count(*)::int as n from personal_workspaces where organization_id = ${ROUTE_ORG}`)[0]!.n as number;
      expect(existing).toBe(5); // A, B, the owner, the person with a browser token, the analyst
      process.env.GEFI_PERSONAL_WORKSPACE_LIMIT = String(existing);
      const capped = await call("POST", "/v1/personal/workspace", "Bearer gho_E", { noticeVersion: NOTICE });
      expect([capped.status, capped.json]).toEqual([403, { error: "workspace_limit_reached" }]);
      expect((await call("POST", "/v1/personal/workspace", "Bearer gho_A", { noticeVersion: NOTICE })).status).toBe(200);
      expect((await call("GET", "/v1/personal/runs/RUN-0001/versions/2", "Bearer gho_A")).status).toBe(200);
      // A limit above the owner's cap of 25 is read as 25, never more.
      process.env.GEFI_PERSONAL_WORKSPACE_LIMIT = "100000";
      await sql`insert into personal_workspaces ${sql(Array.from({ length: 25 - existing }, (_, n) => ({ id: randomUUID(), organization_id: ROUTE_ORG, identity_subject: `google|99${String(n).padStart(4, "0")}`,
        name: "My workspace", notice_version: NOTICE, created_at: new Date().toISOString() })))}`;
      expect((await sql`select count(*)::int as n from personal_workspaces where organization_id = ${ROUTE_ORG}`)[0]!.n).toBe(25);
      expect((await call("POST", "/v1/personal/workspace", "Bearer gho_E", { noticeVersion: NOTICE })).json).toEqual({ error: "workspace_limit_reached" });
    } finally { reset(); }
    expect([await rowsOf("github|125601"), await count("personal_workspaces", "github|125606")]).toEqual(before);
  });

  it("at the cap, a person without a workspace gets no session; a person who has one still signs in", async () => {
    // The case above left the partition at the owner's cap of 25 workspaces (answer 2 of 25 Dec 2026; counsel has not reviewed).
    expect((await sql`select count(*)::int as n from personal_workspaces where organization_id = ${ROUTE_ORG}`)[0]!.n).toBe(25);
    const refusedPerson = await call("POST", SESSIONS, browserToken("google|125610").bearer);
    expect([refusedPerson.status, refusedPerson.json]).toEqual([403, { error: "workspace_limit_reached" }]);
    expect(await sessionCount("google|125610")).toBe(0);
    expect((await call("POST", SESSIONS, browserToken("google|125604").bearer)).status).toBe(201);
    // A limit above the cap is read as 25.
    try {
      process.env.GEFI_PERSONAL_WORKSPACE_LIMIT = "100000";
      expect((await call("POST", SESSIONS, browserToken("google|125610").bearer)).json).toEqual({ error: "workspace_limit_reached" });
    } finally { reset(); }
    expect(await sessionCount("google|125610")).toBe(0);
  });

  it("refuses a posted result, free text, another data class and an unverified email, and stores none of them", async () => {
    const before = await count("personal_runs", "github|125601");
    const good = saveBody({ ...SIX, "A-01": 21 });
    for (const body of [{ ...good, summary: { closingCash: 999999999 } }, { ...good, result: { runwayMonths: 99 } }, { ...good, resultDigest: "a".repeat(64) },
      { ...good, note: "our real third-quarter figures" }, { ...good, dataClass: "real" }, { ...good, engine: "gf-m38" }, { ...good, inputs: { ...good.inputs, label: "Acme" } },
      { ...good, inputs: { ...good.inputs, "A-01": "21" } }, { ...good, consent: { copies: "six_inputs" } }]) {
      const answer = await call("POST", "/v1/personal/runs", "Bearer gho_A", body);
      expect([answer.status, answer.json], JSON.stringify(body)).toEqual([400, { error: "invalid_request" }]);
    }
    expect((await call("POST", "/v1/personal/runs", "Bearer gho_A", good, { "idempotency-key": "x" })).json).toEqual({ error: "idempotency_key_required" });
    const large = await call("POST", "/v1/personal/runs", "Bearer gho_A", { ...good, pad: "x".repeat(17 * 1024) });
    expect([large.status, large.json]).toEqual([413, { error: "payload_too_large" }]);
    expect(await count("personal_runs", "github|125601")).toBe(before);
    const unverified = await call("POST", "/v1/personal/workspace", "Bearer gho_U", { noticeVersion: NOTICE });
    expect([unverified.status, unverified.json]).toEqual([403, { error: "verified_email_required" }]);
    expect(await count("personal_workspaces", "github|125607")).toBe(0);
  });

  it("rolls the save back when its audit event cannot be written", async () => {
    const before = [await rowsOf("github|125601"), (await sql`select count(*)::int as n from audit_events where organization_id = ${ROUTE_ORG}`)[0]!.n];
    // A fixture trigger that refuses the event, standing for any failure of the audit write. Removed below.
    await sql.unsafe(`CREATE FUNCTION pw_fixture_refuse_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.kind = 'personal_run.saved' THEN RAISE EXCEPTION 'fixture: audit write refused'; END IF; RETURN NEW; END; $$;
      CREATE TRIGGER pw_fixture_refuse_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION pw_fixture_refuse_audit()`);
    try {
      const failed = await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody({ ...SIX, "A-01": 31 }));
      expect([failed.status, failed.json]).toEqual([503, { error: "personal_store_failed" }]);
      expect(failed.text).not.toMatch(/RUN-|recordId/);
      const version = await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody({ ...SIX, "A-01": 32 }, { runId: "RUN-0001", version: 2 }));
      expect(version.status).toBe(503);
      expect([await rowsOf("github|125601"), (await sql`select count(*)::int as n from audit_events where organization_id = ${ROUTE_ORG}`)[0]!.n]).toEqual(before);
      // Reading writes no event and still works.
      expect((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_A")).json.runs).toHaveLength(2);
    } finally {
      await sql.unsafe("DROP TRIGGER pw_fixture_refuse_audit ON audit_events; DROP FUNCTION pw_fixture_refuse_audit()");
    }
    // With the audit write working again the same request is saved, as RUN-0002.
    const saved = await call("POST", "/v1/personal/runs", "Bearer gho_A", saveBody({ ...SIX, "A-01": 31 }));
    expect([saved.status, saved.json.displayId, saved.json.version]).toEqual([201, "RUN-0002", 1]);
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });

  // Last on purpose: it stores nothing, so it does not disturb the cases above (the cap case fills the partition).
  it("a personal request whose body is still arriving holds no lock: an organisation write goes through meanwhile", async () => {
    const before = await rowsOf("github|125601"), encode = (text: string) => new TextEncoder().encode(text);
    let finish!: () => void;
    const slow = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(encode('{"engine":'));
      finish = () => { controller.enqueue(encode("not json")); controller.close(); };
    } });
    const pending = api.request("/v1/personal/runs", { method: "POST", body: slow, duplex: "half",
      headers: { authorization: "Bearer gho_A", "content-type": "application/json", "idempotency-key": randomUUID() } } as RequestInit);
    await new Promise(resolve => setTimeout(resolve, 150));
    // The ordinary unit of work takes the partition's lock. It must not wait for the caller above to finish sending.
    const organisation = await Promise.race([
      routeRepo.transaction(ROUTE_ORG, async () => "written"),
      new Promise<string>(resolve => setTimeout(() => resolve("blocked by the personal request"), 5_000)),
    ]);
    expect(organisation).toBe("written");
    finish();
    const answer = await pending;
    expect([answer.status, await answer.json(), answer.headers.get("cache-control")]).toEqual([400, { error: "invalid_request" }, "private, no-store"]);
    // A body with no declared length that never ends is dropped at 16 KiB.
    const endless = await api.request("/v1/personal/runs", { method: "POST", duplex: "half",
      body: new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(encode("x".repeat(4096))); } }),
      headers: { authorization: "Bearer gho_A", "content-type": "application/json", "idempotency-key": randomUUID() } } as RequestInit);
    expect([endless.status, await endless.json()]).toEqual([413, { error: "payload_too_large" }]);
    expect(await rowsOf("github|125601")).toBe(before);
  }, 30_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// #1256, stored private report drafts and erasing a run (migration 0061, apps/api/src/personal/reports.ts), through
// gefi_app against the database the first suite migrated. This suite has its own partition and its own synthetic
// people, because the route suite above leaves its partition at the cap.
// Owner's answers of 25 Dec 2026 exercised here (counsel has not reviewed any of them): reports are stored for "Only
// you" only (4); a person may erase a saved run, with the figures removed and the ids and digests kept (5); a report
// for a project audience stays unavailable (7).
// ---------------------------------------------------------------------------------------------------------------------
const REPORT_ORG = "12560000-0000-4000-8000-00000000000d", REPORT_OTHER = "12560000-0000-4000-8000-00000000000e";
const OWNER_R = "12560000-0000-4000-8000-0000000004c1";
/** The storage cases: two people with no users row and no membership. */
const RA = "google|synthetic-report-a", RB = "google|synthetic-report-b";
const FOUR_CHECKS = ["source", "figures", "synthetic", "unreviewed"];
const reportRow = (workspace: PersonalWorkspaceRow, run: PersonalRunRow, over: Partial<PersonalReportRow> = {}): PersonalReportRow => ({
  id: randomUUID(), organizationId: workspace.organizationId, workspaceId: workspace.id, identitySubject: workspace.identitySubject,
  reportNumber: 1, version: 1, previousId: null, runId: run.id, runNumber: run.runNumber, runVersion: run.version, runResultDigest: run.resultDigest,
  contents: ["answer", "limits"], audience: "only_you", requestKeyDigest: sha(randomUUID()), requestDigest: sha("report-request"), createdAt: new Date(), ...over });
const checkRow = (report: PersonalReportRow, over: Partial<PersonalReportCheckRow> = {}): PersonalReportCheckRow => ({
  id: randomUUID(), organizationId: report.organizationId, identitySubject: report.identitySubject, reportId: report.id, checks: [...FOUR_CHECKS], createdAt: new Date(), ...over });

describe.skipIf(!url)("stored private reports and erasing a run against PostgreSQL as the application role", () => {
  let api: ReturnType<typeof createApp>, restrictedUrl: string;
  const SWITCHES = ["GEFI_PERSONAL_WORKSPACES", "GEFI_PERSONAL_WORKSPACE_LIMIT", "GEFI_MODE"] as const;
  const savedEnv: Record<string, string | undefined> = {};
  const reset = () => { delete process.env.GEFI_PERSONAL_WORKSPACE_LIMIT; delete process.env.GEFI_MODE; process.env.GEFI_PERSONAL_WORKSPACES = "synthetic"; };

  beforeAll(async () => {
    for (const name of SWITCHES) savedEnv[name] = process.env[name];
    reset();
    // The first suite closed its connections. The helpers at the top of the file (probe, refused, code) use these.
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await admin`insert into organizations(id, name, slug) values (${REPORT_ORG}, 'Synthetic report partition', 'pw-d'), (${REPORT_OTHER}, 'Synthetic report other', 'pw-e')`;
    await admin`insert into users(id, email, display_name, identity_subject) values (${OWNER_R}, 'owner-r@example.test', 'Synthetic owner', 'github|125623')`;
    await admin`insert into memberships(organization_id, user_id, role) values (${REPORT_ORG}, ${OWNER_R}, 'owner')`;
    const restricted = new URL(url!); restricted.username = DATABASE_ROLES.application; restricted.password = "fixture-only";
    restrictedUrl = restricted.toString();
    repo = postgresRepository(restrictedUrl);
    app = postgres(restrictedUrl, { max: 1, onnotice: () => {}, transform: { column: postgres.camel.column } });
    // P and Q have no users row and no membership; R is the owner of the organisation this partition belongs to.
    Object.assign(CALLERS, { "Bearer gho_P": { iss: "https://github.com", sub: "github|125621" }, "Bearer gho_Q": { iss: "https://github.com", sub: "github|125622" },
      "Bearer gho_R": { iss: "https://github.com", sub: "github|125623" } });
    api = createApp(repo, REPORT_ORG, routeSecurity);
  }, 120_000);
  afterAll(async () => {
    for (const name of SWITCHES) if (savedEnv[name] === undefined) delete process.env[name]; else process.env[name] = savedEnv[name];
    await repo?.close(); await app?.end(); await admin?.end();
  });

  const mine = <T>(subject: string, work: (state: PersonalState) => Promise<T>, tenant = REPORT_ORG) => repo.personal!(tenant, { subject }, work);
  const reportCounts = (settings: { org?: string; subject?: string }) => probe(settings, async sql => (await sql`select
    (select count(*) from personal_reports)::int as reports, (select count(*) from personal_report_checks)::int as checks`)[0]);
  const storedReport = async (id: string) => JSON.stringify((await admin`select * from personal_reports where id = ${id}`)[0]);

  // ---------- Storage: the two tables and the unit of work ----------
  let spaceA: PersonalWorkspaceRow, spaceB: PersonalWorkspaceRow, firstA: PersonalRunRow, secondA: PersonalRunRow, firstB: PersonalRunRow;
  let reportA1: PersonalReportRow, reportA2: PersonalReportRow, reportB1: PersonalReportRow, checkA1: PersonalReportCheckRow;

  it("stores a report version and its self-check for their owner, and reads them back in a later unit of work", async () => {
    expect(await mine(RA, async state => [state.reports, state.reportChecks])).toEqual([[], []]);
    spaceA = workspaceRow(RA, { organizationId: REPORT_ORG }); firstA = runRow(spaceA);
    secondA = runRow(spaceA, { version: 2, previousId: firstA.id, inputs: { ...SIX, "A-03": 0.08 }, inputDigest: sha("inputs-2"), resultDigest: sha("result-2") });
    await mine(RA, async state => { state.workspace = spaceA; state.runs.push(firstA, secondA); });
    // A report and its self-check may be written in one unit of work; the report is inserted first.
    reportA1 = reportRow(spaceA, firstA); checkA1 = checkRow(reportA1);
    await mine(RA, async state => { state.reportChecks!.push(checkA1); state.reports!.push(reportA1); });
    // A changed report is a new row that names the version before it; the stored version is not touched.
    const before = await storedReport(reportA1.id);
    reportA2 = reportRow(spaceA, secondA, { version: 2, previousId: reportA1.id, contents: ["answer", "inputs", "monthly", "difference", "limits"] });
    await mine(RA, async state => { state.reports!.push(reportA2); });
    expect(await storedReport(reportA1.id)).toBe(before);
    spaceB = workspaceRow(RB, { organizationId: REPORT_ORG }); firstB = runRow(spaceB, { inputs: { ...SIX, "A-01": 1 } });
    reportB1 = reportRow(spaceB, firstB, { contents: ["answer", "inputs", "limits"] });
    await mine(RB, async state => { state.workspace = spaceB; state.runs.push(firstB); state.reports!.push(reportB1); });

    const fresh = postgresRepository(restrictedUrl);
    try {
      const seen = await fresh.personal!(REPORT_ORG, { subject: RA }, async state => structuredClone({ ...state }));
      expect(seen.reports).toEqual([reportA1, reportA2]);
      expect(seen.reportChecks).toEqual([checkA1]);
      expect(seen.runs).toEqual([firstA, secondA]);
    } finally { await fresh.close(); }
    // The parts are a JSON array of fixed words, and the row holds no figure.
    const [row] = await admin`select jsonb_typeof(r.contents) as kind, r.contents::text as contents, r.audience, to_jsonb(r)::text as whole from personal_reports r where r.id = ${reportA2.id}`;
    expect({ ...row }).toMatchObject({ kind: "array", contents: '["answer", "inputs", "monthly", "difference", "limits"]', audience: "only_you" });
    expect(row!.whole).not.toMatch(/closingCash|runwayMonths|A-0[1-6]|inputs"\s*:/);
    expect((await admin`select checks::text as checks from personal_report_checks where id = ${checkA1.id}`)[0]!.checks).toBe('["source", "figures", "synthetic", "unreviewed"]');
  });

  it("with no personal subject set the application role reads no report row and writes none; neither person reads, lists, changes or erases the other's", async () => {
    // Every organisation request has the tenant setting alone.
    for (const settings of [{ org: REPORT_ORG }, {}, { subject: RA }, { org: REPORT_OTHER, subject: RA }])
      expect(await reportCounts(settings), JSON.stringify(settings)).toEqual({ reports: 0, checks: 0 });
    expect(await reportCounts({ org: REPORT_ORG, subject: RA })).toEqual({ reports: 2, checks: 1 });
    expect(await reportCounts({ org: REPORT_ORG, subject: RB })).toEqual({ reports: 1, checks: 0 });
    // Without the owner setting the guard's own lookup, which runs under the same policies, finds no run and no report.
    expect(await refused({ org: REPORT_ORG }, sql => sql`insert into personal_reports ${sql(reportRow(spaceA, firstA, { reportNumber: 9 }) as never)}`)).toBe("23514");
    expect(await refused({ org: REPORT_ORG }, sql => sql`insert into personal_report_checks ${sql(checkRow(reportA2) as never)}`)).toBe("23514");
    expect(await probe({ org: REPORT_ORG }, async sql => [
      (await sql`update personal_reports set audience = 'only_you'`).count, (await sql`delete from personal_reports`).count,
      (await sql`update personal_report_checks set created_at = now()`).count, (await sql`delete from personal_report_checks`).count,
    ])).toEqual([0, 0, 0, 0]);

    // Straight SQL as the application role with one person's settings, in both directions.
    for (const [me, mySpace, myRun, myReport, theirSpace, theirRun, theirReport] of
      [[RB, spaceB, firstB, reportB1, spaceA, firstA, reportA2], [RA, spaceA, firstA, reportA2, spaceB, firstB, reportB1]] as const) {
      const own = { org: REPORT_ORG, subject: me }, them = theirSpace.identitySubject;
      expect(await probe(own, async sql => (await sql`select distinct identity_subject from personal_reports`).map(row => row.identitySubject))).toEqual([me]);
      expect(await probe(own, async sql => (await sql`select id from personal_reports where id = ${theirReport.id}`).length)).toBe(0);
      expect(await probe(own, async sql => (await sql`select id from personal_reports where id = ${myReport.id}`).length)).toBe(1);
      expect(await probe(own, async sql => (await sql`select id from personal_report_checks where identity_subject = ${them}`).length)).toBe(0);
      expect(await probe(own, async sql => [
        (await sql`update personal_reports set audience = 'only_you' where id = ${theirReport.id}`).count,
        (await sql`delete from personal_reports where id = ${theirReport.id}`).count,
        (await sql`update personal_report_checks set created_at = now() where identity_subject = ${them}`).count,
        (await sql`delete from personal_report_checks where identity_subject = ${them}`).count,
      ])).toEqual([0, 0, 0, 0]);
      // The policy refuses a row that names the other person or another partition, even when it cites my own run in my own workspace.
      expect(await refused(own, sql => sql`insert into personal_reports ${sql(reportRow(mySpace, myRun, { reportNumber: 7, identitySubject: them }) as never)}`)).toBe("42501");
      expect(await refused(own, sql => sql`insert into personal_reports ${sql(reportRow(mySpace, myRun, { reportNumber: 7, organizationId: REPORT_OTHER }) as never)}`)).toBe("42501");
      expect(await refused(own, sql => sql`insert into personal_report_checks ${sql(checkRow(myReport, { identitySubject: them }) as never)}`)).toBe("42501");
      // Under my own name I cannot cite the other person's run or use their workspace: the guard does not see their run.
      expect(await refused(own, sql => sql`insert into personal_reports ${sql(reportRow(mySpace, theirRun, { reportNumber: 7 }) as never)}`)).toBe("23514");
      expect(await refused(own, sql => sql`insert into personal_reports ${sql(reportRow(theirSpace, theirRun, { reportNumber: 7, identitySubject: me }) as never)}`)).toBe("23514");
      // And I cannot record a self-check for their report, under either name.
      expect(await refused(own, sql => sql`insert into personal_report_checks ${sql(checkRow(theirReport, { identitySubject: me }) as never)}`)).toBe("23514");
      expect(await refused(own, sql => sql`insert into personal_report_checks ${sql(checkRow(theirReport) as never)}`)).toBe("23514");
    }

    // Through the unit of work: B gets B's rows only, and cannot store against A's records.
    const seen = await mine(RB, async state => structuredClone({ ...state }));
    expect(seen.reports).toEqual([reportB1]);
    expect(seen.reportChecks).toEqual([]);
    for (const id of [RA, spaceA.id, firstA.id, secondA.id, reportA1.id, reportA2.id, checkA1.id]) expect(JSON.stringify(seen)).not.toContain(id);
    await expect(mine(RB, async state => { state.reports!.push(reportRow(spaceA, firstA, { reportNumber: 2 })); })).rejects.toThrow("personal_owner_mismatch");
    await expect(mine(RB, async state => { state.reports!.push(reportRow(spaceB, firstB, { reportNumber: 2, workspaceId: spaceA.id })); })).rejects.toThrow("personal_owner_mismatch");
    await expect(mine(RB, async state => { state.reports!.push(reportRow(spaceB, firstA, { reportNumber: 2 })); })).rejects.toMatchObject({ code: "23514" });
    await expect(mine(RB, async state => { state.reportChecks!.push(checkRow(reportA2, { identitySubject: RB })); })).rejects.toThrow("personal_owner_mismatch");
    await expect(mine(RB, async state => { state.reportChecks!.push(checkRow(reportA2)); })).rejects.toThrow("personal_owner_mismatch");
    // Another partition holds nothing of the same person.
    expect(await mine(RA, async state => [state.reports, state.reportChecks, state.runs.length], REPORT_OTHER)).toEqual([[], [], 0]);

    // The ordinary organisation unit of work, in each of its three forms, holds no report row.
    const needles = [RA, RB, "synthetic-report", reportA1.id, reportA2.id, reportB1.id, checkA1.id, reportA1.requestKeyDigest, "personal"];
    await mine(RA, async () => {}); // a personal request has just run on the same pool
    for (const unit of [repo.transaction, repo.administer!, repo.administerMembers!] as (typeof repo.transaction)[]) {
      const state = await unit(REPORT_ORG, async loaded => structuredClone(loaded));
      expect(state.organizations.map(row => row.id)).toEqual([REPORT_ORG]);
      expect(Object.keys(state).filter(key => /personal/i.test(key))).toEqual([]);
      const text = JSON.stringify(state);
      for (const needle of needles) expect(text.includes(needle), needle).toBe(false);
    }
    expect(await reportCounts({ org: REPORT_ORG, subject: RA })).toEqual({ reports: 2, checks: 1 });
    expect(await reportCounts({ org: REPORT_ORG, subject: RB })).toEqual({ reports: 1, checks: 0 });
  });

  it("a stored report version is never rewritten or deleted, holds fixed choices for the one audience, and cites a saved run version by id, version and digest", async () => {
    const own = { org: REPORT_ORG, subject: RA };
    for (const change of ["audience = 'only_you'", `contents = '["answer", "limits"]'::jsonb`, "version = 5", "run_result_digest = repeat('f', 64)", "created_at = now()",
      "run_version = 2", "identity_subject = 'google|synthetic-report-b'"])
      expect(await refused(own, sql => sql.unsafe(`update personal_reports set ${change} where id = '${reportA1.id}'`)), change).toBe("23514");
    expect(await refused(own, sql => sql`delete from personal_reports where id = ${reportA1.id}`)).toBe("23514");
    // The superuser is refused by the same trigger.
    await expect(admin`delete from personal_reports where id = ${reportA1.id}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`update personal_reports set audience = 'only_you' where id = ${reportA1.id}`).rejects.toMatchObject({ code: "23514" });

    const insert = (over: Partial<PersonalReportRow>, run = firstA) =>
      refused(own, sql => sql`insert into personal_reports ${sql(reportRow(spaceA, run, { reportNumber: 2, ...over }) as never)}`);
    expect(await insert({})).toBe("accepted"); // the probe rolls back
    // One audience (owner's answers 4 and 7 of 25 Dec 2026; counsel has not reviewed).
    for (const audience of ["project", "organization", "public", "Only you", ""]) expect(await insert({ audience }), audience).toBe("23514");
    expect(await insert({ audience: null as never })).toBe("23502");
    // Fixed parts in their fixed order: no free text, no figure, nothing twice, nothing missing.
    for (const contents of [["answer"], ["limits", "answer"], ["answer", "answer", "limits"], ["answer", "limits", "note"], ["answer", "Our real third quarter", "limits"],
      ["answer", "monthly", "inputs", "limits"], [], ["answer", 250000, "limits"], { answer: true, limits: true }, "answer, limits"])
      expect(await insert({ contents: contents as never }), JSON.stringify(contents)).toBe("23514");
    expect(await insert({ contents: null as never })).toBe("23502");
    for (const contents of [["answer", "limits"], ["answer", "inputs", "limits"], ["answer", "inputs", "monthly", "limits"]]) expect(await insert({ contents }), contents.join()).toBe("accepted");
    // "What changed" needs a version before the cited one.
    expect(await insert({ contents: ["answer", "difference", "limits"] })).toBe("23514");
    expect(await insert({ contents: ["answer", "difference", "limits"] }, secondA)).toBe("accepted");
    // The cited run version: its id, number, version and result digest are those of a saved version of this workspace.
    expect(await insert({ runResultDigest: sha("another result") })).toBe("23514");
    expect(await insert({ runResultDigest: "not-a-digest" })).toBe("23514");
    expect(await insert({ runVersion: 2 })).toBe("23514");
    expect(await insert({ runNumber: 2 })).toBe("23514");
    expect(await insert({ runId: randomUUID() })).toBe("23514");
    expect(await insert({ runId: firstB.id })).toBe("23514");
    expect(await insert({ requestKeyDigest: "x" })).toBe("23514");
    expect(await insert({ reportNumber: 0 })).toBe("23514");
    // Versions: the first has no predecessor, a later one follows the version before it in the same report.
    expect(await insert({ version: 2 })).toBe("23514");
    expect(await insert({ version: 1, previousId: reportA1.id })).toBe("23514");
    expect(await insert({ reportNumber: 2, version: 2, previousId: reportA1.id })).toBe("23514");
    expect(await insert({ reportNumber: 1, version: 4, previousId: reportA2.id })).toBe("23514");
    expect(await insert({ reportNumber: 1, version: 3, previousId: reportA1.id })).toBe("23514");
    expect(await insert({ reportNumber: 1, version: 3, previousId: reportA2.id })).toBe("accepted");
    // Duplicates.
    expect(await insert({ reportNumber: 1, version: 2, previousId: reportA1.id })).toBe("23505");
    expect(await insert({ reportNumber: 1, version: 1 })).toBe("23505");
    expect(await insert({ requestKeyDigest: reportA1.requestKeyDigest })).toBe("23505");
    expect(await insert({ id: reportA1.id })).toBe("23505");
    // The unit of work reports the backstop constraints by name, refuses any change to a stored version, and stores nothing.
    await expect(mine(RA, async state => { state.reports!.push(reportRow(spaceA, firstA, { version: 2, previousId: reportA1.id })); })).rejects.toThrow("personal_report_version_exists");
    await expect(mine(RA, async state => { state.reports!.push(reportRow(spaceA, firstA, { reportNumber: 2, requestKeyDigest: reportA2.requestKeyDigest })); }))
      .rejects.toThrow("personal_report_request_exists");
    await expect(mine(RA, async state => { state.reports!.push(reportRow(spaceA, firstA, { reportNumber: 2, audience: "project" })); })).rejects.toMatchObject({ code: "23514" });
    await expect(mine(RA, async state => { state.reports![0]!.contents = ["answer", "inputs", "limits"]; })).rejects.toThrow("personal_report_append_only");
    await expect(mine(RA, async state => { state.reports![0]!.audience = "project"; })).rejects.toThrow("personal_report_append_only");
    await expect(mine(RA, async state => { state.reports!.pop(); })).rejects.toThrow("personal_deletion_not_supported");

    // A self-check: the four fixed checks, once for a version, never rewritten or deleted. It is not a review by anyone else.
    const check = (over: Partial<PersonalReportCheckRow>, report = reportA2) =>
      refused(own, sql => sql`insert into personal_report_checks ${sql(checkRow(report, over) as never)}`);
    expect(await check({})).toBe("accepted");
    for (const checks of [[], ["source", "figures", "synthetic"], ["figures", "source", "synthetic", "unreviewed"], [...FOUR_CHECKS, "approved"],
      ["source", "figures", "synthetic", "reviewed by a colleague"], { source: true }])
      expect(await check({ checks: checks as never }), JSON.stringify(checks)).toBe("23514");
    expect(await check({}, reportA1)).toBe("23505");
    expect(await check({ reportId: randomUUID() })).toBe("23514");
    expect(await refused(own, sql => sql`update personal_report_checks set created_at = now() where id = ${checkA1.id}`)).toBe("23514");
    expect(await refused(own, sql => sql`delete from personal_report_checks where id = ${checkA1.id}`)).toBe("23514");
    await expect(admin`delete from personal_report_checks where id = ${checkA1.id}`).rejects.toMatchObject({ code: "23514" });
    await expect(mine(RA, async state => { state.reportChecks!.push(checkRow(reportA1)); })).rejects.toThrow("personal_report_check_exists");
    await expect(mine(RA, async state => { state.reportChecks![0]!.checks = ["source"]; })).rejects.toThrow("personal_report_check_append_only");
    await expect(mine(RA, async state => { state.reportChecks!.length = 0; })).rejects.toThrow("personal_deletion_not_supported");
    expect(await reportCounts(own)).toEqual({ reports: 2, checks: 1 });
  });

  it("erasing a run through the unit of work removes the figures of every version at once, keeps ids and digests, and is neither repeated nor undone", async () => {
    const erase = (rows: PersonalRunRow[], at = new Date()) => { for (const row of rows) { row.erasedAt = at; row.inputs = null; row.summary = null; row.digestKey = null; } };
    // One version of two, an erasure that changes anything else, or one that adds a version with figures, is refused.
    await expect(mine(RA, async state => { erase([state.runs[0]!]); })).rejects.toThrow("personal_run_append_only");
    await expect(mine(RA, async state => { erase([state.runs[1]!]); })).rejects.toThrow("personal_run_append_only");
    await expect(mine(RA, async state => { erase(state.runs); state.runs[0]!.resultDigest = sha("edited"); })).rejects.toThrow("personal_run_append_only");
    await expect(mine(RA, async state => { state.runs[0]!.erasedAt = new Date(); state.runs[1]!.erasedAt = new Date(); })).rejects.toThrow("personal_run_append_only");
    await expect(mine(RA, async state => { erase(state.runs); state.runs.push(runRow(spaceA, { version: 3, previousId: secondA.id })); })).rejects.toThrow("personal_run_append_only");
    expect((await admin`select count(*)::int as n from personal_runs where organization_id = ${REPORT_ORG} and (erased_at is not null or inputs is null or summary is null)`)[0]!.n).toBe(0);

    const at = new Date();
    await mine(RA, async state => { erase(state.runs, at); });
    const rows = await admin`select id, run_number, version, inputs, summary, erased_at, input_digest, result_digest, previous_id from personal_runs
      where identity_subject = ${RA} order by version`;
    expect(rows.map(row => ({ ...row }))).toEqual([
      { id: firstA.id, run_number: 1, version: 1, inputs: null, summary: null, erased_at: at, input_digest: firstA.inputDigest, result_digest: firstA.resultDigest, previous_id: null },
      { id: secondA.id, run_number: 1, version: 2, inputs: null, summary: null, erased_at: at, input_digest: secondA.inputDigest, result_digest: secondA.resultDigest, previous_id: firstA.id },
    ]);
    // The key of the digests is gone too, and an erased run gets no new version, whoever writes it.
    expect((await admin`select count(digest_key)::int as n from personal_runs where identity_subject = ${RA}`)[0]!.n).toBe(0);
    await expect(mine(RA, async state => { state.runs.push(runRow(spaceA, { version: 3, previousId: secondA.id })); })).rejects.toMatchObject({ code: "23514" });
    // A later unit of work reads the same: no figure, the same ids and digests.
    expect((await mine(RA, async state => structuredClone(state.runs))).map(row => [row.id, row.inputs, row.summary, row.erasedAt, row.resultDigest]))
      .toEqual([[firstA.id, null, null, at, firstA.resultDigest], [secondA.id, null, null, at, secondA.resultDigest]]);
    // Not twice, and not back.
    await expect(mine(RA, async state => { state.runs[0]!.erasedAt = new Date(at.getTime() + 1000); })).rejects.toThrow("personal_run_append_only");
    await expect(mine(RA, async state => { state.runs[0]!.erasedAt = null; state.runs[0]!.inputs = { ...SIX }; state.runs[0]!.summary = { ...SUMMARY }; }))
      .rejects.toThrow("personal_run_append_only");
    // The reports stay as records. No new report and no self-check is stored for a run whose figures are gone.
    const own = { org: REPORT_ORG, subject: RA };
    expect(await reportCounts(own)).toEqual({ reports: 2, checks: 1 });
    expect(await refused(own, sql => sql`insert into personal_reports ${sql(reportRow(spaceA, firstA, { reportNumber: 3 }) as never)}`)).toBe("23514");
    expect(await refused(own, sql => sql`insert into personal_report_checks ${sql(checkRow(reportA2) as never)}`)).toBe("23514");
    await expect(mine(RA, async state => { state.reports!.push(reportRow(spaceA, firstA, { reportNumber: 3 })); })).rejects.toMatchObject({ code: "23514" });
    await expect(mine(RA, async state => { state.reportChecks!.push(checkRow(reportA2)); })).rejects.toMatchObject({ code: "23514" });
    // The other person's run is as it was, and A's setting cannot erase it.
    expect(await probe(own, async sql => (await sql`update personal_runs set erased_at = now(), inputs = null, summary = null where id = ${firstB.id}`).count)).toBe(0);
    expect((await admin`select count(*)::int as n from personal_runs where identity_subject = ${RB} and inputs is not null and summary is not null and erased_at is null`)[0]!.n).toBe(1);
  });

  // ---------- The routes ----------
  const call = async (method: string, path: string, authorization?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await api.request(path, { method, headers: { ...(authorization ? { authorization } : {}), "content-type": "application/json",
      ...(method === "GET" ? {} : { "idempotency-key": randomUUID() }), ...headers }, ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }) });
    const text = await response.text();
    let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, json, text, headers: response.headers };
  };
  const draft = (runId: string, version: number, contents: unknown[] = ["answer", "limits"], extra: Record<string, unknown> = {}) =>
    ({ source: { runId, version }, contents, audience: "only_you", ...extra });
  const CHECKS = { checks: [...FOUR_CHECKS] }, ERASE = { erase: "figures_of_every_version", latestVersion: 2 };
  const P = "github|125621", Q = "github|125622";
  /** Every personal row of one person, read by the fixture superuser. */
  const rowsOfPerson = async (subject: string) => JSON.stringify([
    await admin`select * from personal_runs where identity_subject = ${subject} order by run_number, version`,
    await admin`select * from personal_reports where identity_subject = ${subject} order by report_number, version`,
    await admin`select * from personal_report_checks where identity_subject = ${subject} order by created_at, id`]);
  const checksOf = async (reportRecordId: string) => (await admin`select count(*)::int as n from personal_report_checks where report_id = ${reportRecordId}`)[0]!.n as number;
  /** An audit payload of the report routes: ids, numbers, digests and fixed words. No figure and no person. */
  const figureFree = (payload: Record<string, unknown>) => Object.entries(payload).every(([, value]) => value === null
    || (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1_000_000)
    || (typeof value === "string" && /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-f0-9]{64}|only_you|synthetic|not_independently_reviewed)$/.test(value))
    || (Array.isArray(value) && value.every(word => typeof word === "string" && /^(answer|inputs|monthly|difference|limits|source|figures|synthetic|unreviewed)$/.test(word))));

  // Written by the first route case and read by the others.
  let workspaceP: string, runP1: any, runP2: any, reportP1: any, reportP2: any;
  const secretsOfP = () => [workspaceP, runP1.recordId, runP2.recordId, runP1.inputDigest, runP1.resultDigest, runP2.resultDigest, reportP1.recordId, reportP2.recordId, "github|125621", "125621"];

  it("P stores a draft that cites a saved run version: the row holds choices and no figure, a replay returns it, and a changed draft is a new version", async () => {
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_P")).json).toEqual({ error: "not_found" });
    workspaceP = (await call("POST", "/v1/personal/workspace", "Bearer gho_P", { noticeVersion: NOTICE })).json.workspaceId;
    runP1 = (await call("POST", "/v1/personal/runs", "Bearer gho_P", saveBody())).json;
    runP2 = (await call("POST", "/v1/personal/runs", "Bearer gho_P", saveBody({ ...SIX, "A-03": 0.08 }, { runId: "RUN-0001", version: 1 }))).json;
    expect([runP1.displayId, runP1.version, runP2.displayId, runP2.version]).toEqual(["RUN-0001", 1, "RUN-0001", 2]);
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_P")).json).toEqual({ reports: [] });

    const key = randomUUID(), parts = ["answer", "inputs", "difference", "limits"];
    const made = await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0001", 2, parts), { "idempotency-key": key });
    expect(made.status).toBe(201);
    expect(ReportVersionView.parse(made.json)).toEqual(made.json);
    expect(made.json).toMatchObject({ displayId: "RPT-0001", version: 1, previousVersion: null, state: "private_draft", audience: "only_you", dataClass: "synthetic",
      review: "not_independently_reviewed", source: { runId: "RUN-0001", version: 2, recordId: runP2.recordId, resultDigest: runP2.resultDigest, erased: false },
      contents: parts, selfCheck: null, export: { available: false, reason: "self_check_required" } });
    reportP1 = made.json;
    // The row is a record of choices in P's name: the cited run version, its digest and the parts. No input and no result.
    const [row] = await admin`select * from personal_reports where id = ${reportP1.recordId}`;
    expect({ ...row }).toMatchObject({ organization_id: REPORT_ORG, workspace_id: workspaceP, identity_subject: P, report_number: 1, version: 1, previous_id: null,
      run_id: runP2.recordId, run_number: 1, run_version: 2, run_result_digest: runP2.resultDigest, contents: parts, audience: "only_you" });
    expect(Object.keys(row!).sort()).toEqual(["audience", "contents", "created_at", "id", "identity_subject", "organization_id", "previous_id", "report_number", "request_digest",
      "request_key_digest", "run_id", "run_number", "run_result_digest", "run_version", "version", "workspace_id"]);
    // Nothing in the answer names the partition or the person.
    expect(made.text).not.toMatch(new RegExp(`${REPORT_ORG}|github\\||@`));

    const replay = await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0001", 2, parts), { "idempotency-key": key });
    expect([replay.status, replay.json]).toEqual([200, made.json]);
    const conflict = await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0001", 1), { "idempotency-key": key });
    expect([conflict.status, conflict.json]).toEqual([409, { error: "idempotency_conflict" }]);
    // Owner's answer 7 (counsel has not reviewed): no project audience, nor any other.
    for (const audience of ["project", "organization", "public", "client"]) {
      const answer = await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0001", 1, ["answer", "limits"], { audience }));
      expect([answer.status, answer.json], audience).toEqual([409, { error: "audience_unavailable" }]);
    }
    // No title, note, figure or digest is taken from the caller, and the parts are the fixed ones in their order.
    for (const body of [draft("RUN-0001", 1, ["answer", "limits"], { title: "Board pack" }), draft("RUN-0001", 1, ["answer", "limits"], { note: "our real third-quarter figures" }),
      draft("RUN-0001", 1, ["answer", "limits"], { resultDigest: "a".repeat(64) }), draft("RUN-0001", 1, ["answer", "limits"], { figures: { closingCash: 1 } }),
      draft("RUN-0001", 1, ["answer", "a part typed by a person", "limits"]), draft("RUN-0001", 1, ["limits", "answer"]), draft("RUN-0001", 1, ["answer", "difference", "limits"]),
      draft(runP1.recordId, 1), draft("RUN-0001", 1, ["answer", "limits"], { audience: 7 }), { source: { runId: "RUN-0001", version: 1 }, contents: ["answer", "limits"] }]) {
      const answer = await call("POST", "/v1/personal/reports", "Bearer gho_P", body);
      expect([answer.status, answer.json], JSON.stringify(body)).toEqual([400, { error: "invalid_request" }]);
    }
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0009", 1))).json).toEqual({ error: "not_found" });
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0001", 3))).json).toEqual({ error: "not_found" });
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0001", 1), { "idempotency-key": "x" })).json).toEqual({ error: "idempotency_key_required" });
    expect((await admin`select count(*)::int as n from personal_reports where identity_subject = ${P}`)[0]!.n).toBe(1);

    // A change is a new version that names the one before it; the stored version is not touched.
    const stored1 = await storedReport(reportP1.recordId);
    const next = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0001", 1), basedOn: 1 });
    expect([next.status, next.json.displayId, next.json.version, next.json.previousVersion, next.json.source.recordId]).toEqual([201, "RPT-0001", 2, 1, runP1.recordId]);
    reportP2 = next.json;
    expect((await admin`select previous_id from personal_reports where id = ${reportP2.recordId}`)[0]!.previous_id).toBe(reportP1.recordId);
    expect(await storedReport(reportP1.recordId)).toBe(stored1);
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0001", 2), basedOn: 1 })).json).toEqual({ error: "version_conflict" });
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0001", 1), basedOn: 2 })).json).toEqual({ error: "unchanged_report" });
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0001", 2), basedOn: 9 })).json).toEqual({ error: "not_found" });
    expect((await call("POST", "/v1/personal/reports/RPT-0002/versions", "Bearer gho_P", { ...draft("RUN-0001", 2), basedOn: 1 })).json).toEqual({ error: "not_found" });
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0001", 2), basedOn: 2, audience: "project" })).json).toEqual({ error: "audience_unavailable" });
    expect((await admin`select count(*)::int as n from personal_reports where identity_subject = ${P}`)[0]!.n).toBe(2);
    const list = await call("GET", "/v1/personal/reports", "Bearer gho_P");
    expect(ReportList.parse(list.json).reports.map(report => [report.displayId, report.version])).toEqual([["RPT-0001", 2]]);
    expect((await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_P")).json.reports.map((report: { version: number }) => report.version)).toEqual([1, 2]);
  });

  it("a fresh application instance on a new connection reopens the same draft", async () => {
    const freshRepo = postgresRepository(restrictedUrl);
    try {
      const fresh = createApp(freshRepo, REPORT_ORG, routeSecurity);
      const read = await fresh.request("/v1/personal/reports/RPT-0001", { headers: { authorization: "Bearer gho_P" } });
      expect(read.status).toBe(200);
      expect(await read.json()).toEqual({ reports: [reportP1, reportP2] });
    } finally { await freshRepo.close(); }
  });

  it("the export needs a self-check for exactly that version, is rebuilt from the stored inputs, and carries the digest of the bytes sent", async () => {
    const versions = "/v1/personal/reports/RPT-0001/versions";
    for (const version of [1, 2]) {
      const before = await call("GET", `${versions}/${version}/export`, "Bearer gho_P");
      expect([before.status, before.json], `v${version}`).toEqual([409, { error: "self_check_required" }]);
    }
    // The four fixed checks, all of them, and no comment.
    for (const body of [{}, { checks: ["source", "figures", "synthetic"] }, { checks: ["figures", "source", "synthetic", "unreviewed"] }, { ...CHECKS, comment: "looks right" },
      { ...CHECKS, reviewer: "someone else" }]) {
      const answer = await call("POST", `${versions}/1/self-check`, "Bearer gho_P", body);
      expect([answer.status, answer.json], JSON.stringify(body)).toEqual([400, { error: "invalid_request" }]);
    }
    expect(await checksOf(reportP1.recordId)).toBe(0);
    const checked = await call("POST", `${versions}/1/self-check`, "Bearer gho_P", CHECKS);
    expect([checked.status, checked.json.selfCheck.checks, checked.json.export, checked.json.review]).toEqual([201, FOUR_CHECKS, { available: true }, "not_independently_reviewed"]);
    const again = await call("POST", `${versions}/1/self-check`, "Bearer gho_P", CHECKS);
    expect([again.status, again.json]).toEqual([200, checked.json]);
    expect(await checksOf(reportP1.recordId)).toBe(1);

    const exported = await call("GET", `${versions}/1/export`, "Bearer gho_P");
    expect(exported.status).toBe(200);
    expect(exported.headers.get("x-content-sha256")).toBe(sha(exported.text));
    expect(exported.headers.get("etag")).toBe(`"sha256-${sha(exported.text)}"`);
    expect(exported.headers.get("cache-control")).toBe("private, no-store");
    expect(exported.headers.get("content-disposition")).toBe('attachment; filename="gefi-private-report-RPT-0001-v1.json"');
    const document = ReportExport.parse(exported.json);
    // Private, synthetic and not independently reviewed; every figure is the server's own calculation from the stored inputs.
    expect(document).toMatchObject({ state: "private_draft", audience: "only_you", dataClass: "synthetic", review: "not_independently_reviewed", sharing: "unavailable",
      labels: REPORT_EXPORT_LABELS, report: { displayId: "RPT-0001", version: 1, recordId: reportP1.recordId, previousVersion: null },
      source: { workspace: "My workspace", displayId: "RUN-0001", version: 2, recordId: runP2.recordId, inputDigest: runP2.inputDigest, resultDigest: runP2.resultDigest, recalculated: true },
      contents: ["answer", "inputs", "difference", "limits"], omitted: [], answer: runP2.summary, inputs: runP2.inputs,
      difference: { fromVersion: 1, fromRecordId: runP1.recordId, inputs: [{ id: "A-03", earlier: 0.06, later: 0.08 }], earlier: runP1.summary,
        closingCashChange: runP2.summary.closingCash - runP1.summary.closingCash },
      selfCheck: { by: "owner", checks: FOUR_CHECKS } });
    expect(document.monthly).toBeUndefined();
    expect(exported.text).not.toMatch(new RegExp(`${REPORT_ORG}|github\\||@`));
    // The same version gives the same bytes, and reading it stores nothing.
    const eventsBefore = (await admin`select count(*)::int as n from audit_events where organization_id = ${REPORT_ORG}`)[0]!.n;
    expect((await call("GET", `${versions}/1/export`, "Bearer gho_P")).text).toBe(exported.text);
    expect((await admin`select count(*)::int as n from audit_events where organization_id = ${REPORT_ORG}`)[0]!.n).toBe(eventsBefore);
    // A self-check for version 1 does not open version 2.
    const second = await call("GET", `${versions}/2/export`, "Bearer gho_P");
    expect([second.status, second.json]).toEqual([409, { error: "self_check_required" }]);
    expect(await checksOf(reportP2.recordId)).toBe(0);
    // No other audience, also for a version that can be exported.
    const other = await call("GET", `${versions}/1/export?audience=project`, "Bearer gho_P");
    expect([other.status, other.json]).toEqual([409, { error: "audience_unavailable" }]);
    expect((await call("GET", `${versions}/1/export?audience=only_you`, "Bearer gho_P")).text).toBe(exported.text);
    for (const unknown of [`${versions}/3/export`, `${versions}/0/export`, `${versions}/1x/export`, "/v1/personal/reports/RPT-0002/versions/1/export",
      `/v1/personal/reports/${reportP1.recordId}/versions/1/export`])
      expect((await call("GET", unknown, "Bearer gho_P")).json, unknown).toEqual({ error: "not_found" });
  });

  it("Q lists, reads, checks, changes and exports nothing of P, and cannot erase P's run: every id of P answers the same 404", async () => {
    const before = await rowsOfPerson(P);
    const probeAll = async (label: string) => {
      const answers = [
        await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_Q"), await call("GET", `/v1/personal/reports/${reportP1.recordId}`, "Bearer gho_Q"),
        await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_Q"), await call("GET", "/v1/personal/reports/RPT-0001/versions/2/export", "Bearer gho_Q"),
        await call("GET", `/v1/personal/reports/${reportP1.recordId}/versions/1/export`, "Bearer gho_Q"),
        await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_Q", CHECKS),
        await call("POST", "/v1/personal/reports/RPT-0001/versions/2/self-check", "Bearer gho_Q", CHECKS),
        await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_Q", { ...draft("RUN-0001", 1, ["answer", "inputs", "limits"]), basedOn: 2 }),
        await call("POST", "/v1/personal/reports", "Bearer gho_Q", draft("RUN-0001", 2)),
        await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_Q", ERASE), await call("POST", `/v1/personal/runs/${runP1.recordId}/erasure`, "Bearer gho_Q", ERASE),
        // Forged headers change nothing.
        await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_Q", undefined, { "x-identity-subject": P, "x-workspace-id": workspaceP, "x-organization-id": REPORT_ORG }),
      ];
      for (const answer of answers) {
        expect([answer.status, answer.json], label).toEqual([404, { error: "not_found" }]);
        hides(answer.text, secretsOfP(), label);
      }
    };
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_Q")).json).toEqual({ error: "not_found" });
    await probeAll("Q without a workspace");
    expect((await call("POST", "/v1/personal/workspace", "Bearer gho_Q", { noticeVersion: NOTICE })).status).toBe(201);
    expect((await call("GET", "/v1/personal/reports", "Bearer gho_Q")).json).toEqual({ reports: [] });
    await probeAll("Q with a workspace");
    // A record id of P's run is not a run id Q can cite.
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_Q", draft(runP1.recordId, 1))).json).toEqual({ error: "invalid_request" });
    expect(await rowsOfPerson(P)).toBe(before);
    expect((await admin`select (select count(*) from personal_reports where identity_subject = ${Q})::int
      + (select count(*) from personal_report_checks where identity_subject = ${Q})::int as n`)[0]!.n).toBe(0);

    // Q's first report is Q's own RPT-0001 about Q's own RUN-0001, not a version of P's.
    const runQ = (await call("POST", "/v1/personal/runs", "Bearer gho_Q", saveBody({ ...SIX, "A-01": 7 }))).json;
    const ownReport = await call("POST", "/v1/personal/reports", "Bearer gho_Q", draft("RUN-0001", 1, ["answer", "monthly", "limits"]));
    expect([ownReport.status, ownReport.json.displayId, ownReport.json.version, ownReport.json.source.recordId]).toEqual([201, "RPT-0001", 1, runQ.recordId]);
    expect({ ...(await admin`select workspace_id = ${workspaceP} as in_p, identity_subject from personal_reports where id = ${ownReport.json.recordId}`)[0] })
      .toEqual({ in_p: false, identity_subject: Q });
    // Q's self-check and export are Q's own: P's unchecked version stays unchecked.
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/1/self-check", "Bearer gho_Q", CHECKS)).status).toBe(201);
    const exportQ = await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_Q");
    expect([exportQ.status, exportQ.json.report.recordId, exportQ.json.source.recordId, exportQ.json.monthly.length]).toEqual([200, ownReport.json.recordId, runQ.recordId, 24]);
    hides(exportQ.text, secretsOfP());
    expect(await checksOf(reportP2.recordId)).toBe(0);
    // And the reverse: P sees nothing of Q, and P's RPT-0001 is still P's.
    for (const path of ["/v1/personal/reports", "/v1/personal/reports/RPT-0001", "/v1/personal/reports/RPT-0001/versions/1/export"]) {
      const answer = await call("GET", path, "Bearer gho_P");
      expect(answer.status, path).toBe(200);
      for (const secret of [ownReport.json.recordId, runQ.recordId, runQ.inputDigest, runQ.resultDigest, "125622"]) expect(answer.text, `${path}: ${secret}`).not.toContain(secret);
    }
    expect((await call("GET", `/v1/personal/reports/${ownReport.json.recordId}`, "Bearer gho_P")).json).toEqual({ error: "not_found" });
    // Each history names its own person's work only: two runs, two reports and one self-check of P; one of each of Q.
    const [historyP, historyQ] = [await call("GET", "/v1/personal/activity", "Bearer gho_P"), await call("GET", "/v1/personal/activity", "Bearer gho_Q")];
    const kinds = (answer: { json: { events: { kind: string }[] } }) => answer.json.events.map(event => event.kind).sort();
    expect([historyP.status, kinds(historyP)]).toEqual([200, ["report_saved", "report_saved", "report_self_checked", "run_saved", "run_saved", "workspace_created"]]);
    expect([historyQ.status, kinds(historyQ)]).toEqual([200, ["report_saved", "report_self_checked", "run_saved", "workspace_created"]]);
    hides(historyQ.text, secretsOfP());
    expect(await rowsOfPerson(P)).toBe(before);
  });

  it("an organisation owner sees no personal report: not in the audit feed, not in the organisation's unit of work, not through the personal routes", async () => {
    // The events exist in the partition's chain and hold ids, numbers, digests and fixed words only.
    const events = await admin`select kind, subject_type, actor_id, payload from audit_events where organization_id = ${REPORT_ORG} and kind like 'personal_report.%' order by sequence`;
    expect(events.map(event => event.kind)).toEqual(["personal_report.saved", "personal_report.saved", "personal_report.self_checked", "personal_report.saved", "personal_report.self_checked"]);
    for (const event of events) {
      expect(event.subject_type).toBe("personal_report");
      expect(figureFree(event.payload), JSON.stringify(event.payload)).toBe(true);
      expect(`${event.actor_id} ${JSON.stringify(event.payload)}`).not.toMatch(/github\||closingCash|runwayMonths|A-0[1-6]|@/);
    }
    expect(events[0]).toMatchObject({ actor_id: workspaceP, payload: { workspaceId: workspaceP, reportNumber: 1, version: 1, runRecordId: runP2.recordId, runResultDigest: runP2.resultDigest, audience: "only_you" } });
    expect((await verifyAuditChains(url!)).ok).toBe(true);

    for (const path of ["/v1/audit", "/v1/members", "/v1/projects", "/v1/auth/me", "/v1/models"]) {
      const answer = await call("GET", path, "Bearer gho_R");
      expect(answer.status === 503 || answer.status < 500, `${path} returned ${answer.status}`).toBe(true);
      hides(answer.text, [...secretsOfP(), "personal_", "RPT-0001", "only_you", "private_draft"], path);
    }
    const feed = await call("GET", "/v1/audit", "Bearer gho_R");
    expect(feed.status).toBe(200);
    expect(feed.json.items.filter((event: { kind: string; subjectType: string }) => /personal/.test(event.kind + event.subjectType))).toEqual([]);
    // On the personal routes the owner is a person like any other: no workspace of their own, and none of P's records.
    for (const path of ["/v1/personal/reports", "/v1/personal/reports/RPT-0001", `/v1/personal/reports/${reportP1.recordId}`, "/v1/personal/reports/RPT-0001/versions/1/export"])
      expect((await call("GET", path, "Bearer gho_R", undefined, { "x-role": "owner", "x-organization-id": REPORT_ORG })).json, path).toEqual({ error: "not_found" });
    expect((await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_R", ERASE)).json).toEqual({ error: "not_found" });
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/2/self-check", "Bearer gho_R", CHECKS)).json).toEqual({ error: "not_found" });
    // The ordinary unit of work, which serves every organisation route, holds no report row.
    const organisationState = await repo.transaction(REPORT_ORG, async state => JSON.stringify(Object.fromEntries(Object.entries(state).filter(([name]) => name !== "auditEvents"))));
    hides(organisationState, [...secretsOfP(), "RPT-0001", "only_you"]);
    expect(await checksOf(reportP2.recordId)).toBe(0);
  });

  it("erasing the run removes its figures, keeps ids and digests, and blocks the export with the reason; nothing of Q changes", async () => {
    const ofQ = await rowsOfPerson(Q);
    for (const body of [{}, { ...ERASE, erase: "figures" }, { erase: ERASE.erase }, { ...ERASE, version: 1 }, { confirm: true }]) {
      const answer = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_P", body);
      expect([answer.status, answer.json], JSON.stringify(body)).toEqual([400, { error: "invalid_request" }]);
    }
    expect((await call("POST", "/v1/personal/runs/RUN-0002/erasure", "Bearer gho_P", ERASE)).json).toEqual({ error: "not_found" });
    // P's page was opened before version 2 was saved, or it is still open while Q has signed in: nothing is erased.
    expect((await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_P", { ...ERASE, latestVersion: 1 })).json).toEqual({ error: "version_conflict" });
    const other = await call("POST", `/v1/personal/runs/RUN-0001/erasure?workspace=${workspaceP}`, "Bearer gho_Q", ERASE);
    expect([other.status, other.json]).toEqual([409, { error: "workspace_changed" }]);
    expect(await rowsOfPerson(Q)).toBe(ofQ);
    expect((await admin`select count(*)::int as n from personal_runs where identity_subject = ${P} and (erased_at is not null or inputs is null)`)[0]!.n).toBe(0);
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_P")).status).toBe(200);

    const erased = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_P", ERASE);
    expect(erased.status).toBe(200);
    expect(RunErasure.parse(erased.json)).toEqual(erased.json);
    expect(erased.json.versions.map((version: Record<string, unknown>) => [version.version, version.recordId, version.inputDigest, version.resultDigest]))
      .toEqual([[1, runP1.recordId, runP1.inputDigest, runP1.resultDigest], [2, runP2.recordId, runP2.inputDigest, runP2.resultDigest]]);
    const rows = await admin`select id, version, inputs, summary, erased_at is not null as erased, input_digest, result_digest from personal_runs where identity_subject = ${P} order by version`;
    expect(rows.map(row => ({ ...row }))).toEqual([
      { id: runP1.recordId, version: 1, inputs: null, summary: null, erased: true, input_digest: runP1.inputDigest, result_digest: runP1.resultDigest },
      { id: runP2.recordId, version: 2, inputs: null, summary: null, erased: true, input_digest: runP2.inputDigest, result_digest: runP2.resultDigest }]);
    // No figure of the run is left in any of P's rows.
    expect(await rowsOfPerson(P)).not.toMatch(/closingCash|runwayMonths|"A-0[1-6]"/);

    // The export that worked a moment ago is refused and says why. The report stays, as a record that cites a run without figures.
    const blocked = await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_P");
    expect([blocked.status, blocked.json]).toEqual([409, { error: "run_erased" }]);
    const read = await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_P");
    expect(ReportList.parse(read.json).reports.map(report => [report.version, report.source.erased, report.export])).toEqual([
      [1, true, { available: false, reason: "run_erased" }], [2, true, { available: false, reason: "run_erased" }]]);
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/2/self-check", "Bearer gho_P", CHECKS)).json).toEqual({ error: "run_erased" });
    expect((await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0001", 1))).json).toEqual({ error: "run_erased" });
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0001", 2), basedOn: 2 })).json).toEqual({ error: "run_erased" });
    expect(await checksOf(reportP2.recordId)).toBe(0);
    // The run is no longer listed or read.
    expect((await call("GET", "/v1/personal/runs", "Bearer gho_P")).json).toEqual({ runs: [] });
    expect((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_P")).json).toEqual({ error: "not_found" });
    // A repeat changes nothing and writes no second event.
    const again = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_P", ERASE);
    expect([again.status, again.json]).toEqual([200, erased.json]);
    const events = await admin`select subject_id::text as subject, subject_type, actor_id, payload from audit_events where organization_id = ${REPORT_ORG} and kind = 'personal_run.erased' order by sequence`;
    expect(events.map(event => [event.subject, event.subject_type, event.actor_id])).toEqual([[runP1.recordId, "personal_run", workspaceP], [runP2.recordId, "personal_run", workspaceP]]);
    for (const event of events) expect(figureFree(event.payload), JSON.stringify(event.payload)).toBe(true);
    expect(await rowsOfPerson(Q)).toBe(ofQ);
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/1/export", "Bearer gho_Q")).status).toBe(200);

    // The number is not given to another run. A new version of the report can cite the new run and be exported again.
    const fresh = await call("POST", "/v1/personal/runs", "Bearer gho_P", saveBody({ ...SIX, "A-01": 300000 }));
    expect([fresh.status, fresh.json.displayId, fresh.json.version]).toEqual([201, "RUN-0002", 1]);
    const third = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0002", 1, ["answer", "inputs", "limits"]), basedOn: 2 });
    expect([third.status, third.json.version, third.json.source.erased, third.json.export]).toEqual([201, 3, false, { available: false, reason: "self_check_required" }]);
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/3/self-check", "Bearer gho_P", CHECKS)).status).toBe(201);
    const exported = await call("GET", "/v1/personal/reports/RPT-0001/versions/3/export", "Bearer gho_P");
    expect([exported.status, exported.headers.get("x-content-sha256"), exported.json.source.displayId]).toEqual([200, sha(exported.text), "RUN-0002"]);
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });

  it("rolls a report, a self-check and an erasure back when the audit event cannot be written", async () => {
    // Q stores an unchecked second version first, so there is something to check while the audit write fails.
    const pending = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_Q", { ...draft("RUN-0001", 1), basedOn: 1 });
    expect([pending.status, pending.json.version]).toEqual([201, 2]);
    const before = [await rowsOfPerson(P), await rowsOfPerson(Q), (await admin`select count(*)::int as n from audit_events where organization_id = ${REPORT_ORG}`)[0]!.n];
    // A fixture trigger that refuses the events, standing for any failure of the audit write. Removed below.
    await admin.unsafe(`CREATE FUNCTION pw_fixture_refuse_report_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.kind IN ('personal_report.saved', 'personal_report.self_checked', 'personal_run.erased') THEN RAISE EXCEPTION 'fixture: audit write refused'; END IF; RETURN NEW; END; $$;
      CREATE TRIGGER pw_fixture_refuse_report_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION pw_fixture_refuse_report_audit()`);
    try {
      const saved = await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0002", 1));
      expect([saved.status, saved.json]).toEqual([503, { error: "personal_store_failed" }]);
      expect(saved.text).not.toMatch(/RPT-|recordId/);
      const version = await call("POST", "/v1/personal/reports/RPT-0001/versions", "Bearer gho_P", { ...draft("RUN-0002", 1), basedOn: 3 });
      expect([version.status, version.json]).toEqual([503, { error: "personal_store_failed" }]);
      const check = await call("POST", "/v1/personal/reports/RPT-0001/versions/2/self-check", "Bearer gho_Q", CHECKS);
      expect([check.status, check.json]).toEqual([503, { error: "personal_store_failed" }]);
      const erasure = await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_Q", { ...ERASE, latestVersion: 1 });
      expect([erasure.status, erasure.json]).toEqual([503, { error: "personal_store_failed" }]);
      expect([await rowsOfPerson(P), await rowsOfPerson(Q), (await admin`select count(*)::int as n from audit_events where organization_id = ${REPORT_ORG}`)[0]!.n]).toEqual(before);
      // Reading writes no event and still works; the unchecked version is still unchecked and the run still holds its figures.
      expect((await call("GET", "/v1/personal/reports/RPT-0001", "Bearer gho_Q")).json.reports.map((report: ReportVersionView) => report.export))
        .toEqual([{ available: true }, { available: false, reason: "self_check_required" }]);
      expect((await call("GET", "/v1/personal/runs/RUN-0001", "Bearer gho_Q")).status).toBe(200);
    } finally {
      await admin.unsafe("DROP TRIGGER pw_fixture_refuse_report_audit ON audit_events; DROP FUNCTION pw_fixture_refuse_report_audit()");
    }
    // With the audit write working again the same requests go through.
    expect((await call("POST", "/v1/personal/reports/RPT-0001/versions/2/self-check", "Bearer gho_Q", CHECKS)).status).toBe(201);
    const saved = await call("POST", "/v1/personal/reports", "Bearer gho_P", draft("RUN-0002", 1));
    expect([saved.status, saved.json.displayId, saved.json.version]).toEqual([201, "RPT-0002", 1]);
    expect((await call("POST", "/v1/personal/runs/RUN-0001/erasure", "Bearer gho_Q", { ...ERASE, latestVersion: 1 })).status).toBe(200);
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });

  it("stores, checks, exports and erases nothing where personal workspaces are not offered or the deployment runs in production mode", async () => {
    const before = [await rowsOfPerson(P), await rowsOfPerson(Q)];
    const requests: [string, string, unknown][] = [["POST", "/v1/personal/reports", draft("RUN-0002", 1, ["answer", "inputs", "limits"])], ["GET", "/v1/personal/reports", undefined],
      ["GET", "/v1/personal/reports/RPT-0001", undefined], ["POST", "/v1/personal/reports/RPT-0001/versions", { ...draft("RUN-0002", 1, ["answer", "monthly", "limits"]), basedOn: 3 }],
      ["POST", "/v1/personal/reports/RPT-0002/versions/1/self-check", CHECKS], ["GET", "/v1/personal/reports/RPT-0001/versions/3/export", undefined],
      ["POST", "/v1/personal/runs/RUN-0002/erasure", ERASE]];
    // With the switch on, the export of the checked version works: what is refused below is refused by the switch.
    expect((await call("GET", "/v1/personal/reports/RPT-0001/versions/3/export", "Bearer gho_P")).status).toBe(200);
    try {
      for (const mode of ["off", "production"] as const) {
        reset();
        if (mode === "off") delete process.env.GEFI_PERSONAL_WORKSPACES; else process.env.GEFI_MODE = "production";
        for (const [method, path, body] of requests) {
          const answer = await call(method, path, "Bearer gho_P", body);
          expect([answer.status, answer.json], `${mode} ${method} ${path}`).toEqual([403, { error: "personal_workspace_not_offered" }]);
        }
      }
    } finally { reset(); }
    expect([await rowsOfPerson(P), await rowsOfPerson(Q)]).toEqual(before);
  });
});
