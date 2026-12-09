import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Sql } from "postgres";

/**
 * Guards for Drizzle migration ordering.
 *
 * Drizzle applies a journal entry only when its `when` is later than the newest row in
 * `drizzle.__drizzle_migrations`. An entry merged after a newer one has been applied is therefore skipped
 * without an error. These checks find that case statically (journal against its base branch) and on a
 * live database (applied hashes against tracked files). They never change the schema.
 */
export type JournalEntry = { idx: number; tag: string; when: number };
export type TrackedMigration = JournalEntry & { hash: string };

export function readJournal(migrationsFolder: string): JournalEntry[] {
  const journal = JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")) as { entries: JournalEntry[] };
  return journal.entries.map(({ idx, tag, when }) => ({ idx, tag, when }));
}

/** Same bytes and digest Drizzle records in `__drizzle_migrations.hash`. */
export function readTrackedMigrations(migrationsFolder: string): TrackedMigration[] {
  return readJournal(migrationsFolder).map(entry => ({
    ...entry,
    hash: createHash("sha256").update(readFileSync(join(migrationsFolder, `${entry.tag}.sql`)).toString()).digest("hex"),
  }));
}

/** Journal self-consistency: strictly increasing idx and when, tag prefix equal to idx, one SQL file per entry. */
export function journalIssues(entries: JournalEntry[], sqlFiles?: string[]): string[] {
  const issues: string[] = [];
  entries.forEach((entry, i) => {
    if (!/^\d{4}_[a-z0-9_]+$/.test(entry.tag) || Number(entry.tag.slice(0, 4)) !== entry.idx)
      issues.push(`${entry.tag}: tag does not start with its idx ${entry.idx}`);
    const prior = entries[i - 1];
    if (prior && entry.idx <= prior.idx) issues.push(`${entry.tag}: idx ${entry.idx} is not after ${prior.tag}`);
    if (prior && entry.when <= prior.when) issues.push(`${entry.tag}: when ${entry.when} is not after ${prior.tag} (${prior.when})`);
  });
  if (sqlFiles) {
    const tags = new Set(entries.map(entry => entry.tag));
    for (const file of sqlFiles) if (!tags.has(file.replace(/\.sql$/, ""))) issues.push(`${file}: not in the journal`);
    const files = new Set(sqlFiles.map(file => file.replace(/\.sql$/, "")));
    for (const entry of entries) if (!files.has(entry.tag)) issues.push(`${entry.tag}: journal entry has no SQL file`);
  }
  return issues;
}

/**
 * A branch's journal against the journal it will merge into. The base must be kept unchanged, and every
 * new entry must come after the base's newest idx and when. Otherwise a database already on the base skips it.
 */
export function journalOrderIssues(base: JournalEntry[], head: JournalEntry[]): string[] {
  const issues = journalIssues(head);
  const headByTag = new Map(head.map(entry => [entry.tag, entry]));
  for (const entry of base) {
    const kept = headByTag.get(entry.tag);
    if (!kept) issues.push(`${entry.tag}: base migration removed or renamed`);
    else if (kept.idx !== entry.idx || kept.when !== entry.when) issues.push(`${entry.tag}: base migration idx or when changed`);
  }
  const baseTags = new Set(base.map(entry => entry.tag));
  const maxIdx = Math.max(-1, ...base.map(entry => entry.idx));
  const maxWhen = Math.max(0, ...base.map(entry => entry.when));
  for (const entry of head.filter(row => !baseTags.has(row.tag))) {
    if (entry.idx <= maxIdx) issues.push(`${entry.tag}: idx ${entry.idx} is not after the base's newest (${maxIdx}); renumber it`);
    if (entry.when <= maxWhen) issues.push(`${entry.tag}: when ${entry.when} is not after the base's newest (${maxWhen}); a database on the base would skip it`);
  }
  return issues;
}

export type AppliedMigrationReport = {
  /** Tracked migrations whose hash is not applied; `backdated` ones are older than the newest applied row and never will be. */
  missing: (TrackedMigration & { backdated: boolean })[];
  /** Applied rows whose hash matches no tracked file (edited after apply, or applied from another branch). */
  untracked: { hash: string; createdAt: number }[];
};

/** Compare what a database applied with the migrations this checkout tracks. Read-only. */
export async function appliedMigrationReport(sql: Sql, migrationsFolder: string, schema = "drizzle"): Promise<AppliedMigrationReport> {
  const tracked = readTrackedMigrations(migrationsFolder);
  const rows = await sql<{ hash: string; created_at: string }[]>`select hash, created_at from ${sql(schema)}.__drizzle_migrations`;
  const applied = rows.map(row => ({ hash: row.hash, createdAt: Number(row.created_at) }));
  const appliedHashes = new Set(applied.map(row => row.hash));
  const newest = Math.max(0, ...applied.map(row => row.createdAt));
  const trackedHashes = new Set(tracked.map(row => row.hash));
  return {
    missing: tracked.filter(row => !appliedHashes.has(row.hash)).map(row => ({ ...row, backdated: row.when <= newest })),
    untracked: applied.filter(row => !trackedHashes.has(row.hash)),
  };
}

export function sqlFilesIn(migrationsFolder: string): string[] {
  return readdirSync(migrationsFolder).filter(file => file.endsWith(".sql")).sort();
}
