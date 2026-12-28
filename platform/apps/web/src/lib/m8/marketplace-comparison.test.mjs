import assert from "node:assert/strict";
import { test } from "node:test";
import { comparisonEvidence, marketplaceComparison, marketplaceComparisonHref } from "./marketplace-comparison.ts";
import { marketQuery } from "./marketplace.ts";

test("comparison keeps both exact version IDs and the selected listing's browse context", () => {
  const listing = marketQuery("?q=SME&class=predictive&domain=Lending&model=MDL-0012");
  const url = new URL(marketplaceComparisonHref(listing, "0.4", "0.5"), "http://localhost");
  const { listing: restored, pair } = marketplaceComparison(url.searchParams);
  assert.deepEqual(restored, listing);
  assert.equal(pair.first.version, "0.4");
  assert.equal(pair.second.version, "0.5");
});

test("a duplicated or unknown version yields no comparison", () => {
  for (const second of ["0.5", "0.7", ""]) {
    assert.equal(marketplaceComparison(new URLSearchParams({ first: "0.5", second })).pair, null);
  }
});

test("the menus show the versions of the address, also when there is nothing to compare", () => {
  assert.deepEqual(marketplaceComparison(new URLSearchParams({ first: "0.6", second: "0.6" })).chosen, { first: "0.6", second: "0.6" });
  assert.deepEqual(marketplaceComparison(new URLSearchParams({ first: "9.9" })).chosen, { first: "0.5", second: "0.6" });
});

test("a prior version's evidence ID remains visible without inheriting its result", () => {
  const { pair } = marketplaceComparison(new URLSearchParams({ first: "0.5", second: "0.6" }));
  assert.match(comparisonEvidence(pair.first), /EVAL-0440 · AUC 0\.781/);
  assert.equal(comparisonEvidence(pair.second), "No evaluation of v0.6. EVAL-0440 covers v0.5 only.");
  assert.equal(comparisonEvidence({ ...pair.second, evaluation: null }), "No evaluation is recorded for this version.");
});
