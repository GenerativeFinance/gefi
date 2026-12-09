import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DOMAIN_VERSION } from "../../packages/schemas/src/domain/common.ts";
import type { ExperimentPlan } from "../../packages/schemas/src/domain/evidence.ts";
import { GFM_ROLE, REGISTERED_EXPERIMENTS, SESSION02_EXPERIMENTS, SESSION02_SYNTHETIC_EXPERIMENTS, SESSION03_EXPERIMENTS, SESSION04_EXPERIMENTS, loadProtocols,
  measurementIdentity, producerIdentity, producerVersionId, unavailableLimitations, validateReport, type ReferencePlan } from "../gfm-experiment-admission.mts";

const folder = new URL("../../evaluation/gfm_protocols/", import.meta.url).pathname;
const protocols = loadProtocols(folder);

function fixture(experimentId = "GF-M19") {
  const { protocol, bytes } = protocols.find(p => p.protocol.experimentId === experimentId)!;
  const sha = createHash("sha256").update(bytes).digest("hex");
  const plan = { schemaVersion: DOMAIN_VERSION, id: protocol.experimentId, version: protocol.version,
    scope: { tenantId: "t", projectId: "p" }, manifestId: "0".repeat(64), criteria: protocol.criteria,
    requiredArtifactRoles: [GFM_ROLE], requiredSuite: false } as ExperimentPlan;
  const metrics = [
    ...protocol.criteria.map(c => ({ id: c.metricId, value: c.threshold, unit: c.unit, denominator: null, interval: null })),
    ...protocol.descriptiveMetrics.map(d => ({ id: d.metricId, value: d.availability ? null : 1, unit: d.unit, denominator: null, interval: null })),
  ];
  const report = { experimentId: protocol.experimentId, experimentVersion: protocol.version, modelDefinitionId: protocol.modelDefinitionId,
    protocolSha256: sha, status: "passed", criteria: structuredClone(protocol.criteria), criterionOutcomes: {}, metrics,
    population: { inputSha256: protocol.population.inputSha256, modelExecutions: protocol.population.caseIds.length },
    proof: "not_run", privacy: "not_run", limitations: ["synthetic"], environment: { python: "3.12.14", implementation: "CPython" },
    unavailableMetrics: Object.fromEntries(protocol.descriptiveMetrics.filter(d => d.availability)
      .map(d => [d.metricId, { source: "protocol", reason: d.availability! }])) as Record<string, { source: string; reason: string }> };
  return { protocol, sha, plan, report };
}

test("loads exactly the registered Session 02, 03 and 04 protocols, each from its own file, with test-only splits", () => {
  const groups = [SESSION02_EXPERIMENTS, SESSION02_SYNTHETIC_EXPERIMENTS, SESSION03_EXPERIMENTS, SESSION04_EXPERIMENTS];
  // Every branch's additions are kept: 6 + 8 + 27 + 1, no id in two groups, and the folder holds exactly these.
  assert.deepEqual(groups.map(g => g.length), [6, 8, 27, 6]);
  assert.equal(new Set(groups.flat()).size, 47);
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
  assert.equal(new Set(criteriaKeys).size, 47);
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
  for (const name of readdirSync(folder)) copyFileSync(join(folder, name), join(dir, name));
  edit(dir);
  return dir;
}

test("fails when a required protocol is omitted or an unregistered one appears", () => {
  assert.equal(loadProtocols(protocolCopy(() => {})).length, 47);
  for (const id of ["GF-M19", "GF-M85", "GF-M38"]) {
    const removed = mkdtempSync(join(tmpdir(), "gfm-protocols-"));
    for (const name of readdirSync(folder)) if (name !== `${id}.json`) copyFileSync(join(folder, name), join(removed, name));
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
    const raw = JSON.parse(readFileSync(join(folder, "GF-M88.json"), "utf8"));
    raw.descriptiveMetrics.find((m: { availability?: string }) => m.availability).availability = "unavailable:";
    writeFileSync(join(d, "GF-M88.json"), JSON.stringify(raw));
  });
  assert.throws(() => loadProtocols(dir), /gfm_protocol_invalid:GF-M88$/);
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
  await assert.rejects(producerIdentity(protocolOf("GF-M24"), relabel, root), /gfm_declaration_version:GF-M24:mbo-1\.1\.0\.json/);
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
