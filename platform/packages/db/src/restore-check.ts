// Scheduled restore check for a staging backup (#1285). One run restores one backup into an isolated
// release-validation-* database, brings it to this revision's migration head, compares it with the previous passing check
// and verifies the audit hash chain, then drops the copy. The result is a dated record; nothing here schedules, deploys or
// sends anything by itself.
//
// It imports the recovery driver's reconciliation (#93, written by #1275's owner) and does not edit it.
// `postgresRecoveryDriver().restore` is not used: its snapshot index lives in process memory, and a scheduled check
// starts from a backup file and the previous check's record instead.
import { createHash, randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import postgres from "postgres";
import {
  addedColumns, auditContinuity, backfilledColumns, reconcileDatabase, tableColumns, targetUrl, type Reconciliation,
} from "./recovery-driver.js";

const run = promisify(execFile);
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const defaultMigrations = fileURLToPath(new URL("../drizzle", import.meta.url));

export const RESTORE_CHECK_SCHEMA = "gefi.restore-check/v1" as const;
/** The #1289 status vocabulary. A check that could not reach a verdict is never `passed`. */
export type RestoreStatus = "not_run" | "blocked" | "failed" | "passed" | "inconclusive";

export type ChainVerification = { verifier: string; ok: boolean; detail: string };
/** The #1275 audit hash-chain verifier, run against the restored copy. Absent until #1275 merges. */
export type AuditChainVerifier = (restoredUrl: string) => Promise<ChainVerification>;

export type RestoreCheckRecord = {
  schema: typeof RESTORE_CHECK_SCHEMA;
  checkedAt: string;
  status: RestoreStatus;
  /** Every reason, each naming its item (backup id, table, audit event id, migration hash). Empty only when passed. */
  reasons: string[];
  baseline: boolean;
  backup: { id: string; file: string; declaredSha256: string | null; sha256: string | null; bytes: number | null };
  target: string;
  migrations: { expected: string[]; applied: string[]; pendingBeforeMigrator: number; atHead: boolean } | null;
  rowCounts: Record<string, number>;
  tableDigests: Record<string, string>;
  /** Tables with fewer rows than at the previous passing check. Reported, not judged: deletion policy is #1253's. */
  fellSincePrevious: { table: string; previous: number; current: number }[];
  audit: { continuous: boolean; retained: number; appended: number; firstDifference: string | null } | null;
  chain: { status: "passed" | "failed" | "blocked"; verifier: string | null; detail: string };
  previousPassing: { checkedAt: string; backupId: string } | null;
  /** What the next check compares with: the full reconciliation of this restored copy and its columns. */
  reconciliation: Reconciliation | null;
  columns: Record<string, string[]> | null;
  restoredCopyDropped: boolean;
};

export type RestoreCheckOptions = {
  /** Admin URL of the isolated validation cluster. Only release-validation-* databases inside it are created or dropped. */
  adminUrl: string;
  backup: { id: string; file: string; sha256?: string };
  /** The latest earlier record whose status is `passed`; null for the first check, which sets the baseline. */
  previous: RestoreCheckRecord | null;
  verifyAuditChain?: AuditChainVerifier;
  pgBin?: string;
  migrationsFolder?: string;
  now?: () => Date;
};

/** Latest passing record, by check time. Failed, blocked and inconclusive records never become a baseline. */
export function latestPassing(records: readonly RestoreCheckRecord[]) {
  return [...records].filter(record => record.status === "passed")
    .sort((a, b) => a.checkedAt.localeCompare(b.checkedAt)).at(-1) ?? null;
}

function firstAuditDifference(before: Reconciliation, after: Reconciliation) {
  const n = before.auditRowDigests.length;
  if (after.auditRowDigests.length < n) {
    const index = before.auditRowDigests.findIndex((row, i) => after.auditRowDigests[i] !== row);
    return `audit_row_missing:${before.auditEventIds[index === -1 ? after.auditRowDigests.length : index]}`;
  }
  const index = before.auditRowDigests.findIndex((row, i) => after.auditRowDigests[i] !== row);
  if (index === -1) return null;
  return after.auditEventIds[index] === before.auditEventIds[index]
    ? `audit_row_changed:${before.auditEventIds[index]}`
    : `audit_row_reordered_or_missing:${before.auditEventIds[index]}`;
}

export async function runRestoreCheck(options: RestoreCheckOptions): Promise<RestoreCheckRecord> {
  const now = options.now ?? (() => new Date());
  const checkedAt = now().toISOString();
  const tool = (name: string) => options.pgBin ? `${options.pgBin}/${name}` : name;
  const prefix = "release-validation-restore-";
  const suffix = `-${randomBytes(10).toString("hex")}`;
  // PostgreSQL truncates identifiers to 63 bytes, while the connection and evidence use the full name.
  const safeId = options.backup.id.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 63 - prefix.length - suffix.length);
  const target = `${prefix}${safeId}${suffix}`;
  const previous = options.previous;
  if (previous && previous.status !== "passed") throw new Error("previous_record_not_passing");
  const record: RestoreCheckRecord = {
    schema: RESTORE_CHECK_SCHEMA, checkedAt, status: "not_run", reasons: [], baseline: !previous,
    backup: { id: options.backup.id, file: options.backup.file, declaredSha256: options.backup.sha256 ?? null, sha256: null, bytes: null },
    target, migrations: null, rowCounts: {}, tableDigests: {}, fellSincePrevious: [], audit: null,
    chain: { status: "blocked", verifier: null, detail: "not_reached" },
    previousPassing: previous ? { checkedAt: previous.checkedAt, backupId: previous.backup.id } : null,
    reconciliation: null, columns: null, restoredCopyDropped: false,
  };
  const fail = (reason: string) => { record.reasons.push(reason); };
  const finish = () => {
    if (record.reasons.length) record.status = "failed";
    else if (record.chain.status === "blocked") { record.status = "blocked"; record.reasons.push(record.chain.detail); }
    else record.status = "passed";
    return record;
  };

  // 1. The backup itself: present, readable and, when declared, the same bytes.
  let bytes: Buffer;
  try {
    const info = await stat(options.backup.file);
    if (!info.isFile()) throw new Error("not a file");
    bytes = await readFile(options.backup.file);
  } catch {
    fail(`backup_missing:${options.backup.id}`);
    record.restoredCopyDropped = true; // nothing was created
    return finish();
  }
  record.backup.sha256 = sha(bytes);
  record.backup.bytes = bytes.length;
  if (options.backup.sha256 && options.backup.sha256 !== record.backup.sha256) {
    fail(`backup_digest_mismatch:${options.backup.id}`);
    record.restoredCopyDropped = true;
    return finish();
  }

  const admin = postgres(options.adminUrl, { max: 1, onnotice: () => undefined });
  const url = targetUrl(options.adminUrl, target);
  let created = false;
  try {
    await admin.unsafe(`create database "${target}"`);
    created = true;
    // 2. Restore. A truncated, corrupt or foreign file stops here with the backup named.
    try {
      await run(tool("pg_restore"), ["--exit-on-error", "--no-owner", "--dbname", url, options.backup.file]);
    } catch (error) {
      const first = String((error as { stderr?: string }).stderr ?? error).split("\n").find(Boolean) ?? "pg_restore failed";
      fail(`backup_unreadable:${options.backup.id}`);
      record.chain.detail = `not_reached: ${first.slice(0, 200)}`;
      return finish();
    }

    // 3. Migrations: the restored copy reaches this revision's head, with the exact applied history.
    const folder = options.migrationsFolder ?? defaultMigrations;
    const expected = readMigrationFiles({ migrationsFolder: folder });
    const appliedBefore = await appliedMigrations(url);
    const client = postgres(url, { max: 1, onnotice: () => undefined });
    try { await migrate(drizzle(client), { migrationsFolder: folder }); }
    catch (error) { fail(`migrator_failed:${String((error as Error).message).slice(0, 120)}`); }
    finally { await client.end({ timeout: 1 }); }
    const applied = await appliedMigrations(url);
    const atHead = applied.length === expected.length
      && expected.every((entry, i) => applied[i]?.hash === entry.hash && applied[i]?.createdAt === String(entry.folderMillis));
    record.migrations = { expected: expected.map(entry => entry.hash), applied: applied.map(row => row.hash),
      pendingBeforeMigrator: Math.max(0, expected.length - appliedBefore.length), atHead };
    if (!atHead) {
      const index = expected.findIndex((entry, i) => applied[i]?.hash !== entry.hash);
      fail(`migrations_not_at_head:${index === -1 ? `extra_applied_${applied.length - expected.length}` : expected[index].hash}`);
    }

    // 4. Reconcile, then compare with the previous passing check on the columns that check could see.
    const full = await reconcileDatabase(url);
    const columns = await tableColumns(url, full.tables);
    record.reconciliation = full;
    record.columns = columns;
    record.rowCounts = full.rowCounts;
    record.tableDigests = full.tableDigests;
    if (previous?.reconciliation && previous.columns) {
      const missing = previous.reconciliation.tables.filter(name => !full.tables.includes(name));
      for (const name of missing) fail(`table_missing:${name}`);
      const shared = previous.reconciliation.tables.filter(name => full.tables.includes(name));
      const added = addedColumns(Object.fromEntries(shared.map(name => [name, previous.columns![name] ?? []])), columns);
      const filledAudit = (await backfilledColumns(url, Object.fromEntries(Object.entries(added).filter(([name]) => name === "audit_events")),
        { audit_events: previous.reconciliation.auditEventIds }));
      const comparable = Object.keys(added).length ? await reconcileDatabase(url, shared, added) : full;
      const continuity = auditContinuity(previous.reconciliation, comparable);
      const difference = continuity.continuous ? null : firstAuditDifference(previous.reconciliation, comparable);
      record.audit = { ...continuity, firstDifference: difference };
      if (difference) fail(difference);
      for (const column of filledAudit) fail(`audit_column_backfilled:${column.table}.${column.column}`);
      record.fellSincePrevious = shared
        .filter(name => (full.rowCounts[name] ?? 0) < (previous.reconciliation!.rowCounts[name] ?? 0))
        .map(name => ({ table: name, previous: previous.reconciliation!.rowCounts[name], current: full.rowCounts[name] }));
    } else {
      record.audit = { continuous: true, retained: 0, appended: full.auditRowDigests.length, firstDifference: null };
    }

    // 5. The #1275 hash chain. Without the verifier, no check can pass.
    if (!options.verifyAuditChain) {
      record.chain = { status: "blocked", verifier: null, detail: "audit_chain_verifier_unavailable:#1275" };
    } else {
      try {
        const result = await options.verifyAuditChain(url);
        record.chain = { status: result.ok ? "passed" : "failed", verifier: result.verifier, detail: result.detail };
        if (!result.ok) fail(`audit_chain_invalid:${result.detail}`);
      } catch (error) {
        record.chain = { status: "failed", verifier: null, detail: String((error as Error).message).slice(0, 200) };
        fail(`audit_chain_verifier_error:${record.chain.detail}`);
      }
    }
    return finish();
  } finally {
    // 6. The restored copy never outlives its check.
    try {
      if (created) {
        await admin.unsafe(`drop database if exists "${target}" with (force)`);
        record.restoredCopyDropped = (await admin`select 1 from pg_database where datname = ${target}`).length === 0;
      }
    } finally { await admin.end({ timeout: 1 }); }
    if (!record.restoredCopyDropped && record.status === "passed") { record.status = "failed"; record.reasons.push(`restored_copy_not_dropped:${target}`); }
  }
}

async function appliedMigrations(url: string) {
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const exists = await sql`select 1 from information_schema.tables where table_schema='drizzle' and table_name='__drizzle_migrations'`;
    if (!exists.length) return [];
    return (await sql<{ hash: string; created_at: string }[]>`
      select hash, created_at::text from drizzle.__drizzle_migrations order by created_at, id`)
      .map(row => ({ hash: row.hash, createdAt: String(row.created_at) }));
  } finally { await sql.end({ timeout: 1 }); }
}

// ---- Missed and failed checks, and the one notification #1285 builds -------------------------------------------------

export type RestoreSchedule = { intervalMinutes: number; graceMinutes: number };
export type RestoreNotification = {
  kind: "failed" | "missed";
  /** The incident contact's address is read from #1282's runbook by the operator; it is never stored here. */
  contact: "incident-contact (#1282 runbook)";
  subject: string;
  body: string;
  record: { checkedAt: string; backupId: string; status: RestoreStatus } | null;
};
export type NotificationDelivery = { sent: boolean; at: string | null; transport: string; detail: string };
/** Delivers one notification. Real delivery needs its own authorization (#1282); without one, nothing is sent. */
export type NotificationTransport = { name: string; send(notification: RestoreNotification): Promise<{ at: string }> };

/**
 * The notification owed for the latest state, or null. A failed latest check notifies, and so does a missed one: no
 * record at all inside one interval plus grace. `blocked` and `inconclusive` checks are not failures and do not notify;
 * they are visible in the record and in the #1281 gate row instead.
 */
export function restoreNotification(records: readonly RestoreCheckRecord[], schedule: RestoreSchedule, now: Date): RestoreNotification | null {
  if (!(schedule.intervalMinutes > 0) || !(schedule.graceMinutes >= 0)) throw new Error("restore_schedule_invalid");
  const latest = [...records].sort((a, b) => a.checkedAt.localeCompare(b.checkedAt)).at(-1);
  const dueBy = latest ? new Date(Date.parse(latest.checkedAt) + (schedule.intervalMinutes + schedule.graceMinutes) * 60_000) : null;
  if (!latest || (dueBy && now > dueBy)) {
    return {
      kind: "missed", contact: "incident-contact (#1282 runbook)",
      subject: "GeFi staging restore check missed",
      body: latest
        ? `No restore check recorded since ${latest.checkedAt}; one was due by ${dueBy!.toISOString()}.`
        : "No restore check has been recorded.",
      record: latest ? { checkedAt: latest.checkedAt, backupId: latest.backup.id, status: latest.status } : null,
    };
  }
  if (latest.status === "failed") {
    return {
      kind: "failed", contact: "incident-contact (#1282 runbook)",
      subject: `GeFi staging restore check failed: ${latest.backup.id}`,
      body: `Restore check at ${latest.checkedAt} of backup ${latest.backup.id} failed: ${latest.reasons.join("; ")}`,
      record: { checkedAt: latest.checkedAt, backupId: latest.backup.id, status: latest.status },
    };
  }
  return null;
}

/** Sends through the given transport, or records that nothing was sent because no delivery is authorized. */
export async function deliverRestoreNotification(notification: RestoreNotification, transport: NotificationTransport | null): Promise<NotificationDelivery> {
  if (!transport) return { sent: false, at: null, transport: "none", detail: "notification_delivery_unauthorized:#1282" };
  try {
    const { at } = await transport.send(notification);
    return { sent: true, at, transport: transport.name, detail: "delivered" };
  } catch (error) {
    return { sent: false, at: null, transport: transport.name, detail: `delivery_failed:${String((error as Error).message).slice(0, 200)}` };
  }
}
