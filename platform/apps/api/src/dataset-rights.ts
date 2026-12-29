import { createHash } from "node:crypto";
import type { DatasetPolicyRow, MemoryStore, Repository } from "@gefi/db";
import { authorize, canonical, Digest, Id, immutable, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { DataPolicy, DataUse, Dataset, evaluateUse, SnapshotBody, type Snapshot } from "@gefi/schemas/domain/datasets";
import type { DatasetBinding } from "@gefi/schemas/domain/manifests";
import { admitSnapshotSource, type DataSourceEntry } from "@gefi/schemas/domain/data-sources";
import { loadDataSourceRegister } from "./data-source-register.js";
import type { z } from "zod";
import type { Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";

export type DatasetServices = {
  resolveGrants: DomainGrants;
  /** Provider identity comes from the current verified enrollment. */
  approveProvider(state: MemoryStore, principal: Principal, dataset: Dataset): boolean;
  now?: () => Date;
  /** The source-terms register (#1252). Defaults to `platform/data-sources/`; tests pass a test-only register. */
  sources?: ReadonlyMap<string, DataSourceEntry>;
};

let defaultRegister: ReadonlyMap<string, DataSourceEntry> | undefined;
const productionRegister = () => defaultRegister ??= loadDataSourceRegister();

type Use = z.infer<typeof DataUse>;
type Output = DataPolicy["permittedOutputs"][number];
type Binding = z.infer<typeof DatasetBinding>;
const discoveryLimit = 50;

function metadataPage(ids: string[], after?: string) {
  const page = ids.filter(id => after === undefined || id > after).sort().slice(0, discoveryLimit + 1);
  const entries = page.slice(0, discoveryLimit);
  return { entries, next: page.length > discoveryLimit ? page[discoveryLimit - 1] : null };
}

function snapshotMetadata(state: MemoryStore, scope: Scope, { body, snapshotDigest }: Snapshot) {
  const { id, datasetId, schemaDigest, policyDigest, asOf, interval, parentSnapshotId, correctionReason } = body;
  return { id, datasetId, snapshotDigest, schemaDigest, policyDigest, asOf, interval, parentSnapshotId, correctionReason,
    recordCount: body.records.length, quality: body.quality.map(({ checkId, status }) => ({ checkId, status })),
    source: sourceMetadata(snapshotSource(state, scope, id)) };
}

/** API metadata names the source, terms and retrieved-byte digest; the locator and retrieving actor stay operator-side. */
function sourceMetadata(source: ReturnType<typeof snapshotSource>) {
  if (source.status !== "recorded") return source;
  const { status, sourceId, termsVersion, retrieval: { retrievedAt, sha256 } } = source;
  return { status, sourceId, termsVersion, retrievedAt, sha256 };
}

/** The register entry and retrieval a snapshot was admitted under, or "source not recorded" for one admitted before #1252. */
export function snapshotSource(state: MemoryStore, scope: Scope, snapshotId: string) {
  const id = scopedDomainId(scope.projectId, Id.parse(snapshotId));
  const row = state.datasetSnapshotSources.find(candidate => candidate.id === id && candidate.organizationId === scope.tenantId);
  if (!row) return { status: "source_not_recorded" as const };
  return { status: "recorded" as const, sourceId: row.sourceId, termsVersion: row.termsVersion,
    retrieval: { retrievedAt: new Date(row.retrievedAt).toISOString(), retrievedBy: row.retrievedBy, locator: row.locator,
      sha256: row.retrievedSha256 } };
}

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
  const body = SnapshotBody.parse(row.body);
  if (domainDigest("dataset-snapshot", body) !== row.snapshotDigest) throw new Error("dataset_snapshot_integrity_failed");
  return { snapshotDigest: row.snapshotDigest, body };
}

/** A stored snapshot's as-of, read from its digest-verified body (#1266: a run records it as that input's as-of). */
export function snapshotAsOf(state: MemoryStore, scope: Scope, snapshotId: string): string {
  return snapshotFor(state, scope, snapshotId).body.asOf;
}

/** Use during an existing tenant transaction to avoid nested repository locks. */
export function currentDatasetUse(state: MemoryStore, scope: Scope, snapshotId: string, use: Use, output: Output, now: Date) {
  return useSnapshot(state, scope, snapshotFor(state, scope, snapshotId), use, output, now);
}

/** The dataset, and its policy in force. Null when no policy was ever recorded. */
export function currentDatasetPolicy(state: MemoryStore, scope: Scope, datasetId: string) {
  const dataset = datasetFor(state, scope, datasetId), row = currentPolicy(state, scope, dataset.id);
  if (!row) return { dataset, policy: null };
  const body = DataPolicy.parse(row.policy);
  if (domainDigest("data-policy", body) !== row.policyDigest) throw new Error("dataset_policy_integrity_failed");
  return { dataset, policy: { body, policyDigest: row.policyDigest } };
}
export const datasetSchemaDigest = (dataset: Dataset) => domainDigest("data-schema", dataset.fields);

/** The snapshot that admitting one uploaded file creates (#1536). */
export const uploadSnapshotId = (uploadId: string) => `upload-${uploadId}`;
const fileWithdrawn = (state: MemoryStore, scope: Scope, snapshotId: string) => state.datasetUploadRecords.some(row =>
  row.kind === "withdrawn" && row.organizationId === scope.tenantId && row.projectId === scope.projectId && uploadSnapshotId(row.uploadId) === snapshotId);

/** The source-terms register that admission uses unless a test passes its own. */
export const sourceRegister = (sources?: DatasetServices["sources"]) => sources ?? productionRegister();

/** Store one dataset. The caller has already checked who may provide it. */
export function storeDataset(state: MemoryStore, dataset: Dataset, createdAt: Date) {
  const { scope } = dataset, id = scopedDomainId(scope.projectId, dataset.id);
  if (state.datasets.some(row => row.id === id)) throw new Error("dataset_exists");
  state.datasets.push({ organizationId: scope.tenantId, projectId: scope.projectId, createdAt, id, dataset });
  return dataset;
}

/** Store the next version of a dataset's terms. The caller has already checked who may provide it. */
export function storePolicy(state: MemoryStore, policy: DataPolicy, createdAt: Date) {
  const { scope } = policy, dataset = datasetFor(state, scope, policy.datasetId);
  if (dataset.providerId !== policy.providerId) throw new Error("not_found");
  const previous = currentPolicy(state, scope, dataset.id);
  if (previous && previous.version >= policy.version) throw new Error("policy_version_must_increase");
  const datasetId = scopedDomainId(scope.projectId, dataset.id), policyDigest = domainDigest("data-policy", policy);
  state.datasetPolicies.push({ organizationId: scope.tenantId, projectId: scope.projectId, createdAt, id: `${datasetId}:${policy.version}`, datasetId, version: policy.version, policyDigest, policy });
  return policyDigest;
}

/** Store one snapshot with its source binding (#1252). The caller has already checked who may provide this dataset. */
export function storeSnapshot(state: MemoryStore, body: Snapshot["body"], source: unknown, by: { actorId: string; at: Date }, sources?: DatasetServices["sources"]): Snapshot {
  const { scope } = body, dataset = datasetFor(state, scope, body.datasetId), policy = currentPolicy(state, scope, dataset.id);
  const common = { organizationId: scope.tenantId, projectId: scope.projectId, createdAt: by.at };
  if (!policy || body.providerId !== dataset.providerId || body.policyDigest !== policy.policyDigest ||
    body.schemaDigest !== datasetSchemaDigest(dataset)) throw new Error("snapshot_binding_mismatch");
  const id = scopedDomainId(scope.projectId, body.id);
  if (state.datasetSnapshots.some(row => row.id === id)) throw new Error("snapshot_exists");
  if (body.parentSnapshotId) {
    const parent = snapshotFor(state, scope, body.parentSnapshotId);
    if (parent.body.datasetId !== body.datasetId || Date.parse(parent.body.asOf) >= Date.parse(body.asOf)) {
      throw new Error("invalid_correction_lineage");
    }
  }
  const binding = admitSnapshotSource(sourceRegister(sources), source, DataPolicy.parse(policy.policy), by.at);
  const snapshotDigest = domainDigest("dataset-snapshot", body);
  const datasetId = scopedDomainId(scope.projectId, body.datasetId);
  state.datasetSnapshots.push({ ...common, id, datasetId,
    policyDigest: body.policyDigest, parentSnapshotId: body.parentSnapshotId && scopedDomainId(scope.projectId, body.parentSnapshotId),
    body, snapshotDigest });
  state.datasetSnapshotSources.push({ ...common, id, datasetId, sourceId: binding.sourceId, termsVersion: binding.termsVersion,
    retrievedAt: new Date(binding.retrieval.retrievedAt), retrievedBy: binding.retrieval.retrievedBy, locator: binding.retrieval.locator,
    retrievedSha256: binding.retrieval.sha256, recordedBy: by.actorId });
  return immutable({ snapshotDigest, body });
}

function useSnapshot(state: MemoryStore, scope: Scope, snapshot: Snapshot, use: Use, output: Output, now: Date) {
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
  if (fileWithdrawn(state, scope, snapshot.body.id)) return { status: "blocked" as const, reason: "source_file_withdrawn" };
  if (snapshot.body.quality.some(check => check.status !== "passed")) return { status: "blocked" as const, reason: "quality_not_accepted" };
  if (dataset.storageBoundary === "participant_local" && output === "raw_records") {
    return { status: "blocked" as const, reason: "raw_data_stays_local" };
  }
  return {
    status: "permitted" as const, boundary: dataset.storageBoundary, permittedOutput: output,
    binding: { datasetId: dataset.id, snapshotId: snapshot.body.id, snapshotDigest: snapshot.snapshotDigest, schemaDigest: snapshot.body.schemaDigest,
      policyDigest: current.policyDigest } satisfies Binding,
  };
}

/** A provider-enrolled, single-record tenant snapshot may commit one complete financial input. */
export function bindFinancialSnapshotInput(
  state: MemoryStore, scope: Scope, snapshotId: string, inputSha256: string, valuationDate: string, now: Date,
) {
  const snapshot = snapshotFor(state, scope, snapshotId);
  const decision = useSnapshot(state, scope, snapshot, "derived_artifact", "derived_artifact", now);
  if (decision.status !== "permitted" || decision.boundary !== "tenant" || Date.parse(snapshot.body.asOf) > now.getTime()) {
    throw new Error("dataset_use_denied");
  }
  const firstInstantAfterValuation = Date.parse(valuationDate + "T00:00:00Z") + 86_400_000;
  if (Date.parse(snapshot.body.asOf) >= firstInstantAfterValuation) throw new Error("dataset_after_valuation_date");
  if (snapshot.body.records.length !== 1 || snapshot.body.contentDigest !== inputSha256) {
    throw new Error("dataset_input_mismatch");
  }
  return decision.binding;
}

export function matchesCurrentDatasetBindings(
  state: MemoryStore, scope: Scope, bindings: readonly Binding[], use: Use, output: Output, now: Date,
) {
  return bindings.every(binding => {
    const decision = currentDatasetUse(state, scope, binding.snapshotId, use, output, now);
    return decision.status === "permitted" && canonical(decision.binding) === canonical(binding);
  });
}

export function createDatasetRepository(repository: Repository, principal: VerifiedDomainPrincipal, services: DatasetServices) {
  if (repository.kind !== "postgres") throw new Error("dataset_storage_required");
  const transaction = createDomainAccess(repository, principal, services.resolveGrants);
  const now = services.now ?? (() => new Date());
  function assertProvider(state: MemoryStore, access: Admission, actor: Principal, dataset: Dataset) {
    authorize(access, dataset.scope, "datasets:write");
    if (services.approveProvider(state, actor, immutable(dataset)) !== true) throw new Error("dataset_provider_permission_required");
  }

  return {
    register(input: unknown) {
      const dataset = immutable(Dataset.parse(input));
      return transaction(async (state, access, actor) => {
        assertProvider(state, access, actor, dataset);
        return storeDataset(state, dataset, now());
      }, dataset.scope.projectId);
    },
    get(scope: Scope, id: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        return immutable(datasetFor(state, scope, id));
      }, scope.projectId);
    },
    discover(scope: Scope, after?: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        const { entries, next } = metadataPage(state.datasets.filter(row =>
          row.organizationId === scope.tenantId && row.projectId === scope.projectId).map(row => Dataset.parse(row.dataset).id), after);
        return immutable({ datasets: entries.map(id => datasetFor(state, scope, id)), next });
      }, scope.projectId);
    },
    describe(scope: Scope, id: string, options: { after?: string; snapshotId?: string; request?: { use: Use; output: Output } }) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        const dataset = datasetFor(state, scope, id);
        const current = currentPolicy(state, scope, id);
        let policy: (DataPolicy & { policyDigest: string }) | null = null;
        if (current) {
          const body = DataPolicy.parse(current.policy);
          if (domainDigest("data-policy", body) !== current.policyDigest) throw new Error("dataset_policy_integrity_failed");
          policy = { ...body, policyDigest: current.policyDigest };
        }
        const common = { dataset, policy };
        if (options.snapshotId) {
          const snapshot = snapshotFor(state, scope, options.snapshotId);
          if (snapshot.body.datasetId !== dataset.id) throw new Error("not_found");
          const decision = options.request
            ? currentDatasetUse(state, scope, options.snapshotId, options.request.use, options.request.output, now())
            : null;
          return immutable({ ...common, snapshot: snapshotMetadata(state, scope, snapshot), decision });
        }
        const { entries, next } = metadataPage(state.datasetSnapshots.filter(row => row.organizationId === scope.tenantId &&
          row.projectId === scope.projectId && row.datasetId === scopedDomainId(scope.projectId, id))
          .map(row => SnapshotBody.parse(row.body).id), options.after);
        return immutable({ ...common, snapshots: entries.map(snapshotId => snapshotMetadata(state, scope, snapshotFor(state, scope, snapshotId))), next });
      }, scope.projectId);
    },
    policy(input: unknown) {
      const policy = immutable(DataPolicy.parse(input));
      return transaction(async (state, access, actor) => {
        const { scope } = policy;
        authorize(access, scope, "datasets:write");
        const dataset = datasetFor(state, scope, policy.datasetId);
        assertProvider(state, access, actor, dataset);
        return storePolicy(state, policy, now());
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
    /**
     * Admit a snapshot with its source binding (#1252): register entry, terms version and retrieval. A missing or
     * unknown entry, missing retrieval, withdrawn entry or superseded terms, or a current policy exceeding the
     * entry, is refused with its own code before anything is written.
     */
    snapshot(input: unknown, source: unknown) {
      const body = immutable(SnapshotBody.parse(input));
      return transaction(async (state, access, actor) => {
        const { scope } = body;
        authorize(access, scope, "datasets:write");
        const dataset = datasetFor(state, scope, body.datasetId);
        assertProvider(state, access, actor, dataset);
        return storeSnapshot(state, body, source, { actorId: actor.userId, at: now() }, services.sources);
      }, body.scope.projectId);
    },
    resolve(scope: Scope, snapshotId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        return immutable(snapshotFor(state, scope, snapshotId));
      }, scope.projectId);
    },
    /** The snapshot's source binding, or `source_not_recorded` for snapshots admitted before #1252. */
    resolveSource(scope: Scope, snapshotId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        snapshotFor(state, scope, snapshotId);
        return immutable(snapshotSource(state, scope, snapshotId));
      }, scope.projectId);
    },
    admitUse(scope: Scope, snapshotId: string, use: Use, output: Output) {
      return transaction(async (state, access) => {
        authorize(access, scope, "datasets:read");
        return immutable(currentDatasetUse(state, scope, snapshotId, use, output, now()));
      }, scope.projectId);
    },
  };
}
