// #1557: audit exports over HTTP on PostgreSQL, through the application role without BYPASSRLS. Every event is synthetic.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createAuditExports } from "../../../apps/api/src/audit-exports.js";
import { createApp } from "../../../apps/api/src/index.js";
import { appendAuditEvent } from "../../audit-events/src/index.js";
import { digest } from "../../schemas/src/domain/common.js";
import { verifyExport } from "../../schemas/src/domain/audit-export.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { ORG, OTHER, PEOPLE, personId, subject, type Person } from "./audit-exports-fixture.js";

const url = process.env.TEST_AUDIT_EXPORT_DATABASE_URL, base = "/v1/audit-exports", DAY = 86_400_000;
const any = { from: null, until: null, actorRoles: null, kinds: null, subjectTypes: null, results: null };
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const grantFor = (auditor: Person, change: object = {}) => ({ auditorId: personId(auditor), policyRevision: "policy-1", from: at(-1), until: at(30), subjectTypes: ["synthetic_run", "synthetic_review"], pageLimit: 100, reason: "Synthetic annual review", ...change });

describe.skipIf(!url)("audit exports on PostgreSQL", () => {
  let admin: postgres.Sql, direct: postgres.Sql, repository: Repository, app: ReturnType<typeof createApp>;
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "audit-fixture", verifyIdentity: async request => {
    const token = request.headers.get("authorization")?.replace(/^Bearer gho_/, "") as Person | undefined, iat = Math.floor(Date.now() / 1000);
    return token && PEOPLE.includes(token) ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject(token), aud: "audit-fixture", iat, exp: iat + 60 } } : { active: false };
  } };
  const call = async (who: Person, method: "GET" | "POST", path: string, body?: unknown, key: string | null = crypto.randomUUID()) => {
    const response = await app.request(path, { method, headers: { authorization: `Bearer gho_${who}`, "content-type": "application/json", ...(key === null ? {} : { "Idempotency-Key": key }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
    return { status: response.status, body: await response.json() as any };
  };
  /** Synthetic events by the audit writer itself. Every tenth one is a refusal, and every fifth is by the controller. */
  const seed = (org: string, count: number, from = 1) => repository.transaction(org, async state => {
    for (let n = from; n < from + count; n++) appendAuditEvent(state, { organizationId: org, actorId: personId(n % 5 ? "analyst" : "controller", org), kind: "synthetic.recorded", subjectType: n % 2 ? "synthetic_run" : "synthetic_review",
      subjectId: `subject-${n}`, payload: { secret: `RESTRICTED-${n}`, ...(n % 10 ? {} : { outcome: "denied" }) } });
  });
  const allow = async (auditor: Person, change: object = {}) => { const made = await call("owner", "POST", `${base}/grants`, grantFor(auditor, change)); expect(made.status).toBe(201); return made.body.id as string; };
  const freeze = async (who: Person, grantId: string, filter: object = {}) => { const made = await call(who, "POST", base, { grantId, filter: { ...any, ...filter } }); expect(made.body).toHaveProperty("manifestDigest"); return made.body; };
  const page = (who: Person, id: string, after = 0, limit = 100) => call(who, "POST", `${base}/${id}/pages`, { after, limit }, null);
  const log = async (id: string) => (await admin`select kind, payload->>'outcome' as outcome from audit_events where subject_type = 'audit_export' and subject_id = ${id} order by sequence`).map(row => `${row.kind}:${row.outcome}`);
  /** Change the source behind the application's back, look, and put it back. */
  const tampered = async (change: string, undo: string, look: () => Promise<void>) => {
    const apply = (statement: string) => admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql.unsafe(statement); });
    await apply(change); try { await look(); } finally { await apply(undo); }
  };

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    for (const org of [ORG, OTHER]) {
      await admin`insert into organizations(id, name, slug) values (${org}, ${`audit-${org.at(-1)}`}, ${`audit-${org.at(-1)}`})`;
      for (const person of PEOPLE) {
        await admin`insert into users(id, email, display_name, identity_subject) values (${personId(person, org)}, ${`${person}@audit-${org.at(-1)}.example.test`}, ${person}, ${subject(person, org)})`;
        await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${personId(person, org)}, ${{ owner: "owner", controller: "admin", analyst: "analyst", auditor: "viewer", second: "viewer" }[person]})`;
      }
    }
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
    direct = postgres(url!, { max: 1, onnotice: () => {} });
    app = createApp(repository, ORG, security);
    await seed(ORG, 251);
    await seed(OTHER, 7);
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), direct?.end(), admin?.end()]); });

  it("exports 251 events once each while new ones arrive, and a saved copy verifies on its own", async () => {
    const id = await allow("auditor"), made = await freeze("auditor", id), rows = [];
    for (let after: number | null = 0, n = 0; after !== null; n++) {
      const read = await page("auditor", made.id, after);
      expect(read.status).toBe(200);
      rows.push(...read.body.rows);
      after = read.body.next;
      await seed(ORG, 3, 1000 + n * 3);
    }
    expect(rows.map(row => row.position)).toEqual(Array.from({ length: 251 }, (_, i) => i + 1));
    expect(made.manifest).toMatchObject({ rows: 251, coverage: "authorized_subset", exclusions: ["outside_grant"], source: null, policyRevision: "policy-1", timeBasis: "event createdAt, UTC" });
    expect(new Set(rows.map(row => row.subjectRef)).size).toBe(251);
    expect(await verifyExport(made.manifest, rows, made.manifestDigest)).toEqual({ ok: true, problems: [], coverage: "authorized_subset" });
    for (const [change, problem] of [[rows.filter((_, i) => i !== 9), "position:10"], [[rows[1], rows[0], ...rows.slice(2)], "position:1"], [rows.map((row, i) => i === 9 ? { ...row, result: "recorded" } : row), "row_changed:10"], [rows.slice(0, -1), "end_mismatch"]] as const)
      expect((await verifyExport(made.manifest, change, made.manifestDigest)).problems).toEqual([problem]);
    // No payload, person or raw record identifier leaves.
    const text = JSON.stringify([made, rows]);
    for (const marker of ["RESTRICTED", "subject-1", personId("analyst"), ORG.slice(0, 8) + "-0000-4000-8000-0000000a"]) expect(text).not.toContain(marker);
    expect(await log(made.id)).toEqual(["audit_export.exported:null", ...Array(3).fill("audit_export.read:served")]);
  });

  it("filters by date, role, action, object and result, and calls only a complete export full history", async () => {
    const id = await allow("auditor");
    const count = async (filter: object) => (await freeze("auditor", id, filter)).manifest.rows as number;
    const total = await count({});
    expect(await count({ results: ["denied"] }) + await count({ results: ["recorded"] })).toBe(total);
    expect(await count({ actorRoles: ["admin"] }) + await count({ actorRoles: ["analyst"] })).toBe(total);
    expect(await count({ subjectTypes: ["synthetic_run"] }) + await count({ subjectTypes: ["synthetic_review"] })).toBe(total);
    expect(await count({ kinds: ["other"] })).toBe(0);
    expect([await count({ until: at(-1) }), await count({ from: at(-1) })]).toEqual([0, total]);
    const everything = await allow("auditor", { subjectTypes: ["synthetic_run", "synthetic_review", "audit_export"] });
    const full = await freeze("auditor", everything);
    expect(full.manifest).toMatchObject({ coverage: "full_history", exclusions: [] });
    // The end of a full export is the head that the independent chain verifier reports for the same event.
    const [last] = await admin`select sequence, hash from audit_events where organization_id = ${ORG} and sequence = ${full.manifest.source.lastSequence}`;
    expect(full.manifest.source.endHash).toBe(last!.hash);
  });

  it("asks for the grant again at every page and records each refused attempt", async () => {
    const id = await allow("auditor"), made = await freeze("auditor", id);
    expect((await page("second", made.id)).body).toEqual({ error: "not_found" });
    expect((await page("owner", made.id)).status).toBe(404);
    expect((await call("second", "POST", base, { grantId: id, filter: any })).status).toBe(404);
    for (const [after, limit] of [[0, 101], [-1, 10], [100_000, 10]] as const) expect((await page("auditor", made.id, after, limit)).body).toEqual({ error: "audit_export_request_invalid" });
    expect((await page("auditor", made.id)).status).toBe(200);
    expect((await call("owner", "POST", `${base}/grants/${id}/revocation`, { reason: "Engagement ended" })).status).toBe(201);
    expect(await page("auditor", made.id, 100)).toEqual({ status: 403, body: { error: "audit_export_revoked" } });
    expect((await call("auditor", "POST", base, { grantId: id, filter: any })).body).toEqual({ error: "audit_export_revoked" });
    expect(await log(made.id)).toEqual(["audit_export.exported:null", ...Array(2).fill("audit_export.refused:not_found"), ...Array(3).fill("audit_export.refused:request_invalid"), "audit_export.read:served", "audit_export.refused:revoked"]);
    expect(await log(id)).toEqual(["audit_export.granted:null", "audit_export.refused:not_found", "audit_export.revoked:null", "audit_export.refused:revoked"]);
    // A grant that has run out, and an auditor who left the organisation.
    const later = createAuditExports(repository, { organizationId: ORG, subject: subject("auditor") }, { now: () => new Date(Date.now() + 31 * DAY) });
    const current = await freeze("auditor", await allow("auditor"));
    expect(await later.page(current.id, { after: 0, limit: 10 })).toEqual({ refused: "expired" });
    await admin`update memberships set removed_at = now(), role = 'removed' where organization_id = ${ORG} and user_id = ${personId("auditor")}`;
    expect((await page("auditor", current.id)).status).toBe(403);
    await admin`update memberships set removed_at = null, role = 'viewer' where organization_id = ${ORG} and user_id = ${personId("auditor")}`;
  });

  it("keeps a protected record out, and closes an export that already contained it", async () => {
    const id = await allow("auditor"), before = await freeze("auditor", id), without = await freeze("auditor", id, { subjectTypes: ["synthetic_review"] });
    expect((await call("controller", "POST", `${base}/protections`, { subjectId: "subject-3", protected: true, reason: "Synthetic legal hold" })).status).toBe(201);
    expect((await call("controller", "POST", `${base}/protections`, { subjectId: "subject-3", protected: true, reason: "Again" })).body).toEqual({ error: "audit_export_protection_unchanged" });
    expect(await page("auditor", before.id)).toEqual({ status: 403, body: { error: "audit_export_record_protected" } });
    expect((await page("auditor", without.id)).status).toBe(200);
    const after = await freeze("auditor", id);
    expect(after.manifest).toMatchObject({ rows: before.manifest.rows - 1, exclusions: ["outside_grant", "protected_record"] });
    await call("controller", "POST", `${base}/protections`, { subjectId: "subject-3", protected: false, reason: "Hold ended" });
    for (const made of [before, after]) expect((await page("auditor", made.id)).body.manifest.rows).toBe(made.manifest.rows);
  });

  it("shows a changed, missing or reordered source event instead of serving a different page", async () => {
    const id = await allow("auditor"), made = await freeze("auditor", id), from = `from audit_events where organization_id = '${ORG}'`;
    const refused = async () => {
      expect(await page("auditor", made.id)).toEqual({ status: 503, body: { error: "audit_export_source_changed" } });
      expect((await call("auditor", "POST", base, { grantId: id, filter: any })).body.error).toMatch(/^audit_export_source_event_(missing|changed)$/);
    };
    const payload = (to: string) => `update audit_events set payload = jsonb_set(payload, '{secret}', '"${to}"') where organization_id = '${ORG}' and sequence = 40`;
    await tampered(payload("CHANGED"), payload("RESTRICTED-40"), refused);
    await tampered(`create table kept as select * ${from} and sequence = 41; delete ${from} and sequence = 41`, "insert into audit_events select * from kept; drop table kept", refused);
    const swap = `update audit_events set sequence = -sequence where organization_id = '${ORG}' and sequence in (50, 51); update audit_events set sequence = 101 + sequence where organization_id = '${ORG}' and sequence in (-50, -51)`;
    await tampered("alter table audit_events drop constraint audit_events_chain; " + swap, swap, refused);
    expect((await page("auditor", made.id)).status).toBe(200);
  });

  it("limits an auditor to one project, and leaves out what names no project or another one", async () => {
    await admin`insert into domain_projects(organization_id, id) values (${ORG}, 'audit-a'), (${ORG}, 'audit-b'), (${OTHER}, 'audit-other')`;
    const model = (n: number) => `a0a0a0a0-0000-4000-8000-00000000000${n}`;
    await admin`insert into models(id, organization_id, project_id, name) values (${model(1)}, ${ORG}, 'audit-a', 'Model A'), (${model(2)}, ${ORG}, 'audit-b', 'Model B')`;
    const about: [string, string, object][] = [["project", "audit-a", {}], ["project", "audit-b", {}], ["model", model(1), {}], ["model", model(2), {}], ["dataset_upload", "file-1", { projectId: "audit-a" }], ["dataset_upload", "file-2", { projectId: "audit-b" }],
      ["dataset_upload", "file-3", {}], ["member", "someone", {}], ["project", "audit-a", { projectId: "audit-b" }], ["dataset_upload", "file-4", { projectId: "audit-other" }]];
    await repository.transaction(ORG, async state => { for (const [subjectType, subjectId, payload] of about) appendAuditEvent(state, { organizationId: ORG, actorId: personId("analyst"), kind: "synthetic.scoped", subjectType, subjectId, payload: { ...payload } }); });
    const kinds = { subjectTypes: ["project", "model", "dataset_upload", "member"] }, only = { kinds: ["synthetic.scoped"] };
    expect(await call("owner", "POST", `${base}/grants`, grantFor("auditor", { ...kinds, projectId: "audit-other" }))).toEqual({ status: 409, body: { error: "audit_export_project_unknown" } });
    const grant = await allow("auditor", { ...kinds, projectId: "audit-a" }), whole = await freeze("auditor", await allow("auditor", kinds), only), limited = await freeze("auditor", grant, only);
    expect(whole.manifest.rows).toBe(about.length); expect(whole.manifest).not.toHaveProperty("projectRef");
    // One event each that is the project, that is stored with it, and that names it. One event that contradicts itself is left out.
    expect(limited.manifest).toMatchObject({ rows: 3, coverage: "authorized_subset", exclusions: ["outside_grant"], source: null, projectRef: await digest("audit-subject", { exportId: limited.id, type: "project", id: "audit-a" }) });
    const read = await page("auditor", limited.id);
    expect(read.body.rows.map((row: { subjectType: string }) => row.subjectType)).toEqual(["project", "model", "dataset_upload"]); expect(read.body.rows[0].subjectRef).toBe(limited.manifest.projectRef);
    expect(JSON.stringify(read.body)).not.toMatch(/audit-a|audit-b/);
    expect(await verifyExport(limited.manifest, read.body.rows, limited.manifestDigest)).toMatchObject({ ok: true });
    // What an event was about may be deleted later. The export stays what it was.
    await admin`delete from models where id = ${model(1)}`;
    expect(await page("auditor", limited.id)).toEqual(read);
    expect((await freeze("auditor", grant, only)).manifest.rows).toBe(2);
    // The grant is on the record with its project, and ending it closes the export.
    expect((await call("auditor", "GET", base)).body.grants.find((row: { grantId: string }) => row.grantId === grant)).toMatchObject({ projectId: "audit-a" });
    await call("owner", "POST", `${base}/grants/${grant}/revocation`, { reason: "Done" });
    expect((await page("auditor", limited.id)).status).toBe(403);
  });

  it("lets only an owner or admin decide, never for themselves, and shows an auditor only their own", async () => {
    for (const who of ["analyst", "auditor"] as const) {
      expect((await call(who, "POST", `${base}/grants`, grantFor("second"))).status).toBe(404);
      expect((await call(who, "POST", `${base}/protections`, { subjectId: "x", protected: true, reason: "x" })).status).toBe(404);
    }
    expect((await call("owner", "POST", `${base}/grants`, grantFor("owner"))).body).toEqual({ error: "audit_export_independence_required" });
    expect((await call("owner", "POST", `${base}/grants`, grantFor("auditor", { until: at(120) }))).body).toEqual({ error: "audit_export_period_invalid" });
    expect((await call("owner", "POST", `${base}/grants`, grantFor("auditor", { auditorId: personId("auditor", OTHER) }))).body).toEqual({ error: "audit_export_auditor_not_a_member" });
    expect((await call("owner", "POST", `${base}/grants`, grantFor("auditor"), null)).body).toEqual({ error: "idempotency_key_required" });
    const same = [await call("owner", "POST", `${base}/grants`, grantFor("second", { until: at(5).slice(0, 11) + "00:00:00Z", from: "2026-12-01T00:00:00Z" }), "one"), await call("owner", "POST", `${base}/grants`, grantFor("second", { until: at(5).slice(0, 11) + "00:00:00Z", from: "2026-12-01T00:00:00Z" }), "one")];
    expect(same[1]!.body).toEqual(same[0]!.body);
    const own = (await call("second", "GET", base)).body;
    expect(own.grants.map((grant: { grantId: string }) => grant.grantId)).toEqual([same[0]!.body.id]);
    expect(own.readerId).toBe(personId("second"));
    expect(own.exports).toEqual([]);
    expect(own).not.toHaveProperty("protectedSubjectIds");
    expect((await call("owner", "GET", base)).body.grants.length).toBeGreaterThan(5);
    // The organization's own feed shows these records to administrators only.
    const feed = async (who: Person) => (await call(who, "GET", "/v1/audit")).body.items.filter((item: { subjectType: string }) => item.subjectType === "audit_export").length;
    expect([await feed("owner") > 0, await feed("auditor")]).toEqual([true, 0]);
  });

  it("keeps the other organization out, and the database refuses what the service would", async () => {
    const id = await allow("auditor"), made = await freeze("auditor", id), stranger = createAuditExports(repository, { organizationId: OTHER, subject: subject("auditor", OTHER) });
    expect(await stranger.page(made.id, { after: 0, limit: 10 })).toEqual({ refused: "not_found" });
    expect((await stranger.list()).exports).toEqual([]);
    const as = <T>(org: string, work: (sql: postgres.TransactionSql) => Promise<T>) => direct.begin(async sql => { await sql`select set_config('gefi.organization_id', ${org}, true)`; return work(sql); });
    expect(await as(OTHER, sql => sql`select 1 from domain_audit_export_records`)).toHaveLength(0);
    await expect(as(ORG, sql => sql`update domain_audit_export_records set record = '{}'`)).rejects.toThrow("append-only");
    await expect(as(ORG, sql => sql`delete from domain_audit_export_records`)).rejects.toThrow("append-only");
    const forge = (kind: string, actor: Person, name: string, record: postgres.JSONValue) => as(ORG, sql => sql`insert into domain_audit_export_records(id, organization_id, sequence, kind, subject_id, actor_id, record, record_digest, previous_digest, idempotency_key, input_hash, created_at)
      select gen_random_uuid(), organization_id, sequence + 1, ${kind}, ${name}, ${personId(actor)}, ${sql.json(record)}, ${"a".repeat(64)}, record_digest, ${`forged-${kind}-${actor}`}, ${"a".repeat(64)}, now() from domain_audit_export_records where organization_id = ${ORG} order by sequence desc limit 1`);
    await expect(forge("granted", "analyst", "g", {})).rejects.toThrow("only an owner or admin");
    await expect(forge("granted", "owner", "g", { auditorId: personId("owner") })).rejects.toThrow("nobody grants themselves");
    await expect(forge("revoked", "owner", "missing", {})).rejects.toThrow("names a grant");
    await expect(forge("released", "owner", "never-protected", {})).rejects.toThrow("protected or released once");
    await expect(forge("exported", "second", "e", { grantId: id })).rejects.toThrow("needs a current grant");
    // The chain verifier reads as the operator, not as the application role.
    process.env.PGUSER = "gefi";
    const report = await verifyAuditChains(url!).finally(() => { process.env.PGUSER = DATABASE_ROLES.application; });
    expect(report.ok).toBe(true);
    if (process.env.TEST_AUDIT_EXPORT_HANDOFF) writeFileSync(process.env.TEST_AUDIT_EXPORT_HANDOFF, JSON.stringify(made));
  });
});
