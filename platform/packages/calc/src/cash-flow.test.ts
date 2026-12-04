import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { projectCash, formatMoney, roundEven, NumericalError } from "./cash-flow.js";

const fixtures = JSON.parse(readFileSync(new URL("../fixtures/cash-flow-v1.json", import.meta.url), "utf8"));
type Fixture = { id: string; input: Record<string, unknown>; expected: { periodClosingMinor: string[]; thresholdDate: string | null; zeroDate: string | null; staticStatus: string; pendingReceiptsMinor: string } };
const cases: Fixture[] = fixtures.cases;

describe("exact calendar cash numerical conventions", () => {
  for (const fixture of cases) it(fixture.id, () => {
    const result = projectCash(fixture.input), expected = fixture.expected;
    expect(result.periods.map(p => p.closingMinor)).toEqual(expected.periodClosingMinor);
    expect(result.thresholdCrossing.date).toBe(expected.thresholdDate);
    expect(result.zeroCashCrossing.date).toBe(expected.zeroDate);
    expect(result.staticRunway.status).toBe(expected.staticStatus);
    expect(result.pendingReceiptsMinor).toBe(expected.pendingReceiptsMinor);
    for (const row of [...result.points, ...result.periods]) expect(BigInt(row.openingMinor) + BigInt(row.inflowsMinor) - BigInt(row.outflowsMinor)).toBe(BigInt(row.closingMinor));
    const crossing = result.thresholdCrossing;
    if (crossing.pointIndex !== null) expect(result.points[crossing.pointIndex].date).toBe(crossing.date);
  });

  it("agrees with Python on every complete dated result", () => {
    const quant = fileURLToPath(new URL("../../../services/quant-engine/", import.meta.url));
    const processResult = spawnSync(process.env.GEFI_PYTHON ?? "python3", [`${quant}tests/cash_conformance.py`], {
      env: { ...process.env, PYTHONPATH: quant, PYTHONDONTWRITEBYTECODE: "1" },
      input: JSON.stringify(cases.map(c => c.input)), encoding: "utf8", timeout: 30_000,
    });
    expect(processResult.error, processResult.stderr).toBeUndefined();
    expect(processResult.status, processResult.stderr).toBe(0);
    const python = JSON.parse(processResult.stdout), typescript = cases.map(c => projectCash(c.input));
    expect(python.results).toEqual(typescript);
    if (process.env.GEFI_NUMERICAL_REPORT) writeFileSync(process.env.GEFI_NUMERICAL_REPORT, JSON.stringify({
      scope: "partial_numerical_conformance", status: "passed", experimentStatus: "not_run",
      sourceRevision: spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim(),
      nodeVersion: process.version, pythonVersion: python.pythonVersion, numericsVersion: "cashflow-1.0.0",
      toleranceMinor: "0", rateScale: 1_000_000,
      cases: cases.map((fixture, i) => ({ id: fixture.id, input: fixture.input, expected: fixture.expected, observedTypeScript: typescript[i], observedPython: python.results[i] })),
    }, null, 2) + "\n");
  });

  it("collects and passes the independent Python reference and invariant suite", () => {
    const quant = fileURLToPath(new URL("../../../services/quant-engine/", import.meta.url));
    const result = spawnSync(process.env.GEFI_PYTHON ?? "python3", ["-m", "unittest", "discover", "-s", `${quant}tests`, "-v"], {
      env: { ...process.env, PYTHONPATH: quant, PYTHONDONTWRITEBYTECODE: "1" }, encoding: "utf8", timeout: 90_000,
    });
    expect(result.error, result.stdout + result.stderr).toBeUndefined();
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stderr + result.stdout).toMatch(/Ran [1-9][0-9]* tests/);
  }, 95_000); // The collected Python suite (~1000 tests, ~28s on a CI runner) also replays native workbook artifacts; its process remains bounded to 90s.

  it("rejects missing inputs, noncanonical/nonfinite amounts and invalid domains", () => {
    const base = cases[0].input;
    for (const openingCashMinor of [0, true, "-1", "NaN", "1.0", "01", "-0", "1\n", "9223372036854775808"])
      expect(() => projectCash({ ...base, openingCashMinor })).toThrow(NumericalError);
    for (const growthPpm of [true, 0.5, Infinity, NaN, 1_000_001, -1_000_001])
      expect(() => projectCash({ ...base, growthPpm })).toThrow(NumericalError);
    for (const startDate of ["2026-02-30", "2026-01-15", "0000-01-01", "2026-01-01T00:00:00Z"])
      expect(() => projectCash({ ...base, startDate })).toThrow(NumericalError);
    const missing = { ...base }; delete missing.monthlyReceiptsMinor;
    expect(() => projectCash(missing)).toThrow(NumericalError);
    const event = { id: "a", date: "2026-01-15", amountMinor: "1", currency: "USD" };
    expect(() => projectCash({ ...base, events: [event, event] })).toThrow("EVENT_ID");
    expect(() => projectCash({ ...base, events: [{ ...event, currency: "EUR" }] })).toThrow("CURRENCY_MISMATCH");
    expect(() => projectCash({ ...base, currency: "USD\n" })).toThrow("INVALID_CURRENCY");
    expect(() => projectCash({ ...base, events: [{ ...event, id: "a\n" }] })).toThrow("EVENT_ID");
    expect(() => projectCash({ ...base, events: [{ ...event, date: "2026-05-01" }] })).toThrow("EVENT_OUTSIDE_HORIZON");
    expect(() => projectCash({ ...base, openingCashMinor: "9223372036854775807", monthlyReceiptsMinor: "1", monthlyPaymentsMinor: "0" })).toThrow("AMOUNT_RANGE");
  });

  it("formats large integer money exactly and refuses implicit FX", () => {
    expect(formatMoney("9007199254740993", "USD", 2)).toBe("USD 90071992547409.93");
    expect(formatMoney("-1", "JPY", 0)).toBe("JPY -1");
    expect(() => formatMoney("100", "USD", 2, "EUR")).toThrow("FX_REQUIRED");
    expect([-6n, -2n, 2n, 6n].map(n => roundEven(n, 4n))).toEqual([-2n, 0n, 0n, 2n]);
  });
});
