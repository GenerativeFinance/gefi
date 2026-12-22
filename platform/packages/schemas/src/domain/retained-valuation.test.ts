import { describe, expect, it } from "vitest";
import { bytesDigest, canonical } from "./common";
import { artifact, createdAt, manifestBody } from "./fixtures";
import { MANIFEST_V2, buildManifest, buildManifestV2, type RunManifest } from "./manifests";
import { compareRetainedValuations, readRetainedValuation, type RetainedValuation } from "./retained-valuation";

const modelBody = { ...manifestBody, parameters: { execution: "catalogue_valuation_v1" } };
const later = "2026-12-20T15:00:00Z";
const monetary = { currency: "USD", minorDigits: 2, perShareMinor: "12500", proceedsMinor: "9007199254740993" };

async function records(manifest: RunManifest, id: string, parent: string | null, output: unknown = monetary) {
  const attempt = { id, runId: "valuation-run", manifestId: manifest.manifestId, parentAttemptId: parent, createdAt: parent ? later : createdAt };
  const value = { runId: attempt.runId, manifestId: manifest.manifestId, attemptId: id, modelVersionId: manifest.body.modelVersionId, output };
  const bytes = new TextEncoder().encode(canonical(value));
  const sha256 = await bytesDigest(bytes);
  const receipt = {
    id: `${id}-receipt`, scope: manifest.body.scope, modelVersionId: manifest.body.modelVersionId, runId: attempt.runId,
    attemptId: id, manifestId: manifest.manifestId, createdAt: attempt.createdAt,
    artifact: { ...artifact, bytes: bytes.byteLength, mediaType: "application/json", sha256 },
  };
  const anchor = { scope: manifest.body.scope, receiptId: receipt.id, manifestId: manifest.manifestId, artifactSha256: sha256,
    attemptSha256: await bytesDigest(new TextEncoder().encode(canonical(attempt))) };
  return { manifest, attempt, receipt, bytes, anchor } satisfies RetainedValuation;
}

describe("offline retained valuation evidence", () => {
  it("verifies a v1 retained payload exactly and keeps unrecorded provenance visible", async () => {
    const pack = await records(await buildManifest(modelBody), "original", null);
    expect(await readRetainedValuation(pack)).toMatchObject({
      mode: "retrieve_evidence", executed: false, proofAssurance: "not_evaluated",
      manifestVersion: "v1", inputOrigins: null, output: monetary, artifactSha256: pack.anchor.artifactSha256,
    });
  });

  it("reads v2 input origin and cutoff metadata without assigning it on behalf of the producer", async () => {
    const manifest = await buildManifestV2({
      ...modelBody, datasets: [], manifestVersion: MANIFEST_V2, protocol: null, cutoff: null, split: null,
      randomness: { kind: "deterministic" }, dependencies: { kind: "lockfile", sha256: "c".repeat(64) },
      runtimeProfile: { interpreter: "python", executableSha256: "d".repeat(64), arch: "x86_64", platform: "linux", imageDigest: null },
      inputs: [{ name: "forecast", origin: "synthetic", sha256: "e".repeat(64), asOf: createdAt, dataset: null }],
    }, { datedInputs: ["forecast"] });
    expect(await readRetainedValuation(await records(manifest, "original", null))).toMatchObject({
      manifestVersion: "v2", inputOrigins: [{ name: "forecast", origin: "synthetic", asOf: createdAt }], output: monetary,
    });
  });

  it("refuses a replaced anchor, tenant, manifest, receipt identity or byte stream", async () => {
    const original = await records(await buildManifest(modelBody), "original", null);
    for (const pack of [
      { ...original, anchor: { ...original.anchor, artifactSha256: "0".repeat(64) } },
      { ...original, receipt: { ...original.receipt, scope: { ...original.receipt.scope, tenantId: "other-tenant" } } },
      { ...original, attempt: { ...original.attempt, runId: "other-run" } },
      { ...original, attempt: { ...original.attempt, parentAttemptId: "fabricated-parent" } },
    ]) await expect(readRetainedValuation(pack)).rejects.toThrow("valuation_evidence_binding_mismatch");
    await expect(readRetainedValuation({ ...original, manifest: { ...original.manifest, body: {
      ...original.manifest.body, environmentDigest: "0".repeat(64),
    } } })).rejects.toThrow("manifest_digest_mismatch");
    await expect(readRetainedValuation({ ...original, bytes: null })).rejects.toThrow("valuation_artifact_bytes_missing");

    const bytes = new Uint8Array(original.bytes);
    bytes[0] ^= 1;
    await expect(readRetainedValuation({ ...original, bytes })).rejects.toThrow("valuation_artifact_identity_mismatch");
  });

  it("refuses internally inconsistent or noncanonical bytes even when their admitted digest matches", async () => {
    const original = await records(await buildManifest(modelBody), "original", null);
    const value = JSON.parse(new TextDecoder().decode(original.bytes));
    for (const [raw, error] of [
      [canonical({ ...value, attemptId: "other" }), "valuation_artifact_binding_mismatch"],
      [canonical(value) + "\n", "valuation_artifact_invalid"],
    ] as const) {
      const bytes = new TextEncoder().encode(raw);
      const sha256 = await bytesDigest(bytes);
      await expect(readRetainedValuation({ ...original, bytes, anchor: { ...original.anchor, artifactSha256: sha256 },
        receipt: { ...original.receipt, artifact: { ...original.receipt.artifact, sha256, bytes: bytes.byteLength } } }))
        .rejects.toThrow(error);
    }
  });

  it("compares the payload of a linked attempt while keeping distinct artifact identities", async () => {
    const manifest = await buildManifest(modelBody);
    const original = await records(manifest, "original", null);
    const match = await records(manifest, "repeat", "original");
    expect(await compareRetainedValuations(original, match)).toMatchObject({
      mode: "retained_payload_comparison", executed: false, payloadMatch: true, firstDifferentField: null,
    });
    expect(match.anchor.artifactSha256).not.toBe(original.anchor.artifactSha256);

    const changed = await records(manifest, "repeat", "original", { ...monetary, perShareMinor: "12501" });
    expect(await compareRetainedValuations(original, changed)).toMatchObject({ payloadMatch: false, firstDifferentField: "perShareMinor" });
  });

  it("refuses an unrelated attempt or a changed environment even when reported amounts agree", async () => {
    const manifest = await buildManifest(modelBody);
    const original = await records(manifest, "original", null);
    const unrelated = await records(manifest, "repeat", "someone-else");
    const differentEnvironment = await buildManifest({ ...modelBody, environmentDigest: "0".repeat(64) });
    const changed = await records(differentEnvironment, "repeat", "original");
    for (const candidate of [original, unrelated, changed]) {
      await expect(compareRetainedValuations(original, candidate)).rejects.toThrow("valuation_attempts_not_comparable");
    }
  });
});
