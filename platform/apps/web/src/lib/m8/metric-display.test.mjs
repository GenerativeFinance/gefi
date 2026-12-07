import assert from "node:assert/strict";
import test from "node:test";
import { ASM_0007_V4 } from "./fixtures.ts";
import { initialRuns, parsePercent, summarizeRun } from "./model-workspace.ts";
import {
  assumptionSpec,
  closingCashSpec,
  displayMetric,
  formatFraction,
  formatMoney,
  quarterEndCash,
} from "./metric-display.ts";

const asm = (id) => ASM_0007_V4.find((a) => a.id === id);
const shown = (id) => displayMetric(assumptionSpec(asm(id), "ASM-0007 v4"), { state: "measured", value: asm(id).value });

test("stored fractions display as percentages with declared precision and period", () => {
  assert.equal(shown("A-03").text, "6.00% per month");
  assert.equal(shown("A-04").text, "72.00% of revenue");
  assert.equal(shown("A-06").text, "1.00% per month");
  assert.equal(shown("A-03").exact, "0.06");
  assert.equal(shown("A-04").exact, "0.72");
  assert.match(shown("A-03").rounding, /2 decimal places of a percent\. Calculations use the stored fraction 0\.06\./);
  assert.equal(shown("A-03").scope, "% per month · monthly, Jan 2027–Dec 2028 · ASM-0007 v4");
});

test("an analyst's 3 is stored as exactly 0.03 and displayed back as 3.00%", () => {
  const value = parsePercent("3");
  assert.equal(value, 0.03);
  const d = displayMetric(assumptionSpec(asm("A-03"), "local edit"), { state: "measured", value });
  assert.equal(d.text, "3.00% per month");
  assert.equal(d.exact, "0.03");
  assert.equal(formatFraction(parsePercent("2.5")), "2.50%");
});

test("money keeps its sign and currency and rounds only for display", () => {
  assert.equal(formatMoney(1196313.4567, "USD"), "USD 1,196,313");
  assert.equal(formatMoney(-12500, "USD"), "−USD 12,500");
  assert.equal(formatMoney(-0.4, "USD"), "USD 0");
  assert.equal(formatMoney(4000.5, "EUR", 2), "EUR 4,000.50");
  const d = displayMetric(closingCashSpec("RUN-2291"), { state: "measured", value: 1196313.4567 });
  assert.equal(d.exact, "1196313.4567");
  assert.match(d.rounding, /Shown to whole USD\. Calculations use the unrounded amount, 1196313\.4567 to 12 significant digits\./);
  // Digits past the 12th differ between engines; they are not shown.
  const a = displayMetric(closingCashSpec("RUN-2291"), { state: "measured", value: 1196312.8838610891 });
  const b = displayMetric(closingCashSpec("RUN-2291"), { state: "measured", value: 1196312.8838610887 });
  assert.equal(a.exact, b.exact);
  assert.equal(a.rounding, b.rounding);
});

test("zero, missing, stale, failed and restricted are distinct and never show 0 for an absent value", () => {
  const spec = closingCashSpec("RUN-2291");
  assert.equal(displayMetric(spec, { state: "measured", value: 0 }).state, "zero");
  assert.equal(displayMetric(spec, { state: "measured", value: 0 }).text, "USD 0");
  const stale = displayMetric(spec, { state: "stale", value: 5, reason: "Inputs changed after this run" });
  assert.equal(stale.state, "stale");
  assert.equal(stale.text, "USD 5");
  assert.equal(stale.reason, "Inputs changed after this run");
  for (const state of ["missing", "failed", "restricted"]) {
    const d = displayMetric(spec, { state, reason: "why" });
    assert.equal(d.state, state);
    assert.equal(d.text, "—");
    assert.equal(d.exact, null);
    assert.equal(d.rounding, null);
  }
});

test("chart rows, table rows and the run summary read the same closing cash", () => {
  const run = initialRuns().find((r) => r.id === "RUN-2291");
  const rows = quarterEndCash(run.periods, run.id);
  assert.equal(rows.length, 8);
  assert.equal(rows.at(-1).label, run.periods.at(-1).label);
  assert.equal(rows.at(-1).value, summarizeRun(run).closing);
  assert.equal(rows.at(-1).text, formatMoney(summarizeRun(run).closing, "USD"));
});
