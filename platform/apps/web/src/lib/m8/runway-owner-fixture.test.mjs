// The synthetic owner behind scripts/runway-draft-browser-check.mjs must answer in the shapes the page verifies.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture, scope, versionId } from "../../../scripts/fixtures/gfm38-workspace-runway.mjs";
import { definitionId, modelId, movedFunding, runwayOwner } from "../../../scripts/fixtures/runway-draft-owner.mjs";
import { readProjectModelVersion, readProjectRegistry } from "./project-model-registry.ts";
import { compareRunways } from "./runway-compare.ts";
import { prepareRunwayRequest, reopenRunway, requestRunway } from "./runway-run.ts";
import { readReceiptWarnings, readRetainedValuation, readValuationHistory, readWorkspaceModels } from "./valuation-history.ts";

const signal = () => new AbortController().signal;
function serve(t, owner) {
  t.mock.method(globalThis, "fetch", async (path, init = {}) => {
    const [status, body, headers] = init.method === "POST"
      ? owner.post(init.headers["Idempotency-Key"], JSON.parse(init.body)) : owner.get(path.replace("/api/control", ""));
    return Buffer.isBuffer(body) ? new Response(body, { status, headers }) : Response.json(body, { status });
  });
}

test("leaving the funding date alone reproduces the #726 output", () => {
  const { request, bytes } = fixture();
  assert.deepEqual(movedFunding(request.input.funding[0].date), JSON.parse(bytes).output);
});

test("the same key returns one stored run, a new key another, and both pass the page's own checks", async (t) => {
  const owner = runwayOwner();
  serve(t, owner);
  const request = fixture().request;
  const first = await requestRunway(scope, prepareRunwayRequest(JSON.stringify(request)), "key-one", signal());
  const again = await requestRunway(scope, prepareRunwayRequest(JSON.stringify(request)), "key-one", signal());
  assert.deepEqual([first.replayed, again.replayed, again.runId], [false, true, first.runId]);
  request.input.funding[0].date = "2026-03-10";
  const second = await requestRunway(scope, prepareRunwayRequest(JSON.stringify(request)), "key-two", signal());
  const [open, other] = [await reopenRunway(scope, first.receipt.id, signal()), await reopenRunway(scope, second.receipt.id, signal())];
  assert.equal(compareRunways(open, other).kind, "ok");

  owner.state.cutNext = true;
  await assert.rejects(requestRunway(scope, prepareRunwayRequest(JSON.stringify(request)), "key-cut", signal()));
  const cut = await requestRunway(scope, prepareRunwayRequest(JSON.stringify(request)), "key-cut", signal());
  assert.deepEqual([cut.replayed, cut.receipt, cut.result.wire.reason], [true, null, "valuation_request_cancelled"]);

  assert.equal((await readProjectRegistry(scope.projectId, signal())).kind, "ok");
  assert.equal((await readProjectModelVersion(scope.projectId, versionId, signal())).kind, "ok");
  assert.equal((await readWorkspaceModels(scope, signal())).data[0].version, 1);
  const history = await readValuationHistory(scope, versionId, { model: modelId }, signal());
  assert.equal(history.data.runs.length, 3);
  const stored = await readRetainedValuation(scope, versionId, definitionId, history.data.runs.at(-1), signal());
  assert.equal(stored.kind, "ok");
  assert.deepEqual((await readReceiptWarnings(stored.data.record.receipts[0], signal())).data, { warningsStatus: "none_reported", warnings: [] });
});
