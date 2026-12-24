// GF-M49 rules that no other test protected (#1236). The Python twin is test_working_capital_rules.py, with the same values.
import { describe, expect, it } from "vitest";
import {
  forecastWorkingCapital,
  ratioDays,
  scheduleCollections,
  workingCapitalPeriod,
} from "./working-capital.js";

const FLOWS = [
  "creditSalesMinor",
  "collectionsMinor",
  "receivableWriteoffsMinor",
  "inventoryPurchasesMinor",
  "costOfSalesMinor",
  "inventoryWritedownsMinor",
  "creditPurchasesMinor",
  "supplierPaymentsMinor",
];
const BALANCES = ["receivablesMinor", "inventoryMinor", "payablesMinor"];
const all = (names: string[], value: string) =>
  Object.fromEntries(names.map((n) => [n, value]));

function period(changes: Record<string, unknown> = {}): any {
  const opening = all(BALANCES, "100") as Record<string, unknown>;
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(changes))
    (BALANCES.includes(k) ? opening : rest)[k] = v;
  return {
    currency: "USD",
    minorDigits: 2,
    startDate: "2026-04-01",
    endExclusive: "2026-05-01",
    opening,
    ...all(FLOWS, "0"),
    ...rest,
  };
}
const invoice = {
  id: "a",
  dueDate: "2026-01-31",
  unpaidMinor: "1000",
  currency: "USD",
};
const collections = (changes: Record<string, unknown> = {}): any => ({
  currency: "USD",
  minorDigits: 2,
  asOfDate: "2026-02-01",
  endExclusive: "2026-03-01",
  delayDays: 0,
  invoices: [invoice],
  ...changes,
});
const refused = (code: string, field: string, run: () => unknown) =>
  expect(run).toThrow(expect.objectContaining({ code, field }));

describe("GF-M49 working capital rules in TypeScript", () => {
  it("limits a period to 366 days and checks it before the amounts", () => {
    expect(ratioDays("1", "1", "1", 366)).toMatchObject({ numerator: "366" });
    refused("INVALID_INTEGER", "periodDays", () => ratioDays("1", "1", "1", 367));
    expect(workingCapitalPeriod(period({ endExclusive: "2027-04-02" })).periodDays).toBe(366);
    refused("INVALID_INTEGER", "periodDays", () =>
      workingCapitalPeriod(period({ endExclusive: "2027-04-03", creditSalesMinor: null })),
    );
  });

  it("tells a missing, a negative and a zero ratio input apart", () => {
    expect(ratioDays(null, "100", "1000", 30).status).toBe("unavailable");
    expect(ratioDays("100", "100", "0", 30).status).toBe("undefined");
    refused("NEGATIVE_DOMAIN", "denominatorFlow", () => ratioDays("1", "2", "-1", 30));
  });

  it("refuses every negative or missing amount", () => {
    for (const name of [...FLOWS, ...BALANCES]) {
      refused("NEGATIVE_DOMAIN", name, () => workingCapitalPeriod(period({ [name]: "-1" })));
      refused("MISSING_OBSERVATION", name, () => workingCapitalPeriod(period({ [name]: null })));
    }
  });

  it("lets each balance close at zero but not below", () => {
    for (const [balance, flow] of [
      ["receivablesMinor", "collectionsMinor"],
      ["inventoryMinor", "costOfSalesMinor"],
      ["payablesMinor", "supplierPaymentsMinor"],
    ]) {
      expect(workingCapitalPeriod(period({ [flow]: "100" })).closing).toMatchObject({ [balance]: "0" });
      refused("NEGATIVE_CLOSING_BALANCE", "closing", () => workingCapitalPeriod(period({ [flow]: "101" })));
    }
  });

  it("reduces assets by write-offs and write-downs, and pays cash purchases", () => {
    // Receivables 100 - 10, inventory 100 + 50 - 20, payables 100 + 30. Cash purchases are 50 - 30 = 20.
    const result = workingCapitalPeriod(
      period({
        receivableWriteoffsMinor: "10",
        inventoryPurchasesMinor: "50",
        inventoryWritedownsMinor: "20",
        creditPurchasesMinor: "30",
      }),
    );
    expect(result.closing).toEqual({ receivablesMinor: "90", inventoryMinor: "130", payablesMinor: "130" });
    expect(result).toMatchObject({
      changeWorkingCapitalMinor: "-10",
      workingCapitalCashEffectMinor: "10",
      incrementalFundingNeedMinor: "0",
      cashGeneratedMinor: "-20",
      operatingIncomeBeforeOtherExpensesMinor: "-30",
      reconciliationResidualMinor: "0",
      cashEvent: { date: "2026-04-30", amountMinor: "-20", currency: "USD" },
    });
  });

  it("allows all purchases on credit but no more", () => {
    const run = (credit: string) =>
      workingCapitalPeriod(period({ inventoryPurchasesMinor: "50", creditPurchasesMinor: credit }));
    expect(run("50").closing.payablesMinor).toBe("150");
    refused("CREDIT_PURCHASES_EXCEED_TOTAL", "creditPurchasesMinor", () => run("51"));
  });

  it("does not call supplier credit above assets a funding gap", () => {
    expect(workingCapitalPeriod(period({ payablesMinor: "500" }))).toMatchObject({
      closingWorkingCapitalMinor: "-300",
      fundingGapLevelMinor: "0",
    });
  });

  it("refuses invoices that cannot be added up", () => {
    const run = (...invoices: unknown[]) => () => scheduleCollections(collections({ invoices }));
    refused("INVOICE_ID", "invoices", run(invoice, invoice));
    refused("CURRENCY_MISMATCH", "a", run({ ...invoice, currency: "EUR" }));
    refused("NEGATIVE_DOMAIN", "a", run({ ...invoice, unpaidMinor: "-1" }));
  });

  it("schedules collections at the edges of the horizon", () => {
    refused("INVALID_HORIZON", "endExclusive", () => scheduleCollections(collections({ endExclusive: "2026-02-01" })));
    refused("DATE_RANGE", "a", () =>
      scheduleCollections(collections({ delayDays: 1, invoices: [{ ...invoice, dueDate: "9999-12-31" }] })),
    );
    for (const [dueDate, delayDays, status, ageDaysPastDue] of [
      ["2026-01-31", 0, "overdue_unresolved", 1],
      ["2026-01-31", 1, "scheduled", 1],
      ["2026-02-01", 0, "scheduled", 0],
      ["2026-02-28", 0, "scheduled", 0],
      ["2026-03-01", 0, "deferred", 0],
    ] as const)
      expect(scheduleCollections(collections({ delayDays, invoices: [{ ...invoice, dueDate }] })).rows).toEqual([
        expect.objectContaining({ status, ageDaysPastDue }),
      ]);
  });

  it("opens each forecast period on the last closing balance, without gaps", () => {
    const { currency, minorDigits, opening, ...flows } = period({ creditSalesMinor: "5" });
    const next = { ...flows, startDate: "2026-05-01", endExclusive: "2026-06-01" };
    const run = (second: object) =>
      forecastWorkingCapital({ currency, minorDigits, opening, periods: [flows, second] } as any);
    expect(run(next).closing.receivablesMinor).toBe("110");
    refused("NONCONTIGUOUS_PERIODS", "startDate", () => run({ ...next, startDate: "2026-05-02" }));
  });
});
