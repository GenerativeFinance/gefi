import { test } from "node:test";
import assert from "node:assert/strict";
import { INVENTORY, countBy, filterInventory, findEntry } from "./inventory.ts";

test("public inventory keeps all 92 definitions with one availability each", () => {
  assert.equal(INVENTORY.length, 92);
  assert.deepEqual(countBy(INVENTORY), { run: 1, sample: 1, spec: 90, down: 0 });
  assert.equal(new Set(INVENTORY.map((e) => e.slug)).size, 92);
});

test("the only runnable entry is the cash-flow & runway calculation", () => {
  const run = INVENTORY.filter((e) => e.availability === "run");
  assert.deepEqual(run.map((e) => e.slug), ["cash-flow-runway"]);
  assert.equal(findEntry("startup-runway-tracker")?.slug, "cash-flow-runway");
});

test("GF-M09 stays a research-only rule assessment, not a validated forecast", () => {
  const model = findEntry("vendor-risk-aiops");
  assert.ok(model);
  assert.equal(model?.availability, "spec");
  assert.equal(model?.job, "risk");
  assert.equal(model?.output, "Calculated result");
  assert.match(model?.question ?? "", /risk review/);
});

test("facet counts are derived from the same filtered list", () => {
  const { results, facetCounts, facetTotal } = filterInventory({ job: "forecast-cash" });
  assert.equal(results.length, facetTotal);
  assert.equal(facetCounts.run + facetCounts.sample + facetCounts.spec + facetCounts.down, facetTotal);
  assert.equal(results[0].slug, "cash-flow-runway");
  const runnable = filterInventory({ job: "forecast-cash", availability: "run" });
  assert.equal(runnable.results.length, 1);
  assert.equal(filterInventory({ q: "zzzz-no-match" }).results.length, 0);
});
