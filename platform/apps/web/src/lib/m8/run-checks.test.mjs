import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineDraft, calculateSessionRun, initialRuns } from "./model-workspace.ts";
import { c01Withheld, reconciliation, runChecks, RUN_CHECK_STATUS_LABEL } from "./run-checks.ts";

const status = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.status]));
const evidence = (checks, id) => checks.find((c) => c.id === id).evidence;
const local3 = () => {
  const result = calculateSessionRun({ ...baselineDraft(), "A-03": "3" }, 1);
  assert.ok(result.ok);
  return result.run;
};

test("the 3% run passes C-01 with the spec's arithmetic and keeps four distinct statuses", () => {
  const checks = runChecks(local3());
  assert.deepEqual(status(checks), {
    c01: "passes", coverage: "passes", deterministic: "passes", c02: "passes", realism: "not_checked", accuracy: "not_applicable",
  });
  assert.equal(evidence(checks, "c01"), "A-01 5,400,000 + (−6,327,715) = −927,715; tolerance 0.50 USD");
  assert.equal(evidence(checks, "coverage"), "24 of 24, Jan 2027 – Dec 2028");
  assert.match(evidence(checks, "deterministic"), /runway 20, first below zero Sep 2028, closing −927,715 \(within 0\.50 USD\)$/);
  assert.equal(new Set(checks.map((c) => RUN_CHECK_STATUS_LABEL[c.status])).size, 3);
});

test("RUN-2291 and RUN-2292 pass with their own figures", () => {
  const [baseline, downside] = initialRuns();
  const b = runChecks(baseline);
  assert.match(evidence(b, "c01"), /= \+1,196,313;/);
  assert.match(evidence(b, "deterministic"), /runway 24\+, first below zero none, closing \+1,196,313/);
  const d = runChecks(downside);
  assert.match(evidence(d, "c01"), /= −1,446,713;/);
  assert.match(evidence(d, "deterministic"), /runway 19, first below zero Aug 2028/);
  assert.ok([...b, ...d].filter((c) => c.id !== "realism" && c.id !== "accuracy").every((c) => c.status === "passes"));
});

test("a tampered closing balance fails C-01 and names both numbers", () => {
  const run = local3();
  const periods = run.periods.map((p, i) => (i === run.periods.length - 1 ? { ...p, cash: -900_000 } : p));
  const tampered = { ...run, periods };
  assert.equal(reconciliation(tampered).reconciled, false);
  const checks = runChecks(tampered);
  assert.equal(status(checks).c01, "fails");
  assert.equal(
    evidence(checks, "c01"),
    "A-01 5,400,000 + (−6,327,715) = −927,715, but closing cash reads −900,000; tolerance 0.50 USD",
  );
  assert.equal(status(checks).deterministic, "fails");
});

test("missing periods fail coverage", () => {
  const run = local3();
  const checks = runChecks({ ...run, periods: run.periods.slice(0, 23) });
  assert.equal(status(checks).coverage, "fails");
  assert.match(evidence(checks, "coverage"), /^23 of 24/);
});

test("a tampered closing balance withholds the comparison and result headline", () => {
  const run = local3();
  assert.equal(c01Withheld(run, "Comparison"), undefined);
  const periods = run.periods.map((p, i) => (i === run.periods.length - 1 ? { ...p, cash: -900_000 } : p));
  const tampered = { ...run, periods };
  assert.equal(c01Withheld(tampered, "Comparison"), `— Comparison withheld: C-01 does not reconcile for ${run.id}.`);
  assert.equal(c01Withheld(tampered, "Result"), `— Result withheld: C-01 does not reconcile for ${run.id}.`);
  assert.doesNotMatch(c01Withheld(tampered, "Comparison"), /USD|900,000|927,715|months/);
});
