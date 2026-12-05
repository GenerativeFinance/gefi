import type { MemoryStore, Repository } from "@gefi/db";
import { digest } from "@gefi/schemas/domain/common";
import { createDatasetRepository, currentDatasetUse, type DatasetServices } from "./dataset-rights.js";
import type { DomainGrants, VerifiedDomainPrincipal } from "./domain-access.js";
import type { RunManifest } from "@gefi/schemas/domain/manifests";
import { pinnedCashProducer } from "./cash-producer.js";
import type { CashIdentity, CashRunOptions } from "./cash-runs.js";
import type { Principal } from "./authorization.js";

function activeProject(state: MemoryStore, actor: Principal, projectId: string) {
  return state.domainProjects.some(project => project.organizationId === actor.organizationId &&
    project.id === projectId && project.archivedAt === null);
}

const activeGrant = (grant: { revokedAt: Date | null; expiresAt: Date | null }, now: Date) =>
  grant.revokedAt === null && (grant.expiresAt === null || grant.expiresAt > now);

function currentProjectGrants(state: MemoryStore, actor: Principal, projectId?: string) {
  const now = new Date();
  return state.projectGrants.filter(grant => grant.organizationId === actor.organizationId && grant.userId === actor.userId &&
    (projectId === undefined || grant.projectId === projectId) && activeGrant(grant, now) && activeProject(state, actor, grant.projectId));
}

export function discoverProjectIds(state: MemoryStore, actor: Principal): string[] {
  return currentProjectGrants(state, actor)
    .filter(grant => grant.permissions.length > 0)
    .map(grant => grant.projectId)
    .sort();
}

/** The shared Admission format applies each permission to every returned project. */
export const resolveProjectGrants: DomainGrants = (state, actor, projectId) => {
  const rows = currentProjectGrants(state, actor, projectId);
  return {
    projectIds: rows.map(row => row.projectId),
    permissions: (rows[0]?.permissions ?? []).filter(permission => rows.every(row => row.permissions.includes(permission))),
  };
};

const datasetAuthority: DatasetServices = {
  resolveGrants: resolveProjectGrants,
  approveProvider(state, actor, dataset) {
    const now = new Date();
    return state.datasetProviderGrants.some(grant => grant.organizationId === actor.organizationId &&
      grant.userId === actor.userId && grant.projectId === dataset.scope.projectId && grant.providerId === dataset.providerId &&
      activeGrant(grant, now) && activeProject(state, actor, grant.projectId));
  },
};

export function createProvisionedDatasetRepository(repository: Repository, principal: VerifiedDomainPrincipal, now?: () => Date) {
  return createDatasetRepository(repository, principal, { ...datasetAuthority, now });
}

async function resolveCashPolicy(state: MemoryStore, actor: Principal, identity: CashIdentity) {
  const scope = { tenantId: actor.organizationId, projectId: identity.projectId };
  if (!activeProject(state, actor, scope.projectId)) return;
  const policy = state.cashPolicies.find(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId &&
    row.modelId === identity.modelId && row.scenarioId === identity.scenarioId && row.modelVersion === identity.modelVersion &&
    row.revokedAt === null);
  if (!policy) return;
  const now = new Date();
  const datasets = [];
  for (const snapshot of policy.snapshotIds) {
    const decision = await currentDatasetUse(state, scope, snapshot, "derived_artifact", "derived_artifact", now);
    if (decision.status !== "permitted") return;
    datasets.push(decision.binding);
  }
  const { id, currency, minorDigits } = policy;
  return { currency, minorDigits, datasets, policyDigest: await digest("cash-project-policy", { id, identity, currency, minorDigits, datasets }) };
}

export async function currentCashManifestPolicy(state: MemoryStore, actor: Principal, manifest: RunManifest) {
  const row = state.cashRuns.find(candidate => candidate.manifestId === manifest.manifestId &&
    candidate.organizationId === actor.organizationId && candidate.projectId === manifest.body.scope.projectId);
  if (!row) return true;
  const { modelVersion, policyIdentity } = manifest.body.parameters;
  if (typeof modelVersion !== "number") return false;
  const policy = await resolveCashPolicy(state, actor, {
    projectId: row.projectId, modelId: row.modelId, scenarioId: row.scenarioId, modelVersion,
  });
  return policy !== undefined && await digest("cash-policy-v1", policy) === policyIdentity;
}

export async function cashOptionsFromEnvironment(env: NodeJS.ProcessEnv): Promise<CashRunOptions | undefined> {
  if (env.GEFI_CASH_PYTHON === undefined) return;
  return { producer: await pinnedCashProducer(env.GEFI_CASH_PYTHON),
    resolveGrants: resolveProjectGrants, resolvePolicy: resolveCashPolicy };
}
