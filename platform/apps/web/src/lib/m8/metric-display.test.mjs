import assert from "node:assert/strict";
import test from "node:test";
import { chartBars, connectedResult, exactRepresentation, METRIC_STATES, moneyText, parseGrowth, RATE_INPUTS, rateText, rateWithUnit } from "./metric-display.ts";

test("stored fractions display as percentages with two decimals", () => {
  assert.deepEqual(RATE_INPUTS.map((a) => [a.id, a.value, rateWithUnit(a.value, a.unit)]), [
    ["A-03", 0.06, "6.00% per month"],
    ["A-04", 0.72, "72.00% of revenue"],
    ["A-06", 0.01, "1.00% per month"],
  ]);
  assert.equal(rateText(0.0625), "6.25%");
  assert.equal(rateText(0), "0.00%");
});

test("an analyst types 3 and the stored fraction is exactly 0.03", () => {
  const entry = parseGrowth("3");
  assert.deepEqual(entry, { ok: true, fraction: 0.03 });
  assert.deepEqual(exactRepresentation(0.03), {
    stored: "0.03", percentagePoints: "3", binary64: "0.029999999999999999", json: '{"id":"A-03","value":0.03,"unit":"%/month"}',
  });
  assert.equal(parseGrowth("14.3").fraction, 0.143);
  assert.equal(parseGrowth("-0").fraction, 0);
  for (const bad of ["", "  ", "3,5", "abc", "-100", "101"]) assert.equal(parseGrowth(bad).ok, false, bad);
});

test("money keeps sign and currency and rounds only for display", () => {
  assert.equal(moneyText(1196312.6), "USD 1,196,313");
  assert.equal(moneyText(-258661.5), "USD −258,662");
  assert.equal(moneyText(0), "USD 0");
  assert.equal(moneyText(-0.4), "USD 0");
  assert.equal(moneyText(-1234, "de-DE"), "USD −1.234");
  assert.throws(() => moneyText(NaN));
});

test("cards, chart and table come from the same rows", () => {
  const baseline = connectedResult(0.06);
  assert.equal(baseline.rows.length, 24);
  assert.equal(baseline.closing, moneyText(baseline.rows[23].cash));
  assert.equal(baseline.runway, "24+ months");
  const slower = connectedResult(0.03);
  assert.equal(slower.closing, moneyText(slower.rows[23].cash));
  assert.match(slower.runway, /^\d+ months$/);
  assert.equal(slower.belowZero, slower.rows[Number.parseInt(slower.runway)].label);
  const bars = chartBars(slower.rows);
  assert.deepEqual(bars.bars.map((b) => b.value), slower.rows.map((r) => r.cash));
  assert.deepEqual(bars.bars.filter((b) => b.negative).map((b) => b.label), slower.rows.filter((r) => r.cash < 0).map((r) => r.label));
  for (const b of bars.bars) assert.ok(b.negative ? b.y >= bars.zeroY - 1e-9 : b.y + b.height <= bars.zeroY + 1e-9, b.label);
});

test("metric states stay distinct; only zero and measured read as numbers", () => {
  assert.deepEqual(METRIC_STATES.map((s) => s.state), ["measured", "zero", "missing", "stale", "failed", "restricted"]);
  for (const s of METRIC_STATES) {
    if (["missing", "failed", "restricted"].includes(s.state)) assert.doesNotMatch(s.value, /\d/, s.state);
    assert.ok(s.note.length > 20, s.state);
  }
  assert.equal(METRIC_STATES.find((s) => s.state === "measured").value, connectedResult(0.06).closing);
});

test("table amounts drop the currency the heading names, nothing else", async () => {
  const { amountText } = await import("./metric-display.ts");
  for (const n of [1196312.6, -927714.5, -258661.5, 0, -0.4, 42]) assert.equal(`USD ${amountText(n)}`, moneyText(n), String(n));
});

test("one money convention: shared formatters write a true minus and never a hyphen (#96)", async () => {
  const { usd } = await import("./fixtures.ts");
  const { signedUsd } = await import("./model-workspace.ts");
  assert.equal(usd(-1446713.2), "\u22121,446,713");
  assert.equal(usd(-0.4), "0");
  assert.equal(usd(-0.004, 2), "0.00");
  assert.equal(usd(-12.5, 2), "\u221212.50");
  assert.equal(usd(1196312.6), "1,196,313");
  assert.equal(signedUsd(-2643025.4), "\u22122,643,025");
  assert.equal(signedUsd(2643025.4), "+2,643,025");
  assert.equal(moneyText(-1446713.2), `USD ${usd(-1446713.2)}`);
  for (const text of [usd(-927715), signedUsd(-927715), moneyText(-927715)]) assert.ok(!text.includes("-"), text);
});
