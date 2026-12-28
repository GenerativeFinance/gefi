import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chartValue, countMessage, filterRows, hrefFor, pickState, resolveState, splitRow, validateFields } from "./paper-portfolio-board.ts";
import { BOARD_NAV, SCREEN_KEYS, boardScreen } from "./paper-portfolio-board-data.ts";

const raw = readFileSync(new URL("./paper-portfolio-board.json", import.meta.url), "utf8");

test("the board has the 15 G04 screens with the specified state counts", () => {
  assert.equal(SCREEN_KEYS.length, 15);
  const counts = Object.fromEntries(SCREEN_KEYS.map(k => [boardScreen(k).id, boardScreen(k).states.length]));
  assert.deepEqual(counts, { "G04-S01": 10, "G04-S02": 10, "G04-S03": 8, "G04-S04": 7, "G04-S05": 8, "G04-S06": 7, "G04-S07": 7,
    "G04-S08": 10, "G04-S09": 9, "G04-S10": 7, "G04-S11": 6, "G04-S12": 3, "G04-S13": 3, "G04-S14": 3, "G04-S15": 6 });
});

test("every state link and action resolves to a known screen and state", () => {
  for (const key of SCREEN_KEYS) {
    const screen = boardScreen(key);
    for (const st of screen.states) {
      if (st.next) assert.ok(screen.states.some(s => s.key === st.next), `${screen.id}.${st.key} next`);
      if (st.to) {
        assert.ok(SCREEN_KEYS.includes(st.to), `${screen.id}.${st.key} → ${st.to}`);
        if (st.toSt) assert.ok(boardScreen(st.to).states.some(s => s.key === st.toSt), `${screen.id}.${st.key} → ${st.to}.${st.toSt}`);
      }
    }
    for (const [, to, , st] of screen.actions ?? []) {
      assert.ok(SCREEN_KEYS.includes(to), `${screen.id} action → ${to}`);
      if (st) assert.ok(boardScreen(to).states.some(s => s.key === st), `${screen.id} action → ${to}.${st}`);
    }
  }
});

test("fixture text holds no sending, funding or trading success claim and no external links", () => {
  assert.doesNotMatch(raw, /https?:\/\//);
  assert.doesNotMatch(raw, /GeneratedArt/i);
  assert.doesNotMatch(raw, /\b(order|payment|transfer) (was )?(sent|placed|executed) successfully/i);
  assert.doesNotMatch(raw, /@[a-z0-9-]+\.[a-z]{2,}/i);
});

test("hrefFor maps screens to routes, states to query parameters and steps to their anchors", () => {
  assert.equal(hrefFor("journal"), "/portfolio/transactions");
  assert.equal(hrefFor("journal", undefined, "Paper account PF-01 · showing NVDA entries · paper ledger"), "/portfolio/transactions?q=NVDA");
  assert.equal(hrefFor("allocations", "paused"), "/portfolio/allocations?state=paused");
  assert.equal(hrefFor("licence", "held"), "/portfolio/allocations?licence=held#pf-licence");
  assert.equal(hrefFor("drift", "missing"), "/portfolio?drift=missing#pf-steps");
  assert.equal(hrefFor("receipt", "review"), "/portfolio?receipt=review#pf-steps");
  assert.equal(hrefFor("override"), "/portfolio?step=override#pf-steps", "the override step is named even without a state");
  assert.equal(hrefFor("receipt"), "/portfolio?step=receipt#pf-steps");
  assert.equal(hrefFor("drift"), "/portfolio#pf-steps");
  assert.equal(hrefFor("execution"), "/portfolio/live");
  assert.equal(hrefFor("nonsense"), "/portfolio");
  assert.equal(BOARD_NAV.length, 10);
});

test("pickState falls back to the first state for unknown values", () => {
  const s = boardScreen("journal");
  assert.equal(pickState(s, "mismatch"), "mismatch");
  assert.equal(pickState(s, ["offline", "x"]), "offline");
  assert.equal(pickState(s, "<script>"), "fixture");
  assert.equal(pickState(s, undefined), "fixture");
});

test("resolveState applies state overrides and hides what a state withholds", () => {
  const drift = boardScreen("drift");
  const missing = resolveState(drift, "missing");
  assert.equal(missing.chart, null, "noChart");
  assert.equal(missing.cards, null, "noCards");
  assert.equal(missing.rows[3][1], "No price in this snapshot");
  const denied = resolveState(boardScreen("journal"), "denied");
  assert.equal(denied.rows, null, "permission denied shows no entries");
  const full = resolveState(drift, "full");
  assert.equal(full.rows, drift.rows);
  assert.equal(full.chip, drift.chip);
});

test("splitRow, filterRows and countMessage", () => {
  const rows = boardScreen("watchlist").rows;
  const { head, cells, meta } = splitRow(rows[0]);
  assert.equal(head, "NVDA · NVIDIA");
  assert.equal(cells.length, 5);
  assert.equal(meta.act, "Transactions");
  assert.equal(filterRows(rows, "chip").length, 1, "alias words match");
  assert.equal(filterRows(rows, "").length, 6);
  assert.equal(countMessage(2, 6, "symbols", "bond"), "2 of 6 symbols match “bond”");
});

test("validateFields uses the design's rules and options", () => {
  const alloc = boardScreen("allocations").fields;
  assert.deepEqual(validateFields(alloc, {}), []);
  assert.deepEqual(validateFields(alloc, { from: "30 Nov 2026" }).map(e => e.id), ["from"]);
  assert.deepEqual(validateFields(alloc, { model: "MDL-9999 v9.9 · invented", reason: "no" }).map(e => e.id), ["model", "reason"]);
});

test("chartValue signs, rounds and never turns a missing value into zero", () => {
  assert.equal(chartValue({ decimals: 2, suffix: "%", signed: true }, -1.4), "−1.40%");
  assert.equal(chartValue({ decimals: 2, suffix: "%", signed: true }, 2.17), "+2.17%");
  assert.equal(chartValue({ decimals: 2 }, null), "Missing");
});

test("demo prices are never called real", () => {
  assert.doesNotMatch(raw, /real valuation/i);
  assert.doesNotMatch(raw, /except 30 Nov/i);
  assert.equal(raw.match(/Demo data; 30 Nov is the frozen PF-01 price/g).length, 3);
});
