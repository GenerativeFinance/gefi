import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REPORT_CONTENTS, formatMinor, growthText, lastMonthLabel, periodLabel, ratioText, reportConclusion, runwayText } from "./report-format.ts";

// #108: readable amounts without losing exactness, and a conclusion computed from the result.
const artifact = JSON.parse(readFileSync(new URL("../../../scripts/fixtures/cash-receipt/baseline-artifact.json", import.meta.url), "utf8"));

test("minor units format exactly, beyond the safe integer range", () => {
  assert.equal(formatMinor("9007199254740993", 2, "USD"), "USD 90,071,992,547,409.93");
  assert.equal(formatMinor("-92771500", 2, "USD"), "USD −927,715.00");
  assert.equal(formatMinor("5", 2, "EUR"), "EUR 0.05");
  assert.equal(formatMinor("-1", 0, "JPY"), "JPY −1");
  assert.equal(formatMinor("0", 3, "KWD"), "KWD 0.000");
  assert.throws(() => formatMinor("1.5", 2, "USD"));
  // Round trip: stripping the formatting gives back the original integer string.
  for (const minor of ["9007199254740993", "-123456789012345678", "7"]) {
    const digits = formatMinor(minor, 2, "USD").replace(/^USD /, "").replace("−", "-").replace(/[,.]/g, "");
    assert.equal(BigInt(digits), BigInt(minor));
  }
});

test("periods, growth and runway read as a finance lead would say them", () => {
  assert.equal(lastMonthLabel("2029-01-01"), "Dec 2028");
  assert.equal(lastMonthLabel("2027-07-01"), "Jun 2027");
  assert.equal(periodLabel("2027-01-01", "2029-01-01"), "Jan 2027 – Dec 2028");
  assert.equal(growthText(40000), "4% per month");
  assert.equal(growthText(-2500), "-0.25% per month");
  assert.equal(ratioText("15", "2"), "7.5");
  assert.equal(ratioText("1", "4"), "0.2"); // 2.5 tenths rounds half to even
  assert.equal(ratioText("3", "4"), "0.8"); // 7.5 tenths rounds half to even
  assert.equal(runwayText({ status: "unbounded", numerator: null, denominator: null }), "Not limited: current net burn is zero or negative");
  assert.equal(runwayText(undefined), "Not in this artifact");
});

test("the conclusion comes from the fixture's own result", () => {
  const text = reportConclusion(artifact.result, artifact.input.thresholdMinor);
  assert.equal(
    text,
    "Over Jan 2027 – Dec 2028, cash closes at USD 90,071,983,255,670.63. Cash stays above zero for the whole period. It stays at or above the USD 500.00 threshold.",
  );
  const falling = {
    ...artifact.result,
    zeroCashCrossing: { status: "observed", date: "2028-08-01", pointIndex: 1 },
    thresholdCrossing: { status: "observed", date: "2028-07-01", pointIndex: 1 },
  };
  assert.match(reportConclusion(falling, "50000"), /reaches zero or below on 2028-08-01\. It falls below the USD 500\.00 threshold on 2028-07-01\.$/);
});

test("the report states what it contains, ending with provenance", () => {
  assert.equal(REPORT_CONTENTS.length, 7);
  assert.match(REPORT_CONTENTS[0], /^Purpose/);
  assert.match(REPORT_CONTENTS.at(-1), /^Provenance/);
});

// Recorded zero crossings include equality; an unreached strict threshold includes equality too.
test("zero and threshold equality never become strict inequalities in report prose", () => {
  const result = structuredClone(artifact.result);
  result.periods.at(-1).closingMinor = "0";
  result.zeroCashCrossing = { status: "observed", date: "2028-12-31", pointIndex: 24 };
  result.thresholdCrossing = { status: "not_reached", date: null, pointIndex: null };
  const text = reportConclusion(result, "0");
  assert.match(text, /reaches zero or below on 2028-12-31/);
  assert.match(text, /stays at or above the USD 0\.00 threshold/);
  assert.doesNotMatch(text, /falls below zero/);
});
