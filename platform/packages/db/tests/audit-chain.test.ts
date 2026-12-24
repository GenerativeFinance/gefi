// #1275: the audit hash chain in PostgreSQL: the chain migration over existing rows, concurrent writers through the repository,
// tampering as a superuser would do it, and the same chains read back from a pg_restore copy. Synthetic rows only.
//   TEST_AUDIT_CHAIN_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appendAuditEvent } from "@gefi/audit-events";
import { chainHeads, verifyAuditChains, verifyRestoredAuditChains, type AuditChainReport } from "../src/audit-chain";
import { addedColumns, auditContinuity, backfilledColumns, reconcileDatabase, tableColumns } from "../src/recovery-driver";
import { postgresRepository } from "../src/repository";

const url = process.env.TEST_AUDIT_CHAIN_DATABASE_URL, restoreUrl = process.env.RESTORE_AUDIT_CHAIN_DATABASE_URL;
const id = (n: number) => `12750000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** HISTORY has events from before the chain migration, BUSY and QUIET do not. */
const HISTORY = id(1), BUSY = id(2), QUIET = id(3), MODEL = id(10), ARTIFACT = id(11), REVIEW = id(12), DECISION = id(13);
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const cli = fileURLToPath(new URL("../src/audit-chain-cli.ts", import.meta.url));
const tsx = createRequire(new URL("../../../apps/api/package.json", import.meta.url)).resolve("tsx");
const chainOf = (report: AuditChainReport, organization: string) => report.organizations.find(row => row.organizationId === organization)!;

describe.skipIf(!url)("audit chain against PostgreSQL", () => {
  let sql: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, scratch: string;
  const event = (organizationId: string, n: number) => ({ organizationId, actorId: "synthetic-actor", kind: "fixture.event",
    subjectType: "fixture", subjectId: String(n), payload: { n, text: "é \"quoted\" \\ \u2028", nested: { b: [1.5, null], a: true } } });
  const append = (organization: string, n: number) => repo.transaction(organization, async state => { appendAuditEvent(state, event(organization, n)); });
  /** Runs `edit` with triggers and foreign keys off, verifies in the same database, then restores the rows. */
  async function tampered(tables: string[], edit: () => Promise<unknown>, heads = {}) {
    for (const table of tables) await sql.unsafe(`create table "${table}_saved" as table "${table}"`);
    // PostgreSQL would refuse an unchained event, so whoever adds one has removed that constraint first.
    await sql`set session_replication_role = replica`;
    await sql`alter table audit_events drop constraint audit_events_chained`;
    try {
      await edit();
      return await verifyAuditChains(url!, heads);
    } finally {
      for (const table of tables) await sql.unsafe(`delete from "${table}"; insert into "${table}" table "${table}_saved"; drop table "${table}_saved"`);
      await sql`alter table audit_events add constraint audit_events_chained check (sequence is not null) not valid`;
      await sql`set session_replication_role = origin`;
      expect((await verifyAuditChains(url!)).ok).toBe(true);
    }
  }

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 1, onnotice: () => undefined });
    await sql.unsafe("drop schema public cascade; create schema public; drop schema if exists drizzle cascade");
    // Everything before the chain migration, then rows as the earlier writers left them.
    scratch = mkdtempSync(join(tmpdir(), "gefi-audit-chain-"));
    const before = join(scratch, "drizzle");
    cpSync(migrationsFolder, before, { recursive: true });
    const journal = JSON.parse(readFileSync(join(before, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const own = journal.entries.findIndex(entry => entry.tag.endsWith("_audit_chain"));
    expect(own).toBeGreaterThan(0);
    writeFileSync(join(before, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, own) }));
    await migrate(drizzle(sql), { migrationsFolder: before });
    await sql`insert into organizations(id, name, slug) values (${HISTORY}, 'History', 'history'), (${BUSY}, 'Busy', 'busy'), (${QUIET}, 'Quiet', 'quiet')`;
    // Two rows share a time, one is later than now, and two have no organisation.
    await sql`insert into audit_events(id, organization_id, actor_id, kind, subject_type, subject_id, payload, created_at) values
      (${id(101)}, ${HISTORY}, 'a', 'old', 'fixture', '1', '{"n":1.50,"s":"é"}', '2026-12-01T00:00:00.123456Z'),
      (${id(103)}, ${HISTORY}, null, 'old', 'fixture', '3', '{}', '2026-12-02T00:00:00Z'),
      (${id(102)}, ${HISTORY}, 'a', 'old', 'fixture', '2', '{}', '2026-12-02T00:00:00Z'),
      (${id(104)}, ${HISTORY}, 'a', 'old', 'fixture', '4', '{}', now() + interval '1 hour'),
      (${id(105)}, null, 'a', 'old', 'fixture', '5', '{}', '2026-12-01T00:00:00Z'),
      (${id(106)}, null, 'a', 'old', 'fixture', '6', '{}', '2026-12-01T00:00:01Z')`;
    repo = postgresRepository(url!);
  }, 60_000);
  afterAll(async () => { await repo?.close(); await sql?.end(); if (scratch) rmSync(scratch, { recursive: true, force: true }); });

  it("refuses to seal under a role that row-level security binds, and leaves the database as it was", async () => {
    const role = `gefi_chain_probe_${process.pid}`;
    await sql.unsafe(`create role ${role} nologin; grant usage on schema public to ${role}; grant all on audit_events to ${role}`);
    try {
      const seal = readFileSync(join(migrationsFolder, readdirSync(migrationsFolder).find(name => name.endsWith("_audit_chain.sql"))!), "utf8").split("--> statement-breakpoint").at(-1)!;
      await expect(sql.begin(async tx => { await tx.unsafe(`set local role ${role}`); await tx.unsafe(seal); }))
        .rejects.toThrow("must bypass row-level security");
      expect((await sql`select count(*)::int as n from audit_events`)[0]!.n).toBe(6);
    } finally { await sql.unsafe(`drop owned by ${role}; drop role ${role}`); }
  });

  it("seals existing events without changing them, and starts no chain where there were none", async () => {
    const before = await reconcileDatabase(url!), columns = await tableColumns(url!, ["audit_events"]);
    const rows = await sql`select * from audit_events order by id`;
    await migrate(drizzle(sql), { migrationsFolder });
    const kept = await sql`select * from audit_events where kind <> 'audit.chain.sealed' order by id`;
    expect(kept.map(({ sequence, previous_hash, hash, ...row }) => { expect([sequence, previous_hash, hash]).toEqual([null, null, null]); return row; }))
      .toEqual([...rows]);
    const seals = await sql`select organization_id, sequence, payload->>'sealedEvents' as sealed from audit_events where kind = 'audit.chain.sealed' order by organization_id`;
    expect([...seals]).toEqual([{ organization_id: HISTORY, sequence: 1, sealed: "4" }, { organization_id: null, sequence: 1, sealed: "2" }]);
    // The recovery driver sees two appended rows, no rewrite and no backfill.
    const added = addedColumns(columns, await tableColumns(url!, ["audit_events"]));
    expect(added).toMatchObject({ audit_events: ["hash", "previous_hash", "sequence"] });
    expect(await backfilledColumns(url!, added, { audit_events: before.auditEventIds })).toEqual([]);
    expect(auditContinuity(before, await reconcileDatabase(url!, undefined, added))).toMatchObject({ continuous: true, appended: 2 });
    expect((await sql`select relforcerowsecurity as forced from pg_class where relname = 'audit_events'`)[0]!.forced).toBe(true);

    const report = await verifyAuditChains(url!);
    expect(report.ok, JSON.stringify(report)).toBe(true);
    expect(chainOf(report, HISTORY)).toMatchObject({ intactThrough: 1, unchained: 4 });
    expect(chainOf(report, BUSY)).toMatchObject({ intactThrough: 0, unchained: 0, head: null });
    expect(report.withoutOrganization).toMatchObject({ ok: true, unchained: 2 });
  });

  it("keeps one gapless chain per organisation under concurrent writers from two processes' pools", async () => {
    const second = postgresRepository(url!);
    try {
      await Promise.all(Array.from({ length: 24 }, (_, n) => (n % 2 ? repo : second).transaction(n % 3 ? BUSY : HISTORY, async state => {
        appendAuditEvent(state, event(n % 3 ? BUSY : HISTORY, n));
      })));
    } finally { await second.close(); }
    const report = await verifyAuditChains(url!);
    expect(report.ok, JSON.stringify(report)).toBe(true);
    expect(chainOf(report, BUSY).intactThrough).toBe(16);
    expect(chainOf(report, HISTORY).intactThrough).toBe(9);
    expect(chainOf(report, QUIET).intactThrough).toBe(0);
  });

  it("leaves no gap when a transaction fails after appending", async () => {
    await expect(repo.transaction(BUSY, async state => { appendAuditEvent(state, event(BUSY, 90)); throw new Error("synthetic failure"); }))
      .rejects.toThrow("synthetic failure");
    await append(BUSY, 91);
    expect(chainOf(await verifyAuditChains(url!), BUSY)).toMatchObject({ ok: true, intactThrough: 17 });
  });

  it("records the digest of each decision row in the transaction that writes it", async () => {
    await sql`insert into models(id, organization_id, name, version) values (${MODEL}, ${QUIET}, 'Synthetic', 1)`;
    await sql`insert into artifacts(id, organization_id, model_id, kind, model_version, content, sha256, media_type, created_by)
      values (${ARTIFACT}, ${QUIET}, ${MODEL}, 'export', 1, '{}', ${"44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"}, 'application/json', 'synthetic')`;
    await sql`insert into governance_reviews(id, organization_id, model_id, artifact_id, scope_hash, scope, requested_by, reviewer_ids, reason)
      values (${REVIEW}, ${QUIET}, ${MODEL}, ${ARTIFACT}, ${"0".repeat(64)}, '{}', 'a', '["b"]', 'synthetic')`;
    await repo.transaction(QUIET, async state => {
      const row = { id: DECISION, organizationId: QUIET, reviewId: REVIEW, actorId: "b", kind: "decision.recorded", reason: "synthetic", payload: { decision: "approve", scopeHash: "0".repeat(64) }, createdAt: new Date() };
      state.governanceEvents.push(row);
      appendAuditEvent(state, { ...event(QUIET, 1), record: { table: "governance_events", row } });
    });
    // The cash suite does the same for a cash review decision, whose parents only a real run can supply.
    expect(chainOf(await verifyAuditChains(url!), QUIET)).toMatchObject({ ok: true, intactThrough: 1 });
  });

  it.each<[string, string[], string, number, string, () => Promise<unknown>]>([
    ["an edited payload", ["audit_events"], BUSY, 5, "event_changed", () => sql`update audit_events set payload = '{}' where organization_id = ${BUSY} and sequence = 5`],
    ["a time moved by one microsecond", ["audit_events"], BUSY, 5, "event_changed", () => sql`update audit_events set created_at = created_at + interval '1 microsecond' where organization_id = ${BUSY} and sequence = 5`],
    ["a deleted event", ["audit_events"], BUSY, 5, "event_missing", () => sql`delete from audit_events where organization_id = ${BUSY} and sequence = 5`],
    ["an event given to another organisation", ["audit_events"], BUSY, 5, "event_missing", () => sql`update audit_events set organization_id = ${QUIET}, sequence = 2 where organization_id = ${BUSY} and sequence = 5`],
    ["an edited event from before the chain", ["audit_events"], HISTORY, 0, "sealed_history_changed", () => sql`update audit_events set payload = '{}' where id = ${id(101)}`],
    ["a deleted event from before the chain", ["audit_events"], HISTORY, 0, "sealed_history_changed", () => sql`delete from audit_events where id = ${id(103)}`],
    ["an event added outside the chain", ["audit_events"], BUSY, 0, "unchained_event", () => sql`insert into audit_events(organization_id, kind, subject_type, subject_id, payload) values (${BUSY}, 'x', 'x', 'x', '{}')`],
    ["an edited governance decision", ["governance_events"], QUIET, 1, "record_changed", () => sql`update governance_events set reason = 'edited' where id = ${DECISION}`],
    ["a deleted governance decision", ["governance_events"], QUIET, 1, "record_missing", () => sql`delete from governance_events where id = ${DECISION}`],
  ])("finds %s in its organisation", async (_name, tables, organization, sequence, reason, edit) => {
    const report = await tampered(tables, edit);
    expect(report.ok).toBe(false);
    expect(chainOf(report, organization).broken).toMatchObject({ sequence, reason });
  });

  it("finds an edited event that has no organisation", async () => {
    const report = await tampered(["audit_events"], () => sql`update audit_events set payload = '{"x":1}' where id = ${id(105)}`);
    expect(report.organizations.every(row => row.ok)).toBe(true);
    expect(report.withoutOrganization.broken).toMatchObject({ sequence: 0, reason: "sealed_history_changed" });
  });

  it("finds events cut from the end only against earlier heads", async () => {
    const heads = chainHeads(await verifyAuditChains(url!));
    const cut = () => sql`delete from audit_events where organization_id = ${BUSY} and sequence > 10`;
    expect((await tampered(["audit_events"], cut)).ok).toBe(true);
    expect(chainOf(await tampered(["audit_events"], cut, heads), BUSY).broken).toMatchObject({ sequence: 11, reason: "head_missing" });
  });

  it("refuses in PostgreSQL a repeated sequence, a half-filled chain row, and an update or delete", async () => {
    const insert = (sequence: number | null, hash: string | null) => sql`insert into audit_events(organization_id, kind, subject_type, subject_id, payload, sequence, previous_hash, hash)
      values (${BUSY}, 'x', 'x', 'x', '{}', ${sequence}, ${hash}, ${hash})`;
    await expect(insert(5, "a".repeat(64))).rejects.toMatchObject({ code: "23505" });
    await expect(insert(99, null)).rejects.toMatchObject({ code: "23514" });
    await expect(insert(99, "not-a-hash")).rejects.toMatchObject({ code: "23514" });
    await expect(sql`update audit_events set sequence = 99 where organization_id = ${BUSY} and sequence = 5`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`delete from audit_events where organization_id = ${BUSY}`).rejects.toMatchObject({ code: "23514" });
  });

  it("refuses an event from an API older than the chain, so a rollback cannot break it", async () => {
    // The insert of the version before migration 0038. It names no chain column.
    const head = chainOf(await verifyAuditChains(url!), BUSY).head;
    await expect(sql`insert into audit_events(id, organization_id, actor_id, kind, subject_type, subject_id, payload, created_at)
      values (${id(200)}, ${BUSY}, 'a', 'old', 'fixture', '1', '{}', now())`).rejects.toMatchObject({ code: "23514", constraint_name: "audit_events_chained" });
    expect(chainOf(await verifyAuditChains(url!), BUSY)).toMatchObject({ ok: true, head });
  });

  it("refuses to verify as a role that would see no rows", async () => {
    const role = `gefi_chain_reader_${process.pid}`;
    await sql.unsafe(`create role ${role} login password 'fixture-only'; grant usage on schema public to ${role}; grant select on all tables in schema public to ${role}`);
    try {
      const reader = new URL(url!); reader.username = role; reader.password = "fixture-only";
      await expect(verifyAuditChains(reader.toString())).rejects.toThrow("audit_chain_role_must_bypass_row_security");
    } finally { await sql.unsafe(`drop owned by ${role}; drop role ${role}`); }
  });

  it("gives operators the report, an exit status, and a comparison with a saved report", async () => {
    const run = (...args: string[]) => promisify(execFile)(process.execPath, ["--import", tsx, cli, ...args],
      { env: { ...process.env, AUDIT_CHAIN_DATABASE_URL: url! } }).then(done => ({ code: 0, ...done }), error => error as { code: number; stdout: string; stderr: string });
    const first = await run();
    expect(first.stderr).toContain(`${BUSY}: intact through 17`);
    expect(first.code).toBe(0);
    const saved = join(scratch, "report.json"), report = JSON.parse(first.stdout) as AuditChainReport;
    writeFileSync(saved, first.stdout);
    expect((await run("--heads", saved)).code).toBe(0);
    chainOf(report, BUSY).head!.sequence = 18;
    writeFileSync(saved, JSON.stringify(report));
    const cut = await run("--heads", saved);
    expect([cut.code, cut.stderr]).toEqual([1, expect.stringContaining(`${BUSY}: broken at 18 (head_missing)`)]);
    expect((await run("--unknown")).code).toBe(3);
  }, 30_000);
});

describe.skipIf(!restoreUrl)("audit chain after pg_restore", () => {
  it("verifies every chain, as the scheduled restore check does", async () => {
    const report = await verifyAuditChains(restoreUrl!);
    expect([HISTORY, BUSY, QUIET].map(organization => chainOf(report, organization).intactThrough)).toEqual([9, 17, 1]);
    expect(await verifyRestoredAuditChains(restoreUrl!)).toEqual({ verifier: "gefi.audit-chain/v1", ok: true, detail: "3 organisation chains intact" });
  });

  it("continues a restored chain", async () => {
    const repo = postgresRepository(restoreUrl!);
    try {
      await repo.transaction(BUSY, async state => { appendAuditEvent(state, { organizationId: BUSY, actorId: null, kind: "fixture.event", subjectType: "fixture", subjectId: "after-restore", payload: {} }); });
    } finally { await repo.close(); }
    expect(chainOf(await verifyAuditChains(restoreUrl!), BUSY)).toMatchObject({ ok: true, intactThrough: 18 });
  });
});
