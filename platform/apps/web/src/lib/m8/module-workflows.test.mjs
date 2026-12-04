import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rebalanceProposal,
  invitationErrors,
  fundingErrors,
  draftSignature,
  filterGuides,
  GUIDES,
  selectionAgainstResults,
} from "./module-workflows.ts";
import { filterModels } from "./model-workspace.ts";
test("whole-share proposal is self-financing and fee accounting reconciles", () => {
  const proposal = rebalanceProposal(10);
  assert.ok(proposal.ok);
  assert.ok(proposal.cash >= 0);
  assert.ok(
    proposal.rows.every(
      (row) => Number.isInteger(row.shares) && row.proposedQty >= 0,
    ),
  );
  assert.ok(
    Math.abs(proposal.postValue + proposal.fees - proposal.total) < 1e-8,
  );
  assert.equal(proposal.total, 108204);
});
test("invalid fee assumptions never generate a proposal", () => {
  for (const fee of [-1, 101, NaN, Infinity])
    assert.equal(rebalanceProposal(fee).ok, false);
});
test("invitation preview requires a valid identity string, bounded demo role and explicit future fixture expiry", () => {
  assert.deepEqual(
    invitationErrors(
      "demo@example.com",
      "report_observer",
      "2026-12-08T00:00:00Z",
    ),
    {},
  );
  assert.ok(
    invitationErrors("bad", "report_observer", "2026-12-08T00:00:00Z").email,
  );
  assert.ok(
    invitationErrors("demo@example.com", "owner", "2026-12-08T00:00:00Z").role,
  );
  assert.ok(
    invitationErrors("demo@example.com", "reviewer", "2026-02-31T00:00:00Z")
      .expiry,
  );
});
test("funding draft rejects undefined instruments, missing rights and invalid monetary amounts", () => {
  const valid = {
    instrument: "task_bounty",
    amount: "1000",
    deliverable: "Versioned test artifact",
    rights: "To be reviewed",
    reviewer: "Proposed reviewer",
    milestone: "Dec 8 draft",
    dispute: "Request changes before acceptance",
  };
  assert.deepEqual(fundingErrors(valid), {});
  for (const edit of [
    { instrument: "investment" },
    { rights: "" },
    { amount: "0" },
    { amount: "Infinity" },
  ])
    assert.ok(Object.keys(fundingErrors({ ...valid, ...edit })).length > 0);
});
test("draft deduplication is independent of field order and preserves exact source scope", () => {
  const first = {
    kind: "task",
    scope: "PRJ-014/RUN-2291",
    payload: { comment: "Check sources", task: "Correct source date" },
  };
  assert.equal(
    draftSignature(first),
    draftSignature({
      ...first,
      payload: { task: "Correct source date", comment: "Check sources" },
    }),
  );
  assert.notEqual(
    draftSignature(first),
    draftSignature({ ...first, scope: "PRJ-014/RUN-2292" }),
  );
});

test("#400: an empty or excluding search never leaves the selected item actionable", () => {
  const ids = (records) => records.map((record) => record.id);
  // Zero-result text search: the selected model is outside the (empty) results.
  assert.deepEqual(filterModels({ q: "no-matching-model-xyz" }), []);
  assert.equal(selectionAgainstResults(ids(filterModels({ q: "no-matching-model-xyz" })), "MDL-0007"), "outside_results");
  // A class filter that excludes the selected model behaves the same way.
  const selected = filterModels({}).find((record) => record.id === "MDL-0007");
  const otherClass = ["deterministic", "predictive", "generative", "grounded_narrative"]
    .find((value) => value !== selected.modelClass);
  assert.equal(selectionAgainstResults(ids(filterModels({ class: otherClass })), "MDL-0007"), "outside_results");
  // Recovery: clearing restores the full list and the selection is actionable again.
  assert.equal(filterModels({}).length, filterModels({ q: "" , class: "" }).length);
  assert.equal(selectionAgainstResults(ids(filterModels({})), "MDL-0007"), "in_results");
  assert.equal(selectionAgainstResults(ids(filterModels({ q: "MDL-0007" })), "MDL-0007"), "in_results");
  assert.equal(selectionAgainstResults([], undefined), "none");
});

test("#400: guide search scopes the open guide to matching results", () => {
  assert.equal(filterGuides("").length, GUIDES.length);
  assert.deepEqual(filterGuides("no-guide"), []);
  assert.equal(selectionAgainstResults(filterGuides("no-guide").map((g) => g.id), "runway"), "outside_results");
  assert.equal(selectionAgainstResults(filterGuides("METADATA").map((g) => g.id), "runway"), "outside_results");
  assert.equal(selectionAgainstResults(filterGuides("runway").map((g) => g.id), "runway"), "in_results");
});
