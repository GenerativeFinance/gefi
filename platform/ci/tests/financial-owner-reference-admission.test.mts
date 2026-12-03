import assert from "node:assert/strict";
import test from "node:test";
import { validateOwnerReferenceReport } from "../financial-owner-reference-admission.mts";
import plans from "../financial-owner-reference-plans.json";

const source = "a".repeat(40);
function envelope() {
  return { source_revision: source, profiles: plans.map(plan => ({
    profile: plan.id, producer: plan.producer, fixture_sha256: plan.fixtureSha256, status: "passed",
    scope: "public_synthetic_reference", experiment_status: "not_run", proof_status: "not_run", privacy_status: "not_run",
    protocol: { protocol_digest: plan.protocolDigest, splits: { train: [], validation: [], test: [...plan.population] }, excluded: [] },
    observations: plan.population.map(id => ({ id })),
    metrics: Object.fromEntries(Object.entries(plan.metrics).map(([name, value]) => [name, { ...value, matched: value.denominator }])),
  })) };
}

test("rejects stale producer and full-experiment claims before receipt admission", () => {
  assert.throws(() => validateOwnerReferenceReport(envelope(), "b".repeat(40)), /source_or_study_coverage/);
  const report = envelope();
  report.profiles[0].producer = "substituted";
  assert.throws(() => validateOwnerReferenceReport(report, source), /protocol_or_outcome_mismatch/);
  report.profiles[0].producer = plans[0].producer;
  report.profiles[0].experiment_status = "passed";
  assert.throws(() => validateOwnerReferenceReport(report, source), /protocol_or_outcome_mismatch/);
});

test("rejects a duplicate population member, wrong units and contradictory count", () => {
  const report = envelope();
  report.profiles[0].observations[1].id = report.profiles[0].observations[0].id;
  assert.throws(() => validateOwnerReferenceReport(report, source), /case_coverage/);
  report.profiles[0].observations[1].id = plans[0].population[1];
  const metric = report.profiles[0].metrics["period-balances"];
  metric.unit = "EUR minor units";
  assert.throws(() => validateOwnerReferenceReport(report, source), /metric_mismatch/);
  metric.unit = "USD minor units";
  metric.matched--;
  assert.throws(() => validateOwnerReferenceReport(report, source), /metric_mismatch/);
});
