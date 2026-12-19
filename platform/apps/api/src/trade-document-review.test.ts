import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, expect, it } from "vitest";
import { DatasetRepository } from "@gefi/schemas/domain/datasets";
import { ManifestRepository, buildManifest } from "@gefi/schemas/domain/manifests";
import { bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { admission, scope, manifestBody, createdAt } from "@gefi/schemas/domain/fixtures";
import { createTradeReviewWorker, prepareTradeDocumentReview, TradeReviewResult, type TradeReviewSources, type TradeReviewWorker } from "./trade-document-review.js";

let worker: TradeReviewWorker;
let input: Uint8Array;
beforeAll(async () => {
  const python = process.env.GEFI_TEST_PYTHON ?? execFileSync("python3", ["-c", "import sys;print(sys.executable)"], { encoding: "utf8" }).trim();
  worker = await createTradeReviewWorker(python);
  input = await readFile(new URL("../../../services/quant-engine/tests/reference_studies/trade-document-review-1.0.0-input.json", import.meta.url));
});

/** Real shared reference repositories plus actual pinned stdlib Python process.
 * Durable PostgreSQL/HTTP activation is deliberately not asserted by these tests. */
async function fixture(boundary: "tenant" | "participant_local" = "tenant") {
  const data = new DatasetRepository(), runs = new ManifestRepository();
  let access: Admission = structuredClone(admission);
  const dataset = data.register(admission, { schemaVersion: "gefi.domain.v1", id: "trade-docs", scope, providerId: "provider-1", name: "Synthetic OCR fixture", storageBoundary: boundary, fields: [{ name: "observations", type: "string", unit: "OCR JSON" }] });
  const policy = { schemaVersion: "gefi.domain.v1" as const, id: "policy-1", datasetId: dataset.id, scope, providerId: dataset.providerId, version: 1,
    validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", retentionUntil: "2027-01-01T00:00:00Z", revoked: false,
    permittedUses: ["derived_artifact" as const], permittedOutputs: ["raw_records" as const, "derived_artifact" as const], existingArtifactAction: "quarantine" as const };
  const policyDigest = await data.policy(admission, policy);
  const snapshot = await data.snapshot(admission, { schemaVersion: "gefi.domain.v1", id: "snapshot-1", datasetId: dataset.id, scope, providerId: dataset.providerId,
    contentDigest: await bytesDigest(input), schemaDigest: await digest("data-schema", dataset.fields), policyDigest, asOf: "2026-12-01T00:00:00Z",
    interval: { start: "2026-01-01T00:00:00Z", end: "2026-12-01T00:00:00Z" }, records: [{ id: "source", eventTime: "2026-03-01T00:00:00Z", availableAt: "2026-03-02T00:00:00Z", vintageId: "v1" }],
    quality: [{ checkId: "synthetic-shape", status: "passed", limitation: "Authored fixture only; no independent document labels." }], parentSnapshotId: null, correctionReason: null });
  const manifest = await buildManifest({ ...manifestBody, ceilings: { ...manifestBody.ceilings, artifactBytes: 2 * 1024 * 1024 } });
  await runs.admit(admission, manifest);
  runs.attempt(admission, { id: "source-attempt", runId: "source-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  const receipt = await runs.recordOutput(admission, { id: "source-receipt", scope, runId: "source-run", attemptId: "source-attempt", manifestId: manifest.manifestId,
    modelVersionId: manifest.body.modelVersionId, artifact: { id: "ocr-fixture", mediaType: "application/json", bytes: input.length, sha256: await bytesDigest(input) }, createdAt }, input);
  const counters = { reads: 0, executions: 0 };
  const sources: TradeReviewSources = {
    admission: async () => structuredClone(access),
    datasets: {
      resolve: async (_scope, id) => data.resolve(access, id),
      admitUse: async (_scope, id, use, output) => {
        const decision = await data.admitUse(access, id, use, output, "2026-12-07T00:00:00Z");
        if (decision.status !== "permitted" || !decision.boundary || !decision.snapshotDigest || !decision.currentPolicyDigest) return { status: "blocked" as const, reason: "source_use_not_permitted" };
        return { status: "permitted", boundary: decision.boundary, permittedOutput: output, binding: { datasetId: dataset.id, snapshotId: id,
          snapshotDigest: decision.snapshotDigest, schemaDigest: snapshot.body.schemaDigest, policyDigest: decision.currentPolicyDigest } };
      },
    },
    receipt: async (_scope, id) => runs.receipt(access, id),
    readPermittedArtifact: async () => { counters.reads++; return Uint8Array.from(input); },
  };
  const wrapped = { ...worker, run: async (bytes: Uint8Array) => { counters.executions++; return worker.run(bytes); } };
  const request = { scope, snapshotId: "snapshot-1", sourceReceiptId: "source-receipt" };
  return { sources, wrapped, counters, request, receipt, data, snapshot,
    revoke: () => data.policy(admission, { ...policy, id: "policy-2", version: 2, revoked: true }),
    restrict: () => { access = { ...access, permissions: [] }; } };
}

it("runs the pinned real Python process from a permitted bound source and prepares exact private draft bytes", async () => {
  const f = await fixture(); const result = await prepareTradeDocumentReview(f.sources, f.wrapped, f.request);
  expect(f.counters).toEqual({ reads: 1, executions: 1 });
  expect(result.state).toBe("prepared_private_draft"); expect(result.approval).toBe("not_recorded");
  expect(result.artifact.sha256).toBe(await bytesDigest(result.bytes));
  expect(result.sourceSnapshotDigest).toBe(f.snapshot.snapshotDigest);
  const report = JSON.parse(Buffer.from(result.bytes).toString());
  expect(report.fieldEvidence).toHaveLength(13); expect(report.documentStatus).toBe("no_discrepancy_detected");
  expect(report.reviewState).toBe("draft"); expect(report.experimentStatus).toBe("not_run");
  expect(worker.sourceDigest).toMatch(/^[a-f0-9]{64}$/); expect(worker.environmentDigest).toMatch(/^[a-f0-9]{64}$/);
  if (process.env.GEFI_TRADE_EVIDENCE_DIR) {
    const dir = process.env.GEFI_TRADE_EVIDENCE_DIR;
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "prepared-reference-draft.json"), result.bytes);
    const { bytes: _bytes, ...identity } = result;
    await writeFile(join(dir, "prepared-reference-identity.json"), canonical({ ...identity, scope: "Synthetic shared reference repositories and real pinned Python process; no PostgreSQL/HTTP admission." }) + "\n");
  }
});
it("rejects foreign scope and missing current grants before artifact read or execution", async () => {
  for (const mutate of [(f: Awaited<ReturnType<typeof fixture>>) => ({ ...f.request, scope: { ...scope, tenantId: "foreign" } }),
    (f: Awaited<ReturnType<typeof fixture>>) => { f.restrict(); return f.request; }]) {
    const f = await fixture(); await expect(prepareTradeDocumentReview(f.sources, f.wrapped, mutate(f))).rejects.toThrow();
    expect(f.counters).toEqual({ reads: 0, executions: 0 });
  }
});
it("does not consume participant-local raw document bytes or revoked rights", async () => {
  const local = await fixture("participant_local"); await expect(prepareTradeDocumentReview(local.sources, local.wrapped, local.request)).rejects.toThrow("trade_review_source_use_denied");
  const revoked = await fixture(); await revoked.revoke(); await expect(prepareTradeDocumentReview(revoked.sources, revoked.wrapped, revoked.request)).rejects.toThrow("trade_review_source_use_denied");
  expect(local.counters.executions + revoked.counters.executions).toBe(0);
});
it("refuses substituted source bytes before Python begins", async () => {
  const f = await fixture(); f.sources.readPermittedArtifact = async () => Buffer.from("private substituted input");
  await expect(prepareTradeDocumentReview(f.sources, f.wrapped, f.request)).rejects.toThrow("trade_review_source_bytes_changed");
  expect(f.counters.executions).toBe(0);
});
it("requires the owner-resolved receipt and snapshot to name the same exact artifact", async () => {
  const f = await fixture(); f.sources.receipt = async () => ({ ...f.receipt, artifact: { ...f.receipt.artifact, sha256: "0".repeat(64) } });
  await expect(prepareTradeDocumentReview(f.sources, f.wrapped, f.request)).rejects.toThrow("trade_review_source_binding");
  expect(f.counters).toEqual({ reads: 0, executions: 0 });
});
it("rechecks revocation after read and prevents execution", async () => {
  const f = await fixture(); f.sources.readPermittedArtifact = async () => { await f.revoke(); return input; };
  await expect(prepareTradeDocumentReview(f.sources, f.wrapped, f.request)).rejects.toThrow("trade_review_source_use_denied");
  expect(f.counters.executions).toBe(0);
});
it("withholds prepared results when rights are revoked during real Python work", async () => {
  const f = await fixture(); const original = f.wrapped.run;
  f.wrapped.run = async b => { const result = await original(b); await f.revoke(); return result; };
  await expect(prepareTradeDocumentReview(f.sources, f.wrapped, f.request)).rejects.toThrow("trade_review_source_use_denied");
  expect(f.counters.executions).toBe(1);
});
it("bounds the process, validates its output and withholds private tracebacks", async () => {
  await expect(worker.run(Buffer.from('{"private_document":"DO_NOT_EXPOSE"}'))).rejects.toThrow(/^trade_review_execution_failed$/);
  const f = await fixture(); f.wrapped.run = async () => Buffer.from('{"reviewState":"approved"}');
  await expect(prepareTradeDocumentReview(f.sources, f.wrapped, f.request)).rejects.toThrow();
  await expect(worker.run(new Uint8Array(2 * 1024 * 1024 + 1))).rejects.toThrow("trade_review_input_limit");
});
it("refuses URL, content and permission fields supplied outside the ID-only consumption contract", async () => {
  const f = await fixture();
  await expect(prepareTradeDocumentReview(f.sources, f.wrapped, { ...f.request, uri: "https://private.test/document", verified: true })).rejects.toThrow();
  expect(f.counters).toEqual({ reads: 0, executions: 0 });
});
it("holds the adapter's draft contract to the declared closed output schema", async () => {
  const declaration = JSON.parse(await readFile(new URL("../../../services/quant-engine/declarations/trade-document-review-1.0.0.json", import.meta.url), "utf8"));
  expect(declaration.outputSchema.additionalProperties).toBe(false);
  expect(Object.keys(TradeReviewResult.shape).sort()).toEqual([...declaration.outputSchema.required].sort());
  expect(Object.keys(declaration.outputSchema.properties).sort()).toEqual([...declaration.outputSchema.required].sort());
});
it("refuses worker drafts that add automation or authority claims, or drop source identity and limitations", async () => {
  const real = JSON.parse(Buffer.from(await worker.run(input)).toString());
  expect(real.sourceIdentity).toBe("caller_declared_ocr_and_page_metadata");
  expect(real.limitations.length).toBeGreaterThan(0);
  const { sourceIdentity: _s, ...noSource } = real;
  const { limitations: _l, ...noLimitations } = real;
  const { configurationSha256: _c, ...noConfiguration } = real;
  for (const altered of [
    { ...real, sanctionsScreening: "clear" },
    { ...real, automatedDecision: "approve_presentation" },
    { ...real, reviewerOutcome: { reviewer: "synthetic", decision: "accepted" } },
    { ...real, sourceIdentity: "registry_verified" },
    noSource, noLimitations, noConfiguration,
  ]) {
    const f = await fixture(); f.wrapped.run = async () => Buffer.from(JSON.stringify(altered));
    await expect(prepareTradeDocumentReview(f.sources, f.wrapped, f.request)).rejects.toThrow();
  }
  const f = await fixture(); const prepared = await prepareTradeDocumentReview(f.sources, f.wrapped, f.request);
  const draft = JSON.parse(Buffer.from(prepared.bytes).toString());
  expect(draft.sourceIdentity).toBe("caller_declared_ocr_and_page_metadata");
  expect(draft.limitations).toEqual(real.limitations);
  expect(Object.keys(draft).sort()).toEqual(Object.keys(real).sort());
});
