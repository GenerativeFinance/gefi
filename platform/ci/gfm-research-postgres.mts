import type { Admission } from "../packages/schemas/src/domain/common.ts";
import type { ResearchDatasets } from "./gfm-research-admission.mts";

type Scope = { tenantId: string; projectId: string };
type Snapshot = Awaited<ReturnType<ResearchDatasets["resolve"]>>;
/** The durable dataset repository (`createDatasetRepository`, apps/api/src/dataset-rights.ts), as far as research admission reads it. */
type DurableDatasets = {
  resolve(scope: Scope, snapshotId: string): Promise<unknown>;
  admitUse(scope: Scope, snapshotId: string, use: "training" | "evaluation", output: "aggregate_metrics"): Promise<
    { status: "permitted"; binding: { snapshotId: string; snapshotDigest: string; policyDigest: string } }
    | { status: "blocked"; reason: string }>;
};

/**
 * Research admission (`admitResearchSplit`) over the durable, project-scoped dataset repository. The snapshots are
 * read once, in the project's scope, before admission; every use is decided by the durable repository, against its
 * current policy version and on its own clock (the `now` passed by the admission is not used). A permitted use must
 * bind the snapshot digest that was read.
 */
export async function postgresResearchDatasets(durable: DurableDatasets, scope: Scope, snapshotIds: string[]): Promise<ResearchDatasets> {
  const snapshots = new Map<string, Snapshot>();
  for (const id of snapshotIds) snapshots.set(id, await durable.resolve(scope, id) as Snapshot);
  const inScope = (context: Admission) => {
    if (context.tenantId !== scope.tenantId || !context.projectIds.includes(scope.projectId)) throw new Error("not_found");
  };
  return {
    resolve(context: Admission, snapshotId: string) {
      inScope(context);
      const snapshot = snapshots.get(snapshotId);
      if (!snapshot) throw new Error("not_found");
      return snapshot;
    },
    async admitUse(context: Admission, snapshotId: string, use: "training" | "evaluation", output: "aggregate_metrics") {
      inScope(context);
      const decision = await durable.admitUse(scope, snapshotId, use, output);
      if (decision.status !== "permitted") return { status: "blocked" as const, reason: decision.reason };
      if (decision.binding.snapshotDigest !== snapshots.get(snapshotId)?.snapshotDigest) {
        return { status: "blocked" as const, reason: "snapshot_changed" };
      }
      return { status: "permitted" as const, snapshotDigest: decision.binding.snapshotDigest, currentPolicyDigest: decision.binding.policyDigest };
    },
  } as unknown as ResearchDatasets;
}
