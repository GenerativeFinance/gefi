import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CashFlowArtifactV1 } from "../financial-cash-v1";
import { gapConfig, projectFundingGap, type GapConfig, type GapRequest } from "./project-funding-gap";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../../services/quant-engine/tests/fixtures/${name}`, import.meta.url), "utf8"));
const config = () => read("project-funding-gap.json") as GapConfig;

describe("the calculation", () => {
  it("returns the committed Python output exactly, digest included", async () => {
    expect(await projectFundingGap(config())).toEqual(read("project-funding-gap.expected.json"));
  });
  it("replays the research example: both schedules close at 85,000 but payroll needs 45,000 first", async () => {
    const { base, hypotheticalScenarios: what } = await projectFundingGap(config());
    expect(base).toMatchObject({ closingMinor: "8500000", minimumTimelyContributionMinor: "4500000", firstReserveBreach: { date: "2027-02-01", eventId: "payroll" } });
    expect(what["cent-short-equity"]!.minimumTimelyContributionMinor).toBe("1");
    expect(what["timely-credit"]!.firstReserveBreach).toBeNull();
    expect(what["late-grant"]!.firstReserveBreach).toEqual(base.firstReserveBreach);
  });
  it("refuses what Python refuses, with the same code", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each case edits one field of the fixture
    const after = async (edit: (c: any) => void) => { const c = config(); edit(c); return projectFundingGap(c).then(() => "accepted", e => e.code ?? e.name); };
    expect(await after(c => { c.monthlySource.scenarioId = "other"; })).toBe("SOURCE_CONTEXT_MISMATCH");
    expect(await after(c => { c.datedSource.cutoff = c.monthlySource.cutoff = "2027-02-02"; })).toBe("LOOK_AHEAD_CUTOFF");
    expect(await after(c => { c.monthlySlices[0].receiptsMinor = "12000001"; c.monthlySlices[0].paymentsMinor = "5000001"; })).toBe("MONTHLY_OVERLAP_MISMATCH");
    expect(await after(c => { c.monthlySlices.at(-1).endExclusive = "2027-06-01"; })).toBe("MONTHLY_OVERLAP_COVERAGE");
    expect(await after(c => { c.events.push({ ...c.events[0] }); })).toBe("DUPLICATE_EVENT_ID");
    expect(await after(c => { c.events.push({ ...c.events[0], id: "again" }); })).toBe("AMBIGUOUS_INTRADAY_ORDER");
    expect(await after(c => { c.events[0].date = "2028-01-01"; })).toBe("EVENT_OUTSIDE_HORIZON");
    expect(await after(c => { c.contributionScenarios.push({ ...c.contributionScenarios[0] }); })).toBe("DUPLICATE_SCENARIO_ID");
  });
});

describe("its input from stored cash results", () => {
  type Flow = [date: string, inflows: number, outflows: number];
  const run = (flows: Flow[], events: [string, string, number][] = [], runId = "10000000-0000-4000-8000-000000000001") => ({ scenarioId: "base", sha256: "a".repeat(64), artifact: { runId, scope: { tenantId: "t", projectId: "p" },
    input: { currency: "USD", minorDigits: 2, startDate: "2027-01-01", openingCashMinor: "2500000", events: events.map(([id, date, amount]) => ({ id, date, amountMinor: String(amount), currency: "USD" })) },
    result: { endExclusive: "2028-01-01", points: [{ date: "2027-01-01", kind: "opening", inflowsMinor: "0", outflowsMinor: "0" }, ...flows.map(([date, i, o]) => ({ date, kind: "posting", inflowsMinor: String(i), outflowsMinor: String(o) }))] } } as unknown as CashFlowArtifactV1 });
  const request = (change: Partial<GapRequest> = {}): GapRequest => ({ datedRunId: "", planRunId: "", entityId: "company", cutoff: "2027-01-31", start: "2027-02-01", reserveMinor: "1000000", restrictedOpeningMinor: "0", restrictedOpeningSource: "bank-letter", datedReceipts: [], planReceipts: [], contributions: [], ...change });
  const flows: Flow[] = [["2027-01-31", 0, 1_000_000], ["2027-02-01", 0, 5_000_000], ["2027-02-28", 12_000_000, 0]];

  it("starts from the balance before the window and puts payments before same-day receipts", async () => {
    const same: Flow[] = [["2027-01-31", 0, 1_000_000], ["2027-02-01", 5_000_000, 5_000_000]];
    const gap = await projectFundingGap(gapConfig(request(), run(same), run(same)));
    expect(gap).toMatchObject({ openingSpendableMinor: "1500000", base: { closingMinor: "1500000", minimumTimelyContributionMinor: "4500000", firstReserveBreach: { eventId: "payments:2027-02-01" } } });
  });
  it("matches a plan that posts the same month on another day, and refuses one with other amounts", async () => {
    const plan: Flow[] = [["2027-02-15", 12_000_000, 5_000_000]];
    expect((await projectFundingGap(gapConfig(request(), run(flows), run(plan)))).base.minimumTimelyContributionMinor).toBe("4500000");
    await expect(projectFundingGap(gapConfig(request(), run(flows), run([["2027-02-15", 12_000_001, 5_000_001]])))).rejects.toThrow("MONTHLY_OVERLAP_MISMATCH");
  });
  it("needs every one-off receipt classified, and counts neither an unawarded grant nor restricted cash", async () => {
    const withGrant = run([["2027-01-15", 700_000, 0], ...flows, ["2027-03-10", 9_000_000, 0]], [["early", "2027-01-15", 700_000], ["grant", "2027-03-10", 9_000_000]]);
    const classes = [{ eventId: "early", state: "settled", restriction: "restricted", instrument: "grant" }, { eventId: "grant", state: "unawarded", restriction: "unrestricted", instrument: "grant" }] as const;
    expect(() => gapConfig(request(), withGrant, run(flows))).toThrow("RECEIPT_NOT_CLASSIFIED: early");
    expect(() => gapConfig(request({ datedReceipts: [...classes, { ...classes[0], eventId: "missing" }] }), withGrant, run(flows))).toThrow("RECEIPT_CLASS_UNKNOWN");
    const gap = await projectFundingGap(gapConfig(request({ datedReceipts: [...classes], restrictedOpeningMinor: "200000" }), withGrant, run(flows)));
    expect(gap).toMatchObject({ openingSpendableMinor: "1300000", base: { closingMinor: "8300000" } });
    expect(gap.base.eventReconciliation.find(row => row.id === "event:grant")).toMatchObject({ amountMinor: "9000000", cashDeltaMinor: "0" });
  });
  it("refuses a window the runs do not cover and more restricted cash than there is", () => {
    expect(() => gapConfig(request({ start: "2027-11-01" }), run(flows), run(flows))).toThrow("RUN_DOES_NOT_COVER_WINDOW");
    expect(() => gapConfig(request({ start: "2026-12-01" }), run(flows), run(flows))).toThrow("RUN_DOES_NOT_COVER_WINDOW");
    expect(() => gapConfig(request({ restrictedOpeningMinor: "1500001" }), run(flows), run(flows))).toThrow("NEGATIVE_AMOUNT");
  });
});
