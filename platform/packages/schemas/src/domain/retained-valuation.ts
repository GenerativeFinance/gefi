import { z } from "zod";
import { Digest, Id, Scope, bytesDigest, canonical, immutable } from "./common";
import { Attempt, OutputReceipt, manifestVersion, verifyManifest } from "./manifests";

const ValuationAnchor = z.strictObject({
  scope: Scope,
  receiptId: Id,
  attemptSha256: Digest,
  manifestId: Digest,
  artifactSha256: Digest,
});

const ValuationArtifact = z.strictObject({
  runId: Id,
  attemptId: Id,
  manifestId: Digest,
  modelVersionId: Id,
  output: z.record(z.string(), z.json()),
});

export type RetainedValuation = {
  manifest: unknown;
  attempt: unknown;
  receipt: unknown;
  bytes: Uint8Array | null;
  /** Values obtained from an independently authorized record, external to these bytes. */
  anchor: z.infer<typeof ValuationAnchor>;
};

/** Read the monetary output already stored by catalogue_valuation_v1. */
export async function readRetainedValuation(records: RetainedValuation) {
  const anchor = ValuationAnchor.parse(records.anchor);
  const receipt = OutputReceipt.parse(records.receipt);
  const attempt = Attempt.parse(records.attempt);
  const manifest = await verifyManifest(records.manifest);
  const body = manifest.body;
  const attemptSha256 = await bytesDigest(new TextEncoder().encode(canonical(attempt)));
  if (body.parameters.execution !== "catalogue_valuation_v1") throw new Error("valuation_execution_unsupported");
  if (canonical(anchor.scope) !== canonical(receipt.scope) || canonical(body.scope) !== canonical(receipt.scope)
    || anchor.receiptId !== receipt.id || anchor.manifestId !== manifest.manifestId || anchor.artifactSha256 !== receipt.artifact.sha256
    || anchor.attemptSha256 !== attemptSha256
    || receipt.manifestId !== manifest.manifestId || attempt.manifestId !== manifest.manifestId
    || receipt.runId !== attempt.runId || receipt.attemptId !== attempt.id || receipt.modelVersionId !== body.modelVersionId) {
    throw new Error("valuation_evidence_binding_mismatch");
  }
  if (!records.bytes) throw new Error("valuation_artifact_bytes_missing");
  if (receipt.artifact.mediaType !== "application/json" || receipt.artifact.bytes > body.ceilings.artifactBytes
    || receipt.artifact.bytes !== records.bytes.byteLength) throw new Error("valuation_artifact_identity_mismatch");
  const bytes = new Uint8Array(records.bytes);
  if (await bytesDigest(bytes) !== receipt.artifact.sha256) throw new Error("valuation_artifact_identity_mismatch");
  let artifact: z.infer<typeof ValuationArtifact>;
  try {
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    artifact = ValuationArtifact.parse(JSON.parse(raw));
    if (canonical(artifact) !== raw) throw new Error("noncanonical");
  } catch {
    throw new Error("valuation_artifact_invalid");
  }
  if (artifact.runId !== receipt.runId || artifact.attemptId !== receipt.attemptId
    || artifact.manifestId !== receipt.manifestId || artifact.modelVersionId !== receipt.modelVersionId) {
    throw new Error("valuation_artifact_binding_mismatch");
  }
  return immutable({
    mode: "retrieve_evidence" as const,
    executed: false as const,
    proofAssurance: "not_evaluated" as const,
    requestedAssurance: body.requestedAssurance,
    manifestVersion: manifestVersion(manifest),
    cutoff: "cutoff" in body ? body.cutoff : null,
    inputOrigins: "inputs" in body ? body.inputs : null,
    sourceRevision: body.sourceRevision,
    scope: body.scope,
    receiptId: receipt.id,
    manifestId: manifest.manifestId,
    runId: receipt.runId,
    attemptId: attempt.id,
    parentAttemptId: attempt.parentAttemptId,
    createdAt: attempt.createdAt,
    artifactSha256: receipt.artifact.sha256,
    output: artifact.output,
  });
}

/** Compare retained payloads from two already recorded attempts under the same manifest. */
export async function compareRetainedValuations(original: RetainedValuation, candidate: RetainedValuation) {
  const [before, after] = await Promise.all([readRetainedValuation(original), readRetainedValuation(candidate)]);
  if (before.manifestId !== after.manifestId || before.runId !== after.runId || before.attemptId === after.attemptId
    || before.receiptId === after.receiptId || after.parentAttemptId !== before.attemptId
    || Date.parse(after.createdAt) < Date.parse(before.createdAt)) {
    throw new Error("valuation_attempts_not_comparable");
  }
  const fields = [...new Set([...Object.keys(before.output), ...Object.keys(after.output)])].sort();
  const firstDifferentField = fields.find((key) =>
    !Object.hasOwn(before.output, key) || !Object.hasOwn(after.output, key)
    || canonical(before.output[key]) !== canonical(after.output[key])) ?? null;
  return {
    mode: "retained_payload_comparison" as const,
    executed: false as const,
    proofAssurance: "not_evaluated" as const,
    manifestId: before.manifestId,
    originalAttemptId: before.attemptId,
    candidateAttemptId: after.attemptId,
    originalArtifactSha256: before.artifactSha256,
    candidateArtifactSha256: after.artifactSha256,
    payloadMatch: firstDifferentField === null,
    firstDifferentField,
  };
}
