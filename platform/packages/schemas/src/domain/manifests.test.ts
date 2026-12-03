import { describe, expect, it } from "vitest";
import { buildManifest, verifyManifest, ManifestRepository } from "./manifests";
import { admission, artifact, createdAt, manifestBody } from "./fixtures";
import { bytesDigest } from "./common";
import example from "../../../../domain/examples/run-manifest.v1.json";

describe("immutable run admission and receipts", () => {
  it("accepts the published v1 consumer example and verifies its output bytes", async () => {
    const repository = new ManifestRepository();
    expect(await repository.admit(admission, example.manifest)).toEqual(example.manifest);
    expect(repository.attempt(admission, example.attempt)).toEqual(example.attempt);
    const bytes = new TextEncoder().encode(example.outputUtf8);
    expect(await repository.recordOutput(admission, example.receipt, bytes)).toEqual(example.receipt);
  });

  for (const key of ["sourceRevision", "sourceDigest", "environmentDigest", "modelVersionId", "numericalSemanticsId", "parameters", "ceilings", "policies", "datasets", "transforms", "requestedAssurance"] as const)
    it(`binds execution-defining ${key}`, async () => {
      const baseline = await buildManifest(manifestBody);
      const changes = { sourceRevision: "d".repeat(40), sourceDigest: "d".repeat(64), environmentDigest: "d".repeat(64), modelVersionId: "version-2", numericalSemanticsId: "semantics-2", parameters: { seed: 43 }, ceilings: { ...manifestBody.ceilings, wallSeconds: 11 }, policies: ["d".repeat(64)], datasets: [{ datasetId: "data-1", snapshotId: "snapshot-1", snapshotDigest: "d".repeat(64), schemaDigest: "e".repeat(64), policyDigest: "f".repeat(64) }], transforms: [artifact], requestedAssurance: "genuine_proof" };
      const changed = await buildManifest({ ...manifestBody, [key]: changes[key] });
      expect(changed.manifestId).not.toBe(baseline.manifestId);
      await expect(verifyManifest({ ...baseline, body: changed.body })).rejects.toThrow("manifest_digest_mismatch");
    });
  it("connects manifest, retry lineage, output bytes and receipt without accepting caller success", async () => {
    const repository = new ManifestRepository();
    const manifest = await repository.admit(admission, await buildManifest(manifestBody));
    repository.attempt(admission, { id: "attempt-1", runId: "run-1", manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
    repository.attempt(admission, { id: "attempt-2", runId: "run-1", manifestId: manifest.manifestId, parentAttemptId: "attempt-1", createdAt });
    const bytes = new TextEncoder().encode("output");
    const receipt = { id: "receipt-1", scope: manifestBody.scope, runId: "run-1", attemptId: "attempt-2", manifestId: manifest.manifestId, modelVersionId: manifestBody.modelVersionId, artifact: { ...artifact, bytes: bytes.length, sha256: await bytesDigest(bytes) }, createdAt };
    await expect(repository.recordOutput(admission, { ...receipt, passed: true }, bytes)).rejects.toThrow();
    await expect(repository.recordOutput(admission, receipt, new TextEncoder().encode("tamper"))).rejects.toThrow();
    await repository.recordOutput(admission, receipt, bytes);
    expect(repository.receipt(admission, receipt.id).artifact.sha256).toBe(await bytesDigest(bytes));
    expect(repository.lineage(admission, manifest.manifestId).map((a) => a.id)).toEqual(["attempt-1", "attempt-2"]);
    expect(() => repository.receipt({ ...admission, tenantId: "tenant-b" }, receipt.id)).toThrow("not_found");
    await expect(repository.recordOutput(admission, receipt, bytes)).rejects.toThrow("receipt_exists");
  });
  it("rejects stale versions, forged lineage and unauthorized admission", async () => {
    const repository = new ManifestRepository();
    const manifest = await buildManifest(manifestBody);
    await expect(repository.admit({ ...admission, projectIds: [] }, manifest)).rejects.toThrow("not_found");
    await repository.admit(admission, manifest);
    expect(() => repository.attempt(admission, { id: "attempt-1", runId: "run-1", manifestId: manifest.manifestId, parentAttemptId: "missing", createdAt })).toThrow("invalid_attempt_lineage");
  });
});
