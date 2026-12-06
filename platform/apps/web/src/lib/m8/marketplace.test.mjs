import { test } from "node:test";
import assert from "node:assert/strict";
import { MODELS } from "./model-workspace.ts";
import { MARKET_LISTINGS, marketListing, marketQuery, marketSearch } from "./marketplace.ts";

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
  const state = { q: "atlas cash", class: "deterministic", model: "MDL-0009" };
  assert.deepEqual(marketQuery(marketSearch(state)), state);
  assert.equal(marketSearch({ q: "", class: "", model: "" }), "");
});

test("unknown URL values fall back to defaults", () => {
  assert.deepEqual(marketQuery("?class=bogus&model=MDL-9999&q=x"), { q: "x", class: "", model: "" });
  assert.equal(marketQuery("?q=" + "a".repeat(500)).q.length, 200);
});
