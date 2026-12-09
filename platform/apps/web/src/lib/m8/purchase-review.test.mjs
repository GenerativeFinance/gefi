import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatRecordedMinor } from "./owner-evaluation-values.ts";
import { journalReconciles, purchaseSources, readPurchaseArchive, readPurchaseCase } from "./purchase-review.ts";

const path = "../../../../../services/quant-engine/tests/reference_studies/";
const plans = JSON.parse(readFileSync(new URL("../../../../../ci/financial-owner-reference-plans.json", import.meta.url)));
function receipt(study) {
  return readFileSync(new URL(path + purchaseSources[study].profile + "-observed.json", import.meta.url));
}
function result(study, id) {
  const archive = readPurchaseArchive(study, JSON.parse(receipt(study)));
  return readPurchaseCase(study, archive.cases.find((item) => item.id === id));
}

test("all 22 rows match the original admission populations and receipt digests", () => {
  let cases = 0;
  for (const [study, source] of Object.entries(purchaseSources)) {
    const bytes = receipt(study);
    const archive = readPurchaseArchive(study, JSON.parse(bytes));
    const plan = plans.find((item) => item.id === source.profile);
    assert.equal(archive.inputSha256, plan.fixtureSha256);
    assert.equal(source.sha, plan.archivedObservationsSha256);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), source.sha);
    assert.deepEqual(archive.cases.map((item) => item.id).sort(), plan.population);
    for (const row of archive.cases) {
      const view = readPurchaseCase(study, row);
      assert.ok(view, row.id);
      if (view.kind === "result") {
        assert.ok(view.checks.every(({ state }) => state !== "Mismatch"), row.id);
        assert.ok(view.entries.every(journalReconciles), row.id);
      }
      cases++;
    }
  }
  assert.equal(cases, 22);
});

test("measurement distinguishes ownership interests and closing costs", () => {
  const view = result("allocation", "noncontrolling-and-previous-interest");
  assert.equal(view.input.valuationDate, "2026-01-01");
  assert.equal(view.input.deferredTaxLiabilityMinor, "10");
  assert.equal(view.allocation.considerationMinor, "170");
  assert.equal(view.allocation.measurementTotalMinor, "210");
  assert.equal(view.allocation.goodwillMinor, "140");
  assert.equal(view.allocation.transactionExpenseExcludedFromConsiderationMinor, "5");
});

test("negative residual and missing input retain distinct outcomes", () => {
  const bargain = result("allocation", "bargain-review");
  assert.equal(bargain.allocation.signedResidualMinor, "-70");
  assert.equal(bargain.allocation.goodwillMinor, "0");
  assert.equal(bargain.allocation.bargainAmountRequiringReviewMinor, "70");
  assert.equal(bargain.top.computationStatus, "bargain_review_required");
  const incomplete = result("allocation", "unresolved-fair-value");
  assert.equal(incomplete.allocation.goodwillMinor, null);
  assert.deepEqual(incomplete.allocation.unresolvedValuationIds, ["technology"]);
  assert.equal(incomplete.checks.find((check) => check.label === "Measurement to residual").state, "Unavailable");
  const missing = result("stepup", "missing-book-value");
  assert.deepEqual(missing.step.unresolvedBookIds, ["technology"]);
  assert.equal(missing.step.months, null);
});

test("period and journal reconcile signed changes, proposed status and recorded zero", () => {
  const book = result("stepup", "book-above-fair-value");
  assert.deepEqual(book.step.months.map((row) => row.incrementalChargeMinor), ["-7", "-6", "-7"]);
  const example = result("journals", "reference-opening-fees-and-amortization");
  assert.equal(example.entries[0].journalStatus, "proposed_requires_authorized_review");
  assert.equal(example.entries[0].debitTotalMinor, "180");
  assert.equal(example.entries[0].creditTotalMinor, "180");
  const altered = structuredClone(example.entries[0]);
  altered.lines[0].debitMinor = "41";
  assert.equal(journalReconciles(altered), false);
  const zero = result("journals", "zero-financing-fee").entries.find((entry) => entry.id === "financing_expense");
  assert.equal(zero.journalStatus, "no_adjustment_zero");
  assert.deepEqual(zero.lines, []);
  const stale = result("journals", "stale-fair-value-context");
  assert.deepEqual(stale.entries, []);
  assert.deepEqual(stale.journalResult.detail, ["fair_value:technology"]);
});

test("untrusted context or inconsistent source values fail closed", () => {
  const archive = readPurchaseArchive("allocation", JSON.parse(receipt("allocation")));
  const currency = structuredClone(archive.cases[0]);
  currency.observed.currency = "EUR";
  assert.equal(readPurchaseCase("allocation", currency), null);
  const tampered = structuredClone(archive.cases[0]);
  tampered.observed.goodwillMinor = "99";
  assert.equal(readPurchaseCase("allocation", tampered).checks.find((check) =>
    check.label === "Goodwill and bargain classification").state, "Mismatch");
  const stepArchive = readPurchaseArchive("stepup", JSON.parse(receipt("stepup")));
  const shiftedBook = structuredClone(stepArchive.cases[0]);
  shiftedBook.observed.bookNetIdentifiableMinor = "41";
  shiftedBook.observed.fairValueNetAdjustmentMinor = "29";
  const shifted = readPurchaseCase("stepup", shiftedBook);
  assert.equal(shifted.checks.find((check) => check.label === "Standalone net assets after deferred tax").state, "Mismatch");
  assert.equal(shifted.checks.find((check) => check.label === "Book to fair-value bridge").state, "Mismatch");
  const refusal = result("journals", "tampered-evidence-content");
  assert.equal(refusal.kind, "refused");
  assert.equal(refusal.error.errorCode, "EVIDENCE_CONTENT_DIGEST_MISMATCH");
});

test("format preserves source precision without Number conversion", () => {
  assert.equal(formatRecordedMinor("-9007199254740992", "KWD", 3), "−9,007,199,254,740.992 KWD (-9007199254740992 minor units)");
  assert.equal(formatRecordedMinor("0", "JPY", 0), "0 JPY (0 minor units)");
  assert.equal(formatRecordedMinor(null, "USD", 2), null);
});
