import { z } from "zod";
import { Id, authorize, bytesDigest, digest, immutable, tenantKey, type Admission } from "./common";
import { ArtifactIdentity } from "./models";
import { ManifestRepository, buildManifest, type RunManifest } from "./manifests";

export type ReplayBinding = { receiptId: string; manifestId: string; originalAttemptId: string; inputDigest: string; contextDigest: string; settingsDigest: string; providerId: string; providerVersion: string; featureSnapshotDigest: string | null };
export type ReplayRunner = { id: string; modelVersionId: string; sourceRevision: string; sourceDigest: string; engine: z.infer<typeof ArtifactIdentity>; environmentDigest: string; deterministic: boolean;
  execute: (input: Uint8Array, context: Uint8Array, manifest: RunManifest) => Promise<Uint8Array> };
export type ReplayReceipt = { mode: "exact_replay" | "approximate_rerun"; status: "blocked" | "failed" | "passed" | "inconclusive";
  requestAttemptId: string; originalReceiptId: string; originalAttemptId: string; newAttemptId: string | null; manifestId: string; engineDigest: string | null;
  inputMatch: boolean | null; outputMatch: boolean | null; outputDigest: string | null; reason: string; limitations: string[] };

/** Execution adapter registry contains only existing/free authorized runners.
 * Session 01 persists bindings at original execution, before returning output,
 * enforces current rights and supplies approved byte retrieval/runtime limits.
 */
export class ReplayRepository {
  private readonly bindings = new Map<string, ReplayBinding>();
  private readonly runners = new Map<string, ReplayRunner>();
  private readonly receipts = new Map<string, ReplayReceipt>();
  constructor(private readonly runs: ManifestRepository, private readonly allowAccess: (context: Admission, manifest: RunManifest, operation: "retrieve" | "rerun") => boolean) {}
  registerRunner(runner: ReplayRunner): void {
    Id.parse(runner.id); ArtifactIdentity.parse(runner.engine);
    if (this.runners.has(runner.id)) throw new Error("runner_version_exists");
    this.runners.set(runner.id, Object.freeze({ ...runner, engine: immutable(runner.engine) }));
  }
  async bind(context: Admission, receiptId: string, input: Uint8Array, inferenceContext: Uint8Array, metadata: { providerId: string; providerVersion: string; featureSnapshotDigest: string | null }): Promise<ReplayBinding> {
    const receipt = this.runs.receipt(context, receiptId); const manifest = this.runs.get(context, receipt.manifestId);
    authorize(context, receipt.scope, "runs:write"); Id.parse(metadata.providerId); Id.parse(metadata.providerVersion);
    if ((manifest.body.datasets.length === 0) !== (metadata.featureSnapshotDigest === null) || manifest.body.datasets.length > 1 || (metadata.featureSnapshotDigest !== null && !manifest.body.datasets.some((d) => d.snapshotDigest === metadata.featureSnapshotDigest))) throw new Error("feature_snapshot_mismatch");
    const binding = { receiptId, manifestId: receipt.manifestId, originalAttemptId: receipt.attemptId, inputDigest: await bytesDigest(input), contextDigest: await bytesDigest(inferenceContext), settingsDigest: await digest("configuration", manifest.body.parameters), ...metadata };
    if (this.bindings.has(tenantKey(receipt.scope.tenantId, receiptId))) throw new Error("replay_binding_immutable");
    this.bindings.set(tenantKey(receipt.scope.tenantId, receiptId), immutable(binding)); return immutable(binding);
  }
  historical(context: Admission, receiptId: string) {
    const output = this.runs.receipt(context, receiptId); const manifest = this.runs.get(context, output.manifestId);
    if (!this.allowAccess(context, manifest, "retrieve")) throw new Error("source_policy_denied");
    return immutable({ mode: "retrieve_evidence" as const, executed: false, output, sourceRevision: manifest.body.sourceRevision,
      engine: manifest.body.engine, limitation: "Historical metadata retrieval is not computation or proof verification." });
  }
  async retrieveArtifact(context: Admission, receiptId: string, fetchPermittedBytes: (receiptId: string) => Promise<Uint8Array | undefined>) {
    const view = this.historical(context, receiptId);
    const bytes = await fetchPermittedBytes(receiptId);
    if (!bytes || bytes.length !== view.output.artifact.bytes || await bytesDigest(bytes) !== view.output.artifact.sha256) throw new Error("historical_artifact_unavailable_or_corrupt");
    return { ...view, artifactDigestVerified: true, bytes: new Uint8Array(bytes) };
  }
  async rerun(context: Admission, options: { mode: "exact_replay" | "approximate_rerun"; receiptId: string; runnerId: string; newAttemptId: string; derivedRunId: string; now: string }, input: Uint8Array, inferenceContext: Uint8Array): Promise<ReplayReceipt> {
    z.enum(["exact_replay", "approximate_rerun"]).parse(options.mode); Id.max(110).parse(options.newAttemptId); Id.parse(options.derivedRunId);
    const original = this.runs.receipt(context, options.receiptId); const originalManifest = this.runs.get(context, original.manifestId);
    authorize(context, original.scope, "runs:write");
    if (!this.allowAccess(context, originalManifest, "rerun")) throw new Error("rerun_policy_denied");
    const key = tenantKey(original.scope.tenantId, options.newAttemptId);
    if (this.receipts.has(key)) throw new Error("rerun_attempt_exists");
    const runner = this.runners.get(options.runnerId); const binding = this.bindings.get(tenantKey(original.scope.tenantId, original.id));
    const remember = (value: ReplayReceipt): ReplayReceipt => { this.receipts.set(key, immutable(value)); return immutable(value); };
    let receipt: ReplayReceipt = { mode: options.mode, status: "blocked", requestAttemptId: options.newAttemptId, originalReceiptId: original.id, originalAttemptId: original.attemptId, newAttemptId: null,
      manifestId: original.manifestId, engineDigest: runner?.engine.sha256 ?? null, inputMatch: null, outputMatch: null, outputDigest: null,
      reason: "backend_or_original_binding_unavailable", limitations: ["No echo fallback; output equality does not establish financial validity, privacy or proof acceptance."] };
    if (!runner || !binding) return remember(receipt);
    if (binding.inputDigest !== await bytesDigest(input) || binding.contextDigest !== await bytesDigest(inferenceContext)) return remember({ ...receipt, status: "failed", inputMatch: false, reason: "original_input_or_context_mismatch" });
    if (options.mode === "exact_replay" && (!runner.deterministic || runner.modelVersionId !== originalManifest.body.modelVersionId || runner.engine.sha256 !== originalManifest.body.engine.sha256 || runner.environmentDigest !== originalManifest.body.environmentDigest || runner.sourceRevision !== originalManifest.body.sourceRevision || runner.sourceDigest !== originalManifest.body.sourceDigest)) return remember({ ...receipt, inputMatch: true, reason: "exact_engine_environment_or_determinism_unavailable" });
    const manifest = options.mode === "exact_replay" ? originalManifest : await this.runs.admit(context, await buildManifest({ ...originalManifest.body, engine: runner.engine, modelVersionId: runner.modelVersionId, sourceRevision: runner.sourceRevision, sourceDigest: runner.sourceDigest, environmentDigest: runner.environmentDigest }));
    this.runs.attempt(context, { id: options.newAttemptId, runId: options.mode === "exact_replay" ? original.runId : options.derivedRunId,
      manifestId: manifest.manifestId, parentAttemptId: options.mode === "exact_replay" ? original.attemptId : null, createdAt: options.now });
    receipt = { ...receipt, manifestId: manifest.manifestId, newAttemptId: options.newAttemptId, inputMatch: true };
    this.receipts.set(key, immutable({ ...receipt, status: "inconclusive", reason: "execution_in_progress" }));
    try {
      const output = await runner.execute(new Uint8Array(input), new Uint8Array(inferenceContext), manifest);
      const outputDigest = await bytesDigest(output);
      await this.runs.recordOutput(context, { id: options.newAttemptId + "-output", scope: original.scope, runId: options.mode === "exact_replay" ? original.runId : options.derivedRunId, attemptId: options.newAttemptId,
        manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, artifact: { id: options.newAttemptId + "-artifact", sha256: outputDigest, bytes: output.length, mediaType: original.artifact.mediaType }, createdAt: options.now }, output);
      const matched = outputDigest === original.artifact.sha256;
      receipt = { ...receipt, outputDigest, outputMatch: options.mode === "exact_replay" ? matched : null,
        status: options.mode === "approximate_rerun" ? "inconclusive" : matched ? "passed" : "failed",
        reason: options.mode === "approximate_rerun" ? "new_attempt_no_exact_reproduction_claim" : matched ? "exact_output_digest_match" : "output_digest_mismatch" };
    } catch {
      receipt = { ...receipt, status: "failed", reason: "runner_or_output_admission_failed" };
    }
    this.receipts.set(key, immutable(receipt)); return immutable(receipt);
  }
  history(context: Admission, receiptId: string): ReplayReceipt[] {
    const prefix = tenantKey(this.historical(context, receiptId).output.scope.tenantId, "");
    return [...this.receipts].filter(([key, r]) => key.startsWith(prefix) && r.originalReceiptId === receiptId).map(([, r]) => immutable(r));
  }
}
