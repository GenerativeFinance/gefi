import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRuns } from "./model-workspace.ts";
import { PACKET_ITEM_KEYS, packetContents, packetCounts } from "./packet-contents.ts";

const [baseline, downside] = initialRuns();

test("the packet lists the seven criterion-1 items once each, in order", () => {
  const items = packetContents(baseline, true);
  assert.deepEqual(items.map((i) => i.key), [...PACKET_ITEM_KEYS]);
  assert.equal(new Set(items.map((i) => i.label)).size, 7);
});

test("statuses never claim more than the local packet holds", () => {
  const byKey = Object.fromEntries(packetContents(baseline, true).map((i) => [i.key, i]));
  assert.equal(byKey.data_rights.status, "not_established");
  assert.equal(byKey.proof_scope.status, "not_established");
  assert.equal(byKey.code.status, "missing");
  assert.equal(byKey.code.shownAt, undefined);
  assert.deepEqual(packetCounts(Object.values(byKey)), { present: 4, missing: 1, not_established: 2 });
});

test("details are bound to the selected run", () => {
  const items = packetContents(downside, false);
  const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
  assert.equal(byKey.assumptions.detail, `${downside.assumptions.length} frozen values with units in ${downside.assumptionVersion}.`);
  assert.ok(byKey.formulas.detail.includes(downside.id));
  assert.match(byKey.evaluation.detail, /C-01 reconciliation fails/);
  assert.match(packetContents(downside, true).find((i) => i.key === "evaluation").detail, /passes/);
});

test("every present or not-established item points to where it is shown", () => {
  for (const item of packetContents(baseline, true)) {
    if (item.status === "missing") continue;
    assert.ok(item.shownAt, item.key);
  }
});
