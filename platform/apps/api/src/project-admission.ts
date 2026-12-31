import type { MemoryStore, Repository } from "@gefi/db";
import { digest } from "@gefi/schemas/domain/common";
import { createDatasetRepository, currentDatasetUse, type DatasetServices } from "./dataset-rights.js";
import type { DomainGrants, VerifiedDomainPrincipal } from "./domain-access.js";
import { verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";
import { pinnedCashProducer } from "./cash-producer.js";
import type { CashIdentity, CashRunOptions } from "./cash-runs.js";
import type { Principal } from "./authorization.js";

function activeProject(state: MemoryStore, actor: Pick<Principal, "organizationId">, projectId: string) {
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

/** Current provider rights: an unrevoked, unexpired provider grant for this dataset. */
export const datasetAuthority: DatasetServices = {
  resolveGrants: resolveProjectGrants,
  approveProvider(state, actor, dataset) {
    const now = new Date();
    return state.datasetProviderGrants.some(grant => grant.organizationId === actor.organizationId &&
      grant.userId === actor.userId && grant.projectId === dataset.scope.projectId && grant.providerId === dataset.providerId &&
      activeGrant(grant, now) && activeProject(state, actor, grant.projectId));
  },
};

export function createProvisionedDatasetRepository(repository: Repository, principal: VerifiedDomainPrincipal, now?: () => Date,
  sources?: DatasetServices["sources"]) {
  return createDatasetRepository(repository, principal, { ...datasetAuthority, now, sources });
}

type CashTerms = Pick<MemoryStore["cashPolicies"][number], "currency" | "minorDigits" | "snapshotIds">;

/** The terms a policy had before a second person replaced its files (#1536), newest first. A result made under them stays readable while
 * its own files are still permitted. Ending the policy closes that history: what is approved afterwards starts a new one. */
function replacedTerms(state: MemoryStore, policy: MemoryStore["cashPolicies"][number]): CashTerms[] {
  const terms: CashTerms[] = [], approved = state.cashDataChanges.filter(row => row.kind === "approved" && row.organizationId === policy.organizationId && row.projectId === policy.projectId)
    .flatMap(row => (row.record as { policies: { policyId: string; previous: CashTerms | null }[] }).policies.filter(entry => entry.policyId === policy.id).map(entry => ({ at: row.createdAt.getTime(), previous: entry.previous })))
    .sort((a, b) => b.at - a.at);
  for (const { previous } of approved) { if (!previous) break; terms.push(previous); }
  return terms;
}

/** The policy in force. For a result that names the policy it was made under, that policy instead, if it was only replaced since. */
export async function resolveCashPolicy(state: MemoryStore, actor: Pick<Principal, "organizationId">, identity: CashIdentity, madeUnder?: string) {
  const scope = { tenantId: actor.organizationId, projectId: identity.projectId };
  if (!activeProject(state, actor, scope.projectId)) return;
  const policy = state.cashPolicies.find(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId &&
    row.modelId === identity.modelId && row.scenarioId === identity.scenarioId && row.modelVersion === identity.modelVersion &&
    row.revokedAt === null);
  if (!policy) return;
  const now = new Date();
  const bound = async ({ currency, minorDigits, snapshotIds }: CashTerms) => {
    const datasets = [];
    for (const snapshot of snapshotIds) {
      const decision = currentDatasetUse(state, scope, snapshot, "derived_artifact", "derived_artifact", now);
      if (decision.status !== "permitted") return;
      datasets.push(decision.binding);
    }
    return { currency, minorDigits, datasets, policyDigest: await digest("cash-project-policy", { id: policy.id, identity, currency, minorDigits, datasets }) };
  };
  const current = await bound(policy);
  if (madeUnder === undefined || current && await digest("cash-policy-v1", current) === madeUnder) return current;
  for (const terms of replacedTerms(state, policy)) {
    const earlier = await bound(terms);
    if (earlier && await digest("cash-policy-v1", earlier) === madeUnder) return earlier;
  }
  return current;
}

export async function currentCashManifestPolicy(state: MemoryStore, actor: Pick<Principal, "organizationId">, manifest: RunManifest) {
  const row = state.cashRuns.find(candidate => candidate.manifestId === manifest.manifestId &&
    candidate.organizationId === actor.organizationId && candidate.projectId === manifest.body.scope.projectId);
  if (!row) return true;
  const { modelVersion, policyIdentity } = manifest.body.parameters;
  if (typeof modelVersion !== "number") return false;
  const policy = await resolveCashPolicy(state, actor, {
    projectId: row.projectId, modelId: row.modelId, scenarioId: row.scenarioId, modelVersion,
  }, typeof policyIdentity === "string" ? policyIdentity : undefined);
  return policy !== undefined && await digest("cash-policy-v1", policy) === policyIdentity;
}

/** Whether figures taken from this cash run may still be shown inside its project: the policy it was made under still holds, so its data
 * was not withdrawn, no provider ended its permission, and its model was not recalled. Whether it is approved is another question. */
export async function cashFiguresPermitted(state: MemoryStore, organizationId: string, projectId: string, runId: string) {
  const row = state.cashRuns.find(run => run.id === runId && run.organizationId === organizationId && run.projectId === projectId);
  const manifest = await verifyManifest(state.runManifests.find(entry => entry.organizationId === organizationId && entry.id === row?.manifestId)?.manifest).catch(() => null);
  return manifest !== null && await currentCashManifestPolicy(state, { organizationId }, manifest);
}

export async function cashOptionsFromEnvironment(env: NodeJS.ProcessEnv): Promise<CashRunOptions | undefined> {
  if (env.GEFI_CASH_PYTHON === undefined) return;
  return { producer: await pinnedCashProducer(env.GEFI_CASH_PYTHON),
    resolveGrants: resolveProjectGrants, resolvePolicy: resolveCashPolicy };
}

export type FinancialPermission = "models:read" | "models:write";

/**
 * Shared project check for financial models and everything derived from them (tool changes, version
 * snapshots, exports). Organization membership and role are necessary but never sufficient for a
 * project-owned model: the caller needs a current, unrevoked, unexpired grant on that project with the
 * named permission, read inside the same transaction as the work. `projectId === null` is a legacy
 * organization-level model and keeps role-only access.
 */
export function financialProjectAllowed(state: MemoryStore, actor: Principal, projectId: string | null | undefined, permission: FinancialPermission) {
  if (projectId === null || projectId === undefined) return true;
  const { projectIds, permissions } = resolveProjectGrants(state, actor, projectId);
  return projectIds.includes(projectId) && permissions.includes(permission);
}

/** Owning project of a model, a proposed change (including a model it would create) or an artifact. */
export function financialProjectOf(state: MemoryStore, subject: { modelId: string | null; args?: Record<string, unknown> }) {
  if (subject.modelId) return state.models.find(model => model.id === subject.modelId)?.projectId ?? null;
  return typeof subject.args?.projectId === "string" ? subject.args.projectId : null;
}
