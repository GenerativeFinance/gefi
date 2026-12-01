// Fixture identity checks: the numbers printed on M8 screens must match the fixture graph.
// Run: node --test src/lib/m8/   (Node ≥ 22.18 strips TypeScript types natively)
import { test } from "node:test";
import assert from "node:assert/strict";
import { ASM_0007_V4, BASELINE, DOWNSIDE, runwayMonths, reconciles, portfolioValue, EVAL_0440 } from "./fixtures.ts";

const r = (n) => Math.round(n);

test("RUN-2291 baseline matches the values on Builder, Scenario Studio and EXP-0031", () => {
  assert.equal(r(BASELINE[0].netCashFlow), -270_400);
  assert.equal(r(BASELINE[11].cash), 2_513_343);
  assert.equal(r(BASELINE[23].cash), 1_196_313);
  assert.equal(runwayMonths(BASELINE), null); // "24+"
});

test("RUN-2292 downside runs out of cash in Aug 2028 (19 months)", () => {
  assert.equal(r(DOWNSIDE[18].cash), 35_778);
  assert.equal(r(DOWNSIDE[19].cash), -258_662);
  assert.equal(DOWNSIDE[19].label, "Aug 2028");
  assert.equal(runwayMonths(DOWNSIDE), 19);
  assert.equal(r(DOWNSIDE[23].cash), -1_446_713);
});

test("C-01 reconciliation holds for both runs", () => {
  const opening = ASM_0007_V4.find((a) => a.id === "A-01").value;
  assert.ok(reconciles(BASELINE, opening));
  assert.ok(reconciles(DOWNSIDE, opening));
});

test("PF-01 totals are derived from holdings", () => {
  const v = portfolioValue();
  assert.equal(r(v.holdings), 95_454);
  assert.equal(r(v.total), 108_204);
  assert.equal(v.unrealised.toFixed(2), "6190.50");
});

test("EVAL-0440 default count matches its rate", () => {
  assert.equal(Math.round(EVAL_0440.n * 0.106), EVAL_0440.defaults);
});
