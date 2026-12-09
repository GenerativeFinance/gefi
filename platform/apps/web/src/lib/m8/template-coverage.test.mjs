import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  ADDED_TEMPLATES, COORDINATOR_17_AT_8FF9AB76, DECEMBER_4_TEMPLATES, DESIGN_ISSUES, PENDING_TEMPLATES, areaOf, designIssueFor, templateOf,
} from "./template-coverage.ts";

// src/lib/m8 → src/app
const app = join(dirname(fileURLToPath(import.meta.url)), "../../app");
function pages(dir = app) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return pages(path);
    return entry.name === "page.tsx" ? [relative(app, path).split("\\").join("/")] : [];
  });
}
const all = [...DECEMBER_4_TEMPLATES, ...ADDED_TEMPLATES, ...PENDING_TEMPLATES];

test("every page template in the route tree is mapped exactly once", () => {
  const onDisk = pages();
  const unmapped = onDisk.filter((file) => designIssueFor(file) === null);
  assert.deepEqual(unmapped, [], "add each new template to ADDED_TEMPLATES (or PENDING_TEMPLATES for an open PR)");
  for (const file of onDisk) assert.equal(all.filter((t) => t.file === file).length, 1, `${file} mapped once`);
});

test("no file or route is listed twice, across groups as well", () => {
  const files = all.map((t) => t.file);
  assert.equal(new Set(files).size, files.length, "duplicate file");
  const routes = all.map((t) => templateOf(t.file));
  assert.equal(new Set(routes).size, routes.length, "two groups serve the same route");
});

test("the 4 December table is intact: 49 templates, 12 public, 34 workspace, 3 service, all still on main", () => {
  assert.equal(DECEMBER_4_TEMPLATES.length, 49);
  const count = (area) => DECEMBER_4_TEMPLATES.filter((t) => areaOf(t.file) === area).length;
  assert.deepEqual([count("public"), count("workspace"), count("service")], [12, 34, 3]);
  for (const t of DECEMBER_4_TEMPLATES) assert.ok(existsSync(join(app, t.file)), `${t.file} is no longer in the route tree`);
});

test("added templates exist and pending ones are not counted as added", () => {
  for (const t of ADDED_TEMPLATES) assert.ok(existsSync(join(app, t.file)), `${t.file} missing`);
  const added = new Set(ADDED_TEMPLATES.map((t) => t.file));
  for (const t of PENDING_TEMPLATES) assert.ok(!added.has(t.file), `${t.file} is both added and pending`);
});

test("every owner is a design issue and each mapping follows its stated rule", () => {
  const issueOf = new Map(DECEMBER_4_TEMPLATES.map((t) => [templateOf(t.file), t.designIssue]));
  for (const t of all) assert.ok(DESIGN_ISSUES.includes(t.designIssue), `${t.file}: #${t.designIssue} is not a design issue`);
  for (const t of [...ADDED_TEMPLATES, ...PENDING_TEMPLATES]) {
    const route = templateOf(t.file);
    assert.ok(Number.isInteger(t.pr) && t.pr > 0, `${t.file}: introducing PR`);
    if (t.sourceIssue !== undefined) assert.ok(!DESIGN_ISSUES.includes(t.sourceIssue), `${t.file}: a design-issue reference is basis "pr-reference"`);
    if (t.basis === "nearest-covered-route") {
      assert.ok(issueOf.has(t.parent), `${t.file}: parent ${t.parent} is not in the 4 December table`);
      assert.ok(t.parent === "/" || route.startsWith(`${t.parent}/`), `${t.file}: ${t.parent} is not an ancestor of ${route}`);
      // The nearest covered ancestor: no longer covered prefix exists.
      const closer = [...issueOf.keys()].filter((r) => r !== "/" && route.startsWith(`${r}/`) && r.length > (t.parent ?? "").length);
      assert.deepEqual(closer, [], `${t.file}: a nearer covered ancestor exists`);
      assert.equal(t.designIssue, issueOf.get(t.parent), `${t.file}: owner differs from ${t.parent}`);
    } else {
      assert.equal(t.basis, "pr-reference");
      assert.equal(t.parent, undefined);
    }
  }
});

test("templateOf strips route groups and the page file", () => {
  assert.equal(templateOf("(public)/page.tsx"), "/");
  assert.equal(templateOf("(workspace)/models/[slug]/versions/[versionId]/page.tsx"), "/models/[slug]/versions/[versionId]");
  assert.equal(designIssueFor("(workspace)/no-such-route/page.tsx"), null);
});

test("the 17 counted at 8ff9ab76 are all still on main and mapped as added", () => {
  assert.equal(COORDINATOR_17_AT_8FF9AB76.length, 17);
  assert.equal(new Set(COORDINATOR_17_AT_8FF9AB76).size, 17);
  const added = new Set(ADDED_TEMPLATES.map((t) => t.file));
  for (const file of COORDINATOR_17_AT_8FF9AB76) {
    assert.ok(added.has(file), `${file} is not in ADDED_TEMPLATES`);
    assert.ok(existsSync(join(app, file)), `${file} is no longer in the route tree`);
  }
  assert.equal(DECEMBER_4_TEMPLATES.length + COORDINATOR_17_AT_8FF9AB76.length, 66);
});
