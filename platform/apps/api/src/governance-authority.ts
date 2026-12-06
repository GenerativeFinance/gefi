import { canonical, Digest, Id, Scope } from "@gefi/schemas/domain/common";
import { RunManifest } from "@gefi/schemas/domain/manifests";
import { createHash } from "node:crypto";
import { z } from "zod";
import { matchesCurrentDatasetBindings } from "./dataset-rights.js";
import type { GovernanceEvidenceServices } from "./governance-evidence.js";
import { resolveProjectGrants } from "./project-admission.js";

const policy = z.object({
  scope: Scope, modelId: z.uuid(), artifactId: z.uuid(), intendedUse: z.string().trim().min(1).max(256),
  manifestId: Digest, experimentId: Id, experimentVersion: Id, monitoringPolicyDigest: Digest,
  environments: z.array(z.enum(["research", "paper"])).max(2),
}).strict();

export function governanceOptionsFromEnvironment(env: NodeJS.ProcessEnv): GovernanceEvidenceServices | undefined {
  if (env.GEFI_GOVERNANCE_POLICIES === undefined) return;
  const policies = z.array(policy).min(1).max(256).parse(JSON.parse(env.GEFI_GOVERNANCE_POLICIES));
  const keys = new Set(policies.map(row => canonical([row.scope.tenantId, row.modelId, row.artifactId, row.intendedUse])));
  if (keys.size !== policies.length) throw new Error("duplicate_governance_policy_subject");

  return {
    currentPolicy(state, actor, subject) {
      const rule = policies.find(row => row.scope.tenantId === actor.organizationId && row.modelId === subject.modelId &&
        row.artifactId === subject.artifactId && row.intendedUse === subject.intendedUse);
      if (!rule || actor.role === "support") return;
      if (!state.models.some(model => model.id === rule.modelId && model.organizationId === rule.scope.tenantId &&
        model.projectId === rule.scope.projectId)) return;
      const grants = resolveProjectGrants(state, actor, rule.scope.projectId);
      if (!grants.projectIds.includes(rule.scope.projectId) ||
        !["models:read", "evidence:read"].every(permission => grants.permissions.includes(permission))) return;
      const record = state.runManifests.find(row => row.id === rule.manifestId && row.organizationId === actor.organizationId &&
        row.projectId === rule.scope.projectId);
      if (!record) return;
      const { body } = RunManifest.parse(record.manifest);
      if (!matchesCurrentDatasetBindings(state, rule.scope, body.datasets, "evaluation", "aggregate_metrics", new Date())) return;
      return { scope: rule.scope, manifestId: rule.manifestId, experimentId: rule.experimentId,
        experimentVersion: rule.experimentVersion, monitoringPolicyDigest: rule.monitoringPolicyDigest,
        environments: rule.environments, datasets: body.datasets,
        policyDigest: createHash("sha256").update("gefi/governance/configured-policy/v1\0" + canonical(rule)).digest("hex") };
    },
  };
}
