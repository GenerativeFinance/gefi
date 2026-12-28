import assert from "node:assert/strict";
import test from "node:test";
import { modelOfLink, reviewKey, sameModel } from "./round-pack-identity.ts";
import { calculate, sameInput } from "./round-pack-results.ts";

const a1 = { modelId: "a", modelVersion: 1 }, a2 = { modelId: "a", modelVersion: 2 }, b1 = { modelId: "b", modelVersion: 1 };
const run = (model) => ({ model });

test("runs belong together only on the same version of the same model, whatever their inputs", () => {
  assert.equal(sameModel(a1, { ...a1 }), true);
  for (const [left, right] of [[a1, a2], [a1, b1], [a1, null], [null, null], [undefined, a1]]) assert.equal(sameModel(left, right), false);
  assert.equal(sameInput({ investmentMinor: "1" }, { investmentMinor: "1" }), true, "equal inputs say nothing about the model");
});

test("a link is one pack, no pack yet, or a contradiction", () => {
  assert.equal(modelOfLink("a", [null, null, null]), null);
  assert.deepEqual(modelOfLink(null, [run(a1), null, run(a1)]), a1);
  assert.deepEqual(modelOfLink("a", [run(a1), run(a1), null]), a1);
  assert.equal(modelOfLink("b", [run(a1), null, null]), "mixed");
  assert.equal(modelOfLink("a", [run(a1), run(a2), null]), "mixed");
  assert.equal(modelOfLink(null, [run(a1), null, run(b1)]), "mixed");
  assert.equal(modelOfLink("a", [null, null, run(b1)]), "mixed");
});

test("reviews are kept for one workspace, project and ordered set of results", () => {
  const key = reviewKey("w", "p", ["1", "2"]);
  assert.equal(reviewKey("w", "p", ["1", "2"]), key);
  for (const other of [reviewKey("x", "p", ["1", "2"]), reviewKey(null, "p", ["1", "2"]), reviewKey("w", "q", ["1", "2"]), reviewKey("w", "p", ["2", "1"]), reviewKey("w", "p", ["1"]), reviewKey("w", "p", ["1,2"])])
    assert.notEqual(other, key);
});

test("a cancelled calculation gives no result", async (context) => {
  context.mock.method(globalThis, "fetch", async (_, init) => { init?.signal?.throwIfAborted(); throw new Error("no network in this test"); });
  const stopped = AbortSignal.abort();
  const answer = await calculate({ projectId: "PRJ-014", tenantId: "t", model: { id: "c1000000-0000-4000-8000-000000000002", name: "A", version: 1 } }, "vc-valuation-1_0_0", {}, new Map(), stopped);
  assert.equal(answer.ok, false);
});
