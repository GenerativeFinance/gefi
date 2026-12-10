import { z } from "zod";
import { Dataset, DataPolicy } from "@gefi/schemas/domain/datasets";
import { Digest, Scope, digest } from "@gefi/schemas/domain/common";

export const boundCashDataset = z.object({
  datasetId: z.string(), snapshotId: z.string(), snapshotDigest: Digest, policyDigest: Digest,
});
const expectedPolicy = boundCashDataset.extend({ scope: Scope });
const metadata = z.object({
  dataset: Dataset,
  policy: z.object({ policyDigest: Digest }).passthrough().nullable(),
  snapshot: z.object({ id: z.string(), datasetId: z.string(), snapshotDigest: Digest, policyDigest: Digest }).passthrough(),
});
export type ExpectedCashPolicy = z.infer<typeof expectedPolicy>;
export type CashPolicyReading =
  | { state: "matched" | "revoked" | "expired" | "not_yet_valid"; policy: DataPolicy; observedAt: string; storageBoundary: Dataset["storageBoundary"] }
  | { state: "changed" | "unavailable" | "mismatch"; reason: string };

/** Metadata consistency only; the authenticated owner route remains the authorization boundary. */
export async function readBoundCashPolicy(value: unknown, expected: ExpectedCashPolicy, observedAt: string): Promise<CashPolicyReading> {
  const target = expectedPolicy.parse(expected);
  const parsed = metadata.safeParse(value);
  if (!parsed.success || !Number.isFinite(Date.parse(observedAt)))
    return { state: "unavailable", reason: "The owner returned incomplete or malformed policy metadata. Retry the current permission check." };
  const { dataset, snapshot, policy: supplied } = parsed.data;
  if (dataset.id !== target.datasetId || dataset.scope.tenantId !== target.scope.tenantId || dataset.scope.projectId !== target.scope.projectId ||
      snapshot.id !== target.snapshotId || snapshot.datasetId !== target.datasetId || snapshot.snapshotDigest !== target.snapshotDigest ||
      snapshot.policyDigest !== target.policyDigest)
    return { state: "mismatch", reason: "The dataset, snapshot or scope does not match this result. No terms are attributed to this run." };
  if (!supplied) return { state: "unavailable", reason: "No policy was returned. Its terms remain unknown." };
  const { policyDigest, ...body } = supplied;
  const decoded = DataPolicy.safeParse(body);
  if (!decoded.success) return { state: "unavailable", reason: "The returned policy is malformed. Its terms remain unknown." };
  const policy = decoded.data;
  if (policy.datasetId !== dataset.id || policy.providerId !== dataset.providerId ||
      policy.scope.tenantId !== target.scope.tenantId || policy.scope.projectId !== target.scope.projectId ||
      await digest("data-policy", policy) !== policyDigest)
    return { state: "mismatch", reason: "The policy identity or digest failed its consistency check. No terms are attributed to this run." };
  if (policyDigest !== target.policyDigest)
    return { state: "changed", reason: "The owner's current policy differs from the policy bound to this historical result. Ask the project operator for that exact policy version; current terms are not substituted." };
  const time = Date.parse(observedAt);
  const state = policy.revoked ? "revoked" : time < Date.parse(policy.validFrom) ? "not_yet_valid"
    : time >= Date.parse(policy.expiresAt) || time >= Date.parse(policy.retentionUntil) ? "expired" : "matched";
  return { state, policy, observedAt, storageBoundary: dataset.storageBoundary };
}
