import { z } from "zod";
import { DOMAIN_VERSION, Digest, Id, Scope, Status, Timestamp, authorize, digest, immutable, tenantKey, type Admission } from "./common";

export const DataUse = z.enum(["training", "evaluation", "synthetic_release", "derived_artifact", "marketplace_redistribution"]);
export const DataPolicy = z.object({ schemaVersion: z.literal(DOMAIN_VERSION), id: Id, datasetId: Id, scope: Scope, providerId: Id,
  version: z.number().int().positive(), validFrom: Timestamp, expiresAt: Timestamp, revoked: z.boolean(),
  permittedUses: z.array(DataUse), permittedOutputs: z.array(z.enum(["commitment", "aggregate_metrics", "synthetic_records", "derived_artifact", "raw_records"])),
  existingArtifactAction: z.enum(["quarantine", "delete", "require_review"]), retentionUntil: Timestamp,
}).strict().superRefine((p, ctx) => {
  if (Date.parse(p.validFrom) >= Date.parse(p.expiresAt) || Date.parse(p.retentionUntil) < Date.parse(p.validFrom)) ctx.addIssue({ code: "custom", message: "invalid policy interval" });
  if (new Set(p.permittedUses).size !== p.permittedUses.length || new Set(p.permittedOutputs).size !== p.permittedOutputs.length) ctx.addIssue({ code: "custom", message: "duplicate rights" });
});
export type DataPolicy = z.infer<typeof DataPolicy>;
export const Dataset = z.object({ schemaVersion: z.literal(DOMAIN_VERSION), id: Id, scope: Scope, providerId: Id,
  name: z.string().min(1), storageBoundary: z.enum(["participant_local", "tenant"]),
  fields: z.array(z.object({ name: Id, type: z.enum(["number", "string", "boolean", "timestamp"]), unit: z.string().min(1) }).strict()).min(1),
}).strict().superRefine((d, ctx) => { if (new Set(d.fields.map((f) => f.name)).size !== d.fields.length) ctx.addIssue({ code: "custom", message: "duplicate field" }); });
export type Dataset = z.infer<typeof Dataset>;
export const SnapshotBody = z.object({ schemaVersion: z.literal(DOMAIN_VERSION), id: Id, datasetId: Id, scope: Scope, providerId: Id,
  contentDigest: Digest, schemaDigest: Digest, policyDigest: Digest, asOf: Timestamp,
  interval: z.object({ start: Timestamp, end: Timestamp }).strict(),
  records: z.array(z.object({ id: Id, eventTime: Timestamp, availableAt: Timestamp, vintageId: Id }).strict()).min(1),
  quality: z.array(z.object({ checkId: Id, status: Status, limitation: z.string().min(1) }).strict()).min(1),
  parentSnapshotId: Id.nullable(), correctionReason: z.string().min(1).nullable(),
}).strict().superRefine((s, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  if (Boolean(s.parentSnapshotId) !== Boolean(s.correctionReason)) reject("correction requires parent and reason");
  if (Date.parse(s.interval.start) >= Date.parse(s.interval.end)) reject("invalid stream interval");
  if (new Set(s.records.map((r) => r.id)).size !== s.records.length) reject("duplicate snapshot record");
  for (const row of s.records) {
    if (Date.parse(row.eventTime) < Date.parse(s.interval.start) || Date.parse(row.eventTime) >= Date.parse(s.interval.end)
      || Date.parse(row.availableAt) > Date.parse(s.asOf) || Date.parse(row.eventTime) > Date.parse(row.availableAt)) reject("invalid event/availability/vintage boundary");
  }
});
export type SnapshotBody = z.infer<typeof SnapshotBody>;
export type Snapshot = { snapshotDigest: string; body: SnapshotBody };

export function evaluateUse(policy: DataPolicy, use: z.infer<typeof DataUse>, output: DataPolicy["permittedOutputs"][number], now: string) {
  DataPolicy.parse(policy); DataUse.parse(use); Timestamp.parse(now);
  const active = !policy.revoked && Date.parse(now) >= Date.parse(policy.validFrom) && Date.parse(now) < Date.parse(policy.expiresAt) && Date.parse(now) < Date.parse(policy.retentionUntil);
  return { status: active && policy.permittedUses.includes(use) && policy.permittedOutputs.includes(output) ? "permitted" as const : "blocked" as const,
    existingArtifactAction: active ? null : policy.existingArtifactAction };
}

/** Metadata-only reference repository. Commitments do not establish truthful data,
 * representativeness, permissions or private-boundary enforcement by themselves.
 */
export class DatasetRepository {
  private readonly datasets = new Map<string, Dataset>();
  private readonly policies = new Map<string, DataPolicy>();
  private readonly policyVersions = new Map<string, DataPolicy>();
  private readonly snapshots = new Map<string, Snapshot>();
  register(context: Admission, input: unknown): Dataset {
    const dataset = Dataset.parse(input); authorize(context, dataset.scope, "datasets:write");
    if (this.datasets.has(tenantKey(dataset.scope.tenantId, dataset.id))) throw new Error("dataset_exists");
    this.datasets.set(tenantKey(dataset.scope.tenantId, dataset.id), immutable(dataset)); return immutable(dataset);
  }
  get(context: Admission, id: string): Dataset {
    const dataset = this.datasets.get(tenantKey(context.tenantId, id)); if (!dataset) throw new Error("not_found");
    authorize(context, dataset.scope, "datasets:read"); return immutable(dataset);
  }
  async policy(context: Admission, input: unknown): Promise<string> {
    const policy = DataPolicy.parse(input); const dataset = this.get(context, policy.datasetId);
    authorize(context, dataset.scope, "datasets:write");
    if (policy.providerId !== dataset.providerId || policy.scope.tenantId !== dataset.scope.tenantId || policy.scope.projectId !== dataset.scope.projectId) throw new Error("not_found");
    const previous = this.policies.get(tenantKey(dataset.scope.tenantId, dataset.id));
    if (previous && policy.version <= previous.version) throw new Error("policy_version_must_increase");
    const policyDigest = await digest("data-policy", policy);
    // Recheck after hashing; concurrent admission cannot roll the current
    // version back or overwrite a committed rights history.
    if ((this.policies.get(tenantKey(dataset.scope.tenantId, dataset.id))?.version ?? 0) >= policy.version) throw new Error("policy_version_must_increase");
    this.policies.set(tenantKey(dataset.scope.tenantId, dataset.id), immutable(policy)); this.policyVersions.set(policyDigest, immutable(policy)); return policyDigest;
  }
  resolvePolicy(context: Admission, policyDigest: string): DataPolicy {
    const policy = this.policyVersions.get(policyDigest); if (!policy) throw new Error("not_found");
    authorize(context, policy.scope, "datasets:read"); return immutable(policy);
  }
  async snapshot(context: Admission, input: unknown): Promise<Snapshot> {
    const body = SnapshotBody.parse(input); const dataset = this.get(context, body.datasetId);
    authorize(context, dataset.scope, "datasets:write");
    const policy = this.policies.get(tenantKey(dataset.scope.tenantId, dataset.id));
    if (!policy || body.providerId !== dataset.providerId || body.scope.tenantId !== dataset.scope.tenantId || body.scope.projectId !== dataset.scope.projectId
      || body.policyDigest !== await digest("data-policy", policy) || body.schemaDigest !== await digest("data-schema", dataset.fields)) throw new Error("snapshot_binding_mismatch");
    if (this.snapshots.has(tenantKey(body.scope.tenantId, body.id))) throw new Error("snapshot_exists");
    if (body.parentSnapshotId) {
      const parent = this.snapshots.get(tenantKey(body.scope.tenantId, body.parentSnapshotId));
      if (!parent || parent.body.datasetId !== body.datasetId || Date.parse(parent.body.asOf) >= Date.parse(body.asOf)) throw new Error("invalid_correction_lineage");
    }
    const snapshot = { snapshotDigest: await digest("dataset-snapshot", body), body };
    if (this.snapshots.has(tenantKey(body.scope.tenantId, body.id))) throw new Error("snapshot_exists");
    this.snapshots.set(tenantKey(body.scope.tenantId, body.id), immutable(snapshot)); return immutable(snapshot);
  }
  resolve(context: Admission, id: string): Snapshot {
    const snapshot = this.snapshots.get(tenantKey(context.tenantId, id)); if (!snapshot) throw new Error("not_found");
    authorize(context, snapshot.body.scope, "datasets:read"); return immutable(snapshot);
  }
  async admitUse(context: Admission, snapshotId: string, use: z.infer<typeof DataUse>, output: DataPolicy["permittedOutputs"][number], now: string) {
    const snapshot = this.resolve(context, snapshotId); const dataset = this.get(context, snapshot.body.datasetId);
    const policy = this.policies.get(tenantKey(dataset.scope.tenantId, dataset.id));
    if (!policy) return { status: "blocked" as const, reason: "policy_missing" };
    const decision = evaluateUse(policy, use, output, now);
    if (decision.status === "blocked") return { ...decision, reason: "rights_expired_revoked_or_incompatible" };
    if (snapshot.body.quality.some((q) => q.status !== "passed")) return { status: "blocked" as const, reason: "quality_not_accepted" };
    if (dataset.storageBoundary === "participant_local" && output === "raw_records") return { status: "blocked" as const, reason: "raw_data_stays_local" };
    return { status: "permitted" as const, snapshotDigest: snapshot.snapshotDigest, currentPolicyDigest: await digest("data-policy", policy), boundary: dataset.storageBoundary, permittedOutput: output,
      limitation: "Provider metadata/quality declarations are not evidence of truthful records or lawful rights." };
  }
}
