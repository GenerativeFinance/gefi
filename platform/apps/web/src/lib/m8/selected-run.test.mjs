// G01-S08 (#82): the selected run keeps its own meaning for every answer and never invents a figure.
import assert from "node:assert/strict";
import test from "node:test";
import { ASM_0007_V4, BASELINE, DOWNSIDE, runCashFlow } from "./fixtures.ts";
import { localRunSummary, runFailureState, runParamState, runReadState, runStateCopy, signedWhole } from "./selected-run.ts";

const RUN = "3f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f";
const OTHER = "4f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f";
const ok = (data) => ({ ok: true, data });
const record = (overrides = {}) => ({
  runId: RUN, manifest: { body: { scope: { projectId: "alpha" }, modelVersionId: "runway-v1" } },
  receipt: { modelVersionId: "runway-v1" }, ...overrides,
});
const read = (list, rec, online = true) => runReadState({ list, record: rec, online, runId: RUN, projectId: "alpha", versionId: "runway-v1" });

test("the run parameter is classified before any request", () => {
  assert.deepEqual(runParamState(null), { kind: "none" });
  assert.deepEqual(runParamState(RUN), { kind: "project", runId: RUN });
  assert.deepEqual(runParamState("LOCAL-RUN-88b1fd41"), { kind: "local", runId: "LOCAL-RUN-88b1fd41" });
  assert.equal(runParamState("RUN-2291").kind, "badid");
  assert.equal(runParamState("../x").kind, "badid");
  // A run that travels with a valuation model belongs to the saved-valuation history.
  assert.deepEqual(runParamState("f".repeat(64), "9f0c6a52-1b7e-4c1a-9d2e-5a6b7c8d9e0f"), { kind: "none" });
});

test("each failed answer keeps its own state; only 401 and 403 are access decisions", () => {
  for (const [status, state] of [[401, "expired"], [403, "revoked"], [404, "missing"], [400, "missing"], [409, "stale"], [502, "unavailable"], [503, "unavailable"], [504, "unavailable"], [500, "unavailable"]])
    assert.equal(runFailureState(status, true), state, String(status));
  assert.equal(runFailureState(0, true), "unavailable");
  assert.equal(runFailureState(0, false), "offline");
});

test("a listed run of this project and version is authoritative; anything else is missing without disclosure", () => {
  const listed = ok({ runs: [{ runId: RUN }] });
  assert.equal(read(listed, ok(record())), "authoritative");
  assert.equal(read(ok({ runs: [{ runId: OTHER }] }), ok(record())), "missing", "not listed");
  assert.equal(read(listed, ok(record({ manifest: { body: { scope: { projectId: "beta" }, modelVersionId: "runway-v1" } } }))), "missing", "other project");
  assert.equal(read(listed, ok(record({ manifest: { body: { scope: { projectId: "alpha" }, modelVersionId: "runway-v2" } } }))), "missing", "other version");
  assert.equal(read(listed, ok(record({ receipt: { modelVersionId: "runway-v2" } }))), "missing", "receipt of another version");
  assert.equal(read(listed, ok(record({ manifest: {} }))), "missing", "project cannot be confirmed");
  assert.equal(read(listed, ok(record({ runId: OTHER }))), "missing", "answered under another id");
  assert.equal(read(listed, ok(record({ revision: { status: "stale" } }))), "stale");
  assert.equal(read(listed, { ok: false, status: 401 }), "expired");
  assert.equal(read({ ok: false, status: 403 }, ok(record())), "revoked");
  assert.equal(read(listed, { ok: false, status: 0 }, false), "offline");
});

test("when both answers fail, an access decision wins over no answer, and no answer over not found", () => {
  const fail = (status) => ({ ok: false, status });
  assert.equal(read(fail(403), fail(404)), "revoked", "list 403, record 404");
  assert.equal(read(fail(404), fail(403)), "revoked", "list 404, record 403");
  assert.equal(read(fail(403), fail(503)), "revoked", "list 403, record 503");
  assert.equal(read(fail(403), fail(401)), "expired", "401 before 403");
  assert.equal(read(fail(503), fail(404)), "unavailable", "no answer before not found");
  assert.equal(read(fail(404), fail(0), false), "offline");
  assert.equal(read(ok({ runs: [{ runId: RUN }] }), fail(409)), "stale", "a 409 on the record alone");
});

test("copy for a run that was never shown does not claim anything was cleared or is still shown", () => {
  const ctx = { runId: RUN, projectId: "alpha", versionId: "runway-v1" };
  assert.doesNotMatch(runStateCopy("expired", ctx).detail, /cleared/);
  assert.match(runStateCopy("expired", ctx).detail, /Sign in through your organization to read this run/);
  assert.match(runStateCopy("expired", { ...ctx, afterShown: true }).detail, /The result was cleared/);
  assert.doesNotMatch(runStateCopy("stale", ctx).detail, /still shown/);
  assert.match(runStateCopy("stale", ctx).detail, /Nothing is shown for/);
  assert.match(runStateCopy("stale", { ...ctx, checkedAt: "14:06 UTC" }).detail, /is still shown and labelled/);
});

test("state copy names the run and never reports a figure", () => {
  const ctx = { runId: RUN, projectId: "alpha", versionId: "runway-v1" };
  assert.equal(runStateCopy("revoked", ctx).title, "Access to this was refused");
  assert.equal(runStateCopy("stale", ctx).title, "This changed while loading");
  assert.equal(runStateCopy("expired", ctx).title, "Your session has ended");
  assert.match(runStateCopy("missing", ctx).detail, /No number is shown, and none is shown as zero/);
  assert.match(runStateCopy("revoked", { ...ctx, afterShown: true }).detail, /removed after you opened the run/);
  assert.match(runStateCopy("offline", { ...ctx, checkedAt: "14:06 UTC" }).detail, /loaded at 14:06 UTC and is now marked "not rechecked"/);
  assert.equal(runStateCopy("loading", ctx).title, `Loading ${RUN}…`);
  assert.equal(runStateCopy("authoritative", { ...ctx, checkedAt: "14:06 UTC" }).title, `${RUN} read from project alpha`);
});

test("local summaries reproduce the spec figures from the runway calculator", () => {
  const growth3 = runCashFlow(ASM_0007_V4, { "A-03": 0.03 });
  const baseline = localRunSummary(BASELINE);
  assert.equal(baseline.runway, "24+");
  assert.equal(baseline.firstNegative, null);
  assert.equal(signedWhole(baseline.closing), "+1,196,313");

  const downside = localRunSummary(DOWNSIDE);
  assert.equal(downside.runway, "19 months");
  assert.equal(downside.firstNegative.label, "Aug 2028");
  assert.equal(signedWhole(downside.firstNegative.cash), "−258,662");
  assert.equal(signedWhole(downside.closing), "−1,446,713");

  const local = localRunSummary(growth3, BASELINE);
  assert.equal(local.runway, "20 months");
  assert.equal(local.firstNegative.label, "Sep 2028");
  assert.equal(signedWhole(local.firstNegative.cash), "−179,205");
  assert.equal(signedWhole(local.closing), "−927,715");
  assert.equal(signedWhole(local.difference), "−2,124,028");
  // From unrounded values: the two rounded closing figures differ by 518,998.
  assert.equal(signedWhole(localRunSummary(growth3, DOWNSIDE).difference), "+518,997");

  assert.deepEqual(local.chart.map((p) => p.label), ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m) => `${m} 2028`));
  assert.deepEqual(local.chart.map((p) => Math.round(p.cash)), [1900334, 1635419, 1371661, 1109186, 848125, 588612, 330788, 74799, -179205, -431068, -680627, -927715]);
  assert.equal(signedWhole(-0.4), "0");
});
