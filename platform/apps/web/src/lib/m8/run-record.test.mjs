import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { runRecordHref } from "./run-record-link.ts";
import { attemptOrigin, NOT_RECORDED, openRunRecord, RESULT_ORIGIN, runResponseOrigin, UNRECORDED_ITEMS, verifyStoredArtifact } from "./run-record.ts";

const projectId = "PRJ-014";
const runId = "b".repeat(64);
const manifestId = "a".repeat(64);
const scope = { tenantId: "e4110000-0000-4000-8000-000000000001", projectId };
const created = "2027-01-04T10:00:00.000Z";
const original = { id: "attempt-1", runId, manifestId, parentAttemptId: null, createdAt: created };
const replay = { id: "attempt-2", runId, manifestId, parentAttemptId: "attempt-1", createdAt: "2027-01-05T10:00:00.000Z" };
const artifact = Buffer.from('{"output":"stored"}');
const sha = createHash("sha256").update(artifact).digest("hex");
const receipt = { id: "receipt-1", scope, runId, attemptId: "attempt-1", manifestId, modelVersionId: "runway-1_0_0", createdAt: created,
  artifact: { id: "artifact-1", bytes: artifact.length, sha256: sha, mediaType: "application/json" } };
const run = { runId, manifestId, modelDefinitionId: "model-startup-runway-tracker", modelVersionId: "runway-1_0_0",
  sourceRevision: "2abe4c40457c3ecf4fc5372892b9a078a11c73db", sourceDigest: "c".repeat(64), environmentDigest: "d".repeat(64),
  requestedAssurance: "none", attempts: [original, replay] };

function api(t, overrides = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, init = {}) => {
    calls.push({ path, method: init.method ?? "GET" });
    const route = path.replace("/api/control", "");
    if (route in overrides) return overrides[route]();
    if (route === "/v1/projects") return Response.json({ projectIds: [projectId] });
    if (route === `/v1/projects/${projectId}/runs/${runId}`) return Response.json(run);
    if (route === `/v1/projects/${projectId}/attempts/attempt-1`) return Response.json({ attempt: original, receipts: [receipt], evidence: null });
    if (route === `/v1/projects/${projectId}/attempts/attempt-2`) return Response.json({ attempt: replay, receipts: [], evidence: null });
    if (route === `/v1/projects/${projectId}/receipts/receipt-1/artifact`) return new Response(artifact, { headers: { "x-content-sha256": sha } });
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  return calls;
}
const signal = () => new AbortController().signal;
const query = (href) => new URL(href, "https://example.invalid").searchParams;

test("reading stored evidence sends no run request and reopens the same record from its URL", async (t) => {
  const calls = api(t);
  const state = await openRunRecord(query(runRecordHref(projectId, runId)), signal());
  assert.equal(state.kind, "record");
  assert.equal(state.run.runId, runId);
  const check = await verifyStoredArtifact(projectId, state.attempts[0].receipts[0], signal());
  assert.deepEqual(check, { kind: "verified", sha256: sha, bytes: artifact.length });
  assert.ok(calls.every((call) => call.method === "GET"), JSON.stringify(calls));
  assert.ok(!calls.some((call) => call.path.endsWith("/runs") || call.path.includes("/replays")));
});

test("an exact-replay attempt shows under its original run, linked to its parent attempt", async (t) => {
  api(t);
  const state = await openRunRecord(query(runRecordHref(projectId, runId)), signal());
  assert.deepEqual(state.attempts.map((row) => row.origin), ["Original attempt", "Exact replay of attempt attempt-1"]);
  assert.equal(attemptOrigin({ ...replay, parentAttemptId: "elsewhere" }, [original]), "Linked to attempt elsewhere, which is not in this run");
});

test("stored artifact bytes that differ from the receipt digest are refused", async (t) => {
  api(t, { [`/v1/projects/${projectId}/receipts/receipt-1/artifact`]: () => new Response(Buffer.from('{"output":"edited"}'), { headers: { "x-content-sha256": sha } }) });
  assert.deepEqual(await verifyStoredArtifact(projectId, receipt, signal()), { kind: "mismatch", code: "artifact_bytes_mismatch" });
});

test("a malformed link shows the invalid-link state without any request", async (t) => {
  const calls = api(t);
  for (const bad of ["project=PRJ-014", "run=abc", "project=../x&run=abc", "project=PRJ-014&run=a&run=b"]) {
    const state = await openRunRecord(new URLSearchParams(bad), signal());
    assert.equal(state.kind, "invalid_link", bad);
    assert.equal("run" in state, false);
  }
  assert.equal(calls.length, 0);
});

test("a missing run and another project's run are one not-found state with no record content", async (t) => {
  api(t, { [`/v1/projects/${projectId}/runs/${"e".repeat(64)}`]: () => Response.json({ error: "not_found" }, { status: 404 }) });
  const missing = await openRunRecord(query(runRecordHref(projectId, "e".repeat(64))), signal());
  assert.deepEqual([missing.kind, missing.title], ["not_found_or_not_shared", "Not found or not shared with you"]);
  assert.equal(JSON.stringify(missing).includes("e".repeat(64)), false);
});

test("a project absent from the grant list is the no-current-access state, before any record read", async (t) => {
  const calls = api(t, { "/v1/projects": () => Response.json({ projectIds: ["PRJ-001"] }) });
  const state = await openRunRecord(query(runRecordHref(projectId, runId)), signal());
  assert.equal(state.kind, "no_current_access");
  assert.deepEqual(calls.map((call) => call.path), ["/api/control/v1/projects"]);
});

test("an attempt or receipt naming another run is refused as an integrity failure", async (t) => {
  api(t, { [`/v1/projects/${projectId}/attempts/attempt-1`]: () =>
    Response.json({ attempt: original, receipts: [{ ...receipt, runId: "f".repeat(64) }], evidence: null }) });
  const state = await openRunRecord(query(runRecordHref(projectId, runId)), signal());
  assert.deepEqual([state.kind, state.code], ["integrity", "run_identity_mismatch"]);
});

test("a repeated request, a new run and stored evidence are labelled apart; a new run is never a reproduction", () => {
  assert.equal(runResponseOrigin({ runId, replayed: true }, runId), "Stored result for a repeated request");
  assert.equal(runResponseOrigin({ runId: "9".repeat(64), replayed: false }, runId), "New run, not a reproduction");
  assert.throws(() => runResponseOrigin({ runId, replayed: false }, runId), /new_run_reused_original_id/);
  for (const label of Object.values(RESULT_ORIGIN)) assert.ok(!/reproduc/i.test(label) || /not a reproduction/.test(label), label);
});

test("items without source records read Not recorded for this run, with a reason", () => {
  assert.deepEqual(UNRECORDED_ITEMS.map((row) => row.item), ["input_origin", "reviewer_decision", "reproduction_command"]);
  for (const row of UNRECORDED_ITEMS) assert.deepEqual([row.value, row.reason.length > 0], [NOT_RECORDED, true]);
});
