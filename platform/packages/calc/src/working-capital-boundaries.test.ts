import { describe, expect, it } from "vitest";
import { amount, NumericalError } from "./cash-flow.js";
import { forecastWorkingCapital101, workingCapitalPeriod101 } from "./working-capital-101.js";
import { scheduleCollections, workingCapitalPeriod, type CollectionsInput, type WorkingCapitalInput } from "./working-capital.js";

// #161 part 2A, twin of services/quant-engine/tests/test_working_capital_boundaries.py. Test-only: working-capital.ts
// is unchanged. r = 0 and r = 2 are permanent; r = 1 records the 1.0.0 limitation that the cash effect (the negated
// change in working capital) is not range-checked and can be 2^63, which the money parser refuses.
const MAX = 2n ** 63n - 1n;
const boundary = (r: bigint) => ({
  currency: "USD", minorDigits: 2, startDate: "2026-04-01", endExclusive: "2026-05-01",
  opening: { receivablesMinor: String(r), inventoryMinor: "0", payablesMinor: "0" },
  creditSalesMinor: "0", collectionsMinor: String(r), receivableWriteoffsMinor: "0",
  inventoryPurchasesMinor: String(MAX), costOfSalesMinor: String(MAX), inventoryWritedownsMinor: "0",
  creditPurchasesMinor: String(MAX), supplierPaymentsMinor: "0",
}) as unknown as WorkingCapitalInput;
const code = (f: () => unknown) => { try { f(); } catch (e) { return e instanceof NumericalError ? [e.code, e.field] : String(e); } return "no error"; };

describe("GF-M49 working-capital-1.0.0 int64 boundary (#161)", () => {
  it("r = 0 posts int64 max as the cash effect, which the money parser accepts", () => {
    const out = workingCapitalPeriod(boundary(0n));
    expect([out.changeWorkingCapitalMinor, out.workingCapitalCashEffectMinor, out.reconciliationResidualMinor])
      .toEqual([String(-MAX), String(MAX), "0"]);
    expect(amount(out.workingCapitalCashEffectMinor)).toBe(MAX);
  });
  it("r = 1 is a known 1.0.0 limitation: the cash effect is 2^63 and the money parser refuses it", () => {
    const out = workingCapitalPeriod(boundary(1n));
    expect(out.modelVersion).toBe("working-capital-1.0.0");
    expect([out.changeWorkingCapitalMinor, out.workingCapitalCashEffectMinor, out.reconciliationResidualMinor])
      .toEqual([String(-(MAX + 1n)), String(MAX + 1n), "0"]);
    expect(code(() => amount(out.workingCapitalCashEffectMinor))[0]).toBe("AMOUNT_RANGE");
  });
  it("r = 2 is refused with AMOUNT_RANGE", () => {
    expect(code(() => workingCapitalPeriod(boundary(2n)))[0]).toBe("AMOUNT_RANGE");
  });
});

describe("GF-M49 malformed invoice rows (#161)", () => {
  const base: CollectionsInput = { currency: "USD", minorDigits: 2, asOfDate: "2026-02-01", endExclusive: "2026-03-01",
    delayDays: 15, invoices: [{ id: "a", dueDate: "2026-01-31", unpaidMinor: "1000", currency: "USD" }] };
  const row = (r: unknown) => ({ ...base, invoices: [r] }) as CollectionsInput;
  it("raises INPUT_FIELDS where Python raises INVOICE_FIELDS (the mapping is pinned, not declared)", () => {
    const { dueDate: _omitted, ...withoutDue } = base.invoices[0]!;
    for (const malformed of [withoutDue, { ...base.invoices[0], note: "x" }, "a"])
      expect(code(() => scheduleCollections(row(malformed)))[0]).toBe("INPUT_FIELDS");
  });
  it("treats an explicit null dueDate as missing_due_date, not an error", () => {
    const out = scheduleCollections(row({ ...base.invoices[0], dueDate: null }));
    expect(out.rows[0]!.status).toBe("missing_due_date");
    expect(out.amountByStatusMinor.missing_due_date).toBe("1000");
    expect(out.ageingReconciliationResidualMinor).toBe("0");
  });
});


describe("GF-M49 1.0.1 cash-effect candidate", () => {
  it("preserves the maximum valid cash effect and rejects the next cent", () => {
    const valid = boundary(0n);
    expect(workingCapitalPeriod101(valid)).toEqual({
      ...workingCapitalPeriod(valid), modelVersion: "working-capital-1.0.1",
    });
    expect(code(() => workingCapitalPeriod101(boundary(1n))))
      .toEqual(["AMOUNT_RANGE", "workingCapitalCashEffectMinor"]);
    expect(code(() => workingCapitalPeriod101(boundary(2n)))[0]).toBe("AMOUNT_RANGE");
  });

  it("does not return a forecast carrying an unrepresentable period", () => {
    const { currency, minorDigits, opening, ...period } = boundary(1n);
    expect(code(() => forecastWorkingCapital101({ currency, minorDigits, opening, periods: [period] })))
      .toEqual(["AMOUNT_RANGE", "workingCapitalCashEffectMinor"]);
    const allowed = forecastWorkingCapital101({
      currency, minorDigits, opening: boundary(0n).opening, periods: [{ ...period, collectionsMinor: "0" }],
    });
    expect(allowed.modelVersion).toBe("working-capital-1.0.1");
    expect(allowed.periods[0]).toMatchObject({
      modelVersion: allowed.modelVersion, workingCapitalCashEffectMinor: String(MAX),
    });
  });
});
