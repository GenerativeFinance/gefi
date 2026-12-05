import { createHash } from "node:crypto";
import { datasetSnapshotRecordsLoaded, loadDatasetSnapshotRecords, type DatasetPolicyRow, type MemoryStore, type Repository } from "@gefi/db";
import { authorize, canonical, Digest, Id, immutable, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { DataPolicy, DataUse, Dataset, evaluateUse, SnapshotBody, type Snapshot } from "@gefi/schemas/domain/datasets";
import type { DatasetBinding } from "@gefi/schemas/domain/manifests";
import type { z } from "zod";
import type { Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";

export type DatasetServices = {
  resolveGrants: DomainGrants;
  /** Provider identity comes from the current verified enrollment. */
  approveProvider(state: MemoryStore, principal: Principal, dataset: Dataset): boolean;
  now?: () => Date;
};

type Use = z.infer<typeof DataUse>;
type Output = DataPolicy["permittedOutputs"][number];
type Binding = z.infer<typeof DatasetBinding>;

function domainDigest(domain: string, value: unknown) {
  return createHash("sha256").update(`gefi/domain/v1/${domain}\0` + canonical(value)).digest("hex");
}

function datasetFor(state: MemoryStore, scope: Scope, id: string) {
  const row = state.datasets.find(candidate => candidate.id === scopedDomainId(scope.projectId, Id.parse(id)) &&
    candidate.organizationId === scope.tenantId);
  if (!row) throw new Error("not_found");
  return Dataset.parse(row.dataset);
}

function currentPolicy(state: MemoryStore, scope: Scope, datasetId: string) {
  const key = scopedDomainId(scope.projectId, datasetId);
  return state.datasetPolicies.reduce<DatasetPolicyRow | undefined>((latest, candidate) =>
    candidate.datasetId === key && candidate.organizationId === scope.tenantId &&
    (!latest || latest.version < candidate.version) ? candidate : latest, undefined);
}

function snapshotFor(state: MemoryStore, scope: Scope, id: string): Snapshot {
  const row = state.datasetSnapshots.find(candidate => candidate.id === scopedDomainId(scope.projectId, Id.parse(id)) &&
    candidate.organizationId === scope.tenantId);
  if (!row) throw new Error("not_found");
  // The digest is verified over the full body; records are loaded only for snapshots an operation verifies.
  if (!datasetSnapshotRecordsLoaded(row)) throw new Error("dataset_snapshot_records_not_loaded");
  const body = SnapshotBody.parse(row.body);
  if (domainDigest("dataset-snapshot", body) !== row.snapshotDigest) throw new Error("dataset_snapshot_integrity_failed");
  return { snapshotDigest: row.snapshotDigest, body };
}

/** Use during an existing tenant transaction to avoid nested repository locks. */
/** Load the records of these snapshots in `scope` into the transaction state, so their digests can be verified. */
export function loadSnapshots(state: MemoryStore, scope: Scope, snapshotIds: readonly string[]) {
  return loadDatasetSnapshotRecords(state, snapshotIds.map(id => scopedDomainId(scope.projectId, Id.parse(id))));
}

export async function currentDatasetUse(state: MemoryStore, scope: Scope, snapshotId: string, use: Use, output: Output, now: Date) {
  await loadSnapshots(state, scope, [snapshotId]);
  const snapshot = snapshotFor(state, scope, snapshotId);
  const dataset = datasetFor(state, scope, snapshot.body.datasetId);
  const current = currentPolicy(state, scope, dataset.id);
  if (!current) return { status: "blocked" as const, reason: "policy_missing" };
  const policy = DataPolicy.parse(current.policy);
  if (domainDigest("data-policy", policy) !== current.policyDigest) throw new Error("dataset_policy_integrity_failed");
  const decision = evaluateUse(policy, use, output, now.toISOString());
  if (decision.status === "blocked") {
    return { status: "blocked" as const, existingArtifactAction: decision.existingArtifactAction,
      reason: "rights_expired_revoked_or_incompatible" };
  }
  if (snapshot.body.quality.some(check => check.status !== "passed")) return { status: "blocked" as const, reason: "quality_not_accepted" };
  if (dataset.storageBoundary === "participant_local" && output === "raw_records") {
    return { status: "blocked" as const, reason: "raw_data_stays_local" };
  }
  return {
    status: "permitted" as const, boundary: dataset.storageBoundary, permittedOutput: output,
    binding: { datasetId: dataset.id, snapshotId, snapshotDigest: snapshot.snapshotDigest, schemaDigest: snapshot.body.schemaDigest,
      policyDigest: current.policyDigest } satisfies Binding,
  };
}

export async function matchesCurrentDatasetBindings(
  state: MemoryStore, scope: Scope, bindings: readonly Binding[], use: Use, output: Output, now: Date,
) {
  for (const binding of bindings) {
    const decision = await currentDatasetUse(state, scope, binding.snapshotId, use, output, now);
    if (decision.status !== "permitted" || canonical(decision.binding) !== canonical(binding)) return false;
  }
  return true;
}

export function createDatasetRepository(repository: Repository, principal: VerifiedDomainPrincipal, services: DatasetServices) {
  if (repository.kind !== "postgres") throw new Error("dataset_storage_required");
  const transaction = createDomainAccess(repository, principal, services.resolveGrants);
  const now = services.now ?? (() => new Date());
  const common = (scope: Scope) => ({ organizationId: principal.organizationId, projectId: scope.projectId, createdAt: now() });
  function assertProvider(state: MemoryStore, access: Admission, actor: Principal, dataset: Dataset) {
    authorize(access, dataset.scope, "datasets:write");
    if (services.approveProvider(state, actor, immutable(dataset)) !== true) throw new Error("dataset_provider_permission_required");
  }

  return {
    register(input: unknown) {
      const dataset = immutable(Dataset.parse(input));
      return transaction(async (state, access, actor) => {
        assertProvider(state, access, actor, dataset);
        const id = scopedDomainId(dataset.scope.projectId, dataset.id);
        if (state.datasets.some(row => row.id === id)) throw new Error("dataset_exists");
        state.datasets.push({ ...common(dataset.scope), id, dataset });
        return dataset;
      }, dataset.scope.projectId);
    },
    get(scope: Scope, id: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        return immutable(datasetFor(state, scope, id));
      }, scope.projectId);
    },
    policy(input: unknown) {
      const policy = immutable(DataPolicy.parse(input));
      return transaction(async (state, access, actor) => {
        const { scope } = policy;
        authorize(access, scope, "datasets:write");
        const dataset = datasetFor(state, scope, policy.datasetId);
        assertProvider(state, access, actor, dataset);
        if (dataset.providerId !== policy.providerId) throw new Error("not_found");
        const previous = currentPolicy(state, scope, dataset.id);
        if (previous && previous.version >= policy.version) throw new Error("policy_version_must_increase");
        const datasetId = scopedDomainId(scope.projectId, dataset.id);
        const policyDigest = domainDigest("data-policy", policy);
        state.datasetPolicies.push({
          ...common(scope), id: `${datasetId}:${policy.version}`, datasetId, version: policy.version, policyDigest, policy,
        });
        return policyDigest;
      }, policy.scope.projectId);
    },
    resolvePolicy(scope: Scope, policyDigest: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        const row = state.datasetPolicies.find(candidate => candidate.projectId === scope.projectId &&
          candidate.policyDigest === Digest.parse(policyDigest));
        if (!row) throw new Error("not_found");
        const policy = DataPolicy.parse(row.policy);
        if (domainDigest("data-policy", policy) !== row.policyDigest) throw new Error("dataset_policy_integrity_failed");
        return immutable(policy);
      }, scope.projectId);
    },
    snapshot(input: unknown) {
      const body = immutable(SnapshotBody.parse(input));
      return transaction(async (state, access, actor) => {
        const { scope } = body;
        authorize(access, scope, "datasets:write");
        const dataset = datasetFor(state, scope, body.datasetId);
        assertProvider(state, access, actor, dataset);
        const policy = currentPolicy(state, scope, dataset.id);
        if (!policy || body.providerId !== dataset.providerId || body.policyDigest !== policy.policyDigest ||
          body.schemaDigest !== domainDigest("data-schema", dataset.fields)) throw new Error("snapshot_binding_mismatch");
        const id = scopedDomainId(scope.projectId, body.id);
        if (state.datasetSnapshots.some(row => row.id === id)) throw new Error("snapshot_exists");
        if (body.parentSnapshotId) {
          await loadSnapshots(state, scope, [body.parentSnapshotId]);
          const parent = snapshotFor(state, scope, body.parentSnapshotId);
          if (parent.body.datasetId !== body.datasetId || Date.parse(parent.body.asOf) >= Date.parse(body.asOf)) {
            throw new Error("invalid_correction_lineage");
          }
        }
        const snapshotDigest = domainDigest("dataset-snapshot", body);
        state.datasetSnapshots.push({ ...common(scope), id, datasetId: scopedDomainId(scope.projectId, body.datasetId),
          policyDigest: body.policyDigest, parentSnapshotId: body.parentSnapshotId && scopedDomainId(scope.projectId, body.parentSnapshotId),
          body, snapshotDigest });
        return immutable({ snapshotDigest, body });
      }, body.scope.projectId);
    },
    resolve(scope: Scope, snapshotId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        await loadSnapshots(state, scope, [snapshotId]);
        return immutable(snapshotFor(state, scope, snapshotId));
      }, scope.projectId);
    },
    admitUse(scope: Scope, snapshotId: string, use: Use, output: Output) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        return immutable(await currentDatasetUse(state, scope, snapshotId, use, output, now()));
      }, scope.projectId);
    },
  };
}
