import { describe, expect, it } from "vitest";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { fileURLToPath } from "node:url";
import { assertMigrationHistory } from "./migration-state";

const expected = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
const history = () => expected.map(entry => ({ hash: entry.hash, created_at: String(entry.folderMillis) }));

describe("shipped PostgreSQL migration identity", () => {
  it("accepts every shipped migration, preserving input records", () => {
    const rows = history(), before = structuredClone(rows);
    assertMigrationHistory(rows);
    expect(rows).toEqual(before);
    assertMigrationHistory(rows.map(row => ({ ...row, created_at: BigInt(row.created_at) })));
  });
  it("rejects missing, duplicated, substituted, reordered and future histories", () => {
    const rows = history();
    expect(rows.length).toBeGreaterThan(2);
    const invalid = [[], rows.slice(0, -1), rows.slice(1),
      [rows[0], ...rows], [...rows, { hash: "0".repeat(64), created_at: "9999999999999" }],
      [...rows].reverse(), rows.map((row, i) => i === 0 ? { ...row, hash: "f".repeat(64) } : row),
      rows.map((row, i) => i === 0 ? { ...row, created_at: String(Number(row.created_at) + 1) } : row)];
    for (const records of invalid) expect(() => assertMigrationHistory(records)).toThrow("database_migration_history_mismatch");
  });
});
