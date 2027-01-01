import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { bytesDigest, digest, DOMAIN_VERSION, type Admission } from "../../packages/schemas/src/domain/common.ts";
import { EvidenceRepository } from "../../packages/schemas/src/domain/evidence.ts";
import { ManifestRepository } from "../../packages/schemas/src/domain/manifests.ts";
import type { ExperimentPlan } from "../../packages/schemas/src/domain/evidence.ts";
import { protocolVersions } from "../gfm-protocol-revision.mts";
import { GFM_REPORT_DETAIL_ENFORCED, GFM_ROLE, REGISTERED_EXPERIMENTS, admitGfmExperiments, SESSION02_EXPERIMENTS, SESSION02_SYNTHETIC_EXPERIMENTS, SESSION03_EXPERIMENTS, SESSION04_EXPERIMENTS, VENTURE_EXPERIMENTS, PORTFOLIO_EXPERIMENTS, loadProtocols,
  inventoryInconsistencies, measurementIdentity, producerIdentity, producerVersionId, reportDetailInconsistencies, reportDetailSummary, unavailableLimitations, validateReport,
  type ReferencePlan } from "../gfm-experiment-admission.mts";
import { eachExperiment, SLOWEST_EXPERIMENTS } from "../gfm-experiment-order.mts";
import { setTimeout as pause } from "node:timers/promises";

const folder = new URL("../../evaluation/gfm_protocols/", import.meta.url).pathname;
const protocols = loadProtocols(folder);

/**
 * The real producer's reports for every registered experiment. Each experiment runs once, as its own command with its own
 * time limit, in the same order as in financial-conformance.mts. The tests that share the reports never write to this folder.
 */
let produced: Promise<string> | undefined;
const producedReports = () => produced ??= (async () => {
  const reports = mkdtempSync(join(tmpdir(), "gfm-reports-"));
  const runner = new URL("../../evaluation/gfm_protocol_versions.py", import.meta.url).pathname;
  await eachExperiment(REGISTERED_EXPERIMENTS, async id => {
    await promisify(execFile)(process.env.GEFI_PYTHON ?? "python3", ["-B", runner, reports, id], { encoding: "utf8", timeout: 120_000 });
  });
  return reports;
})();

function fixture(experimentId = "GF-M19") {
  const { protocol, bytes } = protocols.find(p => p.protocol.experimentId === experimentId)!;
  const sha = createHash("sha256").update(bytes).digest("hex");
  const plan = { schemaVersion: DOMAIN_VERSION, id: protocol.experimentId, version: protocol.version,
    scope: { tenantId: "t", projectId: "p" }, manifestId: "0".repeat(64), criteria: protocol.criteria,
    requiredArtifactRoles: [GFM_ROLE], requiredSuite: false } as ExperimentPlan;
  const metrics = [
    // The runner's two defined denominators: every registered reference check, and every model execution.
    ...protocol.criteria.map(c => ({ id: c.metricId, value: c.threshold, unit: c.unit, interval: null,
      denominator: c.metricId === "reference-check-agreement" ? c.threshold
        : c.metricId === "reexecution-mismatch-count" ? protocol.population.caseIds.length : null as number | null })),
    ...protocol.descriptiveMetrics.map(d => ({ id: d.metricId, value: d.availability ? null : 1, unit: d.unit, denominator: null, interval: null })),
  ];
  const report = { experimentId: protocol.experimentId, experimentVersion: protocol.version, modelDefinitionId: protocol.modelDefinitionId,
    protocolSha256: sha, status: "passed", criteria: structuredClone(protocol.criteria), computation: "passed",
    criterionOutcomes: Object.fromEntries(protocol.criteria.map(c => [c.id, "passed"])) as Record<string, string>, metrics,
    population: { study: protocol.population.study, referenceCases: protocol.population.caseIds.length,
      inputSha256: protocol.population.inputSha256, modelExecutions: protocol.population.caseIds.length },
    proof: "not_run", privacy: "not_run", limitations: ["synthetic"], environment: { python: "3.12.14", implementation: "CPython" },
    unavailableMetrics: Object.fromEntries(protocol.descriptiveMetrics.filter(d => d.availability)
      .map(d => [d.metricId, { source: "protocol", reason: d.availability! }])) as Record<string, { source: string; reason: string }> };
  return { protocol, sha, plan, report };
}

test("loads exactly the registered Session 02, 03 and 04 protocols, each from its own file, with test-only splits", () => {
  const groups = [SESSION02_EXPERIMENTS, SESSION02_SYNTHETIC_EXPERIMENTS, SESSION03_EXPERIMENTS, SESSION04_EXPERIMENTS, VENTURE_EXPERIMENTS, PORTFOLIO_EXPERIMENTS];
  // Every branch's additions are kept: 6 + 8 + 27 + 6 + 7 + 22, no id in two groups, and the folder holds exactly these.
  assert.deepEqual(groups.map(g => g.length), [6, 8, 27, 6, 7, 22]);
  assert.equal(new Set(groups.flat()).size, 76);
  assert.deepEqual(REGISTERED_EXPERIMENTS, groups.flat().sort());
  assert.deepEqual(protocols.map(p => p.protocol.experimentId), REGISTERED_EXPERIMENTS);
  const raw = (id: string) => JSON.parse(readFileSync(`${folder}${id}.json`, "utf8"));
  for (const { protocol } of protocols) {
    assert.equal(protocol.declaredBeforeExecution, true);
    assert.ok(protocol.criteria.every(c => ["eq", "lte", "gte"].includes(c.operator) && Number.isFinite(c.threshold)));
  }
  assert.deepEqual(SESSION02_EXPERIMENTS.map(id => raw(id).issue), [132, 133, 134, 135, 136, 137]);
  assert.deepEqual(SESSION02_SYNTHETIC_EXPERIMENTS.map(id => raw(id).issue), [197, 198, 199, 200, 201, 202, 203, 204]);
  for (const id of [...SESSION02_EXPERIMENTS, ...SESSION02_SYNTHETIC_EXPERIMENTS]) assert.equal(raw(id).registeredBy, "Session 02 (s02)", id);
  // Each Session 03 protocol names its catalogue issue (#113 for GF-M38) and registers both fixed criteria.
  for (const id of SESSION03_EXPERIMENTS) {
    const model = Number(id.slice(4));
    assert.equal(raw(id).issue, model === 38 ? 113 : model <= 37 ? 113 + model : 112 + model, id);
    const { protocol } = protocols.find(p => p.protocol.experimentId === id)!;
    assert.equal(raw(id).registeredBy, "Session 03 (s03)", id);
    assert.equal(protocol.criteria[0].id, "reference-check-agreement", id);
    assert.equal(protocol.criteria.at(-1)!.id, "reexecution-mismatch-count", id);
  }
  // No experiment inherits another's thresholds: criteria are read from the experiment's own file (its experimentId
  // must name that file), and no two protocols share a criteria list for the same model and study.
  const criteriaKeys = protocols.map(({ protocol }) =>
    JSON.stringify([protocol.modelDefinitionId, protocol.population.inputSha256, protocol.criteria]));
  assert.equal(new Set(criteriaKeys).size, 76);
});

test("recomputes the outcome from the plan instead of trusting the producer", () => {
  const { protocol, sha, plan, report } = fixture();
  assert.equal(validateReport(report as never, protocol, sha, plan), "passed");
  report.metrics[1] = { ...report.metrics[1], value: 1 };
  assert.throws(() => validateReport(report as never, protocol, sha, plan), /gfm_outcome_mismatch/);
  report.status = "failed";
  assert.equal(validateReport(report as never, protocol, sha, plan), "failed");
});

test("rejects a changed protocol, criteria, population, unit, metric set or assurance claim", () => {
  const cases: [string, (r: ReturnType<typeof fixture>["report"]) => void, RegExp][] = [
    ["protocol", r => { r.protocolSha256 = "f".repeat(64); }, /gfm_report_mismatch/],
    ["criteria", r => { r.criteria[0].threshold += 1; }, /gfm_report_mismatch/],
    ["population", r => { r.population.inputSha256 = "e".repeat(64); }, /gfm_report_mismatch/],
    ["executions", r => { r.population.modelExecutions = 0; }, /gfm_report_mismatch/],
    ["proof", r => { r.proof = "passed"; }, /gfm_report_mismatch/],
    ["metric set", r => { r.metrics.pop(); }, /gfm_report_mismatch/],
    ["unit", r => { r.metrics[0] = { ...r.metrics[0], unit: "cases" }; }, /gfm_metric_unit/],
  ];
  for (const [name, mutate, error] of cases) {
    const { protocol, sha, plan, report } = fixture("GF-M21");
    mutate(report);
    assert.throws(() => validateReport(report as never, protocol, sha, plan), error, name);
  }
});

function protocolCopy(edit: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "gfm-protocols-"));
  cpSync(folder, dir, { recursive: true });
  edit(dir);
  return dir;
}

test("fails when a required protocol is omitted or an unregistered one appears", () => {
  assert.equal(loadProtocols(protocolCopy(() => {})).length, 76);
  for (const id of ["GF-M19", "GF-M85", "GF-M38"]) {
    const removed = protocolCopy(d => rmSync(join(d, `${id}.json`)));
    assert.throws(() => loadProtocols(removed), new RegExp(`gfm_protocol_missing:${id}$`));
  }
  const extra = protocolCopy(d => copyFileSync(join(folder, "GF-M21.json"), join(d, "GF-M93.json")));
  assert.throws(() => loadProtocols(extra), /gfm_protocol_unregistered:GF-M93$/);
  // A copied protocol cannot stand in for another experiment: its experimentId must name its own file.
  const swapped = protocolCopy(d => copyFileSync(join(folder, "GF-M21.json"), join(d, "GF-M22.json")));
  assert.throws(() => loadProtocols(swapped), /gfm_protocol_invalid:GF-M22$/);
});

test("requires a reason for every metric a protocol registers as unavailable", () => {
  const dir = protocolCopy(d => {
    const raw = JSON.parse(readFileSync(join(folder, "GF-M89.json"), "utf8"));
    raw.descriptiveMetrics.find((m: { availability?: string }) => m.availability).availability = "unavailable:";
    writeFileSync(join(d, "GF-M89.json"), JSON.stringify(raw));
  });
  assert.throws(() => loadProtocols(dir), /gfm_protocol_invalid:GF-M89$/);
});

test("admits a null metric only with its reason and rejects a registered metric that was never measured", () => {
  const unavailableId = (p: ReturnType<typeof fixture>["protocol"]) => p.descriptiveMetrics.find(d => d.availability)!.metricId;
  const rejects = (experiment: string, mutate: (r: ReturnType<typeof fixture>["report"], p: ReturnType<typeof fixture>["protocol"]) => void, error: RegExp) => {
    const { protocol, sha, plan, report } = fixture(experiment);
    mutate(report, protocol);
    assert.throws(() => validateReport(report as never, protocol, sha, plan), error);
  };
  {
    const { protocol, sha, plan, report } = fixture("GF-M88");
    assert.equal(validateReport(report as never, protocol, sha, plan), "passed");
    assert.deepEqual(unavailableLimitations(report as never),
      [`metric market-calibration-error has no value (protocol): ${protocol.descriptiveMetrics.find(d => d.availability)!.availability}`]);
  }
  const at = (r: ReturnType<typeof fixture>["report"], id: string) => r.metrics.findIndex(m => m.id === id);
  // A protocol-unavailable metric must stay null, keep the protocol's own reason, and carry no denominator.
  rejects("GF-M88", (r, p) => { r.metrics[at(r, unavailableId(p))].value = 0 as never; }, /gfm_metric_unavailable_measured:GF-M88:/);
  rejects("GF-M88", (r, p) => { r.unavailableMetrics[unavailableId(p)] = { source: "protocol", reason: "unavailable: other" }; }, /gfm_metric_unmeasured:GF-M88:/);
  rejects("GF-M88", (r, p) => { delete r.unavailableMetrics[unavailableId(p)]; }, /gfm_metric_unmeasured:GF-M88:/);
  rejects("GF-M88", (r, p) => { r.metrics[at(r, unavailableId(p))].denominator = 1 as never; }, /gfm_metric_unmeasured:GF-M88:/);
  // A reason may not be attached to a measured metric, and no reason may name a metric that is not null.
  rejects("GF-M21", r => { r.unavailableMetrics[r.metrics[1].id] = { source: "execution", reason: "x" }; }, /gfm_metric_unavailable_measured:GF-M21:/);
  rejects("GF-M21", r => { r.unavailableMetrics["not-a-metric"] = { source: "execution", reason: "x" }; }, /gfm_report_mismatch:GF-M21/);
  for (const experiment of ["GF-M21", "GF-M88", "GF-M42"]) {
    // A criterion or measurable descriptive metric reported null without a reason was never measured.
    for (const index of [0, -1]) {
      rejects(experiment, r => {
        const target = r.metrics.filter(m => m.value !== null).at(index)!;
        target.value = null as never;
        r.status = "inconclusive";
      }, new RegExp(`gfm_metric_unmeasured:${experiment}:`));
    }
    // A protocol reason cannot be claimed for a metric the protocol expected to measure.
    rejects(experiment, r => {
      const target = r.metrics[1];
      target.value = null as never;
      r.unavailableMetrics[target.id] = { source: "protocol", reason: "unavailable: claimed" };
      r.status = "inconclusive";
    }, new RegExp(`gfm_metric_unmeasured:${experiment}:`));
  }
  // An execution that genuinely cannot measure a criterion, and says why, is admitted as inconclusive.
  const { protocol, sha, plan, report } = fixture("GF-M89");
  const criterion = protocol.criteria.find(c => c.metricId === "known-volatility-recovery-error-max")!;
  report.metrics[at(report, criterion.metricId)].value = null as never;
  report.unavailableMetrics[criterion.metricId] = { source: "execution", reason: "no recovered implied volatility" };
  report.status = "inconclusive";
  assert.equal(validateReport(report as never, protocol, sha, plan), "inconclusive");
  assert.ok(unavailableLimitations(report as never).includes(`metric ${criterion.metricId} has no value (execution): no recovered implied volatility`));
});

test("rejects a report from another experiment or another interpreter", () => {
  const { protocol, sha, plan } = fixture("GF-M21");
  // A substituted report file: GF-M22's valid report presented as GF-M21's.
  const other = fixture("GF-M22").report;
  assert.throws(() => validateReport(other as never, protocol, sha, plan), /gfm_report_mismatch:GF-M21/);
  const { report } = fixture("GF-M21");
  assert.equal(validateReport(report as never, protocol, sha, plan, "Python 3.12.14\n"), "passed");
  assert.throws(() => validateReport(report as never, protocol, sha, plan, "Python 3.13.18"), /gfm_environment_mismatch:GF-M21/);
  delete (report as { environment?: unknown }).environment;
  assert.throws(() => validateReport(report as never, protocol, sha, plan, "Python 3.12.14"), /gfm_environment_mismatch:GF-M21/);
});

test("admits a valid experiment whose scientific criterion failed, with the measured value preserved", () => {
  for (const experiment of ["GF-M21", "GF-M85", "GF-M81"]) {
    const { protocol, sha, plan, report } = fixture(experiment);
    const criterion = protocol.criteria.find(c => c.operator === "eq")!;
    const i = report.metrics.findIndex(m => m.id === criterion.metricId);
    report.metrics[i] = { ...report.metrics[i], value: criterion.threshold + 7 };
    report.status = "failed";
    assert.equal(validateReport(report as never, protocol, sha, plan), "failed", experiment);
    assert.equal(report.metrics[i].value, criterion.threshold + 7);
  }
});

const plans = JSON.parse(readFileSync(new URL("../financial-owner-reference-plans.json", import.meta.url), "utf8")) as ReferencePlan[];
const producerRoot = new URL("../../services/quant-engine/", import.meta.url).pathname;

test("binds every experiment manifest to its producer module bytes and the admitted producer version", async () => {
  const runway = await producerIdentity(fixture("GF-M38").protocol as never, plans, producerRoot);
  const bytes = readFileSync(`${producerRoot}gefi_quant/runway.py`);
  assert.deepEqual(runway.engine, { id: "gefi_quant-runway", sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length,
    mediaType: "text/x-python" });
  assert.equal(runway.modelVersionId, "runway-1_0_0");
  assert.deepEqual(runway.producer, { module: "gefi_quant.runway", path: "services/quant-engine/gefi_quant/runway.py", version: "runway-1.0.0",
    entry: "gefi_quant.runway.plan_runway", additional: [] });
  for (const { protocol } of protocols) {
    const bound = await producerIdentity(protocol as never, plans, producerRoot);
    assert.ok(bound.producer.entry.startsWith(`${protocol.engine}.`), protocol.experimentId);
    assert.equal(bound.modelVersionId, producerVersionId(bound.producer.version));
  }
  const { protocol } = fixture("GF-M38");
  // No admitted reference plan for the study, or a plan for another model: the producer is not bound.
  await assert.rejects(producerIdentity({ ...protocol, population: { ...protocol.population, study: "unknown" } } as never, plans, producerRoot),
    /gfm_producer_unbound:GF-M38/);
  await assert.rejects(producerIdentity({ ...protocol, modelDefinitionId: "model-merger" } as never, plans, producerRoot), /gfm_producer_unbound:GF-M38/);
  await assert.rejects(producerIdentity({ ...protocol, engine: "gefi_quant.debt" } as never, plans, producerRoot), /gfm_producer_unbound:GF-M38/);
  assert.throws(() => producerVersionId("runway 1.0"), /gfm_producer_version_invalid/);
});

test("admits evidence only under the version, engine and dependencies its pinned declaration states", async () => {
  // A copy of the producer tree: declarations, engines and the protocols they pin, each mutated in turn.
  const copy = () => {
    const platform = mkdtempSync(join(tmpdir(), "gfm-declared-"));
    cpSync(producerRoot, join(platform, "services/quant-engine"), { recursive: true,
      filter: source => !source.includes("__pycache__") && !source.includes("/tests/") });
    cpSync(folder, join(platform, "evaluation/gfm_protocols"), { recursive: true });
    return { platform, root: join(platform, "services/quant-engine") };
  };
  const protocolOf = (id: string) => protocols.find(p => p.protocol.experimentId === id)!.protocol as never;
  const declaration = (root: string, name: string) => JSON.parse(readFileSync(join(root, "declarations", name), "utf8"));
  const write = (root: string, name: string, value: unknown) => writeFileSync(join(root, "declarations", name), JSON.stringify(value));
  const append = (path: string) => writeFileSync(path, `${readFileSync(path, "utf8")}\n# changed\n`);

  // Today every declaration agrees: GF-M78 under its registered version, and GF-M24/27/44 under the historical
  // 1.0.0 their 1.1.0 declarations name for the original protocol, with the shared module carrying both versions.
  for (const id of ["GF-M78", "GF-M79", "GF-M80", "GF-M24", "GF-M27", "GF-M44"]) {
    const { root } = copy();
    assert.ok((await producerIdentity(protocolOf(id), plans, root)).modelVersionId, id);
  }
  // The engine changes after the declaration: the declared version no longer names these bytes.
  let { platform, root } = copy();
  append(join(root, "gefi_quant/lp_report_facts.py"));
  await assert.rejects(producerIdentity(protocolOf("GF-M78"), plans, root), /gfm_declaration_engine:GF-M78:lp-report-facts-1\.0\.0\.json/);
  // A module the declared version imports changes.
  ({ platform, root } = copy());
  append(join(root, "gefi_quant/grounding.py"));
  await assert.rejects(producerIdentity(protocolOf("GF-M79"), plans, root), /gfm_declaration_dependency:GF-M79/);
  // The pinned protocol is edited after the declaration.
  ({ platform, root } = copy());
  const edited = JSON.parse(readFileSync(join(platform, "evaluation/gfm_protocols/GF-M78.json"), "utf8"));
  writeFileSync(join(platform, "evaluation/gfm_protocols/GF-M78.json"), JSON.stringify({ ...edited, informationCutoff: "later" }));
  await assert.rejects(producerIdentity(protocolOf("GF-M78"), plans, root), /gfm_declaration_protocol:GF-M78/);
  // Old evidence under a new version: the 1.0.0 protocol re-labelled 1.1.0, or a 1.1.0 mapping that omits it.
  ({ root } = copy());
  const relabel = plans.map(p => p.id === "mbo-2026-12-04" ? { ...p, unitBinding: { ...p.unitBinding, algorithmVersion: "mbo-1.1.0" } } : p);
  await assert.rejects(producerIdentity(protocolVersions(folder, "GF-M24")[0]!.protocol as never, relabel, root), /gfm_declaration_version:GF-M24:mbo-1\.1\.0\.json/);
  const disclosure = declaration(root, "disclosure-facts-1.1.0.json");
  disclosure.evidence.originalRegistered.replayVersionMapping = ["disclosure-facts-1.0.0"];
  write(root, "disclosure-facts-1.1.0.json", disclosure);
  await assert.rejects(producerIdentity(protocolOf("GF-M80"), plans, root), /gfm_declaration_version:GF-M80/);
  // A 1.1.0 engine for the scenario comparison while GF-M79 still admits 1.0.0: the 1.0.0 declaration refuses the new
  // bytes, so the 1.0.0 receipts cannot be re-recorded against them. Declaring 1.0.0 historical is the owner's decision.
  ({ root } = copy());
  append(join(root, "gefi_quant/scenario_comparison.py"));
  await assert.rejects(producerIdentity(protocolOf("GF-M79"), plans, root), /gfm_declaration_engine:GF-M79:scenario-comparison-1\.0\.0\.json/);
  // A declaration for another experiment or model cannot claim this protocol.
  ({ root } = copy());
  const claimed = declaration(root, "lp-report-facts-1.0.0.json");
  write(root, "lp-report-facts-1.0.0.json", { ...claimed, experimentId: "GF-M77" });
  await assert.rejects(producerIdentity(protocolOf("GF-M78"), plans, root), /gfm_declaration_identity:GF-M78/);
});

test("binds a second producer the measure executes, and only through its own admitted plan", async () => {
  const { protocol } = protocols.find(({ protocol }) => protocol.experimentId === "GF-M89")!;
  const bound = await producerIdentity(protocol as never, plans, producerRoot);
  const curve = readFileSync(`${producerRoot}gefi_quant/black_variance_curve.py`);
  assert.equal(bound.producer.module, "gefi_quant.quote_iv");
  assert.deepEqual(bound.producer.additional, [{ study: "black-variance-curve-2026-12-03", referencePlanId: "black-variance-curve-2026-12-03",
    module: "gefi_quant.black_variance_curve", path: "services/quant-engine/gefi_quant/black_variance_curve.py", version: "black-term-variance-1.0.0",
    entry: "gefi_quant.black_variance_curve.black_variance_curve", sha256: createHash("sha256").update(curve).digest("hex"), bytes: curve.length }]);
  // GF-M92's earlier freeze declares no module: it runs through the primary engine and adds no producer.
  const reserving = protocols.find(({ protocol }) => protocol.experimentId === "GF-M92")!.protocol;
  assert.deepEqual((await producerIdentity(reserving as never, plans, producerRoot)).producer.additional, []);
  const extra = (protocol as { population: { additionalStudies: object[] } }).population.additionalStudies[0];
  const withExtra = (change: object) => ({ ...protocol, population: { ...protocol.population, additionalStudies: [{ ...extra, ...change }] } }) as never;
  // A second producer without an admitted plan, with another entry, or named as the primary engine is not bound.
  await assert.rejects(producerIdentity(withExtra({ study: "unknown" }), plans, producerRoot), /gfm_producer_unbound:GF-M89:unknown/);
  await assert.rejects(producerIdentity(withExtra({ entry: "fit" }), plans, producerRoot), /gfm_producer_unbound:GF-M89/);
  await assert.rejects(producerIdentity(withExtra({ module: "quote_iv" }), plans, producerRoot), /gfm_producer_unbound:GF-M89/);
  await assert.rejects(producerIdentity(withExtra({ module: "../cash" }), plans, producerRoot), /gfm_producer_unbound:GF-M89/);
});

test("binds the measurement module and every evaluation file it imports, and refuses any change before execution", async () => {
  const root = mkdtempSync(join(tmpdir(), "gfm-measure-"));
  mkdirSync(join(root, "gfm_measures"));
  writeFileSync(join(root, "gfm_measures/gf_m99.py"), "from gfm_common import metric\n");
  writeFileSync(join(root, "gfm_common.py"), "def metric(): pass\n");
  const sha = (file: string) => createHash("sha256").update(readFileSync(join(root, file))).digest("hex");
  const declared = { module: "gfm_measures/gf_m99.py", sha256: sha("gfm_measures/gf_m99.py"),
    dependencies: [{ module: "gfm_common.py", sha256: sha("gfm_common.py") }] };
  assert.deepEqual(await measurementIdentity(declared, root, "GF-M99"), declared);
  // A shared helper that changed after the runner identified it is a different measurement.
  writeFileSync(join(root, "gfm_common.py"), "def metric(): return 1\n");
  await assert.rejects(measurementIdentity(declared, root, "GF-M99"), /gfm_measurement_unbound:GF-M99/);
  writeFileSync(join(root, "gfm_common.py"), "def metric(): pass\n");
  // Paths outside evaluation/, duplicates, unsorted lists and a missing dependency list are not identities.
  for (const bad of [{ ...declared, module: "../gfm_common.py" }, { ...declared, dependencies: [...declared.dependencies, ...declared.dependencies] },
    { ...declared, dependencies: [{ module: "z.py", sha256: "0".repeat(64) }, ...declared.dependencies] }, { module: declared.module, sha256: declared.sha256 }]) {
    await assert.rejects(measurementIdentity(bad as never, root, "GF-M99"), /gfm_measurement_unbound:GF-M99/);
  }
  await assert.rejects(measurementIdentity(undefined, root, "GF-M99"), /gfm_measurement_unbound:GF-M99/);
});

// Report detail (criterion outcomes, study, case count, computation label, defined denominators) is reported beside the
// admission decision, not enforced: every edit below is still admitted with its unchanged status by validateReport.
test("reports each detail inconsistency for every protocol while the admission decision stays unchanged", () => {
  for (const id of REGISTERED_EXPERIMENTS) {
    const { protocol, sha, plan, report } = fixture(id);
    assert.deepEqual(reportDetailInconsistencies(report as never, protocol, plan, "passed"), [], id);
    const flags = (edit: (r: typeof report) => void, code: string) => {
      const copy = structuredClone(report);
      edit(copy);
      assert.equal(validateReport(copy as never, protocol, sha, plan), "passed", id);
      assert.deepEqual(reportDetailInconsistencies(copy as never, protocol, plan, "passed"), [code], id);
    };
    const key = protocol.criteria[0].id;
    flags(r => { r.criterionOutcomes[key] = "failed"; }, `criterion_outcome:${key}`);
    flags(r => { delete r.criterionOutcomes[key]; }, `criterion_missing:${key}`);
    flags(r => { r.criterionOutcomes.extra = "passed"; }, "criterion_unregistered:extra");
    flags(r => { r.computation = "failed"; }, "computation");
    flags(r => { r.population.study += "-other"; }, "population_study");
    flags(r => { r.population.referenceCases += 1; }, "population_reference_cases");
    for (const metric of ["reference-check-agreement", "reexecution-mismatch-count"]) {
      flags(r => { r.metrics.find(m => m.id === metric)!.denominator = null; }, `count_evidence:${metric}`);
      flags(r => { r.metrics.find(m => m.id === metric)!.denominator! += 1; }, `count_evidence:${metric}`);
    }
    // A fractional execution count is not a count; it also breaks the re-execution denominator it must equal.
    const copy = structuredClone(report);
    copy.population.modelExecutions += 0.5;
    assert.deepEqual(reportDetailInconsistencies(copy as never, protocol, plan, "passed"),
      ["population_model_executions", "count_evidence:reexecution-mismatch-count"], id);
    // A count outside 0..denominator, or not whole, fails its `eq` criterion, so the edit is recorded as a consistent
    // failure; only the count rule can see that the value itself is impossible.
    for (const [metric, value] of [["reference-check-agreement", (n: number) => n + 1], ["reexecution-mismatch-count", () => -1],
      ["reexecution-mismatch-count", () => 0.5]] as const) {
      const copy = structuredClone(report);
      const m = copy.metrics.find(x => x.id === metric)!;
      m.value = value(m.denominator!);
      copy.status = copy.computation = copy.criterionOutcomes[protocol.criteria.find(c => c.metricId === metric)!.id] = "failed";
      assert.equal(validateReport(copy as never, protocol, sha, plan), "failed", id);
      assert.deepEqual(reportDetailInconsistencies(copy as never, protocol, plan, "failed"), [`count_evidence:${metric}`], `${id} ${metric}`);
    }
  }
});

test("finds no inconsistency in a correctly recorded failure or an explained inconclusive count", () => {
  const { protocol, sha, plan, report } = fixture("GF-M64");
  const c = protocol.criteria.find(x => x.metricId === "controlled-refusal-mismatch-count")!;
  report.metrics.find(m => m.id === c.metricId)!.value = 1;
  report.status = report.computation = report.criterionOutcomes[c.id] = "failed";
  const detail = () => reportDetailInconsistencies(report as never, protocol, plan, validateReport(report as never, protocol, sha, plan));
  assert.deepEqual(detail(), []);
  report.criterionOutcomes[c.id] = "passed";
  assert.deepEqual(detail(), [`criterion_outcome:${c.id}`]);
  report.criterionOutcomes[c.id] = "failed";
  // An unmeasured reference agreement carries a reason and no denominator: it claims no count to check.
  const ref = protocol.criteria.find(x => x.metricId === "reference-check-agreement")!;
  Object.assign(report.metrics.find(m => m.id === ref.metricId)!, { value: null, denominator: null });
  report.unavailableMetrics[ref.metricId] = { source: "execution", reason: "no reference result" };
  report.criterionOutcomes[ref.id] = "inconclusive";
  assert.deepEqual(detail(), []);
  assert.equal(validateReport(report as never, protocol, sha, plan), "failed");
});

// The real producer's reports (evaluation/gfm_experiments.py) for all 76. A real report's own inconsistency
// is shown, like summary.json gfmReportDetail, never failed here: until an owner enforces the check, the lane must fail
// only where it did before (conformance refuses an inadmissible report itself). Consistent reports are the base for
// every single-field edit, which must be reported while validateReport still admits it with the same status.
test("every single-field edit of a real experiment report is reported but still admitted", async t => {
  const reports = await producedReports();
  const reverse = (s: string) => s === "passed" ? "failed" : "passed";
  const tried = { outcome: 0, inventory: 0, identity: 0, counts: 0 };
  const expected = { ...tried };
  const inconsistent: Record<string, string[]> = {};
  const unpassed: string[] = [];
  for (const id of REGISTERED_EXPERIMENTS) {
    const { protocol, sha, plan } = fixture(id);
    const report = JSON.parse(readFileSync(join(reports, `${id}.json`), "utf8"));
    const status = validateReport(report, protocol, sha, plan);
    assert.equal(status, report.status, id);
    if (status !== "passed") unpassed.push(`${id} ${status}`);
    const found = reportDetailInconsistencies(report, protocol, plan, status);
    if (found.length) { inconsistent[id] = found; continue; }
    Object.assign(expected, { outcome: expected.outcome + protocol.criteria.length, inventory: expected.inventory + 2,
      identity: expected.identity + 3, counts: expected.counts + 3 });
    const edited = (edit: (r: typeof report) => void) => {
      const copy = structuredClone(report);
      edit(copy);
      assert.equal(validateReport(copy, protocol, sha, plan), status, id);
      return reportDetailInconsistencies(copy, protocol, plan, status);
    };
    const flags = (kind: keyof typeof tried, edit: (r: typeof report) => void, code: string) => {
      assert.ok(edited(edit).includes(code), `${id}: ${code}`);
      tried[kind]++;
    };
    const metric = (r: typeof report, metricId: string) => r.metrics.find((m: { id: string }) => m.id === metricId);
    for (const c of protocol.criteria) flags("outcome", r => { r.criterionOutcomes[c.id] = reverse(r.criterionOutcomes[c.id]); }, `criterion_outcome:${c.id}`);
    flags("inventory", r => { delete r.criterionOutcomes[protocol.criteria[0].id]; }, `criterion_missing:${protocol.criteria[0].id}`);
    flags("inventory", r => { r.criterionOutcomes.unregistered = "passed"; }, "criterion_unregistered:unregistered");
    flags("identity", r => { r.population.study += "-other"; }, "population_study");
    flags("identity", r => { r.population.referenceCases += 1; }, "population_reference_cases");
    flags("identity", r => { r.computation = reverse(status); }, "computation");
    flags("counts", r => { r.population.modelExecutions += 1; }, "count_evidence:reexecution-mismatch-count");
    flags("counts", r => { metric(r, "reference-check-agreement").denominator += 1; }, "count_evidence:reference-check-agreement");
    flags("counts", r => { metric(r, "reexecution-mismatch-count").denominator = null; }, "count_evidence:reexecution-mismatch-count");
    // Controls: a reordered metric list is the same report. Lowering the executions and their denominator together is
    // self-consistent, so only the independently recorded expected inventory sees it (#1229).
    assert.deepEqual(edited(r => { r.metrics.reverse(); }), [], id);
    assert.deepEqual(inventoryInconsistencies(report, sha), [], id);
    const undercount = structuredClone(report);
    undercount.population.modelExecutions -= 1;
    metric(undercount, "reexecution-mismatch-count").denominator -= 1;
    assert.deepEqual(reportDetailInconsistencies(undercount, protocol, plan, status), [], id);
    assert.deepEqual(inventoryInconsistencies(undercount, sha), ["expected_execution_inventory"], id);
  }
  assert.deepEqual(tried, expected);
  t.diagnostic(`report detail: ${REGISTERED_EXPERIMENTS.length} real reports; not passed: ${unpassed.join(", ") || "none"}; `
    + `inconsistent: ${JSON.stringify(inconsistent)}; edits reported: ${JSON.stringify(tried)}`);
});

// #1229: the inventory is data beside the protocols. Everything here is recomputed from the registered files without
// running the producer, so an entry cannot be copied from a report whose reference count or protocol differs.
test("the expected inventory covers every registered experiment at its current protocol and frozen study", () => {
  const { experiments } = JSON.parse(readFileSync(new URL("../../evaluation/gfm-expected-inventory.v1.json", import.meta.url), "utf8")) as
    { experiments: Record<string, { protocolSha256: string; referenceChecks: number; modelExecutions: number; basis: string; derivation: string;
      revisions?: { version: string; protocolSha256: string; referenceChecks?: number; modelExecutions?: number; basis?: string; derivation?: string }[] }> };
  assert.deepEqual(Object.keys(experiments), REGISTERED_EXPERIMENTS);
  for (const [id, entry] of Object.entries(experiments)) {
    const { protocol, sha } = fixture(id);
    // Counts were derived from v1. A later version with the same population is listed beside them (#1835); a plan for a
    // corrected producer states its own.
    const versions = protocolVersions<{ version: string }>(folder, id).map(v => ({ version: v.protocol.version, protocolSha256: createHash("sha256").update(v.bytes).digest("hex") }));
    assert.deepEqual([{ version: "v1", protocolSha256: entry.protocolSha256 }, ...(entry.revisions ?? []).map(({ version, protocolSha256 }) => ({ version, protocolSha256 }))], versions, id);
    assert.equal(versions.at(-1)!.protocolSha256, sha, id);
    const bytes = readFileSync(new URL(`../../services/quant-engine/tests/reference_studies/${protocol.population.study}-inputs.json`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), protocol.population.inputSha256, id);
    const cases = JSON.parse(bytes.toString("utf8")).cases as { checks: unknown[] }[];
    const current = Object.assign({}, entry, ...(entry.revisions ?? []));
    assert.equal(current.referenceChecks, cases.reduce((n, c) => n + c.checks.length, 0), id);
    assert.ok(Number.isSafeInteger(current.modelExecutions) && current.modelExecutions > cases.length, id);
    assert.ok(["registered_text", "registered_text_and_measurement_code"].includes(current.basis), id);
    assert.ok(current.derivation.length > 0, id);
  }
});

test("a report outside the expected inventory is named, and the step summary lists each inconsistency", () => {
  const { report, sha } = fixture("GF-M19");
  assert.deepEqual(inventoryInconsistencies({ ...report, experimentId: "GF-M00" } as never, sha), ["expected_inventory_missing"]);
  assert.deepEqual(inventoryInconsistencies(report as never, "0".repeat(64)), ["expected_inventory_protocol"]);
  const lowered = structuredClone(report);
  lowered.population.modelExecutions = 28;
  for (const m of lowered.metrics) if (m.id === "reexecution-mismatch-count") m.denominator = 28;
  assert.deepEqual(inventoryInconsistencies(lowered as never, sha), []);
  for (const m of lowered.metrics) if (m.id === "reference-check-agreement") m.denominator = m.denominator! - 1;
  assert.deepEqual(inventoryInconsistencies(lowered as never, sha), ["expected_reference_inventory"]);
  const clean = reportDetailSummary({ enforced: false, checked: 47, inconsistent: {} });
  assert.match(clean, /47 reports checked, 0 inconsistent\. Informational/);
  assert.ok(!clean.includes("|"));
  const dirty = reportDetailSummary({ enforced: true, checked: 47, inconsistent: { "GF-M38": ["computation", "population_study"] } });
  assert.match(dirty, /1 inconsistent\. An inconsistency fails this job\./);
  assert.match(dirty, /\| GF-M38 \| `computation`, `population_study` \|/);
});

// #1229: the check above is only useful while admission still calls it. This drives admitGfmExperiments itself, the way
// the gfm-experiments stage of financial-conformance.mts does, over the real producer's reports, once unchanged and once
// with one edited report. While GFM_REPORT_DETAIL_ENFORCED is false the edit must appear in that experiment's
// detailInconsistencies (projected into summary.json gfmReportDetail) and the admission decision must not change.
// An admission that no longer computed the check would return empty lists for both runs and fail here.
test("admitGfmExperiments carries a real report's detail inconsistency beside the unchanged decision", async t => {
  const python = process.env.GEFI_PYTHON ?? "python3";
  const platform = new URL("../../", import.meta.url).pathname;
  const runner = join(platform, "evaluation/gfm_experiments.py");
  const runnerBytes = readFileSync(runner);
  const real = await producedReports();
  const measures = JSON.parse(execFileSync(python, ["-B", runner.replace("gfm_experiments.py", "gfm_protocol_versions.py"), "--measures"], { encoding: "utf8" }));
  const pythonVersion = execFileSync(python, ["--version"], { encoding: "utf8" }).trim();
  const plans = JSON.parse(readFileSync(join(platform, "ci/financial-owner-reference-plans.json"), "utf8")) as ReferencePlan[];
  const admit = async (edit: (reports: string) => void) => {
    const context: Admission = { subjectId: "gfm-admission-test", tenantId: "synthetic", projectIds: ["gfm-admission-test"],
      permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish"] };
    const runs = new ManifestRepository();
    const output = mkdtempSync(join(tmpdir(), "gfm-admit-output-"));
    return admitGfmExperiments({ runs, evidence: new EvidenceRepository(runs), context,
      scope: { tenantId: context.tenantId, projectId: context.projectIds[0] }, sourceRevision: "0".repeat(40),
      sourceDigest: "0".repeat(64), environmentDigest: "0".repeat(64), policy: await digest("policy", { test: "gfm-admission" }),
      runner: { id: "gfm-experiment-runner", sha256: await bytesDigest(runnerBytes), bytes: runnerBytes.length, mediaType: "text/x-python" },
      protocols: folder, output, pythonVersion, referencePlans: plans,
      producerRoot: join(platform, "services/quant-engine"), evaluationRoot: join(platform, "evaluation"),
      measures: () => measures,
      observe() {
        const reports = mkdtempSync(join(tmpdir(), "gfm-admit-observed-"));
        cpSync(real, reports, { recursive: true });
        edit(reports);
        return reports;
      } });
  };
  const project = (admitted: Awaited<ReturnType<typeof admit>>) => ({
    statuses: Object.fromEntries(admitted.map(e => [e.experimentId, e.status])),
    inconsistent: Object.fromEntries(admitted.filter(e => e.detailInconsistencies.length).map(e => [e.experimentId, e.detailInconsistencies])) });
  assert.equal(GFM_REPORT_DETAIL_ENFORCED, false);

  const base = project(await admit(() => {}));
  assert.equal(Object.keys(base.statuses).length, REGISTERED_EXPERIMENTS.length);
  assert.deepEqual(base.inconsistent, {});
  assert.equal(base.statuses["GF-M64"], "failed");

  // One edited report: GF-M38's computation label reversed. The status and every other report stay as produced.
  const reverse = (s: string) => s === "passed" ? "failed" : "passed";
  const edited = project(await admit(reports => {
    const path = join(reports, "GF-M38.json");
    const report = JSON.parse(readFileSync(path, "utf8"));
    report.computation = reverse(report.status);
    writeFileSync(path, JSON.stringify(report));
  }));
  assert.deepEqual(edited.inconsistent, { "GF-M38": ["computation"] });
  assert.deepEqual(edited.statuses, base.statuses);

  // A second, different edit reaches the projection the same way: a reversed GF-M64 criterion and a self-consistent undercount.
  const { protocol } = fixture("GF-M64");
  const criterion = protocol.criteria[0].id;
  const outcome = project(await admit(reports => {
    const path = join(reports, "GF-M64.json");
    const report = JSON.parse(readFileSync(path, "utf8"));
    report.criterionOutcomes[criterion] = reverse(report.criterionOutcomes[criterion]);
    assert.equal(report.population.modelExecutions, 52);
    report.population.modelExecutions -= 1;
    report.metrics.find((metric: { id: string }) => metric.id === "reexecution-mismatch-count").denominator -= 1;
    writeFileSync(path, JSON.stringify(report));
  }));
  assert.deepEqual(outcome.inconsistent, { "GF-M64": [`criterion_outcome:${criterion}`, "expected_execution_inventory"] });
  assert.deepEqual(outcome.statuses, base.statuses);

  // Every experiment's self-consistent undercount by one execution is reported by admission, and decides nothing.
  const undercounted = project(await admit(reports => {
    for (const id of REGISTERED_EXPERIMENTS) {
      const path = join(reports, `${id}.json`);
      const report = JSON.parse(readFileSync(path, "utf8"));
      report.population.modelExecutions -= 1;
      report.metrics.find((metric: { id: string }) => metric.id === "reexecution-mismatch-count").denominator -= 1;
      writeFileSync(path, JSON.stringify(report));
    }
  }));
  assert.deepEqual(undercounted.inconsistent, Object.fromEntries(REGISTERED_EXPERIMENTS.map(id => [id, ["expected_execution_inventory"]])));
  assert.deepEqual(undercounted.statuses, base.statuses);
  t.diagnostic(`admitGfmExperiments: ${Object.keys(base.statuses).length} admitted; edits reported ${JSON.stringify({ ...edited.inconsistent, ...outcome.inconsistent })}`);
});

test("every experiment runs once, and a slow one has one neighbour", async () => {
  const ids = Array.from({ length: 30 }, (_, i) => `e${i}`);
  const started: string[] = [], running = new Set<string>();
  let besideSlow = 0, most = 0;
  await eachExperiment(ids, async id => {
    started.push(id); running.add(id);
    most = Math.max(most, running.size);
    if (running.has("e20")) besideSlow = Math.max(besideSlow, running.size - 1);
    await pause(id === "e20" ? 40 : 5);
    running.delete(id);
  }, ["e20"]);
  assert.equal(started[0], "e20");
  assert.deepEqual([...started].sort(), [...ids].sort());
  assert.equal(besideSlow, 1);
  assert.equal(most, 4);
});

test("a failure rejects and starts nothing more, whether the slow one fails or another", async () => {
  for (const bad of ["slow", "b"]) {
    const started: string[] = [];
    await assert.rejects(eachExperiment(["a", "b", "c", "d", "e", "f", "slow"], async id => {
      started.push(id);
      await pause(id === "slow" ? 15 : 10);
      if (id === bad) throw new Error(`${id} failed`);
    }, ["slow"]), new RegExp(`${bad} failed`));
    const before = started.length;
    await pause(40);
    assert.equal(started.length, before);
    assert.ok(before < 7);
  }
});

test("the slow experiments are registered ones", () => {
  assert.deepEqual(SLOWEST_EXPERIMENTS.filter(id => !REGISTERED_EXPERIMENTS.includes(id)), []);
});
