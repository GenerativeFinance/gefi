import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildEvidence } from "../../../scripts/build-evaluation-evidence.mjs";
import { cashGapCounts, checksForSelectedRun, readPath, recordedExperiment } from "./evaluation-evidence.ts";

const committed = JSON.parse(readFileSync(new URL("./evaluation-evidence.json", import.meta.url), "utf8"));
const built = buildEvidence();

test("the committed extract equals what the recorded evidence files produce", () => {
  assert.deepEqual(committed, JSON.parse(JSON.stringify(built)));
});

test("GF-M38: 24 hand-derived checks across 7 cases, each matched against the recorded output", () => {
  const { study, experiment } = built.runway;
  assert.equal(study.total, 24);
  assert.equal(study.matched, 24);
  assert.deepEqual(study.cases.map((item) => [item.id, item.checks.length]), [
    ["reference-hires-and-seed", 9], ["collection-delay-15-days", 4], ["no-funding-scenario", 3], ["half-even-proration", 1],
    ["stale-allowed-with-warning", 3], ["stale-blocked", 2], ["zero-funding-rejected", 2]]);
  assert.deepEqual(study.cases.filter((item) => item.outcome !== "computed").map((item) => item.id), ["stale-blocked", "zero-funding-rejected"]);
  const threshold = study.cases[0].checks.find((check) => check.path === "projection.thresholdCrossing.date");
  assert.deepEqual([threshold.expected, threshold.observed, threshold.matches], ["2026-02-28", "2026-02-28", true]);
  assert.equal(experiment.status, "passed");
  assert.deepEqual(experiment.criteria.map((c) => [c.id, c.value, c.unit, c.n]), [
    ["reference-check-agreement", 24, "checks", 24], ["balance-continuity-residual-max", 0, "USD minor units", 10],
    ["cash-conservation-residual-max", 0, "USD minor units", 30], ["hiring-proration-residual-max", 0, "USD minor units", 30],
    ["crossing-logic-violation-count", 0, "crossings", 20], ["reexecution-mismatch-count", 0, "executions", 12]]);
});

test("a check whose recorded value differs, or is absent, does not match", () => {
  const { runwayStudy } = { runwayStudy: (inputs, observed) => import("./evaluation-evidence.ts").then((m) => m.runwayStudy(inputs, observed, {})) };
  const inputs = { profile: "p", module: "m", entry: "e", cases: [{ id: "a", reference: "", input: {}, checks: [{ path: "x.y", expected: "1" }, { path: "x.z", expected: 2 }] }] };
  const observed = { cases: [{ id: "a", observed: { x: { y: "2" } }, inputUnchanged: true }], command: [], limitations: [] };
  return runwayStudy(inputs, observed).then((study) => {
    assert.equal(study.matched, 0);
    assert.deepEqual(study.cases[0].checks.map((c) => [c.matches, c.present]), [[false, true], [false, false]]);
    assert.equal(readPath({ a: [{ b: 0 }] }, "a.0.b"), 0);
    assert.equal(readPath({ a: 1 }, "constructor"), undefined);
  });
});

test("ENG-28: population, baseline, interval, exclusions, unavailable values and earlier attempts come from the record", () => {
  const g = built.generator;
  assert.equal(g.status, "passed");
  assert.deepEqual([g.population.units, g.population.entities, g.population.origins.length], [976, 153, 7]);
  assert.deepEqual(g.population.excludedByReason, { ineligible_history: 89, label_missing: 55 });
  assert.equal(g.excluded.length, 144);
  assert.equal(g.baseline.id, "seasonal_naive_bootstrap");
  assert.equal(g.primary.unit, "months of receipts");
  assert.deepEqual([g.primary.interval.level, g.primary.interval.clusters], [0.95, 153]);
  assert.ok(g.primary.interval.upper < 0);
  assert.deepEqual(g.unavailable.map((u) => [u.metric, u.detail]),
    [["static runway (and its zero-cash rule Brier score)", "7 of 976 units; the rule is scored on 969"]]);
  assert.match(g.unavailable[0].reason, /last_month_unreported/);
  assert.deepEqual(g.attempts.map((a) => [a.attempt, a.generator, a.status]), [
    [1, "cashflow-generator-1.0.0", "incomplete"], [2, "cashflow-generator-1.1.0", "failed"],
    [3, "cashflow-generator-1.2.0", "failed"], [4, "cashflow-generator-1.3.0", "passed"]]);
  assert.deepEqual(g.attempts[1].failed, ["coverage-50 failed", "coverage-90 failed"]);
  const first = g.attempts[0].unavailable.map((u) => u.metric);
  assert.deepEqual(first, ["crps-difference-by-regime · stress", "generator output", "static runway (and its zero-cash rule Brier score)"]);
  assert.match(g.attempts[0].unavailable[1].reason, /seasonal_ar_bootstrap: singular_design/);
  assert.equal(g.attempts[0].unavailable[0].reason, "No stress month of the registered synthetic process falls in this attempt's horizon months " +
    '(2023-01 to 2024-09). Development attempt 4 records "no stress horizon in development".');
});

test("recorded results parse with their units and refuse an unrecognised line", () => {
  const parsed = recordedExperiment("### X-1 Name (#1): **failed**\n\n- Criteria: `a` = -1.5 USD minor units (n=3); `b` = 0 checks.\n- Population: p.\n", "X-1");
  assert.deepEqual([parsed.status, parsed.criteria], ["failed", [{ id: "a", value: -1.5, unit: "USD minor units", n: 3 }, { id: "b", value: 0, unit: "checks", n: null }]]);
  assert.throws(() => recordedExperiment("### X-1 N: **passed**\n- Criteria: a equals 1\n", "X-1"), /unrecognised/);
  assert.throws(() => recordedExperiment("", "X-2"), /no recorded result/);
});

test("checks on the selected run: only the browser reconciliation runs; a changed run says so", () => {
  const fixture = checksForSelectedRun({ id: "RUN-2291", origin: "demo_fixture", assumptionVersion: "ASM-0007 v4" }, true);
  assert.equal(fixture.changed, false);
  assert.deepEqual(fixture.rows.map((r) => r.state), ["passed", "not_run", "not_applicable"]);
  const local = checksForSelectedRun({ id: "LOCAL-RUN-1", origin: "local_session", assumptionVersion: "ASM-0007 session revision 1" }, false);
  assert.equal(local.changed, true);
  assert.match(local.summary, /You changed assumptions/);
  assert.equal(local.rows[0].state, "failed");
});

test("#450 supplemental studies: GF-M49-FA stays failed on cash gap, GF-M50-SC passed, every attempt shown with scope", () => {
  const [m49, m50] = built.supplemental;
  assert.equal(m49.experimentId, "GF-M49-FA");
  assert.equal(m49.status, "failed");
  assert.deepEqual(m49.criteria.filter((c) => c.status !== "passed").map((c) => c.id), ["cash-gap-accuracy"]);
  assert.ok(m49.criteria.find((c) => c.id === "cash-gap-accuracy").interval.lower > 0);
  assert.deepEqual(m49.producer, { module: "gefi_quant.working_capital", version: "working-capital-1.0.0" });
  assert.match(m49.scope, /synthetic invoice population/);
  assert.deepEqual(m49.attempts.map((a) => [a.stage, a.attempt, a.status]), [["development", 1, "failed"], ["final", 1, "failed"]]);
  assert.equal(m50.experimentId, "GF-M50-SC");
  assert.equal(m50.status, "passed");
  assert.deepEqual(m50.producer, { module: "gefi_quant.securitization", version: "securitization-1.1.0" });
  assert.match(m50.scope, /^The study makes no claim about credit risk/);
  assert.deepEqual(m50.attempts.map((a) => a.status), ["incomplete", "incomplete", "failed", "failed", "passed", "passed"]);
});

test("#1550 GF-M49-FA cash gaps missed and false alarms are recounted from the stored rows and leave the study failed", () => {
  const [m49, m50] = built.supplemental;
  const final = JSON.parse(readFileSync(new URL("../../../../../evaluation/results/gfm49-forecast-accuracy/final-attempt-1.json", import.meta.url), "utf8"));
  // An independent recount: one pass over the raw rows, no shared helper.
  const tally = { withGap: 0, withoutGap: 0, model: [0, 0], baseline: [0, 0] };
  for (const unit of final.units) {
    const real = unit.actualCashGapMinor > 0;
    tally[real ? "withGap" : "withoutGap"] += 1;
    for (const method of ["model", "baseline"]) {
      if (real && unit[method].cashGapMinor === 0) tally[method][0] += 1;
      if (!real && unit[method].cashGapMinor > 0) tally[method][1] += 1;
    }
  }
  assert.deepEqual(tally, { withGap: 426, withoutGap: 1682, model: [169, 119], baseline: [316, 3] });
  assert.deepEqual(m49.cashGapCounts, { forecasts: 2108, companies: 120, withGap: 426, withoutGap: 1682,
    methods: [{ method: "model", missed: 169, falseAlarms: 119 }, { method: "baseline", missed: 316, falseAlarms: 3 }] });
  assert.equal(new Set(final.units.map((unit) => unit.entity)).size, 120);
  assert.equal(m49.status, "failed");
  assert.equal(final.decision.status, "failed");
  assert.ok(!m49.criteria.some((criterion) => /missed|alarm/i.test(criterion.id)));
  assert.equal(m50.cashGapCounts, null);
  assert.equal(committed.supplemental[1].cashGapCounts, null);
});

test("a stored cash gap that is not a whole non-negative amount is refused, not counted", () => {
  for (const bad of [-1, 1.5, "0", null, undefined]) {
    assert.throws(() => cashGapCounts({ units: [{ entity: "a", actualCashGapMinor: bad, model: { cashGapMinor: 0 }, baseline: { cashGapMinor: 0 } }] }), /whole non-negative/);
  }
  assert.throws(() => cashGapCounts({ units: [{ entity: "a", actualCashGapMinor: 0, baseline: { cashGapMinor: 0 } }] }), /whole non-negative/);
});
