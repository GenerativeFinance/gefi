import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FIXTURE, at, build, exactMoney, outputs } from "../../../scripts/venture-round-pack-board.mjs";
import { refusalOf } from "./round-pack-results.ts";
import { VC_REFUSALS } from "./vc-valuation-refusals.ts";

const read = (path) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");
const data = build();
const fixture = JSON.parse(read(FIXTURE));
const figure = (label) => data.figures.find((f) => f.label === label).text;

test("the committed data, digests and tables match the fixture", () => {
  for (const [path, text] of Object.entries(outputs())) assert.equal(read(path), text, path);
});

test("every figure and grid cell resolves in the fixture; a missing path is refused", () => {
  for (const f of data.figures) assert.notEqual(at(fixture, f.path), undefined, f.path);
  for (const c of data.grid.cells) assert.notEqual(at(fixture, c.path), undefined, c.path);
  assert.throws(() => at(fixture, "results.valuation.base.output.fairValue"), /not in the source file/);
});

// Worked from the inputs alone: target proceeds = investment × multiple; share at exit = proceeds ÷ exit equity;
// share now = share at exit ÷ retention; post-money = investment ÷ share now.
test("the headline value agrees with a calculation that does not use the model", () => {
  const i = fixture.results.valuation.base.input;
  const equity = (BigInt(i.exitMetricMinor) * BigInt(i.exitMultiplePpm)) / 1_000_000n - BigInt(i.exitNetDebtMinor);
  const kept = i.dilutionRounds.reduce((n, r) => n * BigInt(1_000_000 - r.dilutionPpm), 1n);
  const scale = 1_000_000n ** BigInt(i.dilutionRounds.length);
  const post = (equity * kept * 1_000_000n) / (scale * BigInt(i.target.valuePpm));
  assert.equal(String(post), fixture.results.valuation.base.output.impliedPostMoneyMinor);
  assert.equal(String(post - BigInt(i.investmentMinor)), fixture.results.valuation.base.output.impliedPreMoneyMinor);
  assert.equal(figure("Implied pre-money").replace(/[^\d.]/g, ""), "5098000.00");
});

test("an exact amount is divided by its denominator and rounded half to even", () => {
  // 2,500,000,001 cents × 6.5 = 32,500,000,013 / 2 cents.
  assert.equal(exactMoney({ numerator: "32500000013", denominator: "2" }), "USD 162,500,000.06");
  assert.equal(exactMoney({ numerator: "5", denominator: "2" }), "USD 0.02");
  assert.equal(exactMoney({ numerator: "-7", denominator: "2" }), "USD −0.04");
  assert.equal(exactMoney({ numerator: "10", denominator: "3" }), "USD 0.03");
  assert.throws(() => exactMoney({ numerator: "1", denominator: "0" }), /positive denominator/);
});

test("the grid has every combination once, one base case, and no invented run id", () => {
  assert.equal(data.grid.cells.length, data.grid.multiples.length * data.grid.roundCounts.length);
  assert.equal(new Set(data.grid.cells.map((c) => `${c.multiple}:${c.rounds}`)).size, data.grid.cells.length);
  const base = data.grid.cells.filter((c) => c.base);
  assert.equal(base.length, 1);
  assert.equal(base[0].preMoney, figure("Implied pre-money"));
  for (const c of data.grid.cells) assert.equal(c.run, "Fictional record · not a stored run");
});

test("every refusal case in the fixture has a state, and shared messages are reused unchanged", () => {
  const cases = [...fixture.results.valuation.cases, ...fixture.results.runway.cases].map((c) => c.id);
  const refusals = data.states.filter((s) => s.code);
  assert.deepEqual(refusals.map((s) => s.case), cases);
  for (const known of Object.values(VC_REFUSALS)) {
    const state = refusals.find((s) => s.code === known.code);
    assert.equal(state.message, known.message);
    assert.equal(state.runStatus, known.runStatus);
  }
  const view = readFileSync(new URL("../../components/m8/venture-round-pack/round-pack-view.tsx", import.meta.url), "utf8");
  for (const s of refusals) {
    if (s.runStatus === "passed") assert.ok(view.includes(`data-state="${s.id}">${s.message}<`), s.id);
    else {
      const page = refusalOf({ status: s.runStatus, reason: s.code, input: {} });
      assert.deepEqual([page.state, page.message], [s.id, s.message]);
    }
  }
  assert.match(refusals.find((s) => s.case === "ownership-above-100").shown, /Pre-money USD [−-]/);
  assert.equal(new Set(data.states.map((s) => s.id)).size, data.states.length);
});
