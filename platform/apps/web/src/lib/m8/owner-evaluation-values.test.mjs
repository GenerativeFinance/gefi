import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { readableReferenceValues, recordedMoney, recordedMultiple } from "./owner-evaluation-values.ts";

test("minor-unit presentation keeps zero, negative cents and amounts beyond Number precision exact", () => {
  assert.equal(recordedMoney("0", "USD minor units"), "0.00 USD (0 minor units)");
  assert.equal(recordedMoney("-1", "USD minor units"), "−0.01 USD (-1 minor units)");
  assert.equal(recordedMoney("9007199254740992", "USD minor units"), "90,071,992,547,409.92 USD (9007199254740992 minor units)");
  assert.equal(recordedMoney("9007199254740991", "USD minor units"), "90,071,992,547,409.91 USD (9007199254740991 minor units)");
  assert.equal(recordedMoney("125", "EUR minor units"), "1.25 EUR (125 minor units)");
});

test("invalid amounts and unknown currencies do not silently become money", () => {
  for (const value of [undefined, null, 0, 1.5, "", "1.5", "NaN", "Infinity", "-0", "01", "+1"])
    assert.equal(recordedMoney(value, "USD minor units"), null);
  assert.equal(recordedMoney("100", "units"), null);
  assert.equal(recordedMoney("100", "JPY minor units"), null);
});

test("period rows retain a mismatch and missing observation without inventing a date or zero", () => {
  const rows = readableReferenceValues("period-balances", { expected: ["7000", "-2000"], actual: ["6999"] }, "USD minor units");
  assert.deepEqual(rows, [
    { label: "Recorded period 1", expected: "70.00 USD (7000 minor units)", observed: "69.99 USD (6999 minor units)" },
    { label: "Recorded period 2", expected: "−20.00 USD (-2000 minor units)", observed: "Not recorded" },
  ]);
});

test("dates, missing crossings, invalid leap dates and unbounded static status remain distinct", () => {
  const rows = readableReferenceValues("cash-crossing-and-runway-tags", {
    expected: { thresholdDate: null, zeroDate: "2024-02-29", staticStatus: "unbounded" },
    actual: { thresholdDate: "2026-02-30", staticStatus: "finite" },
  }, "UTC dates and state tags");
  assert.equal(rows[0].expected, "Not reached within the modeled horizon");
  assert.match(rows[0].observed, /^Unsupported date/);
  assert.equal(rows[1].expected, "2024-02-29 (UTC)");
  assert.equal(rows[1].observed, "Not recorded");
  assert.match(rows[2].expected, /^Unbounded under the recorded static-burn definition$/);
  assert.match(rows[2].observed, /^Finite under the recorded static-burn definition$/);
});

test("a missing NAV is never reconstructed from cash and holdings", () => {
  const rows = readableReferenceValues("exact-cash-and-nav", {
    expected: { fundCashMinor: "770", holdingNavMinor: "0" },
    actual: { fundCashMinor: "770", holdingNavMinor: "0" },
  }, "USD minor units");
  assert.equal(rows[1].observed, "0.00 USD (0 minor units)");
  assert.equal(rows[2].expected, "Not recorded");
  assert.equal(rows[2].observed, "Not recorded");
});

test("rational multiples remain exact and undefined denominators never become infinity", () => {
  assert.equal(recordedMultiple({ numerator: "12", denominator: "35" }), "12/35 exact multiple");
  assert.equal(recordedMultiple({ numerator: "0", denominator: "7" }), "0/7 exact multiple");
  assert.equal(recordedMultiple({ numerator: "12", denominator: "0" }), "Undefined: recorded denominator is zero");
  assert.match(recordedMultiple({ numerator: "12", denominator: "-7" }), /^Unsupported ratio/);
  const rows = readableReferenceValues("position-units-and-rational-multiples", {
    expected: { positions: [{ units: "0", distributedMinor: "120" }] },
    actual: { positions: [{ units: "0", distributedMinor: "120" }] },
  }, "Units and rational multiples");
  assert.equal(rows[0].observed, "0 units");
  assert.equal(rows[1].observed, "120 minor units · currency not declared by this criterion");
});

test("all recorded cases remain immutable and unavailable artifact bytes are not synthesized", () => {
  const data = JSON.parse(readFileSync(new URL("./owner-evaluation.json", import.meta.url), "utf8"));
  const before = JSON.stringify(data);
  let cases = 0;
  for (const study of data.profiles) for (const observation of study.observations) {
    cases++;
    for (const [id, item] of Object.entries(observation.criteria)) {
      const rows = readableReferenceValues(id, item, study.metrics[id].unit);
      if (id === "complete-owner-artifact") assert.equal(rows, null);
      else {
        assert.ok(rows.length > 0);
        assert.ok(rows.every(row => row.expected === row.observed));
      }
    }
  }
  assert.equal(cases, 18);
  assert.equal(JSON.stringify(data), before);
  assert.equal(readableReferenceValues("future-criterion", { expected: "1", actual: "1" }, "USD minor units"), null);
});
