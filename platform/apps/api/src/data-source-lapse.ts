import type { MemoryStore } from "@gefi/db";
import { DataPolicy } from "@gefi/schemas/domain/datasets";

/**
 * Operator listing for a withdrawn or lapsed source (#1252 step 5): every dataset in one tenant with a snapshot
 * bound to the source, its bound snapshots and its current policy. Withdrawing the register entry already refuses
 * new snapshots. For existing ones the operator revokes each listed policy (a new policy version with
 * `revoked: true`); the next read of an affected cash run then records that version's `existingArtifactAction` as
 * due (#1050). This listing adds no second action, changes nothing, and does not cover valuation runs, which #1050
 * does not record.
 */
export function sourceLapseListing(state: MemoryStore, tenantId: string, sourceId: string) {
  const bound = new Map<string, { projectId: string; datasetId: string; snapshotIds: string[] }>();
  for (const row of state.datasetSnapshotSources) {
    if (row.organizationId !== tenantId || row.sourceId !== sourceId) continue;
    const key = `${row.projectId}\u0000${row.datasetId}`;
    const entry = bound.get(key) ?? { projectId: row.projectId, datasetId: row.datasetId, snapshotIds: [] };
    entry.snapshotIds.push(row.id);
    bound.set(key, entry);
  }
  return [...bound.values()].sort((a, b) => a.datasetId < b.datasetId ? -1 : a.datasetId > b.datasetId ? 1 : 0).map(entry => {
    const current = state.datasetPolicies.filter(row => row.organizationId === tenantId && row.datasetId === entry.datasetId)
      .reduce<MemoryStore["datasetPolicies"][number] | undefined>((latest, row) => !latest || row.version > latest.version ? row : latest, undefined);
    const policy = current ? DataPolicy.parse(current.policy) : null;
    return { ...entry, snapshotIds: entry.snapshotIds.sort(),
      currentPolicy: current && policy ? { version: current.version, policyDigest: current.policyDigest, revoked: policy.revoked,
        existingArtifactAction: policy.existingArtifactAction } : null };
  });
}
