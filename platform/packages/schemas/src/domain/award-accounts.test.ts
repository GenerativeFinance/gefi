import { describe, expect, it } from "vitest";
import { accountsOn, AwardTerms, copyFor, notCounted, reportFigures, reportOutdated, type Ledger, type ReportPack } from "./award-accounts";

const sha = (digit: string) => digit.repeat(64), DAY = "2027-02-28";
/** USD 100,000 promised, 40,000 arrived, 15,000 spent. Everything is fictional. */
const ledger = (change: Partial<Ledger> = {}): Ledger => ({ projectId: "p", awards: [{ applicationId: "a", currency: "USD", minor: "10000000", disputed: false, termsDigest: sha("f"), obligations: [] }],
  terms: [{ applicationId: "a", version: 1, termsDigest: sha("f"), minorDigits: 2, eligibleFrom: "2027-02-01", eligibleUntil: "2027-03-01", categories: [{ id: "work", budgetMinor: "8000000" }], holdbackMinor: "0" }],
  receipts: [{ id: "r", version: 1, applicationId: "a", date: "2027-02-02", amountMinor: "4000000", settlementRef: "TX", evidenceSha256: sha("1"), voided: false }],
  expenses: [{ id: "x", version: 1, date: "2027-02-03", category: "work", description: "Laboratory", currency: "USD", minorDigits: 2, eligibleMinor: "1500000", evidenceSha256: sha("2"), withdrawn: false }],
  charges: [{ applicationId: "a", expenseId: "x", version: 1, expenseVersion: 1, amountMinor: "1500000" }], ...change });
const cost = (change: object) => ledger({ expenses: [{ ...ledger().expenses[0]!, ...change }] });
const pack = async (books = ledger()): Promise<ReportPack> => ({ version: "award-report-1", reportId: "m", projectId: "p", applicationId: "a", kind: "period", from: "2027-02-01", through: DAY, summary: "Started", figures: (await reportFigures(books, "a", "2027-02-01", DAY))!, requirements: [{ obligationId: "o", state: "met", dueOn: DAY, missing: [] }], actions: [{ text: "Write", ownerId: "someone", dueOn: DAY }] });

describe("the money side of an award", () => {
  it("leaves 60,000 outstanding and 25,000 unspent, and none of it for anything else", async () => {
    expect((await accountsOn(ledger(), DAY))!.awards[0]).toMatchObject({ outstandingMinor: "6000000", unspentReceiptsMinor: "2500000", availableForUnrelatedPayrollMinor: "0" });
    expect((await accountsOn(ledger(), "2027-02-02"))!.awards[0]).toMatchObject({ settledReceiptsMinor: "4000000", eligibleSpendMinor: "0" });
  });
  it("names why a charge no longer counts", () => {
    const why = (books: Ledger) => notCounted(books, books.charges[0]!), award = ledger().awards[0]!;
    expect(why(ledger())).toBeNull();
    expect(why(cost({ version: 2 }))).toBe("cost_corrected"); expect(why(cost({ withdrawn: true }))).toBe("cost_withdrawn");
    expect(why(cost({ date: "2027-02-28" }))).toBeNull(); expect(why(cost({ date: "2027-03-01" }))).toBe("outside_days");
    expect(why(cost({ category: "food" }))).toBe("outside_categories"); expect(why(cost({ currency: "EUR" }))).toBe("other_currency"); expect(why(cost({ minorDigits: 0 }))).toBe("other_currency");
    expect(why(ledger({ terms: [] }))).toBe("terms_missing");
    for (const termsDigest of [sha("0"), null]) expect(why(ledger({ awards: [{ ...award, termsDigest }] }))).toBe("terms_changed");
    expect(why(ledger({ awards: [{ ...award, disputed: true }] }))).toBe("award_disputed");
  });
  it("marks a report as outdated when its entries change or a duty is reopened, not when one is later met", async () => {
    const report = await pack(), now = report.figures, corrected = await reportFigures(cost({ version: 2 }), "a", "2027-02-01", DAY);
    expect(reportOutdated(report, now, [{ obligationId: "o", state: "met" }])).toBe(false);
    expect(reportOutdated(report, corrected, [{ obligationId: "o", state: "met" }])).toBe(true); expect(reportOutdated(report, null, [])).toBe(true);
    expect(reportOutdated(report, now, [{ obligationId: "o", state: "returned" }])).toBe(true); expect(reportOutdated(report, now, [])).toBe(true);
    const open = { ...report, requirements: [{ ...report.requirements[0]!, state: "open" }] }; for (const state of ["met", "overdue"] as const) expect(reportOutdated(open, now, [{ obligationId: "o", state }])).toBe(false);
  });
  it("names what a copy leaves out and never holds a person of the project", async () => {
    const report = await pack(), full = JSON.stringify(copyFor(report, "fictional-funder", [])); expect(full).toContain("TX"); expect(full).toContain("Laboratory"); expect(full).not.toContain("someone");
    const short = copyFor(report, "fictional-funder", ["requirements", "costs", "bank_references", "actions"]), text = JSON.stringify(short);
    expect(short.leftOut).toEqual(["actions", "bank_references", "costs", "requirements"]); expect(short.figures.award).toEqual(report.figures.award);
    for (const part of ["TX", "Laboratory", "Write", "obligationId", "open"]) expect(text).not.toContain(part);
  });
  it("refuses reversed days and a category listed twice", () => {
    const { version: _version, ...terms } = ledger().terms[0]!, input = { ...terms, after: 0 };
    expect(AwardTerms.safeParse(input).success).toBe(true); expect(AwardTerms.safeParse({ ...input, eligibleUntil: input.eligibleFrom }).success).toBe(false); expect(AwardTerms.safeParse({ ...input, categories: [...input.categories, ...input.categories] }).success).toBe(false);
  });
});
