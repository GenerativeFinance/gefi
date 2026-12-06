import { test } from "node:test";
import assert from "node:assert/strict";
import { MODELS } from "./model-workspace.ts";
import { FACETS, MARKET_LISTINGS, NO_FACETS, facetCounts, facetValue, filterMarket, marketListing, marketQuery, marketSearch } from "./marketplace.ts";

test("every demo descriptor has exactly one listing with a question", () => {
  assert.deepEqual(Object.keys(MARKET_LISTINGS).sort(), MODELS.map((m) => m.id).sort());
  for (const model of MODELS) assert.match(marketListing(model.id).question, /\?$/);
});

test("only connected capabilities describe an output without marking it planned", () => {
  for (const model of MODELS) {
    const planned = /\(planned\)\.?$/.test(marketListing(model.id).output);
    assert.equal(planned, model.capability !== "local_fixture", model.id);
  }
});

test("an expired entitlement is a dated demo record, separate from price", () => {
  const expired = MODELS.filter((m) => marketListing(m.id).entitlement.state === "expired");
  assert.deepEqual(expired.map((m) => m.id), ["MDL-0012"]);
  for (const listing of Object.values(MARKET_LISTINGS)) assert.equal("price" in listing, false);
});

test("filters and selection round-trip through the URL", () => {
  const state = { q: "atlas cash", class: "deterministic", ...NO_FACETS, domain: "Company finance", runtime: "Not connected", model: "MDL-0009" };
  assert.deepEqual(marketQuery(marketSearch(state)), state);
  assert.equal(marketSearch({ q: "", class: "", ...NO_FACETS, model: "" }), "");
});

test("unknown URL values fall back to defaults", () => {
  assert.deepEqual(marketQuery("?class=bogus&task=Astrology&model=MDL-9999&q=x"), { q: "x", class: "", ...NO_FACETS, model: "" });
  assert.equal(marketQuery("?q=" + "a".repeat(500)).q.length, 200);
});

const ALL = { q: "", class: "", ...NO_FACETS };

test("facets are orthogonal: one value per descriptor, and no facet repeats model class", () => {
  for (const { key } of FACETS) {
    for (const model of MODELS) assert.ok(facetValue(model, key).length > 0, `${model.id} ${key}`);
    const total = facetCounts(ALL, key).reduce((sum, option) => sum + option.count, 0);
    assert.equal(total, MODELS.length, `${key} counts add up to every descriptor`);
    // A facet that merely renamed model class would group descriptors exactly as class does.
    const samePartition = MODELS.every((m) => MODELS.every((n) =>
      (m.modelClass === n.modelClass) === (facetValue(m, key) === facetValue(n, key))));
    assert.equal(samePartition, false, `${key} duplicates model class`);
  }
});

test("each option's count is exactly what choosing it returns, given the other filters", () => {
  const scenarios = [ALL, { ...ALL, domain: "Lending" }, { ...ALL, class: "deterministic", runtime: "Not connected" }, { ...ALL, q: "atlas" }];
  for (const filters of scenarios) {
    for (const key of ["class", ...FACETS.map((f) => f.key)]) {
      for (const { value, count } of facetCounts(filters, key)) {
        assert.equal(filterMarket({ ...filters, [key]: value }).length, count, `${JSON.stringify(filters)} ${key}=${value}`);
      }
    }
  }
});

test("lending and runtime filters combine", () => {
  assert.deepEqual(filterMarket({ ...ALL, domain: "Lending" }).map((m) => m.id).sort(), ["MDL-0010", "MDL-0012"]);
  assert.deepEqual(filterMarket({ ...ALL, domain: "Lending", licence: "Expired entitlement" }).map((m) => m.id), ["MDL-0012"]);
  assert.deepEqual(filterMarket({ ...ALL, domain: "Lending", runtime: "Local fixture calculator" }), []);
});
