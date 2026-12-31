import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fixture } from "../../../scripts/fixtures/gfm38-workspace-runway.mjs";
import { APPROVED_MODELS } from "./model-assistant.ts";
import { EXPLANATION_STATES, explainedFigures, FIGURE_KINDS, RUNWAY_LIMITS } from "./runway-explanation.ts";

const result = (name) => { const item = fixture(name); return { receipt: item.receipt, output: JSON.parse(item.bytes).output }; };
const figures = (value) => Object.fromEntries(explainedFigures(value).map((row) => [row.id, row]));

test("each figure is the stored one, with its unit, date and origin", () => {
  const stored = result(), rows = figures(stored);
  assert.deepEqual(Object.values(rows).map(({ id, value, kind, when }) => [id, value, kind, when]), [
    ["opening-cash", "1,000.00 USD", "Supplied", "On 2026-01-01"],
    ["net-burn", "200.00 USD", "Calculated", "2026-01-01 to 2026-02-01 (end excluded)"],
    ["static-runway", "5 complete months (exactly 100000 / 20000)", "Calculated", "From 2026-01-01"],
    ["hiring-cost", rows["hiring-cost"].value, "Projected", "2026-01-01 to 2026-04-01 (end excluded)"],
    ["closing-cash", "-70.00 USD", "Projected", "2026-03-01 to 2026-04-01 (end excluded)"],
    ["zero-cash", "2026-03-31", "Projected", "2026-01-01 to 2026-04-01 (end excluded)"],
  ]);
  const hiring = stored.output.hiringCostByPeriodMinor.reduce((sum, minor) => sum + Number(minor), 0) / 100;
  assert.ok(hiring > 0);
  assert.equal(rows["hiring-cost"].value, `${hiring.toLocaleString("en-US", { minimumFractionDigits: 2 })} USD`);
  assert.ok(Object.values(rows).every((row) => FIGURE_KINDS[row.kind]));
});

test("amounts beyond the exact range of a number stay exact", () => {
  const stored = result();
  stored.output.hiringCostByPeriodMinor = ["9007199254740993", "0", "0"];
  assert.equal(figures(stored)["hiring-cost"].value, "90,071,992,547,409.93 USD");
});

test("a fraction of a month is never rounded up", () => {
  const stored = result();
  stored.output.projection.staticRunway = { status: "finite", numerator: "199", denominator: "100", unit: "months" };
  assert.equal(figures(stored)["static-runway"].value, "1 complete month (exactly 199 / 100)");
});

test("a run without net burn or without a zero-cash day gets no made-up number", () => {
  const rows = figures(result("zeroBurn"));
  assert.equal(rows["static-runway"].value, "No current net burn");
  assert.equal(rows["zero-cash"].value, "Not reached within the horizon");
});

test("the limits are those of the declared version, and the AI state holds while no model is approved", () => {
  const { limitations } = JSON.parse(readFileSync(new URL("../../../../../services/quant-engine/declarations/runway-1.0.0.json", import.meta.url), "utf8"));
  for (const text of RUNWAY_LIMITS) assert.ok(JSON.stringify(limitations).includes(text), text);
  assert.equal(APPROVED_MODELS, 0, "An approval exists: rewrite the states of the runway explanation first.");
  assert.deepEqual(EXPLANATION_STATES.map(({ id, state }) => [id, state]), [["calculation", "Shown here"], ["rehearsal", "Not shown here"], ["ai", "Unavailable"], ["draft", "None"]]);
});
