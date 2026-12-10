// #112: the capability register names only operations, routes and evidence that exist, and an observation
// can be shown only for a known capability at a concrete revision.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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
