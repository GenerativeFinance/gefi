import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { blankComments, markdown, servedFiles, sweepText, TOKENS } from "../../../scripts/public-claims-sweep.mjs";

// #1288: the sweep is report-only; #1290 makes it fail.
const web = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("the sweep covers exactly the #1288 served scope and exits 0", () => {
  const { scanned } = servedFiles();
  assert.ok(scanned.some((f) => f.includes("/src/app/(public)/privacy/page.tsx")));
  assert.ok(scanned.some((f) => f.endsWith("/src/lib/site/model-leads.json")));
  assert.ok(scanned.some((f) => f.includes("/src/components/site/")));
  assert.ok(!scanned.some((f) => /\(workspace\)|\(services\)|\.test\.|\.css$/.test(f)));
  const out = execFileSync(process.execPath, ["scripts/public-claims-sweep.mjs", "--json"], { cwd: web, encoding: "utf8" });
  const { rows, workspace } = JSON.parse(out);
  assert.ok(rows.length > 0 && Number.isInteger(workspace));
  for (const row of rows) assert.ok(row.owner && Number.isInteger(row.issue), `${row.file}:${row.line} has an owner and target issue`);
});

test("every token in the issue is matched, and comments are not", () => {
  assert.equal(TOKENS.length, 13);
  const text = "99.9% uptime, $99/mo, 40 ms, SLA, SOC 2, ISO 27001, certified, live, real-time, verified, federated, production, GA";
  assert.deepEqual([...new Set(sweepText(text, "x.json").map((r) => r.token))].sort(), TOKENS.map((t) => t.id).sort());
  assert.deepEqual(sweepText("// live\nconst a = 1; /* SOC 2 */\n", "x.ts"), []);
  assert.equal(blankComments("a\n// b\nc").split("\n").length, 3);
  assert.equal(sweepText('const u = "https://x"; // live', "x.ts").length, 1, "a trailing // after code is kept, so URLs survive");
});

test("the Markdown table preserves a literal backslash next to a pipe", () => {
  const slash = String.fromCharCode(92);
  const file = "src/app/(public)/privacy/page.tsx";
  const rows = [{ file, line: 3, token: "soc", text: "SOC" + slash + "| ISO", owner: "Review owner", issue: 1254 }];
  const rendered = markdown({ rows, scanned: [file], skipped: [], workspace: 0 });
  assert.ok(rendered.includes("SOC" + slash.repeat(3) + "| ISO | Review owner | #1254 |"));
});
