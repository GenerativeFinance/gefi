import { DOMAIN_VERSION, Revision, immutable, type Admission } from "./common";
import type { EvidenceRepository, ExperimentResult } from "./evidence";
import type { ManifestRepository } from "./manifests";
import { Capability, validateRegistry } from "./models";
import { NUMERICAL_CONFORMANCE_SCOPE } from "./numerical-evidence";

/** Public numerical evidence metadata for the catalogue display. Session 01
 * still authorizes the export and owns operational capabilities and approvals.
 */
export function projectNumericalReceiptStatus(input: {
  catalogue: unknown;
  sourceRevision: string;
  resultIds: readonly string[];
  context: Admission;
  runs: ManifestRepository;
  evidence: EvidenceRepository;
  publicationPolicy: (result: ExperimentResult) => boolean;
}) {
  const sourceRevision = Revision.parse(input.sourceRevision);
  const catalogue = validateRegistry(input.catalogue);
  const definitions = new Map(catalogue.map(model => [model.id, model]));
  if (new Set(input.resultIds).size !== input.resultIds.length) throw new Error("duplicate_projection_result");
  const studies = input.resultIds.map(id => {
    input.evidence.export(input.context, id, input.publicationPolicy);
    const result = input.evidence.get(input.context, id);
    const manifest = input.runs.get(input.context, result.manifestId);
    if (manifest.body.sourceRevision !== sourceRevision || result.wire.sourceRevision !== sourceRevision) throw new Error("projection_source_mismatch");
    if (manifest.body.parameters.scope !== NUMERICAL_CONFORMANCE_SCOPE) throw new Error("projection_scope_mismatch");
    const definition = definitions.get(manifest.body.modelDefinitionId);
    return {
      modelDefinitionId: definition?.id ?? null,
      catalogueExperimentId: definition?.experimentId ?? null,
      componentId: manifest.body.modelVersionId,
      studyId: result.experimentId,
      studyVersion: result.experimentVersion,
      status: result.wire.status,
      attemptId: result.attemptId,
      parentAttemptId: result.parentAttemptId,
      manifestId: result.manifestId,
      criteriaDigest: result.criteriaDigest,
      observedMetrics: result.metrics,
      evidenceArtifacts: result.artifacts.map(({ role, receiptId }) => {
        const receipt = input.runs.receipt(input.context, receiptId);
        return { role, sha256: receipt.artifact.sha256, bytes: receipt.artifact.bytes };
      }),
      computation: result.states.computation,
      proof: result.states.proof,
      privacy: result.states.privacy,
    };
  });
  return immutable({
    schemaVersion: DOMAIN_VERSION,
    projection: "numerical-receipt-status-v1" as const,
    sourceRevision,
    implementationScope: NUMERICAL_CONFORMANCE_SCOPE,
    models: catalogue.map(model => ({
      definitionId: model.id,
      experimentId: model.experimentId,
      catalogueAvailability: model.availability,
      catalogueExperimentStatus: model.initialExperimentStatus,
      declaredCapabilities: model.capabilities,
      unavailableCapabilities: Capability.options.filter(capability => !model.capabilities.includes(capability)).map(capability => ({
        capability, reason: model.availability === "planned" ? "model_not_implemented" as const : "capability_not_declared" as const,
      })),
      execution: { status: "not_assessed" as const, reason: "requires_current_authorized_capability_evidence" as const },
    })),
    studies,
  });
}
