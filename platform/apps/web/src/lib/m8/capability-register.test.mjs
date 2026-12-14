// #112: the capability register names only operations, routes and evidence that exist, and an observation
// can be shown only for a known capability at a concrete revision.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { CAPABILITIES, OBSERVATIONS, latestObservation } from "./capability-register.ts";

const web = new URL("../../../", import.meta.url).pathname;
const routeFile = (route) =>
  ["(workspace)", "(services)", "(public)"].map((group) => `${web}src/app/${group}${route}/page.tsx`).find(existsSync);

test("every capability points at a real route and a real evidence script", () => {
  const ids = new Set();
  for (const capability of CAPABILITIES) {
    assert.ok(!ids.has(capability.id), `duplicate ${capability.id}`);
    ids.add(capability.id);
    assert.ok(routeFile(capability.route), `${capability.id}: route ${capability.route} has a page`);
    assert.ok(existsSync(web + capability.evidence), `${capability.id}: ${capability.evidence} exists`);
    assert.ok(capability.operatorAction.length > 0, `${capability.id}: operator action stated`);
  }
});

test("observations are tied to a known capability, a commit and a command", () => {
  const ids = new Set(CAPABILITIES.map((c) => c.id));
  for (const observation of OBSERVATIONS) {
    assert.ok(ids.has(observation.capability), observation.capability);
    assert.match(observation.revision, /^[0-9a-f]{7,40}$/);
    assert.match(observation.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(["passed", "failed"].includes(observation.result));
    assert.ok(observation.command.includes(CAPABILITIES.find((c) => c.id === observation.capability).evidence));
  }
});

test("a capability without an observation reports none rather than a default pass", () => {
  const unobserved = CAPABILITIES.find((c) => !OBSERVATIONS.some((o) => o.capability === c.id));
  if (unobserved) assert.equal(latestObservation(unobserved.id), null);
  assert.equal(latestObservation("no-such-capability"), null);
});

test("a later observation on the same date supersedes an earlier one", () => {
  const base = { capability: "job-history", command: "x", summary: "x" };
  const list = [
    { ...base, revision: "aaaa", date: "2026-12-09", result: "failed" },
    { ...base, revision: "bbbb", date: "2026-12-09", result: "passed" },
    { ...base, revision: "cccc", date: "2026-12-08", result: "failed" },
  ];
  assert.equal(latestObservation("job-history", list).revision, "bbbb");
  // The recorded register resolves to the last entry on its newest date.
  const recorded = OBSERVATIONS.filter((o) => o.capability === "job-history");
  const newest = recorded.map((o) => o.date).sort().at(-1);
  assert.deepEqual(latestObservation("job-history"), recorded.filter((o) => o.date === newest).at(-1));
});

// Every workspace page whose imports reach the owner API relay must be in the register, so a newly mounted
// integration cannot ship without a row (and therefore without an explicit "Not observed" until it is checked).
test("every page that reaches /api/control has a register entry", () => {
  const src = web + "src/";
  const resolveImport = (from, spec) => {
    const base = spec.startsWith("@/") ? src + spec.slice(2) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
    if (!base) return null;
    return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((f) => existsSync(f) && !f.endsWith("/")) ?? null;
  };
  const reaches = new Map();
  const callsOwner = (file, seen = new Set()) => {
    if (reaches.has(file)) return reaches.get(file);
    if (seen.has(file)) return false;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    // A string literal that starts with the relay path (API_BASE, fetch URLs). Prose and source-file paths that only
    // mention it, such as "apps/web/src/app/api/control/[...path]/route.ts", do not call the owner API.
    let hit = /["'`]\/api\/control/.test(text);
    // Type-only imports are erased at build time, so they cannot carry a page to the relay.
    for (const [, typeOnly, spec] of text.matchAll(/(?:import|export)\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']/g)) {
      if (hit) break;
      if (typeOnly) continue;
      const target = resolveImport(file, spec);
      if (target && /\.(ts|tsx)$/.test(target)) hit = callsOwner(target, seen);
    }
    reaches.set(file, hit);
    return hit;
  };
  const pages = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === "page.tsx") pages.push(path);
    }
  };
  walk(src + "app");
  const routeOf = (page) => page.slice((src + "app").length).replace(/\/\([^)]+\)/g, "").replace(/\/page\.tsx$/, "") || "/";
  const registered = new Set(CAPABILITIES.map((c) => c.route));
  const owner = pages.filter((page) => !page.includes("/api/") && !page.includes("/integration-review/") && callsOwner(page)).map(routeOf);
  assert.ok(owner.length >= 5, `found ${owner.length} owner-API pages`);
  assert.deepEqual(owner.filter((route) => !registered.has(route)).sort(), []);
});
