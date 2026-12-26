import assert from "node:assert/strict";
import test from "node:test";
import { cashTiming } from "./cash-timing.ts";

const months = ["2027-01", "2027-02", "2027-03"];
/** Opening balance plus one posting a month; `zero` overrides the producer's inclusive crossing. */
function run(closes, zero, opening = "1000000") {
  const points = [{ date: "2027-01-01", kind: "opening", closingMinor: opening },
    ...closes.map((closingMinor, index) => ({ date: `${months[index]}-15`, kind: "posting", closingMinor }))];
  const at = points.findIndex((point) => BigInt(point.closingMinor) <= 0n);
  return { result: { points,
    periods: closes.map((closingMinor, index) => ({ startDate: `${months[index]}-01`, endExclusive: `2027-0${index + 2}-01`, closingMinor })),
    zeroCashCrossing: zero ?? (at < 0 ? { status: "not_reached", date: null, pointIndex: null } : { status: "observed", date: points[at].date, pointIndex: at }) } };
}

test("a dip that recovers keeps its first date below zero and its lowest balance", () => {
  const timing = cashTiming(run(["1500000", "-1000000", "250000"]));
  assert.deepEqual(timing.firstBelowZero, { state: "read", first: { date: "2027-02-15", closingMinor: "-1000000" } });
  assert.deepEqual(timing.lowest, { date: "2027-02-15", closingMinor: "-1000000" });
  assert.deepEqual([timing.startDate, timing.endExclusive, timing.zeroOrBelow, timing.zeroFirst], ["2027-01-01", "2027-04-01", "2027-02-15", null]);
});

test("exactly zero is not below zero, and one minor unit is", () => {
  const zero = cashTiming(run(["1500000", "0", "250000"]));
  assert.deepEqual(zero.firstBelowZero, { state: "read", first: null });
  assert.equal(zero.zeroOrBelow, "2027-02-15");
  assert.equal(zero.zeroFirst, "2027-02-15");
  assert.equal(cashTiming(run(["1500000", "-1", "250000"])).firstBelowZero.first.closingMinor, "-1");
  // Zero first, then below: the two dates differ and both are kept.
  const both = cashTiming(run(["0", "-5", "250000"]));
  assert.equal(both.zeroFirst, "2027-01-15");
  assert.equal(both.firstBelowZero.first.date, "2027-02-15");
});

test("a run that never reaches zero has a lowest balance and no crossing", () => {
  const timing = cashTiming(run(["1500000", "900000", "2500000"]));
  assert.deepEqual(timing.firstBelowZero, { state: "read", first: null });
  assert.equal(timing.zeroOrBelow, null);
  assert.equal(timing.lowest.closingMinor, "900000");
});

test("a producer crossing that disagrees withholds only the first date below zero", () => {
  for (const zero of [{ status: "not_reached", date: null, pointIndex: null }, { status: "observed", date: "2027-03-15", pointIndex: 3 },
    { status: "observed", date: "2027-02-14", pointIndex: 2 }, { status: "odd" }]) {
    const timing = cashTiming(run(["1500000", "-1000000", "250000"], zero));
    assert.equal(timing.firstBelowZero.state, "withheld");
    assert.equal(timing.lowest.closingMinor, "-1000000");
    assert.equal(timing.zeroOrBelow, null);
  }
});

test("balances beyond exact floating point stay exact; the first of equal lows is named", () => {
  const timing = cashTiming(run(["9007199254740993", "9007199254740992", "9007199254740992"], undefined, "9007199254740994"));
  assert.deepEqual(timing.lowest, { date: "2027-02-15", closingMinor: "9007199254740992" });
});

test("missing, malformed or disagreeing balances are unavailable rather than guessed", () => {
  const good = run(["1", "2", "3"]);
  assert.equal(cashTiming(null).state, "unavailable");
  assert.equal(cashTiming({ result: { periods: good.result.periods } }).state, "unavailable");
  assert.equal(cashTiming({ result: { ...good.result, points: [{ date: "2027-01-01", closingMinor: 5 }] } }).state, "unavailable");
  assert.equal(cashTiming({ result: { ...good.result, points: good.result.points.slice(0, 3) } }).state, "unavailable");
});

test("a zero opening balance that falls below zero the same day is not called zero on that date", () => {
  const document = run(["-5", "-5", "250000"], undefined, "0");
  document.result.points[1].date = "2027-01-01";
  const timing = cashTiming(document);
  assert.deepEqual(timing.firstBelowZero.first, { date: "2027-01-01", closingMinor: "-5" });
  assert.equal(timing.zeroOrBelow, "2027-01-01");
  assert.equal(timing.zeroFirst, null);
});
