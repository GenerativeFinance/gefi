// #1275: product code writes audit events only through appendAuditEvent. A direct write would leave an event out of the chain.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const DIRECT_WRITE = /auditEvents"?\]?\s*\.\s*(?:push|unshift|splice)\b|auditEvents\s*(?<![=!<>])=(?![=>])|\.insert\(\s*(?:schema\.)?auditEvents\b|insert\s+into\s+(?:"?public"?\s*\.\s*)?(?:\$\{\s*\w+\(\s*)?["'`]?audit_events\b/i;
const WRITERS = new Set(["packages/audit-events/src/index.ts", "packages/db/src/schema.ts"]);

function* sources(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", "tests", "scripts", "dist", ".next", ".turbo"].includes(entry.name)) yield* sources(path);
    } else if (/\.(ts|tsx|mts|mjs|js)$/.test(entry.name) && !/\.(test|integration)\./.test(entry.name)) yield path;
  }
}

describe("audit events have one writer", () => {
  it("finds no direct write in apps, packages or services", () => {
    const files = ["apps", "packages", "services"].flatMap(name => [...sources(join(root, name))]).map(path => relative(root, path));
    expect(files).toContain("apps/api/src/cash-runs.ts");
    expect(files.filter(file => !WRITERS.has(file) && DIRECT_WRITE.test(readFileSync(join(root, file), "utf8")))).toEqual([]);
  });

  it.each(["state.auditEvents.push({})", "store.auditEvents = []", "db.insert(schema.auditEvents)", "insert into audit_events (kind)", 'INSERT INTO "audit_events"',
    "insert into public.audit_events", 'insert into "public"."audit_events"', 'insert into ${sql("audit_events")}', 'state["auditEvents"].push(row)'])(
    "recognises %s", text => expect(DIRECT_WRITE.test(text)).toBe(true));
  it.each(["state.auditEvents.filter(visible)", "if (a.auditEvents === b)", "auditEvents: [], x = 1"])(
    "accepts %s", text => expect(DIRECT_WRITE.test(text)).toBe(false));
});
