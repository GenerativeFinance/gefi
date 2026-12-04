import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rebalanceProposal,
  invitationErrors,
  fundingErrors,
  draftSignature,
} from "./module-workflows.ts";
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
test("guide search matches title or task and an empty query keeps every guide", async () => {
  const { filterGuides, GUIDES } = await import("./module-workflows.ts");
  assert.deepEqual(filterGuides("").map((g) => g.id), GUIDES.map((g) => g.id));
  assert.deepEqual(filterGuides("RUNWAY").map((g) => g.id), ["runway"]);
  assert.deepEqual(filterGuides("reviewer").map((g) => g.id), ["evidence"]);
  assert.deepEqual(filterGuides("no-guide"), []);
});
test("a selection excluded by the filter is outside the results, never a result", async () => {
  const { selectionPlacement, filterGuides } = await import("./module-workflows.ts");
  const { filterModels } = await import("./model-workspace.ts");
  assert.equal(selectionPlacement(filterModels({ q: "" }), "MDL-0007"), "result");
  assert.equal(selectionPlacement(filterModels({ q: "no-matching-model-xyz" }), "MDL-0007"), "outside");
  const selected = filterModels({}).find((m) => m.id === "MDL-0007");
  const otherClass = filterModels({}).find((m) => m.modelClass !== selected.modelClass).modelClass;
  const byClass = filterModels({ class: otherClass });
  assert.ok(byClass.length > 0);
  assert.equal(selectionPlacement(byClass, "MDL-0007"), "outside");
  assert.equal(selectionPlacement(filterGuides("metadata"), "runway"), "outside");
  assert.equal(selectionPlacement(filterGuides("runway"), "runway"), "result");
  assert.equal(selectionPlacement(filterGuides(""), undefined), "missing");
});
