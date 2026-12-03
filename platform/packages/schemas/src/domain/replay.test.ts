import { expect, it } from "vitest";
import { ReplayRepository } from "./replay";
import { buildManifest, ManifestRepository } from "./manifests";
import { admission, artifact, createdAt, manifestBody } from "./fixtures";
import { bytesDigest } from "./common";

async function setup(deterministic = true, mismatch = false) {
  const runs = new ManifestRepository(); const manifest = await runs.admit(admission, await buildManifest(manifestBody));
  runs.attempt(admission, { id: "original-attempt", runId: "original-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  const input = new TextEncoder().encode("synthetic"); const context = new Uint8Array(); const output = new TextEncoder().encode("SYNTHETIC");
  await runs.recordOutput(admission, { id: "original-output", scope: manifestBody.scope, runId: "original-run", attemptId: "original-attempt", manifestId: manifest.manifestId,
    modelVersionId: manifestBody.modelVersionId, artifact: { ...artifact, sha256: await bytesDigest(output), bytes: output.length }, createdAt }, output);
  const replay = new ReplayRepository(runs, () => true);
  replay.registerRunner({ id: "synthetic-runner", engine: artifact, modelVersionId: manifestBody.modelVersionId, sourceRevision: manifestBody.sourceRevision, sourceDigest: manifestBody.sourceDigest, environmentDigest: manifestBody.environmentDigest, deterministic, execute: async (bytes) => new TextEncoder().encode(mismatch ? "MISMATCH" : new TextDecoder().decode(bytes).toUpperCase()) });
  await replay.bind(admission, "original-output", input, context, { providerId: "synthetic", providerVersion: "v1", featureSnapshotDigest: null });
  const options = { mode: "exact_replay" as const, receiptId: "original-output", runnerId: "synthetic-runner", newAttemptId: "replay-attempt", derivedRunId: "derived-run", now: createdAt };
  return { replay, runs, input, context, options };
}
it("retrieves historical evidence without claiming to execute", async () => {
  const { replay } = await setup(); const view = replay.historical(admission, "original-output");
  expect(view.mode).toBe("retrieve_evidence"); expect(view.executed).toBe(false);
  expect(() => replay.historical({ ...admission, tenantId: "tenant-b" }, "original-output")).toThrow("not_found");
  expect((await replay.retrieveArtifact(admission, "original-output", async () => new TextEncoder().encode("SYNTHETIC"))).artifactDigestVerified).toBe(true);
  await expect(replay.retrieveArtifact(admission, "original-output", async () => new Uint8Array([1]))).rejects.toThrow("historical_artifact_unavailable_or_corrupt");
});
it("actually executes deterministic replay and compares output digests", async () => {
  const { replay, input, context, options } = await setup();
  const result = await replay.rerun(admission, options, input, context);
  expect(result.status).toBe("passed"); expect(result.outputMatch).toBe(true); expect(result.newAttemptId).toBe(options.newAttemptId);
  await expect(replay.rerun(admission, options, input, context)).rejects.toThrow("rerun_attempt_exists");
});
it("records deliberate output mismatch without mutating original evidence", async () => {
  const { replay, input, context, options } = await setup(true, true);
  const before = replay.historical(admission, "original-output");
  expect((await replay.rerun(admission, options, input, context)).status).toBe("failed");
  expect(replay.historical(admission, "original-output")).toEqual(before);
});
it("blocks absent/nondeterministic exact backends and detects changed inputs", async () => {
  const { replay, input, context, options } = await setup(false);
  expect((await replay.rerun(admission, options, input, context)).status).toBe("blocked");
  expect((await replay.rerun(admission, { ...options, newAttemptId: "missing-attempt", runnerId: "missing" }, input, context)).status).toBe("blocked");
  expect((await replay.rerun(admission, { ...options, newAttemptId: "changed-input" }, new Uint8Array([1]), context)).inputMatch).toBe(false);
  expect(replay.history(admission, options.receiptId).map((r) => r.status)).toEqual(["blocked", "blocked", "failed"]);
});
it("labels approximate reruns as new attempts with no exact-match assertion", async () => {
  const { replay, input, context, options } = await setup(false);
  const result = await replay.rerun(admission, { ...options, mode: "approximate_rerun" }, input, context);
  expect(result.status).toBe("inconclusive"); expect(result.outputMatch).toBeNull(); expect(result.newAttemptId).toBe(options.newAttemptId);
});
it("fences duplicate concurrent execution requests while a runner is active", async () => {
  const { replay, input, context, options } = await setup();
  let release!: () => void; let started!: () => void;
  const began = new Promise<void>((resolve) => { started = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let executions = 0;
  replay.registerRunner({ id: "slow-runner", engine: artifact, modelVersionId: manifestBody.modelVersionId, sourceRevision: manifestBody.sourceRevision, sourceDigest: manifestBody.sourceDigest,
    environmentDigest: manifestBody.environmentDigest, deterministic: true, execute: async () => { executions++; started(); await gate; return new TextEncoder().encode("SYNTHETIC"); } });
  const request = { ...options, runnerId: "slow-runner" };
  const first = replay.rerun(admission, request, input, context); await began;
  await expect(replay.rerun(admission, request, input, context)).rejects.toThrow("rerun_attempt_exists");
  release(); expect((await first).status).toBe("passed"); expect(executions).toBe(1);
});
