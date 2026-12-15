// #1217: the shared D1 loader splits migrations the way SQLite reads whole files, and its journal is the directory.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIRECTORY, applyMigrations, migrationJournal, readMigrations, splitStatements } from "./d1-migrations.mjs";

/** The splitter both harnesses used before the loader, kept here only to show what it breaks. */
const regexSplit = (sql) => sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").split(/;(?=\s*(?:CREATE|INSERT|ALTER|DROP|PRAGMA|$))/i).filter((s) => s.trim()).map((s) => s.trim());

/** A D1-shaped adapter over node:sqlite: prepare(sql).run(), one statement per call, like D1. */
function d1(db) {
  return { prepare: (sql) => ({ run: async () => db.prepare(sql).run() }) };
}
const schema = (db) => db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
const statementBuilt = async (sql) => {
  const db = new DatabaseSync(":memory:");
  for (const statement of splitStatements(sql)) db.prepare(statement).run();
  return db;
};
const wholeFile = (sql) => {
  const db = new DatabaseSync(":memory:");
  db.exec(sql);
  return db;
};

const HAZARDS = {
  "trigger body with two statements": `CREATE TABLE t (a INTEGER); CREATE TABLE log (a INTEGER);
CREATE TRIGGER t_log AFTER UPDATE ON t BEGIN
  UPDATE t SET a = a WHERE 0; INSERT INTO log VALUES (NEW.a);
END;
INSERT INTO t VALUES (1);`,
  "CASE … END inside a trigger body": `CREATE TABLE t (a INTEGER, b TEXT);
CREATE TRIGGER t_case BEFORE INSERT ON t BEGIN
  SELECT CASE WHEN NEW.a < 0 THEN RAISE(ABORT, 'negative') ELSE NULL END; INSERT INTO t2 VALUES (1);
END;
CREATE TABLE t2 (x INTEGER);`,
  "semicolon and -- inside string literals": `CREATE TABLE t (a TEXT DEFAULT 'x; CREATE TABLE nope (a)', b TEXT DEFAULT 'y -- not a comment;');
INSERT INTO t (a) VALUES ('it''s; DROP TABLE t');`,
  "semicolon inside a quoted identifier and a comment": `CREATE TABLE "odd;name" (a INTEGER); /* ; CREATE TABLE nope (a); */
CREATE TABLE [br;acket] (a INTEGER); -- trailing ; CREATE TABLE also_nope (a)
CREATE TEMP TRIGGER "odd;trigger" AFTER INSERT ON "odd;name" BEGIN DELETE FROM [br;acket]; INSERT INTO [br;acket] VALUES (NEW.a); END;`,
};

describe("D1 migration loader (#1217)", () => {
  const scratch = [];
  afterEach(() => { for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  const tempDirectory = (files) => {
    const dir = mkdtempSync(join(tmpdir(), "d1-journal-"));
    scratch.push(dir);
    for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
    return dir;
  };

  it("builds every API migration statement by statement exactly as SQLite builds the whole file", async () => {
    const statementDb = new DatabaseSync(":memory:");
    const fileDb = new DatabaseSync(":memory:");
    const applied = await applyMigrations(d1(statementDb));
    for (const name of migrationJournal()) fileDb.exec(readFileSync(join(MIGRATIONS_DIRECTORY, name), "utf8"));
    expect(schema(statementDb)).toEqual(schema(fileDb));
    expect(applied.map((m) => m.name)).toEqual(readdirSync(MIGRATIONS_DIRECTORY).filter((f) => f.endsWith(".sql")).sort());
    const triggers = schema(statementDb).filter((row) => row.type === "trigger").map((row) => row.name);
    expect(triggers).toEqual(expect.arrayContaining([
      "immutable_model_run_attempt_update", "immutable_model_run_attempt_delete",
    ]));
  });

  for (const [name, sql] of Object.entries(HAZARDS)) {
    it(`keeps a ${name} whole`, async () => {
      expect(schema(await statementBuilt(sql))).toEqual(schema(wholeFile(sql)));
      const built = await statementBuilt(sql);
      const rows = built.prepare("SELECT name FROM sqlite_schema WHERE name LIKE '%nope%'").all();
      expect(rows).toEqual([]);
    });
  }

  it("the old regular-expression splitter breaks the hazards these tests cover", () => {
    const broken = Object.entries(HAZARDS).filter(([, sql]) => {
      try {
        const db = new DatabaseSync(":memory:");
        for (const statement of regexSplit(sql)) db.prepare(statement).run();
        return JSON.stringify(schema(db)) !== JSON.stringify(schema(wholeFile(sql)));
      } catch { return true; }
    }).map(([name]) => name);
    expect(broken).toEqual(Object.keys(HAZARDS));
  });

  it("splits into whole statements and keeps string bytes", () => {
    expect(splitStatements("CREATE TABLE a (x TEXT DEFAULT ' ;  spaced ');\n\nINSERT INTO a VALUES ('--');")).toEqual([
      "CREATE TABLE a (x TEXT DEFAULT ' ;  spaced ')", "INSERT INTO a VALUES ('--')",
    ]);
    expect(splitStatements("-- only a comment\n/* and another */\n")).toEqual([]);
    expect(() => splitStatements("INSERT INTO a VALUES ('open")).toThrow(/unterminated/);
    expect(() => splitStatements("/* open")).toThrow(/unterminated/);
  });

  it("the journal is the directory in name order and must be one unbroken numbered sequence", () => {
    expect(migrationJournal(tempDirectory({ "0002_b.sql": "", "0001_a.sql": "", "notes.txt": "" }))).toEqual(["0001_a.sql", "0002_b.sql"]);
    expect(() => migrationJournal(tempDirectory({ "0001_a.sql": "", "0003_c.sql": "" }))).toThrow(/0003_c.sql: expected number 0002/);
    expect(() => migrationJournal(tempDirectory({ "0001_a.sql": "", "0001_b.sql": "" }))).toThrow(/expected number 0002/);
    expect(() => migrationJournal(tempDirectory({ "0001_a.sql": "", "draft.sql": "" }))).toThrow(/draft.sql: not a NNNN/);
    expect(() => migrationJournal(tempDirectory({}))).toThrow(/no migrations/);
  });

  it("a scratch migration added to a copy of the directory is applied with no loader edit, and through/after slice it", async () => {
    const files = Object.fromEntries(readdirSync(MIGRATIONS_DIRECTORY).filter((f) => f.endsWith(".sql"))
      .map((name) => [name, readFileSync(join(MIGRATIONS_DIRECTORY, name), "utf8")]));
    const next = String(Object.keys(files).length + 1).padStart(4, "0");
    const dir = tempDirectory({ ...files, [`${next}_probe.sql`]: "CREATE TABLE probe(a);" });
    const db = new DatabaseSync(":memory:");
    const applied = await applyMigrations(d1(db), { directory: dir });
    expect(applied.at(-1)).toMatchObject({ name: `${next}_probe.sql`, statements: 1 });
    expect(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'probe'").get()).toEqual({ name: "probe" });

    const upgraded = new DatabaseSync(":memory:");
    const first = await applyMigrations(d1(upgraded), { directory: dir, through: "0001_init_auth.sql" });
    const rest = await applyMigrations(d1(upgraded), { directory: dir, after: "0001_init_auth.sql" });
    expect([...first, ...rest].map((m) => m.name)).toEqual(applied.map((m) => m.name));
    expect(schema(upgraded)).toEqual(schema(db));
    await expect(applyMigrations(d1(new DatabaseSync(":memory:")), { through: "9999_missing.sql" })).rejects.toThrow(/not in the D1 migration journal/);
  });

  it("reports each migration's digest of the bytes on disk", () => {
    const [first] = readMigrations({ through: "0001_init_auth.sql" });
    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
