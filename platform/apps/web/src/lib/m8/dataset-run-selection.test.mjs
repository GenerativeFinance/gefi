import assert from "node:assert/strict";
import test from "node:test";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";
import { buildManifest } from "@gefi/schemas/domain/manifests";
import worked from "../../../../../docs/financial/examples/valuation-api/GF-M20-response.json" with { type: "json" };
import {
  DATA_OUTPUT_WORDS, DATA_OUTPUTS, DATA_USE_WORDS, DATA_USES,
  datasetHistoryLink, exportDatasetRunProvenance, inputValuationDate, prepareDatasetRun, readDatasetRunModels, readRunDatasets, readRunSnapshots,
  readRunSnapshotUse, readSnapshotUseDecision, runSelectionBlock, snapshotAvailability, snapshotTiming, submitDatasetRun,
} from "./dataset-run-selection.ts";
import { DATASET_RUN_MESSAGES, datasetRunMessage, snapshotTimingWords, answerWords, askFailureWords } from "./dataset-run-selection-messages.ts";
import { executionSummary } from "./project-model-registry.ts";

const originalInput = worked.manifest.body.parameters.input;
const { scope, modelDefinitionId, modelVersionId } = worked.manifest.body;
const context = {
  scope, versionId: modelVersionId, definitionId: modelDefinitionId,
  modelId: worked.manifest.body.parameters.modelId, modelVersion: worked.manifest.body.parameters.modelVersion,
};
const dataset = {
  schemaVersion: "gefi.domain.v1", id: "financial-inputs", scope, providerId: "synthetic-provider",
  name: "Public synthetic test inputs", storageBoundary: "tenant",
  fields: [{ name: "assetValueMinor", type: "string", unit: "USD minor units" }],
};
const signal = new AbortController().signal;
const json = (body, status = 200) => Response.json(body, { status });
const hash = character => character.repeat(64);
const useBody = new URLSearchParams({ use: "derived_artifact", output: "derived_artifact" });

function selection(id, parentSnapshotId = null) {
  const snapshot = {
    id, datasetId: dataset.id, snapshotDigest: hash(parentSnapshotId ? "b" : "a"),
    schemaDigest: hash("c"), policyDigest: hash("d"),
    asOf: "2025-12-31T00:00:00Z", interval: { start: "2025-01-01T00:00:00Z", end: "2026-01-01T00:00:00Z" },
    quality: [{ checkId: "source", status: "passed" }], recordCount: 1,
    parentSnapshotId, correctionReason: parentSnapshotId ? "Synthetic correction" : null,
  };
  return {
    dataset: structuredClone(dataset), snapshot,
    policy: { policyDigest: hash("e"), scope, datasetId: dataset.id, providerId: dataset.providerId,
      version: 2, validFrom: "2024-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z",
      retentionUntil: "2099-01-01T00:00:00Z", revoked: false,
      permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"] },
    decision: { status: "permitted", boundary: "tenant", permittedOutput: "derived_artifact",
      binding: { datasetId: dataset.id, snapshotId: id, snapshotDigest: snapshot.snapshotDigest,
        schemaDigest: snapshot.schemaDigest, policyDigest: hash("e") } },
  };
}

async function boundResponse(runId, attemptId, input, binding) {
  const parameters = { ...worked.manifest.body.parameters };
  delete parameters.input;
  parameters.inputSha256 = await bytesDigest(new TextEncoder().encode(canonical(input)));
  const manifest = await buildManifest({ ...worked.manifest.body, parameters, datasets: [binding] });
  return {
    ...worked, runId, manifest,
    attempt: { ...worked.attempt, runId, id: attemptId, manifestId: manifest.manifestId },
    result: { ...worked.result, manifestId: manifest.manifestId, attemptId, wire: { ...worked.result.wire, runId },
      dataVersions: [binding.snapshotId] },
    receipt: { ...worked.receipt, runId, attemptId, manifestId: manifest.manifestId },
  };
}

test("selects the exact accepted snapshot and gives a correction its own request and historical link", async () => {
  const accepted = selection("input-v1");
  const corrected = selection("input-v2", accepted.snapshot.id);
  const laterInput = { ...originalInput, assetValueMinor: "12500" };
  const actors = [
    { use: accepted, body: originalInput, key: "first-key", run: hash("1"), attempt: "first-attempt" },
    { use: corrected, body: laterInput, key: "second-key", run: hash("2"), attempt: "second-attempt" },
  ];
  const results = [];
  for (const actor of actors) {
    const fetcher = async (path, init) => {
      if (!init?.method) {
        assert.ok(path.endsWith(`/datasets/${dataset.id}?snapshotId=${actor.use.snapshot.id}&${useBody}`));
        return json(actor.use);
      }
      assert.equal(path, `/api/control/v1/projects/${scope.projectId}/model-registry/${context.versionId}/runs`);
      assert.equal(init.headers["Idempotency-Key"], actor.key);
      assert.deepEqual(JSON.parse(init.body), {
        modelId: context.modelId, modelVersion: context.modelVersion, proofRequired: false,
        input: actor.body, datasetSnapshotId: actor.use.snapshot.id,
      });
      return json(await boundResponse(actor.run, actor.attempt, actor.body, actor.use.decision.binding), 201);
    };
    const outcome = await submitDatasetRun(context, actor.use, JSON.stringify(actor.body), actor.key, signal, fetcher);
    assert.ok(outcome.data, outcome.error);
    results.push(outcome.data);
  }
  assert.deepEqual(results.map(result => result.result.dataVersions), [["input-v1"], ["input-v2"]]);
  assert.deepEqual(results.map(result => result.manifest.body.datasets[0].snapshotId), ["input-v1", "input-v2"]);
  assert.notEqual(results[0].manifest.manifestId, results[1].manifest.manifestId);
  assert.equal(corrected.snapshot.parentSnapshotId, "input-v1");
  assert.match(datasetHistoryLink(context, results[0].runId), new RegExp(`run=${hash("1")}$`));
  assert.match(datasetHistoryLink(context, results[1].runId), new RegExp(`run=${hash("2")}$`));
});

test("blocks participant-local, revoked and changed bindings before a POST", async () => {
  const original = selection("input-v1");
  const revoked = selection("input-v1");
  revoked.policy.revoked = true;
  revoked.decision = { status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: "quarantine" };
  const changed = selection("input-v1");
  changed.policy.policyDigest = hash("f");
  changed.decision.binding.policyDigest = hash("f");
  for (const [current, reason] of [[revoked, "dataset_use_denied"], [changed, "dataset_binding_changed"]]) {
    const result = await submitDatasetRun(context, original, JSON.stringify(originalInput), "key", signal, async (_, init) => {
      assert.equal(init.method, undefined);
      return json(current);
    });
    assert.equal(result.error, reason);
  }
  const local = selection("input-v1");
  local.dataset.storageBoundary = local.decision.boundary = "participant_local";
  assert.equal(runSelectionBlock(local), "participant_local");
  assert.equal(prepareDatasetRun(context, local, JSON.stringify(originalInput)).error, "selection_blocked");
  original.snapshot.asOf = "2099-12-07T00:00:00Z";
  assert.equal(prepareDatasetRun(context, original, JSON.stringify(originalInput)).error, "dataset_after_valuation_date");
});

test("fails closed on cross-project responses, different snapshot bindings, and substituted successful results", async () => {
  const use = selection("input-v1");
  const foreign = { ...dataset, scope: { ...scope, projectId: "foreign" } };
  assert.equal((await readRunDatasets(scope, null, signal, async () => json({ datasets: [foreign], next: null }))).kind, "malformed");
  assert.equal((await readRunSnapshots(scope, dataset.id, null, signal, async () => json({
    dataset, snapshots: [{ ...use.snapshot, datasetId: "other" }], next: null,
  }))).kind, "malformed");
  assert.equal((await readRunSnapshotUse(scope, dataset.id, "unavailable", signal, async () => json(use))).kind, "malformed");
  const model = { id: context.modelId, name: "Fixture model", projectId: scope.projectId, organizationId: scope.tenantId, version: 2 };
  const models = await readDatasetRunModels(scope, signal, async () => json({ items: [
    { ...model, projectId: "foreign" }, model,
  ] }));
  assert.deepEqual(models.data, [model]);

  const substitute = await boundResponse(hash("3"), "other-attempt", originalInput, selection("input-v2").decision.binding);
  const result = await submitDatasetRun(context, use, JSON.stringify(originalInput), "key", signal,
    async (_, init) => init.method ? json(substitute, 201) : json(use));
  assert.equal(result.error, "malformed");
});

test("exports only the exact run and authorized schema, correction lineage and use metadata", async () => {
  const original = selection("input-v1");
  const corrected = selection("input-v2", original.snapshot.id);
  const artifact = "existing derived output";
  const bytes = new TextEncoder().encode(artifact);
  const sha256 = await bytesDigest(bytes);
  for (const [selected, runId] of [[original, hash("1")], [corrected, hash("2")]]) {
    const run = await boundResponse(runId, "retained-attempt", originalInput, selected.decision.binding);
    run.receipt.artifact = { ...run.receipt.artifact, sha256, bytes: bytes.length };
    const requests = [];
    const result = await exportDatasetRunProvenance(run, signal, async (path, init) => {
      assert.equal(init.cache, "no-store");
      requests.push(path);
      if (path.includes("/datasets/")) return json({ ...selected, rawRecords: ["private value"] });
      return new Response(bytes, { headers: { "X-Content-SHA256": sha256 } });
    });
    const project = `/api/control/v1/projects/${scope.projectId}`;
    assert.deepEqual(requests, [
      `${project}/datasets/${dataset.id}?snapshotId=${selected.snapshot.id}&${useBody}`,
      `${project}/receipts/${run.receipt.id}/artifact`,
    ]);
    assert.equal(result.filename, `${runId}-dataset-provenance.json`);
    assert.deepEqual(JSON.parse(result.json), {
      schemaVersion: "gefi.domain.v1", kind: "dataset_run_provenance", scope,
      run: {
        runId, manifestId: run.manifest.manifestId, attemptId: run.attempt.id, modelDefinitionId, modelVersionId,
        workspaceModelId: context.modelId, workspaceModelVersion: context.modelVersion,
        receiptId: run.receipt.id, artifactSha256: sha256,
      },
      snapshot: {
        ...selected.decision.binding, providerId: dataset.providerId, asOf: selected.snapshot.asOf,
        interval: selected.snapshot.interval, parentSnapshotId: selected.snapshot.parentSnapshotId,
      },
      permittedUse: { use: "derived_artifact", output: "derived_artifact", policyVersion: 2, expiresAt: "2099-01-01T00:00:00Z" },
    });
  }
});

test("withholds provenance when policy, scope, owner download authorization or receipt bytes no longer match", async () => {
  const selected = selection("input-v2", "input-v1");
  const run = await boundResponse(hash("2"), "retained-attempt", originalInput, selected.decision.binding);
  const revoked = { ...selected, decision: { status: "blocked", reason: "rights_expired_revoked_or_incompatible" } };
  const changed = selection("input-v2", "input-v1");
  changed.policy.policyDigest = changed.decision.binding.policyDigest = hash("f");
  const local = selection("input-v2", "input-v1");
  local.dataset.storageBoundary = local.decision.boundary = "participant_local";
  const foreign = { ...selected, dataset: { ...selected.dataset, scope: { ...scope, projectId: "foreign" } } };
  for (const [metadata, error] of [[revoked, "dataset_use_denied"], [changed, "dataset_binding_changed"],
    [local, "dataset_use_denied"], [foreign, "malformed"]]) {
    const result = await exportDatasetRunProvenance(run, signal, async path => {
      assert.ok(path.includes("/datasets/"), "a blocked metadata decision must stop before receipt retrieval");
      return json(metadata);
    });
    assert.deepEqual(result, { error });
  }
  for (const [reply, error] of [
    [new Response(null, { status: 403 }), "denied"],
    [new Response(new Uint8Array(run.receipt.artifact.bytes), { headers: { "X-Content-SHA256": run.receipt.artifact.sha256 } }), "malformed"],
  ]) {
    const result = await exportDatasetRunProvenance(run, signal, async path => path.includes("/datasets/") ? json(selected) : reply);
    assert.deepEqual(result, { error });
  }
});

const recordedSource = { status: "recorded", sourceId: "synthetic-register-entry", termsVersion: "terms-2026-01",
  retrievedAt: "2025-12-30T08:15:00.000Z", sha256: hash("9") };

test("keeps the recorded source of a snapshot, accepts both reported shapes and an older service, and refuses any other shape", async () => {
  const reading = async snapshot => readRunSnapshotUse(scope, dataset.id, "input-v1", signal,
    async () => json({ ...selection("input-v1"), snapshot: { ...selection("input-v1").snapshot, ...snapshot } }));
  const recorded = await reading({ source: recordedSource });
  assert.equal(recorded.kind, "ok");
  assert.deepEqual(recorded.data.snapshot.source, recordedSource);
  const notRecorded = await reading({ source: { status: "source_not_recorded" } });
  assert.deepEqual(notRecorded.data.snapshot.source, { status: "source_not_recorded" });
  const older = await reading({});
  assert.equal(older.kind, "ok");
  assert.equal("source" in older.data.snapshot, false);
  const withoutDigest = Object.fromEntries(Object.entries(recordedSource).filter(([key]) => key !== "sha256"));
  for (const source of [
    withoutDigest, { ...recordedSource, sha256: "not-a-digest" }, { ...recordedSource, sha256: hash("a").toUpperCase() },
    { ...recordedSource, retrievedAt: "30 December 2025" }, { ...recordedSource, termsVersion: "" },
    { ...recordedSource, locator: "operator-side only" }, { status: "source_not_recorded", sourceId: "x" }, { status: "reviewed" }, null,
  ]) assert.equal((await reading({ source })).kind, "malformed", JSON.stringify(source));
  // The list read carries the same field and the same strictness.
  const listed = await readRunSnapshots(scope, dataset.id, null, signal, async () => json({
    dataset, snapshots: [{ ...selection("input-v1").snapshot, source: recordedSource }], next: null,
  }));
  assert.deepEqual(listed.data.snapshots[0].source, recordedSource);
  assert.equal((await readRunSnapshots(scope, dataset.id, null, signal, async () => json({
    dataset, snapshots: [{ ...selection("input-v1").snapshot, source: withoutDigest }], next: null,
  }))).kind, "malformed");
});

function asked(use, output, change = () => {}) {
  const value = selection("input-v1");
  value.policy.permittedUses = ["evaluation", "derived_artifact"];
  value.policy.permittedOutputs = ["aggregate_metrics", "derived_artifact"];
  value.decision.permittedOutput = output;
  change(value);
  return readSnapshotUseDecision(scope, dataset.id, "input-v1", use, output, signal, async (path, init) => {
    assert.equal(init.method, undefined, "a question is a read");
    assert.ok(path.endsWith(`/datasets/${dataset.id}?snapshotId=input-v1&use=${use}&output=${output}`), path);
    return json(value);
  });
}

test("asks the owner about another use and output and trusts only an answer that matches the policy and snapshot", async () => {
  const permitted = await asked("evaluation", "aggregate_metrics");
  assert.equal(permitted.kind, "ok");
  assert.equal(permitted.data.decision.status, "permitted");
  assert.deepEqual(permitted.data.asked, { use: "evaluation", output: "aggregate_metrics" });
  // The run read still accepts only a derived artifact: the wider answer cannot be read through it.
  const throughRunRead = await readRunSnapshotUse(scope, dataset.id, "input-v1", signal, async () => json(permitted.data));
  assert.equal(throughRunRead.kind, "malformed");

  for (const [name, use, output, change] of [
    ["output not in the policy's list", "evaluation", "raw_records", () => {}],
    ["use not in the policy's list", "training", "aggregate_metrics", () => {}],
    ["answer for a different output than asked", "evaluation", "aggregate_metrics", value => { value.decision.permittedOutput = "derived_artifact"; }],
    ["binding snapshot digest differs", "evaluation", "aggregate_metrics", value => { value.decision.binding.snapshotDigest = hash("f"); }],
    ["binding schema digest differs", "evaluation", "aggregate_metrics", value => { value.decision.binding.schemaDigest = hash("f"); }],
    ["binding policy digest differs", "evaluation", "aggregate_metrics", value => { value.decision.binding.policyDigest = hash("f"); }],
    ["permitted on a revoked policy", "evaluation", "aggregate_metrics", value => { value.policy.revoked = true; }],
    ["permitted without a policy", "evaluation", "aggregate_metrics", value => { value.policy = null; }],
    ["another project's dataset", "evaluation", "aggregate_metrics", value => { value.dataset.scope = { ...scope, projectId: "foreign" }; }],
    ["another snapshot", "evaluation", "aggregate_metrics", value => { value.snapshot.id = "input-v2"; }],
    ["unknown output name", "evaluation", "aggregate_metrics", value => { value.decision.permittedOutput = "board_export"; }],
  ]) assert.equal((await asked(use, output, change)).kind, "malformed", name);

  const local = await asked("evaluation", "raw_records", value => {
    value.dataset.storageBoundary = "participant_local";
    value.decision = { status: "blocked", reason: "raw_data_stays_local" };
  });
  assert.equal(local.data.decision.reason, "raw_data_stays_local");
  assert.match(answerWords(local.data.decision), /^No\. The records stay in the participant environment/);
  assert.match(datasetRunMessage("raw_data_stays_local"), /^Records stay in the participant environment/);

  const noPolicy = await asked("training", "commitment", value => {
    value.policy = null;
    value.decision = { status: "blocked", reason: "policy_missing" };
  });
  assert.equal(noPolicy.kind, "ok");
  assert.equal(noPolicy.data.policy, null);
  assert.match(answerWords(noPolicy.data.decision), /^No\. There is no current policy/);

  const coarse = await asked("marketplace_redistribution", "raw_records", value => {
    value.decision = { status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: null };
  });
  // One coarse reason from the service: the wording lists every cause and picks none.
  const words = answerWords(coarse.data.decision);
  for (const cause of ["has not started", "has expired", "past its retention date", "is revoked", "does not list this use or this output"]) assert.ok(words.includes(cause), cause);
  assert.match(answerWords(permitted.data.decision), /^Yes\. .*nothing was sent, shared, granted or licensed\.$/);
  assert.match(answerWords({ status: "blocked", reason: "a_new_reason" }), /^No\. .*\(a_new_reason\)\.$/);

  for (const failure of [401, 403, 404, 503]) {
    const result = await readSnapshotUseDecision(scope, dataset.id, "input-v1", "evaluation", "aggregate_metrics", signal,
      async () => new Response(null, { status: failure }));
    assert.notEqual(result.kind, "ok");
  }
});

test("names the service's own five uses and five outputs and nothing else", () => {
  assert.deepEqual(DATA_USES, ["training", "evaluation", "synthetic_release", "derived_artifact", "marketplace_redistribution"]);
  assert.deepEqual(DATA_OUTPUTS, ["commitment", "aggregate_metrics", "synthetic_records", "derived_artifact", "raw_records"]);
  assert.deepEqual(Object.keys(DATA_USE_WORDS), DATA_USES);
  assert.deepEqual(Object.keys(DATA_OUTPUT_WORDS), DATA_OUTPUTS);
  for (const words of [...Object.values(DATA_USE_WORDS), ...Object.values(DATA_OUTPUT_WORDS)]) assert.doesNotMatch(words, /board|licen|approved|certif/i);
});

test("applies one date rule to the list and to the submit check", () => {
  // As-of on the valuation day at its last second is available; the first instant of the next UTC day is not.
  assert.equal(snapshotTiming("2026-03-31T23:59:59Z", "2026-03-31"), "available");
  assert.equal(snapshotTiming("2026-04-01T00:00:00Z", "2026-03-31"), "after_valuation_date");
  assert.equal(snapshotTiming("2026-03-31T23:59:59.999Z", "2026-03-31"), "available");
  // An offset is read as an instant: 01:30 at +02:00 on 1 April is still 31 March in UTC.
  assert.equal(snapshotTiming("2026-04-01T01:30:00+02:00", "2026-03-31"), "available");
  // A future as-of gets its own reason, checked first as the owner service does, and only when a clock is given.
  const clock = new Date("2026-03-15T12:00:00Z");
  assert.equal(snapshotTiming("2026-03-20T00:00:00Z", "2026-03-31", clock), "after_device_clock");
  assert.equal(snapshotTiming("2026-03-20T00:00:00Z", "2026-03-31"), "available");
  assert.equal(snapshotTiming("2026-03-15T12:00:00Z", null, clock), "available");
  assert.equal(snapshotTiming("2026-04-02T00:00:00Z", null), "available");

  // prepareDatasetRun gives the same answer as the function for the same as-of and date.
  for (const [asOf, expected] of [["2025-12-07T23:59:59Z", undefined], ["2025-12-08T00:00:00Z", "dataset_after_valuation_date"]]) {
    const chosen = selection("input-v1");
    chosen.snapshot.asOf = asOf;
    const input = { ...originalInput, valuationDate: "2025-12-07" };
    assert.equal(prepareDatasetRun(context, chosen, JSON.stringify(input)).error, expected, asOf);
    assert.equal(snapshotTiming(asOf, inputValuationDate(JSON.stringify(input))) === "after_valuation_date", Boolean(expected));
  }
  assert.equal(inputValuationDate(JSON.stringify({ valuationDate: "2026-03-31" })), "2026-03-31");
  for (const text of ["", "{", "[]", JSON.stringify({ valuationDate: "31/03/2026" }), JSON.stringify({ other: 1 })]) assert.equal(inputValuationDate(text), null);
});

test("lists each loaded snapshot with its timing and marks a corrected original only from the same page", () => {
  const clock = new Date("2026-06-01T00:00:00Z");
  const page = [
    { id: "v1", asOf: "2026-03-30T00:00:00Z", parentSnapshotId: null },
    { id: "v2", asOf: "2026-04-02T00:00:00Z", parentSnapshotId: "v1" },
    { id: "v3", asOf: "2026-07-01T00:00:00Z", parentSnapshotId: "v0-on-another-page" },
  ];
  const rows = snapshotAvailability(page, "2026-03-31", clock);
  assert.deepEqual(rows.map(row => [row.id, row.timing]), [["v1", "available"], ["v2", "after_valuation_date"], ["v3", "after_device_clock"]]);
  assert.deepEqual(rows[0].correctedBy, [{ id: "v2", asOf: "2026-04-02T00:00:00Z" }]);
  assert.deepEqual(rows[1].correctedBy, []);
  assert.equal(rows[1].corrects, "v1");
  // The parent of v3 is not on this page: nothing is claimed about it, and no row is invented for it.
  assert.equal(rows.length, 3);
  assert.equal(rows.some(row => row.id === "v0-on-another-page"), false);
  assert.deepEqual(snapshotAvailability(page.slice(0, 1), "2026-03-31", clock)[0].correctedBy, []);
  // Without a date only the clock hint remains.
  assert.deepEqual(snapshotAvailability(page, null, clock).map(row => row.timing), ["available", "available", "after_device_clock"]);

  assert.match(snapshotTimingWords("available", "2026-03-31"), /^Available by 2026-03-31/);
  assert.match(snapshotTimingWords("after_valuation_date", "2026-03-31"), /^Not yet available on 2026-03-31/);
  assert.match(snapshotTimingWords("after_device_clock", "2026-03-31"), /later than this device’s clock\. The owner service decides/);
  assert.match(snapshotTimingWords("available", null), /^No valuation date entered/);
});

test("has plain wording for every refusal this page can receive from the run route and the execution read", () => {
  // Copied from platform/apps/api/src/project-model-routes.ts, POST /v1/projects/:projectId/model-registry/:versionId/runs
  // (lines 130-155 at aeb99b4a0): 413 body limit, 503 runtime and integrity, 404, 400, 403 and the 409 list.
  const runRoute = {
    413: ["valuation_request_too_large"],
    503: ["valuation_runtime_unavailable", "valuation_integrity_unavailable"],
    404: ["not_found"],
    400: ["invalid_valuation_request"],
    403: ["dataset_use_denied"],
    409: ["idempotency_conflict", "dataset_input_mismatch", "dataset_after_valuation_date", "valuation_activation_unavailable",
      "valuation_version_unsupported", "valuation_version_binding_mismatch", "valuation_model_revision_changed"],
  };
  // Also in the route's 409 list, but thrown only when a scenarioId is sent (apps/api/src/valuation-runs.ts:101-108).
  // This page's request body has none, so they keep the general wording, which prints the code.
  const scenarioOnly = ["valuation_scenario_binding_unavailable", "valuation_scenario_input_mismatch"];
  // Copied from valuationAvailability in platform/apps/api/src/valuation-runs.ts (lines 129-138): a blocked execution read.
  const blockedExecution = ["valuation_version_unsupported", "valuation_runtime_unavailable", "valuation_version_binding_mismatch",
    "valuation_activation_unavailable", "model_version_suspended", "model_use_not_current"];
  for (const code of [...Object.values(runRoute).flat(), ...blockedExecution]) {
    assert.ok(DATASET_RUN_MESSAGES[code], code);
    assert.doesNotMatch(datasetRunMessage(code), /refused this request \(/, code);
    assert.ok(!datasetRunMessage(code).includes(code), `${code} is worded, not printed`);
  }
  for (const code of [...scenarioOnly, "a_code_added_later"]) {
    assert.equal(datasetRunMessage(code), `The owner service refused this request (${code}).`);
  }
  // The execution reasons are the registry page's own sentences, not a second version.
  for (const reason of blockedExecution) {
    assert.equal(datasetRunMessage(reason), executionSummary({ status: "blocked", reason }).detail);
  }
  assert.match(datasetRunMessage("idempotency_conflict"), /Sending the same text again will not help/);
  assert.match(datasetRunMessage("valuation_integrity_unavailable"), /Retrying will not repair this; ask the service’s operator/);
  assert.match(datasetRunMessage("valuation_request_too_large"), /Retrying the same input will not help/);
  assert.match(datasetRunMessage("dataset_use_denied"), /as-of time is later than the service’s clock/);
});

test("words a failed question as a failed read, never as a run or a submission", () => {
  for (const kind of ["signed_out", "denied", "not_found", "unavailable", "malformed", "invalid_identity"]) {
    const words = askFailureWords(kind);
    assert.match(words, / No answer was read\.$/, kind);
    assert.doesNotMatch(words, /^(Yes|No)\b|run|submi/i, kind);
  }
  assert.match(askFailureWords("invalid_identity"), /\(invalid_identity\)/);
  // The run refusal names every cause the service folds into the one code.
  for (const cause of ["no current policy", "quality checks are not accepted", "stay with the participant", "later than the service’s clock"]) {
    assert.ok(datasetRunMessage("dataset_use_denied").includes(cause), cause);
  }
});
