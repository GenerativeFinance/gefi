import { Digest, digest } from "@gefi/schemas/domain/common";
import {
  DataPolicy,
  Dataset,
  SnapshotBody,
  evaluateUse,
} from "@gefi/schemas/domain/datasets";
import { z } from "zod";

const snapshot = z
  .object({ snapshotDigest: Digest, body: SnapshotBody })
  .strict();
const input = z
  .object({
    dataset: Dataset,
    snapshot,
    snapshotPolicy: DataPolicy,
    suppliedPolicy: DataPolicy.optional(),
    parentSnapshot: snapshot.optional(),
  })
  .strict();

export const rightsFileLimit = 1024 * 1024;

export async function verifyRightsBundle(raw: unknown) {
  const record = input.parse(raw);
  const {
    dataset,
    snapshot: selected,
    snapshotPolicy,
    suppliedPolicy,
    parentSnapshot,
  } = record;
  const matchesScope = (entry: {
    datasetId: string;
    providerId: string;
    scope: typeof dataset.scope;
  }) =>
    entry.datasetId === dataset.id &&
    entry.providerId === dataset.providerId &&
    entry.scope.tenantId === dataset.scope.tenantId &&
    entry.scope.projectId === dataset.scope.projectId;
  const [schemaDigest, policyDigest, snapshotDigest, suppliedDigest] =
    await Promise.all([
      digest("data-schema", dataset.fields),
      digest("data-policy", snapshotPolicy),
      digest("dataset-snapshot", selected.body),
      suppliedPolicy ? digest("data-policy", suppliedPolicy) : null,
    ]);
  if (
    !matchesScope(selected.body) ||
    !matchesScope(snapshotPolicy) ||
    selected.body.schemaDigest !== schemaDigest ||
    selected.body.policyDigest !== policyDigest ||
    selected.snapshotDigest !== snapshotDigest
  ) {
    throw new Error(
      "Dataset, snapshot or original policy identities disagree.",
    );
  }
  if (
    suppliedPolicy &&
    (!matchesScope(suppliedPolicy) ||
      suppliedPolicy.version < snapshotPolicy.version ||
      (suppliedPolicy.version === snapshotPolicy.version &&
        suppliedDigest !== policyDigest))
  ) {
    throw new Error(
      "The supplied policy has a different scope, older version or changed identity.",
    );
  }
  if (
    parentSnapshot &&
    (!matchesScope(parentSnapshot.body) ||
      parentSnapshot.body.id !== selected.body.parentSnapshotId ||
      Date.parse(parentSnapshot.body.asOf) >= Date.parse(selected.body.asOf) ||
      parentSnapshot.snapshotDigest !==
        (await digest("dataset-snapshot", parentSnapshot.body)))
  ) {
    throw new Error(
      "The supplied parent does not match the corrected snapshot.",
    );
  }
  return {
    ...record,
    policy: suppliedPolicy ?? snapshotPolicy,
    policyDigest: suppliedDigest ?? policyDigest,
  };
}

export type RightsBundle = Awaited<ReturnType<typeof verifyRightsBundle>>;

export const rightsActions = [
  {
    label: "Train and return summary metrics",
    use: "training",
    output: "aggregate_metrics",
  },
  {
    label: "Evaluate and return summary metrics",
    use: "evaluation",
    output: "aggregate_metrics",
  },
  {
    label: "Release synthetic records",
    use: "synthetic_release",
    output: "synthetic_records",
  },
  {
    label: "Export a derived artifact",
    use: "derived_artifact",
    output: "derived_artifact",
  },
  {
    label: "Redistribute a derived artifact",
    use: "marketplace_redistribution",
    output: "derived_artifact",
  },
  {
    label: "Export raw records",
    use: "derived_artifact",
    output: "raw_records",
  },
] as const;

export function rightsPreview(bundle: RightsBundle, now: string) {
  const { snapshot, policy, dataset } = bundle;
  const time = Date.parse(now);
  const inactive = policy.revoked
    ? "Policy revoked"
    : time < Date.parse(policy.validFrom)
      ? "Policy has not started"
      : time >= Date.parse(policy.retentionUntil)
        ? "Retention ended"
        : time >= Date.parse(policy.expiresAt)
          ? "Policy expired"
          : null;
  const actions = rightsActions.map((action) => {
    const decision = evaluateUse(policy, action.use, action.output, now);
    const reason =
      decision.status === "blocked"
        ? (inactive ?? "Use or output is outside the supplied terms")
        : time < Date.parse(snapshot.body.asOf)
          ? "The snapshot was unavailable on this date"
          : snapshot.body.quality.some((check) => check.status !== "passed")
            ? "Data quality requires attention"
            : dataset.storageBoundary === "participant_local" &&
                action.output === "raw_records"
              ? "Raw records stay with the provider"
              : null;
    return { ...action, reason };
  });
  return { inactive, actions };
}
