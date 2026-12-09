import assert from "node:assert/strict";
import test from "node:test";
import { recordedMetricText } from "./recorded-metric.ts";

test("a recorded zero remains a measurement, while missing values and populations stay explicit", () => {
  assert.equal(recordedMetricText({ value: 0, unit: "model and stress calls", denominator: 720 }),
    "0 model and stress calls · n=720");
  assert.equal(recordedMetricText({ value: 0, unit: "observations", denominator: null }),
    "0 observations · population not supplied");
  assert.equal(recordedMetricText({ value: null, unit: "observations", denominator: null }),
    "Unavailable · population not supplied");
  assert.equal(recordedMetricText({ value: null, unit: "share of deals", denominator: 240 }),
    "Unavailable · n=240");
});

test("only declared fractions become percentages, and n stays separate from the measured value", () => {
  assert.equal(recordedMetricText({ value: 0.9458333333333333, unit: "share of deals", denominator: 240 }),
    "94.6% of deals · n=240");
  assert.equal(recordedMetricText({ value: 0, unit: "fraction of units", denominator: 12_000 }),
    "0% of units · n=12,000");
  assert.equal(recordedMetricText({ value: 0.006, unit: "%", denominator: null }),
    "0.006 % · population not supplied");
  assert.equal(recordedMetricText({ value: 0.000002, unit: "seconds", denominator: null }),
    "0.000002 seconds · population not supplied");
});
