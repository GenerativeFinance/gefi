import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { parseValuationSelection, readReceiptWarnings, readRetainedValuation, readValuationArtifact, readValuationHistory, readWorkspaceModels } from "./valuation-history.ts";

const scope = { projectId: "valuation", tenantId: "e4110000-0000-4000-8000-000000000001" };
const model = "e4110000-0000-4000-8000-000000000004";
const scenario = "e4110000-0000-4000-8000-000000000011";
const version = "real-options-1_0_0";
const definition = "model-real-options-valuation";
const date = "2026-12-07T12:00:00Z";
const id = ch => ch.repeat(64);
const attempt = { id: "attempt-one", runId: id("1"), manifestId: id("2"), createdAt: date, parentAttemptId: null };
const stale = { status: "stale", used: { modelVersion: 2, snapshotDigest: id("3") }, current: { modelVersion: 3, snapshotDigest: id("4") } };
const row = { runId: attempt.runId, manifestId: attempt.manifestId, attemptId: attempt.id, createdAt: date, scenarioId: scenario,
  status: "passed", revision: stale };
const run = { runId: row.runId, manifestId: row.manifestId, modelDefinitionId: definition, modelVersionId: version,
  sourceRevision: "a".repeat(40), sourceDigest: id("5"), environmentDigest: id("6"), attempts: [attempt] };
const artifactBody = "{}";
const sha256 = createHash("sha256").update(artifactBody).digest("hex");
const receipt = { id: "receipt-one", scope, runId: row.runId, attemptId: attempt.id, manifestId: row.manifestId, modelVersionId: version,
  createdAt: date, artifact: { id: "artifact-one", bytes: 2, sha256, mediaType: "application/json" } };
const signal = () => new AbortController().signal;
const reply = (body, status = 200) => Response.json(body, { status });
const page = (runs, next = null) => ({ modelId: model, modelVersionId: version, runs, next });

test("saved valuation URLs validate workspace and scenario identities and distinguish omitted values from malformed ones", () => {
  const valid = new URLSearchParams({ model, scenario, run: row.runId });
  assert.equal(parseValuationSelection(valid).run, row.runId);
  valid.append("run", row.runId);
  assert.equal(parseValuationSelection(valid), undefined);
  for (const query of ["run=abc", `run=${row.runId}`, `model=${model}&scenario=../x`, `model=${model}&after=`])
    assert.equal(parseValuationSelection(new URLSearchParams(query)), undefined);
  assert.ok(parseValuationSelection(new URLSearchParams()));
});

test("workspace discovery keeps only the exact organization and project", async () => {
  const entry = { id: model, organizationId: scope.tenantId, projectId: scope.projectId, name: "Owned model" };
  const answer = await readWorkspaceModels(scope, signal(), async () => reply({ items: [entry,
    { ...entry, organizationId: scenario }, { ...entry, projectId: "another" }, { ...entry, projectId: undefined }] }));
  assert.deepEqual(answer, { kind: "ok", data: [entry] });
});

test("a deep link follows the owner cursor to the matched run and preserves both revisions", async () => {
  const previous = { ...row, runId: id("7") };
  const requests = [];
  const answer = await readValuationHistory(scope, version, { model, scenario, run: row.runId }, signal(), async path => {
    requests.push(path);
    return requests.length === 1 ? reply(page([previous], previous.runId)) : reply(page([row]));
  });
  assert.equal(answer.kind, "ok");
  assert.deepEqual(answer.data.runs[0].revision, stale);
  assert.match(requests[0], new RegExp(`/projects/${scope.projectId}/model-registry/${version}/runs\\?`));
  assert.match(requests[1], new RegExp(`scenarioId=${scenario}&after=${previous.runId}$`));
});

test("empty, denied and missing histories remain distinct and a mismatched row is refused", async () => {
  for (const [body, status, kind, run] of [[page([]), 200, "ok"], [{}, 403, "denied"], [page([]), 200, "not_found", row.runId],
    [page([{ ...row, scenarioId: null }]), 200, "malformed"], [page([], row.runId), 200, "malformed"]]) {
    const answer = await readValuationHistory(scope, version, { model, scenario, run }, signal(), async () => reply(body, status));
    assert.equal(answer.kind, kind);
  }
});

test("retained run, attempt and output receipt must match the history row and project", async () => {
  for (const [output, kind] of [[receipt, "ok"], [{ ...receipt, attemptId: "foreign-attempt" }, "malformed"],
    [{ ...receipt, scope: { ...scope, projectId: "foreign" } }, "malformed"]]) {
    const outcome = await readRetainedValuation(scope, version, definition, row, signal(), async path =>
      reply(path.includes("/attempts/") ? { attempt, receipts: [output], evidence: null } : run));
    assert.equal(outcome.kind, kind);
  }
});

test("download checks current permission, declared digest, byte count and actual bytes", async () => {
  for (const [status, header, bytes, kind] of [[200, sha256, artifactBody, "ok"], [403, null, "", "denied"],
    [200, sha256, "[]", "malformed"], [200, sha256, "{}\n", "malformed"], [200, null, artifactBody, "malformed"]]) {
    const outcome = await readValuationArtifact(receipt, signal(), async path => {
      assert.equal(path, `/api/control/v1/projects/${scope.projectId}/receipts/${receipt.id}/artifact`);
      return new Response(bytes, { status, headers: header ? { "x-content-sha256": header } : {} });
    });
    assert.equal(outcome.kind, kind);
  }
});

test("a workspace model's revision is kept when the service reports it", async () => {
  const entry = { id: model, organizationId: scope.tenantId, projectId: scope.projectId, name: "Owned model", version: 4 };
  assert.deepEqual((await readWorkspaceModels(scope, signal(), async () => reply({ items: [entry] }))).data, [entry]);
});

const warningAnswer = { receiptId: receipt.id, runId: receipt.runId, attemptId: receipt.attemptId, manifestId: receipt.manifestId,
  modelVersionId: version, artifactSha256: sha256 };

test("stored warnings keep the four statuses apart", async () => {
  for (const [warningsStatus, warnings] of [["reported", ["stale_source_observation"]], ["none_reported", []],
    ["not_reported_by_producer", null], ["unreadable", null]]) {
    const answer = await readReceiptWarnings(receipt, signal(), async path => {
      assert.equal(path, `/api/control/v1/projects/${scope.projectId}/receipts/${receipt.id}/warnings`);
      return reply({ ...warningAnswer, warningsStatus, warnings });
    });
    assert.deepEqual(answer, { kind: "ok", data: { warningsStatus, warnings } });
  }
});

test("warnings for another receipt, a contradictory answer or a failed read are never no warnings", async () => {
  const none = { ...warningAnswer, warningsStatus: "none_reported", warnings: [] };
  for (const field of Object.keys(warningAnswer)) {
    const other = field === "manifestId" || field === "artifactSha256" ? id("9") : "another";
    assert.equal((await readReceiptWarnings(receipt, signal(), async () => reply({ ...none, [field]: other }))).kind, "malformed", field);
  }
  for (const contradictory of [{ warningsStatus: "reported", warnings: [] }, { warningsStatus: "none_reported", warnings: ["x"] },
    { warningsStatus: "unreadable", warnings: [] }, { warningsStatus: "other", warnings: null }])
    assert.equal((await readReceiptWarnings(receipt, signal(), async () => reply({ ...none, ...contradictory }))).kind, "malformed");
  for (const [status, kind] of [[403, "denied"], [404, "not_found"], [503, "unavailable"]])
    assert.equal((await readReceiptWarnings(receipt, signal(), async () => reply({}, status))).kind, kind);
});
