import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readMortgageOutcomeEvidence } from "./mortgage-outcome-evidence.ts";

const fixtures = JSON.parse(readFileSync(new URL("./mortgage-outcome-fixtures.json", import.meta.url), "utf8"));

test("independent eight-loan fixture reads two elapsed months and leaves the missing third month unavailable", () => {
  const { horizons, evidence } = fixtures.mixed;
  const rows = readMortgageOutcomeEvidence(horizons, evidence);
  // Month one: two defaults and one prepayment leave 5/8 event-free.
  // Month two: one of those five is censored and one of the four at risk prepays.
  // Prepay incidence = 1/8 + (5/8)(1/4). Event-free survival = (5/8)(3/4).
  assert.deepEqual(rows, [
    { horizonMonths: 1, defaultedLoans: 2, prepaidLoans: 1, censoredLoans: 0, atRiskLoans: 8,
      cumulativeDefault: 2 / 8, cumulativePrepayment: 1 / 8, eventFreeSurvival: 5 / 8, censoringSurvival: 1 },
    { horizonMonths: 2, defaultedLoans: 2, prepaidLoans: 2, censoredLoans: 1, atRiskLoans: 4,
      cumulativeDefault: 2 / 8, cumulativePrepayment: 1 / 8 + 5 / 8 * 1 / 4,
      eventFreeSurvival: 5 / 8 * 3 / 4, censoringSurvival: 4 / 5 },
    { horizonMonths: 3, defaultedLoans: null, prepaidLoans: null, censoredLoans: null, atRiskLoans: null,
      cumulativeDefault: null, cumulativePrepayment: null, eventFreeSurvival: null, censoringSurvival: null },
  ]);
});

test("a terminal default remains one cumulative event after its loan leaves the risk set", () => {
  const { horizons, evidence } = fixtures.terminalDefault;
  const rows = readMortgageOutcomeEvidence(horizons, evidence);
  assert.deepEqual(rows.map((row) => [row.horizonMonths, row.atRiskLoans]), [[1, 1], [2, 0]]);
  for (const row of rows) {
    assert.deepEqual([row.defaultedLoans, row.prepaidLoans, row.censoredLoans], [1, 0, 0]);
    assert.deepEqual([row.cumulativeDefault, row.cumulativePrepayment, row.eventFreeSurvival, row.censoringSurvival], [1, 0, 0, 1]);
  }
});

test("missing outcome fields stay unavailable even when sibling, baseline and neighboring month values exist", () => {
  const evidence = structuredClone(fixtures.mixed.evidence);
  delete evidence.eventsByHorizon[2].prepays;
  delete evidence.byHorizon[2].observed.cumulativePrepay;
  evidence.byHorizon[2].model = { cumulativePrepay: 0.3 };
  evidence.byHorizon[2].baseline = { cumulativePrepay: 0.4 };
  delete evidence.byHorizon[2].observed.survival;
  const [first, second] = readMortgageOutcomeEvidence([1, 2], evidence);
  assert.equal(first.cumulativePrepayment, 1 / 8);
  assert.equal(second.prepaidLoans, null);
  assert.equal(second.cumulativePrepayment, null);
  assert.equal(second.eventFreeSurvival, null);
  assert.equal(second.censoringSurvival, 0.8);
  assert.equal(second.cumulativeDefault, 0.25);
  assert.equal(second.censoredLoans, 1);
});

test("whole months and numeric measures are required without coercing out-of-domain values", () => {
  for (const horizons of [[0], [0.5], [481], [2, 1], [2, 2]]) {
    assert.throws(() => readMortgageOutcomeEvidence(horizons, {}), RangeError);
  }
  const evidence = structuredClone(fixtures.mixed.evidence);
  evidence.eventsByHorizon[1].defaults = "2";
  evidence.eventsByHorizon[1].prepays = 1.5;
  evidence.byHorizon[1].observed.cumulativeDefault = 2;
  evidence.byHorizon[1].observed.cumulativePrepay = "0.125";
  const [row] = readMortgageOutcomeEvidence([1], evidence);
  assert.deepEqual([row.defaultedLoans, row.prepaidLoans, row.cumulativeDefault, row.cumulativePrepayment], [null, null, null, null]);
  assert.equal(row.censoredLoans, 0);
  assert.equal(row.eventFreeSurvival, 0.625);
});
