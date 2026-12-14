import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineDraft } from "../m8/model-workspace.ts";
import { calculateRunwayForm } from "./runway-inputs.ts";
import { changedInputs, changedLine, outcomeSentence, rateText, recovery, runwayReadings, EDGE_INPUTS } from "./runway-outcome.ts";
import { BASELINE } from "../m8/fixtures.ts";

const run = (values) => {
  const r = calculateRunwayForm({ ...baselineDraft(), ...values }, 1);
  assert.ok(r.ok);
  return r.run;
};

test("3% growth: one of six inputs changed, outcome sentence first names the shortfall", () => {
  const r = run({ "A-03": "3" });
  const { changed, total } = changedInputs(r);
  assert.equal(total, 6);
  assert.deepEqual(changed.map((c) => [c.id, c.from, c.to]), [["A-03", "6.0%", "3.0%"]]);
  assert.equal(changedLine(r), "growth 6.0% → 3.0% (1 of 6)");
  assert.equal(outcomeSentence(r),
    "With revenue growth at 3.0% instead of 6.0%, cash falls below zero in Sep 2028 (−179,205 USD). Runway is 20 months. The baseline ends Dec 2028 at +1,196,313 USD.");
});

test("6% growth (the sample) stays at or above zero and reads 24+ with nothing changed", () => {
  const r = run({ "A-03": "6" });
  assert.equal(changedInputs(r).changed.length, 0);
  assert.match(changedLine(r), /0 of 6/);
  const sentence = outcomeSentence(r);
  assert.match(sentence, /stays at or above zero through Dec 2028/);
  assert.match(sentence, /Runway is 24\+ months/);
  assert.match(sentence, /\+1,196,313 USD/);
});

test("rates keep one decimal and exact text", () => {
  assert.equal(rateText(0.03), "3.0%");
  assert.equal(rateText(0.143), "14.3%");
  assert.equal(rateText(0.0025), "0.25%");
});

test("edge inputs: runway 0, then recovery figures from the same periods", () => {
  const r = run(EDGE_INPUTS);
  const x = recovery(r.periods);
  assert.equal(x.runway, 0);
  assert.equal(x.firstNegative.label, "Jan 2027");
  assert.equal(Math.round(x.firstNegative.cash), -170400);
  assert.equal(x.lowest.label, "Jul 2027");
  assert.equal(Math.round(x.lowest.cash), -1111513);
  assert.equal(x.backAboveZero.label, "Dec 2027");
  assert.equal(Math.round(x.backAboveZero.cash), 156632);
  assert.equal(x.netTurnsPositive.label, "Aug 2027");
  assert.equal(Math.round(x.netTurnsPositive.netCashFlow), 35526);
  assert.equal(x.monthsBelowZero, 11);
  assert.equal(x.belowFrom, "Jan 2027");
  assert.equal(x.belowTo, "Nov 2027");
  assert.equal(Math.round(x.closing), 40176571);
  assert.equal(Math.round(x.fundingNeeded), 1111513);
});

test("3% result never recovers; RUN-2291 has no shortfall", () => {
  const x = recovery(run({ "A-03": "3" }).periods);
  assert.equal(x.runway, 20);
  assert.equal(x.backAboveZero, null);
  assert.equal(x.monthsBelowZero, 4);
  const b = recovery(BASELINE);
  assert.equal(b.runway, null);
  assert.equal(b.firstNegative, null);
  assert.ok(b.lowest.cash > 0);
  assert.equal(b.fundingNeeded, null);
});

test("the readings table is computed: 0, 20 and 24+", () => {
  const rows = runwayReadings(run(EDGE_INPUTS));
  assert.deepEqual(rows.map((r) => [r.runway, r.firstNegative]), [
    ["0", "Jan 2027 (month 1)"], ["20", "Sep 2028 (month 21)"], ["24+", "none"],
  ]);
});
