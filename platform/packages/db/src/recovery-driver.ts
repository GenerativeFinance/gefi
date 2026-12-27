// Actual PostgreSQL driver for the release recovery seam in @gefi/schemas/domain/releases (#93).
// It only ever touches databases named release-validation-*, inside the cluster the admin URL names.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import postgres from "postgres";

const execute = promisify(execFile);
const TARGET = /^release-validation-[A-Za-z0-9_-]+$/;
// Audit history: who did what, in order. Kept apart from accepted state so continuity is checked on its own.
export const AUDIT_TABLES = ["audit_events"] as const;

export type Reconciliation = {
  stateDigest: string; auditDigest: string; tables: string[]; rowCounts: Record<string, number>;
  tableDigests: Record<string, string>; migrations: { hash: string; createdAt: string }[]; auditEventIds: string[];
  auditRowDigests: string[];
};
export type Snapshot = { snapshotId: string; stateDigest: string; auditDigest: string; file: string; fileSha256: string;
  reconciliation: Reconciliation };

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

export function targetUrl(adminUrl: string, target: string) {
  if (!TARGET.test(target)) throw new Error("isolated recovery target required");
  const url = new URL(adminUrl);
  url.pathname = "/" + target;
  return url.toString();
}

/**
 * Digest every row of every public table (or the given subset), plus audit rows and migration history.
 * `ignoreColumns` leaves the named columns out of each row: a later schema compares only the columns an earlier
 * reconciliation could see. Without it a row is its full `to_jsonb` form.
 */
export async function reconcileDatabase(url: string, only?: readonly string[],
  ignoreColumns: Readonly<Record<string, readonly string[]>> = {}): Promise<Reconciliation> {
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    return await sql.begin("isolation level repeatable read read only", async tx => {
      const listed = (await tx<{ name: string }[]>`
        select table_name as name from information_schema.tables
        where table_schema='public' and table_type='BASE TABLE' order by table_name`).map(row => row.name);
      if (only && only.some(name => !listed.includes(name))) throw new Error("reconciliation_table_missing");
      const tables = only ? [...only].sort() : listed;
      const rows: Record<string, string[]> = {}, rowCounts: Record<string, number> = {};
      for (const name of tables) {
        // jsonb normalizes key order; ordering by the text form makes the digest independent of physical order.
        const result = await tx.unsafe(`select coalesce(array_agg(r::text order by r::text), '{}') as rows
          from (select to_jsonb(t) - $1::text[] as r from public."${name.replace(/"/g, '""')}" t) t`, [[...(ignoreColumns[name] ?? [])]]);
        rows[name] = result[0].rows;
        rowCounts[name] = rows[name].length;
      }
      const audit = Object.fromEntries(AUDIT_TABLES.filter(name => tables.includes(name)).map(name => [name, rows[name]]));
      const migrations = (await tx<{ hash: string; created_at: string }[]>`
        select hash, created_at::text from drizzle.__drizzle_migrations order by created_at, id`)
        .map(row => ({ hash: row.hash, createdAt: String(row.created_at) }));
      const ordered = tables.includes("audit_events")
        ? await tx<{ id: string; row: string }[]>`select id::text, (to_jsonb(a) - ${[...(ignoreColumns.audit_events ?? [])]}::text[])::text as row
            from audit_events a order by created_at, id` : [];
      const tableDigests = Object.fromEntries(tables.map(name => [name, sha(JSON.stringify(rows[name]))]));
      return { stateDigest: sha(JSON.stringify(rows)), auditDigest: sha(JSON.stringify(audit)), tables, rowCounts, tableDigests, migrations,
        auditEventIds: ordered.map(row => row.id), auditRowDigests: ordered.map(row => sha(row.row)) };
    });
  } finally { await sql.end({ timeout: 1 }); }
}

/** Column names of each named public table. */
export async function tableColumns(url: string, tables: readonly string[]): Promise<Record<string, string[]>> {
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ table_name: string; column_name: string }[]>`select table_name, column_name from information_schema.columns
      where table_schema='public' and table_name in ${sql([...tables])} order by table_name, column_name`;
    const columns: Record<string, string[]> = Object.fromEntries(tables.map(name => [name, []]));
    for (const row of rows) columns[row.table_name].push(row.column_name);
    return columns;
  } finally { await sql.end({ timeout: 1 }); }
}

/** Columns present after a migration that were not there before, per pre-existing table (tables without any are omitted). */
export function addedColumns(before: Record<string, readonly string[]>, after: Record<string, readonly string[]>) {
  return Object.fromEntries(Object.keys(before).sort()
    .map(name => [name, (after[name] ?? []).filter(column => !before[name].includes(column)).sort()] as const)
    .filter(([, columns]) => columns.length > 0));
}

/**
 * Added columns that hold a value on any row: a migration that backfills (or defaults) pre-existing rows.
 * `earlierIds` limits a table to the rows an earlier reconciliation saw; rows written since may use the new columns.
 */
export async function backfilledColumns(url: string, added: Readonly<Record<string, readonly string[]>>,
  earlierIds: Readonly<Record<string, readonly string[]>> = {}) {
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const filled: { table: string; column: string; rows: number }[] = [];
    for (const [table, columns] of Object.entries(added)) for (const column of columns) {
      const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
      const [{ count }] = await sql.unsafe(`select count(*)::int as count from public.${quote(table)} where ${quote(column)} is not null
        and ($1::text[] is null or id::text = any($1::text[]))`, [earlierIds[table] ? [...earlierIds[table]] : null]);
      if (count > 0) filled.push({ table, column, rows: count });
    }
    return filled;
  } finally { await sql.end({ timeout: 1 }); }
}

/** Audit continuity: every earlier audit row is still present, unchanged and in order, and only new rows follow it. */
export function auditContinuity(before: Reconciliation, after: Reconciliation) {
  const prefix = after.auditRowDigests.slice(0, before.auditRowDigests.length);
  return { continuous: prefix.length === before.auditRowDigests.length && prefix.every((row, i) => row === before.auditRowDigests[i]),
    retained: before.auditRowDigests.length, appended: Math.max(0, after.auditRowDigests.length - before.auditRowDigests.length) };
}

/** Tables (other than audit) whose rows differ between two reconciliations. */
export function changedTables(before: Reconciliation, after: Reconciliation) {
  return before.tables.filter(name => !AUDIT_TABLES.includes(name as never) && before.tableDigests[name] !== after.tableDigests[name]);
}

/**
 * Run pg_dump or pg_restore on `url`. The password goes in PGPASSWORD, never in the arguments: Node repeats the whole
 * command line in the error of a failed command, and other users of the machine can read it in the process list.
 */
export async function runClient(command: string, args: readonly string[], url: string, file?: string) {
  const target = new URL(url), password = decodeURIComponent(target.password);
  target.password = "";
  await execute(command, [...args, "--dbname", target.toString(), ...(file ? [file] : [])],
    { env: { ...process.env, ...(password ? { PGPASSWORD: password } : {}) } });
}

export type PostgresRecoveryDriver = ReturnType<typeof postgresRecoveryDriver>;

/**
 * backup: pg_dump (custom format) of the isolated target, with its reconciliation.
 * restore: drop and recreate the target, pg_restore --exit-on-error.
 * rollback(releaseId): restore the snapshot pinned for that release, i.e. the last state the release ran against.
 *
 * With `operator`, only dropping and creating the target uses `adminUrl`. The dump, the restore and every
 * reconciliation connect as that role (docs/persistence.md: gefi_operator, no superuser), and `owner` (gefi_migrator)
 * owns the restored database and its objects, so the application role ends up as confined as in the source.
 */
export function postgresRecoveryDriver(options: { adminUrl: string; snapshotDir: string; pgBin?: string;
  operator?: { url: string; owner: string } }) {
  const tool = (name: string) => options.pgBin ? join(options.pgBin, name) : name;
  const snapshots = new Map<string, Snapshot>();
  const releases = new Map<string, string>();
  const admin = () => postgres(options.adminUrl, { max: 1, onnotice: () => undefined });
  const dataUrl = (target: string) => targetUrl(options.operator?.url ?? options.adminUrl, target);

  async function restoreFile(file: string, target: string) {
    const sql = admin();
    try {
      await sql.unsafe(`drop database if exists "${target}" with (force)`);
      await sql.unsafe(`create database "${target}"${options.operator ? ` owner "${options.operator.owner.replace(/"/g, '""')}"` : ""}`);
    } finally { await sql.end({ timeout: 1 }); }
    await runClient(tool("pg_restore"), ["--exit-on-error", "--no-owner",
      ...(options.operator ? [`--role=${options.operator.owner}`] : [])], dataUrl(target), file);
  }

  return {
    kind: "postgres" as const,
    snapshots,
    pinRelease(releaseId: string, snapshotId: string) {
      if (!snapshots.has(snapshotId)) throw new Error("unknown_snapshot");
      releases.set(releaseId, snapshotId);
    },
    async reconcile(target: string) { return reconcileDatabase(dataUrl(target)); },
    async backup(target: string) {
      const url = dataUrl(target);
      const before = await reconcileDatabase(url);
      const file = join(options.snapshotDir, `${target}-${Date.now()}-${snapshots.size}.dump`);
      await runClient(tool("pg_dump"), ["--format=custom", "--no-owner", "--file", file], url);
      const after = await reconcileDatabase(url);
      // The target must not change while it is dumped; otherwise the snapshot's digests would not describe the dump.
      if (before.stateDigest !== after.stateDigest || before.auditDigest !== after.auditDigest) throw new Error("target_changed_during_backup");
      const fileSha256 = sha(await readFile(file));
      const snapshot = { snapshotId: `pgdump-${fileSha256.slice(0, 24)}`, stateDigest: after.stateDigest, auditDigest: after.auditDigest,
        file, fileSha256, reconciliation: after };
      snapshots.set(snapshot.snapshotId, snapshot);
      return snapshot;
    },
    async restore(snapshotId: string, target: string) {
      const snapshot = snapshots.get(snapshotId);
      if (!snapshot) throw new Error("unknown_snapshot");
      if (sha(await readFile(snapshot.file)) !== snapshot.fileSha256) throw new Error("snapshot_file_changed");
      await restoreFile(snapshot.file, target);
    },
    async rollback(releaseId: string, target: string) {
      const snapshotId = releases.get(releaseId);
      if (!snapshotId) throw new Error("rollback_target_unpinned");
      await this.restore(snapshotId, target);
    },
  };
}
