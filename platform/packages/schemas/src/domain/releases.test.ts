import { expect, it } from "vitest";
import { assessRelease, exerciseRecovery, type ReleaseEvidence, type ReleasePorts } from "./releases";
import { DOMAIN_VERSION, bytesDigest, digest } from "./common";
import { admission, scope } from "./fixtures";

async function fixture() {
  const bytes = new TextEncoder().encode("synthetic-release-policy-fixture"); const config = new TextEncoder().encode("redacted-config-fixture");
  const artifact = { id: "candidate", sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/x-tar" };
  const configuration = { id: "configuration", sha256: await bytesDigest(config), bytes: config.length, mediaType: "application/json" };
  const policy = { id: "policy-1", scope, version: 1, expiresAt: "2027-01-01T00:00:00Z", approvedConfigurationDigest: configuration.sha256, approvedVerifierContextDigest: "c".repeat(64), requiredProofScope: "numeric_statement_only" as const, migrationManifestDigest: "1".repeat(64), rollbackMigrationManifestDigest: "2".repeat(64), maxEvidenceAgeSeconds: 60, intendedPersistence: "postgres" as const, approvedStages: ["paper" as const] };
  const target = { id: "prior-release", scope, snapshotDigest: "3".repeat(64),
    migrationManifestDigest: policy.rollbackMigrationManifestDigest, stateDigest: "d".repeat(64), auditDigest: "e".repeat(64) };
  const kinds = ["tests", "dependency_disposition", "genuine_verifier", "configuration", "recovery", "rollback", "smoke"] as const;
  const evidence: ReleaseEvidence[] = kinds.map((kind) => ({ id: kind, scope, kind, sourceRevision: "a".repeat(40), buildId: "build-1", artifactDigest: artifact.sha256, configurationDigest: configuration.sha256, environmentDigest: "b".repeat(64), status: "passed", observedAt: "2026-12-01T00:00:00Z", executionScope: "actual_candidate", counts: kind === "tests" ? { collected: 1, passed: 1, failed: 0, skipped: 0 } : null,
    proofScope: kind === "genuine_verifier" ? "numeric_statement_only" : null, genuine: kind === "genuine_verifier" ? { backend: "fzkml_groth16", verified: true, sameCandidateCheckout: true, keyContextId: "synthetic-context", verifyingKeyDigest: "c".repeat(64), provingParametersDigest: "c".repeat(64), expectedContextDigest: "c".repeat(64), statementDigest: "c".repeat(64), proofArtifactDigest: "c".repeat(64) } : null,
    persistence: ["recovery", "rollback", "smoke"].includes(kind) ? "postgres" : null, actualServiceArtifactDigest: kind === "smoke" ? artifact.sha256 : null,
    migrationManifestDigest: kind === "recovery" ? policy.migrationManifestDigest : kind === "rollback" ? policy.rollbackMigrationManifestDigest : null,
    stateDigest: target.stateDigest, auditDigest: target.auditDigest, rollbackTargetId: target.id,
    ...(["recovery", "rollback"].includes(kind) ? { rollbackSnapshotDigest: target.snapshotDigest } : {}), limitations: ["Controlled policy fixture only; no native proof or real database execution claimed."] }));
  const file = { path: "app.bin", sha256: artifact.sha256, bytes: bytes.length, componentIds: ["app"] };
  const license = { path: "LICENSE", sha256: "f".repeat(64), bytes: 10, componentIds: ["app"] };
  const inventory = { schemaVersion: DOMAIN_VERSION, id: "inventory-1", sourceRevision: "a".repeat(40), candidate: artifact,
    components: [{ id: "app", name: "policy fixture", kind: "code" as const, version: "1", scope, source: { repository: "https://example.com/fixture", revision: "a".repeat(40), artifactDigest: artifact.sha256, path: "app.bin" }, payloadPaths: ["app.bin"], embeddedIn: null, softwareLicenseExpression: "MIT", requiredTexts: [{ path: license.path, sha256: license.sha256, role: "license" as const }], intendedUses: ["redistribute_code" as const], rightsDecisionId: "rights-1", datasetPolicyDigest: null, limitations: ["Unit fixture only"] }], files: [file, license] };
  const plan = { schemaVersion: DOMAIN_VERSION, id: "release-1", scope, sourceRevision: "a".repeat(40), buildId: "build-1", artifact, configuration, environmentDigest: "b".repeat(64), inventoryId: inventory.id, policyId: policy.id, policyDigest: await digest("release-policy", policy), evidenceIds: evidence.map((e) => e.id), rollbackTargetId: "prior-release", deploymentStage: "paper" as const };
  const ports: ReleasePorts = { resolveRollbackTarget: async () => target, policy: () => policy, evidence: (id) => evidence.find((e) => e.id === id), inventory: () => inventory,
    readArtifact: async (id) => id === artifact.id ? bytes : config, packageReader: { scan: async () => ({ artifactDigest: artifact.sha256, artifactBytes: artifact.bytes, files: [file, license] }) },
    rights: { decision: () => ({ id: "rights-1", componentId: "app", artifactDigest: artifact.sha256, category: "software", uses: ["redistribute_code"], expiresAt: "2027-01-01T00:00:00Z", status: "approved" }), datasetPolicy: () => undefined } };
  const actor = { ...admission, permissions: [...admission.permissions, "artifacts:publish", "releases:assess"] };
  return { plan, policy, evidence, inventory, target, ports, actor, now: "2026-12-01T00:01:00Z" };
}
it("accepts a fully bound fixture at the age limit for review only", async () => {
  const f = await fixture(); const result = await assessRelease(f.plan, f.actor, f.ports, f.now);
  expect(result).toMatchObject({ status: "eligible_for_review", rollbackTargetId: f.target.id,
    rollbackSnapshotDigest: f.target.snapshotDigest, publication: "not_run", deployment: "not_run", financialUseApproval: "not_run" });
  await expect(assessRelease(f.plan, { ...f.actor, tenantId: "tenant-b" }, f.ports, f.now)).rejects.toThrow("not_found");
});
for (const mode of ["other_source", "other_artifact", "other_config", "missing_report", "zero_tests", "skipped_tests", "dependency_native_report", "stub_proof", "memory_smoke", "fixture_restore", "missing_notice", "substituted_inventory", "substituted_package_identity", "unknown_rights", "wrong_rollback", "missing_migrations", "wrong_rollback_migrations"])
  it(`blocks ${mode}`, async () => {
    const f = await fixture();
    if (mode === "other_source") f.evidence[0].sourceRevision = "f".repeat(40);
    if (mode === "other_artifact") f.evidence[0].artifactDigest = "f".repeat(64);
    if (mode === "other_config") f.evidence[0].configurationDigest = "f".repeat(64);
    if (mode === "missing_report") f.evidence.pop();
    if (mode === "zero_tests") f.evidence[0].counts = { collected: 0, passed: 0, failed: 0, skipped: 0 };
    if (mode === "skipped_tests") f.evidence[0].counts = { collected: 1, passed: 0, failed: 0, skipped: 1 };
    if (mode === "dependency_native_report") f.evidence.find((e) => e.kind === "genuine_verifier")!.executionScope = "dependency_only";
    if (mode === "stub_proof") f.evidence.find((e) => e.kind === "genuine_verifier")!.genuine!.backend = "deterministic_stub";
    if (mode === "memory_smoke") f.evidence.find((e) => e.kind === "smoke")!.persistence = "memory";
    if (mode === "fixture_restore") f.evidence.find((e) => e.kind === "recovery")!.executionScope = "fixture_only";
    if (mode === "missing_notice") f.inventory.components[0].requiredTexts[0].path = "MISSING-NOTICE";
    if (mode === "substituted_inventory") f.inventory.id = "other-inventory";
    if (mode === "substituted_package_identity") f.inventory.candidate = { ...f.inventory.candidate, id: "other-package" };
    if (mode === "unknown_rights") f.ports.rights.decision = () => undefined;
    if (mode === "missing_migrations") f.evidence.find((e) => e.kind === "recovery")!.migrationManifestDigest = null;
    if (mode === "wrong_rollback_migrations") f.evidence.find((e) => e.kind === "rollback")!.migrationManifestDigest = f.policy.migrationManifestDigest;
    if (mode === "wrong_rollback") f.evidence.find((e) => e.kind === "rollback")!.rollbackTargetId = "other-release";
    expect((await assessRelease(f.plan, f.actor, f.ports, f.now)).status).toBe("blocked");
  });
it("blocks even matching passing reports when the rollback target cannot be resolved today", async () => {
  const f = await fixture();
  f.ports.resolveRollbackTarget = async () => undefined;
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked",
    failures: [expect.objectContaining({ gate: "rollback" })],
    publication: "not_run", deployment: "not_run", financialUseApproval: "not_run",
  });
});
it("blocks a broker that has no current rollback resolver", async () => {
  const f = await fixture();
  delete f.ports.resolveRollbackTarget;
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", rollbackSnapshotDigest: null, failures: [expect.objectContaining({ gate: "rollback" })],
  });
});

it.each(["id", "scope", "migrationManifestDigest"] as const)("rejects a substituted rollback target %s", async (field) => {
  const f = await fixture();
  const patch = {
    id: { id: "unapproved-release" },
    scope: { scope: { ...scope, projectId: "another-project" } },
    migrationManifestDigest: { migrationManifestDigest: f.policy.migrationManifestDigest },
  }[field];
  f.ports.resolveRollbackTarget = async () => ({ ...f.target, ...patch });
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", rollbackSnapshotDigest: null, failures: [expect.objectContaining({ gate: "rollback" })],
  });
});

it.each([
  ["recovery", "rollbackSnapshotDigest"], ["rollback", "rollbackSnapshotDigest"],
  ["recovery", "stateDigest"], ["rollback", "auditDigest"],
] as const)("blocks %s evidence with a substituted %s", async (kind, field) => {
  const f = await fixture();
  f.evidence.find((record) => record.kind === kind)![field] = "f".repeat(64);
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", failures: [expect.objectContaining({ gate: kind })],
  });
});

it.each(["artifact", "configuration"] as const)("blocks wrong %s bytes of the approved length", async (kind) => {
  const f = await fixture();
  const read = f.ports.readArtifact;
  f.ports.readArtifact = async (id, limit, authorization) => {
    const bytes = await read(id, limit, authorization);
    return id === f.plan[kind].id ? bytes?.slice().reverse() : bytes;
  };
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", failures: [expect.objectContaining({ gate: kind })],
  });
});

it("blocks exact candidate evidence from a prior build", async () => {
  const f = await fixture();
  f.evidence.find((record) => record.kind === "smoke")!.buildId = "prior-build";
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", failures: [expect.objectContaining({ gate: "smoke" })],
  });
});

it("blocks old evidence that matches the exact candidate", async () => {
  const f = await fixture();
  f.evidence.find((record) => record.kind === "smoke")!.observedAt = "2026-11-30T23:59:59Z";
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", failures: [{ gate: "smoke", reason: "report is older than the approved evidence age limit" }],
  });
});

it("blocks a policy with no approved evidence age limit", async () => {
  const f = await fixture();
  Reflect.deleteProperty(f.policy, "maxEvidenceAgeSeconds");
  f.plan.policyDigest = await digest("release-policy", f.policy);
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", failures: expect.arrayContaining([expect.objectContaining({ gate: "policy" })]),
  });
});

it("identifies a plan-listed report that the broker cannot resolve", async () => {
  const f = await fixture();
  f.ports.evidence = (id) => f.evidence.find((record) => record.id === id && id !== "smoke");
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", failures: [
      { gate: "evidence", reason: "required immutable report absent or malformed" },
      { gate: "smoke", reason: "exactly one unambiguous accepted report is required" },
    ],
  });
});

it("blocks configuration bytes whose digest the current policy does not approve", async () => {
  const f = await fixture();
  f.policy.approvedConfigurationDigest = "f".repeat(64);
  f.plan.policyDigest = await digest("release-policy", f.policy);
  expect(await assessRelease(f.plan, f.actor, f.ports, f.now)).toMatchObject({
    status: "blocked", failures: [expect.objectContaining({ gate: "policy" })],
  });
});
it("never promotes numeric verification to an application-round proof", async () => {
  const f = await fixture(); f.policy.requiredProofScope = "application_round" as any;
  f.plan.policyDigest = await digest("release-policy", f.policy); f.evidence.find((e) => e.kind === "genuine_verifier")!.proofScope = "application_round";
  expect((await assessRelease(f.plan, f.actor, f.ports, f.now)).status).toBe("blocked");
});
it("records controlled failed-rollout recovery without claiming actual Postgres validation", async () => {
  let broken = true;
  const driver = { kind: "test_double" as const, backup: async () => ({ snapshotId: "snapshot", stateDigest: "a".repeat(64), auditDigest: "b".repeat(64) }), restore: async () => {},
    reconcile: async () => ({ stateDigest: (broken ? "c" : "a").repeat(64), auditDigest: "b".repeat(64) }), rollback: async () => { broken = false; } };
  const result = await exerciseRecovery(driver, "release-validation-fixture", "prior-release");
  expect(result.status).toBe("failed"); expect(result.executionScope).toBe("fixture_only"); expect(result).toHaveProperty("recovery", "restored");
  expect((await exerciseRecovery(undefined, "release-validation-fixture", "prior-release")).status).toBe("blocked");
  await expect(exerciseRecovery(driver, "production", "prior-release")).rejects.toThrow("isolated recovery target required");
});
