import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fundCashContract, fundCashObservations } from "./fund-cash-contract.js";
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
  it("recomputes financial bridges and refuses an otherwise well-shaped monetary corruption", async () => {
    for (const row of report.cases) expect(fundCashObservations(row.input, row.observed).map(m => m.value)).toEqual([0, 0, 0, 0]);
    for (const change of [
      (o: typeof fixture.output) => o.cashFlowTable[0].closingCashMinor = "1",
      (o: typeof fixture.output) => o.lpPlan.periods[0].lps[0].unfundedOriginalCommitmentMinor = "1",
      (o: typeof fixture.output) => o.cashFlowTable[0].requiredCashMinor = "1",
      (o: typeof fixture.output) => o.navBridge.netAssetValueMinor = "1",
    ]) {
      const output = structuredClone(fixture.output); change(output);
      expect(fundCashObservations(fixture.input, output).some(m => m.value !== 0)).toBe(true);
      await expect(contract.output(output, fixture.input)).rejects.toThrow();
    }
  });
  it("keeps unpaid recalls separate from original unfunded commitment in the financial readback", () => {
    const input = { plan: { lps: [{ id: "LP", commitmentMinor: "1000", callFulfillmentPpm: 500000 }],
      periods: Array(3).fill({ retainedForRecyclingMinor: "0" }) }, minimumLiquidityMinor: ["0", "0", "0"],
      valuation: { portfolioNavMinor: "0", otherAssetsMinor: "0", accruedLiabilitiesMinor: "0", accruedCarryMinor: "0" } };
    const lp = (ordinary: string, recall: string, paid: string, distributed: string, unpaid: string) => ({ lpId: "LP", ordinaryCallMinor: ordinary,
      recallCallMinor: recall, actualContributionMinor: paid, distributionMinor: distributed, unfundedOriginalCommitmentMinor: "950", uncalledOriginalCommitmentMinor: "900", unpaidCallsMinor: unpaid });
    const row = (opening: string, closing: string, call: string, recall: string, paid: string, invested: string, portfolio: string, distributed: string) => ({
      openingCashMinor: opening, closingCashMinor: closing, ordinaryCallMinor: call, recallCallMinor: recall, paidCallsMinor: paid,
      investmentsMinor: invested, portfolioDistributionsMinor: portfolio, lpDistributionsMinor: distributed, feesMinor: "0", expensesMinor: "0",
      recycledInvestmentMinor: "0", recyclingReserveMinor: "0", requiredCashMinor: "0", fundingGapMinor: closing === "-50" ? "50" : "0", unfundedOriginalCommitmentMinor: "950" });
    const output = { cashFlowTable: [row("0", "-50", "100", "0", "50", "100", "0", "0"), row("-50", "-50", "0", "0", "0", "0", "100", "100"), row("-50", "0", "0", "100", "50", "0", "0", "0")],
      lpPlan: { periods: [{ lps: [lp("100", "0", "50", "0", "50")] }, { lps: [lp("0", "0", "0", "100", "50")] }, { lps: [lp("0", "100", "50", "0", "100")] }] }, navBridge: { netAssetValueMinor: "0" } };
    expect(fundCashObservations(input, output).map(m => m.value)).toEqual([0, 0, 0, 0]);
  });
});
