import assert from "node:assert/strict";
import test from "node:test";
import { AbsentReason, EVIDENCE_ITEMS } from "@gefi/schemas/domain/evidence-bundle";
import { ABSENT_TEXT, BUNDLE_ITEMS, compareBundles, ITEM_GROUPS, printedItems, runStages, strongestReview } from "./run-bundle.ts";

const ref = (kind, id = "r1", digit = "a") => ({ kind, id, sha256: digit.repeat(64) });
const bundle = (items = {}, modelDefinitionId = "model-vc-method-valuation") => ({ subject: { modelDefinitionId },
  items: { ...Object.fromEntries(EVIDENCE_ITEMS.map((name) => [name, { bound: [ref("result")] }])),
    logs: { absent: { reason: "logs_not_recorded" } }, baseline: { absent: { reason: "baseline_not_recorded" } }, ...items } });

test("every contract item appears once, in order, in one group, and every reason has text", () => {
  assert.deepEqual(BUNDLE_ITEMS.map((item) => item.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(BUNDLE_ITEMS[8].label, "Baseline and benchmark");
  assert.deepEqual(ITEM_GROUPS.flatMap((group) => group.items).sort(), [...EVIDENCE_ITEMS].sort());
  assert.deepEqual(Object.keys(ABSENT_TEXT).sort(), [...AbsentReason.options].sort());
  const printed = printedItems(bundle());
  assert.equal(printed[7].missing, "Not recorded for this run. No run kind records redacted logs yet.");
  assert.equal(printed[0].missing, null);
});

test("a comparison never calls an item missing from both runs the same, names what changed, and refuses other models", () => {
  const rows = compareBundles(bundle({ configuration: { bound: [ref("configuration"), ref("input")] }, review: { absent: { reason: "not_reviewed" } } }),
    bundle({ configuration: { bound: [ref("input"), ref("configuration", "r1", "b")] } }));
  const row = (name) => rows.find((entry) => entry.name === name);
  assert.deepEqual([row("baseline").result, row("baseline").text], ["neither", "Not recorded in either"]);
  assert.deepEqual([row("configuration").result, row("configuration").text], ["changed", "Changed: configuration"]);
  assert.deepEqual([row("review").result, row("review").text], ["one_run_only", "Recorded in the other run only. This run: No review decision is recorded."]);
  assert.equal(row("modelVersion").result, "same");
  assert.equal(compareBundles(bundle(), bundle({}, "model-startup-runway")), null);
});

test("stages are stated in words, a failed check still counts as checked, and a rejection outweighs an approval", () => {
  const read = (status, receipts = [{}]) => ({ receipts, evidence: status && { id: "e", status } });
  const done = (...input) => runStages(...input).filter((stage) => stage.done).map((stage) => stage.name);
  assert.deepEqual(done(read("failed", []), "none", "Failed"), ["Inputs recorded", "Checked"]);
  assert.deepEqual(done(read("passed"), "approved", "Passed"), ["Inputs recorded", "Calculated", "Checked", "Awaiting review", "Reviewed"]);
  assert.match(runStages(read("passed"), null, "Passed")[3].text, /could not be read/);
  assert.equal(strongestReview({ research_use: "approved", paper_use: "rejected" }), "rejected");
  assert.equal(strongestReview({ research_use: "none" }), "none");
});
