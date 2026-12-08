import assert from "node:assert/strict";
import test from "node:test";
import { DATASETS } from "./data-workspace.ts";
import { federationState } from "./federation-readiness.ts";
import { EXAMPLE_CONFIG, EXAMPLE_MEMBERS, EXAMPLE_STATES, exampleConfigErrors, exampleFrame, transitionExample } from "./federation-example.ts";

function freeze(value) { Object.freeze(value); for (const child of Object.values(value)) if (child && typeof child === "object") freeze(child); return value; }

test("healthy hypothetical members cannot replace known failing dataset versions or their rights", () => {
  const before = structuredClone(DATASETS);
  assert.equal(EXAMPLE_MEMBERS.length, 4);
  assert.ok(EXAMPLE_MEMBERS.every(member => member.version.startsWith("SIM-") && !DATASETS.some(data => member.version === `${data.id}@${data.version}`)));
  for (const state of EXAMPLE_STATES) exampleFrame(state);
  assert.equal(federationState().eligible, 1);
  assert.deepEqual(DATASETS, before);
  assert.match(federationState().blockers.find(b => b.kind === "incompatible_metadata").detail, /DS-0111@2.*Currency mismatch.*Schema mismatch/);
});

test("unsupported quorum, aggregation and assurance refuse a reviewed configuration", () => {
  assert.deepEqual(exampleConfigErrors(EXAMPLE_CONFIG), []);
  assert.deepEqual(exampleConfigErrors({ ...EXAMPLE_CONFIG, quorum: 4 }), []);
  for (const quorum of [0, -1, 2, 3.5, 5, null, undefined, NaN]) assert.ok(exampleConfigErrors({ ...EXAMPLE_CONFIG, quorum }).length);
  assert.equal(exampleConfigErrors({ quorum: 3, aggregation: "secure", proof: true }).length, 2);
  assert.ok(exampleConfigErrors({ ...EXAMPLE_CONFIG, aggregation: "unknown" }).length);
});

test("each fixed story has a unique identity, bounded round count and four independent lanes", () => {
  assert.equal(new Set(EXAMPLE_STATES.map(state => exampleFrame(state).id)).size, EXAMPLE_STATES.length);
  for (const state of EXAMPLE_STATES) {
    const frame = exampleFrame(state);
    assert.ok(frame.rounds >= 0 && frame.rounds <= 10);
    assert.deepEqual(frame.lanes.map(lane => lane.name), ["Local training", "Aggregation", "Verification", "Evaluation"]);
    assert.match(frame.lanes[2].status, /Not integrated/);
    assert.notEqual(frame.lanes[3].status, "Passed");
  }
  assert.equal(exampleFrame("completed").rounds, 10);
  assert.match(exampleFrame("completed").consequence, /no new registry version/);
});

test("quorum three permits same-attempt dropout continuation, quorum four refuses it", () => {
  const source = freeze(exampleFrame("dropout"));
  const config = freeze({ ...EXAMPLE_CONFIG });
  const before = structuredClone(source);
  const next = transitionExample(source, config, "continue", 1);
  assert.equal(next.result.id, "SIM-FED-03-DROPOUT");
  assert.equal(next.result.rounds, 7);
  assert.equal(next.result.ready, 3);
  assert.equal(next.result.lanes[0].status, "Round 8: 3 contributions pending; offline participants excluded");
  assert.equal(next.checkpoint, null);
  assert.equal(transitionExample(source, { ...config, quorum: 4 }, "continue", 1), null);
  assert.equal(transitionExample(exampleFrame("quorum"), config, "continue", 1), null);
  assert.deepEqual(source, before);
});

test("retry creates a distinct attempt at checkpoint four and preserves the full source snapshot", () => {
  const source = freeze(exampleFrame("aggregation_failed"));
  const original = structuredClone(source);
  const config = { ...EXAMPLE_CONFIG, quorum: 4 };
  const next = transitionExample(source, config, "retry", 2);
  assert.equal(next.result.id, "SIM-FED-03-RETRY-2");
  assert.notEqual(next.source.id, next.result.id);
  assert.equal(next.checkpoint, 4);
  assert.equal(next.source.rounds, 7);
  assert.equal(next.result.rounds, 4);
  assert.equal(next.result.ready, 4);
  assert.match(next.result.lanes[0].status, /Round 5 queued; contributions unknown/);
  assert.deepEqual(source, original);
  config.quorum = 3;
  assert.equal(next.config.quorum, 4, "retained configuration does not follow later edits");
});

test("canceled, partial and quorum records remain immutable; verification and completed cannot bypass or retry", () => {
  for (const state of ["canceled", "partial", "quorum"]) {
    const frame = freeze(exampleFrame(state));
    assert.equal(transitionExample(frame, EXAMPLE_CONFIG, "continue", 1), null);
    assert.equal(transitionExample(frame, EXAMPLE_CONFIG, "retry", 1).source, frame);
  }
  for (const state of ["completed", "verification_failed"]) for (const kind of ["continue", "retry", "refresh"])
    assert.equal(transitionExample(exampleFrame(state), EXAMPLE_CONFIG, kind, 1), null);
});

test("stale and disconnected retain unknown readiness; only the labelled status refresh is possible", () => {
  for (const state of ["stale", "disconnected"]) {
    const frame = freeze(exampleFrame(state));
    assert.equal(frame.ready, null);
    assert.equal(transitionExample(frame, EXAMPLE_CONFIG, "continue", 1), null);
    assert.equal(transitionExample(frame, EXAMPLE_CONFIG, "retry", 1), null);
    const next = transitionExample(frame, EXAMPLE_CONFIG, "refresh", 1);
    assert.equal(next.result.id, frame.id);
    assert.equal(next.result.ready, 4);
    assert.equal(next.source.ready, null);
  }
});

test("unsupported setup, invented progress and invalid sequence cannot create an example transition", () => {
  const source = exampleFrame("dropout");
  for (const sequence of [0, -1, 0.5, 51, Infinity, NaN]) assert.equal(transitionExample(source, EXAMPLE_CONFIG, "retry", sequence), null);
  for (const config of [{ ...EXAMPLE_CONFIG, aggregation: "secure" }, { ...EXAMPLE_CONFIG, proof: true }])
    assert.equal(transitionExample(source, config, "retry", 1), null);
  assert.equal(transitionExample({ ...source, rounds: 10 }, EXAMPLE_CONFIG, "retry", 1), null);
});

test("dropout restore keeps the attempt and binding, then retry starts a new attempt under the same run", () => {
  const dropout = freeze(exampleFrame("dropout"));
  const original = structuredClone(dropout);
  const config = freeze({ ...EXAMPLE_CONFIG, quorum: 4 });
  const recovery = transitionExample(dropout, config, "restore", 1);
  assert.equal(recovery.result.id, dropout.id);
  assert.deepEqual(recovery.result.binding, dropout.binding);
  assert.equal(recovery.result.ready, 4);
  assert.equal(recovery.result.rounds, 7);
  assert.equal(recovery.checkpoint, null);
  assert.deepEqual(recovery.result.lanes.slice(1), dropout.lanes.slice(1));
  const retry = transitionExample(freeze(recovery.result), config, "retry", 2);
  assert.equal(retry.source, recovery.result);
  assert.equal(retry.result.id, "SIM-FED-03-RETRY-2");
  assert.equal(retry.result.binding.runId, "SIM-FED-03");
  assert.equal(retry.result.binding.modelVersion, "MDL-0012 v0.5");
  assert.deepEqual(retry.result.binding, dropout.binding);
  assert.deepEqual(retry.config, config);
  assert.equal(retry.checkpoint, 4);
  assert.equal(retry.result.rounds, 4);
  assert.deepEqual(retry.result.lanes.slice(1).map(({ status }) => status), [
    "Round 5 not aggregated", "Not integrated for this classifier workload", "Not run",
  ]);
  assert.deepEqual(recovery.source, original);
  assert.equal(recovery.source.ready, 3);
});

test("only the dropout fixture can restore and an altered restore cannot seed a retry", () => {
  const dropout = exampleFrame("dropout");
  for (const state of EXAMPLE_STATES.filter((value) => value !== "dropout"))
    assert.equal(transitionExample(exampleFrame(state), EXAMPLE_CONFIG, "restore", 1), null, state);
  const { result } = transitionExample(dropout, EXAMPLE_CONFIG, "restore", 1);
  assert.equal(transitionExample(result, EXAMPLE_CONFIG, "restore", 2), null);
  for (const change of [{ ready: 3 }, { binding: { ...result.binding, modelVersion: "MDL-0012 v0.6" } }])
    assert.equal(transitionExample({ ...result, ...change }, EXAMPLE_CONFIG, "retry", 2), null);
});
