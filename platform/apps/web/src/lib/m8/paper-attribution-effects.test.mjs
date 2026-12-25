import { test } from "node:test";
import assert from "node:assert/strict";
import { attributionEffects, effectsForState } from "./paper-attribution-effects.ts";
import { MONTH_END_CLOSES, novemberAttribution } from "./paper-portfolio-history.ts";
import { boardScreen } from "./paper-portfolio-board-data.ts";
import { formatPp } from "./paper-portfolio-tools.ts";

const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-12, `${message}: ${a} against ${b}`);
const number = text => Number(text.replace("−", "-"));

test("allocation, selection and interaction sum to the active return and to the holding table's total", () => {
  const e = attributionEffects(), a = novemberAttribution();
  assert.equal(e.ok, true);
  near(e.allocation + e.selection + e.interaction, a.ret - a.benchRet, "effects");
  near(e.active, a.activeTotal, "holding table total");
  near(e.groups.reduce((s, g) => s + g.weight, 0), 1, "weights");
  near(e.groups.reduce((s, g) => s + g.weight * g.ret, 0), a.ret, "group returns rebuild PF-01");
  near(e.groups.reduce((s, g) => s + g.benchWeight * g.benchRet, 0), a.benchRet, "group returns rebuild BM-01");
});

test("the shown effects and the Rounding row add up to the shown difference; no value reads −0.00", () => {
  const e = attributionEffects();
  const shown = [e.allocation, e.selection, e.interaction, e.rounding].map(v => formatPp(v));
  assert.deepEqual(shown, ["−0.09", "+0.25", "0.00", "−0.01"]);
  assert.equal(formatPp(e.active), "+0.15");
  assert.equal(shown.reduce((s, t) => s + number(t), 0).toFixed(2), number(formatPp(e.active)).toFixed(2));
});

test("a missing start close, end close or benchmark withholds the split and names what is missing", () => {
  const without = (symbol, i) => ({ ...MONTH_END_CLOSES, [symbol]: MONTH_END_CLOSES[symbol].map((c, k) => k === i ? null : c) });
  for (const [closes, named] of [[without("NVDA", 3), /NVDA has no 31 Oct 2026 close/], [without("GOOGL", 4), /GOOGL has no 30 Nov 2026 close/], [without("VTI", 3), /VTI has no 31 Oct 2026 close/]]) {
    const e = attributionEffects({ closes });
    assert.equal(e.ok, false);
    assert.match(e.reason, named);
  }
  const none = attributionEffects({ benchmark: false });
  assert.equal(none.ok, false);
  assert.match(none.reason, /BM-01 benchmark is not supplied/);
});

test("every attribution state has its own treatment and denied shows nothing", () => {
  const seen = Object.fromEntries(boardScreen("attribution").states.map(s => { const v = effectsForState(s.key); return [s.key, v && (v.kind === "figures" ? `figures${v.retained ? ", retained" : ""}` : v.label)]; }));
  assert.deepEqual(seen, { month: "figures", insufficient: "Withheld", traded: "Not calculated for this month", missing: "Withheld", nobenchmark: "Withheld", denied: null, offline: "figures, retained" });
});

test("the attribution page offers no sort and does not tell the reader to use one", () => {
  for (const s of boardScreen("attribution").states) assert.doesNotMatch(s.task ?? "", /\bsort\b|switch to the sleeve/i, s.key);
});
