// Executes actual domain tests and publishes only a synthetic, redacted summary.
import { spawnSync, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
import { DOMAIN_VERSION, bytesDigest, digest } from "../packages/schemas/src/domain/common.ts";
import { buildManifest, ManifestRepository } from "../packages/schemas/src/domain/manifests.ts";
import { EvidenceRepository } from "../packages/schemas/src/domain/evidence.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";

const temp = mkdtempSync(join(tmpdir(), "gefi-domain-evidence-"));
try {
  const raw = join(temp, "tests.json");
  const assertClean = () => {
    if (execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim()) throw new Error("domain evidence requires a clean candidate");
  };
  assertClean();
  const context = { subjectId: "synthetic-ci", tenantId: "synthetic", projectIds: ["domain-fixture"], permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish"] };
  const scope = { tenantId: context.tenantId, projectId: context.projectIds[0] };
  const sourceRevision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const sourceFiles = execFileSync("git", ["ls-files", "-z", "packages/schemas/src/domain", "ci/domain-evidence.mts"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const sourceDigest = await digest("source", await Promise.all([...new Set(sourceFiles)].sort().map(async (path) => ({ path, sha256: await bytesDigest(readFileSync(path)) }))));
  const environmentDigest = await digest("environment", process.versions);
  const engineBytes = readFileSync(fileURLToPath(import.meta.url));
  const engine = { id: "domain-fixture-engine", sha256: await bytesDigest(engineBytes), bytes: engineBytes.length, mediaType: "text/typescript" };
  const runs = new ManifestRepository();
  const parameters = { fixture: "domain-tests", paidCalls: false };
  const manifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: "ci-domain-fixture", modelVersionId: "fixture-v1", sourceRevision, sourceDigest, environmentDigest, engine, datasets: [], transforms: [], numericalSemanticsId: "count-integers", parameters, policies: [await digest("policy", { syntheticOnly: true })], ceilings: { cpuSeconds: 600, memoryBytes: 2 ** 31, wallSeconds: 600, artifactBytes: 100000, gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" }));
  const startedAt = new Date().toISOString();
  runs.attempt(context, { id: "attempt-1", runId: "synthetic-domain-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt: startedAt });
  const evidence = new EvidenceRepository(runs);
  const criteriaDigest = await evidence.registerPlan(context, { schemaVersion: DOMAIN_VERSION, id: "domain-ci", version: "v1", scope, manifestId: manifest.manifestId, criteria: [{ id: "nonempty-suite", metricId: "tests-passed", unit: "tests", operator: "gte", threshold: 1, description: "Actual local domain tests must collect and pass" }], requiredArtifactRoles: ["test-summary"], requiredSuite: true });
  const run = spawnSync("pnpm", ["--filter", "@gefi/schemas", "exec", "vitest", "run", "src/domain", "--reporter=json", `--outputFile=${raw}`], { encoding: "utf8" });
  if (run.status !== 0) throw new Error("domain tests failed; no passing evidence export");
  const report = JSON.parse(readFileSync(raw, "utf8"));
  const suite = { collected: report.numTotalTests, passed: report.numPassedTests, failed: report.numFailedTests, skipped: report.numPendingTests + (report.numTodoTests ?? 0) };
  if (!Object.values(suite).every(Number.isSafeInteger) || suite.collected < 1 || suite.passed !== suite.collected || suite.failed !== 0 || suite.skipped !== 0) throw new Error("required suite did not execute cleanly");
  assertClean();
  if (execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== sourceRevision) throw new Error("domain evidence candidate changed");
  const completedAt = new Date().toISOString();
  const bytes = new TextEncoder().encode(JSON.stringify(suite));
  const artifact = { id: "synthetic-test-summary", sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" };
  await runs.recordOutput(context, { id: "summary-receipt", scope, runId: "synthetic-domain-run", attemptId: "attempt-1", manifestId: manifest.manifestId, modelVersionId: "fixture-v1", artifact, createdAt: completedAt }, bytes);
  await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id: "domain-ci-result", experimentId: "domain-ci", experimentVersion: "v1", scope, wire: { schemaVersion: CONTRACT_VERSION, runId: "synthetic-domain-run", sourceRevision, status: "passed" }, attemptId: "attempt-1", parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", parameters), criteriaDigest, metrics: [{ id: "tests-passed", value: suite.passed, unit: "tests", denominator: suite.collected, interval: null }], artifacts: [{ role: "test-summary", receiptId: "summary-receipt" }], suite, processExitCode: run.status, startedAt, completedAt, states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic domain CI only. No GF-M01–GF-M92 experiment, genuine proof, privacy or financial-use approval is claimed."] });
  mkdirSync("ci-results", { recursive: true });
  writeFileSync("ci-results/domain-evidence.json", JSON.stringify(evidence.export(context, "domain-ci-result", () => true), null, 2));
  console.log(JSON.stringify({ collected: suite.collected, passed: suite.passed, exported: "ci-results/domain-evidence.json", sourceRevision }));
} finally { rmSync(temp, { recursive: true, force: true }); }
