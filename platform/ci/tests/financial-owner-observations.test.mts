import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateOwnerObservation } from "../financial-owner-observations.mts";

function fixture(source: string, component: string, caseId?: string) {
  const path = new URL(`../../services/quant-engine/tests/${source}.json`, import.meta.url);
  const data = JSON.parse(readFileSync(path, "utf8"));
  const item = (data.cases ?? data.variants).find((row: { id: string }) => !caseId || row.id === caseId);
  assert.ok(item);
  return { component, caseId: item.id, input: item.input ?? item.producerInput, observed: item.observed ?? item.artifact,
    inputUnchanged: true as const, fullRecordedObservationMatched: true as const };
}

test("binds the nested transaction unit context and the registered algorithm", () => {
  const row = fixture("accretion-forecast-observed", "accretion-forecast");
  assert.equal(validateOwnerObservation(row), true);
  const changed = structuredClone(row);
  changed.input.forecast.transaction.minorDigits = 3;
  assert.throws(() => validateOwnerObservation(changed), /numerical_unit_mismatch/);
  const missing = structuredClone(row);
  delete missing.input.forecast.transaction;
  assert.throws(() => validateOwnerObservation(missing), /missing_numerical_context/);
  const algorithm = structuredClone(row);
  algorithm.observed.modelVersion = "accretion-forecast-2.0.0";
  assert.throws(() => validateOwnerObservation(algorithm), /owner_observation_identity_mismatch/);
});

test("preserves blocked sensitivity cells without accepting contradictory output", () => {
  const row = fixture("accretion-dated-sensitivity-observed", "accretion-dated-sensitivity",
    "dated-unfunded-cash-mix-cells-remain-blocked");
  assert.equal(validateOwnerObservation(row), true);
  const blocked = row.observed.cells.find((cell: { computationStatus: string }) => cell.computationStatus.startsWith("blocked_"));
  blocked.periods = [{ relativeChange: null }];
  assert.throws(() => validateOwnerObservation(row), /blocked_sensitivity_cell_has_output/);
});

test("allows the explicit precomputation unavailable result without fabricating units", () => {
  const row = fixture("merger-accrual-observed", "merger-accrual", "new-borrowing-contract-required");
  assert.equal(validateOwnerObservation(row), true);
  row.observed.periods = [{}];
  assert.throws(() => validateOwnerObservation(row));
});

test("validates the cash artifact's exact tags and rejects a substituted binding", () => {
  const row = fixture("cash-artifact-producer-fixtures", "cash-artifact-producer", "zero-burn-zero-cash");
  assert.equal(validateOwnerObservation(row), true);
  const changed = structuredClone(row);
  changed.observed.manifestId = "a".repeat(64);
  assert.throws(() => validateOwnerObservation(changed), /cash_producer_binding_mismatch/);
  row.observed.result.staticRunway = 0;
  assert.throws(() => validateOwnerObservation(row));
});
