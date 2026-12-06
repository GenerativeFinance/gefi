import { describe, expect, it } from "vitest";
import { ReplayRepository } from "./replay";
import { buildManifest, ManifestRepository, type RunManifest } from "./manifests";
import { admission, artifact, createdAt, manifestBody } from "./fixtures";
import { bytesDigest, type Admission } from "./common";

/**
 * #91: tenant scope and source permissions are enforced for both retrieval and rerun. A refused request executes
 * nothing, creates no attempt, records no receipt and never fetches artifact bytes.
 */
type Policy = (context: Admission, manifest: RunManifest, operation: "retrieve" | "rerun") => boolean;

async function setup(policy: Policy = () => true) {
  const runs = new ManifestRepository(); const manifest = await runs.admit(admission, await buildManifest(manifestBody));
  runs.attempt(admission, { id: "original-attempt", runId: "original-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  const input = new TextEncoder().encode("synthetic"); const context = new Uint8Array(); const output = new TextEncoder().encode("SYNTHETIC");
  await runs.recordOutput(admission, { id: "original-output", scope: manifestBody.scope, runId: "original-run", attemptId: "original-attempt", manifestId: manifest.manifestId,
    modelVersionId: manifestBody.modelVersionId, artifact: { ...artifact, sha256: await bytesDigest(output), bytes: output.length }, createdAt }, output);
  let current = policy;
  const replay = new ReplayRepository(runs, (...args) => current(...args));
  const executions: string[] = [];
  replay.registerRunner({ id: "synthetic-runner", engine: artifact, modelVersionId: manifestBody.modelVersionId, sourceRevision: manifestBody.sourceRevision,
    sourceDigest: manifestBody.sourceDigest, environmentDigest: manifestBody.environmentDigest, deterministic: true,
    execute: async (bytes) => { executions.push("executed"); return new TextEncoder().encode(new TextDecoder().decode(bytes).toUpperCase()); } });
  await replay.bind(admission, "original-output", input, context, { providerId: "synthetic", providerVersion: "v1", featureSnapshotDigest: null });
  const options = { mode: "exact_replay" as const, receiptId: "original-output", runnerId: "synthetic-runner", newAttemptId: "replay-attempt", derivedRunId: "derived-run", now: createdAt };
  const fetched: string[] = [];
  const fetchBytes = async (id: string) => { fetched.push(id); return output; };
  const setPolicy = (next: Policy) => { current = next; };
  return { replay, runs, manifest, input, context, options, executions, fetched, fetchBytes, setPolicy };
}

type Setup = Awaited<ReturnType<typeof setup>>;
async function refusedRerun(s: Setup, context: Admission, reason: string, mode: "exact_replay" | "approximate_rerun" = "exact_replay") {
  const lineage = s.runs.lineage(admission, s.manifest.manifestId).length;
  await expect(s.replay.rerun(context, { ...s.options, mode }, s.input, s.context)).rejects.toThrow(reason);
  expect(s.executions).toEqual([]);
  expect(s.runs.lineage(admission, s.manifest.manifestId)).toHaveLength(lineage);
  expect(() => s.runs.receipt(admission, `${s.options.newAttemptId}-output`)).toThrow("not_found");
}

const outsiders = [
  ["another tenant", { ...admission, tenantId: "tenant-b" }],
  ["a project outside the admission", { ...admission, projectIds: ["project-b"] }],
  ["an anonymous subject", { ...admission, subjectId: "" }],
] as const;

describe("retrieval scope", () => {
  for (const [name, context] of outsiders) it(`hides history and bytes from ${name}`, async () => {
    const s = await setup();
    expect(() => s.replay.historical(context, "original-output")).toThrow("not_found");
    await expect(s.replay.retrieveArtifact(context, "original-output", s.fetchBytes)).rejects.toThrow("not_found");
    expect(() => s.replay.history(context, "original-output")).toThrow("not_found");
    expect(s.fetched).toEqual([]);
  });
  it("requires runs:read to retrieve", async () => {
    const s = await setup(); const writer = { ...admission, permissions: admission.permissions.filter((p) => p !== "runs:read") };
    expect(() => s.replay.historical(writer, "original-output")).toThrow("not_found");
    expect(s.fetched).toEqual([]);
  });
  it("refuses retrieval the source policy denies without fetching bytes", async () => {
    const s = await setup((_, __, operation) => operation !== "retrieve");
    expect(() => s.replay.historical(admission, "original-output")).toThrow("source_policy_denied");
    await expect(s.replay.retrieveArtifact(admission, "original-output", s.fetchBytes)).rejects.toThrow("source_policy_denied");
    expect(() => s.replay.history(admission, "original-output")).toThrow("source_policy_denied");
    expect(s.fetched).toEqual([]);
  });
});

describe("rerun scope", () => {
  for (const [name, context] of outsiders) for (const mode of ["exact_replay", "approximate_rerun"] as const)
    it(`refuses ${mode} by ${name}`, async () => { await refusedRerun(await setup(), context, "not_found", mode); });
  it("requires runs:write even when the subject can read the evidence", async () => {
    const s = await setup(); const reader = { ...admission, permissions: admission.permissions.filter((p) => p !== "runs:write") };
    expect(s.replay.historical(reader, "original-output").executed).toBe(false);
    await refusedRerun(s, reader, "not_found");
  });
  it("records no blocked receipt for a subject without runs:write, even when the runner is unavailable", async () => {
    const s = await setup(); const reader = { ...admission, permissions: admission.permissions.filter((p) => p !== "runs:write") };
    await expect(s.replay.rerun(reader, { ...s.options, runnerId: "absent-runner" }, s.input, s.context)).rejects.toThrow("not_found");
    expect(s.replay.history(admission, "original-output")).toEqual([]);
    expect((await s.replay.rerun(admission, s.options, s.input, s.context)).status).toBe("passed");
  });
  for (const mode of ["exact_replay", "approximate_rerun"] as const) it(`refuses ${mode} the source policy denies while retrieval stays allowed`, async () => {
    const s = await setup((_, __, operation) => operation === "retrieve");
    expect(s.replay.historical(admission, "original-output").mode).toBe("retrieve_evidence");
    await refusedRerun(s, admission, "rerun_policy_denied", mode);
    expect(s.replay.history(admission, "original-output")).toEqual([]);
  });
  it("evaluates rights on every request: a revocation after a passed replay blocks new reruns and retrieval, and keeps history immutable", async () => {
    const s = await setup();
    const first = await s.replay.rerun(admission, s.options, s.input, s.context);
    expect(first.status).toBe("passed");
    s.setPolicy(() => false);
    const lineage = s.runs.lineage(admission, s.manifest.manifestId).length;
    await expect(s.replay.rerun(admission, { ...s.options, newAttemptId: "replay-attempt-2" }, s.input, s.context)).rejects.toThrow("rerun_policy_denied");
    expect(s.executions).toEqual(["executed"]);
    expect(s.runs.lineage(admission, s.manifest.manifestId)).toHaveLength(lineage);
    expect(() => s.replay.history(admission, "original-output")).toThrow("source_policy_denied");
    s.setPolicy(() => true);
    expect(s.replay.history(admission, "original-output")).toEqual([first]);
  });
  it("passes the requesting subject and original manifest to the policy for each operation", async () => {
    const seen: [string, string, string][] = [];
    const s = await setup((context, manifest, operation) => { seen.push([context.subjectId, manifest.manifestId, operation]); return true; });
    s.replay.historical(admission, "original-output");
    await s.replay.rerun(admission, s.options, s.input, s.context);
    expect(seen).toEqual([[admission.subjectId, s.manifest.manifestId, "retrieve"], [admission.subjectId, s.manifest.manifestId, "rerun"]]);
  });
});
