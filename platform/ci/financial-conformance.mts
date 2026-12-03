import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bytesDigest, digest, DOMAIN_VERSION, type Admission } from "../packages/schemas/src/domain/common.ts";
import { EvidenceRepository } from "../packages/schemas/src/domain/evidence.ts";
import { buildManifest, ManifestRepository } from "../packages/schemas/src/domain/manifests.ts";
import { validateRegistry } from "../packages/schemas/src/domain/models.ts";
import { NUMERICAL_CONFORMANCE_ROLE, NUMERICAL_CONFORMANCE_SCOPE, numericalConformanceId, recordNumericalConformance, type NumericalComponent } from "../packages/schemas/src/domain/numerical-evidence.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";

type Profile = NumericalComponent & { fixture: string } & ({ reportVariable: string } | { module: string; entry: string; floatTolerance: number });
const dual = (id: string, catalogueExperimentId: string | null, algorithmVersion: string, fixture: string, reportVariable: string,
  inputUnitField?: NumericalComponent["inputUnitField"]): Profile =>
  ({ id, catalogueExperimentId, algorithmVersion, engines: "typescript-python", fixture: `packages/calc/fixtures/${fixture}`, reportVariable, inputUnitField });
const pythonModel = (id: string, model: number, module: string, entry: string,
  options: { floatTolerance?: number; fixtureName?: string; inputUnitField?: NumericalComponent["inputUnitField"] } = {}): Profile => ({
  id, catalogueExperimentId: `GF-M${model}`, algorithmVersion: `${id}-1.0.0`, engines: "python", module, entry,
  floatTolerance: options.floatTolerance ?? 0, inputUnitField: options.inputUnitField,
  fixture: `services/quant-engine/tests/${options.fixtureName ?? id}-fixtures.json`,
});
const profiles = [
  dual("cashflow", null, "cashflow-1.0.0", "cash-flow-v1.json", "GEFI_NUMERICAL_REPORT"),
  dual("runway", "GF-M38", "runway-1.0.0", "runway-v1.json", "GEFI_RUNWAY_REPORT", "cash"),
  dual("working-capital", "GF-M49", "working-capital-1.0.0", "working-capital-v1.json", "GEFI_WC_REPORT"),
  pythonModel("debt", 48, "debt", "debt_schedule"),
  pythonModel("startup", 31, "startup", "startup_model"),
  pythonModel("financed-startup", 31, "financed_startup", "financed_startup_model", { inputUnitField: "operating" }),
  pythonModel("capital-budgeting", 41, "capital_budgeting", "capital_budget"),
  pythonModel("lease-buy", 47, "lease_buy", "lease_vs_buy"),
  pythonModel("vc-valuation", 32, "vc_valuation", "vc_valuation"),
  pythonModel("cap-table", 34, "cap_table", "cap_table"),
  pythonModel("waterfall", 35, "waterfall", "distribute_waterfall"),
  pythonModel("conversion", 36, "conversion", "convert_instruments"),
  pythonModel("fund-cash", 39, "fund_cash", "fund_cash_flow"),
  pythonModel("fund-performance", 40, "fund_performance", "fund_performance", { floatTolerance: 1e-12 }),
  pythonModel("fund-performance-sparse-irr", 40, "sparse_dated_returns", "fund_performance_with_sparse_irrs", {
    fixtureName: "sparse-fund-performance", inputUnitField: "performance", floatTolerance: 1e-10,
  }),
  pythonModel("project-finance", 42, "project_finance", "project_finance"),
  pythonModel("re-underwriting", 46, "real_estate", "underwrite_acquisition", { fixtureName: "real-estate", floatTolerance: 1e-12 }),
];

const root = fileURLToPath(new URL("..", import.meta.url));
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const output = resolve(process.argv[2] ?? join(root, "ci-results", "financial-conformance"));
const python = process.env.GEFI_PYTHON ?? "python3";
const quantRoot = join(root, "services/quant-engine");
const pythonEnv = { ...process.env, PYTHONPATH: quantRoot, PYTHONDONTWRITEBYTECODE: "1", GEFI_PYTHON: python };
const context: Admission = { subjectId: "financial-fixture-ci", tenantId: "synthetic", projectIds: ["financial-conformance"],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish"] };
const scope = { tenantId: context.tenantId, projectId: context.projectIds[0] };
const runs = new ManifestRepository();
const evidence = new EvidenceRepository(runs);
type Suite = { collected: number; passed: number; failed: number; skipped: number };
const suites: { typescript: Suite | null; python: Suite | null } = { typescript: null, python: null };
let sourceRevision: string | undefined;

function command(program: string, args: string[], env = pythonEnv) {
  const result = spawnSync(program, args, { cwd: root, env, encoding: "utf8", timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed with exit code ${result.status}: ${result.stdout}`);
  return result.stdout.trim();
}

function requirePassingSuite(value: Suite | null) {
  if (!value || !Object.values(value).every(Number.isSafeInteger) || value.collected < 1 || value.passed !== value.collected
      || value.failed !== 0 || value.skipped !== 0) throw new Error("required numerical test suite did not pass in full");
  return value;
}

async function run() {
  if (git("status", "--porcelain")) throw new Error("financial conformance requires a clean checkout");
  mkdirSync(dirname(output), { recursive: true });
  mkdirSync(output);
  const before = sourceRevision = git("rev-parse", "HEAD");
  const catalogue = validateRegistry(JSON.parse(readFileSync(join(root, "packages/schemas/src/domain/catalogue.v1.json"), "utf8")));
  const byExperiment = new Map(catalogue.map((definition) => [definition.experimentId, definition]));
  const sourceTree = git("ls-tree", "-r", "HEAD", "--", "packages/calc", "packages/schemas", "services/quant-engine", "ci/financial-conformance.mts", "ci/financial_owner_evidence.py", "pnpm-lock.yaml");
  const sourceDigest = await bytesDigest(new TextEncoder().encode(sourceTree));
  const runtime = { node: process.version, pnpm: command("pnpm", ["--version"]), python: command(python, ["--version"]), platform: process.platform, arch: process.arch };
  const environmentDigest = await digest("environment", runtime);
  const runnerBytes = readFileSync(fileURLToPath(import.meta.url));
  const engine = { id: "financial-conformance-runner", sha256: await bytesDigest(runnerBytes), bytes: runnerBytes.length, mediaType: "text/typescript" };
  const policy = await digest("policy", { fixtureScope: "public_synthetic", requestedAssurance: "none" });
  const startedAt = new Date().toISOString();

  // Freeze every fixture, manifest and criterion before calculating any observations.
  const plans = await Promise.all(profiles.map(async (component) => {
    const definition = component.catalogueExperimentId ? byExperiment.get(component.catalogueExperimentId) : undefined;
    if (component.catalogueExperimentId && !definition) throw new Error(`unknown catalogue experiment ${component.catalogueExperimentId}`);
    const parameters = { algorithmVersion: component.algorithmVersion, engines: component.engines, nodeVersion: runtime.node, pythonVersion: runtime.python,
      fixtureDigest: await bytesDigest(readFileSync(join(root, component.fixture))), scope: NUMERICAL_CONFORMANCE_SCOPE,
      inputUnitField: component.inputUnitField ?? null };
    const manifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: definition?.id ?? "cashflow-core", modelVersionId: component.id,
      sourceRevision: before, sourceDigest, environmentDigest, engine, datasets: [], transforms: [],
      numericalSemanticsId: component.id, parameters, policies: [policy], requestedAssurance: "none",
      ceilings: { cpuSeconds: 600, memoryBytes: 2 ** 31, wallSeconds: 600, artifactBytes: 2 ** 20, gpuCount: 0, spendingMicros: "0" },
    }));
    const id = numericalConformanceId(component.id);
    const attempt = runs.attempt(context, { id: `${id}-attempt`, runId: id, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: startedAt });
    const criteriaDigest = await evidence.registerPlan(context, { schemaVersion: DOMAIN_VERSION, id, version: "v1", scope, manifestId: manifest.manifestId,
      criteria: [{ id: "nonempty-fixture-suite", metricId: "cases-passed", unit: "cases", operator: "gte", threshold: 1, description: "Execute owner fixture checks" }],
      requiredArtifactRoles: [NUMERICAL_CONFORMANCE_ROLE], requiredSuite: true });
    return { component, definition, manifest, attempt, criteriaDigest, parameters, id, report: join(output, `${component.id}.json`) };
  }));

  const queueId = numericalConformanceId("owner-queue");
  const queueDriver = join(root, "ci/financial_owner_evidence.py");
  const queueDriverBytes = readFileSync(queueDriver);
  const queueParameters = { scope: NUMERICAL_CONFORMANCE_SCOPE, profile: "session03-transaction-v1",
    algorithmVersion: "owner-queue-1.0.0", pythonVersion: runtime.python, components: 39, observations: 154 };
  const queueManifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
    modelDefinitionId: "financial-fixture-owner-queue", modelVersionId: "owner-queue", sourceRevision: before,
    sourceDigest, environmentDigest, engine: { id: "owner-replay-driver", sha256: await bytesDigest(queueDriverBytes),
      bytes: queueDriverBytes.length, mediaType: "text/x-python" }, datasets: [], transforms: [], numericalSemanticsId: "owner-queue",
    parameters: queueParameters, policies: [policy], requestedAssurance: "none",
    ceilings: { cpuSeconds: 600, memoryBytes: 2 ** 31, wallSeconds: 600, artifactBytes: 2 ** 20, gpuCount: 0, spendingMicros: "0" } }));
  const queueAttempt = runs.attempt(context, { id: `${queueId}-attempt`, runId: queueId, manifestId: queueManifest.manifestId,
    parentAttemptId: null, createdAt: startedAt });
  const queueCriteria = await evidence.registerPlan(context, { schemaVersion: DOMAIN_VERSION, id: queueId, version: "v1", scope,
    manifestId: queueManifest.manifestId, requiredArtifactRoles: [NUMERICAL_CONFORMANCE_ROLE], requiredSuite: true,
    criteria: [{ id: "complete-owner-queue", metricId: "cases-passed", unit: "cases", operator: "eq",
      threshold: queueParameters.observations, description: "Replay every complete recorded owner observation" }] });

  const reportEnv = Object.fromEntries(plans.flatMap(({ component, report }) => "reportVariable" in component ? [[component.reportVariable, report]] : []));
  const vitestReport = join(output, "vitest.json");
  try {
    command("pnpm", ["--filter", "@gefi/calc", "exec", "vitest", "run", "--reporter=json", `--outputFile=${vitestReport}`], { ...pythonEnv, ...reportEnv });
  } finally {
    if (existsSync(vitestReport)) {
      const ts = JSON.parse(readFileSync(vitestReport, "utf8"));
      suites.typescript = { collected: ts.numTotalTests, passed: ts.numPassedTests, failed: ts.numFailedTests, skipped: ts.numPendingTests + (ts.numTodoTests ?? 0) };
    }
  }
  requirePassingSuite(suites.typescript);
  const pythonTestRunner = `import json,sys,unittest
r=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.discover(sys.argv[1]))
failed=len(r.errors)+len(r.failures)+len(r.unexpectedSuccesses)
skipped=len(r.skipped)+len(r.expectedFailures)
print(json.dumps(dict(collected=r.testsRun,passed=r.testsRun-failed-skipped,failed=failed,skipped=skipped)))`;
  suites.python = JSON.parse(command(python, ["-c", pythonTestRunner, join(quantRoot, "tests")]));
  requirePassingSuite(suites.python);

  const components = [];
  for (const { component, definition, manifest, attempt, criteriaDigest, parameters, id, report } of plans) {
    if ("module" in component) {
      command(python, [join(quantRoot, "tests/record_model_evidence.py"), `gefi_quant.${component.module}`, component.entry,
        join(root, component.fixture), report, "--float-tolerance", String(component.floatTolerance)]);
    }
    const completedAt = new Date().toISOString();
    const { reference, receipt, units } = await recordNumericalConformance(runs, context, {
      component, definition, manifestId: manifest.manifestId, attemptId: attempt.id, runId: id, receivedAt: completedAt, reportBytes: readFileSync(report),
    });
    const suite = requirePassingSuite({ collected: units.length, passed: units.length, failed: 0, skipped: 0 });
    await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id: `${id}-result`, experimentId: id, experimentVersion: "v1", scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId: id, sourceRevision: before, status: "passed" }, attemptId: attempt.id,
      parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", parameters),
      criteriaDigest, metrics: [{ id: "cases-passed", value: units.length, unit: "cases", denominator: units.length, interval: null }],
      artifacts: [reference], suite, processExitCode: 0, startedAt, completedAt,
      states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Public synthetic numerical fixture conformance. The catalogue experiment remains not_run."],
    });
    components.push({ component: component.id, catalogueExperimentId: component.catalogueExperimentId, catalogueExperimentStatus: "not_run",
      units, manifest, receipt, evidence: evidence.export(context, `${id}-result`, () => true) });
  }
  const queueReport = join(output, "owner-queue.json");
  command(python, [queueDriver, "--out", queueReport]);
  const queueBytes = readFileSync(queueReport);
  const queue = JSON.parse(queueBytes.toString("utf8"));
  if (queue.status !== "passed" || queue.sourceRevision !== before || queue.experimentStatus !== "not_run"
      || queue.proof !== "not_run" || queue.privacy !== "not_run"
      || Object.keys(queue.components).length !== queueParameters.components
      || queue.cases.length !== queueParameters.observations) throw new Error("owner-queue report did not match the admitted plan");
  const completedAt = new Date().toISOString();
  const queueReceipt = await runs.recordOutput(context, { id: `${queueId}-receipt`, scope, runId: queueId,
    attemptId: queueAttempt.id, manifestId: queueManifest.manifestId, modelVersionId: "owner-queue",
    artifact: { id: "owner-queue", sha256: await bytesDigest(queueBytes), bytes: queueBytes.length, mediaType: "application/json" },
    createdAt: completedAt }, queueBytes);
  await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id: `${queueId}-result`, experimentId: queueId, experimentVersion: "v1", scope,
    wire: { schemaVersion: CONTRACT_VERSION, runId: queueId, sourceRevision: before, status: "passed" }, attemptId: queueAttempt.id,
    parentAttemptId: null, manifestId: queueManifest.manifestId, environmentDigest, dataVersions: [],
    configurationDigest: await digest("configuration", queueParameters), criteriaDigest: queueCriteria,
    metrics: [{ id: "cases-passed", value: queue.cases.length, unit: "cases", denominator: queue.cases.length, interval: null }],
    artifacts: [{ role: NUMERICAL_CONFORMANCE_ROLE, receiptId: queueReceipt.id }],
    suite: { collected: queue.cases.length, passed: queue.cases.length, failed: 0, skipped: 0 }, processExitCode: 0,
    startedAt, completedAt, states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Recorded public synthetic owner observations. Full catalogue experiments remain not_run."] });
  if (git("status", "--porcelain") || git("rev-parse", "HEAD") !== before) throw new Error("checkout changed during financial conformance");
  return { status: "passed", sourceRevision: before, sourceDigest, environmentDigest, runtime,
    suites, components, ownerQueue: { manifest: queueManifest, receipt: queueReceipt,
      evidence: evidence.export(context, `${queueId}-result`, () => true) } };
}

try {
  const summary = await run();
  writeFileSync(join(output, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify({ sourceRevision: summary.sourceRevision, suites: summary.suites, components: summary.components.length }));
} catch (error) {
  if (sourceRevision) writeFileSync(join(output, "summary.json"), JSON.stringify({ status: "failed", sourceRevision, suites }, null, 2) + "\n");
  console.error(error);
  process.exitCode = 1;
}
