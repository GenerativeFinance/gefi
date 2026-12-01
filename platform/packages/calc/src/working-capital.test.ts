import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  workingCapitalPeriod,
  ratioDays,
  scheduleCollections,
  forecastWorkingCapital,
  type WorkingCapitalInput,
  type CollectionsInput,
} from "./working-capital.js";
const cases = JSON.parse(
  readFileSync(
    new URL("../fixtures/working-capital-v1.json", import.meta.url),
    "utf8",
  ),
).cases as Array<{
  id: string;
  input: WorkingCapitalInput;
  expected: Record<string, unknown>;
}>;
const collections: CollectionsInput = {
  currency: "USD",
  minorDigits: 2,
  asOfDate: "2026-02-01",
  endExclusive: "2026-03-01",
  delayDays: 15,
  invoices: [
    { id: "a", dueDate: "2026-01-31", unpaidMinor: "1000", currency: "USD" },
    { id: "b", dueDate: "2026-01-01", unpaidMinor: "200", currency: "USD" },
    { id: "c", dueDate: "2026-02-20", unpaidMinor: "300", currency: "USD" },
    { id: "d", dueDate: null, unpaidMinor: "400", currency: "USD" },
  ],
};

describe("GF-M49 deterministic accounting baseline", () => {
  for (const c of cases)
    it(c.id, () => {
      const r = workingCapitalPeriod(c.input);
      expect(r.closing).toEqual(c.expected.closing);
      expect(r.cashGeneratedMinor).toBe(c.expected.cashGeneratedMinor);
      expect(r.changeWorkingCapitalMinor).toBe(
        c.expected.changeWorkingCapitalMinor,
      );
      expect(r.reconciliationResidualMinor).toBe("0");
      expect(BigInt(r.cashGeneratedMinor)).toBe(
        BigInt(r.operatingIncomeBeforeOtherExpensesMinor) -
          BigInt(r.changeWorkingCapitalMinor),
      );
      for (const [name, ratio] of Object.entries(r.ratios)) {
        if (c.expected.ratioStatus)
          expect(ratio.status).toBe(c.expected.ratioStatus);
        else expect(ratio).toMatchObject(c.expected[name] as object);
      }
    });
  it("matches full Python accounting and collection results", () => {
    const quant = fileURLToPath(
      new URL("../../../services/quant-engine/", import.meta.url),
    );
    const p = spawnSync(
      process.env.GEFI_PYTHON ?? "python3",
      [`${quant}tests/working_capital_conformance.py`],
      {
        env: {
          ...process.env,
          PYTHONPATH: quant,
          PYTHONDONTWRITEBYTECODE: "1",
        },
        input: JSON.stringify({
          periods: cases.map((c) => c.input),
          collections: [collections],
        }),
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    expect(p.status, p.stderr).toBe(0);
    const python = JSON.parse(p.stdout),
      typescript = cases.map((c) => workingCapitalPeriod(c.input));
    expect(python.periods).toEqual(typescript);
    expect(python.collections).toEqual([scheduleCollections(collections)]);
    if (process.env.GEFI_WC_REPORT)
      writeFileSync(
        process.env.GEFI_WC_REPORT,
        JSON.stringify(
          {
            scope: "partial_numerical_conformance",
            status: "passed",
            model: "GF-M49",
            experimentStatus: "not_run",
            sourceRevision: spawnSync("git", ["rev-parse", "HEAD"], {
              encoding: "utf8",
            }).stdout.trim(),
            nodeVersion: process.version,
            pythonVersion: python.pythonVersion,
            toleranceMinor: "0",
            ratioTolerance: "exact_rational",
            cases: cases.map((c, i) => ({
              ...c,
              observedTypeScript: typescript[i],
              observedPython: python.periods[i],
            })),
            collections: {
              input: collections,
              observedTypeScript: scheduleCollections(collections),
              observedPython: python.collections[0],
            },
          },
          null,
          2,
        ) + "\n",
      );
  });
  it("does not replace missing observations or zero denominators with zero days", () => {
    expect(ratioDays(null, "100", "1000", 30)).toMatchObject({
      status: "unavailable",
      reason: "missing_observation",
    });
    expect(ratioDays("100", "100", "0", 30)).toMatchObject({
      status: "undefined",
      reason: "zero_denominator",
    });
    expect(() =>
      workingCapitalPeriod({
        ...cases[0].input,
        creditSalesMinor: null as never,
      }),
    ).toThrow("MISSING_OBSERVATION");
  });
  it("reconciles collection ageing without inventing payments for overdue or undated invoices", () => {
    const r = scheduleCollections(collections);
    expect(r.amountByStatusMinor).toEqual({
      scheduled: "1000",
      deferred: "300",
      overdue_unresolved: "200",
      missing_due_date: "400",
      settled: "0",
    });
    expect(r.rows[0].collectionDate).toBe("2026-02-15");
    expect(r.ageingReconciliationResidualMinor).toBe("0");
    expect(
      scheduleCollections({
        ...collections,
        invoices: [
          {
            id: "cutoff",
            dueDate: "2026-02-14",
            unpaidMinor: "1",
            currency: "USD",
          },
        ],
      }).rows[0].status,
    ).toBe("deferred");
  });
  it("rolls balances through adjacent periods and rejects gaps", () => {
    const { currency, minorDigits, opening, ...p } = cases[0].input;
    const p2 = { ...p, startDate: "2026-05-01", endExclusive: "2026-06-01" };
    const r = forecastWorkingCapital({
      currency,
      minorDigits,
      opening,
      periods: [p, p2],
    });
    expect(r.closing).toEqual({
      receivablesMinor: "1800",
      inventoryMinor: "1300",
      payablesMinor: "900",
    });
    expect(r.periods.map((p) => p.periodDays)).toEqual([30, 31]);
    expect(() =>
      forecastWorkingCapital({
        currency,
        minorDigits,
        opening,
        periods: [p, { ...p2, startDate: "2026-05-02" }],
      }),
    ).toThrow("NONCONTIGUOUS_PERIODS");
  });
  it("rejects impossible accounting inputs", () => {
    expect(() =>
      workingCapitalPeriod({ ...cases[0].input, collectionsMinor: "99999" }),
    ).toThrow("NEGATIVE_CLOSING_BALANCE");
    expect(() =>
      workingCapitalPeriod({ ...cases[0].input, creditPurchasesMinor: "1501" }),
    ).toThrow("CREDIT_PURCHASES_EXCEED_TOTAL");
    expect(() => ratioDays("1", "2", "-1", 30)).toThrow("NEGATIVE_DOMAIN");
  });
});
