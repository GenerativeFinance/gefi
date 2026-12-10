import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { incompleteIpoTerms, incompleteTermsScope, ipoReviewHref, ipoTermsView } from "./ipo-incomplete-terms.ts";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const scenarios = json("./ipo-review-fixture.json");
const selected = scenarios.find(({ id }) => id === "fractional-conversion");
const raw = readFileSync(new URL("../../../../../services/quant-engine/tests/reference_studies/ipo-2026-12-04-observed.json", import.meta.url));
const source = JSON.parse(raw);

test("conversion guidance is bound to the exact frozen rejected input and receipt", () => {
  const context = incompleteIpoTerms(selected);
  assert.ok(context);
  assert.equal(createHash("sha256").update(raw).digest("hex"), context.source.sha256);
  assert.equal(context.source.revision, "6625746095e8f4ce96f0085d9c2d002ed41f4d4f");
  assert.equal(context.source.pointer, "/cases/4");
  const original = source.cases[4];
  assert.equal(original.id, context.scenarioId);
  assert.deepEqual(context.input, original.input);
  assert.deepEqual(context.observed, original.observed);
  assert.equal(context.observed.errorCode, "UNRESOLVED_OR_FRACTIONAL_CONVERSION");
  assert.equal(context.observed.field, "security");
});

test("fractional entitlement is unresolved rather than an absent ratio or zero output", () => {
  const { input, observed } = incompleteIpoTerms(selected);
  assert.deepEqual(input.securities[1], {
    id: "preferred", units: "20", commonNumerator: 1, commonDenominator: 3,
    conversionStatus: "supplied_approved_conversion",
  });
  // Independent rational arithmetic: 20/3 is 6 plus 2/3, never six or seven shares.
  assert.equal(20n / 3n, 6n);
  assert.equal(20n % 3n, 2n);
  assert.equal(input.splitNumerator, 1);
  assert.equal(input.splitDenominator, 1);
  assert.equal(input.offeringDate, "2026-01-01");
  assert.deepEqual(input.pricePointsMinor, ["10", "20"]);
  assert.equal(input.issuerFixedFeesMinor, "5");
  assert.equal(input.sellerFixedFeesMinor, "2");
  assert.equal(input.currency, "USD");
  assert.equal(input.minorDigits, 2);
  assert.equal(selected.endpoints, null);
  assert.equal(selected.primaryDilutionFraction, null);
  assert.deepEqual(Object.keys(observed).sort(), ["errorCode", "field"]);
});

test("context round trip retains provisional scenario identity, never chooses a computed substitute", () => {
  const contextHref = ipoReviewHref(selected.id, true);
  const resultHref = ipoReviewHref(selected.id);
  assert.equal(contextHref.pathname, resultHref.pathname);
  assert.deepEqual(contextHref.query, { ipoScenario: "fractional-conversion", ipoTerms: "security" });
  assert.deepEqual(resultHref.query, { ipoScenario: "fractional-conversion" });
  assert.equal(contextHref.hash, "ipo-conversion-input");
  assert.equal(resultHref.hash, "ipo-scenario-result");
  const restored = scenarios.find(({ id }) => id === resultHref.query.ipoScenario);
  assert.equal(restored, selected);
  assert.equal(restored.endpoints, null);
  assert.equal(restored.source.sha256, selected.source.sha256);
  assert.equal(ipoTermsView(undefined), "scenario");
  assert.equal(ipoTermsView("security"), "security");
  for (const invalid of ["", "unknown", ["security"], ["security", "security"]]) {
    assert.equal(ipoTermsView(invalid), "unavailable");
  }
});

test("unknown, unbound and computed scenarios cannot receive this conversion explanation", () => {
  assert.equal(incompleteIpoTerms(), undefined);
  for (const scenario of scenarios.filter((s) => s !== selected)) assert.equal(incompleteIpoTerms(scenario), undefined);
  for (const patch of [
    { id: "unknown" }, { endpoints: [] }, { errorCode: null }, { currency: "EUR" }, { minorDigits: 0 },
    { pricePointsMinor: ["20", "10"] },
    ...["revision", "path", "sha256"].map((key) => ({ source: { ...selected.source, [key]: "mismatch" } })),
  ]) assert.equal(incompleteIpoTerms({ ...selected, ...patch }), undefined);
});

test("guidance is read-only, correctly scoped and leaves existing proceeds intact", () => {
  const before = JSON.stringify(scenarios);
  incompleteIpoTerms(selected);
  ipoReviewHref(selected.id, true);
  assert.equal(JSON.stringify(scenarios), before);
  assert.match(incompleteTermsScope.label, /synthetic input/);
  assert.match(incompleteTermsScope.detail, /no terms are edited, approved or recalculated/);
  assert.match(incompleteTermsScope.unavailable, /unavailable.*conversion unresolved/);
  // Existing #887's independently verified proceeds retain both indicative prices.
  assert.deepEqual(scenarios[0].endpoints.map((r) => [r.issuerNetProceedsMinor, r.sellerNetProceedsMinor]), [["209", "110"], ["423", "221"]]);
  assert.deepEqual(scenarios[1].endpoints.map((r) => r.issuerNetProceedsMinor), ["-5", "-5"]);
  assert.deepEqual(scenarios[2].endpoints.map((r) => r.issuerFundingGapMinor), ["5", "5"]);
});
