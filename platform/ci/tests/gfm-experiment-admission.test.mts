import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DOMAIN_VERSION } from "../../packages/schemas/src/domain/common.ts";
import type { ExperimentPlan } from "../../packages/schemas/src/domain/evidence.ts";
import { GFM_ROLE, SESSION03_EXPERIMENTS, loadProtocols, validateReport } from "../gfm-experiment-admission.mts";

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
    ...protocol.descriptiveMetrics.map(d => ({ id: d.metricId, value: 1, unit: d.unit, denominator: null, interval: null })),
  ];
  const report = { experimentId: protocol.experimentId, experimentVersion: protocol.version, modelDefinitionId: protocol.modelDefinitionId,
    protocolSha256: sha, status: "passed", criteria: structuredClone(protocol.criteria), criterionOutcomes: {}, metrics,
    population: { inputSha256: protocol.population.inputSha256, modelExecutions: protocol.population.caseIds.length },
    proof: "not_run", privacy: "not_run", limitations: ["synthetic"] };
  return { protocol, sha, plan, report };
}

test("loads exactly the pre-registered Session 02 and Session 03 protocols with test-only splits", () => {
  const session02 = ["GF-M19", "GF-M20", "GF-M21", "GF-M22", "GF-M23", "GF-M24"];
  assert.deepEqual(protocols.map(p => p.protocol.experimentId), [...session02, ...SESSION03_EXPERIMENTS].sort());
  for (const { protocol } of protocols) {
    assert.equal(protocol.declaredBeforeExecution, true);
    assert.ok(protocol.criteria.every(c => ["eq", "lte", "gte"].includes(c.operator) && Number.isFinite(c.threshold)));
  }
  const issue = (id: string) => JSON.parse(readFileSync(`${folder}${id}.json`, "utf8")).issue;
  assert.deepEqual(session02.map(issue), [132, 133, 134, 135, 136, 137]);
  // Each Session 03 protocol names its catalogue issue (#113 for GF-M38) and registers both fixed criteria.
  for (const id of SESSION03_EXPERIMENTS) {
    const model = Number(id.slice(4));
    assert.equal(issue(id), model === 38 ? 113 : model <= 37 ? 113 + model : 112 + model, id);
    const { protocol } = protocols.find(p => p.protocol.experimentId === id)!;
    assert.equal(JSON.parse(readFileSync(`${folder}${id}.json`, "utf8")).registeredBy, "Session 03 (s03)", id);
    assert.equal(protocol.criteria[0].id, "reference-check-agreement", id);
    assert.equal(protocol.criteria.at(-1)!.id, "reexecution-mismatch-count", id);
  }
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
