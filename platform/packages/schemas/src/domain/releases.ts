import { z } from "zod";
import { DOMAIN_VERSION, Digest, Id, Revision, Scope, Timestamp, authorize, bytesDigest, digest, immutable, type Admission } from "./common";
import { ArtifactIdentity } from "./models";
import { assessDistribution, ComponentInventory, type PackageReader, type RightsResolver } from "./components";

export const ReleasePlan = z.object({ schemaVersion: z.literal(DOMAIN_VERSION), id: Id, scope: Scope, sourceRevision: Revision, buildId: Id,
  artifact: ArtifactIdentity, configuration: ArtifactIdentity, environmentDigest: Digest, inventoryId: Id,
  policyId: Id, policyDigest: Digest, evidenceIds: z.array(Id).min(1), rollbackTargetId: Id,
  deploymentStage: z.enum(["research", "paper"]),
}).strict();
export type ReleasePlan = z.infer<typeof ReleasePlan>;
export const ReleasePolicy = z.object({ id: Id, scope: Scope, version: z.number().int().positive(), expiresAt: Timestamp,
  approvedConfigurationDigest: Digest, approvedVerifierContextDigest: Digest, requiredProofScope: z.enum(["numeric_statement_only", "application_round"]),
  migrationManifestDigest: Digest, rollbackMigrationManifestDigest: Digest, maxEvidenceAgeSeconds: z.number().int().positive().safe(),
  intendedPersistence: z.literal("postgres"), approvedStages: z.array(z.enum(["research", "paper"])).min(1),
}).strict();
export type ReleasePolicy = z.infer<typeof ReleasePolicy>;
export const ReleaseEvidence = z.object({ id: Id, scope: Scope, kind: z.enum(["tests", "dependency_disposition", "genuine_verifier", "configuration", "recovery", "rollback", "smoke"]),
  sourceRevision: Revision, buildId: Id, artifactDigest: Digest, configurationDigest: Digest, environmentDigest: Digest,
  status: z.enum(["not_run", "blocked", "failed", "passed", "inconclusive"]), observedAt: Timestamp,
  executionScope: z.enum(["actual_candidate", "fixture_only", "dependency_only"]),
  counts: z.object({ collected: z.number().int().nonnegative(), passed: z.number().int().nonnegative(), failed: z.number().int().nonnegative(), skipped: z.number().int().nonnegative() }).strict().nullable(),
  proofScope: z.enum(["numeric_statement_only", "application_round"]).nullable(),
  genuine: z.object({ backend: z.enum(["fzkml_groth16", "deterministic_stub", "ezkl"]), verified: z.boolean(), sameCandidateCheckout: z.boolean(), keyContextId: Id,
    verifyingKeyDigest: Digest, provingParametersDigest: Digest, expectedContextDigest: Digest, statementDigest: Digest, proofArtifactDigest: Digest }).strict().nullable(),
  persistence: z.enum(["postgres", "memory", "test_double"]).nullable(), actualServiceArtifactDigest: Digest.nullable(),
  stateDigest: Digest.nullable(), auditDigest: Digest.nullable(), rollbackTargetId: Id.nullable(),
  migrationManifestDigest: Digest.nullable(), rollbackSnapshotDigest: Digest.optional(),
  limitations: z.array(z.string().min(1)),
}).strict();
export type ReleaseEvidence = z.infer<typeof ReleaseEvidence>;
export const ReleaseRollbackTarget = z.object({
  id: Id, scope: Scope, snapshotDigest: Digest, migrationManifestDigest: Digest, stateDigest: Digest, auditDigest: Digest,
}).strict();
export type ReleaseRollbackTarget = z.infer<typeof ReleaseRollbackTarget>;
export interface ReleasePorts {
  // Implement through trusted immutable repositories, not submitted JSON flags.
  policy(id: string): ReleasePolicy | undefined;
  evidence(id: string): ReleaseEvidence | undefined;
  inventory(id: string): z.infer<typeof ComponentInventory> | undefined;
  // Return only an authorized, currently restorable target. The broker checks
  // immutable snapshot bytes and availability of the prior build/configuration.
  resolveRollbackTarget?(id: string, admission: Admission): Promise<ReleaseRollbackTarget | undefined>;
  readArtifact(id: string, maxBytes: number, admission: Admission): Promise<Uint8Array | undefined>;
  packageReader: PackageReader;
  rights: RightsResolver;
}

export async function assessRelease(input: unknown, admission: Admission, ports: ReleasePorts, now: string) {
  const plan = ReleasePlan.parse(input); Timestamp.parse(now); authorize(admission, plan.scope, "releases:assess");
  const assessedAt = Date.parse(now);
  const failures: { gate: string; reason: string }[] = [];
  const fail = (gate: string, reason: string) => failures.push({ gate, reason });
  const policy = ReleasePolicy.safeParse(ports.policy(plan.policyId));
  if (!policy.success || policy.data.id !== plan.policyId || await digest("release-policy", policy.data) !== plan.policyDigest || Date.parse(policy.data.expiresAt) <= assessedAt
    || policy.data.scope.tenantId !== plan.scope.tenantId || policy.data.scope.projectId !== plan.scope.projectId
    || policy.data.approvedConfigurationDigest !== plan.configuration.sha256 || !policy.data.approvedStages.includes(plan.deploymentStage)) fail("policy", "current approved release/configuration policy unavailable or mismatched");
  for (const [kind, artifact] of [["artifact", plan.artifact], ["configuration", plan.configuration]] as const) {
    if (artifact.bytes > 32 * 1024 * 1024) { fail(kind, "bounded artifact size exceeded"); continue; }
    const bytes = await ports.readArtifact(artifact.id, artifact.bytes, admission);
    if (!bytes || bytes.length !== artifact.bytes || await bytesDigest(bytes) !== artifact.sha256) fail(kind, "actual immutable bytes absent or digest/length mismatch");
  }
  const inventory = ComponentInventory.safeParse(ports.inventory(plan.inventoryId));
  if (!inventory.success || inventory.data.id !== plan.inventoryId || inventory.data.sourceRevision !== plan.sourceRevision
    || inventory.data.candidate.id !== plan.artifact.id || inventory.data.candidate.mediaType !== plan.artifact.mediaType
    || inventory.data.candidate.sha256 !== plan.artifact.sha256 || inventory.data.candidate.bytes !== plan.artifact.bytes) {
    fail("inventory", "exact candidate inventory unavailable or stale");
  }
  else {
    const decision = await assessDistribution(inventory.data, ports.packageReader, ports.rights, now, admission);
    if (decision.status !== "metadata_and_permissions_accepted") for (const f of decision.failures) fail("permissions", f.reason);
  }
  const resolvedTarget = ReleaseRollbackTarget.safeParse(await ports.resolveRollbackTarget?.(plan.rollbackTargetId, admission));
  const target = resolvedTarget.success && policy.success && resolvedTarget.data.id === plan.rollbackTargetId &&
    resolvedTarget.data.scope.tenantId === plan.scope.tenantId && resolvedTarget.data.scope.projectId === plan.scope.projectId &&
    resolvedTarget.data.migrationManifestDigest === policy.data.rollbackMigrationManifestDigest ? resolvedTarget.data : null;
  if (!target) fail("rollback", "current authorized rollback target unavailable or mismatched");
  const evidence: ReleaseEvidence[] = [];
  for (const id of plan.evidenceIds) {
    const parsed = ReleaseEvidence.safeParse(ports.evidence(id));
    if (!parsed.success || parsed.data.id !== id) { fail("evidence", "required immutable report absent or malformed"); continue; }
    const record = parsed.data;
    const evidenceAgeSeconds = (assessedAt - Date.parse(record.observedAt)) / 1000;
    if (record.scope.tenantId !== plan.scope.tenantId || record.scope.projectId !== plan.scope.projectId || record.sourceRevision !== plan.sourceRevision || record.buildId !== plan.buildId || record.artifactDigest !== plan.artifact.sha256 || record.configurationDigest !== plan.configuration.sha256
      || record.environmentDigest !== plan.environmentDigest || record.executionScope !== "actual_candidate" || record.status !== "passed" || evidenceAgeSeconds < 0) fail(record.kind, "report is future-dated, failed, skipped, fixture/dependency-only or belongs to another candidate");
    if (policy.success && evidenceAgeSeconds > policy.data.maxEvidenceAgeSeconds) fail(record.kind, "report is older than the approved evidence age limit");
    evidence.push(record);
  }
  for (const kind of ["tests", "dependency_disposition", "genuine_verifier", "configuration", "recovery", "rollback", "smoke"] as const) {
    const records = evidence.filter((e) => e.kind === kind);
    if (records.length !== 1) { fail(kind, "exactly one unambiguous accepted report is required"); continue; }
    const record = records[0];
    if (kind === "tests" && (!record.counts || !record.counts.collected || record.counts.passed !== record.counts.collected || record.counts.failed || record.counts.skipped)) fail(kind, "required suite did not collect and pass all tests");
    if (kind === "genuine_verifier" && (!policy.success || record.proofScope !== policy.data.requiredProofScope || !record.genuine?.verified || record.genuine.backend !== "fzkml_groth16" || !record.genuine.sameCandidateCheckout
      || record.genuine.expectedContextDigest !== policy.data.approvedVerifierContextDigest)) fail(kind, "actual candidate's genuine proof cannot be replaced by a stub, dependency-only report or weaker/mismatched context");
    if (kind === "genuine_verifier" && policy.success && policy.data.requiredProofScope === "application_round") fail(kind, "application-round proof/context acceptance is not yet integrated; numeric v2 cannot satisfy it");
    if (kind === "recovery" || kind === "rollback") {
      const expectedMigrations = policy.success
        ? (kind === "recovery" ? policy.data.migrationManifestDigest : policy.data.rollbackMigrationManifestDigest)
        : null;
      if (record.persistence !== "postgres" || !record.stateDigest || !record.auditDigest || record.rollbackTargetId !== plan.rollbackTargetId
        || !expectedMigrations || record.migrationManifestDigest !== expectedMigrations) {
        fail(kind, "actual PostgreSQL migration, state, audit or rollback identity is missing or mismatched");
      }
      if (target && (record.rollbackSnapshotDigest !== target.snapshotDigest || record.stateDigest !== target.stateDigest ||
        record.auditDigest !== target.auditDigest)) fail(kind, "report does not reconcile the rollback target snapshot, state and audit");
    }
    if (kind === "smoke" && (record.persistence !== "postgres" || record.actualServiceArtifactDigest !== plan.artifact.sha256)) fail(kind, "actual release service identity absent; memory/demo fallback cannot pass");
  }
  return immutable({ planId: plan.id, sourceRevision: plan.sourceRevision, buildId: plan.buildId, artifactDigest: plan.artifact.sha256, configurationDigest: plan.configuration.sha256,
    rollbackTargetId: plan.rollbackTargetId, rollbackSnapshotDigest: target?.snapshotDigest ?? null,
    status: failures.length ? "blocked" as const : "eligible_for_review" as const, failures, publication: "not_run" as const, deployment: "not_run" as const, financialUseApproval: "not_run" as const,
    limitation: "Assessment does not publish, deploy, approve financial use or fabricate missing restore/rollback execution." });
}

const promotionIdentity = {
  releaseId: Id, scope: Scope, environmentDigest: Digest, migrationManifestDigest: Digest,
};
const RecordedPromotion = z.object({ ...promotionIdentity, artifactDigest: Digest, recordedAt: Timestamp }).strict();
const PromotionReadback = z.object({
  ...promotionIdentity, deployedArtifactDigest: Digest, observedAt: Timestamp,
  smoke: z.object({
    status: z.enum(["passed", "failed", "blocked"]), observedAt: Timestamp,
    actualServiceArtifactDigest: Digest.nullable(), persistence: z.enum(["postgres", "memory", "test_double"]).nullable(),
  }).strict().nullable(),
}).strict();

/** Reconcile an independently recorded promotion with trusted read-only observations. */
export async function assessPromotionReadback(
  recordedPromotion: unknown,
  admission: Admission,
  read: (releaseId: string, admission: Admission) => Promise<unknown>,
  now: string,
) {
  const promotion = RecordedPromotion.parse(recordedPromotion);
  Timestamp.parse(now);
  authorize(admission, promotion.scope, "releases:assess");
  const result = (status: "passed" | "failed" | "blocked", reason: string | null, observed: z.infer<typeof PromotionReadback> | null = null) =>
    immutable({ promotion, status, reason, observed });

  if (Date.parse(promotion.recordedAt) > Date.parse(now)) return result("failed", "promotion_timestamp_in_future");
  let readback: unknown;
  try {
    readback = await read(promotion.releaseId, admission);
  } catch {
    return result("blocked", "post_promotion_readback_unavailable");
  }
  if (readback == null) return result("blocked", "post_promotion_readback_unavailable");

  const parsed = PromotionReadback.safeParse(readback);
  if (!parsed.success) return result("failed", "invalid_post_promotion_readback");
  const observed = parsed.data;
  if (observed.scope.tenantId !== promotion.scope.tenantId || observed.scope.projectId !== promotion.scope.projectId) {
    return result("failed", "promotion_scope_mismatch");
  }
  if (observed.releaseId !== promotion.releaseId || observed.environmentDigest !== promotion.environmentDigest ||
      observed.deployedArtifactDigest !== promotion.artifactDigest ||
      observed.migrationManifestDigest !== promotion.migrationManifestDigest) {
    return result("failed", "deployed_release_identity_mismatch", observed);
  }
  const observedAt = Date.parse(observed.observedAt);
  const recordedAt = Date.parse(promotion.recordedAt);
  if (observedAt <= recordedAt || observedAt > Date.parse(now)) {
    return result("failed", "readback_outside_post_promotion_window", observed);
  }
  const { smoke } = observed;
  if (!smoke) return result("blocked", "post_promotion_smoke_unavailable", observed);
  const smokeAt = Date.parse(smoke.observedAt);
  if (smokeAt <= recordedAt || smokeAt > observedAt) return result("failed", "smoke_outside_post_promotion_window", observed);
  if (smoke.status === "failed") return result("failed", "post_promotion_smoke_failed", observed);
  if (smoke.status === "blocked") return result("blocked", "post_promotion_smoke_unavailable", observed);
  if (smoke.actualServiceArtifactDigest !== observed.deployedArtifactDigest || smoke.persistence !== "postgres") {
    return result("failed", "post_promotion_smoke_identity_mismatch", observed);
  }
  return result("passed", null, observed);
}

export interface PersistenceRecoveryDriver {
  kind: "postgres" | "test_double";
  backup(isolatedTarget: string): Promise<{ snapshotId: string; stateDigest: string; auditDigest: string }>;
  restore(snapshotId: string, isolatedTarget: string): Promise<void>;
  reconcile(isolatedTarget: string): Promise<{ stateDigest: string; auditDigest: string }>;
  rollback(releaseId: string, isolatedTarget: string): Promise<void>;
}
export async function exerciseRecovery(driver: PersistenceRecoveryDriver | undefined, isolatedTarget: string, rollbackTarget: string) {
  if (!driver) return { status: "blocked" as const, executionScope: "not_run" as const, reason: "Session 01 intended persistence/recovery driver is unavailable" };
  if (!/^release-validation-[A-Za-z0-9_-]+$/.test(isolatedTarget)) throw new Error("isolated recovery target required");
  const events: string[] = [];
  let snapshot: { snapshotId: string; stateDigest: string; auditDigest: string } | null = null;
  try {
    snapshot = await driver.backup(isolatedTarget); events.push("backup");
    await driver.restore(snapshot.snapshotId, isolatedTarget); events.push("restore");
    const state = await driver.reconcile(isolatedTarget); events.push("reconcile");
    if (state.stateDigest !== snapshot.stateDigest || state.auditDigest !== snapshot.auditDigest) throw new Error("restore state or audit continuity mismatch");
    await driver.rollback(rollbackTarget, isolatedTarget); events.push("rollback");
    const rolledBack = await driver.reconcile(isolatedTarget); events.push("rollback-reconcile");
    if (rolledBack.stateDigest !== snapshot.stateDigest || rolledBack.auditDigest !== snapshot.auditDigest) throw new Error("rollback state or audit continuity mismatch");
    return { status: "passed" as const, executionScope: driver.kind === "postgres" ? "actual_persistence" as const : "fixture_only" as const, snapshot, events };
  } catch {
    let recovery = "not_run";
    if (snapshot) {
      try {
        await driver.rollback(rollbackTarget, isolatedTarget); events.push("failure-rollback");
        const state = await driver.reconcile(isolatedTarget); events.push("failure-reconcile");
        recovery = state.stateDigest === snapshot.stateDigest && state.auditDigest === snapshot.auditDigest ? "restored" : "failed";
      } catch { recovery = "failed"; }
    }
    return { status: "failed" as const, executionScope: driver.kind === "postgres" ? "actual_persistence" as const : "fixture_only" as const, snapshot, events, recovery, reason: "restore_or_rollback_verification_failed" };
  }
}
