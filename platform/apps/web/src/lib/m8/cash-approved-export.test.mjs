import assert from "node:assert/strict";
import { test } from "node:test";
import { approvedCashExport, hasCashExportScope } from "./cash-approved-export.ts";

const selected = { projectId: "project-1", runId: "run-1", receiptSha: "a".repeat(64) };
const path = "/v1/financial/cash-runs/run-1/reviews/review-1/export";
const review = { ...selected, reviewId: "review-1", bindingDigest: "b".repeat(64), effectiveStatus: "approved",
  binding: { artifact: { sha256: selected.receiptSha } }, export: { uri: path, sha256: selected.receiptSha } };

test("only a matching approved export contract opens the fixed selected-run result", () => {
  assert.equal(approvedCashExport(review, selected).path, path);
  for (const patch of [
    { effectiveStatus: "pending" }, { effectiveStatus: "stale" }, { export: null }, { projectId: "other-project" },
    { runId: "other-run" }, { export: { ...review.export, uri: path + "?redact=input" } },
    { export: { ...review.export, sha256: "c".repeat(64) } }, { binding: { artifact: { sha256: "c".repeat(64) } } },
  ]) assert.equal(approvedCashExport({ ...review, ...patch }, selected), null);
});

test("matching bytes still need all three response scope headers", () => {
  const approved = approvedCashExport(review, selected);
  const headers = new Headers({ "x-gefi-cash-run": review.runId, "x-gefi-cash-review": review.reviewId,
    "x-gefi-review-binding": review.bindingDigest, "x-content-sha256": selected.receiptSha });
  assert.equal(hasCashExportScope(headers, approved), true);
  for (const name of ["x-gefi-cash-run", "x-gefi-cash-review", "x-gefi-review-binding"]) {
    const changed = new Headers(headers);
    changed.delete(name);
    assert.equal(hasCashExportScope(changed, approved), false);
    changed.set(name, "other");
    assert.equal(hasCashExportScope(changed, approved), false);
  }
});
