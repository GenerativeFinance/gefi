import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  checkGrid, checkRun, DATASET_STATEMENT, gridCellInput, gridCellText, NOT_RUN, packRequestBody, PackRequestError,
  requestPackRun, runPath, runwayVersionId, vcOutcome, vcVersionId,
} from "./venture-round-pack.ts";
import { VC_REFUSAL_MESSAGES, VC_REFUSALS } from "./vc-valuation-refusals.ts";

// The fictional Northwind case committed by #1317 (#1261). It records producer outcomes, not stored runs.
const fixture = JSON.parse(readFileSync(new URL("../../../../../docs/design/g11-workbench/data/northwind-vc.json", import.meta.url), "utf8"));
const inputs = JSON.parse(readFileSync(new URL("../../../../../docs/design/g11-workbench/data/northwind-vc.inputs.json", import.meta.url), "utf8"));
const scope = { tenantId: "tenant-a", projectId: "PRJ-014" };
const M = "c".repeat(64);
const MODEL = "11111111-1111-4111-8111-111111111111";

function run({ status, reason, receipt = status !== "failed", versionId = vcVersionId, project = scope.projectId, replayed = false }) {
  return {
    runId: "run-1", replayed,
    attempt: { id: "att-1", runId: "run-1", manifestId: M, parentAttemptId: null, createdAt: "2027-01-01T00:00:00.000Z" },
    receipt: receipt ? {
      id: "rcpt-1", scope: { tenantId: scope.tenantId, projectId: project }, runId: "run-1", attemptId: "att-1", manifestId: M,
      modelVersionId: versionId, createdAt: "2027-01-01T00:00:00.000Z",
      artifact: { id: "art-1", bytes: 10, sha256: "d".repeat(64), mediaType: "application/json" },
    } : null,
    result: { wire: { runId: "run-1", status, ...(reason ? { reason } : {}) }, attemptId: "att-1", manifestId: M },
  };
}

// What valuation-runs.ts records for each fixture outcome: undefined is inconclusive, ownership above one is blocked,
// a producer error code (exit 2) is failed with that code.
function wireFor(output) {
  if (output.errorCode) return { status: "failed", reason: output.errorCode };
  if (output.computationStatus === "undefined") return { status: "inconclusive", reason: output.reason };
  if (output.feasibility === "infeasible_ownership_above_one") return { status: "blocked", reason: output.feasibility };
  return { status: "passed", reason: "valuation_output_recorded" };
}

const fixtureCase = (id) => fixture.results.valuation.cases.find((entry) => entry.id === id);

for (const [caseId, code] of [
  ["full-future-dilution", "full_future_dilution"],
  ["ownership-above-100", "infeasible_ownership_above_one"],
  ["dilution-after-exit", "DILUTION_DATE_ORDER"],
  ["fixed-multiple-with-day-count", "TARGET_TERMS_REQUIRED"],
]) {
  test(`refusal ${caseId} maps to its designed state, names the rule and keeps the inputs`, () => {
    const entry = fixtureCase(caseId);
    const wire = wireFor(entry.output);
    const outcome = vcOutcome(run(wire));
    assert.equal(outcome.kind, "refusal");
    assert.equal(outcome.refusal.code, code);
    assert.equal(outcome.refusal.runStatus, wire.status);
    assert.equal(outcome.refusal.message, VC_REFUSAL_MESSAGES[code]);
    assert.ok(outcome.refusal.rule.length > 0);
    assert.equal(outcome.keepInputs, true);
    assert.equal(outcome.runId, "run-1");
  });
}

test("a refusal code under another run status is not shown as that refusal", () => {
  const outcome = vcOutcome(run({ status: "failed", reason: "full_future_dilution", receipt: false }));
  assert.equal(outcome.kind, "not_calculated");
  assert.equal(outcome.reason, "full_future_dilution");
});

test("other undefined and refused fixture cases keep their own reason verbatim, never a guessed refusal", () => {
  for (const id of ["zero-exit-equity", "annual-target-part-year", "too-many-rounds"]) {
    const wire = wireFor(fixtureCase(id).output);
    const outcome = vcOutcome(run(wire));
    assert.equal(outcome.kind, "not_calculated", id);
    assert.equal(outcome.reason, wire.reason);
    assert.equal(outcome.keepInputs, true);
  }
});

test("a timed-out control call shows control_api_unavailable and keeps the inputs", () => {
  const outcome = vcOutcome(new PackRequestError(503, "control_api_unavailable"));
  assert.equal(outcome.kind, "unavailable");
  assert.equal(outcome.code, "control_api_unavailable");
  assert.equal(outcome.keepInputs, true);
  assert.match(outcome.message, /inputs are kept/);
});

test("only a passed run is a result; a replay says so", () => {
  assert.deepEqual(vcOutcome(run({ status: "passed", reason: "valuation_output_recorded", replayed: true })),
    { kind: "result", runId: "run-1", status: "passed", replayed: true });
});

test("the shared messages are the four the recorded-results panel showed", () => {
  assert.deepEqual(Object.keys(VC_REFUSALS).sort(), ["DILUTION_DATE_ORDER", "TARGET_TERMS_REQUIRED", "full_future_dilution", "infeasible_ownership_above_one"]);
  const panel = readFileSync(new URL("../../components/m8/vc-valuation-results.tsx", import.meta.url), "utf8");
  assert.match(panel, /from "@\/lib\/m8\/vc-valuation-refusals"/);
  for (const message of Object.values(VC_REFUSAL_MESSAGES)) assert.ok(!panel.includes(message), "message still duplicated in the panel");
});

test("run identity: a receipt may accompany blocked or inconclusive GF-M32 runs, but passed needs one and failed has none", () => {
  assert.doesNotThrow(() => checkRun(scope, vcVersionId, run({ status: "blocked", reason: "infeasible_ownership_above_one" })));
  assert.doesNotThrow(() => checkRun(scope, vcVersionId, run({ status: "inconclusive", reason: "full_future_dilution" })));
  assert.throws(() => checkRun(scope, vcVersionId, run({ status: "passed", receipt: false })), /run_identity_mismatch/);
  assert.throws(() => checkRun(scope, vcVersionId, run({ status: "failed", reason: "DILUTION_DATE_ORDER", receipt: true })), /run_identity_mismatch/);
  assert.throws(() => checkRun(scope, vcVersionId, run({ status: "passed", project: "other" })), /receipt_mismatch/);
  assert.throws(() => checkRun(scope, vcVersionId, run({ status: "passed", versionId: runwayVersionId })), /receipt_mismatch/);
  const crossed = run({ status: "passed" });
  crossed.result.wire.runId = "run-2";
  assert.throws(() => checkRun(scope, vcVersionId, crossed), /run_identity_mismatch/);
});

test("each request posts once to the project route with its own idempotency key", async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(run({ status: "passed" })), { status: 201, headers: { "Content-Type": "application/json" } });
  };
  try {
    const body = packRequestBody(MODEL, 3, inputs.valuation.base);
    assert.equal(JSON.parse(body).proofRequired, false);
    const signal = new AbortController().signal;
    await requestPackRun(scope, vcVersionId, body, "key-1", signal);
    await requestPackRun(scope, vcVersionId, body, "key-2", signal);
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/api/control/v1/projects/PRJ-014/model-registry/vc-valuation-1_0_0/runs");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(calls.map((call) => call.init.headers["Idempotency-Key"]), ["key-1", "key-2"]);
  assert.equal(runPath(scope, runwayVersionId), "/v1/projects/PRJ-014/model-registry/runway-1_0_0/runs");
});

test("a refused or unreachable call becomes a PackRequestError carrying the owner's code", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError("network"); };
  try {
    await assert.rejects(requestPackRun(scope, vcVersionId, "{}", "k", new AbortController().signal),
      (error) => error instanceof PackRequestError && error.code === "control_api_unavailable");
  } finally {
    globalThis.fetch = original;
  }
});

test("grid cell inputs follow the fixture's rule exactly", () => {
  const spec = inputs.valuation.grid;
  for (const cell of fixture.results.valuation.grid.cells) {
    assert.deepEqual(gridCellInput(inputs.valuation.base, spec, cell.exitMultiplePpm, cell.roundCount), cell.input,
      `${cell.exitMultiplePpm}:${cell.roundCount}`);
  }
  assert.throws(() => gridCellInput(inputs.valuation.base, spec, 5000000, 0), /grid_cell_outside_spec/);
});

test("every grid cell is a stored run id or Not run; a cell value without a run id fails", () => {
  const spec = inputs.valuation.grid;
  // The fixture records fictional results with no stored run, so every cell reads "Not run" on the page.
  const cells = fixture.results.valuation.grid.cells.map((cell) => ({
    exitMultiplePpm: cell.exitMultiplePpm, roundCount: cell.roundCount, run: cell.storedRunId ? { runId: cell.storedRunId } : null,
  }));
  assert.ok(checkGrid(spec, cells).every((cell) => cell.text === NOT_RUN));
  const stored = cells.map((cell, index) => (index === 0 ? { ...cell, run: { runId: "run-7" } } : cell));
  assert.equal(checkGrid(spec, stored)[0].text, "run-7");
  assert.throws(() => gridCellText({ exitMultiplePpm: 4000000, roundCount: 0, run: { runId: "" } }), /grid_cell_without_run_id/);
  assert.throws(() => gridCellText({ exitMultiplePpm: 4000000, roundCount: 0, run: { value: "12.5x" } }), /grid_cell_without_run_id/);
  assert.throws(() => checkGrid(spec, cells.slice(1)), /grid_cell_missing/);
  assert.throws(() => checkGrid(spec, [...cells, cells[0]]), /grid_cell_repeated/);
});

test("the page's dataset statement is the one the fixture records", () => {
  assert.equal(DATASET_STATEMENT, inputs.datasetStatement);
  assert.equal(DATASET_STATEMENT, fixture.datasetStatement);
});

test("a lost response leaves storage unknown and retry reuses the same run", async () => {
  const saved = new Map();
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const key = init.headers["Idempotency-Key"];
    const existing = saved.get(key);
    if (existing) {
      assert.equal(init.body, existing.body);
      return Response.json({ ...existing.run, replayed: true });
    }
    saved.set(key, { body: init.body, run: run({ status: "passed" }) });
    return Response.json({ error: "control_api_unavailable" }, { status: 503 });
  };
  try {
    const body = packRequestBody(MODEL, 3, inputs.valuation.base);
    const request = () => requestPackRun(scope, vcVersionId, body, "same-intent-key", new AbortController().signal);
    await assert.rejects(request(), (error) => {
      const outcome = vcOutcome(error);
      assert.equal(outcome.kind, "unavailable");
      assert.match(outcome.message, /storage status is unknown/i);
      assert.doesNotMatch(outcome.message, /nothing was stored/i);
      assert.equal(outcome.keepInputs, true);
      return true;
    });
    const retry = await request();
    assert.equal(saved.size, 1);
    assert.equal(retry.replayed, true);
    assert.equal(retry.runId, saved.get("same-intent-key").run.runId);
  } finally {
    globalThis.fetch = fetchBefore;
  }
});

test("a recorded sensitivity run can only support one grid cell", () => {
  const spec = inputs.valuation.grid;
  const cells = fixture.results.valuation.grid.cells.map((cell, idx) => ({
    exitMultiplePpm: cell.exitMultiplePpm, roundCount: cell.roundCount,
    run: idx < 2 ? { runId: "same-receipt-run" } : null,
  }));
  assert.throws(() => checkGrid(spec, cells), /grid_run_reused/);
  cells[1].run = { runId: "separate-receipt-run" };
  assert.doesNotThrow(() => checkGrid(spec, cells));
});

test("negative or fractional round counts cannot silently select a different schedule", () => {
  const spec = { ...inputs.valuation.grid, roundCounts: [-1, 1.5] };
  for (const roundCount of spec.roundCounts) {
    assert.throws(
      () => gridCellInput(inputs.valuation.base, spec, spec.exitMultiplePpm[0], roundCount),
      /grid_cell_outside_spec/,
    );
  }
});
