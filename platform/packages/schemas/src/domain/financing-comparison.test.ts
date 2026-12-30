import { describe, expect, it } from "vitest";
import { canonical } from "./common";
import { financingComparison, type FinancingOption } from "./financing-comparison";
import { projectFundingGap, type GapConfig } from "./project-funding-gap";

// The research example, with payroll on 10 February: USD 15,000 in cash, USD 10,000 to keep, USD 50,000 of pay, then USD 120,000 from customers. USD 45,000 is missing.
const source = { projectId: "p", entityId: "company", scenarioId: "base", cutoff: "2027-01-31", currency: "USD", minorDigits: 2, runId: "r", artifactSha256: "a".repeat(64) };
const event = (id: string, date: string, order: number, kind: "payment" | "receipt", amountMinor: string) => ({ id, date, order, kind, state: kind === "payment" ? "due" as const : "scheduled" as const, restriction: "unrestricted" as const, instrument: "operating" as const, amountMinor, sourceRef: "x" });
const config = (contributions: GapConfig["contributionScenarios"] = []): GapConfig => ({ datedSource: source, monthlySource: source, start: "2027-02-01", openingSpendableMinor: "1500000", reserveMinor: "1000000", events: [event("payroll", "2027-02-10", 1, "payment", "5000000"), event("customers", "2027-02-20", 1, "receipt", "12000000")],
  monthlySlices: [["2027-02-01", "2027-03-01", "12000000", "5000000"], ["2027-03-01", "2027-04-01", "0", "0"], ["2027-04-01", "2027-05-01", "0", "0"], ["2027-05-01", "2027-05-03", "0", "0"]].map(([start, endExclusive, receiptsMinor, paymentsMinor]) => ({ start: start!, endExclusive: endExclusive!, receiptsMinor: receiptsMinor!, paymentsMinor: paymentsMinor! })), contributionScenarios: contributions });
type Change<T extends string> = Partial<Extract<FinancingOption, { instrument: T }>>;
const common = { entityId: "company", currency: "USD", source: "term sheet", amountMinor: "4500000", expectedOn: "2027-02-08", settlementDays: 1, fees: [] };
const grant = (change: Change<"grant"> = {}): FinancingOption => ({ ...common, id: "grant", instrument: "grant", awarded: true, restricted: false, ...change });
const credit = (change: Change<"credit"> = {}): FinancingOption => ({ ...common, id: "credit", instrument: "credit", limitMinor: "10000000", owedMinor: "0", repayments: [{ paidOn: "2027-03-10", principalMinor: "4500000", costMinor: "30000" }], ...change });
const equity = (change: Change<"equity"> = {}): FinancingOption => ({ ...common, id: "equity", instrument: "equity", sharesBefore: "9000000", sharesIssued: "1000000", maxDilutionBps: 1000, ...change });
const run = async (...options: FinancingOption[]) => financingComparison(await projectFundingGap(config()), options), one = async (option: FinancingOption) => (await run(option)).options[0]!;

describe("ways to close a funding gap", () => {
  it("needs the money the day before payroll, and a cent less leaves a cent", async () => {
    expect(await run(grant())).toMatchObject({ neededMinor: "4500000", firstBreachOn: "2027-02-10", lastUsefulDay: "2027-02-09", options: [{ arrivesOn: "2027-02-09", closes: true, blocked: [], open: [], figures: { stillNeededMinor: "0" } }] });
    expect(await one(grant({ amountMinor: "4499999" }))).toMatchObject({ closes: false, figures: { stillNeededMinor: "1" } });
  });
  it("does not let money that settles on or after payroll repair the earlier shortfall", async () => {
    for (const settlementDays of [2, 3, 30]) expect(await one(grant({ settlementDays })), String(settlementDays)).toMatchObject({ closes: false, figures: { stillNeededMinor: "4500000", firstReserveBreach: { date: "2027-02-10" } } });
    expect(await one(grant({ settlementDays: 90 }))).toMatchObject({ closes: false, blocked: ["after_window"], figures: { closingMinor: "8500000", movements: [] } });
  });
  it("agrees with the calculation that is checked against Python when an option has no costs", async () => {
    const plain = [["2027-02-03", "4500000"], ["2027-02-15", "9000000"], ["2027-02-09", "4499999"]] as const;
    const gap = await projectFundingGap(config(plain.map(([date, amountMinor], i) => ({ id: `c${i}`, date, order: 10_000, instrument: "equity", amountMinor, sourceRef: "x" }))));
    const { options } = await financingComparison(gap, plain.map(([expectedOn, amountMinor], i) => equity({ id: `c${i}`, expectedOn, settlementDays: 0, amountMinor })));
    for (const [i, option] of options.entries()) { const theirs = gap.hypotheticalScenarios[`c${i}`]!; expect(option.figures).toMatchObject({ closingMinor: theirs.closingMinor, stillNeededMinor: theirs.minimumTimelyContributionMinor }); expect(option.figures!.minimum.balanceMinor).toBe(theirs.minimum.balanceMinor); }
  });
  it("takes fees from the amount or from cash, and a fee can open a new shortfall", async () => {
    expect(await one(credit({ fees: [{ amountMinor: "50000", paidOn: null }] }))).toMatchObject({ netMinor: "4450000", closes: false, figures: { keptBackMinor: "50000", stillNeededMinor: "50000" } });
    expect(await one(credit({ amountMinor: "4550000", repayments: [], fees: [{ amountMinor: "50000", paidOn: null }] }))).toMatchObject({ closes: true, open: ["repayment_incomplete"] });
    // Cash is USD 5,000 above the reserve. A fee of USD 6,000 before the draw arrives breaks it by USD 1,000 on that day.
    expect(await one(credit({ amountMinor: "9000000", fees: [{ amountMinor: "600000", paidOn: "2027-02-02" }], repayments: [] }))).toMatchObject({ closes: false, figures: { firstReserveBreach: { date: "2027-02-02", shortfallMinor: "100000" }, costsInWindowMinor: "600000" } });
    await expect(one(credit({ fees: [{ amountMinor: "4500000", paidOn: null }] }))).rejects.toThrow("FINANCING_FEES_TOO_HIGH");
  });
  it("counts repayments and interest inside the 91 days, and shows what is owed and paid afterwards", async () => {
    // 15,000 - 50,000 + 45,000 = 10,000; + 120,000 - 45,300 = 84,700.
    expect(await one(credit())).toMatchObject({ closes: true, open: [], figures: { closingMinor: "8470000", repaidInWindowMinor: "4500000", costsInWindowMinor: "30000", owedAtEndMinor: "0" } });
    expect(await one(credit({ owedMinor: "200000", repayments: [{ paidOn: "2027-03-10", principalMinor: "1000000", costMinor: "30000" }, { paidOn: "2027-08-10", principalMinor: "3500000", costMinor: "90000" }] }))).toMatchObject({ closes: true, open: ["costs_after_window"], figures: { costsLaterMinor: "90000", owedAtEndMinor: "3700000" } });
    // Repaid before the customers pay: the shortfall only moves.
    expect(await one(credit({ repayments: [{ paidOn: "2027-02-19", principalMinor: "4500000", costMinor: "0" }] }))).toMatchObject({ closes: false, figures: { firstReserveBreach: { date: "2027-02-19" }, stillNeededMinor: "4500000" } });
    expect((await one(credit({ repayments: [{ paidOn: "2027-02-05", principalMinor: "4500001", costMinor: "0" }] }))).blocked).toEqual(["repaid_too_much", "repaid_before_received"]);
  });
  it("stops at the debt limit to the cent, counting what is owed already", async () => {
    expect((await one(credit({ limitMinor: "5000000", owedMinor: "500000" }))).blocked).toEqual([]);
    expect(await one(credit({ limitMinor: "5000000", owedMinor: "500001" }))).toMatchObject({ closes: false, blocked: ["debt_limit_exceeded"], figures: { stillNeededMinor: "0" } });
    expect((await one(credit({ limitMinor: null }))).open).toEqual(["no_debt_limit"]);
  });
  it("compares dilution exactly, not after rounding", async () => {
    expect(await one(equity())).toMatchObject({ closes: true, dilution: { sharesAfter: "10000000", bpsRoundedDown: 1000 }, blocked: [] });
    expect(await one(equity({ sharesIssued: "1000001" }))).toMatchObject({ closes: false, dilution: { bpsRoundedDown: 1000 }, blocked: ["dilution_limit_exceeded"] });
    expect((await one(equity({ maxDilutionBps: null }))).open).toEqual(["no_dilution_limit"]);
  });
  it("counts no grant that may pay only for something else, and says when nobody awarded it", async () => {
    expect(await one(grant({ restricted: true }))).toMatchObject({ closes: false, blocked: ["restricted_use"], figures: { stillNeededMinor: "4500000", movements: [{ cashDeltaMinor: "0" }] } });
    expect((await one(grant({ awarded: false }))).open).toEqual(["not_awarded"]);
  });
  it("gives no figures for another currency or company, and refuses days before the window", async () => {
    expect(await one(grant({ currency: "EUR", entityId: "other" }))).toMatchObject({ closes: false, blocked: ["currency_mismatch", "entity_mismatch"], figures: null });
    await expect(one(grant({ expectedOn: "2027-01-31", settlementDays: 0 }))).rejects.toThrow("FINANCING_BEFORE_WINDOW");
    await expect(one(credit({ fees: [{ amountMinor: "1", paidOn: "2027-01-31" }] }))).rejects.toThrow("FINANCING_BEFORE_WINDOW");
    await expect(run(grant(), grant())).rejects.toThrow("DUPLICATE_SCENARIO_ID");
  });
  it("leaves the gap as it was, names it, and gives the same digest for the same terms", async () => {
    const gap = await projectFundingGap(config()), before = canonical(gap), made = await financingComparison(gap, [grant(), credit(), equity()]);
    expect(canonical(gap)).toBe(before); expect(made.gapSha256).toBe(gap.calculationSha256);
    expect(await financingComparison(gap, [grant(), credit(), equity()])).toEqual(made);
    // Terms that give the same figures are still other terms.
    for (const other of [grant({ source: "a guess" }), credit({ limitMinor: "10000001" })]) expect((await financingComparison(gap, [grant(), credit(), equity()].map(row => row.id === other.id ? other : row))).comparisonSha256).not.toBe(made.comparisonSha256);
  });
});
