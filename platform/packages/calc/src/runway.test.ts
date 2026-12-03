import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { planRunway, type RunwayPlan } from "./runway.js";
const cases = JSON.parse(readFileSync(new URL("../fixtures/runway-v1.json", import.meta.url), "utf8")).cases as Array<{id: string; input: RunwayPlan; expected: {periodClosingMinor: string[]; hiringCostMinor: string[]; thresholdDate: string | null; zeroDate: string | null; freshness: string}}>;

describe("GF-M38 independent numerical slice", () => {
  for (const c of cases) it(c.id, () => {
    const r = planRunway(c.input);
    expect(r.projection.periods.map(p => p.closingMinor)).toEqual(c.expected.periodClosingMinor);
    expect(r.hiringCostByPeriodMinor).toEqual(c.expected.hiringCostMinor);
    expect(r.projection.thresholdCrossing.date).toBe(c.expected.thresholdDate);
    expect(r.projection.zeroCashCrossing.date).toBe(c.expected.zeroDate);
    expect(r.dataFreshness.status).toBe(c.expected.freshness);
    expect(r.experimentStatus).toBe("not_run");
    expect(r.alertDeliveryStatus).toBe("not_measured");
  });
  it("matches complete Python hiring/funding/freshness results", () => {
    const quant = fileURLToPath(new URL("../../../services/quant-engine/", import.meta.url));
    const result = spawnSync(process.env.GEFI_PYTHON ?? "python3", [`${quant}tests/runway_conformance.py`], {
      input: JSON.stringify(cases.map(c => c.input)), env: {...process.env, PYTHONPATH: quant, PYTHONDONTWRITEBYTECODE: "1"}, encoding: "utf8", timeout: 30_000,
    });
    expect(result.status, result.stderr).toBe(0);
    const python = JSON.parse(result.stdout), typescript = cases.map(c => planRunway(c.input));
    expect(python.results).toEqual(typescript);
    if (process.env.GEFI_RUNWAY_REPORT) writeFileSync(process.env.GEFI_RUNWAY_REPORT, JSON.stringify({
      scope: "partial_numerical_conformance", status: "passed", experimentStatus: "not_run", model: "GF-M38", modelVersion: "runway-1.0.0",
      sourceRevision: spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim(), nodeVersion: process.version, pythonVersion: python.pythonVersion, toleranceMinor: "0",
      cases: cases.map((c,i) => ({ id: c.id, input: c.input, expected: c.expected, observedTypeScript: typescript[i], observedPython: python.results[i] })),
    },null,2)+"\n");
  });
  it("blocks stale/future observations and does not mutate inputs", () => {
    const input = structuredClone(cases[0].input), original = structuredClone(input);
    planRunway(input);
    expect(input).toEqual(original);
    expect(() => planRunway({...input, sourceObservedOn: "2025-12-01"})).toThrow("STALE_INPUT");
    expect(() => planRunway({...input, sourceObservedOn: "2026-01-02"})).toThrow("FUTURE_OBSERVATION");
    expect(planRunway({...input, sourceObservedOn: "2025-12-25"}).dataFreshness.ageDays).toBe(7);
  });
  it("rejects invalid costs, hiring ranges and funding amounts", () => {
    const c = structuredClone(cases[1].input);
    expect(() => planRunway({...c, hires: [{...c.hires[0], monthlyCostMinor: "-1"}]})).toThrow("NEGATIVE_DOMAIN");
    expect(() => planRunway({...c, hires: [{...c.hires[0], endExclusive: "2026-01-16"}]})).toThrow("HIRING_DATES");
    const f = structuredClone(cases[3].input);
    expect(() => planRunway({...f, funding: [{...f.funding[0], amountMinor: "0"}]})).toThrow("FUNDING_AMOUNT");
  });
});
