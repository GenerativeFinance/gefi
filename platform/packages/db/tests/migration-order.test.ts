import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { appliedMigrationReport, journalIssues, journalOrderIssues, readJournal, sqlFilesIn, type JournalEntry } from "../src/migration-guard";

// Two synthetic migrations stand in for any pair of open PRs that each append to the journal (e.g. #1003 0029 and
// #1050 0030). They create probe tables only; real migration SQL is used unchanged for fresh install and upgrade.
const url = process.env.TEST_MIGRATION_ORDER_DATABASE_URL;
const real = fileURLToPath(new URL("../drizzle", import.meta.url));
const tracked = readJournal(real);
const last = tracked.at(-1)!;
const pad = (idx: number) => String(idx).padStart(4, "0");
const X = { idx: last.idx + 1, tag: `${pad(last.idx + 1)}_guard_probe_x`, when: last.when + 1_000 };
const Y = { idx: last.idx + 2, tag: `${pad(last.idx + 2)}_guard_probe_y`, when: last.when + 2_000 };
const XRenumbered = { idx: last.idx + 3, tag: `${pad(last.idx + 3)}_guard_probe_x`, when: last.when + 3_000 };
const probe = (entry: JournalEntry) => `CREATE TABLE "${entry.tag.slice(5)}" ("id" integer);`;

let admin: ReturnType<typeof postgres>;
let scratch: string;
let folders = 0;
function folder(entries: JournalEntry[], edits: Record<string, string> = {}) {
  const dir = join(scratch, `m${folders++}`);
  mkdirSync(join(dir, "meta"), { recursive: true });
  for (const entry of entries) {
    const target = join(dir, `${entry.tag}.sql`);
    if (edits[entry.tag] !== undefined) writeFileSync(target, edits[entry.tag]!);
    else if (tracked.some(row => row.tag === entry.tag)) copyFileSync(join(real, `${entry.tag}.sql`), target);
    else writeFileSync(target, probe(entry));
  }
  writeFileSync(join(dir, "meta", "_journal.json"), JSON.stringify({ version: "7", dialect: "postgresql",
    entries: entries.map(entry => ({ ...entry, version: "7", breakpoints: true })) }));
  return dir;
}
const apply = (dir: string) => migrate(drizzle(admin), { migrationsFolder: dir });
const tableExists = async (name: string) =>
  (await admin`select 1 from information_schema.tables where table_schema='public' and table_name=${name}`).length === 1;
const applied = async () => Number((await admin`select count(*)::int as n from drizzle.__drizzle_migrations`)[0]!.n);

describe("migration journal (static)", () => {
  it("the tracked journal is ordered and matches its SQL files", () => {
    expect(journalIssues(tracked, sqlFilesIn(real))).toEqual([]);
    expect(journalOrderIssues(tracked, tracked)).toEqual([]);
  });

  it("accepts a branch whose new entries follow the base and rejects one merged behind a newer entry", () => {
    expect(journalOrderIssues(tracked, [...tracked, X])).toEqual([]);
    expect(journalOrderIssues([...tracked, X], [...tracked, X, Y])).toEqual([]);
    // The second PR is rebased onto a base that already has the other PR's newer entry.
    expect(journalOrderIssues([...tracked, Y], [...tracked, X, Y])).toEqual([
      `${X.tag}: idx ${X.idx} is not after the base's newest (${Y.idx}); renumber it`,
      `${X.tag}: when ${X.when} is not after the base's newest (${Y.when}); a database on the base would skip it`,
    ]);
    expect(journalOrderIssues([...tracked, Y], [...tracked, Y, XRenumbered])).toEqual([]);
    expect(journalOrderIssues(tracked, tracked.slice(0, -1))).toEqual([`${last.tag}: base migration removed or renamed`]);
    expect(journalIssues([...tracked, { ...X, when: last.when }])).toEqual([`${X.tag}: when ${last.when} is not after ${last.tag} (${last.when})`]);
  });
});

describe.skipIf(!url)("applied migrations against PostgreSQL", () => {
  beforeAll(() => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    admin = postgres(url!, { onnotice: () => {} });
    scratch = mkdtempSync(join(tmpdir(), "gefi-migration-order-"));
  });
  beforeEach(async () => { await admin.unsafe("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE"); });
  afterAll(async () => { await admin?.end(); if (scratch) rmSync(scratch, { recursive: true, force: true }); });

  it("fresh install: every tracked migration is applied and nothing untracked is recorded", async () => {
    await apply(real);
    expect(await applied()).toBe(tracked.length);
    expect(await appliedMigrationReport(admin, real)).toEqual({ missing: [], untracked: [] });
  });

  it("upgrade: a database on an earlier journal catches up through every later migration", async () => {
    await apply(folder(tracked.slice(0, 1)));
    await apply(folder(tracked.slice(0, Math.ceil(tracked.length / 2))));
    expect((await appliedMigrationReport(admin, real)).missing.map(row => [row.tag, row.backdated]))
      .toEqual(tracked.slice(Math.ceil(tracked.length / 2)).map(row => [row.tag, false]));
    await apply(real);
    expect(await appliedMigrationReport(admin, real)).toEqual({ missing: [], untracked: [] });
  });

  it("older entry merged first: the newer one still applies and the guard is clean", async () => {
    await apply(folder([...tracked, X]));
    const combined = folder([...tracked, X, Y]);
    await apply(combined);
    expect(await applied()).toBe(tracked.length + 2);
    expect([await tableExists("guard_probe_x"), await tableExists("guard_probe_y")]).toEqual([true, true]);
    expect(await appliedMigrationReport(admin, combined)).toEqual({ missing: [], untracked: [] });
  });

  it("newer entry merged first: Drizzle silently skips the older one and the guard reports it as backdated", async () => {
    await apply(folder([...tracked, Y]));
    const combined = folder([...tracked, X, Y]);
    await expect(apply(combined)).resolves.toBeUndefined();
    expect(await applied()).toBe(tracked.length + 1);
    expect(await tableExists("guard_probe_x")).toBe(false);
    const report = await appliedMigrationReport(admin, combined);
    expect(report.untracked).toEqual([]);
    expect(report.missing.map(row => ({ tag: row.tag, when: row.when, backdated: row.backdated })))
      .toEqual([{ tag: X.tag, when: X.when, backdated: true }]);
  });

  it("renumbering the later-merged entry after the newest one applies it on the same database", async () => {
    await apply(folder([...tracked, Y]));
    const fixed = folder([...tracked, Y, XRenumbered]);
    await apply(fixed);
    expect(await tableExists("guard_probe_x")).toBe(true);
    expect(await appliedMigrationReport(admin, fixed)).toEqual({ missing: [], untracked: [] });
  });

  it("a migration edited after it was applied is reported as untracked plus missing", async () => {
    await apply(folder([...tracked, X]));
    const edited = folder([...tracked, X], { [X.tag]: `${probe(X)}\n-- edited after apply` });
    await apply(edited);
    const report = await appliedMigrationReport(admin, edited);
    expect(report.untracked).toHaveLength(1);
    expect(report.missing.map(row => [row.tag, row.backdated])).toEqual([[X.tag, true]]);
  });
});
