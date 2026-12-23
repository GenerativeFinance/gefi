import { test } from "node:test";
import assert from "node:assert/strict";
import { INVENTORY, catalogueResultKind, catalogueSummary, countBy, describeCatalogueQuery, filterInventory, findEntry } from "./inventory.ts";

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

test("G02-S01 summary is 1 + 1 + 90 = 92 and matches the inventory length", () => {
  const s = catalogueSummary();
  assert.deepEqual([s.run, s.sample, s.spec], [1, 1, 90]);
  assert.equal(s.total, 92);
  assert.equal(s.total, INVENTORY.length);
});

test("each card's result kind follows its availability", () => {
  assert.equal(catalogueResultKind({ availability: "run" }), "Browser-local");
  assert.equal(catalogueResultKind({ availability: "sample" }), "Demo fixture · synthetic sample");
  assert.equal(catalogueResultKind({ availability: "spec" }), null);
});

test("a calculator marked temporarily unavailable still counts and stays browser-local", () => {
  const entries = INVENTORY.map((e) => (e.slug === "cash-flow-runway" ? { ...e, availability: "down" } : e));
  const s = catalogueSummary(entries);
  assert.equal(s.down, 1);
  assert.equal(s.run, 0);
  assert.equal(s.total, 92);
  assert.equal(catalogueResultKind(entries.find((e) => e.slug === "cash-flow-runway")), "Browser-local");
});

test("catalogue query description: empty, filtered and all", () => {
  const empty = describeCatalogueQuery({ q: "carbon credits" }, filterInventory({ q: "carbon credits" }).results.length);
  assert.equal(empty.state, "empty");
  assert.equal(empty.describe, "“carbon credits”");

  const query = { job: "forecast-cash", availability: "run" };
  const { results } = filterInventory(query);
  const filtered = describeCatalogueQuery(query, results.length);
  assert.equal(filtered.state, "filtered");
  assert.equal(filtered.countLine, "1 of 92 models match “forecast cash · available to run”");
  assert.equal(filtered.appliedLine, "Filters applied: job “forecast cash”, availability “available to run”.");
  assert.equal(filtered.remainingLine, "The other 91 records are still in the catalogue and come back when you clear the filters.");

  const all = describeCatalogueQuery({}, filterInventory({}).results.length);
  assert.equal(all.state, "all");
  assert.equal(all.countLine, "92 of 92 models shown");
});

test("G02-S01 example rows follow the filtered results and name what can be opened", async () => {
  const { catalogueExampleRows } = await import("./inventory.ts");
  const rows = catalogueExampleRows(filterInventory({}).results);
  assert.deepEqual(rows.map((r) => r.entry.slug).slice(0, 2), ["cash-flow-runway", "credit-oracle"]);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].resultKind, "Browser-local");
  assert.equal(rows[1].openable, "Synthetic evaluation EVAL-0440");
  assert.equal(rows.find((r) => r.entry.slug === "renewable-project-modeler")?.resultKind, "None");
  assert.equal(catalogueExampleRows(filterInventory({ q: "zzzz-no-match" }).results).length, 0);
  assert.deepEqual(catalogueExampleRows(filterInventory({ job: "forecast-cash", availability: "run" }).results).map((r) => r.entry.slug), ["cash-flow-runway"]);
});
