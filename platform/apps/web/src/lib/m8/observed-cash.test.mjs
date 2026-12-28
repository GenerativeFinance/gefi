import assert from "node:assert/strict";
import test from "node:test";
import { breachLines, breachText, cashObservations, firstBreach, incompatibleCashObservations } from "./observed-cash.ts";

const observed = cashObservations.cases[0].observedTypeScript;

test("period deltas require identical units, numerics, and UTC period boundaries", () => {
  assert.equal(incompatibleCashObservations(observed, observed), null);
  assert.equal(
    incompatibleCashObservations(observed, { ...observed, currency: "EUR" }),
    "Currency or minor-unit precision differs.",
  );
  assert.equal(
    incompatibleCashObservations(observed, { ...observed, minorDigits: 0 }),
    "Currency or minor-unit precision differs.",
  );
  assert.equal(
    incompatibleCashObservations(observed, { ...observed, method: "other" }),
    "Numerical method or version differs.",
  );
  const withDifferentPeriod = structuredClone(observed);
  withDifferentPeriod.periods[1].endExclusive = "2026-03-02";
  assert.equal(
    incompatibleCashObservations(observed, withDifferentPeriod),
    "The UTC horizons or period boundaries differ.",
  );
});

const runtimes = ["observedTypeScript", "observedPython"];
const recorded = (id) => cashObservations.cases.find((item) => item.id === id);

test("the first breach agrees with every recorded crossing in both runtimes", () => {
  const breached = new Set();
  for (const item of cashObservations.cases) for (const runtime of runtimes) {
    const run = item[runtime];
    const breach = firstBreach(run, item.input.thresholdMinor);
    assert.equal(breach.status, run.thresholdCrossing.status === "observed" ? "breached" : "not_reached", `${item.id} ${runtime}`);
    if (breach.status !== "breached") continue;
    breached.add(item.id);
    assert.equal(breach.date, run.thresholdCrossing.date);
    assert.ok(BigInt(breach.closingMinor) < BigInt(item.input.thresholdMinor));
  }
  assert.deepEqual([...breached], ["constant-burn", "threshold-equality-not-breach", "delayed-collection", "intra-month-breach-recovery"]);
});

test("the breach sentence names that day's recorded cash in and out", () => {
  const text = (id) => breachText(recorded(id).observedTypeScript, recorded(id).input.thresholdMinor);
  assert.equal(text("constant-burn"), "Cash first falls below its USD 0.00 threshold on 30 April 2026, to USD −20.00. That day USD 10.00 came in and USD 40.00 went out.");
  assert.match(text("threshold-equality-not-breach"), /USD 40\.00 threshold on 31 March 2026, to USD 10\.00/);
  assert.match(text("intra-month-breach-recovery"), /on 10 January 2026, to USD −10\.00/);
  assert.match(text("delayed-collection"), /That day USD 0\.00 came in and USD 40\.00 went out/);
  // Reaching zero cash is not a breach of a zero threshold.
  assert.equal(text("zero-burn-zero-cash"), "Cash does not fall below its USD 0.00 threshold in the recorded period.");
});

test("large amounts stay exact and an opening breach names no payment", () => {
  const { observedTypeScript: run } = recorded("large-exact-money");
  const crossing = { ...run, thresholdCrossing: { status: "observed", date: "2026-01-01", pointIndex: 0 } };
  assert.equal(breachText(crossing, "9007199254740994"),
    "Opening cash of USD 90,071,992,547,409.93 on 1 January 2026 is already below its USD 90,071,992,547,409.94 threshold.");
});

test("a crossing that disagrees with the points is unavailable", () => {
  const { observedTypeScript: run, input } = recorded("constant-burn");
  const altered = [{ pointIndex: 3 }, { date: "2026-04-29" }, { status: "not_reached", date: null, pointIndex: null }, { status: "other" }];
  for (const change of altered) {
    const copy = { ...run, thresholdCrossing: { ...run.thresholdCrossing, ...change } };
    assert.deepEqual(firstBreach(copy, input.thresholdMinor), { status: "unavailable" });
    assert.doesNotMatch(breachText(copy, input.thresholdMinor), /USD|2026/);
  }
  assert.equal(firstBreach(run, "1001").status, "unavailable");
});

test("the earlier breach comes first and the same case gives one line", () => {
  const side = (id) => ({ id, run: recorded(id).observedTypeScript, thresholdMinor: recorded(id).input.thresholdMinor });
  const order = (a, b) => breachLines(side(a), side(b)).map(({ role, id }) => [role, id]);
  assert.deepEqual(order("constant-burn", "growth-differs-from-static"), [["Baseline", "constant-burn"], ["Comparison", "growth-differs-from-static"]]);
  assert.deepEqual(order("constant-burn", "delayed-collection"), [["Comparison", "delayed-collection"], ["Baseline", "constant-burn"]]);
  assert.deepEqual(order("growth-differs-from-static", "constant-burn"), [["Comparison", "constant-burn"], ["Baseline", "growth-differs-from-static"]]);
  assert.deepEqual(order("constant-burn", "constant-burn"), [["Baseline and comparison", "constant-burn"]]);
});
