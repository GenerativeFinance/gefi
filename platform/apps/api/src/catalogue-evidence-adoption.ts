import type { Repository } from "@gefi/db";
import { bytesDigest, canonical, digest, DOMAIN_VERSION, type Scope } from "@gefi/schemas/domain/common";
import { Criterion, Metric } from "@gefi/schemas/domain/evidence";
import { buildManifest, verifyManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import { createExperimentEvidenceRepository } from "./experiment-evidence.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";

/** The artifact role and manifest scope of GF-M catalogue admission (ci/gfm-experiment-admission.mts). */
export const CATALOGUE_REPORT_ROLE = "gfm-experiment-report";
const CATALOGUE_SCOPE = "registered_catalogue_experiment";

/** The financial tier's publication of one admitted result (`EvidenceRepository.export`): no private bytes. */
const AdmittedExport = z.object({
  schemaVersion: z.literal(DOMAIN_VERSION), experimentId: z.string(), experimentVersion: z.string(), attemptId: z.string(),
  status: z.enum(["passed", "failed", "inconclusive"]), sourceRevision: z.string(), manifestId: z.string(), parentAttemptId: z.null(),
  environmentDigest: z.string(), dataVersions: z.array(z.string()).length(0), configurationDigest: z.string(),
  criteria: z.array(Criterion).min(1), metrics: z.array(Metric), limitations: z.array(z.string()),
  states: z.object({ computation: z.string(), proof: z.string(), privacy: z.string(), review: z.string() }).strict(),
  artifacts: z.array(z.object({ role: z.literal(CATALOGUE_REPORT_ROLE), sha256: z.string() }).strict()).length(1),
}).strict();

/** The fields of the admitted report bytes that must agree with the publication. */
const AdmittedReport = z.object({
  experimentId: z.string(), experimentVersion: z.string(), modelDefinitionId: z.string(), status: z.string(), metrics: z.array(Metric),
}).passthrough();

export type AdmittedCatalogueEvidence = {
  /** The admitted run manifest, as the financial tier's summary publishes it. */
  manifest: unknown;
  /** The admitted result's publication (`gfmExperiments[].evidence`). */
  result: unknown;
  /** The exact report bytes the tier admitted (`gfm-experiment-<id>.json`). */
  report: Uint8Array;
  /** The producer module bytes the manifest's engine must identify, read from the checkout being bound. */
  producer: Uint8Array;
};

function reject(reason: string): never {
  throw new Error(`catalogue_evidence_rejected:${reason}`);
}

/**
 * Operator adoption of one financial-tier GF-M result into a project, so that a project activation can consume it.
 *
 * Nothing is recomputed or relaxed. The tier's manifest must verify. The report bytes must match the published artifact
 * digest, result, status and metrics. The manifest engine must be exactly the producer bytes supplied. The configuration
 * digest must cover the manifest parameters. Only the scope changes: the same manifest body, plan criteria, attempt,
 * report receipt and result are admitted again in `scope` through the PostgreSQL repositories, which apply every
 * project, permission and binding check of an ordinary admission. The adopted result keeps the tier's environment and
 * source identity. A registry version can only accept it if its id, tag, engine and environment match (see
 * docs/financial/model-capabilities.md).
 */
export async function adoptCatalogueEvidence(
  repository: Repository, principal: VerifiedDomainPrincipal, services: Omit<RunManifestServices, "readPermittedArtifact">,
  scope: Scope, admitted: AdmittedCatalogueEvidence,
) {
  const tier = await verifyManifest(admitted.manifest).catch(() => reject("manifest_unverified"));
  const published = AdmittedExport.safeParse(admitted.result);
  if (!published.success) reject("publication_shape");
  const result = published.data;
  const { body } = tier;
  const parameters = body.parameters as { scope?: unknown; experimentId?: unknown; experimentVersion?: unknown; producer?: { version?: unknown } };
  if (result.manifestId !== tier.manifestId || parameters.scope !== CATALOGUE_SCOPE || parameters.experimentId !== result.experimentId ||
    parameters.experimentVersion !== result.experimentVersion || body.numericalSemanticsId !== result.experimentId) reject("manifest_binding");
  if (typeof parameters.producer?.version !== "string") reject("producer_version_unbound");
  if (result.environmentDigest !== body.environmentDigest || result.sourceRevision !== body.sourceRevision) reject("environment_or_source");
  if (result.configurationDigest !== await digest("configuration", body.parameters)) reject("configuration_digest");
  if (body.engine.sha256 !== await bytesDigest(admitted.producer) || body.engine.bytes !== admitted.producer.length) reject("producer_engine");

  const reportSha256 = await bytesDigest(admitted.report);
  if (result.artifacts[0].sha256 !== reportSha256) reject("report_digest");
  let report: z.infer<typeof AdmittedReport>;
  try {
    report = AdmittedReport.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(admitted.report)));
  } catch {
    return reject("report_shape");
  }
  if (report.experimentId !== result.experimentId || report.experimentVersion !== result.experimentVersion ||
    report.modelDefinitionId !== body.modelDefinitionId || report.status !== result.status ||
    canonical(report.metrics) !== canonical(result.metrics)) reject("report_publication_mismatch");

  const artifact = { id: `gfm-experiment-${result.experimentId}`, sha256: reportSha256, bytes: admitted.report.length, mediaType: "application/json" };
  const permitted = {
    ...services,
    async readPermittedArtifact(_scope: Scope, reference: { sha256: string; bytes: number }, limitBytes: number) {
      if (reference.sha256 !== reportSha256 || reference.bytes !== admitted.report.length || reference.bytes > limitBytes) {
        throw new Error("artifact_digest_or_size_mismatch");
      }
      return admitted.report;
    },
  };
  const runs = createRunManifestRepository(repository, principal, permitted);
  const evidence = createExperimentEvidenceRepository(repository, principal, permitted);
  const manifest = await runs.admit(await buildManifest({ ...body, scope }));
  const criteriaDigest = await evidence.registerPlan({
    schemaVersion: DOMAIN_VERSION, id: result.experimentId, version: result.experimentVersion, scope, manifestId: manifest.manifestId,
    criteria: result.criteria, requiredArtifactRoles: [CATALOGUE_REPORT_ROLE], requiredSuite: false,
  });
  const stamp = new Date().toISOString();
  const runId = result.experimentId;
  await runs.attempt({ id: result.attemptId, runId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: stamp });
  const receipt = await runs.recordOutput({ id: `${result.attemptId}-report`, scope, manifestId: manifest.manifestId, runId,
    attemptId: result.attemptId, modelVersionId: body.modelVersionId, artifact, createdAt: stamp });
  const adopted = await evidence.ingest({
    schemaVersion: DOMAIN_VERSION, id: `${result.attemptId}-result`, experimentId: result.experimentId,
    experimentVersion: result.experimentVersion, scope, wire: { schemaVersion: "gefi.contracts.v1", runId, sourceRevision: result.sourceRevision,
      status: result.status }, attemptId: result.attemptId, parentAttemptId: null, manifestId: manifest.manifestId,
    environmentDigest: result.environmentDigest, dataVersions: [], configurationDigest: result.configurationDigest, criteriaDigest,
    processExitCode: 0, startedAt: stamp, completedAt: stamp, suite: null, metrics: result.metrics,
    artifacts: [{ role: CATALOGUE_REPORT_ROLE, receiptId: receipt.id }],
    states: result.states, limitations: result.limitations,
  });
  return {
    result: adopted, manifest, receipt,
    /** The registry version this evidence can be accepted by: id and tag both name the producer version. */
    version: { id: body.modelVersionId, tag: parameters.producer.version as string, engine: body.engine, environmentDigest: body.environmentDigest,
      source: { sourceRevision: body.sourceRevision, sourceDigest: body.sourceDigest } },
    tier: { manifestId: tier.manifestId, scope: body.scope, reportSha256 },
  };
}
