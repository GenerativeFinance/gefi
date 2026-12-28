import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkedOutput } from "./valuation-runs.js";

const MODELS = [
  { versionId: "cap-table-1_0_0", tag: "cap-table-1.0.0", rows: "trace" },
  { versionId: "waterfall-1_0_0", tag: "waterfall-1.0.0", rows: "classes" },
  { versionId: "conversion-1_0_0", tag: "conversion-1.0.0", rows: "instruments" },
  { versionId: "follow-on-1_0_0", tag: "follow-on-1.0.0", rows: "comparisons" },
  { versionId: "capital-budgeting-1_0_1", tag: "capital-budgeting-1.0.1", rows: "projects" },
];

describe.each(MODELS)("output rule of $tag (#147, #148, #149, #150, #153)", ({ versionId, tag, rows }) => {
  const { input, output } = JSON.parse(readFileSync(new URL(`../../../services/quant-engine/declarations/${tag}-example.json`, import.meta.url), "utf8"));
  const check = (change: Record<string, unknown> = {}, supplied = input) => checkedOutput(versionId, tag, supplied, { ...output, ...change });

  it("accepts the published example", () => {
    expect(check()).toEqual({ status: "passed", reason: "valuation_output_recorded" });
  });

  it.each([
    ["another model", { model: "GF-M33" }],
    ["another version", { modelVersion: "0.9.0" }],
    ["another currency", { currency: "EUR" }],
    ["another money unit", { minorDigits: 0 }],
    ["a missing row", { [rows]: output[rows].slice(1) }],
    ["rows in another order", { [rows]: [...output[rows]].reverse() }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(change)).toThrow("valuation_output_identity_mismatch");
  });
});

it.each([
  ["waterfall-1_0_0", "waterfall-1.0.0"],
  ["conversion-1_0_0", "conversion-1.0.0"],
])("%s refuses an unresolved clause", (versionId, tag) => {
  const { input, output } = JSON.parse(readFileSync(new URL(`../../../services/quant-engine/declarations/${tag}-example.json`, import.meta.url), "utf8"));
  expect(output.unresolvedClauseCount).toBe(0);
  expect(() => checkedOutput(versionId, tag, input, { ...output, unresolvedClauseCount: 1 })).toThrow("valuation_output_identity_mismatch");
});

it("accepts classes that were sent in another order than their ids", () => {
  const { input, output } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/declarations/waterfall-1.0.0-example.json", import.meta.url), "utf8"));
  expect(checkedOutput("waterfall-1_0_0", "waterfall-1.0.0", { ...input, classes: [...input.classes].reverse() }, output)).toMatchObject({ status: "passed" });
});
