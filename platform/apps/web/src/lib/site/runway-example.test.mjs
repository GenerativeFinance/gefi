import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { initialRuns } from "../m8/model-workspace.ts";
import { CHECKS, RUNS, checkResults, checkSummary, monthlyRows, plain, runFor, runwayText } from "./runway-example.ts";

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

// #1249: an independent, exact recomputation of all 72 published Atlas balances. The expected values come from the
// inputs written out below in BigInt rationals, never from runCashFlow or ASM_0007_V4, so a change to an input, a
// growth rate, the horizon, the formula, the rounding or the floating-point accumulation fails here.
// Closing cash in month M = 5,400,000 + Σ_{m=1..M} (180,000 × 0.72 × g^(m−1) − 400,000 × 1.01^(m−1)).
const gcd = (a, b) => { a = a < 0n ? -a : a; while (b) [a, b] = [b, a % b]; return a; };
const q = (n, d = 1n) => { const g = gcd(n, d) || 1n; return d < 0n ? [-n / g, -d / g] : [n / g, d / g]; };
const add = ([a, b], [c, d]) => q(a * d + c * b, b * d);
const sub = (x, [c, d]) => add(x, [-c, d]);
const mul = ([a, b], [c, d]) => q(a * c, b * d);
const pow = (x, k) => { let r = q(1n); for (let i = 0; i < k; i++) r = mul(r, x); return r; };
const ATLAS = { opening: q(5_400_000n), revenue: q(180_000n), margin: q(72n, 100n), opex: q(400_000n), opexGrowth: q(101n, 100n), months: 24 };
const GROWTH = { baseline: q(106n, 100n), downside: q(102n, 100n), upside: q(108n, 100n) };
const LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function exactRun(g) {
  let cash = ATLAS.opening; const out = [];
  for (let m = 1; m <= ATLAS.months; m++) {
    const net = sub(mul(mul(ATLAS.revenue, ATLAS.margin), pow(g, m - 1)), mul(ATLAS.opex, pow(ATLAS.opexGrowth, m - 1)));
    cash = add(cash, net);
    out.push({ label: `${LABELS[(m - 1) % 12]} ${2027 + Math.floor((m - 1) / 12)}`, net, cash });
  }
  return out;
}
const EXACT = Object.fromEntries(Object.entries(GROWTH).map(([k, g]) => [k, exactRun(g)]));
/** Nearest integer of n/d in `unit`ths, halves away from zero; reports whether the value was exactly a half. */
const roundTo = ([n, d], unit = 1n) => {
  const s = n < 0n ? -1n : 1n, a = (n < 0n ? -n : n) * unit, whole = a / d, twice = 2n * (a % d);
  return { value: s * (whole + (twice >= d ? 1n : 0n)), tie: twice === d };
};
const dollars = (x) => { const { value } = roundTo(x); return (value < 0n ? "−" : "") + (value < 0n ? -value : value).toLocaleString("en-US"); };
const cents = (x) => Number(roundTo(x, 100n).value) / 100;

test("#1249: all 72 published balances equal an independent exact recomputation, and display rounded once", () => {
  const rows = monthlyRows();
  assert.equal(rows.length, 24);
  assert.deepEqual(Object.keys(rows[0].cash), ["baseline", "downside", "upside"]);
  let checked = 0, closest = null;
  for (const [key, run] of Object.entries(EXACT)) run.forEach((exact, i) => {
    const published = rows[i].cash[key];
    assert.equal(rows[i].label, exact.label);
    // Within 1e-6 USD of the exact rational: compared in nanodollars, exactly.
    const nano = roundTo(exact.cash, 1_000_000_000n).value, got = BigInt(Math.round(published * 1e9));
    assert.ok((got - nano < 0n ? nano - got : got - nano) <= 1000n, `${key} ${exact.label}: ${published} vs exact`);
    assert.equal(roundTo(exact.cash).tie, false, `${key} ${exact.label} is an exact half-dollar`);
    assert.equal(plain(published), dollars(exact.cash), `${key} ${exact.label} display`);
    // Distance to the nearest half-dollar boundary, in exact arithmetic.
    const [n, d] = exact.cash, frac = q((n < 0n ? -n : n) % d, d), gap = sub(frac, q(1n, 2n));
    const distance = Math.abs(Number(gap[0]) / Number(gap[1]));
    if (!closest || distance < closest.distance) closest = { key, label: exact.label, distance };
    checked++;
  });
  assert.equal(checked, 72);
  assert.deepEqual([closest.key, closest.label], ["downside", "Nov 2028"]);
  assert.ok(closest.distance < 0.0025, "the closest cell is 0.002 USD from a rounding boundary");
  assert.equal(cents(EXACT.downside[22].cash), -1_148_213.5);
});

test("#1249: the exact reference points of the three runs", () => {
  const { baseline, downside, upside } = EXACT;
  assert.equal(cents(baseline[23].cash), 1_196_312.88);
  assert.ok(baseline.every((p) => p.cash[0] >= 0n), "baseline never goes negative");
  const firstNegative = downside.findIndex((p) => p.cash[0] < 0n);
  assert.deepEqual([firstNegative + 1, downside[firstNegative].label], [20, "Aug 2028"]);
  assert.equal(cents(downside[23].cash), -1_446_712.56);
  const low = upside.reduce((m, p, i) => (p.cash[0] * upside[m].cash[1] < upside[m].cash[0] * p.cash[1] ? i : m), 0);
  assert.deepEqual([low + 1, upside[low].label, cents(upside[low].cash)], [17, "May 2028", 2_401_851.99]);
  assert.equal(cents(upside[23].cash), 3_263_326.85);
  assert.equal(runFor("downside").runway, firstNegative);
});

test("#1249: the method page's downside Jul and Aug 2028 figures equal the exact run", () => {
  const page = read("src/app/(public)/resources/methods/runway-calculation/page.tsx");
  const cell = (label) => {
    const row = page.match(new RegExp(`>${label}</th><td className="r num">([^<]+)</td><td className="r num">([^<]+)</td>`));
    assert.ok(row, `method page row ${label}`);
    return [row[1], row[2]];
  };
  for (const i of [18, 19]) {
    const exact = EXACT.downside[i], run = runFor("downside").periods[i];
    assert.deepEqual(cell(exact.label), [dollars(exact.net), dollars(exact.cash)], exact.label);
    assert.deepEqual([plain(run.netCashFlow), plain(run.cash)], [dollars(exact.net), dollars(exact.cash)]);
  }
  assert.match(page, new RegExp(`= <b>${dollars(EXACT.baseline[0].net)}</b>`), "the Jan 2027 worked example");
});

test("the versioned method keeps the first shortfall when cash later recovers", () => {
  const exact = exactRun(q(120n, 100n));
  const balances = exact.map(period => sub(period.cash, q(5_300_000n)));
  const firstNegative = balances.findIndex(([numerator]) => numerator < 0n);
  const recovery = balances.findIndex(([numerator], i) => i > firstNegative && numerator > 0n);
  assert.equal(firstNegative, 0);
  assert.equal(dollars(balances[firstNegative]), "−170,400");
  assert.equal(exact[recovery].label, "Dec 2027");
  const article = read("src/app/(public)/resources/methods/runway-calculation/page.tsx");
  assert.match(article, /MDL-0007 v1\.3/);
  assert.match(article, /January 2027 closes at −170,400 USD, so runway is 0 months/);
  assert.match(article, /Cash returns above zero in December 2027/);
});
