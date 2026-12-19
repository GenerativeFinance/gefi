// One ordered loader for the Workers API's D1 migrations (#1217).
//
// Both workerd harnesses (test-auth-runtime.mjs, test-artifact-runtime.mjs) build their schema through this module, so
// a migration added to workers/api/migrations is applied by both with no harness edit. The order is the file-name
// order `wrangler d1 migrations apply` uses; the directory must be one unbroken numbered journal from 0001.
//
// D1's prepare() takes one statement at a time, so each file is split into statements here. The splitter reads the SQL
// as tokens instead of a regular expression: a semicolon ends a statement only outside quotes, comments and a
// trigger's BEGIN … END body (CASE … END nests inside that body). Comments between statements are dropped; the text
// of each statement, including its inner comments and string literals, is passed through byte for byte, so the schema
// SQLite stores is identical to what it stores when it reads the whole file.
//
//   node scripts/d1-migrations.mjs --list   prints the journal as JSON (name, sha256, statements) without a database.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const MIGRATIONS_DIRECTORY = fileURLToPath(new URL("../workers/api/migrations/", import.meta.url));
const NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;

/** The migration file names in apply order. Throws unless they form one unbroken journal 0001, 0002, … */
export function migrationJournal(directory = MIGRATIONS_DIRECTORY) {
  const files = readdirSync(directory).filter((name) => name.endsWith(".sql")).sort();
  const problems = [];
  files.forEach((name, index) => {
    const match = NAME.exec(name);
    if (!match) problems.push(`${name}: not a NNNN_lower_snake.sql migration name`);
    else if (Number(match[1]) !== index + 1) problems.push(`${name}: expected number ${String(index + 1).padStart(4, "0")}`);
  });
  if (files.length === 0) problems.push(`${directory}: no migrations`);
  if (problems.length) throw new Error(`D1 migration journal is broken:\n${problems.join("\n")}`);
  return files;
}

const WORD = /[A-Za-z_][A-Za-z0-9_$]*/y;

/**
 * Splits one migration file into statements without cutting a trigger body, a CASE … END expression, or a semicolon
 * inside a string literal, quoted identifier or comment. Comments before a statement are dropped; its text is unchanged.
 */
export function splitStatements(sql) {
  const statements = [];
  let current = "";
  let index = 0;
  // Words seen at the top of the current statement, to recognise CREATE [TEMP|TEMPORARY] TRIGGER.
  let head = [];
  let trigger = false;
  // Depth of BEGIN/CASE blocks inside a trigger body. A semicolon ends the statement only at depth 0.
  let depth = 0;
  const finish = () => {
    const text = current.trim();
    if (text) statements.push(text);
    current = "";
    head = [];
    trigger = false;
    depth = 0;
  };
  while (index < sql.length) {
    const char = sql[index];
    const next = sql[index + 1];
    if ((char === "-" && next === "-") || (char === "/" && next === "*")) {
      let end;
      if (char === "-") {
        end = sql.indexOf("\n", index);
        end = end === -1 ? sql.length : end;
      } else {
        end = sql.indexOf("*/", index + 2);
        if (end === -1) throw new Error("unterminated /* comment in migration SQL");
        end += 2;
      }
      // A comment inside a statement stays part of its text; one before the statement's first token is dropped.
      if (current.trim()) current += sql.slice(index, end);
      index = end;
      continue;
    }
    if (char === "'" || char === '"' || char === "`" || char === "[") {
      const close = char === "[" ? "]" : char;
      let end = index + 1;
      for (;;) {
        end = sql.indexOf(close, end);
        if (end === -1) throw new Error(`unterminated ${char} quote in migration SQL`);
        // A doubled quote is an escaped quote inside the literal ('' or "" or ``); brackets do not escape.
        if (close !== "]" && sql[end + 1] === close) { end += 2; continue; }
        break;
      }
      current += sql.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    WORD.lastIndex = index;
    const word = WORD.exec(sql);
    if (word) {
      const upper = word[0].toUpperCase();
      if (head.length < 4) {
        head.push(upper);
        if (head[0] === "CREATE" && (head[1] === "TRIGGER" || (["TEMP", "TEMPORARY"].includes(head[1]) && head[2] === "TRIGGER"))) trigger = true;
      }
      if (trigger) {
        if (upper === "BEGIN" || (upper === "CASE" && depth > 0)) depth++;
        else if (upper === "END" && depth > 0) depth--;
      }
      current += word[0];
      index += word[0].length;
      continue;
    }
    if (char === ";" && depth === 0) {
      finish();
      index++;
      continue;
    }
    current += char;
    index++;
  }
  finish();
  return statements;
}

const CREATED = /^CREATE\s+(?:UNIQUE\s+|TEMP\s+|TEMPORARY\s+)?(TABLE|INDEX|TRIGGER|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_$]*))/i;

/** The schema objects a migration's statements create: [{ type, name }] with type table, index, trigger or view. */
export function createdObjects(statements) {
  return statements.flatMap((statement) => {
    const match = CREATED.exec(statement);
    return match ? [{ type: match[1].toLowerCase(), name: match[2] ?? match[3] ?? match[4] ?? match[5] }] : [];
  });
}

/** The journal without a database: each migration's name, SHA-256 of its bytes and its statements. */
export function readMigrations({ directory = MIGRATIONS_DIRECTORY, through } = {}) {
  const names = migrationJournal(directory);
  const last = through === undefined ? names.length : names.indexOf(through) + 1;
  if (last === 0) throw new Error(`${through}: not in the D1 migration journal`);
  return names.slice(0, last).map((name) => {
    const bytes = readFileSync(join(directory, name));
    return { name, sha256: createHash("sha256").update(bytes).digest("hex"), statements: splitStatements(bytes.toString("utf8")) };
  });
}

/**
 * Applies the journal to a D1 database (anything with prepare(sql).run()), statement by statement, and returns what
 * it applied: [{ name, sha256, statements }]. `through` stops after the named migration (for upgrade tests);
 * `after` starts after it.
 */
export async function applyMigrations(db, { directory = MIGRATIONS_DIRECTORY, through, after } = {}) {
  let migrations = readMigrations({ directory, through });
  if (after !== undefined) {
    const start = migrations.findIndex((migration) => migration.name === after);
    if (start === -1) throw new Error(`${after}: not in the D1 migration journal`);
    migrations = migrations.slice(start + 1);
  }
  for (const migration of migrations) {
    for (const statement of migration.statements) {
      try {
        await db.prepare(statement).run();
      } catch (error) {
        throw new Error(`${migration.name}: ${error.message}\n${statement}`, { cause: error });
      }
    }
  }
  return migrations.map(({ name, sha256, statements }) => ({ name, sha256, statements: statements.length }));
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--list")) {
  console.log(JSON.stringify(readMigrations().map(({ name, sha256, statements }) => ({ name, sha256, statements: statements.length })), null, 1));
}
