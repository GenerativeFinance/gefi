// Ordered migration list for the release manifest (#93, S05 T4): each journal entry with the SHA-256 of its file bytes.
// The order is the journal's; a file that is missing, an entry out of order or an SQL file the journal does not list
// stops the build, so a packaging change cannot drop, add or reorder a migration without changing the manifest.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type MigrationManifestEntry = { idx: number; tag: string; sha256: string; folderMillis: number };
const defaultFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

export async function migrationManifestEntries(folder = defaultFolder): Promise<MigrationManifestEntry[]> {
  const journal = JSON.parse(await readFile(join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: { idx: number; when: number; tag: string }[];
  };
  const entries: MigrationManifestEntry[] = [];
  for (const [i, entry] of journal.entries.entries()) {
    // Numbers may skip (a reserved number is S04's to assign), but index and time only ever increase.
    const prior = journal.entries[i - 1];
    if (prior && (entry.idx <= prior.idx || entry.when <= prior.when)) throw new Error(`migration_journal_order_invalid:${entry.tag}`);
    let bytes: Buffer;
    try { bytes = await readFile(join(folder, `${entry.tag}.sql`)); }
    catch { throw new Error(`migration_file_missing:${entry.tag}`); }
    entries.push({ idx: entry.idx, tag: entry.tag, sha256: createHash("sha256").update(bytes).digest("hex"), folderMillis: entry.when });
  }
  const listed = new Set(journal.entries.map(e => `${e.tag}.sql`));
  const unlisted = (await readdir(folder)).filter(name => name.endsWith(".sql") && !listed.has(name)).sort();
  if (unlisted.length) throw new Error(`migration_file_unlisted:${unlisted.join(",")}`);
  return entries;
}
