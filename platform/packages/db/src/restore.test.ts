import { describe, expect, it } from "vitest";
import postgres from "postgres";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { fileURLToPath } from "node:url";
import { postgresRepository } from "./repository";
import { assertPostgresMigrations } from "./migration-state";
import { DATABASE_ROLES } from "./row-level-security";

const url = process.env.TEST_DATABASE_URL;
const restoreUrl = process.env.RESTORE_DATABASE_URL;
describe.skipIf(!restoreUrl || !url)("restored accepted-state snapshot", () => {
  it("matches every persisted tenant row, ledger and artifact reference from the source fixture", async () => {
    const source = postgresRepository(url!), restored = postgresRepository(restoreUrl!);
    const admin = postgres(restoreUrl!);
    try {
      await assertPostgresMigrations(url!);
      await assertPostgresMigrations(restoreUrl!);
      const [org] = await admin`select id from organizations where slug='tenant-a'`;
      const normalize = (state: import("./index").MemoryStore) => Object.fromEntries(
        Object.entries(state).map(([key, rows]) => [key, [...rows].sort((a,b) => String((a as {id:string}).id).localeCompare(String((b as {id:string}).id)))]),
      );
      const expected = await source.transaction(org.id, async state => normalize(state));
      const actual = await restored.transaction(org.id, async state => {
        expect(state.models).toHaveLength(2);
        expect(state.clientUpdates).toHaveLength(3);
        expect(state.proofArtifacts).toHaveLength(1);
        expect(state.roundManifests).toHaveLength(2);
        expect(state.privacyBudgets.find(b => b.epsilonSpent > 0)?.epsilonSpent).toBe(0.75);
        expect(state.proofArtifacts[0].proofUri).toMatch(/^r2:\/\//);
        return normalize(state);
      });
      expect(actual).toEqual(expected);
      // #1274: gefi_operator restores with --role=gefi_migrator, so no superuser owns anything the application reads.
      const owners = await admin`select tableowner as owner from pg_tables where schemaname in ('public', 'drizzle')
        union select pg_get_userbyid(datdba) from pg_database where datname = current_database()`;
      expect(owners.map(row => row.owner)).toEqual([DATABASE_ROLES.migration]);
      const applied = await admin`select hash, created_at from drizzle.__drizzle_migrations order by id`;
      const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
      const journal = readMigrationFiles({ migrationsFolder });
      expect(applied.map(row => ({ hash: row.hash, at: Number(row.created_at) })))
        .toEqual(journal.map(entry => ({ hash: entry.hash, at: entry.folderMillis })));
    } finally { await source.close(); await restored.close(); await admin.end(); }
  });
});
