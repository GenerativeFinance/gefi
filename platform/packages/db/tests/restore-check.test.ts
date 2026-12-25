// Scheduled restore check (#1285): a real pg_dump restored into an isolated release-validation-* database.
// The admin URL names a disposable cluster; the source database and every restored copy live inside it.
//   TEST_RESTORE_CHECK_ADMIN_URL=postgres://user@127.0.0.1:5432/postgres  [TEST_RESTORE_CHECK_PG_BIN=/usr/lib/postgresql/16/bin]
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deliverRestoreNotification, latestPassing, restoreNotification, runRestoreCheck,
  type AuditChainVerifier, type RestoreCheckRecord,
} from "../src/restore-check.js";

const run = promisify(execFile);
const adminUrl = process.env.TEST_RESTORE_CHECK_ADMIN_URL;
const pgBin = process.env.TEST_RESTORE_CHECK_PG_BIN;
const tool = (name: string) => pgBin ? join(pgBin, name) : name;
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const SOURCE = "gefi_restore_check_source_test";
const chainOk: AuditChainVerifier = async () => ({ verifier: "stub-chain-verifier", ok: true, detail: "chain intact" });
const at = (minute: number) => () => new Date(Date.UTC(2026, 11, 14, 12, minute));

/** The rows here have no organisation and the verifier is a stub, so any well-formed chain columns do. */
const ZEROS = "0".repeat(64);

describe.skipIf(!adminUrl)("scheduled restore check against a restored pg_dump", () => {
  let admin: ReturnType<typeof postgres>, source: ReturnType<typeof postgres>, dir: string, sourceUrl: string;
  let n = 0;
  const dump = async () => {
    const file = join(dir, `backup-${++n}.dump`);
    await run(tool("pg_dump"), ["--format=custom", "--no-owner", "--file", file, "--dbname", sourceUrl]);
    return { id: `stub-backup-${n}`, file };
  };
  const auditIds = async () => (await source<{ id: string }[]>`select id::text from audit_events order by created_at, id`).map(row => row.id);
  // audit_events is append-only by trigger. Tampering is simulated as a superuser would do it: triggers off, one transaction.
  const tamper = (edit: (tx: postgres.TransactionSql) => Promise<unknown>) => source.begin(async tx => {
    await tx`set local session_replication_role = replica`;
    await edit(tx);
  });
  const leftover = async () => (await admin`select datname from pg_database where datname like 'release-validation-%'`).map(row => row.datname);

  beforeAll(async () => {
    admin = postgres(adminUrl!, { max: 1, onnotice: () => undefined });
    await admin.unsafe(`drop database if exists ${SOURCE} with (force)`);
    await admin.unsafe(`create database ${SOURCE}`);
    const url = new URL(adminUrl!); url.pathname = `/${SOURCE}`; sourceUrl = url.toString();
    source = postgres(sourceUrl, { max: 1, onnotice: () => undefined });
    await migrate(drizzle(source), { migrationsFolder });
    await source`insert into audit_events (kind, subject_type, subject_id, payload, created_at, sequence, previous_hash, hash) values
      ('seed', 'fixture', 'synthetic-1', '{"n":1}', '2026-12-01T00:00:00Z', 1, ${ZEROS}, ${ZEROS}),
      ('read', 'fixture', 'synthetic-1', '{"n":2}', '2026-12-01T00:01:00Z', 1, ${ZEROS}, ${ZEROS}),
      ('read', 'fixture', 'synthetic-2', '{"n":3}', '2026-12-01T00:02:00Z', 1, ${ZEROS}, ${ZEROS})`;
    dir = await mkdtemp(join(tmpdir(), "gefi-restore-check-"));
  }, 60_000);
  afterAll(async () => {
    await source?.end({ timeout: 1 });
    await admin?.unsafe(`drop database if exists ${SOURCE} with (force)`);
    await admin?.end({ timeout: 1 });
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  const records: RestoreCheckRecord[] = [];
  const check = async (backup: { id: string; file: string; sha256?: string }, minute: number, verify: AuditChainVerifier | undefined = chainOk) => {
    const record = await runRestoreCheck({ adminUrl: adminUrl!, backup, previous: latestPassing(records), verifyAuditChain: verify, pgBin, now: at(minute) });
    records.push(record);
    expect(record.restoredCopyDropped).toBe(true);
    expect(await leftover()).toEqual([]);
    return record;
  };

  it("sets the baseline from the first backup: migrations at head, audit chain verified, copy dropped", async () => {
    const record = await check(await dump(), 0);
    expect(record).toMatchObject({ status: "passed", reasons: [], baseline: true, previousPassing: null,
      chain: { status: "passed", verifier: "stub-chain-verifier" } });
    expect(record.migrations).toMatchObject({ atHead: true, pendingBeforeMigrator: 0 });
    expect(record.migrations!.applied).toEqual(record.migrations!.expected);
    expect(record.rowCounts.audit_events).toBe(3);
    expect(record.backup.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(record.target).toMatch(/^release-validation-restore-stub-backup-1-/);
  }, 60_000);

  it("is blocked, never passed, while the #1275 chain verifier is unavailable", async () => {
    const record = await runRestoreCheck({ adminUrl: adminUrl!, backup: await dump(), previous: latestPassing(records), pgBin, now: at(1) });
    expect(record.status).toBe("blocked");
    expect(record.reasons).toEqual(["audit_chain_verifier_unavailable:#1275"]);
    expect(record.audit).toMatchObject({ continuous: true, retained: 3, appended: 0 });
    expect(latestPassing([...records, record])).toBe(records.at(-1));
  }, 60_000);

  it("passes against the previous passing check when audit rows are only appended", async () => {
    await source`insert into audit_events (kind, subject_type, subject_id, payload, created_at, sequence, previous_hash, hash)
      values ('read', 'fixture', 'synthetic-3', '{"n":4}', '2026-12-01T00:03:00Z', 1, ${ZEROS}, ${ZEROS})`;
    const record = await check(await dump(), 2);
    expect(record).toMatchObject({ status: "passed", baseline: false, previousPassing: { backupId: records[0].backup.id },
      audit: { continuous: true, retained: 3, appended: 1, firstDifference: null }, fellSincePrevious: [] });
  }, 60_000);

  it("fails naming the audit event when a retained audit row was edited", async () => {
    const [, second] = await auditIds();
    await tamper(tx => tx`update audit_events set payload = '{"n":"edited"}' where id = ${second}`);
    const record = await check(await dump(), 3);
    expect(record.status).toBe("failed");
    expect(record.reasons).toContain(`audit_row_changed:${second}`);
    expect(record.audit).toMatchObject({ continuous: false, firstDifference: `audit_row_changed:${second}` });
    await tamper(tx => tx`update audit_events set payload = '{"n":2}' where id = ${second}`);
  }, 60_000);

  it("fails naming the event, and reports the table whose count fell, when an audit row is deleted", async () => {
    const [first] = await auditIds();
    const [{ saved }] = await source`select to_jsonb(a)::text as saved from audit_events a where id = ${first}`;
    await tamper(tx => tx`delete from audit_events where id = ${first}`);
    const record = await check(await dump(), 4);
    expect(record.status).toBe("failed");
    expect(record.reasons[0]).toMatch(/^audit_row_(missing|reordered_or_missing):/);
    expect(record.reasons[0]).toContain(first);
    expect(record.fellSincePrevious).toEqual([{ table: "audit_events", previous: 4, current: 3 }]);
    await tamper(tx => tx.unsafe("insert into audit_events select * from jsonb_populate_record(null::audit_events, $1::jsonb)", [saved]));
  }, 60_000);

  it("fails naming the migration when the restored history is not this revision's", async () => {
    await source`insert into drizzle.__drizzle_migrations (hash, created_at) values ('foreign-migration', 99999999999999)`;
    const record = await check(await dump(), 5);
    expect(record.status).toBe("failed");
    expect(record.reasons).toContain("migrations_not_at_head:extra_applied_1");
    expect(record.migrations!.atHead).toBe(false);
    await source`delete from drizzle.__drizzle_migrations where hash = 'foreign-migration'`;
  }, 60_000);

  it("fails when the #1275 verifier rejects the restored chain", async () => {
    const tampered: AuditChainVerifier = async () => ({ verifier: "stub-chain-verifier", ok: false, detail: "hash_mismatch_at:3" });
    const record = await check(await dump(), 6, tampered);
    expect(record).toMatchObject({ status: "failed", chain: { status: "failed", detail: "hash_mismatch_at:3" } });
    expect(record.reasons).toContain("audit_chain_invalid:hash_mismatch_at:3");
  }, 60_000);

  it("fails naming the backup when it is missing, unreadable or not the declared bytes", async () => {
    const missing = await check({ id: "stub-missing", file: join(dir, "absent.dump") }, 7);
    expect(missing).toMatchObject({ status: "failed", reasons: ["backup_missing:stub-missing"], migrations: null });
    const garbage = join(dir, "garbage.dump");
    await writeFile(garbage, "PGDMP but not really a custom-format archive");
    const unreadable = await check({ id: "stub-unreadable", file: garbage }, 8);
    expect(unreadable).toMatchObject({ status: "failed", reasons: ["backup_unreadable:stub-unreadable"], migrations: null });
    const good = await dump();
    const mismatch = await check({ ...good, sha256: "0".repeat(64) }, 9);
    expect(mismatch).toMatchObject({ status: "failed", reasons: [`backup_digest_mismatch:${good.id}`] });
  }, 60_000);

  it("compares later checks with the last passing one, not with failures in between", async () => {
    const record = await check(await dump(), 10);
    expect(record).toMatchObject({ status: "passed", previousPassing: { checkedAt: records[1].checkedAt } });
    await expect(runRestoreCheck({ adminUrl: adminUrl!, backup: await dump(), previous: records[2], pgBin }))
      .rejects.toThrow("previous_record_not_passing");
  }, 60_000);
  it("restores a backup whose full identifier exceeds PostgreSQL's name limit", async () => {
    const backup = { ...await dump(), id: "synthetic-postgres-backup-" + "a".repeat(64) };
    const record = await check(backup, 11);
    expect(record).toMatchObject({ status: "passed", backup: { id: backup.id } });
    expect(Buffer.byteLength(record.target)).toBeLessThanOrEqual(63);
  }, 60_000);

  it("isolates two restores of the same backup started in the same second", async () => {
    const backup = await dump();
    const opts = { adminUrl: adminUrl!, backup, previous: null, pgBin, now: at(12), verifyAuditChain: chainOk };
    const results = await Promise.allSettled([runRestoreCheck(opts), runRestoreCheck(opts)]);
    for (const result of results) {
      expect(result).toMatchObject({ status: "fulfilled", value: { status: "passed", restoredCopyDropped: true } });
    }
    const targets = results.flatMap(result => result.status === "fulfilled" ? [result.value.target] : []);
    expect(new Set(targets).size).toBe(2);
    expect(await leftover()).toEqual([]);
  }, 60_000);
});

describe("restore-check notification (stub transport only)", () => {
  const record = (minute: number, status: RestoreCheckRecord["status"], reasons: string[] = []) => ({
    schema: "gefi.restore-check/v1", checkedAt: new Date(Date.UTC(2026, 11, 14, 0, minute)).toISOString(), status, reasons, baseline: false,
    backup: { id: `stub-${minute}`, file: "x", declaredSha256: null, sha256: null, bytes: null }, target: "t", migrations: null,
    rowCounts: {}, tableDigests: {}, fellSincePrevious: [], audit: null, chain: { status: "blocked", verifier: null, detail: "" },
    previousPassing: null, reconciliation: null, columns: null, restoredCopyDropped: true,
  }) as RestoreCheckRecord;
  const schedule = { intervalMinutes: 60, graceMinutes: 15 };
  const now = (minute: number) => new Date(Date.UTC(2026, 11, 14, 0, minute));

  it("notifies on a failed latest check, naming the backup and reasons", () => {
    const note = restoreNotification([record(0, "passed"), record(60, "failed", ["backup_unreadable:stub-60"])], schedule, now(61));
    expect(note).toMatchObject({ kind: "failed", subject: "GeFi staging restore check failed: stub-60", record: { backupId: "stub-60" } });
    expect(note!.body).toContain("backup_unreadable:stub-60");
  });
  it("notifies on a missed check after interval plus grace, and when none was ever recorded", () => {
    expect(restoreNotification([record(0, "passed")], schedule, now(75))).toBeNull();
    expect(restoreNotification([record(0, "passed")], schedule, now(76))).toMatchObject({ kind: "missed", record: { backupId: "stub-0" } });
    expect(restoreNotification([], schedule, now(0))).toMatchObject({ kind: "missed", record: null });
  });
  it("does not treat blocked or inconclusive as failures", () => {
    expect(restoreNotification([record(0, "blocked", ["audit_chain_verifier_unavailable:#1275"])], schedule, now(10))).toBeNull();
    expect(restoreNotification([record(0, "inconclusive")], schedule, now(10))).toBeNull();
  });
  it("sends nothing without an authorized transport, and records a stub delivery with its time", async () => {
    const note = restoreNotification([], schedule, now(0))!;
    expect(await deliverRestoreNotification(note, null))
      .toEqual({ sent: false, at: null, transport: "none", detail: "notification_delivery_unauthorized:#1282" });
    const sent: unknown[] = [];
    const stub = { name: "stub", send: async (n: unknown) => { sent.push(n); return { at: "2026-12-14T00:00:05.000Z" }; } };
    expect(await deliverRestoreNotification(note, stub)).toEqual({ sent: true, at: "2026-12-14T00:00:05.000Z", transport: "stub", detail: "delivered" });
    expect(sent).toEqual([note]);
    const broken = { name: "stub", send: async () => { throw new Error("smtp down"); } };
    expect(await deliverRestoreNotification(note, broken)).toMatchObject({ sent: false, detail: "delivery_failed:smtp down" });
  });
  it("refuses an invalid schedule", () => {
    expect(() => restoreNotification([], { intervalMinutes: 0, graceMinutes: 0 }, now(0))).toThrow("restore_schedule_invalid");
  });
});
