import { createHash, randomUUID } from "node:crypto";
import type { Repository } from "../src/index.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { CashFlowArtifactV1 } from "../../schemas/src/financial-cash-v1.js";
import type { CashProducer } from "../../../apps/api/src/cash-producer.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";

const hash = (bytes: string) => createHash("sha256").update(bytes).digest("hex");

/**
 * Register the exact cash component for one model version in one project: real pinned-producer conformance evidence
 * and the registry version `<modelId>-v<version>` bound to that version's current snapshot, as the operator does for
 * the suite's primary model. The cash policy row is provisioned separately by the caller.
 */
export async function admitCashComponentVersion(repository: Repository, principal: { organizationId: string; subject: string },
  producer: CashProducer, target: { projectId: string; modelId: string; modelVersion: number; sample: CashFlowArtifactV1["input"] }) {
  const scope = { tenantId: principal.organizationId, projectId: target.projectId };
  const snapshot = await repository.transaction(principal.organizationId, async state => {
    const version = state.modelVersions.find(row => row.modelId === target.modelId && row.version === target.modelVersion)!;
    return state.artifacts.find(row => row.modelId === target.modelId && row.kind === "version_snapshot" &&
      version.artifactUri === `/v1/artifacts/${row.id}`)!;
  });
  const modelVersionId = `${target.modelId}-v${target.modelVersion}`;
  const engine = { id: "cashflow-1-0-0", sha256: producer.engineDigest, bytes: producer.engineBytes, mediaType: "application/x-python" };
  const parameters = { fixture: "cash-component-conformance", modelVersion: target.modelVersion };
  const stamp = new Date().toISOString();
  const manifest = await buildManifest({
    schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "model-startup-runway-tracker", modelVersionId,
    sourceRevision: producer.sourceRevision, sourceDigest: producer.engineDigest, environmentDigest: producer.environmentDigest,
    engine, datasets: [], transforms: [], numericalSemanticsId: "cashflow-1-0-0", parameters, policies: ["d".repeat(64)],
    ceilings: { cpuSeconds: 10, wallSeconds: 10, memoryBytes: 134_217_728, artifactBytes: 4_194_304, gpuCount: 0, spendingMicros: "0" },
    requestedAssurance: "none",
  });
  const attempt = { id: `${modelVersionId}-conformance-attempt`, runId: `${modelVersionId}-conformance`, manifestId: manifest.manifestId,
    parentAttemptId: null, createdAt: stamp };
  const produced = await producer.produce(target.sample, { scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
    sourceRevision: producer.sourceRevision, engineDigest: producer.engineDigest, environmentDigest: producer.environmentDigest });
  if (!("artifact" in produced)) throw new Error("conformance_producer_failed");
  const output = canonical(CashFlowArtifactV1.parse(produced.artifact));
  const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => Buffer.from(output) };
  const runs = createRunManifestRepository(repository, principal, services);
  await runs.admit(manifest);
  await runs.attempt(attempt);
  const receipt = await runs.recordOutput({ id: `${modelVersionId}-conformance-receipt`, scope, modelVersionId, runId: attempt.runId,
    attemptId: attempt.id, manifestId: manifest.manifestId, createdAt: stamp,
    artifact: { id: randomUUID(), sha256: hash(output), bytes: Buffer.byteLength(output), mediaType: "application/json" } });
  const evidence = createExperimentEvidenceRepository(repository, principal, services);
  const experimentId = `${modelVersionId}-conformance`;
  const criteriaDigest = await evidence.registerPlan({ schemaVersion: "gefi.domain.v1", id: experimentId, version: "cashflow-v1", scope,
    manifestId: manifest.manifestId, requiredArtifactRoles: ["cash_result"], requiredSuite: false,
    criteria: [{ id: "valid", metricId: "valid", unit: "boolean", operator: "eq", threshold: 1, description: "Typed output matched" }] });
  const observed = await evidence.ingest({ schemaVersion: "gefi.domain.v1", id: `${modelVersionId}-conformance-evidence`, experimentId,
    experimentVersion: "cashflow-v1", scope, wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed",
      sourceRevision: producer.sourceRevision }, attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, criteriaDigest,
    environmentDigest: producer.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", parameters),
    metrics: [{ id: "valid", value: 1, unit: "boolean", denominator: null, interval: null }],
    artifacts: [{ role: "cash_result", receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt: stamp, completedAt: stamp,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Cash producer conformance on public fixture inputs"] });
  await createRegistryModelVersions(repository, principal, {
    resolveGrants: resolveProjectGrants,
    resolveDefinition: id => ({ schemaVersion: "gefi.domain.v1", id, experimentId: "GF-M01", sourceId: id, slug: "cash-fixture",
      name: "Cash fixture", family: "cash", purpose: "Component conformance", permittedUse: ["fixture"], availability: "planned",
      capabilities: [], inputSchema: {}, outputSchema: {}, evaluationRequirements: ["fixture"], initialExperimentStatus: "not_run" }),
    approveSource: (_scope, _version, source) => source.sourceRevision === producer.sourceRevision,
    approveImplementation: () => false,
  }).append(scope, {
    schemaVersion: "gefi.domain.v1", id: modelVersionId, definitionId: "model-startup-runway-tracker", version: `cash-${target.modelId.slice(0, 8)}-${target.modelVersion}`,
    capabilities: ["deterministic"], engine,
    configuration: { id: snapshot.id, sha256: snapshot.sha256, bytes: Buffer.byteLength(snapshot.content), mediaType: snapshot.mediaType },
    environment: { id: "fixture-environment", sha256: producer.environmentDigest, bytes: 0, mediaType: "application/json" },
    acceptedEvidenceIds: [observed.id],
  });
  return { modelVersionId, snapshot: { id: snapshot.id, sha256: snapshot.sha256 } };
}
