import assert from "node:assert/strict";
import { statusMapping } from "@gefi/schemas";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  attemptTree, inputOrigin, NOT_FOUND_OR_NOT_SHARED, NOT_RECORDED, parseRecordLink, readArtifact, readRunRecord,
  REPLAYED_LABEL, replayRun, RUN_AGAIN_LABEL, runAgain, runResponseLabel, statusText,
} from "./run-record.ts";

const v2 = JSON.parse(readFileSync(new URL("../../../../../domain/examples/run-manifest.v2.json", import.meta.url), "utf8"));
const M = "a".repeat(64);
const link = { projectId: "PRJ-014", runId: "run-gfm32" };
const at = (id, createdAt, parentAttemptId = null, runId = link.runId) => ({ id, runId, manifestId: M, parentAttemptId, createdAt });
const receipt = (attemptId, overrides = {}) => ({
  id: "rcpt-" + attemptId, scope: { tenantId: "org-1", projectId: link.projectId }, runId: link.runId, attemptId, manifestId: M,
  modelVersionId: "vc-valuation-1_0_0", createdAt: "2027-01-01T00:00:01.000Z",
  artifact: { id: "art-" + attemptId, bytes: 5, sha256: createHash("sha256").update("hello").digest("hex"), mediaType: "application/json" },
  ...overrides,
});
const run = (attempts = [at("att-1", "2027-01-01T00:00:00.000Z")]) => ({
  runId: link.runId, manifestId: M, modelDefinitionId: "model-vc-method-valuation", modelVersionId: "vc-valuation-1_0_0",
  sourceRevision: "2abe4c40457c3ecf4fc5372892b9a078a11c73db", sourceDigest: "b".repeat(64), environmentDigest: "c".repeat(64),
  requestedAssurance: "none", pin: { status: "not_pinned" }, attempts,
});

function stub(routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET" });
    const handler = routes[url.replace("/api/control", "")];
    if (!handler) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    const [status, body, headers] = handler();
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}
const projects = (ids = [link.projectId]) => () => [200, { organizationId: "org-1", projectIds: ids }];
const base = "/v1/projects/PRJ-014";

test("a malformed project or run id is the invalid-link state and nothing is requested", () => {
  for (const [project, runId] of [["PRJ-014", "../runs"], ["PRJ 014", "run-1"], ["PRJ-014", ""], [undefined, "run-1"], ["PRJ-014", "r".repeat(129)]]) {
    assert.equal(parseRecordLink(project, runId), null);
  }
  assert.deepEqual(parseRecordLink("PRJ-014", "run-gfm32"), link);
});

test("a project absent from GET /v1/projects is the no-current-access state and no record is read", async () => {
  const fetches = stub({ "/v1/projects": projects(["PRJ-001"]) });
  try {
    assert.deepEqual(await readRunRecord(link), { kind: "no_current_access", projectId: "PRJ-014" });
  } finally { fetches.restore(); }
  assert.deepEqual(fetches.calls.map((call) => call.url), ["/api/control/v1/projects"]);
});

test("a missing run and another project's run share one not-found state with no record content", async () => {
  const fetches = stub({ "/v1/projects": projects() });
  try {
    const state = await readRunRecord(link);
    assert.deepEqual(state, { kind: "not_found", text: NOT_FOUND_OR_NOT_SHARED });
    assert.equal(NOT_FOUND_OR_NOT_SHARED, "Not found or not shared with you");
  } finally { fetches.restore(); }
});

test("read stored evidence issues GET requests only and checks every attempt and receipt against the run", async () => {
  const fetches = stub({
    "/v1/projects": projects(),
    [`${base}/runs/run-gfm32`]: () => [200, run([at("att-1", "2027-01-01T00:00:00.000Z"), at("att-2", "2027-01-02T00:00:00.000Z", "att-1")])],
    [`${base}/attempts/att-1`]: () => [200, { attempt: at("att-1", "2027-01-01T00:00:00.000Z"), receipts: [receipt("att-1")], evidence: { id: "ev-1", status: "passed" } }],
    [`${base}/attempts/att-2`]: () => [200, { attempt: at("att-2", "2027-01-02T00:00:00.000Z", "att-1"), receipts: [], evidence: null }],
  });
  let state;
  try { state = await readRunRecord(link); } finally { fetches.restore(); }
  assert.equal(state.kind, "record");
  assert.deepEqual(state.attempts.map((read) => read.attempt.id), ["att-1", "att-2"]);
  assert.ok(fetches.calls.every((call) => call.method === "GET"), "a run request was sent");
  assert.ok(fetches.calls.every((call) => !call.url.includes("/model-registry/")), "a run route was called");
});

test("a receipt or attempt from another run or project is refused, not shown", async () => {
  for (const bad of [receipt("att-1", { runId: "run-other" }), receipt("att-1", { scope: { tenantId: "org-1", projectId: "PRJ-001" } }),
    receipt("att-1", { scope: { tenantId: "org-2", projectId: link.projectId } }),
    receipt("att-1", { modelVersionId: "runway-1_0_0" })]) {
    const fetches = stub({
      "/v1/projects": projects(),
      [`${base}/runs/run-gfm32`]: () => [200, run()],
      [`${base}/attempts/att-1`]: () => [200, { attempt: at("att-1", "2027-01-01T00:00:00.000Z"), receipts: [bad], evidence: null }],
    });
    try {
      assert.deepEqual(await readRunRecord(link), { kind: "unavailable", status: 502, code: "receipt_identity_mismatch" });
    } finally { fetches.restore(); }
  }
  const fetches = stub({ "/v1/projects": projects(), [`${base}/runs/run-gfm32`]: () => [200, { ...run(), runId: "run-other" }] });
  try {
    assert.deepEqual(await readRunRecord(link), { kind: "unavailable", status: 502, code: "run_identity_mismatch" });
  } finally { fetches.restore(); }
});

test("artifact bytes are returned only when the header and bytes match the receipt digest", async () => {
  const r = receipt("att-1");
  const path = `${base}/receipts/${r.id}/artifact`;
  for (const [headers, body, expected] of [
    [{ "x-content-sha256": r.artifact.sha256 }, "hello", true],
    [{ "x-content-sha256": r.artifact.sha256 }, "hellO", "artifact_bytes_mismatch"],
    [{ "x-content-sha256": "0".repeat(64) }, "hello", "artifact_digest_header_mismatch"],
  ]) {
    const fetches = stub({
      "/v1/projects": projects(),
      [`${base}/receipts/${r.id}`]: () => [200, r],
      [path]: () => [200, body, headers],
    });
    try {
      const result = await readArtifact(link, r);
      assert.equal(result.ok ? true : result.code, expected);
      assert.deepEqual(fetches.calls.map(call => call.method), ["GET", "GET", "GET"]);
    } finally { fetches.restore(); }
  }
});

test("input origin reads Not recorded for a version-1 manifest, and otherwise shows each input's origin", () => {
  assert.equal(inputOrigin({ inputs: null }), `${NOT_RECORDED}. Input origin is recorded only in version-2 manifests.`);
  assert.equal(inputOrigin({ inputs: v2.manifest.body.inputs }), "population: Source snapshot; assumptions: Entered by the caller; fixture-noise: Synthetic; derived-curve: Generated");
});

test("a new run repeats the stored model, inputs and scenario under the caller's key, and needs stored inputs", async () => {
  const modelId = "11111111-1111-4111-8111-111111111111", scenarioId = "22222222-2222-4222-8222-222222222222";
  const pinned = { ...run(), input: { a: "1" }, pin: { status: "pinned", modelId, modelVersion: 3, scenarioId } };
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url, init }); return Response.json({ error: "dataset_use_denied" }, { status: 403 }); };
  try {
    assert.equal((await runAgain(link, pinned, "key-1")).error, "dataset_use_denied");
    assert.equal((await replayRun(link, pinned, "key-2")).status, 403);
  } finally { globalThis.fetch = original; }
  assert.equal(sent[0].url, `/api/control${base}/model-registry/vc-valuation-1_0_0/runs`);
  assert.equal(sent[0].init.headers["Idempotency-Key"], "key-1");
  assert.deepEqual(JSON.parse(sent[0].init.body), { input: { a: "1" }, modelId, modelVersion: 3, proofRequired: false, scenarioId });
  assert.equal(sent[1].url, `/api/control${base}/model-registry/vc-valuation-1_0_0/runs/run-gfm32/replays`);
  assert.deepEqual(JSON.parse(sent[1].init.body), { mode: "exact_replay" });
  assert.throws(() => runAgain(link, { ...pinned, input: null }, "key-3"), /run_input_not_stored/);
  assert.throws(() => runAgain(link, { ...pinned, pin: { status: "withheld" } }, "key-4"), /run_input_not_stored/);
});

test("every status shows printed text; an unknown value is Not recorded", () => {
  for (const value of ["not_run", "blocked", "failed", "passed", "inconclusive"]) {
    const text = statusText(value);
    assert.ok(text.label.length > 0 && text.meaning.length > 0, value);
    const expected = statusMapping("outcome", value);
    assert.deepEqual(text, { label: expected.label, meaning: expected.meaning });
  }
  assert.equal(statusText("passed").label, "Passed in a recorded evidence check");
  for (const value of ["verified", "", null, undefined, 1, "PASSED"]) assert.equal(statusText(value).label, "Not recorded");
});

test("a replayed response is a stored result; run again is a new run id and never a reproduction", () => {
  assert.equal(runResponseLabel({ runId: link.runId, replayed: true }, link.runId), REPLAYED_LABEL);
  assert.equal(REPLAYED_LABEL, "Stored result for a repeated request");
  assert.equal(runResponseLabel({ runId: "run-new", replayed: false }, link.runId), RUN_AGAIN_LABEL);
  assert.equal(RUN_AGAIN_LABEL, "New run, not a reproduction");
  assert.doesNotMatch(RUN_AGAIN_LABEL, /^reproduc/i);
  assert.throws(() => runResponseLabel({ runId: link.runId, replayed: false }, link.runId), /run_again_returned_original_run/);
});

test("an exact-replay attempt shows under the attempt it replays, in its original run", () => {
  const reads = [
    { attempt: at("replay-1", "2027-01-03T00:00:00.000Z", "att-1"), receipts: [], evidence: null },
    { attempt: at("att-1", "2027-01-01T00:00:00.000Z"), receipts: [], evidence: null },
    { attempt: at("att-2", "2027-01-02T00:00:00.000Z"), receipts: [], evidence: null },
  ];
  assert.deepEqual(attemptTree(reads).map(({ read, depth }) => [read.attempt.id, depth]), [["att-1", 0], ["replay-1", 1], ["att-2", 0]]);
});

test("the attempt read cannot substitute a different parent or timestamp", async () => {
  const listed = at("att-1", "2027-01-01T00:00:00.000Z");
  for (const patch of [{ parentAttemptId: "other" }, { createdAt: "2027-01-02T00:00:00.000Z" }]) {
    const fetches = stub({
      "/v1/projects": projects(),
      [`${base}/runs/${link.runId}`]: () => [200, run([listed])],
      [`${base}/attempts/${listed.id}`]: () => [200, { attempt: { ...listed, ...patch }, receipts: [], evidence: null }],
    });
    try {
      assert.deepEqual(await readRunRecord(link), { kind: "unavailable", status: 502, code: "attempt_identity_mismatch" });
    } finally { fetches.restore(); }
  }
});

test("a changed tenant with the same project ID or a revoked grant never reaches the artifact", async () => {
  const r = receipt("att-1");
  for (const response of [
    () => [200, { organizationId: "org-2", projectIds: [link.projectId] }],
    projects(["unrelated-project"]),
    () => [401, { error: "unauthorized" }],
  ]) {
    const fetches = stub({ "/v1/projects": response });
    try {
      assert.deepEqual(await readArtifact(link, r), { ok: false, code: "artifact_access_unavailable" });
      assert.deepEqual(fetches.calls, [{ url: "/api/control/v1/projects", method: "GET" }]);
    } finally { fetches.restore(); }
  }
});

test("a reviewer, who may not list projects, still reads a granted record, and receipts of two organizations are refused", async () => {
  const listed = [at("att-1", "2027-01-01T00:00:00.000Z"), at("att-2", "2027-01-01T00:00:01.000Z", "att-1")];
  const other = { scope: { tenantId: "org-2", projectId: link.projectId } };
  for (const [second, kind] of [[receipt("att-2"), "record"], [receipt("att-2", other), "unavailable"]]) {
    const fetches = stub({ "/v1/projects": () => [403, { error: "permission_denied" }], [`${base}/runs/${link.runId}`]: () => [200, run(listed)],
      [`${base}/attempts/att-1`]: () => [200, { attempt: listed[0], receipts: [receipt("att-1")], evidence: null }],
      [`${base}/attempts/att-2`]: () => [200, { attempt: listed[1], receipts: [second], evidence: null }] });
    try { assert.equal((await readRunRecord(link)).kind, kind); } finally { fetches.restore(); }
  }
  const denied = stub({ "/v1/projects": () => [403, { error: "membership_required" }] });
  try { assert.equal((await readRunRecord(link)).kind, "unavailable"); } finally { denied.restore(); }
});

test("substituted receipt metadata with identical artifact bytes is withheld before download", async () => {
  const r = receipt("att-1");
  for (const change of [{ attemptId: "att-2" }, { modelVersionId: "other-version" },
    { scope: { ...r.scope, tenantId: "org-2" } }]) {
    const receiptPath = `${base}/receipts/${r.id}`;
    const fetches = stub({ "/v1/projects": projects(), [receiptPath]: () => [200, { ...r, ...change }] });
    try {
      assert.deepEqual(await readArtifact(link, r), { ok: false, code: "artifact_identity_mismatch" });
      assert.deepEqual(fetches.calls.map(call => call.url), ["/api/control/v1/projects", `/api/control${receiptPath}`]);
    } finally { fetches.restore(); }
  }
});

test("a receipt selected for a different run is rejected without any owner fetch", async () => {
  const fetches = stub({});
  try {
    assert.deepEqual(await readArtifact(link, receipt("att-1", { runId: "old-selection" })), {
      ok: false, code: "artifact_identity_mismatch",
    });
    assert.deepEqual(fetches.calls, []);
  } finally { fetches.restore(); }
});

test("the authorized GF-M38 fixture retains its own version, attempt and artifact", async () => {
  const route = { ...link, runId: "run-gfm38" };
  const modelVersionId = "runway-1_0_0";
  const attempt = at("att-runway", "2027-01-01T00:00:00.000Z", null, route.runId);
  const record = { ...run([attempt]), runId: route.runId, modelDefinitionId: "model-startup-runway-tracker", modelVersionId };
  const output = receipt(attempt.id, { runId: route.runId, modelVersionId });
  const outputPath = `${base}/receipts/${output.id}`;
  const fetches = stub({
    "/v1/projects": projects(),
    [`${base}/runs/${route.runId}`]: () => [200, record],
    [`${base}/attempts/${attempt.id}`]: () => [200, { attempt, receipts: [output], evidence: null }],
    [outputPath]: () => [200, output],
    [`${outputPath}/artifact`]: () => [200, "hello", { "x-content-sha256": output.artifact.sha256 }],
  });
  try {
    const result = await readRunRecord(route);
    assert.equal(result.kind, "record");
    assert.equal(result.run.modelVersionId, modelVersionId);
    assert.deepEqual(result.attempts[0].receipts, [output]);
    const artifact = await readArtifact(route, result.attempts[0].receipts[0]);
    assert.ok(artifact.ok);
    assert.equal(new TextDecoder().decode(artifact.bytes), "hello");
    assert.ok(fetches.calls.every(call => call.method === "GET"));
  } finally { fetches.restore(); }
});
