import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkedOutput } from "./valuation-runs.js";

const MODELS = [{ versionId: "conversion-1_0_0", tag: "conversion-1.0.0", rows: "instruments" }, { versionId: "waterfall-1_0_0", tag: "waterfall-1.0.0", rows: "classes" }];

describe.each(MODELS)("output rule of $tag (#148, #149)", ({ versionId, tag, rows }) => {
  const { input, output } = JSON.parse(readFileSync(new URL(`../../../services/quant-engine/declarations/${tag}-example.json`, import.meta.url), "utf8"));
  const check = (change: Record<string, unknown> = {}, supplied = input) => checkedOutput(versionId, tag, supplied, { ...output, ...change });

  it("accepts the published example", () => {
    expect(check()).toEqual({ status: "passed", reason: "valuation_output_recorded" });
  });

  it.each([
    ["another model", { model: "GF-M34" }],
    ["another version", { modelVersion: "0.9.0" }],
    ["another currency", { currency: "EUR" }],
    ["another money unit", { minorDigits: 0 }],
    ["a missing row", { [rows]: output[rows].slice(1) }],
    ["rows in another order", { [rows]: [...output[rows]].reverse() }],
  ])("refuses %s", (_label, change) => {
    expect(() => check(change)).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses an unresolved clause", () => {
    expect(() => check({ unresolvedClauseCount: 1 })).toThrow();
  });
});

it("accepts classes that were sent in another order than their ids", () => {
  const { input, output } = JSON.parse(readFileSync(new URL("../../../services/quant-engine/declarations/waterfall-1.0.0-example.json", import.meta.url), "utf8"));
  expect(checkedOutput("waterfall-1_0_0", "waterfall-1.0.0", { ...input, classes: [...input.classes].reverse() }, output)).toMatchObject({ status: "passed" });
});
