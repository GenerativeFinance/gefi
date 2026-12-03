import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { CashInputV1, admitCashFlowArtifactV1 } from "../../packages/schemas/src/financial-cash-v1.ts";
import { bytesDigest, digest, type Admission } from "../../packages/schemas/src/domain/common.ts";
import { manifestBody, createdAt } from "../../packages/schemas/src/domain/fixtures.ts";
import { ManifestRepository, buildManifest } from "../../packages/schemas/src/domain/manifests.ts";
import { ReplayRepository } from "../../packages/schemas/src/domain/replay.ts";

const quant = fileURLToPath(new URL("../../services/quant-engine/", import.meta.url));
const python = process.env.GEFI_PYTHON ?? "python3";
const fixtures = JSON.parse(readFileSync(new URL("tests/cash-artifact-producer-fixtures.json",
  new URL("../../services/quant-engine/", import.meta.url)), "utf8"));
const cash = CashInputV1.parse(fixtures.cases.find((row: { id: string }) => row.id === "zero-burn-zero-cash").producerInput.input);
const encode = (value: unknown) => Buffer.from(JSON.stringify(value));
const decode = (bytes: Uint8Array) => JSON.parse(Buffer.from(bytes).toString("utf8"));

function produce(input: unknown, bindings: unknown) {
  return execFileSync(python, ["-c", [
    "import json, sys",
    "from gefi_quant.cash_artifact import cash_flow_artifact",
    "json.dump(cash_flow_artifact(json.load(sys.stdin)), sys.stdout, sort_keys=True, separators=(',', ':'))",
  ].join("\n")], {
    cwd: quant, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    input: encode({ input, bindings }), timeout: 10_000, maxBuffer: 1_048_576,
  });
}

async function setup() {
  const writer: Admission = { subjectId: "fixture-writer", tenantId: "synthetic", projectIds: ["cash-replay"], permissions: ["runs:read", "runs:write"] };
  const scope = { tenantId: writer.tenantId, projectId: writer.projectIds[0] };
  const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: quant, encoding: "utf8" }).trim();
  const source = execFileSync("git", ["ls-tree", "-r", "HEAD", "--", "gefi_quant"], { cwd: quant });
  const engineBytes = readFileSync(new URL("../../services/quant-engine/gefi_quant/cash_artifact.py", import.meta.url));
  const version = execFileSync(python, ["--version"], { encoding: "utf8", timeout: 10_000 }).trim();
  const engine = { id: "python-cash-artifact", mediaType: "text/x-python", sha256: await bytesDigest(engineBytes), bytes: engineBytes.length };
  const runs = new ManifestRepository();
  const manifest = await runs.admit(writer, await buildManifest({ ...manifestBody, scope, sourceRevision: revision,
    sourceDigest: await bytesDigest(source), modelDefinitionId: "cashflow-core", modelVersionId: "cashflow-v1",
    numericalSemanticsId: "cashflow-v1", engine, environmentDigest: await digest("environment", { version }),
    ceilings: { ...manifestBody.ceilings, artifactBytes: 1_048_576 },
    parameters: { algorithmVersion: "cashflow-1.0.0", inputDigest: await digest("cash-input-v1", cash) },
  }));
  const bindings = { scope, manifestId: manifest.manifestId, engineDigest: engine.sha256, sourceRevision: revision,
    environmentDigest: manifest.body.environmentDigest, runId: "cash-run", attemptId: "cash-original" };
  runs.attempt(writer, { id: bindings.attemptId, runId: bindings.runId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  const original = produce(cash, bindings);
  await admitCashFlowArtifactV1(decode(original), writer, { ...bindings, inputDigest: await digest("cash-input-v1", cash) });
  const receiptId = "cash-original-output";
  await runs.recordOutput(writer, { id: receiptId, scope, runId: bindings.runId, attemptId: bindings.attemptId,
    modelVersionId: manifest.body.modelVersionId, manifestId: manifest.manifestId, createdAt,
    artifact: { id: "cash-original-artifact", mediaType: "application/json", bytes: original.length, sha256: await bytesDigest(original) } }, original);
  const replay = new ReplayRepository(runs, (principal, _, action) => action === "retrieve" || principal.subjectId === writer.subjectId);
  const inputBytes = encode(cash);
  const contextBytes = encode(bindings);
  await replay.bind(writer, receiptId, inputBytes, contextBytes, { providerId: "gefi-quant", providerVersion: "cashflow-v1", featureSnapshotDigest: null });
  const runner = { id: "producer", deterministic: true, engine, modelVersionId: manifest.body.modelVersionId,
    sourceRevision: revision, sourceDigest: manifest.body.sourceDigest, environmentDigest: manifest.body.environmentDigest,
    execute: async (input: Uint8Array, context: Uint8Array) => produce(decode(input), decode(context)) };
  replay.registerRunner(runner);
  const rerun = (newAttemptId: string, runnerId = runner.id, mode: "exact_replay" | "approximate_rerun" = "exact_replay") =>
    replay.rerun(writer, { mode, receiptId, runnerId, newAttemptId, derivedRunId: `derived-${newAttemptId}`, now: createdAt }, inputBytes, contextBytes);
  return { writer, runs, manifest, bindings, original, replay, runner, rerun, receiptId };
}

test("retrieves authorized historical bytes and rejects substitutions without claiming execution", async () => {
  const { writer, original, replay, receiptId } = await setup();
  const result = await replay.retrieveArtifact(writer, receiptId, async () => original);
  assert.equal(result.executed, false);
  assert.equal(result.artifactDigestVerified, true);
  assert.deepEqual(Buffer.from(result.bytes), original);
  const replacement = Buffer.from(original);
  replacement[replacement.length - 1] ^= 1;
  await assert.rejects(replay.retrieveArtifact(writer, receiptId, async () => replacement), /historical_artifact_unavailable_or_corrupt/);
  await assert.rejects(replay.retrieveArtifact({ ...writer, tenantId: "different" }, receiptId, async () => assert.fail("unauthorized artifact read")), /not_found/);
});

test("runs the actual Python cash producer again and links a byte-identical replay attempt", async () => {
  const { writer, runs, manifest, bindings, original, rerun } = await setup();
  const replay = await rerun("cash-exact");
  assert.equal(replay.status, "passed");
  assert.equal(replay.outputDigest, await bytesDigest(original));
  assert.equal(replay.originalAttemptId, bindings.attemptId);
  assert.equal(runs.lineage(writer, manifest.manifestId).at(-1)?.parentAttemptId, bindings.attemptId);
});

test("records an actual producer mismatch without rewriting the original output", async () => {
  const { replay, runner, rerun, writer, receiptId } = await setup();
  const before = replay.historical(writer, receiptId);
  replay.registerRunner({ ...runner, id: "mismatching-producer",
    execute: async (input, context) => produce({ ...decode(input), openingCashMinor: "1" }, decode(context)) });
  const result = await rerun("cash-mismatch", "mismatching-producer");
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "output_digest_mismatch");
  assert.deepEqual(replay.historical(writer, receiptId), before);
});

test("blocks missing backends and records an approximate producer run without equality", async () => {
  const { replay, runner, rerun, runs, manifest, writer } = await setup();
  const blocked = await rerun("cash-missing", "unregistered");
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.newAttemptId, null);
  replay.registerRunner({ ...runner, id: "approximate-producer", deterministic: false,
    environmentDigest: await digest("environment", { profile: "approximate-fixture" }),
    execute: async (input, context, current) => produce(decode(input), { ...decode(context),
      manifestId: current.manifestId, environmentDigest: current.body.environmentDigest,
      runId: "derived-cash-approximate", attemptId: "cash-approximate" }),
  });
  const approximate = await rerun("cash-approximate", "approximate-producer", "approximate_rerun");
  assert.equal(approximate.status, "inconclusive");
  assert.equal(approximate.outputMatch, null);
  assert.notEqual(approximate.manifestId, manifest.manifestId);
  assert.equal(runs.lineage(writer, approximate.manifestId)[0].id, "cash-approximate");
});
