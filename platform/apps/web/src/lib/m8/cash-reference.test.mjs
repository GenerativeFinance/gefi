import assert from "node:assert/strict";
import test from "node:test";
import { CASH_REFERENCE_VERSION, cashReferenceHref, cashReferenceLabel, recordedNumericsVersion } from "./cash-reference.ts";
import { LEARNING_DOCS } from "./learning-content.ts";

test("only the exact recorded version has a reference", () => {
  const href = cashReferenceHref("cashflow-1.0.0");
  assert.equal(href, "/learn?doc=cash-review#learning-reference-heading");
  for (const other of ["1.1.0", "cashflow-1.0.1", "cashflow-1-0-0", "", null, undefined, "33333333-3333-4333-8333-333333333333-v3"])
    assert.equal(cashReferenceHref(other), null);
  const doc = LEARNING_DOCS.find((item) => item.id === new URL(href, "http://x").searchParams.get("doc"));
  assert.match(doc.contract, new RegExp(CASH_REFERENCE_VERSION.replaceAll(".", "-")));
  assert.equal(cashReferenceLabel("cashflow-1.0.0"), "Review and export reference for cashflow-1.0.0 (opens in a new tab)");
});

test("the version comes from the verified result; a missing one stays missing", () => {
  assert.equal(recordedNumericsVersion({ result: { numericsVersion: "cashflow-1.0.0" } }), "cashflow-1.0.0");
  for (const document of [null, {}, { result: {} }, { result: { numericsVersion: 1 } }, { result: { numericsVersion: "" } }])
    assert.equal(recordedNumericsVersion(document), null);
});
