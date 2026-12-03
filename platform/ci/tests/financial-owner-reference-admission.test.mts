import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateOwnerReferenceReport } from "../financial-owner-reference-admission.mts";
import plans from "../financial-owner-reference-plans.json";

const source = "a".repeat(40);
type Case = { id: string; input?: Record<string, unknown>; observed?: Record<string, unknown> };

function envelope() {
  return { source_revision: source, profiles: plans.map(plan => ({
    profile: plan.id, producer: plan.producer, fixture_sha256: plan.fixtureSha256, status: "passed",
    scope: "public_synthetic_reference", experiment_status: "not_run", proof_status: "not_run", privacy_status: "not_run",
    protocol: { protocol_digest: plan.protocolDigest, splits: { train: [], validation: [], test: [...plan.population] }, excluded: [] },
    archived_observations_sha256: plan.archivedObservationsSha256,
    experiment_id: plan.unitBinding?.experimentId,
    observations: plan.unitBinding
      ? (JSON.parse(readFileSync(new URL(
          `../../services/quant-engine/tests/reference_studies/${plan.id}-observed.json`, import.meta.url,
        ), "utf8")).cases as Case[])
      : plan.population.map<Case>(id => ({ id })),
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

test("binds the allocation and reserving money contexts to the reviewed studies", () => {
  const report = envelope();
  assert.equal(validateOwnerReferenceReport(report, source).length, plans.length);
  const allocation = report.profiles.find(profile => profile.profile === "risk-parity-scaled-2026-12-03")!;
  const market = allocation.observations[0].input!.market as Record<string, unknown>;
  market.minorDigits = 3;
  assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
  market.minorDigits = 2;

  const reserving = report.profiles.find(profile => profile.profile === "reserving-gap-2026-12-03")!;
  reserving.observations[0].observed!.modelVersion = "reserving-1.0.0";
  assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
  reserving.observations[0].observed!.modelVersion = "reserving-1.0.1";
  reserving.archived_observations_sha256 = "b".repeat(64);
  assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
});

test("allows only the registered controlled outcome when result units are unavailable", () => {
  const report = envelope();
  const liquidity = report.profiles.find(profile => profile.profile === "liquidity-2026-12-03")!;
  const duplicate = liquidity.observations.find(row => row.id === "duplicate_capacity")!;
  duplicate.observed!.errorCode = "REPLACED";
  assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
});

test("binds treasury to root money units and complete archived observations", () => {
  const report = envelope();
  const treasury = validateOwnerReferenceReport(report, source).find(profile => profile.profile === "treasury-2026-12-03")!;
  assert.equal(treasury.observations.length, 19);
  assert.equal(Object.values(treasury.metrics).reduce((sum, metric) => sum + metric.matched, 0), 54);

  const feasible = treasury.observations.find(row => row.id === "feasible-leap-sweep")!;
  feasible.observed!.minorDigits = 3;
  assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
  feasible.observed!.minorDigits = 2;
  const [scenario] = feasible.observed!.scenarios as Record<string, unknown>[];
  scenario.closingAssetsMinor = 42;
  assert.throws(() => validateOwnerReferenceReport(report, source), /complete_observations_mismatch/);
  scenario.closingAssetsMinor = "42";

  const blocked = treasury.observations.find(row => row.id === "proof-required-blocked")!;
  blocked.observed!.computationStatus = "passed";
  assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
});
