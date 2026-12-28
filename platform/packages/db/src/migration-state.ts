import { readMigrationFiles } from "drizzle-orm/migrator";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

type MigrationRow = { hash: string; created_at: string | number | bigint | null };
const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

/** Compare identities, not just the latest timestamp that the migrator uses. */
export function assertMigrationHistory(applied: readonly MigrationRow[]): void {
  const expected = readMigrationFiles({ migrationsFolder });
  if (!expected.length || applied.length !== expected.length || expected.some((entry, index) =>
    applied[index].hash !== entry.hash || String(applied[index].created_at) !== String(entry.folderMillis))) {
    throw new Error("database_migration_history_mismatch");
  }
}

/** The major version and the applied migrations, for a comparison after a restore (#1526). */
export async function systemIdentity(connectionString: string): Promise<{ postgres: number; migrations: string }> {
  const client = postgres(connectionString, { max: 1, connect_timeout: 5 });
  try {
    const [row] = await client<{ postgres: number; migrations: string }[]>`select current_setting('server_version_num')::int / 10000 as postgres,
      (select encode(sha256(convert_to(coalesce(string_agg(hash || ':' || created_at, ',' order by created_at, id), ''), 'UTF8')), 'hex') from drizzle.__drizzle_migrations) as migrations`;
    return row!;
  } finally { await client.end({ timeout: 1 }); }
}

/** Read-only startup/restore prerequisite. Does not apply or repair migrations. */
export async function assertPostgresMigrations(connectionString: string): Promise<void> {
  const client = postgres(connectionString, { max: 1, connect_timeout: 5 });
  try {
    // One snapshot; no DDL and no writes, even if records are missing or changed.
    const rows = await client<MigrationRow[]>`
      select hash, created_at from drizzle.__drizzle_migrations order by created_at, id`;
    assertMigrationHistory(rows);
  } finally {
    await client.end({ timeout: 1 });
  }
}
