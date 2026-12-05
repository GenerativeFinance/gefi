import type { Repository } from "@gefi/db";
import { Revision } from "@gefi/schemas/domain/common";
import { ExperimentPlan, ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, RunManifest } from "@gefi/schemas/domain/manifests";
import { currentPrincipal } from "../authorization.js";
import { scopedDomainId } from "../domain-access.js";
import { resolveProjectGrants } from "../project-admission.js";
import { projectEvidenceServices } from "../project-evidence-routes.js";
import type { GroundedOptions } from "./service.js";

/** Configure the canonical receipt reader independently of the optional language provider. */
export function groundedOptionsFromEnvironment(env: NodeJS.ProcessEnv, repository: Repository): GroundedOptions | undefined {
  if (env.GEFI_GROUNDED_SOURCE_REVISION === undefined) return;
  if (repository.kind !== "postgres") throw new Error("Grounded evidence requires authenticated PostgreSQL");
  const sourceRevision = Revision.parse(env.GEFI_GROUNDED_SOURCE_REVISION);
  const { approveArtifactRead } = projectEvidenceServices(repository);
  return {
    sourceRevision,
    resolveAdmission(state, actor, projectId) {
      return { subjectId: actor.userId, tenantId: actor.organizationId, ...resolveProjectGrants(state, actor, projectId) };
    },
    async loadSource(state, admission, sourceId) {
      if (!admission.permissions.includes("runs:read") || !admission.permissions.includes("evidence:read")) return;
      const output = state.runOutputs.find(row => row.organizationId === admission.tenantId &&
        admission.projectIds.includes(row.projectId) && row.id === scopedDomainId(row.projectId, sourceId));
      const subject = state.users.find(row => row.id === admission.subjectId && !row.disabledAt)?.identitySubject;
      if (!output || !subject) return;
      const actor = currentPrincipal(state, subject, admission.tenantId);
      if (actor.userId !== admission.subjectId) return;
      const receipt = OutputReceipt.parse(output.receipt);
      const manifest = RunManifest.parse(state.runManifests.find(row => row.id === output.manifestId &&
        row.organizationId === admission.tenantId && row.projectId === output.projectId)?.manifest);
      const scope = manifest.body.scope;
      if (scope.tenantId !== admission.tenantId || scope.projectId !== output.projectId ||
          await approveArtifactRead?.(state, actor, manifest, receipt) !== true) return;
      const evidence = state.experimentResults.find(row => row.projectId === scope.projectId &&
        row.organizationId === scope.tenantId && row.attemptId === output.attemptId && row.manifestId === output.manifestId);
      if (!evidence) return;
      if (state.experimentResults.some(row => row.projectId === scope.projectId && row.organizationId === scope.tenantId &&
          row.planId === evidence.planId && (row.createdAt > evidence.createdAt ||
          (row.createdAt.getTime() === evidence.createdAt.getTime() && row.id > evidence.id)))) return;
      const result = ExperimentResult.parse(evidence.result);
      const plan = ExperimentPlan.parse(state.experimentPlans.find(row => row.id === evidence.planId &&
        row.organizationId === scope.tenantId && row.projectId === scope.projectId)?.plan);
      const stored = state.artifacts.find(row => row.id === receipt.artifact.id && row.organizationId === scope.tenantId &&
        row.sha256 === receipt.artifact.sha256 && row.mediaType === receipt.artifact.mediaType);
      if (!stored || !state.models.some(model => model.id === stored.modelId && model.organizationId === scope.tenantId &&
          model.projectId === scope.projectId)) return;
      const attempts = [];
      let id: string | null = receipt.attemptId;
      while (id && attempts.length < 32) {
        const row = state.runAttempts.find(row => row.id === scopedDomainId(scope.projectId, id!) &&
          row.organizationId === scope.tenantId && row.projectId === scope.projectId && row.manifestId === manifest.manifestId);
        if (!row) return;
        const attempt = Attempt.parse(row.attempt);
        attempts.unshift(attempt);
        id = attempt.parentAttemptId;
      }
      if (id) return;
      return { sourceId, receipt, manifest, attempts, result, plan, bytes: Buffer.from(stored.content) };
    },
  };
}
