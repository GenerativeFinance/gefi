import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Repository } from "../src/index.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";

const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const runwaySource = readFileSync(fileURLToPath(new URL("../../../services/quant-engine/gefi_quant/runway.py", import.meta.url)));

/** The runway producer identity on this checkout: `gefi_quant.runway.plan_runway`. */
export const runwayEngine = { id: "runway-1-0-0", sha256: hash(runwaySource), bytes: runwaySource.byteLength, mediaType: "application/x-python" };

/** GF-M38's pre-registered criteria (protocol v1, study runway-2026-12-04). */
export const runwayCriteria = [
  ["reference-check-agreement", "checks", 24, "All 24 hand-reference checks agree"],
  ["balance-continuity-residual-max", "usd_minor", 0, "Closing balance equals next opening balance"],
  ["cash-conservation-residual-max", "usd_minor", 0, "Opening plus flows equals closing"],
  ["hiring-proration-residual-max", "usd_minor", 0, "Hiring cost proration matches the reference"],
  ["crossing-logic-violation-count", "crossings", 0, "Threshold crossings follow the stated rule"],
  ["reexecution-mismatch-count", "executions", 0, "Re-execution reproduces identical bytes"],
].map(([id, unit, threshold, description]) => ({ id: id as string, metricId: id as string, unit: unit as string, operator: "eq" as const,
  threshold: threshold as number, description: description as string }));

export const RUNWAY_STUDY_SHA256 = "198349abcfb173276c6f00b85cf9b1dd420bede4f645f80b9e1cd4b1555ef1b4";

type Producer = { sourceRevision: string; environmentDigest: string };

/**
 * Admit one runway model version with GF-M38-shaped evidence: a manifest bound to the runway
 * producer and this registry version, an attempt, the report receipt, the frozen plan and a result.
 */
export async function admitRunwayVersion(repository: Repository, principal: { organizationId: string; subject: string },
  projectId: string, producer: Producer, options: { versionId: string; tag: string; planVersion: string }) {
  const scope = { tenantId: principal.organizationId, projectId };
  const parameters = { study: "runway-2026-12-04", studyInputSha256: RUNWAY_STUDY_SHA256, cases: 7, registryVersion: options.versionId };
  const manifest = await buildManifest({
    schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "model-startup-runway-tracker", modelVersionId: options.versionId,
    sourceRevision: producer.sourceRevision, sourceDigest: runwayEngine.sha256, environmentDigest: producer.environmentDigest,
    engine: runwayEngine, datasets: [], transforms: [], numericalSemanticsId: "GF-M38", parameters, policies: ["d".repeat(64)],
    ceilings: { cpuSeconds: 60, wallSeconds: 60, memoryBytes: 134_217_728, artifactBytes: 4_194_304, gpuCount: 0, spendingMicros: "0" },
    requestedAssurance: "none",
  });
  const values = Object.fromEntries(runwayCriteria.map(criterion => [criterion.id, criterion.threshold]));
  const metrics = runwayCriteria.map(criterion => ({ id: criterion.id, value: values[criterion.id], unit: criterion.unit,
    denominator: null, interval: null }));
  const reports = new Map<string, string>();
  const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true,
    readPermittedArtifact: async (_scope: unknown, artifact: { sha256: string }) => Buffer.from(reports.get(artifact.sha256) ?? "") };
  const runs = createRunManifestRepository(repository, principal, services);
  const evidence = createExperimentEvidenceRepository(repository, principal, services);
  await runs.admit(manifest);
  const criteriaDigest = await evidence.registerPlan({
    schemaVersion: "gefi.domain.v1", id: "GF-M38", version: options.planVersion, scope, manifestId: manifest.manifestId,
    requiredArtifactRoles: ["gfm-experiment-report"], requiredSuite: false, criteria: runwayCriteria,
  });

  const run = `${options.versionId}-gfm38`;
  async function attempt(id: string, parentAttemptId: string | null, observed: typeof metrics) {
    const stamp = new Date().toISOString();
    await runs.attempt({ id, runId: run, manifestId: manifest.manifestId, parentAttemptId, createdAt: stamp });
    const report = canonical({ experimentId: "GF-M38", protocolVersion: "v1", studyInputSha256: RUNWAY_STUDY_SHA256, attemptId: id, metrics: observed });
    reports.set(hash(report), report);
    const receipt = await runs.recordOutput({
      id: `${id}-report`, scope, modelVersionId: options.versionId, runId: run, attemptId: id, manifestId: manifest.manifestId,
      artifact: { id: `${id}-report`, sha256: hash(report), bytes: Buffer.byteLength(report), mediaType: "application/json" }, createdAt: stamp,
    });
    const passed = runwayCriteria.every(criterion => observed.find(metric => metric.id === criterion.id)!.value === criterion.threshold);
    return evidence.ingest({
      schemaVersion: "gefi.domain.v1", id: `${id}-result`, experimentId: "GF-M38", experimentVersion: options.planVersion, scope,
      wire: { schemaVersion: "gefi.contracts.v1", runId: run, status: passed ? "passed" : "failed", sourceRevision: producer.sourceRevision },
      attemptId: id, parentAttemptId, manifestId: manifest.manifestId, criteriaDigest, environmentDigest: producer.environmentDigest,
      dataVersions: [], configurationDigest: await digest("configuration", parameters), metrics: observed,
      artifacts: [{ role: "gfm-experiment-report", receiptId: receipt.id }], suite: null, processExitCode: passed ? 0 : 1,
      startedAt: stamp, completedAt: stamp,
      states: { computation: passed ? "passed" : "failed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["GF-M38 reference experiment on the public runway study; not an empirical forecast evaluation."],
    });
  }
  const result = await attempt(`${options.versionId}-attempt-1`, null, metrics);
  const versions = createRegistryModelVersions(repository, principal, {
    resolveGrants: resolveProjectGrants,
    resolveDefinition: id => ({
      schemaVersion: "gefi.domain.v1", id, experimentId: "GF-M38", sourceId: id, slug: "runway", name: "Runway", family: "cash",
      purpose: "Runway", permittedUse: ["fixture"], availability: "planned", capabilities: [], inputSchema: {}, outputSchema: {},
      evaluationRequirements: ["GF-M38"], initialExperimentStatus: "not_run",
    }),
    approveImplementation: () => false,
  });
  await versions.append(scope, {
    schemaVersion: "gefi.domain.v1", id: options.versionId, definitionId: "model-startup-runway-tracker", version: options.tag,
    capabilities: ["deterministic"], engine: runwayEngine,
    configuration: { id: "runway-study", sha256: RUNWAY_STUDY_SHA256, bytes: 0, mediaType: "application/json" },
    environment: { id: "fixture-environment", sha256: producer.environmentDigest, bytes: 0, mediaType: "application/json" },
    acceptedEvidenceIds: [result.id],
  });
  return {
    manifestId: manifest.manifestId, resultId: result.id,
    /** Record a later retry of the same plan, as Session 02's runner would after a re-execution. */
    retry: (observed: Record<string, number>) => attempt(`${options.versionId}-attempt-2`, `${options.versionId}-attempt-1`,
      metrics.map(metric => ({ ...metric, value: observed[metric.id] ?? metric.value }))),
  };
}
