import assert from "node:assert/strict";
import test from "node:test";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";
import { buildManifest } from "@gefi/schemas/domain/manifests";
import worked from "../../../../../docs/financial/examples/valuation-api/GF-M20-response.json" with { type: "json" };
import {
  datasetHistoryLink, prepareDatasetRun, readDatasetRunModels, readRunDatasets, readRunSnapshots,
  readRunSnapshotUse, runSelectionBlock, submitDatasetRun,
} from "./dataset-run-selection.ts";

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
