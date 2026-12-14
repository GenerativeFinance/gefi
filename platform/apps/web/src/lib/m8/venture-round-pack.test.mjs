import assert from "node:assert/strict";
import { test } from "node:test";
import northwind from "../../../../../docs/design/g11-workbench/data/northwind-vc.json" with { type: "json" };
import { parseRunRecordLink, runRecordHref } from "./run-record-link.ts";
import {
  assertGridBound, bindGrid, cellKey, checkRunIdentity, DATASET_STATEMENT, failureState, gridCellInput,
  newIdempotencyKey, NOT_RUN, PACK_FIELDS, prepareVcRequest, provenanceOf, requestVcValuation, runwayVersusNextRound,
  valuationOutcome, vcRunPath,
} from "./venture-round-pack.ts";
import { INPUTS_KEPT, VC_REFUSALS, vcDeclaredInputRule, vcRefusalForOutput, vcRefusalMessage } from "./vc-valuation-refusals.ts";

const scope = { tenantId: "e4110000-0000-4000-8000-000000000001", projectId: "PRJ-014" };
const manifestId = "a".repeat(64);
const valuation = northwind.results.valuation;
const base = valuation.base.input;
const caseById = Object.fromEntries(valuation.cases.map((row) => [row.id, row]));

/** A project run response in the shape of `POST …/model-registry/:version/runs`, as #777 returns it. */
function response({ runId = "b".repeat(64), status = "passed", reason = "valuation_output_recorded", receipt = true, replayed = false,
  versionId = "vc-valuation-1_0_0" } = {}) {
  const attempt = { id: "attempt-1", runId, manifestId, parentAttemptId: null, createdAt: "2027-01-04T10:00:00.000Z" };
  return {
    runId, attempt, replayed,
    receipt: receipt ? { id: "receipt-1", scope, runId, attemptId: attempt.id, manifestId, modelVersionId: versionId,
      createdAt: attempt.createdAt, artifact: { id: "artifact-1", bytes: 1290, sha256: "c".repeat(64), mediaType: "application/json" } } : null,
    result: { wire: { runId, status, reason }, attemptId: attempt.id, manifestId },
  };
}

test("the four specified GF-M32 refusals: full future dilution", () => {
  const fixture = caseById["full-future-dilution"];
  assert.equal(vcRefusalForOutput(fixture.output).rule, "full_future_dilution");
  const outcome = valuationOutcome(scope.projectId, response({ status: "inconclusive", reason: "full_future_dilution" }), fixture.input);
  assert.equal(outcome.kind, "refusal");
  assert.equal(outcome.refusal.title, "Full future dilution");
  assert.equal(outcome.refusal.valuesKept, false);
  assert.equal(outcome.inputsKept, INPUTS_KEPT);
  assert.equal(outcome.namedBy, "api_reason");
  assert.equal(outcome.runRecord, runRecordHref(scope.projectId, "b".repeat(64)));
});

test("the four specified GF-M32 refusals: ownership above 100% keeps signed values", () => {
  const fixture = caseById["ownership-above-100"];
  assert.equal(vcRefusalForOutput(fixture.output).rule, "ownership_above_100");
  assert.match(fixture.output.impliedPreMoneyMinor, /^-/);
  const outcome = valuationOutcome(scope.projectId, response({ status: "blocked", reason: "infeasible_ownership_above_one" }), fixture.input);
  assert.equal(outcome.kind, "refusal");
  assert.equal(outcome.refusal.valuesKept, true);
  assert.equal(outcome.receiptId, "receipt-1");
});

test("the four specified GF-M32 refusals: dilution after exit", () => {
  const fixture = caseById["dilution-after-exit"];
  assert.equal(fixture.output.errorCode, "DILUTION_DATE_ORDER");
  assert.equal(vcRefusalForOutput(fixture.output).rule, "dilution_after_exit");
  const outcome = valuationOutcome(scope.projectId, response({ status: "blocked", reason: "DILUTION_DATE_ORDER", receipt: false }), fixture.input);
  assert.equal(outcome.kind, "refusal");
  assert.equal(outcome.refusal.title, "Dilution after exit");
  assert.equal(outcome.receiptId, null);
});

test("the four specified GF-M32 refusals: fixed multiple with a day count, from the producer or the declared schema", () => {
  const fixture = caseById["fixed-multiple-with-day-count"];
  assert.equal(vcRefusalForOutput(fixture.output).rule, "fixed_multiple_with_day_count");
  const direct = valuationOutcome(scope.projectId, response({ status: "blocked", reason: "TARGET_TERMS_REQUIRED", receipt: false }), fixture.input);
  assert.equal(direct.refusal.rule, "fixed_multiple_with_day_count");
  // #777 validates the declared input schema first, which refuses this target as valuation_input_invalid.
  const declared = valuationOutcome(scope.projectId, response({ status: "blocked", reason: "valuation_input_invalid", receipt: false }), fixture.input);
  assert.equal(declared.kind, "refusal");
  assert.equal(declared.refusal.rule, "fixed_multiple_with_day_count");
  assert.equal(declared.namedBy, "declared_input_schema");
  // Valid inputs refused by the schema for another reason are not relabelled as a GF-M32 rule.
  const other = valuationOutcome(scope.projectId, response({ status: "blocked", reason: "valuation_input_invalid", receipt: false }), base);
  assert.equal(other.kind, "failed_kept");
  assert.equal(other.reason, "valuation_input_invalid");
});

test("every refusal case in the Northwind fixture maps to one designed state that keeps the inputs", () => {
  for (const row of valuation.cases) {
    const refusal = vcRefusalForOutput(row.output);
    assert.ok(refusal, row.id);
    for (const [key, value] of Object.entries(base)) if (!row.replaced.includes(key)) assert.deepEqual(row.input[key], value, `${row.id}.${key}`);
  }
  assert.equal(vcDeclaredInputRule(caseById["too-many-rounds"].input).rule, "too_many_rounds");
  assert.equal(VC_REFUSALS.filter((row) => row.specified).length, 4);
});

test("the study reader keeps its printed messages through the shared module", () => {
  assert.equal(vcRefusalMessage("full_future_dilution"),
    "The investor retains no ownership after the final round. Implied valuation and required ownership are undefined.");
  assert.equal(vcRefusalMessage("TARGET_TERMS_REQUIRED"),
    "A fixed multiple target cannot specify a day-count convention. This case produced no valuation.");
  assert.equal(vcRefusalMessage("unknown_code"), undefined);
});

test("a computed run links its run record; a failed attempt is kept as recorded", () => {
  const computed = valuationOutcome(scope.projectId, response());
  assert.deepEqual([computed.kind, computed.receiptId, computed.replayed], ["computed", "receipt-1", false]);
  const replay = valuationOutcome(scope.projectId, response({ replayed: true }));
  assert.equal(replay.replayed, true);
  const failed = valuationOutcome(scope.projectId, response({ status: "failed", reason: "valuation_producer_execution_failed", receipt: false }));
  assert.deepEqual([failed.kind, failed.status, failed.reason], ["failed_kept", "failed", "valuation_producer_execution_failed"]);
});

test("one idempotency key per request, sent on the GF-M32 project route", async (t) => {
  const keys = new Set(Array.from({ length: 20 }, newIdempotencyKey));
  assert.equal(keys.size, 20);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    calls.push({ path, init });
    return Response.json(response(), { status: 201 });
  });
  const body = prepareVcRequest({ modelId: "e4110000-0000-4000-8000-000000000004", modelVersion: 1, input: base });
  const key = newIdempotencyKey();
  const row = await requestVcValuation(scope, body, key, new AbortController().signal);
  assert.equal(row.runId, "b".repeat(64));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/api/control" + vcRunPath(scope.projectId));
  assert.equal(calls[0].init.headers["Idempotency-Key"], key);
  assert.equal(JSON.parse(calls[0].init.body).proofRequired, false);
  assert.deepEqual(JSON.parse(calls[0].init.body).input, base);
  await assert.rejects(requestVcValuation(scope, body, "", new AbortController().signal), { code: "idempotency_key_required" });
});

test("a timed-out call shows control_api_unavailable and keeps the inputs", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "control_api_unavailable" }, { status: 503 }));
  const body = prepareVcRequest({ modelId: "e4110000-0000-4000-8000-000000000004", modelVersion: 1, input: base });
  const error = await requestVcValuation(scope, body, newIdempotencyKey(), new AbortController().signal).catch((caught) => caught);
  assert.deepEqual([error.status, error.code], [503, "control_api_unavailable"]);
  const state = failureState(error.status, error.code);
  assert.equal(state.kind, "unavailable");
  assert.equal(state.code, "control_api_unavailable");
  assert.equal(state.title, "The model service did not answer; nothing is shown in its place");
  assert.equal(state.inputsKept, INPUTS_KEPT);
  assert.equal(failureState(0, "control_api_unavailable").kind, "unavailable");
  assert.equal(failureState(404, "not_found").title, "Not found or not shared with you");
  assert.equal(failureState(403, "forbidden").kind, "access_denied");
});

test("a response naming another run, attempt or project is refused", () => {
  const row = response();
  assert.throws(() => checkRunIdentity(scope, "vc-valuation-1_0_0", { ...row, runId: "d".repeat(64) }), { code: "run_identity_mismatch" });
  assert.throws(() => checkRunIdentity({ ...scope, projectId: "PRJ-999" }, "vc-valuation-1_0_0", row), { code: "run_identity_mismatch" });
  assert.throws(() => checkRunIdentity(scope, "runway-1_0_0", row), { code: "run_identity_mismatch" });
});

test("every grid cell is a stored run id or Not run, never an interpolated value", () => {
  const spec = valuation.grid;
  for (const cell of spec.cells) assert.deepEqual(gridCellInput(base, spec, cell.exitMultiplePpm, cell.roundCount), cell.input);
  const stored = { [cellKey(6000000, 2)]: { runId: "b".repeat(64), preMoneyMinor: valuation.base.output.impliedPreMoneyMinor, refusalRule: null } };
  const cells = bindGrid(scope.projectId, spec, stored, { exitMultiplePpm: 6000000, roundCount: 2 });
  assert.equal(cells.length, spec.exitMultiplePpm.length * spec.roundCounts.length);
  assert.equal(cells.filter((cell) => cell.state === "stored").length, 1);
  assert.ok(cells.find((cell) => cell.base).runRecord.includes("run=" + "b".repeat(64)));
  for (const cell of cells.filter((row) => row.state === "not_run")) assert.deepEqual([cell.runId, cell.label], [null, NOT_RUN]);
  // A value without a run id fails, as does a stored id that is not a well-formed id.
  const forged = { ...cells[0], state: "stored", runId: null, preMoneyMinor: "1", refusalRule: null };
  assert.throws(() => assertGridBound([forged]), /grid_cell_without_run/);
  const unbound = bindGrid(scope.projectId, spec, { [cellKey(4000000, 0)]: { runId: "", preMoneyMinor: "1", refusalRule: null } },
    { exitMultiplePpm: 6000000, roundCount: 2 });
  assert.equal(unbound.find((cell) => cell.key === cellKey(4000000, 0)).state, "not_run");
  const smuggled = { ...cells[1], preMoneyMinor: "485000000" };
  assert.throws(() => assertGridBound([smuggled]), /grid_cell_without_run/);
});

test("the runway panel compares the stored zero-cash date with the dated next round", () => {
  const output = northwind.results.runway.base.output;
  const next = northwind.results.runway.comparison.nextRoundDate;
  const view = runwayVersusNextRound(output, next);
  assert.equal(view.outcome, northwind.results.runway.comparison.outcome);
  assert.equal(view.zeroCash, "Not reached");
  assert.equal(view.staticRunway, "24.1 months");
  assert.equal(view.threshold, output.projection.thresholdCrossing.date);
  assert.match(view.sentence, /Cash stays above zero through the next round on 2028-07-01/);
  const dipped = structuredClone(output);
  dipped.projection.zeroCashCrossing = { status: "observed", date: "2028-03-31", pointIndex: 10 };
  assert.equal(runwayVersusNextRound(dipped, next).outcome, "zero_cash_before_next_round");
  assert.equal(runwayVersusNextRound(output, "2029-01-01").outcome, "next_round_beyond_horizon");
  dipped.projection.staticRunway = { status: "unbounded", numerator: null, denominator: null, unit: "months" };
  assert.equal(runwayVersusNextRound(dipped, next).staticRunway, "Unbounded");
});

test("every input reads You edit or Calculated and the page states that no dataset is used", () => {
  assert.equal(DATASET_STATEMENT, "No dataset: every input entered by you");
  assert.equal(DATASET_STATEMENT, northwind.datasetStatement);
  for (const key of Object.keys(base)) if (!["currency", "minorDigits", "equityPolicy"].includes(key)) assert.equal(provenanceOf(key), "You edit");
  for (const key of ["impliedPreMoneyMinor", "impliedPostMoneyMinor", "requiredCurrentOwnership", "requiredExitOwnership", "staticRunway", "zeroCashCrossing"])
    assert.equal(provenanceOf(key), "Calculated");
  for (const field of PACK_FIELDS) assert.ok(["You edit", "Calculated"].includes(field.provenance) && field.hint.length > 0, field.key);
  assert.throws(() => provenanceOf("fairValue"), /pack_field_unlabelled/);
});

test("run-record links reopen by project and run id and refuse malformed links", () => {
  const href = runRecordHref("PRJ-014", "b".repeat(64));
  const parsed = parseRunRecordLink(new URL(href, "https://example.invalid").searchParams);
  assert.deepEqual(parsed, { kind: "record", projectId: "PRJ-014", runId: "b".repeat(64) });
  assert.deepEqual(parseRunRecordLink(new URLSearchParams("project=PRJ-014")), { kind: "invalid_link", field: "run" });
  assert.deepEqual(parseRunRecordLink(new URLSearchParams("project=../x&run=abc")), { kind: "invalid_link", field: "project" });
  assert.deepEqual(parseRunRecordLink(new URLSearchParams("project=a&project=b&run=abc")), { kind: "invalid_link", field: "project" });
  assert.deepEqual(parseRunRecordLink({ project: "PRJ-014", run: ["a", "b"] }), { kind: "invalid_link", field: "run" });
});
