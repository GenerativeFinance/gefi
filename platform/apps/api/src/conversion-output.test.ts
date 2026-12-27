import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkedOutput } from "./valuation-runs.js";

const example = JSON.parse(readFileSync(new URL("../../../services/quant-engine/declarations/conversion-1.0.0-example.json", import.meta.url), "utf8"));
const check = (output: unknown, input = example.input) => checkedOutput("conversion-1_0_0", "conversion-1.0.0", input, output);

describe("GF-M36 output rule (#149)", () => {
  it("accepts the published example", () => {
    expect(check(example.output)).toEqual({ status: "passed", reason: "valuation_output_recorded" });
  });

  it.each([
    ["another version", { modelVersion: "conversion-1.1.0" }],
    ["another currency", { currency: "EUR" }],
    ["another money unit", { minorDigits: 0 }],
    ["a contract that is missing", { instruments: example.output.instruments.slice(1) }],
    ["contracts in another order", { instruments: [...example.output.instruments].reverse() }],
  ])("refuses %s", (_label, change) => {
    expect(() => check({ ...example.output, ...change })).toThrow("valuation_output_identity_mismatch");
  });

  it("refuses another model or an unresolved clause", () => {
    expect(() => check({ ...example.output, model: "GF-M35" })).toThrow();
    expect(() => check({ ...example.output, unresolvedClauseCount: 1 })).toThrow();
  });
});
