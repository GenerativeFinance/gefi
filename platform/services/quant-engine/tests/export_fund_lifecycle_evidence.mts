/** Materialize the retained numerical attempt through the existing shared
 * repositories/exporter. This is not entry into the closed primary CI set or
 * a protected holdout; the protocol and measurement were committed earlier. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { bytesDigest, digest } from "../../../packages/schemas/src/domain/common.ts";
import { EvidenceRepository, evaluate } from "../../../packages/schemas/src/domain/evidence.ts";
import { ManifestRepository, buildManifest } from "../../../packages/schemas/src/domain/manifests.ts";
import { admissionBundle, verifyAdmissionBundle } from "../../../ci/gfm-admission-bundle.mts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const directory = join(root, "evaluation/results/gfm39-fund-lifecycle/attempt-1");
const fullBytes = readFileSync(join(directory, "report.json"));
const report = JSON.parse(fullBytes.toString("utf8"));
const protocolBytes = readFileSync(join(root, "evaluation/protocols/gfm39-fund-lifecycle-conformance.json"));
const protocol = JSON.parse(protocolBytes.toString("utf8"));
const declaration = JSON.parse(readFileSync(join(root, "services/quant-engine/declarations/fund-cash-model-1.0.0.json"), "utf8"));
const producer = declaration.producer;
const primary = readFileSync(join(root, producer.path));
if (report.protocolSha256 !== await bytesDigest(protocolBytes) || report.sourceRevision !== "4f27edb9e62217e1da863e4cee863781291083be"
  || report.population.referenceCases !== protocol.population.authoredReferenceCases || report.population.checks !== report.checks.length
  || report.population.seededPaths !== 4 || report.cases.length !== 24 || await bytesDigest(primary) !== producer.sha256) {
  throw new Error("fund_study_identity");
}
for (const [path, sha] of Object.entries(report.sourceFiles)) {
  if (await bytesDigest(readFileSync(join(root, path))) !== sha) throw new Error("fund_reference_source_changed");
}
for (const dep of producer.dependencies) {
  if (await bytesDigest(readFileSync(join(root, dep.path))) !== dep.sha256) throw new Error("fund_dependency_changed");
}
const metrics = protocol.criteria.map((c: { metricId: string; unit: string }) => {
  const rows = report.checks.filter((row: { criterion: string }) => row.criterion === c.metricId);
  const value = rows.filter((row: { matched: boolean; expected: unknown; observed: unknown }) => {
    if (row.matched !== (JSON.stringify(row.expected) === JSON.stringify(row.observed))) throw new Error("fund_check_contradiction");
    return !row.matched;
  }).length;
  if (!rows.length || value !== report.criteria[c.metricId]) throw new Error("fund_metric_population");
  return { id: c.metricId, unit: c.unit, value, denominator: rows.length, interval: null };
});
// Preserve all complete cases/inputs/outputs in the admission report. The verbose
// per-check audit stays at its immutable full-report digest, rather than raising
// the existing 512KiB adoption body limit to duplicate those same observations.
const { checks: _audit, ...admissionReport } = report;
const bytes = Buffer.from(JSON.stringify({ ...admissionReport, fullCheckAudit: {
  file: "evaluation/results/gfm39-fund-lifecycle/attempt-1/report.json", sha256: await bytesDigest(fullBytes), bytes: fullBytes.length,
} }) + "\n");
const scope = { tenantId: "fund-reference-study", projectId: "fund-lifecycle-v1" };
const context = { subjectId: "fund-reference-export", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish"] };
const hashes = Object.fromEntries([...producer.dependencies.map((d: { path: string; sha256: string }) =>
  [d.path.split("/").at(-1).slice(0, -3), d.sha256]), ["fund_cash_model", producer.sha256]]);
const runtime = report.environment;
const environmentDigest = await digest("environment", runtime);
const parameters = { scope: "registered_catalogue_experiment", experimentId: "GF-M39", experimentVersion: protocol.version,
  protocolSha256: report.protocolSha256, producer: { module: producer.module, path: producer.path, version: producer.version, entry: producer.entry },
  population: report.population, registrationCommit: "66614395", measurementSourceRevision: report.sourceRevision,
  scopeLimit: report.scope, envelopeMaterialization: "after_retained_measurement_from_precommitted_protocol_not_protected_holdout" };
const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
const manifest = await runs.admit(context, await buildManifest({ schemaVersion: "gefi.domain.v1", scope,
  modelDefinitionId: protocol.modelDefinitionId, modelVersionId: producer.modelVersionId,
  sourceRevision: report.sourceRevision, sourceDigest: await digest("valuation-module-set-v1", hashes), environmentDigest,
  engine: { id: "gefi_quant-fund_cash_model", sha256: producer.sha256, bytes: primary.length, mediaType: "text/x-python" },
  datasets: [], transforms: [], numericalSemanticsId: "GF-M39", parameters, policies: [await bytesDigest(protocolBytes)],
  ceilings: { cpuSeconds: 30, memoryBytes: 536870912, wallSeconds: 30, artifactBytes: 3500000, gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" }));
const plan = { schemaVersion: "gefi.domain.v1" as const, id: "GF-M39", version: protocol.version, scope, manifestId: manifest.manifestId,
  criteria: protocol.criteria, requiredArtifactRoles: ["gfm-experiment-report"], requiredSuite: false };
const criteriaDigest = await evidence.registerPlan(context, plan);
const status = evaluate(plan, metrics);
if (status !== report.status) throw new Error("fund_study_outcome");
const attempt = runs.attempt(context, { id: "GF-M39-lifecycle-attempt-1", runId: "GF-M39-lifecycle-v1", manifestId: manifest.manifestId,
  parentAttemptId: null, createdAt: report.startedAt });
const receipt = await runs.recordOutput(context, { id: "GF-M39-lifecycle-receipt-1", scope, runId: attempt.runId, attemptId: attempt.id,
  manifestId: manifest.manifestId, modelVersionId: producer.modelVersionId, createdAt: report.completedAt,
  artifact: { id: "GF-M39-lifecycle-report-1", sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" } }, bytes);
const result = await evidence.ingest(context, { schemaVersion: "gefi.domain.v1", id: "GF-M39-lifecycle-result-1", experimentId: plan.id,
  experimentVersion: plan.version, scope, wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, sourceRevision: report.sourceRevision, status },
  attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest, dataVersions: [],
  configurationDigest: await digest("configuration", parameters), criteriaDigest, processExitCode: 0,
  startedAt: report.startedAt, completedAt: report.completedAt, suite: null, metrics,
  artifacts: [{ role: "gfm-experiment-report", receiptId: receipt.id }],
  states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" },
  limitations: [...report.limitations, "Shared envelope materialized after measurement from the precommitted protocol. No protected holdout or primary financial-tier admission is claimed.",
    "Study CPU/RSS measured, not OS isolated. Activation is a separate project-owner action; no project authorization is granted by this result."] });
const bundle = await admissionBundle({ runs, evidence, context, resultId: result.id, report: bytes, runtime });
await verifyAdmissionBundle(bundle);
writeFileSync(join(directory, "admission-bundle.json"), JSON.stringify(bundle, null, 2) + "\n", { flag: "wx" });
writeFileSync(join(directory, "admission-report.json"), bytes, { flag: "wx" });
console.log(JSON.stringify({ status, manifestId: manifest.manifestId, attemptId: attempt.id, resultId: result.id,
  receiptId: receipt.id, reportSha256: receipt.artifact.sha256, checks: report.population.checks, metrics }));
