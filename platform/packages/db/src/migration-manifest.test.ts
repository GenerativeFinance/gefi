import { cp, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterEach, describe, expect, it } from "vitest";
import { migrationManifestEntries } from "./migration-manifest";

const folder = fileURLToPath(new URL("../drizzle", import.meta.url));
let copy: string | null = null;
const scratch = async () => { copy = await mkdtemp(join(tmpdir(), "gefi-migrations-")); await cp(folder, copy, { recursive: true }); return copy; };
afterEach(async () => { if (copy) await rm(copy, { recursive: true, force: true }); copy = null; });

describe("migration manifest entries", () => {
  it("lists every journal entry in order with the same file hash and time the migrator uses", async () => {
    const entries = await migrationManifestEntries();
    const migrator = readMigrationFiles({ migrationsFolder: folder });
    expect(entries.map(e => [e.sha256, e.folderMillis])).toEqual(migrator.map(m => [m.hash, m.folderMillis]));
    expect(entries.every((e, i) => i === 0 || (e.idx > entries[i - 1].idx && e.folderMillis > entries[i - 1].folderMillis))).toBe(true);
  });
  it("changes the entry when one migration byte changes", async () => {
    const dir = await scratch();
    const before = await migrationManifestEntries(dir);
    const file = join(dir, `${before[3].tag}.sql`);
    await writeFile(file, (await readFile(file, "utf8")) + "\n");
    const after = await migrationManifestEntries(dir);
    expect(after[3].sha256).not.toBe(before[3].sha256);
    expect(after.filter((e, i) => e.sha256 !== before[i].sha256).map(e => e.tag)).toEqual([before[3].tag]);
  });
  it("refuses a missing file, an unlisted file and a reordered journal", async () => {
    const dir = await scratch();
    const entries = await migrationManifestEntries(dir);
    await writeFile(join(dir, "9999_unlisted_extra.sql"), "select 1;");
    await expect(migrationManifestEntries(dir)).rejects.toThrow("migration_file_unlisted:9999_unlisted_extra.sql");
    await rm(join(dir, "9999_unlisted_extra.sql"));
    const journalFile = join(dir, "meta", "_journal.json");
    const journal = JSON.parse(await readFile(journalFile, "utf8"));
    [journal.entries[1], journal.entries[2]] = [journal.entries[2], journal.entries[1]];
    await writeFile(journalFile, JSON.stringify(journal));
    await expect(migrationManifestEntries(dir)).rejects.toThrow(`migration_journal_order_invalid:${entries[1].tag}`);
    [journal.entries[1], journal.entries[2]] = [journal.entries[2], journal.entries[1]];
    await writeFile(journalFile, JSON.stringify(journal));
    await rm(join(dir, `${entries[5].tag}.sql`));
    await expect(migrationManifestEntries(dir)).rejects.toThrow(`migration_file_missing:${entries[5].tag}`);
  });
});
