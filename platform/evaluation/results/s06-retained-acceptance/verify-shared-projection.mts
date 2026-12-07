// Model-owner parity probe of existing shared schemas/evaluator; no repository admission or new result.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ExperimentPlan, Metric, evaluate } from "../../../packages/schemas/src/domain/evidence.ts";
import { DOMAIN_VERSION } from "../../../packages/schemas/src/domain/common.ts";

const root = new URL("../../", import.meta.url);
const observations = [];
const assessment = JSON.parse(readFileSync(new URL("assessment.json", import.meta.url), "utf8"));
for (const study of assessment.studies) {
  for (const attempt of study.attempts) {
    const p = attempt.sharedProjection;
    const plan = ExperimentPlan.parse({schemaVersion: DOMAIN_VERSION, id: "per-attempt-reference", version: "v1",
      scope: {tenantId: "synthetic", projectId: "reference-only"}, manifestId: "0".repeat(64),
      criteria: p.criteria, requiredArtifactRoles: ["research-report"], requiredSuite: false});
    const metrics = p.metrics.map((m: unknown) => Metric.parse(m));
    const observed = evaluate(plan, metrics);
    assert.equal(observed, p.status);
    observations.push({attempt: attempt.id, originalStageStatus: attempt.status,
      expected: p.status, observed, unmeasuredMetricIds: p.unmeasuredMetricIds});
  }
}
for (const [name, expected] of [["gfm06-credit-calibration", "inconclusive"], ["gfm08-mortgage-competing-risk", "failed"]]) {
  const contract = JSON.parse(readFileSync(new URL(`results/${name}/final-attempt-1.contract.json`, root), "utf8"));
  const plan = ExperimentPlan.parse({schemaVersion: DOMAIN_VERSION, id: "s06-reference-only", version: "v1",
    scope: {tenantId: "synthetic", projectId: "reference-only"}, manifestId: "0".repeat(64),
    criteria: contract.criteria, requiredArtifactRoles: ["research-report"], requiredSuite: false});
  const metrics = contract.metrics.map((m: unknown) => Metric.parse(m));
  const observed = evaluate(plan, metrics);
  assert.equal(observed, expected);
  assert.equal(observed, contract.registeredStatus);
  observations.push({study: name, expected, observed, criteria: plan.criteria.length, metrics: metrics.length});
}
const boundary = ExperimentPlan.parse({schemaVersion: DOMAIN_VERSION, id: "zero-boundary-probe", version: "v1",
  scope: {tenantId: "synthetic", projectId: "reference-only"}, manifestId: "0".repeat(64),
  criteria: [{id: "better", metricId: "difference", unit: "squared probability", operator: "lte", threshold: 0,
    description: "Existing inclusive projection of the registered strict-below-zero test"}],
  requiredArtifactRoles: ["research-report"], requiredSuite: false});
const sharedBoundary = evaluate(boundary, [Metric.parse({id: "difference", value: -0.1,
  unit: "squared probability", interval: [-0.2, 0], denominator: null})]);
assert.equal(sharedBoundary, "passed");
console.log(JSON.stringify({scope: "shared_schema_and_comparator_probe_not_admission", source: fileURLToPath(import.meta.url),
  observations, strictZeroBoundary: {interval: [-0.2, 0], registeredStudy: "inconclusive", sharedInclusiveProjection: sharedBoundary,
    disposition: "Python owner audit refuses this disagreement; S02 owns a versioned comparator policy decision"}}, null, 2));
