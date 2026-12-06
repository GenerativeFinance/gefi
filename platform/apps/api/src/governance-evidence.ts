import { createHash } from "node:crypto";
import type { MemoryStore } from "@gefi/db";
import { canonical, Digest, Id, Scope, Status } from "@gefi/schemas/domain/common";
import { evaluate, ExperimentPlan, ExperimentResult } from "@gefi/schemas/domain/evidence";
import { DatasetBinding, OutputReceipt, RunManifest } from "@gefi/schemas/domain/manifests";
import { ModelVersion } from "@gefi/schemas/domain/models";
import { z } from "zod";
import { AccessError, type Principal } from "./authorization.js";
import { scopedDomainId } from "./domain-access.js";
import type { GovernanceAdapter, GovernanceObservation, GovernanceSubject } from "./governance.js";

const Policy = z.object({
  scope: Scope, manifestId: Digest, datasets: z.array(DatasetBinding).max(64), policyDigest: Digest, monitoringPolicyDigest: Digest,
  experimentId: Id, experimentVersion: Id, environments: z.array(z.enum(["research", "paper"])).max(2),
}).strict();

const Proof = z.object({
  status: Status, receiptId: Id.nullable(), workload: z.enum(["full_workload", "numeric_statement_only"]),
}).strict();

export type GovernanceEvidenceServices = {
  /** Resolve the current actor's review/use permissions, scoped evidence selection and dataset rights. */
  currentPolicy(state: MemoryStore, actor: Principal, subject: GovernanceSubject): z.infer<typeof Policy> | undefined;
  /** Optional independently accepted verifier outcome for this exact workload. */
  acceptedProof?(state: MemoryStore, actor: Principal, manifest: RunManifest): z.infer<typeof Proof> | undefined;
};

const empty = (status: GovernanceObservation["proof"]["status"]): GovernanceObservation["proof"] => ({ status, artifactDigest: null });
const domainDigest = (domain: string, value: unknown) => hash(`gefi/domain/v1/${domain}\0` + canonical(value));
const hash = (content: string) => createHash("sha256").update(content).digest("hex");

export function createDurableGovernanceAdapter(services: GovernanceEvidenceServices): GovernanceAdapter {
  return {
    reviewerAuthorized: (state, subject, actor) => services.currentPolicy(state, actor, subject) !== undefined,
    inspect(state, subject, actor) {
      const trusted = services.currentPolicy(state, actor, subject);
      if (!trusted) throw new AccessError(403, "review_use_not_authorized");
      const policy = Policy.parse(trusted);
      const { scope } = policy;
      if (scope.tenantId !== actor.organizationId) throw new AccessError(403, "review_use_not_authorized");
      const blocked = {
        supported: false, manifestDigest: null, datasetDigests: policy.datasets.map(row => row.snapshotDigest),
        policyDigest: policy.policyDigest, monitoringPolicyDigest: policy.monitoringPolicyDigest,
        allowedEnvironments: policy.environments, proof: empty("blocked"), evaluation: empty("blocked"),
      };
      const manifestRow = state.runManifests.find(row => row.id === policy.manifestId &&
        row.projectId === scope.projectId && row.organizationId === scope.tenantId);
      if (!manifestRow) return blocked;
      const manifest = RunManifest.parse(manifestRow.manifest);
      if (domainDigest("manifest", manifest.body) !== manifest.manifestId ||
        canonical(manifest.body.scope) !== canonical(scope) ||
        canonical(manifest.body.datasets) !== canonical(policy.datasets)) return blocked;
      const artifact = state.artifacts.find(row => row.id === subject.artifactId && row.modelId === subject.modelId);
      const registry = state.registryModelVersions.find(row => row.id === scopedDomainId(scope.projectId, manifest.body.modelVersionId));
      if (!artifact || !registry || registry.organizationId !== scope.tenantId) return blocked;
      const version = ModelVersion.parse(registry.body);
      if (version.id !== manifest.body.modelVersionId || version.definitionId !== manifest.body.modelDefinitionId || version.environment.sha256 !== manifest.body.environmentDigest ||
        canonical(version.engine) !== canonical(manifest.body.engine) ||
        manifest.body.parameters.modelId !== subject.modelId || manifest.body.parameters.modelVersion !== artifact.modelVersion) return blocked;

      const outputs = state.runOutputs.filter(row => row.manifestId === manifest.manifestId &&
        row.projectId === scope.projectId && row.organizationId === scope.tenantId);
      const outputFor = (id: string) => {
        const row = outputs.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
        if (!row) return undefined;
        const receipt = OutputReceipt.parse(row.receipt);
        const stored = state.artifacts.find(candidate => candidate.id === receipt.artifact.id &&
          candidate.organizationId === scope.tenantId && candidate.modelId === subject.modelId);
        if (!stored || stored.modelVersion !== artifact.modelVersion || receipt.modelVersionId !== version.id ||
          stored.sha256 !== receipt.artifact.sha256 || hash(stored.content) !== stored.sha256 ||
          Buffer.byteLength(stored.content) !== receipt.artifact.bytes || stored.mediaType !== receipt.artifact.mediaType) return undefined;
        return { row, receipt };
      };
      const subjectOutput = outputs.map(row => OutputReceipt.parse(row.receipt)).find(receipt =>
        receipt.artifact.id === artifact.id && outputFor(receipt.id));
      if (!subjectOutput) return blocked;

      const planId = scopedDomainId(scope.projectId, `${policy.experimentId}:${policy.experimentVersion}`);
      const planRow = state.experimentPlans.find(row => row.id === planId && row.manifestId === manifest.manifestId);
      const resultRow = state.experimentResults.filter(row => row.planId === planId && row.manifestId === manifest.manifestId)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id))[0];
      const result = resultRow && ExperimentResult.parse(resultRow.result);
      let evaluation = empty("not_run");
      if (result && planRow) {
        const plan = ExperimentPlan.parse(planRow.plan);
        const output = result.artifacts.find(reference => reference.receiptId === subjectOutput.id);
        const bound = !!output && result.criteriaDigest === domainDigest("criteria", plan.criteria) &&
          result.configurationDigest === domainDigest("configuration", manifest.body.parameters) &&
          result.environmentDigest === manifest.body.environmentDigest && result.wire.sourceRevision === manifest.body.sourceRevision &&
          canonical(result.dataVersions) === canonical(manifest.body.datasets.map(row => row.snapshotId)) &&
          result.wire.runId === subjectOutput.runId && result.attemptId === subjectOutput.attemptId &&
          plan.requiredArtifactRoles.every(role => result.artifacts.some(reference => reference.role === role)) &&
          result.artifacts.every(reference => outputFor(reference.receiptId)?.row.attemptId === resultRow.attemptId);
        evaluation = result.wire.status === "passed" ?
          bound && result.states.computation === "passed" && evaluate(plan, result.metrics) === "passed"
            ? { status: "passed", artifactDigest: artifact.sha256 } : empty("failed") : empty(result.wire.status);
      }

      const accepted = services.acceptedProof?.(state, actor, manifest);
      let proof = empty("blocked");
      if (accepted) {
        const observed = Proof.parse(accepted);
        if (observed.workload === "full_workload") {
          const output = observed.receiptId ? outputFor(observed.receiptId) : undefined;
          proof = observed.status === "passed" ?
            output && output.receipt.id !== subjectOutput.id && output.receipt.runId === subjectOutput.runId &&
            output.receipt.attemptId === subjectOutput.attemptId
              ? { status: "passed", artifactDigest: output.receipt.artifact.sha256 } : empty("failed") : empty(observed.status);
        }
      }
      return {
        ...blocked, supported: true, manifestDigest: manifest.manifestId, evaluation, proof,
        evidenceIdentity: hash(canonical({
          scope, manifest: manifest.manifestId, version, policy,
          output: subjectOutput, result: result ?? null, proof: accepted ?? null,
        })),
      };
    },
  };
}
