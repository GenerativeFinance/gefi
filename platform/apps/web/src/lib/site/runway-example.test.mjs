import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { initialRuns } from "../m8/model-workspace.ts";
import { CHECKS, RUNS, checkResults, checkSummary, monthlyRows, runFor, runwayText } from "./runway-example.ts";

// #328: the landing result and the published consistency-check count come from the example's
// own runs, and the count is scoped to that example rather than presented as a property of
// every run.
const web = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path) => readFileSync(web + path, "utf8");

test("the three sample runs give the published results", () => {
  assert.equal(runwayText(runFor("baseline").runway), "24+ mo");
  assert.equal(runwayText(runFor("downside").runway), "19 mo");
  assert.equal(runFor("downside").firstNegative.label, "Aug 2028");
  assert.equal(Math.round(runFor("baseline").closing.cash), 1_196_313);
  assert.equal(Math.round(runFor("downside").firstNegative.cash), -258_662);
  assert.equal(runFor("upside").low.label, "May 2028");
});

test("the public use-case comparison changes only monthly growth and matches the versioned fixture", () => {
  const [baselineFixture, downsideFixture] = initialRuns();
  const baseline = runFor("baseline");
  const downside = runFor("downside");
  assert.deepEqual([baselineFixture, downsideFixture].map(({ id, modelVersion, origin }) => [id, modelVersion, origin]),
    [["RUN-2291", "1.3", "demo_fixture"], ["RUN-2292", "1.3", "demo_fixture"]]);
  assert.deepEqual(Object.keys(baseline.inputs).filter(id => baseline.inputs[id] !== downside.inputs[id]), ["A-03"]);
  assert.deepEqual([baseline.inputs["A-03"], downside.inputs["A-03"]], [0.06, 0.02]);
  assert.deepEqual(baseline.periods, baselineFixture.periods);
  assert.deepEqual(downside.periods, downsideFixture.periods);
  assert.deepEqual([baseline, downside].map(run => [run.closing.label, Math.round(run.closing.cash)]),
    [["Dec 2028", 1_196_313], ["Dec 2028", -1_446_713]]);
});

test("each check is evaluated and fails on a broken run", () => {
  assert.equal(CHECKS.length, 6);
  assert.deepEqual(checkSummary(), { passed: 6, total: 6, text: "6/6" });
  assert.ok(checkResults().every((c) => c.passed));
  const base = RUNS[0];
  const broken = { ...base, periods: base.periods.map((p, i) => (i === 5 ? { ...p, cash: p.cash + 10 } : p)) };
  const failing = CHECKS.filter((c) => !c.test(broken)).map((c) => c.id);
  assert.ok(failing.includes("roll"), "a month that doesn't roll forward is caught");
  assert.ok(!CHECKS.find((c) => c.id === "inputs").test({ ...base, inputs: { ...base.inputs, "A-04": 1.5 } }));
});

test("the monthly table has one row per month and a column per scenario", () => {
  const rows = monthlyRows();
  assert.equal(rows.length, 24);
  assert.deepEqual(Object.keys(rows[0].cash), RUNS.map((r) => r.key));
  assert.equal(rows[23].label, "Dec 2028");
});

test("no page hard-codes the check count or the hero results", () => {
  for (const page of ["src/app/(public)/page.tsx", "src/app/(public)/explore/models/page.tsx", "src/app/(public)/explore/models/cash-flow-runway/page.tsx"])
    assert.doesNotMatch(read(page), /\b6\/6\b|Checked on every run/, page);
  const landing = read("src/app/(public)/page.tsx");
  const hero = landing.slice(landing.indexOf('className="wrap hero"'), landing.indexOf("</section>"));
  assert.doesNotMatch(hero, /24\+ mo|19 mo|1,196,313|Aug 2028/);
  assert.match(hero, /monthlyRows\(\)/);
});
