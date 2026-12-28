// Parity: the calculator's own formula (fixtures.ts) against the vectors the server engine is tested with
// (packages/calc/src/example-runway.vectors.json). The web keeps a copy of the arithmetic, so this file is
// what ties the figure shown in the tab to the figure a server would recompute. Synthetic cases only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASM_0007_V4, HORIZON_MONTHS, reconciles, runCashFlow, runwayMonths } from "./fixtures.ts";

const vectors = JSON.parse(readFileSync(
  new URL("../../../../../packages/calc/src/example-runway.vectors.json", import.meta.url), "utf8"));
const KEYS = ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06"];
const cents = (usd) => Math.round(usd * 100) + 0;

test("the vectors file is the six-input demo example on synthetic data", () => {
  assert.equal(vectors.engine, "example-runway-1");
  assert.equal(vectors.horizonMonths, HORIZON_MONTHS);
  assert.equal(vectors.notice, "Synthetic data only. Do not enter real company figures.");
  assert.deepEqual(ASM_0007_V4.map((a) => a.id), KEYS);
  assert.ok(vectors.cases.length >= 12);
  for (const c of vectors.cases) assert.deepEqual(Object.keys(c.inputs), KEYS, c.id);
});

test("the brief's fixed cases are present with the published figures", () => {
  const fixed = Object.fromEntries(vectors.cases.filter((c) => c.source === "brief").map((c) => [c.inputs["A-03"], c.expected]));
  assert.deepEqual(Object.keys(fixed).sort(), ["0.02", "0.04", "0.05", "0.06"]);
  assert.deepEqual([fixed[0.06].runwayMonths, fixed[0.06].firstNegativeLabel, fixed[0.06].closingCashUsd], [null, null, 1_196_313]);
  assert.deepEqual([fixed[0.05].runwayMonths, fixed[0.05].firstNegativeLabel, fixed[0.05].closingCashUsd], [null, null, 378_073]);
  assert.deepEqual([fixed[0.04].runwayMonths, fixed[0.04].firstNegativeLabel, fixed[0.04].closingCashUsd], [22, "Nov 2028", -324_280]);
  assert.deepEqual([fixed[0.02].runwayMonths, fixed[0.02].firstNegativeLabel, fixed[0.02].closingCashUsd], [19, "Aug 2028", -1_446_713]);
  for (const c of vectors.cases.filter((v) => v.source === "brief")) {
    for (const a of ASM_0007_V4) if (a.id !== "A-03") assert.equal(c.inputs[a.id], a.value, `${c.id} ${a.id}`);
  }
});

for (const c of vectors.cases) {
  test(`web formula matches vector ${c.id} on all 24 month-end balances`, () => {
    const periods = runCashFlow(ASM_0007_V4, c.inputs);
    assert.equal(periods.length, 24);
    assert.deepEqual(periods.map((p) => cents(p.cash)), c.expected.monthEndCashCents);
    const runway = runwayMonths(periods);
    assert.equal(runway, c.expected.runwayMonths);
    const firstNegative = periods.find((p) => p.cash < 0);
    assert.equal(firstNegative ? firstNegative.month : null, c.expected.firstNegativeMonth);
    assert.equal(firstNegative ? firstNegative.label : null, c.expected.firstNegativeLabel);
    assert.equal(periods[23].label, c.expected.closingLabel);
    assert.equal(Math.round(periods[23].cash) + 0, c.expected.closingCashUsd);
    assert.equal(reconciles(periods, c.inputs["A-01"]), true);
  });
}
