import { test } from "node:test";
import assert from "node:assert/strict";
import { PF_01, portfolioValue } from "./fixtures.ts";
import { boardScreen } from "./paper-portfolio-board-data.ts";
import { resolveState } from "./paper-portfolio-board.ts";
import { holdingsFor, parseReserve } from "./paper-rebalance.ts";
import { STRESS_NO_ACCESS, parseFall, stressLoss, stressUnavailable } from "./paper-risk-stress.ts";

test("falls of 20% and 5% lose 17,336.40, 16.02% of 108,204.00, and cash does not change", () => {
  const r = stressLoss({ shares: 20, bond: 5 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.rows.map(x => [x.value, x.loss, x.after]), [[83758, 16751.6, 67006.4], [11696, 584.8, 11111.2], [PF_01.cash, 0, PF_01.cash]]);
  assert.equal(r.loss, 17336.4);
  assert.equal(r.after, 90867.6);
  assert.equal(r.value, portfolioValue().total);
  assert.equal((r.share * 100).toFixed(2), "16.02");
});

test("zero falls give a real zero, full falls leave the cash, and shown rows always add up to the total", () => {
  assert.equal(stressLoss({ shares: 0, bond: 0 }).loss, 0);
  assert.equal(stressLoss({ shares: 100, bond: 100 }).after, PF_01.cash);
  const odd = stressLoss({ shares: 33.33, bond: 7.77 });
  assert.equal(odd.rows.reduce((s, r) => s + Number(r.loss.toFixed(2)), 0).toFixed(2), odd.loss.toFixed(2));
  assert.equal((odd.loss + odd.after).toFixed(2), odd.value.toFixed(2));
});

test("a missing price withholds the loss", () => {
  const r = stressLoss({ shares: 20, bond: 5 }, holdingsFor("price_unavailable"));
  assert.equal(r.ok, false);
  assert.match(r.reason, /^NVDA has no price/);
});

test("a fall is read with the same rules as cash to keep, then limited to 100", () => {
  for (const [raw, pct] of [["20", 20], [" 5 ", 5], ["0", 0], ["10.50", 10.5], ["100", 100], ["100.00", 100]]) assert.deepEqual(parseFall(raw, "shares"), { ok: true, pct }, raw);
  for (const raw of ["", "  ", "10,50", "-5", "−5", "20%", "abc", "1e1", "5.123", "100.01", "1,000", "NaN"]) {
    const read = parseFall(raw, "bond");
    assert.equal(read.ok, false, raw);
    if (parseReserve(raw).ok) assert.match(read.message, /is above 100/, raw);
  }
  assert.match(parseFall("10,50", "shares").message, /“10,50” cannot be read.*Use a period for decimals/);
  assert.match(parseFall("", "bond").message, /^Enter the fall in the bond fund/);
});

test("the calculation is off, with a reason, in the missing, cash-only and denied states only", () => {
  const off = boardScreen("risk").states.filter(s => stressUnavailable(s.key) !== null).map(s => s.key);
  assert.deepEqual(off, ["missing", "flat", "denied"]);
  assert.match(stressUnavailable("missing"), /NVDA has no price/);
  assert.match(stressUnavailable("flat"), /holds only cash/);
  assert.equal(stressUnavailable("denied"), STRESS_NO_ACCESS);
  assert.equal(stressUnavailable("not-a-state"), STRESS_NO_ACCESS, "an unknown state fails closed");
  assert.match(STRESS_NO_ACCESS, /cannot read PF-01 risk/);
  assert.doesNotMatch(STRESS_NO_ACCESS, new RegExp(PF_01.holdings.map(h => h.symbol).join("|") + "|share|stock|bond|cash|holding", "i"), "no access names no holding");
});

test("shortfall and mandate limits follow value-at-risk in every state that shows the figures card", () => {
  const screen = boardScreen("risk");
  const shown = screen.states.map(s => [s.key, resolveState(screen, s.key).cards]).filter(([, cards]) => cards);
  assert.equal(shown.length, screen.states.length - 1, "only denied hides the card");
  for (const [key, cards] of shown) {
    const rows = cards.find(c => c.title === "Risk figures and what each rests on").rows, at = rows.findIndex(([k]) => k === "Value-at-risk");
    assert.equal(rows[at + 1][0], "Expected shortfall", key);
    assert.match(rows[at + 1][1], /^Withheld · no daily prices; confidence level and horizon not decided/);
    assert.equal(rows[at + 2][0], "Mandate limits", key);
    assert.match(rows[at + 2][1], /^Not checked · no portfolio mandate has been accepted; this is not a pass/);
  }
});
