import assert from "node:assert/strict";
import test from "node:test";
import { caseReading, compareStudies, studyAvailability, studyReading } from "./owner-evaluation-readable.ts";

const labels = { a: "Period closing balances", b: "Complete serialized artifact", c: "Position units" };
const obs = (id, criteria) => ({ id, information_cutoff: "2026-01-01T00:00:00Z", criteria });
const study = (over = {}) => ({
  profile: "cash",
  status: "passed",
  experiment_status: "not_run",
  proof_status: "not_run",
  privacy_status: "not_run",
  baseline_id: "hand-reference",
  cost_basis: "Explicit receipts and payments.",
  horizon: "Calendar months",
  design: "Frozen public reference cases with no fit or blind holdout.",
  protocol: { splits: { train: [], validation: [], test: ["x", "y"] }, excluded: [] },
  metrics: { a: { unit: "USD minor units", matched: 2, denominator: 2 }, b: { unit: "exact serialized values", matched: 2, denominator: 2 } },
  observations: [
    obs("x", { a: { matches: true, expected: "1", actual: "1" }, b: { matches: true } }),
    obs("y", { a: { matches: true, expected: "2", actual: "2" }, b: { matches: true } }),
  ],
  ...over,
});

test("the count states what it covers and what it does not", () => {
  const reading = studyReading(study(), labels);
  assert.equal(reading.headline, "2 of 2 recorded reference cases match the independent hand reference on every criterion that applies to them.");
  assert.match(reading.countMeaning, /not a measured accuracy, return or forecast skill/);
  assert.ok(reading.notCovered.some((line) => /No investment performance/.test(line)));
  assert.ok(reading.notCovered.some((line) => /0 training and 0 validation cases/.test(line)));
  assert.match(reading.notCovered.at(-1), /Full model experiment not run; proof not run; privacy not run/);
});

test("a case with a mismatch is not counted as fully matched", () => {
  const s = study();
  s.observations[1].criteria.a.matches = false;
  assert.match(studyReading(s, labels).headline, /^1 of 2 /);
});

test("a criterion that applies to fewer cases says so", () => {
  const s = study({ metrics: { a: { unit: "USD", matched: 2, denominator: 2 }, c: { unit: "units", matched: 1, denominator: 1 } } });
  assert.equal(studyReading(s, labels).criteria[1].note, "Applies to 1 of 2 cases; the others record no value for it.");
});

test("availability labels are independent", () => {
  const [reference, experiment, project] = studyAvailability(study());
  assert.deepEqual([reference.state, experiment.state, project.state], ["Passed", "Pending · not run", "Blocked"]);
  assert.equal(studyAvailability(study({ status: "failed" }))[0].tone, "bad");
});

test("studies with different units or period basis are incompatible", () => {
  assert.deepEqual(compareStudies(study(), study(), labels), { kind: "same" });
  assert.deepEqual(compareStudies(study(), study({ profile: "copy" }), labels), { kind: "compatible" });
  const other = study({ profile: "vc", horizon: "Valuation as-of date", metrics: { c: { unit: "units", matched: 1, denominator: 1 } } });
  const result = compareStudies(study(), other, labels);
  assert.equal(result.kind, "incompatible");
  assert.deepEqual(result.differences.map((d) => d.field), ["Period basis", "Period closing balances", "Complete serialized artifact", "Position units"]);
  assert.equal(result.differences[3].base, "Not measured");
});

test("matching units do not make different baselines or information cutoffs compatible", () => {
  const base = study();
  const other = study({
    profile: "other",
    baseline_id: "another-reference",
    observations: [obs("x", {}), { ...obs("y", {}), information_cutoff: "2027-01-01T00:00:00Z" }],
  });
  const result = compareStudies(base, other, labels);
  assert.equal(result.kind, "incompatible");
  assert.deepEqual(result.differences.map((difference) => difference.field), ["Reference baseline", "Information cutoffs (UTC)"]);
  assert.equal(result.differences[0].other, "another-reference");
  assert.match(result.differences[1].other, /2027-01-01T00:00:00Z/);
});

test("a match flag without values is an evidence-blocked metadata record", () => {
  const s = study({ metrics: { ...study().metrics, c: { unit: "units", matched: 1, denominator: 1 } } });
  const reading = caseReading(s.observations[0], s, labels);
  assert.deepEqual(reading.blocked.map((row) => row.label), ["Complete serialized artifact"]);
  assert.equal(reading.rows[0].values, "Inspect expected and observed values below");
  assert.deepEqual(reading.notApplicable, ["Position units"]);
  assert.equal(reading.mismatches, 0);
});
