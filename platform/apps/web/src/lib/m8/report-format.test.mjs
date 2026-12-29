import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REPORT_CONTENTS, crossingNotes, figureSources, formatMinor, growthText, lastMonthLabel, periodLabel, ratioText, reportConclusion, runwayText } from "./report-format.ts";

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
  assert.equal(runwayText({ status: "unbounded", numerator: null, denominator: null }), "No current net burn, so no number of months");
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
  assert.equal(REPORT_CONTENTS.length, 8);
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

// #1552: figure sources and month notes. Neither committed artifact has a crossing, so these results are synthetic.
// One month opens at 1,000.00, falls to 100.00 on the 10th and closes at 1,000.00 after a receipt on the 20th.
const synthetic = {
  currency: "USD", minorDigits: 2, startDate: "2027-01-01", endExclusive: "2027-03-01",
  staticRunway: { status: "finite", numerator: "100000", denominator: "30000" },
  thresholdCrossing: { status: "observed", date: "2027-01-10" },
  zeroCashCrossing: { status: "not_reached", date: null },
  periods: [
    { startDate: "2027-01-01", endExclusive: "2027-02-01", openingMinor: "100000", closingMinor: "100000" },
    { startDate: "2027-02-01", endExclusive: "2027-03-01", openingMinor: "100000", closingMinor: "40000" },
  ],
};

test("a crossing inside a month that recovers is dated and never called a closing balance", () => {
  assert.deepEqual(crossingNotes(synthetic, "50000"), [{
    id: "threshold", startDate: "2027-01-01",
    text: "Balance first fell below USD 500.00 on 2027-01-10. The month closes back at or above USD 500.00.",
  }]);
  const staysBelow = { ...synthetic, thresholdCrossing: { status: "observed", date: "2027-02-01" } };
  assert.deepEqual(crossingNotes(staysBelow, "50000"), [{ id: "threshold", startDate: "2027-02-01", text: "Balance first fell below USD 500.00 on 2027-02-01." }]);
});

test("zero notes include equality, opening-date crossings say so and an unlisted date is not placed", () => {
  const zero = structuredClone(synthetic);
  zero.thresholdCrossing = { status: "not_reached", date: null };
  zero.zeroCashCrossing = { status: "observed", date: "2027-02-28" };
  zero.periods[1].closingMinor = "0";
  assert.deepEqual(crossingNotes(zero, "0"), [{ id: "zero", startDate: "2027-02-01", text: "Balance first reached zero or below on 2027-02-28." }]);
  zero.periods[1].closingMinor = "1";
  assert.match(crossingNotes(zero, "0")[0].text, /closes back above zero\.$/);

  const opening = structuredClone(synthetic);
  opening.periods[0].openingMinor = "0";
  opening.thresholdCrossing = opening.zeroCashCrossing = { status: "observed", date: "2027-01-01" };
  assert.deepEqual(crossingNotes(opening, "50000").map((note) => [note.startDate, note.text]), [
    ["2027-01-01", "The opening balance on 2027-01-01 is already below USD 500.00. The month closes back at or above USD 500.00."],
    ["2027-01-01", "The opening balance on 2027-01-01 is already at or below zero. The month closes back above zero."],
  ]);
  // A payment on the opening date is a crossing after a posting, not the opening balance.
  const sameDay = { ...synthetic, thresholdCrossing: { status: "observed", date: "2027-01-01" } };
  assert.match(crossingNotes(sameDay, "50000")[0].text, /^Balance first fell below USD 500\.00 on 2027-01-01\./);

  const outside = { ...synthetic, thresholdCrossing: { status: "observed", date: "2027-03-01" } };
  assert.deepEqual(crossingNotes(outside, "50000"), [{ id: "threshold", startDate: null, text: "Balance first fell below USD 500.00 on 2027-03-01." }]);
  // Without a supplied threshold the note claims nothing about the month's close.
  assert.equal(crossingNotes(synthetic)[0].text, "Balance first fell below the threshold on 2027-01-10.");
});

test("figure sources state the balance rule and say when there is no current net burn or no runway", () => {
  const rows = figureSources(synthetic, "50000");
  assert.deepEqual(rows.map((row) => row.exact), ["40000 minor units", "100000 ÷ 30000", "2027-01-10", "No date: not reached in the horizon"]);
  assert.match(rows[2].rule, /First recorded balance strictly below the USD 500\.00 threshold\..*after each day's postings, not only month ends/);
  assert.match(rows[3].rule, /at or below zero/);
  assert.match(figureSources({ ...synthetic, staticRunway: { status: "unbounded", numerator: null, denominator: null } })[1].exact, /^No current net burn/);
  const older = figureSources({ ...synthetic, staticRunway: undefined })[1];
  assert.deepEqual([older.fields, older.exact], [[], "Not in this artifact"]);
});
