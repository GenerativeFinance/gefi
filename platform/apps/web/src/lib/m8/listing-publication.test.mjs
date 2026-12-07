import assert from "node:assert/strict";
import test from "node:test";
import { act, availableActions, failing, INITIAL_DRAFT, publicationChecks, startPublication } from "./listing-publication.ts";

const keys = (draft) => failing(draft).map((c) => c.key);

test("each version's states come from its own records", () => {
  assert.deepEqual(keys({ ...INITIAL_DRAFT, version: "0.4" }), ["permission", "claims"]);
  assert.match(publicationChecks({ ...INITIAL_DRAFT, version: "0.4" }).find((c) => c.key === "permission").detail, /Expired permission: GR-0031 for DS-0112 ended 30 Nov 2026/);
  const v6 = publicationChecks({ ...INITIAL_DRAFT, version: "0.6" });
  assert.deepEqual(v6.filter((c) => !c.passed).map((c) => c.key), ["review", "evaluation", "runtime", "claims"]);
  assert.match(v6.find((c) => c.key === "evaluation").detail, /Stale evidence: EVAL-0440 evaluates v0\.5, not v0\.6/);
  assert.match(v6.find((c) => c.key === "runtime").detail, /Unsupported runtime: GPU runtime \(planned\)/);
  // v0.6's evaluation claim is unsupported because the evaluation is of another version.
  assert.match(v6.find((c) => c.key === "claims").detail, /no evaluation of this version/);
});

test("v0.5 passes once the unsupported claim is removed and the condition disclosed", () => {
  assert.deepEqual(keys(INITIAL_DRAFT), ["claims", "disclosure"]);
  assert.match(publicationChecks(INITIAL_DRAFT).find((c) => c.key === "claims").detail, /Outperforms bank scorecards.*F-3/);
  const fixed = { version: "0.5", claims: ["C-1", "C-2"], disclosed: true };
  assert.deepEqual(keys(fixed), []);
  assert.deepEqual(keys({ ...fixed, claims: [] }), ["claims"]);
  // Expiry is a date comparison: the 0.4 grant was in force on its last day.
  assert.ok(!failing({ ...fixed, version: "0.4" }, "2026-11-30").some((c) => c.key === "permission"));
});

test("publisher → reviewer → published → withdrawn, with refusals that change nothing", () => {
  let p = startPublication();
  const before = p;
  p = act(p, "priya", { type: "submit" });
  assert.equal(p.status, "draft");
  assert.equal(p.log.at(-1).done, false);
  assert.match(p.log.at(-1).message, /2 checks must pass first/);
  assert.deepEqual(p.draft, before.draft);

  p = act(p, "lena", { type: "edit", draft: { version: "0.5", claims: ["C-1", "C-2"], disclosed: true } });
  assert.match(p.log.at(-1).message, /only the publisher can/);
  assert.deepEqual(p.draft, INITIAL_DRAFT);

  p = act(p, "priya", { type: "edit", draft: { version: "0.5", claims: ["C-1", "C-2"], disclosed: true } });
  p = act(p, "priya", { type: "submit" });
  assert.equal(p.status, "in_review");
  assert.deepEqual(p.submitted.claims, ["Estimates a 12-month default probability for each SME borrower", "AUC 0.781 on a fixture split (EVAL-0440)"]);
  assert.deepEqual(availableActions(p), ["approve", "request_changes"]);

  // Editing is locked while in review; the publisher cannot approve their own listing.
  assert.equal(act(p, "priya", { type: "edit", draft: INITIAL_DRAFT }).draft.claims.length, 2);
  assert.match(act(p, "priya", { type: "approve" }).log.at(-1).message, /only the reviewer can/);
  assert.match(act(p, "tomas", { type: "request_changes", reason: "  " }).log.at(-1).message, /Say what must change/);

  p = act(p, "tomas", { type: "request_changes", reason: "Name the fixture split in the evaluation claim." });
  assert.equal(p.status, "changes_requested");
  p = act(p, "priya", { type: "submit" });
  p = act(p, "tomas", { type: "approve" });
  assert.equal(p.status, "published");
  assert.equal(p.published.version, "0.5");
  assert.deepEqual(p.published.disclosure, ["DS-0115 is excluded from training; the listing must say so."]);

  p = act(p, "priya", { type: "withdraw" });
  assert.equal(p.status, "withdrawn");
  assert.match(p.log.at(-1).message, /existing demo licences keep read access/);
  assert.deepEqual(availableActions(p), ["redraft"]);
  p = act(p, "priya", { type: "redraft" });
  assert.equal(p.status, "draft");
  assert.equal(p.log.filter((e) => e.done).length, 6);
});
