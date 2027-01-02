import { execFile, execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bytesDigest, digest, DOMAIN_VERSION, type Admission } from "../packages/schemas/src/domain/common.ts";
import { EvidenceRepository } from "../packages/schemas/src/domain/evidence.ts";
import { buildManifest, ManifestRepository } from "../packages/schemas/src/domain/manifests.ts";
import { validateRegistry } from "../packages/schemas/src/domain/models.ts";
import { NUMERICAL_CONFORMANCE_ROLE, NUMERICAL_CONFORMANCE_SCOPE, numericalConformanceId, recordNumericalConformance, type NumericalComponent } from "../packages/schemas/src/domain/numerical-evidence.ts";
import { admitOwnerReferenceStudies } from "./financial-owner-reference-admission.mts";
import { experimentCoverage } from "./experiment-coverage.mts";
import { checkWallClockDeclaration, GFM_REPLAY_WALL_CLOCK_ENFORCED, replayGfmExperiments } from "./gfm-replay.mts";
import { fileSha256, gfmManifestV2, summarizeManifestV2, type GfmProtocol } from "./gfm-manifest-v2.mts";
import { GFM_REPORT_DETAIL_ENFORCED, admitGfmExperiments, loadProtocols, producerIdentity, reportDetailSummary } from "./gfm-experiment-admission.mts";
import { eachExperiment } from "./gfm-experiment-order.mts";
import { checkModelDeclarations } from "./model-declarations.mts";
import { checkModelEvidenceRegister } from "./model-evidence-register.mts";
import { environmentIdentity, sourceIdentity } from "./financial-identity.mts";
import { discoverRegisteredStudies } from "./registered-studies.mts";
import { admissionBundle } from "./gfm-admission-bundle.mts";
import { projectNumericalReceiptStatus } from "../packages/schemas/src/domain/receipt-status-projection.ts";
import { CONTRACT_VERSION } from "../packages/schemas/src/service-contracts.ts";
import studies from "./financial-owner-studies.json";
import { validateExtendedObservations, type OwnerReplayCase } from "./financial-owner-observations.mts";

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
// #967: the stage the run reached, so a failure says where it stopped. Set before each step that can throw.
let stage = "checkout";
let stageDetail: string | undefined;

function command(program: string, args: string[], env = pythonEnv, timeout = 120_000) {
  const result = spawnSync(program, args, { cwd: root, env, encoding: "utf8", timeout, maxBuffer: 4 * 1024 * 1024 });
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed with exit code ${result.status}: ${result.stdout}`);
  return result.stdout.trim();
}
/**
 * Runs each GF-M experiment under its newest protocol version (#1835) as its own command, in the order of eachExperiment. The time limit
 * of a command holds for one experiment, as its plan registers it, and not for the whole catalogue. The first failure
 * stops the lane, and the log names the experiment.
 */
async function runExperiments(reports: string) {
  const ids = loadProtocols(join(root, "evaluation/gfm_protocols")).map(({ protocol }) => protocol.experimentId);
  const runOne = (experimentId: string) => new Promise<void>((resolve, reject) => {
    execFile(python, [join(root, "evaluation/gfm_protocol_versions.py"), reports, experimentId], { cwd: root, env: pythonEnv, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (stderr) process.stderr.write(stderr);
        if (!error) return resolve();
        const failure = new Error(`${experimentId} ${error.killed ? "ran longer than 120 s" : `failed with exit code ${error.code}`}: ${stdout}`);
        process.stderr.write(`${failure.message}\n`); // a replay reports only that it failed
        reject(failure);
      });
  });
  await eachExperiment(ids, runOne);
}

/** The part `sys.argv[2]` of `sys.argv[3]`: whole test files, dealt out in turn by name. `total` counts the tests of all parts. */
const pythonTestRunner = `import json,sys,unittest
def cases(suite):
    for item in suite:
        yield from cases(item) if isinstance(item,unittest.TestSuite) else (item,)
part,parts=int(sys.argv[2]),int(sys.argv[3])
found=list(cases(unittest.defaultTestLoader.discover(sys.argv[1])))
def home(case): return case._testMethodName if type(case).__module__=='unittest.loader' else type(case).__module__
place={name:i%parts for i,name in enumerate(sorted({home(case) for case in found}))}
r=unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite(case for case in found if place[home(case)]==part))
failed=len(r.errors)+len(r.failures)+len(r.unexpectedSuccesses)
skipped=len(r.skipped)+len(r.expectedFailures)
print(json.dumps(dict(total=len(found),collected=r.testsRun,passed=r.testsRun-failed-skipped,failed=failed,skipped=skipped)))`;
/**
 * The Python tests in four processes at once. One process needs two minutes or more of the 600 s that this whole
 * run has on a hosted runner, and each new model adds some. Every part must count the same total, and the parts together must run all of it.
 */
async function pythonSuite(parts = 4): Promise<Suite> {
  const counts = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise<Suite & { total: number }>((resolve, reject) => {
    execFile(python, ["-c", pythonTestRunner, join(quantRoot, "tests"), String(part), String(parts)], { cwd: root, env: pythonEnv, timeout: 300_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        process.stderr.write(stderr);
        if (error) return reject(new Error(`Python tests, part ${part + 1} of ${parts}: ${error.killed ? "ran longer than 300 s" : `failed with exit code ${error.code}`}: ${stdout}`));
        resolve(JSON.parse(stdout.trim().split("\n").at(-1)!));
      });
  })));
  const sum = (key: keyof Suite) => counts.reduce((all, part) => all + part[key], 0);
  const suite = { collected: sum("collected"), passed: sum("passed"), failed: sum("failed"), skipped: sum("skipped") };
  if (!suite.failed && counts.some(({ total }) => total !== suite.collected)) throw new Error("the parts of the Python suite did not run every test once");
  return suite;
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
  stage = "fixtures";
  const catalogue = validateRegistry(JSON.parse(readFileSync(join(root, "packages/schemas/src/domain/catalogue.v1.json"), "utf8")));
  const byExperiment = new Map(catalogue.map((definition) => [definition.experimentId, definition]));
  const { sourceDigest } = await sourceIdentity(root);
  const { runtime, environmentDigest } = await environmentIdentity(root, python);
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

  const queueDriver = join(root, "ci/financial_owner_evidence.py");
  const queueDriverBytes = readFileSync(queueDriver);
  const queueEngine = { id: "owner-replay-driver", sha256: await bytesDigest(queueDriverBytes),
    bytes: queueDriverBytes.length, mediaType: "text/x-python" };
  const queuePlans = await Promise.all(Object.entries(studies).map(async ([profile, study]) => {
    const expectedBytes = readFileSync(join(quantRoot, "tests", study.record));
    const expected = JSON.parse(expectedBytes.toString("utf8"));
    const caseDigest = await digest("owner-replay-cases", expected.cases);
    const queueId = numericalConformanceId(study.version);
    const parameters = { scope: NUMERICAL_CONFORMANCE_SCOPE, profile, caseDigest,
      ownerPublicationRevision: study.publication, historicalSourceRevision: study.historicalSource,
      ownerRecordDigest: await bytesDigest(expectedBytes),
      algorithmVersion: "owner-queue-1.0.0", pythonVersion: runtime.python,
      components: study.components, observations: study.outputs };
    const manifest = await runs.admit(context, await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: "financial-fixture-owner-queue", modelVersionId: study.version, sourceRevision: before,
      sourceDigest, environmentDigest, engine: queueEngine, datasets: [], transforms: [], numericalSemanticsId: study.version,
      parameters, policies: [policy], requestedAssurance: "none",
      ceilings: { cpuSeconds: 600, memoryBytes: 2 ** 31, wallSeconds: 600, artifactBytes: 12 * 2 ** 20, gpuCount: 0, spendingMicros: "0" } }));
    const attempt = runs.attempt(context, { id: `${queueId}-attempt`, runId: queueId, manifestId: manifest.manifestId,
      parentAttemptId: null, createdAt: startedAt });
    const criteriaDigest = await evidence.registerPlan(context, { schemaVersion: DOMAIN_VERSION, id: queueId, version: "v1", scope,
      manifestId: manifest.manifestId, requiredArtifactRoles: [NUMERICAL_CONFORMANCE_ROLE], requiredSuite: true,
      criteria: [
        { id: "complete-owner-queue", metricId: "cases-passed", unit: "cases", operator: "eq",
          threshold: study.outputs, description: "Replay every complete recorded owner observation" },
        { id: "complete-component-coverage", metricId: "components-replayed", unit: "components", operator: "eq",
          threshold: study.components, description: "Cover every component in the versioned owner study" },
      ] });
    return { profile, study, queueId, parameters, manifest, attempt, criteriaDigest };
  }));

  const reportEnv = Object.fromEntries(plans.flatMap(({ component, report }) => "reportVariable" in component ? [[component.reportVariable, report]] : []));
  const vitestReport = join(output, "vitest.json");
  stage = "typescript-suite";
  try {
    // Without the calc test that runs the Python tests: the next stage runs those same tests. The TypeScript CI job keeps it.
    command("pnpm", ["--filter", "@gefi/calc", "exec", "vitest", "run", "--exclude", "src/python-reference.test.ts", "--reporter=json", `--outputFile=${vitestReport}`], { ...pythonEnv, ...reportEnv }, 300_000);
  } finally {
    if (existsSync(vitestReport)) {
      const ts = JSON.parse(readFileSync(vitestReport, "utf8"));
      suites.typescript = { collected: ts.numTotalTests, passed: ts.numPassedTests, failed: ts.numFailedTests, skipped: ts.numPendingTests + (ts.numTodoTests ?? 0) };
      const failed = (ts.testResults ?? []).flatMap((file: { name: string; assertionResults?: { status: string; fullName: string; failureMessages?: string[] }[] }) =>
        (file.assertionResults ?? []).filter(test => test.status === "failed").map(test => ({ file: file.name, test })))[0];
      if (failed) stageDetail = `${relative(root, failed.file)}: ${failed.test.fullName}: ${String(failed.test.failureMessages?.[0] ?? "failed").split("\n")[0]}`;
    }
  }
  requirePassingSuite(suites.typescript);
  stage = "python-suite";
  suites.python = await pythonSuite();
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
  stage = "owner-studies";
  const ownerStudies = [];
  for (const { profile, study, queueId, parameters, manifest, attempt, criteriaDigest } of queuePlans) {
    const published = study.version === "owner-queue";
    const report = join(output, published ? "owner-queue.json" : `owner-queue-${profile}.json`);
    command(python, [queueDriver, "--study", profile, "--out", report]);
    const bytes = readFileSync(report);
    const queue = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (queue.study !== profile || queue.status !== "passed" || queue.sourceRevision !== before
        || queue.ownerPublicationRevision !== study.publication || queue.historicalSourceRevision !== study.historicalSource
        || queue.experimentStatus !== "not_run" || queue.proof !== "not_run" || queue.privacy !== "not_run"
        || bytes.length > manifest.body.ceilings.artifactBytes
        || !Array.isArray(queue.cases) || queue.cases.length !== study.outputs
        || await digest("owner-replay-cases", queue.cases) !== parameters.caseDigest) {
      throw new Error("owner-queue report did not match the admitted plan");
    }
    const cases = queue.cases as OwnerReplayCase[];
    const componentCounts = new Map<string, number>();
    for (const row of cases) componentCounts.set(row.component, (componentCounts.get(row.component) ?? 0) + 1);
    if (componentCounts.size !== study.components
        || await digest("owner-replay-coverage", Object.fromEntries(componentCounts))
          !== await digest("owner-replay-coverage", queue.components)) throw new Error("owner-queue coverage mismatch");
    if (!published) validateExtendedObservations(cases, queue.observations);
    const completedAt = new Date().toISOString();
    const receipt = await runs.recordOutput(context, { id: `${queueId}-receipt`, scope, runId: queueId,
      attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: study.version,
      artifact: { id: study.version, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" },
      createdAt: completedAt }, bytes);
    await evidence.ingest(context, { schemaVersion: DOMAIN_VERSION, id: `${queueId}-result`, experimentId: queueId, experimentVersion: "v1", scope,
      wire: { schemaVersion: CONTRACT_VERSION, runId: queueId, sourceRevision: before, status: "passed" }, attemptId: attempt.id,
      parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest, dataVersions: [],
      configurationDigest: await digest("configuration", parameters), criteriaDigest,
      metrics: [
        { id: "cases-passed", value: cases.length, unit: "cases", denominator: cases.length, interval: null },
        { id: "components-replayed", value: componentCounts.size, unit: "components", denominator: study.components, interval: null },
      ],
      artifacts: [{ role: NUMERICAL_CONFORMANCE_ROLE, receiptId: receipt.id }],
      suite: { collected: cases.length, passed: cases.length, failed: 0, skipped: 0 }, processExitCode: 0,
      startedAt, completedAt, states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Recorded public synthetic owner observations. Full catalogue experiments remain not_run."] });
    ownerStudies.push({ profile, manifest, receipt, evidence: evidence.export(context, `${queueId}-result`, () => true) });
  }
  stage = "owner-reference-studies";
  const referenceRunner = join(root, "evaluation/owner_references.py");
  const referenceRunnerBytes = readFileSync(referenceRunner);
  const modelReferenceStudies = await admitOwnerReferenceStudies({
    runs, evidence, context, scope, sourceRevision: before, sourceDigest, environmentDigest, policy, output,
    engine: { id: "owner-model-reference-driver", sha256: await bytesDigest(referenceRunnerBytes), bytes: referenceRunnerBytes.length, mediaType: "text/x-python" },
    observe() {
      const report = join(output, "owner-model-reference.json");
      command(python, [referenceRunner, "--output", report]);
      return report;
    },
  });
  stage = "gfm-experiments";
  const gfmRunner = join(root, "evaluation/gfm_experiments.py");
  const gfmRunnerBytes = readFileSync(gfmRunner);
  const gfmExperiments = await admitGfmExperiments({
    runs, evidence, context, scope, sourceRevision: before, sourceDigest, environmentDigest, policy, output,
    protocols: join(root, "evaluation/gfm_protocols"), pythonVersion: runtime.python,
    runner: { id: "gfm-experiment-runner", sha256: await bytesDigest(gfmRunnerBytes), bytes: gfmRunnerBytes.length, mediaType: "text/x-python" },
    referencePlans: JSON.parse(readFileSync(join(root, "ci/financial-owner-reference-plans.json"), "utf8")),
    producerRoot: join(root, "services/quant-engine"), evaluationRoot: join(root, "evaluation"),
    measures: () => JSON.parse(command(python, [join(root, "evaluation/gfm_protocol_versions.py"), "--measures"])),
    async observe() {
      const reports = join(output, "gfm-reports");
      await runExperiments(reports);
      return reports;
    },
  });
  // #72/#91: retrieve each admitted report's exact bytes and execute it again, classified by the replay lifecycle.
  stage = "gfm-replay";
  const gfmProtocols = join(root, "evaluation/gfm_protocols");
  const replayProtocols = loadProtocols(gfmProtocols);
  checkWallClockDeclaration(replayProtocols.map(({ protocol }) => protocol));
  const parametersOf = (experimentId: string) => gfmExperiments.find(e => e.experimentId === experimentId)!.manifest.body.parameters as
    { measurement: { module: string; dependencies: { module: string }[] } };
  // The replay runner measures its own identity now, from the checkout, the reference plans and the interpreters,
  // instead of reusing the values frozen into the manifests.
  const replaySource = await sourceIdentity(root);
  const replayEnvironment = await environmentIdentity(root, python);
  const replayPlans = JSON.parse(readFileSync(join(root, "ci/financial-owner-reference-plans.json"), "utf8"));
  const replayReports = join(output, "gfm-replay-reports");
  let replayed: Promise<void> | undefined;
  const gfmReplays = await replayGfmExperiments({
    runs, context, admitted: gfmExperiments,
    inputs: experimentId => ({ protocol: replayProtocols.find(({ protocol }) => protocol.experimentId === experimentId)!.bytes,
      measurement: readFileSync(join(root, "evaluation", parametersOf(experimentId).measurement.module)),
      dependencies: parametersOf(experimentId).measurement.dependencies.map(({ module }) => ({ module, bytes: readFileSync(join(root, "evaluation", module)) })) }),
    stored: experimentId => readFileSync(join(output, `gfm-experiment-${experimentId}.json`)),
    async runner(experimentId) {
      const { protocol } = replayProtocols.find(({ protocol }) => protocol.experimentId === experimentId)!;
      const producer = await producerIdentity(protocol, replayPlans, join(root, "services/quant-engine"));
      return { sourceRevision: replaySource.revision, sourceDigest: replaySource.sourceDigest, environmentDigest: replayEnvironment.environmentDigest,
        engine: producer.engine, modelVersionId: producer.modelVersionId,
        additional: producer.producer.additional.map(({ module, sha256 }) => ({ module, sha256 })) };
    },
    async execute(experimentId) {
      // One fresh execution of every experiment, into a new folder, serves all replays of this run.
      await (replayed ??= runExperiments(replayReports));
      return readFileSync(join(replayReports, `${experimentId}.json`));
    },
  });
  // #81: every model-version declaration held to its pinned bytes and to the GF-M producer this run admitted.
  stage = "model-declarations";
  const modelDeclarations = checkModelDeclarations({
    root, producerRoot: quantRoot, declarations: join(quantRoot, "declarations"),
    protocols: Object.fromEntries(replayProtocols.map(({ protocol }) => [protocol.experimentId, { modelDefinitionId: protocol.modelDefinitionId }])),
    admitted: gfmExperiments.map(({ experimentId, manifest }) => {
      const producer = manifest.body.parameters.producer as { module: string; version: string };
      return { experimentId, modelDefinitionId: manifest.body.modelDefinitionId, modelVersionId: manifest.body.modelVersionId,
        module: producer.module, version: producer.version, engineSha256: manifest.body.engine.sha256 };
    }),
    closure: paths => JSON.parse(command(python, [join(root, "ci/import_closure.py"), quantRoot, ...paths])),
  });
  writeFileSync(join(output, "model-declarations.json"), JSON.stringify(modelDeclarations, null, 2) + "\n");
  // Registered research studies and their retained attempts, checked and shown beside the model they measure (#73/#81).
  stage = "registered-studies";
  const registeredStudies = discoverRegisteredStudies({ protocols: join(root, "evaluation/protocols"), results: join(root, "evaluation/results") });
  writeFileSync(join(output, "registered-studies.json"), JSON.stringify(registeredStudies, null, 2) + "\n");
  if (git("status", "--porcelain") || git("rev-parse", "HEAD") !== before) throw new Error("checkout changed during financial conformance");
  stage = "experiment-coverage";
  const statusProjection = projectNumericalReceiptStatus({
    catalogue, sourceRevision: before, context, runs, evidence,
    resultIds: [...plans.map(({ id }) => `${id}-result`), ...queuePlans.map(({ queueId }) => `${queueId}-result`), ...modelReferenceStudies.map(({ id }) => id)],
    publicationPolicy: result => result.scope.tenantId === scope.tenantId && result.scope.projectId === scope.projectId,
  });
  writeFileSync(join(output, "receipt-status-projection.json"), JSON.stringify(statusProjection, null, 2) + "\n");
  const coverage = experimentCoverage({
    catalogue, context, runs, evidence, sourceRevision: before,
    referenceResultIds: modelReferenceStudies.map(({ id }) => id),
    experimentResultIds: gfmExperiments.map(({ id }) => id),
    replays: Object.fromEntries(gfmReplays.map(replay => [replay.resultId, replay])),
    declarations: modelDeclarations.declarations,
    studies: registeredStudies.studies,
    protocols: Object.fromEntries(gfmExperiments.map(({ experimentId }) => {
      const { registeredBy, registeredAt, issue } = replayProtocols.find(({ protocol }) => protocol.experimentId === experimentId)!.protocol;
      return [experimentId, { registeredBy: registeredBy!, registeredAt: registeredAt!, issue: issue! }];
    })),
  });
  writeFileSync(join(output, "experiment-coverage.json"), JSON.stringify(coverage, null, 2) + "\n");
  // #1277: the committed model evidence register must equal the one this run's coverage and discovery give.
  checkModelEvidenceRegister({ root, output, catalogue, coverage, discovery: registeredStudies,
    declarationFiles: modelDeclarations.declarations.map(d => d.file), declarationsDir: join(quantRoot, "declarations") });
  // One self-verifying admission bundle per experiment: what a project imports before it can activate a version.
  stage = "admission-bundles";
  mkdirSync(join(output, "gfm-admissions"));
  const gfmAdmissions = [];
  for (const { id, experimentId } of gfmExperiments) {
    const row = coverage.models.find(model => model.experimentId === experimentId)!;
    const bundle = await admissionBundle({ runs, evidence, context, resultId: id, runtime,
      report: readFileSync(join(output, `gfm-experiment-${experimentId}.json`)),
      coverage: { evidenceState: row.evidenceState, availability: row.availability, admittedVersion: row.admittedVersion } });
    const bytes = Buffer.from(JSON.stringify(bundle, null, 2) + "\n");
    const file = `gfm-admissions/${experimentId}.json`;
    writeFileSync(join(output, file), bytes, { flag: "wx" });
    gfmAdmissions.push({ experimentId, file, sha256: await bytesDigest(bytes), bytes: bytes.length,
      modelVersionId: bundle.producer.modelVersionId, resultId: id });
  }
  // #1263 PR B: the manifest v2 each admitted experiment would carry, validated but not stored; admissions stay v1.
  stage = "gfm-manifest-v2";
  const executable = command(python, ["-c", "import sys; print(sys.executable)"]).trim();
  const runtimeProfile = { interpreter: runtime.python.trim(), executableSha256: fileSha256(executable), arch: process.arch,
    platform: process.platform, imageDigest: null };
  const lockfileSha256 = fileSha256(join(root, "ci/requirements.lock"));
  const manifestV2 = summarizeManifestV2(await Promise.all(gfmExperiments.map(async ({ experimentId, manifest }) => {
    const { protocol, bytes } = replayProtocols.find(p => p.protocol.experimentId === experimentId)!;
    return gfmManifestV2({ admitted: manifest, protocol: protocol as unknown as GfmProtocol,
      protocolSha256: await bytesDigest(bytes), runtimeProfile, lockfileSha256 });
  })));
  return { status: "passed", sourceRevision: before, sourceDigest, environmentDigest, runtime, experimentCoverage: coverage.totals,
    suites, components, modelReferenceStudies, gfmExperiments, gfmAdmissions, manifestV2,
    // Per-criterion, study and count consistency of each admitted report; informational while `enforced` is false.
    gfmReportDetail: { enforced: GFM_REPORT_DETAIL_ENFORCED, checked: gfmExperiments.length, inconsistent: Object.fromEntries(gfmExperiments
      .filter(e => e.detailInconsistencies.length).map(e => [e.experimentId, e.detailInconsistencies])) },
    modelDeclarations: modelDeclarations.totals,
    registeredStudies: registeredStudies.totals,
    gfmReplays: gfmReplays.map(({ experimentId, classification, receipt }) => ({ experimentId, classification, mode: receipt.mode, status: receipt.status })),
    // #1228: declared wall-clock values that are not one finite, non-negative number. While `enforced` is true
    // any such value has already failed the lane, so `invalid` is empty in a passing summary.
    gfmReplayWallClock: { enforced: GFM_REPLAY_WALL_CLOCK_ENFORCED, checked: gfmReplays.filter(r => r.wallClockMetrics.length).length,
      invalid: gfmReplays.flatMap(r => r.wallClockFindings) },
    ownerQueue: ownerStudies.find(({ profile }) => profile === "published-2026-12-02"), ownerStudies };
}

try {
  const summary = await run();
  writeFileSync(join(output, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, reportDetailSummary(summary.gfmReportDetail));
  console.log(JSON.stringify({ sourceRevision: summary.sourceRevision, suites: summary.suites, components: summary.components.length }));
} catch (error) {
  // #967: a failed summary says where and why; a failure before the revision is read leaves not-run.json instead,
  // so absent evidence is never mistaken for a failed assertion (and no summary.json is invented).
  const message = (stageDetail ?? (error instanceof Error ? error.message : String(error))).split("\n")[0].slice(0, 500);
  mkdirSync(output, { recursive: true });
  if (sourceRevision) {
    writeFileSync(join(output, "summary.json"), JSON.stringify({ status: "failed", sourceRevision, suites, stage, message }, null, 2) + "\n");
  } else {
    let head: string | null = null;
    try { head = git("rev-parse", "HEAD"); } catch { head = null; }
    writeFileSync(join(output, "not-run.json"), JSON.stringify({ stage, message, sourceRevision: head }, null, 2) + "\n");
  }
  console.error(error);
  process.exitCode = 1;
}
