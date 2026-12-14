import { expect, it } from "vitest";
import { DOMAIN_VERSION, bytesDigest, digest } from "./common";
import { assessDistribution, type RightsResolver } from "./components";
import { scope, admission } from "./fixtures";
const publisher = { ...admission, permissions: [...admission.permissions, "artifacts:publish"] };

async function fixture() {
  const archive = new TextEncoder().encode("trusted-reader-synthetic-package");
  const artifactDigest = await bytesDigest(archive);
  const content = new TextEncoder().encode("synthetic-code"); const license = new TextEncoder().encode("synthetic-license");
  const files = [{ path: "app.bin", sha256: await bytesDigest(content), bytes: content.length, componentIds: ["code-1"] }, { path: "LICENSE", sha256: await bytesDigest(license), bytes: license.length, componentIds: ["code-1"] }];
  const component = { id: "code-1", name: "synthetic", kind: "code" as const, version: "v1", scope, source: { repository: "https://example.com/synthetic", revision: "a".repeat(40), artifactDigest: files[0].sha256, path: "app.bin" }, payloadPaths: ["app.bin"], embeddedIn: null, softwareLicenseExpression: "Apache-2.0", requiredTexts: [{ path: "LICENSE", sha256: files[1].sha256, role: "license" }], intendedUses: ["redistribute_code"], rightsDecisionId: "decision-1", datasetPolicyDigest: null, limitations: ["Synthetic permission fixture, not legal review."] };
  const inventory = { schemaVersion: DOMAIN_VERSION, id: "inventory-1", sourceRevision: "a".repeat(40), candidate: { id: "candidate-1", sha256: artifactDigest, bytes: archive.length, mediaType: "application/x-tar" }, components: [component], files };
  const scan = { artifactDigest, artifactBytes: archive.length, files: files.map(({ path, sha256, bytes }) => ({ path, sha256, bytes })) };
  const decision = { id: "decision-1", componentId: component.id, artifactDigest, category: "software" as const, uses: ["redistribute_code" as const], expiresAt: "2027-01-01T00:00:00Z", status: "approved" as const };
  const rights: RightsResolver = { decision: () => decision, datasetPolicy: () => undefined };
  return { inventory, scan, decision, rights, now: "2026-12-01T00:00:00Z" };
}
it("checks exact file/notice bytes and a separately approved component decision", async () => {
  const { inventory, scan, rights, now } = await fixture();
  expect((await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher)).status).toBe("metadata_and_permissions_accepted");
  await expect(assessDistribution(inventory, { scan: async () => scan }, rights, now, { ...publisher, tenantId: "tenant-b" })).rejects.toThrow("not_found");
});
it.each(["   ", " NOASSERTION ", "\tUNKNOWN\n", " NONE "])(
  "blocks an unresolved software license expression %j even when the separate rights decision is approved",
  async (expression) => {
    const { inventory, scan, rights, now } = await fixture();
    inventory.components[0].softwareLicenseExpression = expression;
    const decision = await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher);
    expect(decision).toMatchObject({ status: "blocked", failures: [
      { componentId: "code-1", reason: "software_license_unresolved" },
    ] });
  },
);
it.each(["license", "notice", "attribution"])("refuses an exact but empty required %s file", async (role) => {
  const { inventory, scan, rights, now } = await fixture();
  const path = role === "license" ? "LICENSE" : role.toUpperCase();
  const empty = { path, sha256: await bytesDigest(new Uint8Array()), bytes: 0 };
  inventory.files = [...inventory.files.filter((file) => file.path !== path), { ...empty, componentIds: ["code-1"] }];
  scan.files = [...scan.files.filter((file) => file.path !== path), empty];
  const texts = inventory.components[0].requiredTexts.filter((text) => text.path !== path);
  inventory.components[0].requiredTexts = [...texts, { path, sha256: empty.sha256, role }];
  const decision = await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher);
  expect(decision).toMatchObject({ status: "blocked", failures: [
    { componentId: "code-1", reason: "required_license_notice_or_attribution_missing" },
  ] });
});
it("reports a component's required notice missing when the inventory still claims it is present", async () => {
  const { inventory, scan, rights, now } = await fixture();
  scan.files = scan.files.filter((file) => file.path !== "LICENSE");
  const result = await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher);
  expect(result).toMatchObject({ status: "blocked", failures: [
    { componentId: null, reason: "declared_file_absent_from_artifact" },
    { componentId: "code-1", reason: "required_license_notice_or_attribution_missing" },
  ] });
});
for (const mode of ["missing_notice", "changed_candidate", "extra_private_file", "unknown_license", "missing_rights", "wrong_artifact_rights", "invalid_expiry"])
  it(`blocks ${mode}`, async () => {
    const { inventory, scan, decision, rights, now } = await fixture();
    if (mode === "missing_notice") inventory.files = inventory.files.filter((f) => f.path !== "LICENSE");
    if (mode === "changed_candidate") scan.artifactDigest = "f".repeat(64);
    if (mode === "extra_private_file") scan.files.push({ path: "witness.bin", sha256: "b".repeat(64), bytes: 1 });
    if (mode === "unknown_license") inventory.components[0].softwareLicenseExpression = null as any;
    if (mode === "missing_rights") rights.decision = () => undefined;
    if (mode === "wrong_artifact_rights") decision.artifactDigest = "c".repeat(64);
    if (mode === "invalid_expiry") decision.expiresAt = "not-a-timestamp";
    expect((await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher)).status).toBe("blocked");
  });
it("blocks an exact redistribution decision with unresolved status after the fixture notice passes", async () => {
  const { inventory, scan, decision, rights, now } = await fixture();
  rights.decision = () => ({ ...decision, status: "unresolved" });
  expect(await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher)).toMatchObject({
    status: "blocked", failures: [{ componentId: "code-1", reason: "exact_component_rights_unresolved_or_prohibited" }],
  });
});
it("never derives data or model-distribution permission from Apache code metadata", async () => {
  const { inventory, scan, rights, now } = await fixture();
  for (const kind of ["dataset", "model_weights", "private_manuscript", "witness"] as const) {
    const candidate = structuredClone(inventory); candidate.components[0].kind = kind as any;
    expect((await assessDistribution(candidate, { scan: async () => scan }, rights, now, publisher)).status).toBe("blocked");
  }
});
it("blocks stale or participant-local dataset rights even with an explicit code decision", async () => {
  const { inventory, scan, rights, now } = await fixture();
  const policy = { schemaVersion: DOMAIN_VERSION, id: "data-policy", datasetId: "dataset-1", scope, providerId: "provider-1", version: 1, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", revoked: false, permittedUses: ["marketplace_redistribution" as const], permittedOutputs: ["raw_records" as const], existingArtifactAction: "quarantine" as const, retentionUntil: "2027-01-01T00:00:00Z" };
  const component = inventory.components[0]; component.kind = "dataset" as any; component.datasetPolicyDigest = await digest("data-policy", policy) as any;
  rights.datasetPolicy = () => ({ policy, dataset: { schemaVersion: DOMAIN_VERSION, id: "dataset-1", scope, providerId: "provider-1", name: "synthetic", storageBoundary: "participant_local", fields: [{ name: "value", type: "number", unit: "USD" }] }, sourceContentDigest: component.source.artifactDigest });
  expect((await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher)).status).toBe("blocked");
});
// #92 criterion 2: an approved software (Apache-2.0) decision is not a model or content permission. Each case declares
// the kind's own distribution use, so the only finding left is the rights decision; the matching category is the control.
for (const [kind, use, category] of [["generated_artifact", "publish_evidence", "content"], ["public_evidence", "publish_evidence", "content"],
  ["model_weights", "redistribute_model", "model"]] as const)
  it(`does not let an approved Apache-2.0 software decision authorize ${kind}`, async () => {
    const { inventory, scan, decision, rights, now } = await fixture();
    const component = inventory.components[0];
    component.kind = kind as any; component.intendedUses = [use] as any;
    rights.decision = () => ({ ...decision, uses: [use] });
    expect(await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher)).toMatchObject({
      status: "blocked", failures: [{ componentId: "code-1", reason: "exact_component_rights_unresolved_or_prohibited" }],
    });
    rights.decision = () => ({ ...decision, uses: [use], category });
    expect((await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher)).status).toBe("metadata_and_permissions_accepted");
    rights.decision = () => ({ ...decision, uses: ["redistribute_code"], category });
    expect((await assessDistribution(inventory, { scan: async () => scan }, rights, now, publisher)).failures).toEqual([
      { componentId: "code-1", reason: "exact_component_rights_unresolved_or_prohibited" }]);
  });
