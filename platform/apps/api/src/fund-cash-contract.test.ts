import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fundCashContract } from "./fund-cash-contract.js";
import { canonical, bytesDigest } from "@gefi/schemas/domain/common";

const quant = new URL("../../../services/quant-engine/", import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, quant), "utf8"));
const contract = fundCashContract(read("declarations/fund-cash-model-1.0.0.json"));
const report = read("../../evaluation/results/gfm39-fund-lifecycle/attempt-1/report.json");
const fixture = read("declarations/fund-cash-model-1.0.0-example.json");

describe("GF-M39 exact contract at the shared API boundary", () => {
  it("accepts every retained authored case and the lossless seeded scenario", async () => {
    for (const row of [...report.cases.map((c: { input: unknown; observed: unknown }) => c), report.seeded]) {
      contract.input(row.input); await contract.output(row.observed, row.input);
      expect(row.observed.configurationSha256).toBe(await bytesDigest(Buffer.from(canonical(row.input))));
    }
  });
  it("refuses incomplete outputs, false identity, and undeclared assurance claims", async () => {
    for (const change of [
      (o: typeof fixture.output) => delete o.cashFlowTable,
      (o: typeof fixture.output) => o.modelVersion = "fund-cash-1.0.0",
      (o: typeof fixture.output) => o.configurationSha256 = "0".repeat(64),
      (o: typeof fixture.output) => o.privacy = "passed",
      (o: typeof fixture.output) => o.returns.gross.irr.logOnePlusRateBounds = ["32", "-32"],
    ]) {
      const output = structuredClone(fixture.output); change(output);
      await expect(contract.output(output, fixture.input)).rejects.toThrow();
    }
  });
  it("refuses unsafe seed coercion, missing inputs and mixed money contexts", () => {
    for (const change of [
      (c: typeof fixture.input) => delete c.valuation,
      (c: typeof fixture.input) => c.plan.currency = "usd",
      (c: typeof fixture.input) => c.plan.periods[0].ordinaryCallMinor = 10500,
      (c: typeof fixture.input) => { c.mode = "seeded_timing"; c.timing = { ...report.seeded.input.timing, seed: 9007199254740992 }; },
    ]) {
      const input = structuredClone(fixture.input); change(input);
      expect(() => contract.input(input)).toThrow();
    }
  });
});
