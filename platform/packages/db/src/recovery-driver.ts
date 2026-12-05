// Actual PostgreSQL driver for the release recovery seam in @gefi/schemas/domain/releases (#93).
// It only ever touches databases named release-validation-*, inside the cluster the admin URL names.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import postgres from "postgres";

const run = promisify(execFile);
const TARGET = /^release-validation-[A-Za-z0-9_-]+$/;
// Audit history: who did what, in order. Kept apart from accepted state so continuity is checked on its own.
export const AUDIT_TABLES = ["audit_events"] as const;

export type Reconciliation = {
  stateDigest: string; auditDigest: string; tables: string[]; rowCounts: Record<string, number>;
  migrations: { hash: string; createdAt: string }[]; auditEventIds: string[];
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

/** Digest every row of every public table (or the given subset), plus audit rows and migration history. */
export async function reconcileDatabase(url: string, only?: readonly string[]): Promise<Reconciliation> {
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
        const result = await tx.unsafe(`select coalesce(array_agg(to_jsonb(t)::text order by to_jsonb(t)::text), '{}') as rows
          from public."${name.replace(/"/g, '""')}" t`);
        rows[name] = result[0].rows;
        rowCounts[name] = rows[name].length;
      }
      const audit = Object.fromEntries(AUDIT_TABLES.filter(name => tables.includes(name)).map(name => [name, rows[name]]));
      const migrations = (await tx<{ hash: string; created_at: string }[]>`
        select hash, created_at::text from drizzle.__drizzle_migrations order by created_at, id`)
        .map(row => ({ hash: row.hash, createdAt: String(row.created_at) }));
      const auditEventIds = tables.includes("audit_events")
        ? (await tx<{ id: string }[]>`select id::text from audit_events order by created_at, id`).map(row => row.id) : [];
      return { stateDigest: sha(JSON.stringify(rows)), auditDigest: sha(JSON.stringify(audit)), tables, rowCounts, migrations, auditEventIds };
    });
  } finally { await sql.end({ timeout: 1 }); }
}

export type PostgresRecoveryDriver = ReturnType<typeof postgresRecoveryDriver>;

/**
 * backup: pg_dump (custom format) of the isolated target, with its reconciliation.
 * restore: drop and recreate the target, pg_restore --exit-on-error.
 * rollback(releaseId): restore the snapshot pinned for that release, i.e. the last state the release ran against.
 */
export function postgresRecoveryDriver(options: { adminUrl: string; snapshotDir: string; pgBin?: string }) {
  const tool = (name: string) => options.pgBin ? join(options.pgBin, name) : name;
  const snapshots = new Map<string, Snapshot>();
  const releases = new Map<string, string>();
  const admin = () => postgres(options.adminUrl, { max: 1, onnotice: () => undefined });

  async function restoreFile(file: string, target: string) {
    const sql = admin();
    try {
      await sql.unsafe(`drop database if exists "${target}" with (force)`);
      await sql.unsafe(`create database "${target}"`);
    } finally { await sql.end({ timeout: 1 }); }
    await run(tool("pg_restore"), ["--exit-on-error", "--no-owner", "--dbname", targetUrl(options.adminUrl, target), file]);
  }

  return {
    kind: "postgres" as const,
    snapshots,
    pinRelease(releaseId: string, snapshotId: string) {
      if (!snapshots.has(snapshotId)) throw new Error("unknown_snapshot");
      releases.set(releaseId, snapshotId);
    },
    async reconcile(target: string) { return reconcileDatabase(targetUrl(options.adminUrl, target)); },
    async backup(target: string) {
      const url = targetUrl(options.adminUrl, target);
      const before = await reconcileDatabase(url);
      const file = join(options.snapshotDir, `${target}-${Date.now()}-${snapshots.size}.dump`);
      await run(tool("pg_dump"), ["--format=custom", "--no-owner", "--file", file, "--dbname", url]);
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
