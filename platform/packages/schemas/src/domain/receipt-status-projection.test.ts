import { expect, it } from "vitest";
import catalogue from "./catalogue.v1.json";
import { CONTRACT_VERSION } from "../service-contracts";
import { bytesDigest, digest } from "./common";
import { EvidenceRepository, type ExperimentResult } from "./evidence";
import { admission, artifact, createdAt, manifestBody } from "./fixtures";
import { buildManifest, ManifestRepository } from "./manifests";
import { NUMERICAL_CONFORMANCE_SCOPE, numericalConformanceId } from "./numerical-evidence";
import { projectNumericalReceiptStatus } from "./receipt-status-projection";

async function accepted() {
  const context = { ...admission, permissions: [...admission.permissions, "evidence:publish"] };
  const runs = new ManifestRepository();
  const body = { ...manifestBody, modelDefinitionId: catalogue[37].id, modelVersionId: "cash-component",
    parameters: { scope: NUMERICAL_CONFORMANCE_SCOPE } };
  const manifest = await runs.admit(context, await buildManifest(body));
  const id = numericalConformanceId(body.modelVersionId);
  const evidence = new EvidenceRepository(runs);
  const criteriaDigest = await evidence.registerPlan(context, {
    schemaVersion: body.schemaVersion, id, version: "v1", scope: body.scope, manifestId: manifest.manifestId,
    criteria: [{ id: "exact-cases", metricId: "cases", unit: "cases", operator: "eq", threshold: 1, description: "Match the exact synthetic case" }],
    requiredArtifactRoles: ["metrics"], requiredSuite: false,
  });
  const first = runs.attempt(context, { id: "failed-attempt", manifestId: manifest.manifestId, runId: id, parentAttemptId: null, createdAt });
  const next = runs.attempt(context, { ...first, id: "retry-attempt", parentAttemptId: first.id });
  const bytes = new TextEncoder().encode("private-payload-fixture");
  const receipt = await runs.recordOutput(context, { id: "receipt-1", scope: body.scope, runId: id, attemptId: first.id,
    manifestId: manifest.manifestId, modelVersionId: body.modelVersionId, artifact: { ...artifact, bytes: bytes.length, sha256: await bytesDigest(bytes) }, createdAt }, bytes);
  const result: ExperimentResult = {
    schemaVersion: body.schemaVersion, id: "reported-failure", experimentId: id, experimentVersion: "v1", scope: body.scope,
    wire: { schemaVersion: CONTRACT_VERSION, runId: id, sourceRevision: body.sourceRevision, status: "failed" },
    attemptId: first.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: body.environmentDigest, dataVersions: [],
    configurationDigest: await digest("configuration", body.parameters), criteriaDigest,
    metrics: [{ id: "cases", unit: "cases", value: 0, denominator: 1, interval: null }],
    artifacts: [{ role: "metrics", receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt: createdAt, completedAt: createdAt,
    states: { computation: "failed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Controlled reference result."],
  };
  await evidence.ingest(context, result);
  await evidence.ingest(context, { ...result, id: "reported-retry", attemptId: next.id, parentAttemptId: first.id,
    wire: { ...result.wire, status: "inconclusive" }, states: { ...result.states, computation: "inconclusive" },
    artifacts: [], metrics: [{ ...result.metrics[0], value: null }] });
  return { context, evidence, runs, catalogue, sourceRevision: body.sourceRevision,
    resultIds: [result.id, "reported-retry"], publicationPolicy: () => true };
}

it("preserves failed and inconclusive attempts with safe immutable metadata", async () => {
  const projection = projectNumericalReceiptStatus(await accepted());
  expect(projection.models).toHaveLength(92);
  expect(projection.studies.map(study => study.status)).toEqual(["failed", "inconclusive"]);
  expect(projection.studies[0].evidenceArtifacts[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(projection.studies[1].parentAttemptId).toBe(projection.studies[0].attemptId);
  const definition = projection.models.find(model => model.experimentId === "GF-M38");
  expect(definition?.catalogueExperimentStatus).toBe("not_run");
  expect(definition?.execution.status).toBe("not_assessed");
  expect(definition?.unavailableCapabilities).toContainEqual({ capability: "genuine_proof", reason: "model_not_implemented" });
  const json = JSON.stringify(projection);
  expect(json).not.toContain("tenant-a");
  expect(json).not.toContain("private-payload-fixture");
});

it("fails closed for denied publication, mismatched source, and duplicate results", async () => {
  const input = await accepted();
  expect(() => projectNumericalReceiptStatus({ ...input, publicationPolicy: () => false })).toThrow("publication_policy_denied");
  expect(() => projectNumericalReceiptStatus({ ...input, sourceRevision: "b".repeat(40) })).toThrow("projection_source_mismatch");
  expect(() => projectNumericalReceiptStatus({ ...input, resultIds: [input.resultIds[0], input.resultIds[0]] })).toThrow("duplicate_projection_result");
});
