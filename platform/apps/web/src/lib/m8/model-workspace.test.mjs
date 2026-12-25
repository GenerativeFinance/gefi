import { test } from "node:test";
import assert from "node:assert/strict";
import {
  baselineDraft,
  calculateSessionRun,
  comparisonSummary,
  decimalCommaFix,
  journeyQuery,
  signedUsd,
  formatAssumptionValue,
  parseInputs,
  parsePercent,
  percentText,
  filterModels,
  initialRuns,
  inputSignature,
  readingText,
  readRegistry,
  readRunwayInput,
  reportBundle,
  sourceBoundExplanation,
  summarizeRun,
} from "./model-workspace.ts";
// Form text as the builder shows it: rates in percentage points (6 = 6%).
const raw = () => baselineDraft();

test("persisted and unknown sources cannot fall back to fixtures", () => {
  assert.equal(readRegistry("persisted", {}).kind, "unavailable");
  assert.equal(readRegistry("typo", {}).kind, "unavailable");
  assert.equal(readRegistry("demo", {}).items.length, 6);
});
test("registry filters are jointly scoped, searchable and deterministically sorted", () => {
  assert.equal(
    filterModels({ project: "PRJ-014", class: "predictive" }).length,
    0,
  );
  assert.deepEqual(
    filterModels({ q: " ATLAS Ana ", project: "PRJ-014", sort: "name" }).map(
      (m) => m.id,
    ),
    ["MDL-0007"],
  );
  assert.equal(filterModels({ class: "generative" })[0].id, "MDL-0015");
});
test("blank, non-finite, unsupported rates and margin cannot create a run", () => {
  for (const [id, value] of [
    ["A-01", ""],
    ["A-02", "Infinity"],
    ["A-03", "-100"],
    ["A-04", "110"],
    ["A-05", "-4"],
    ["A-06", "1e999"],
  ]) {
    const result = calculateSessionRun({ ...raw(), [id]: value }, 1);
    assert.equal(result.ok, false, `${id} ${value}`);
    assert.ok(result.errors[id]);
  }
});
test("zero and negative-growth supported inputs remain valid without NaN", () => {
  const result = calculateSessionRun(
    { ...raw(), "A-01": "0", "A-02": "0", "A-03": "-50", "A-04": "0" },
    1,
  );
  assert.ok(result.ok);
  assert.equal(summarizeRun(result.run).runway, "0");
  assert.equal(summarizeRun(result.run).reconciled, true);
});
test("new local revisions preserve historical fixture snapshots and exact calculation lineage", () => {
  const fixtures = initialRuns();
  const oldSignature = fixtures[0].signature;
  const result = calculateSessionRun({ ...raw(), "A-03": "3" }, 1);
  assert.ok(result.ok);
  assert.equal(result.run.modelVersion, "1.3");
  assert.match(result.run.id, /^LOCAL-RUN-[a-f0-9-]{36}$/);
  assert.notEqual(result.run.id, calculateSessionRun({ ...raw(), "A-03": "3" }, 1).run.id);
  assert.equal(fixtures[0].signature, oldSignature);
  assert.equal(
    fixtures[0].assumptions.find((a) => a.id === "A-03").value,
    0.06,
  );
  assert.throws(() => {
    result.run.periods[0].cash = 0;
  }, TypeError);
  assert.notEqual(inputSignature(result.run.assumptions), oldSignature);
});
test("explanation and downloadable report reference the same actual run values and scope", () => {
  for (const run of initialRuns()) {
    const explanation = sourceBoundExplanation(run);
    const report = reportBundle(run);
    const summary = summarizeRun(run);
    assert.equal(explanation.closing, run.periods.at(-1).cash);
    assert.equal(explanation.runId, run.id);
    assert.equal(report.summary.closing, summary.closing);
    assert.equal(report.runId, explanation.runId);
    assert.equal(report.periods.length, 24);
    assert.equal(report.review, "not_recorded");
    assert.equal(report.verification, "not_integrated");
  }
});

test("extreme finite inputs cannot publish imprecise monetary outputs",()=>{ const result=calculateSessionRun({...raw(),"A-02":"1000000000000","A-03":"100"},1);assert.equal(result.ok,false);assert.ok(result.errors._form); });

test("a percentage entry of 3 is shown as 3% and calculated as exactly 0.03", () => {
  assert.equal(raw()["A-03"], "6");
  assert.equal(raw()["A-04"], "72");
  const entered = parseInputs({ ...raw(), "A-03": "3" });
  assert.ok(entered.ok);
  const growth = entered.assumptions.find((a) => a.id === "A-03");
  assert.equal(growth.value, 0.03);
  assert.equal(formatAssumptionValue(growth), "3% per month");
  // Same financial result as calculating directly with the canonical fraction.
  const viaPercent = calculateSessionRun({ ...raw(), "A-03": "3" }, 1);
  const direct = calculateSessionRun({ ...raw(), "A-03": "3%" }, 1);
  assert.deepEqual(viaPercent.run.periods, direct.run.periods);
  const fixtureMonthly = initialRuns().find((run) => run.id === "RUN-2292"); // Downside: A-03 = 0.02
  assert.deepEqual(calculateSessionRun({ ...raw(), "A-03": "2" }, 1).run.periods, fixtureMonthly.periods);
  assert.equal(Math.round(summarizeRun(viaPercent.run).closing), -927715);
});
test("empty, zero, invalid and fractional percentages", () => {
  const empty = parseInputs({ ...raw(), "A-03": "" });
  assert.equal(empty.ok, false);
  assert.match(empty.errors["A-03"], /percentage; this input cannot be blank/);
  const zero = parseInputs({ ...raw(), "A-03": "0", "A-04": "0", "A-06": "-0" });
  assert.ok(zero.ok);
  assert.deepEqual(zero.assumptions.filter((a) => a.unit !== "USD" && a.unit !== "USD/month").map((a) => a.value), [0, 0, 0]);
  assert.ok(Object.is(zero.assumptions.find((a) => a.id === "A-06").value, 0));
  for (const text of ["abc", "3%%", "1e1", "0x10", "3,5", "--3", ".5", "Infinity"]) {
    const invalid = parseInputs({ ...raw(), "A-03": text });
    assert.equal(invalid.ok, false, text);
    assert.match(invalid.errors["A-03"], /such as 3 or 2\.5/, text);
  }
  for (const [text, fraction] of [["2.5", 0.025], ["0.5", 0.005], ["14.3", 0.143], ["-0.25", -0.0025], ["6.25", 0.0625], ["100", 1], ["3%", 0.03], ["3 %", 0.03]]) {
    assert.equal(parsePercent(text), fraction, text);
    assert.equal(percentText(fraction), text.replace("%", "").trim(), text);
  }
  assert.equal(parseInputs({ ...raw(), "A-04": "100.5" }).errors["A-04"], "Use a percentage from 0 to 100 (72 = 72% of revenue).");
  assert.equal(parseInputs({ ...raw(), "A-03": "-100" }).errors["A-03"], "Use monthly growth above -100% and at most 100% (6 = 6% per month).");
});
test("review, comparison and export read rates the same way", () => {
  const result = calculateSessionRun({ ...raw(), "A-03": "2.5" }, 1);
  const report = reportBundle(result.run);
  const growth = report.assumptions.find((a) => a.id === "A-03");
  assert.equal(growth.value, 0.025);
  assert.equal(growth.display, "2.5% per month");
  assert.equal(growth.valueBasis, "fraction (0.03 = 3%)");
  assert.equal(report.assumptions.find((a) => a.id === "A-04").display, "72% of revenue");
  assert.equal(report.assumptions.find((a) => a.id === "A-01").valueBasis, "USD amount");
  assert.equal(sourceBoundExplanation(result.run).growth, 0.025);
  assert.equal(percentText(sourceBoundExplanation(result.run).growth), "2.5");
});
test("an unsubmitted review draft is exported only by explicit choice", async () => {
  const { reportExport, initialRuns } = await import("./model-workspace.ts");
  const run = initialRuns()[0];
  const draft = { choice: "request_changes", reason: "Check source dates before any release." };
  const off = JSON.stringify(reportExport(run, draft, false));
  assert.ok(!off.includes(draft.reason) && !off.includes(draft.choice));
  assert.equal(JSON.parse(off).unsubmittedDecisionDraftInclusion, "excluded");
  const on = reportExport(run, draft, true);
  assert.equal(on.unsubmittedDecisionDraft.reason, draft.reason);
  assert.equal(on.unsubmittedDecisionDraft.runId, run.id);
  assert.equal(on.unsubmittedDecisionDraftInclusion, "included_by_user_choice");
  const none = reportExport(run, undefined, true);
  assert.equal(none.unsubmittedDecisionDraft, null);
  assert.equal(none.unsubmittedDecisionDraftInclusion, "none_in_session");
  assert.equal(on.runId, run.id);
  assert.equal(on.summary.closing, JSON.parse(off).summary.closing);
});

test("swapping base and comparison runs reverses the signed closing difference", () => {
  const [baseline, downside] = initialRuns();
  const forward = comparisonSummary(baseline, downside);
  const swapped = comparisonSummary(downside, baseline);
  assert.equal(forward.baseRunId, baseline.id);
  assert.equal(forward.comparisonRunId, downside.id);
  assert.equal(forward.closingDifference, summarizeRun(baseline).closing - summarizeRun(downside).closing);
  assert.ok(forward.closingDifference > 0, "baseline ends with more cash than downside");
  assert.equal(swapped.closingDifference, -forward.closingDifference);
  assert.equal(signedUsd(forward.closingDifference).slice(1), signedUsd(swapped.closingDifference).slice(1));
  assert.equal(signedUsd(forward.closingDifference)[0], "+");
  assert.equal(signedUsd(swapped.closingDifference)[0], "−");
  assert.equal(signedUsd(0.4), "0");
  const bundle = reportBundle(downside, baseline);
  assert.deepEqual(bundle.comparison, swapped);
  assert.equal(reportBundle(downside).comparison, null);
  assert.equal(journeyQuery("RUN-2292", "RUN-2291"), "model=MDL-0007&source=demo&run=RUN-2292&compare=RUN-2291");
  assert.equal(journeyQuery("RUN-2291"), "model=MDL-0007&source=demo&run=RUN-2291");
});

test("G02-S09 result sentence reads runway and the first month below zero from the run", async () => {
  const { resultSentence } = await import("./model-workspace.ts");
  const local = calculateSessionRun({ ...raw(), "A-03": "3" }, 1);
  assert.ok(local.ok);
  assert.equal(resultSentence(local.run), "Cash lasts 20 full months. It first goes below zero in Sep 2028 (−179,205 USD).");
  const [baseline, downside] = initialRuns();
  assert.equal(resultSentence(baseline), "Cash stays above zero through Dec 2028.");
  assert.equal(resultSentence(downside), "Cash lasts 19 full months. It first goes below zero in Aug 2028 (−258,662 USD).");
});

test("changed inputs list only assumptions that differ from the baseline run", async () => {
  const { changedInputs } = await import("./model-workspace.ts");
  const local = calculateSessionRun({ ...raw(), "A-03": "3" }, 1);
  assert.ok(local.ok);
  const [baseline] = initialRuns();
  assert.deepEqual(changedInputs(local.run, baseline), [
    { id: "A-03", name: "Revenue growth", baseline: "6% per month", value: "3% per month" },
  ]);
  assert.deepEqual(changedInputs(baseline, baseline), []);
});

test("the rounded-figure difference is computed, not typed, and can differ from the unrounded one by 1", async () => {
  const { roundedFigureDifference, roundingNote } = await import("./model-workspace.ts");
  const [baseline, downside] = initialRuns();
  assert.equal(Math.round(comparisonSummary(downside, baseline).closingDifference), -2_643_025);
  assert.equal(roundedFigureDifference(downside, baseline), -2_643_026);
  const local = calculateSessionRun({ ...raw(), "A-03": "3" }, 1);
  assert.ok(local.ok);
  assert.equal(Math.round(comparisonSummary(local.run, downside).closingDifference), 518_997);
  assert.equal(roundedFigureDifference(local.run, downside), 518_998);
  // The note states the other reading where the two differ, with the same direction, and is silent where they agree.
  assert.match(roundingNote(baseline, downside), /Subtracting the two rounded closing figures gives \+2,643,026 USD instead\.$/);
  assert.match(roundingNote(downside, baseline), /gives \u22122,643,026 USD instead\.$/);
  assert.equal(roundingNote(local.run, baseline), null);
});
test("a decimal comma in a rate gets a period version only when that version is a valid entry", () => {
  const growth = { id: "A-03", unit: "%/month" }, margin = { id: "A-04", unit: "% of revenue" }, cash = { id: "A-01", unit: "USD" };
  for (const [input, fix] of [["2,5", "2.5"], ["2,50", "2.50"], [" 2,5% ", "2.5"], ["0,5", "0.5"]]) {
    assert.equal(readRunwayInput(growth, input).ok, false, `${input} is still refused as typed`);
    assert.equal(decimalCommaFix(growth, input), fix, input);
  }
  assert.equal(decimalCommaFix(margin, "72,5"), "72.5");
  for (const input of ["", undefined, "2.5", "25", "1 0", "2,555", "400,5", "1,234,5", "2,", ",5", "-2,5"])
    assert.equal(decimalCommaFix(growth, input), null, String(input));
  for (const input of ["2,5", "5,40,000", "5,400,000"]) assert.equal(decimalCommaFix(cash, input), null, input);
});
test("the reading states the value that is calculated, for USD and rates", () => {
  const read = (unit, id, input) => readingText({ unit, value: readRunwayInput({ id, unit }, input).value });
  assert.equal(read("USD", "A-01", "5,400,000"), "Read as USD 5,400,000");
  assert.equal(read("USD", "A-01", "0"), "Read as USD 0");
  assert.equal(read("USD/month", "A-02", "180000.5"), "Read as USD 180,000.50 per month");
  assert.equal(read("USD/month", "A-02", "1.23456"), "Read as USD 1.23456 per month");
  assert.equal(read("%/month", "A-03", "2.5"), "Read as 2.5% per month");
  assert.equal(read("% of revenue", "A-04", "72"), "Read as 72% of revenue");
});
