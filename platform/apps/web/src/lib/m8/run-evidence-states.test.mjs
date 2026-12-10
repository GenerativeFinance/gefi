import { test } from "node:test";
import assert from "node:assert/strict";
import { runResponse } from "./authorized-cash.ts";
import { CAPABILITY_STATES, MECHANISMS, SYNTHETIC_CASH_RECORDS, SYNTHETIC_RUNS, cashRunEvidence, stateCounts } from "./run-evidence-states.ts";

const byId = Object.fromEntries(SYNTHETIC_RUNS.map((run) => [run.id, run.evidence]));
const state = (evidence, mechanism) => evidence.rows.find((row) => row.mechanism === mechanism).state;

test("every run lists each mechanism once, in order", () => {
  for (const run of SYNTHETIC_RUNS) assert.deepEqual(run.evidence.rows.map((row) => row.mechanism), [...MECHANISMS], run.id);
  assert.equal(new Set(SYNTHETIC_RUNS.map((run) => run.id)).size, SYNTHETIC_RUNS.length);
});

test("a recorded cash run shows all five capability states", () => {
  const recorded = byId["CASH-SYN-RECORDED"];
  assert.equal(recorded.mode, "recorded");
  assert.deepEqual(stateCounts(recorded.rows), { supported: 1, unsupported: 1, planned: 1, not_integrated: 1, unknown: 2 });
  assert.equal(state(recorded, "Output integrity receipt"), "supported");
  assert.match(recorded.rows[2].detail, /Integrity only, not privacy/);
  assert.match(recorded.rows[4].detail, /tracked in #64/);
  const covered = new Set(recorded.rows.map((row) => row.state));
  for (const s of CAPABILITY_STATES) assert.ok(covered.has(s), s);
});

test("no record can make privacy or ZK supported, even when it claims passed", () => {
  for (const run of SYNTHETIC_RUNS) {
    assert.notEqual(state(run.evidence, "Differential privacy"), "supported", run.id);
    assert.equal(state(run.evidence, "ZK computation verification"), "unsupported", run.id);
  }
  const claim = byId["CASH-SYN-PASSED-CLAIM"];
  assert.equal(state(claim, "Differential privacy"), "unknown");
  assert.match(claim.rows[5].detail, /proof passed; without a verifier receipt that is not accepted/);
});

test("simulated and absent records are labelled, not inferred", () => {
  const simulated = byId["CASH-SYN-SIMULATED"];
  assert.equal(simulated.mode, "simulated");
  assert.match(simulated.rows[4].detail, /Simulation requested: this run establishes no formal assurance/);
  const absent = byId["CASH-SYN-ABSENT"];
  assert.equal(absent.mode, "absent");
  assert.deepEqual(stateCounts(absent.rows), { supported: 0, unsupported: 1, planned: 0, not_integrated: 1, unknown: 4 });
  assert.equal(byId["FR-118"].mode, "fixture_metadata");
});

test("a missing receipt leaves integrity unknown", () => {
  const run = runResponse.parse({ runId: "5b1d2c3e-1111-4a2b-8c3d-000000000009", manifest: { manifestId: "a".repeat(64) },
    receipt: null, wire: { status: "passed" }, assurance: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" } });
  const evidence = cashRunEvidence(run);
  assert.equal(evidence.mode, "absent");
  assert.equal(state(evidence, "Output integrity receipt"), "unknown");
  assert.equal(state(evidence, "Differential privacy"), "planned");
});

test("a receipt from another model version or output does not support the selected run", () => {
  const foreign = SYNTHETIC_RUNS.find((run) => run.id === "CASH-SYN-FOREIGN-RECEIPT").evidence.rows
    .find((row) => row.mechanism === "Output integrity receipt");
  assert.equal(foreign.state, "unknown");
  assert.match(foreign.detail, /names model version cash-runway-v2 .* this run records cash-runway-v1/);
  const recorded = SYNTHETIC_RUNS.find((run) => run.id === "CASH-SYN-RECORDED").evidence.rows
    .find((row) => row.mechanism === "Output integrity receipt");
  assert.equal(recorded.state, "supported");
});

test("every synthetic cash record is exactly what the /reviews/cash schema parses", () => {
  const ids = Object.keys(SYNTHETIC_CASH_RECORDS);
  assert.equal(ids.length, 5);
  for (const id of ids) assert.deepEqual(runResponse.parse(SYNTHETIC_CASH_RECORDS[id]), SYNTHETIC_CASH_RECORDS[id], id);
  assert.deepEqual(SYNTHETIC_RUNS.filter((run) => run.id.startsWith("CASH-")).map((run) => run.id), ids);
});
