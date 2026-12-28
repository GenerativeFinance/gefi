import { describe, expect, it } from "vitest";
import { outcomeOf, serviceReport, type Operation, type ReportInput, type ServiceObjective } from "./service-report";
import type { JobStage } from "./jobs";

const objective: ServiceObjective = { journey: "backtest", cohort: "pilot", revision: 1, deadlineSeconds: 600, acceptanceRule: "published_receipt", targetBasisPoints: 9_000 };
const t0 = Date.parse("2026-12-14T10:00:00Z"), at = (seconds: number) => new Date(t0 + seconds * 1000).toISOString();
/** `path` lists the stages after "queued", each with its second. */
function operation(id: string, path: [JobStage, number, string?][], change: Partial<Operation> = {}): Operation {
  const events = [["queued", 0] as [JobStage, number, string?], ...path].map(([stage, second, reason], revision) => ({ stage, at: at(second), reason: reason ?? null, revision }));
  return { id, admittedAt: at(0), frozen: { objective, admittedAt: at(0), deadline: at(600) }, events, revision: events.length - 1, attempts: 1, receiptPresent: path.at(-1)?.[0] === "completed", customerCancelled: false,
    cost: { currency: "USD", minor: "10" }, ...change };
}
const good = (id: string, change: Partial<Operation> = {}) => operation(id, [["preparing", 10], ["completed", 100]], change);
const report = (operations: Operation[], change: Partial<ReportInput> = {}) => serviceReport({ window: { from: "2026-12-14T00:00:00Z", until: "2026-12-21T00:00:00Z" }, asOf: "2026-12-21T01:00:00Z",
  expectedPartitions: ["one"], partitions: [{ id: "one", readAt: "2026-12-21T00:30:00Z", operations }], currencies: ["USD"], traces: null, ...change });
const later = t0 + 86_400_000;

describe("service report", () => {
  it.each([
    ["an accepted result on time", good("a"), "on_time", "accepted"],
    ["a result exactly at the deadline", operation("a", [["completed", 600]]), "on_time", "accepted"],
    ["a late result", operation("a", [["completed", 601]]), "late", "completed_late"],
    ["a late result without its receipt", operation("a", [["completed", 601]], { receiptPresent: false }), "late", "completed_late"],
    ["a result without its receipt", good("a", { receiptPresent: false }), "unknown", "receipt_missing"],
    ["a lost event", { ...good("a"), revision: 5 }, "unknown", "events_missing"],
    ["no frozen objective", good("a", { frozen: null }), "unknown", "objective_missing"],
    ["a failure", operation("a", [["preparing", 1], ["failed", 2, "resource_limit_exceeded"]]), "failed", "resource_limit_exceeded"],
    ["work that is overdue", operation("a", [["preparing", 1]]), "overdue", "stuck_in_preparing"],
    ["a customer's cancellation in time", operation("a", [["preparing", 1], ["cancel_requested", 599], ["canceled", 700]], { customerCancelled: true }), "excluded", "customer_cancelled"],
    ["the same cancellation, not verified", operation("a", [["preparing", 1], ["cancel_requested", 599], ["canceled", 700]]), "failed", "canceled"],
    ["a customer's cancellation at the deadline", operation("a", [["preparing", 1], ["cancel_requested", 600], ["canceled", 700]], { customerCancelled: true }), "failed", "canceled"],
    ["a cancellation claimed after a failure", operation("a", [["failed", 1, "lease_expired"], ["canceled", 2]], { customerCancelled: true }), "failed", "lease_expired"],
  ] as const)("classifies %s", (_name, value, outcome, reason) => { expect(outcomeOf(value as Operation, later)).toEqual({ outcome, reason }); });

  it("leaves work that is not due out of the rate, until its deadline", () => {
    const running = operation("a", [["preparing", 1]]);
    expect(outcomeOf(running, t0 + 599_999).outcome).toBe("open");
    expect(outcomeOf(running, t0 + 600_000).outcome).toBe("overdue");
    expect(report([running], { asOf: at(1), partitions: [{ id: "one", readAt: at(1), operations: [running] }] }).groups[0]).toMatchObject({ open: 1, due: 0, onTimeRange: null, target: "undetermined" });
  });

  it("gives the on-time range from G/N to (G+U)/N and judges the target only when both ends agree", () => {
    const mix = (onTime: number, unknown: number, failed: number) => report([...Array.from({ length: onTime }, (_, n) => good(`g${n}`)), ...Array.from({ length: unknown }, (_, n) => good(`u${n}`, { receiptPresent: false })),
      ...Array.from({ length: failed }, (_, n) => operation(`f${n}`, [["preparing", 1], ["failed", 2, "wall_limit_exceeded"]]))]).groups[0]!;
    expect(mix(18, 0, 2)).toMatchObject({ onTimeRange: { low: 18, high: 18, of: 20 }, target: "met", nextAction: "investigate_wall_limit_exceeded" });
    expect(mix(17, 1, 2)).toMatchObject({ onTimeRange: { low: 17, high: 18, of: 20 }, target: "undetermined", nextAction: "find_missing_outcomes" });
    expect(mix(16, 1, 3)).toMatchObject({ onTimeRange: { low: 16, high: 17, of: 20 }, target: "missed" });
  });

  it("suppresses every rate when the denominator is unknown", () => {
    const one = { id: "one", readAt: "2026-12-21T00:30:00Z", operations: [good("a")] };
    const cases: [Partial<ReportInput>, object][] = [
      [{ expectedPartitions: ["one", "two"] }, { missingPartitions: ["two"] }],
      [{ expectedPartitions: ["one", "two"], partitions: [one, { id: "two", readAt: null, operations: [] }] }, { missingPartitions: ["two"] }],
      [{ partitions: [{ ...one, readAt: "2026-12-20T23:59:59Z" }] }, { stalePartitions: ["one"] }],
      [{ partitions: [one, { id: "three", readAt: one.readAt, operations: [] }] }, { unexpectedPartitions: ["three"] }],
      [{ partitions: [{ ...one, operations: [good("a"), good("b", { frozen: null })] }] }, {}],
    ];
    for (const [change, sources] of cases) {
      const result = report([], { partitions: [one], ...change });
      expect(result.sources).toMatchObject(sources);
      expect(result.groups[0]).toMatchObject({ onTime: 1, onTimeRange: null, target: "undetermined", nextAction: "restore_missing_sources" });
    }
    expect(() => report([good("a"), good("a")])).toThrow("duplicate_operation");
    // Two organisations may use the same id.
    expect(report([], { expectedPartitions: ["one", "two"], partitions: [one, { ...one, id: "two" }] }).groups[0]).toMatchObject({ onTimeRange: { low: 2, high: 2, of: 2 } });
  });

  it("keeps the original window: jobs admitted outside it do not count, however late the report runs", () => {
    const result = report([good("in"), good("edge", { admittedAt: "2026-12-21T00:00:00Z" }), good("before", { admittedAt: "2026-12-13T23:59:59Z" })], { asOf: "2027-02-01T00:00:00Z" });
    expect(result.groups[0]!.admitted).toBe(1);
  });

  it("counts failures and retries in the cost per result, and leaves it undefined when a cost is unknown", () => {
    const failed = operation("f", [["preparing", 1], ["failed", 2]], { attempts: 2, cost: { currency: "USD", minor: "31" } });
    const cost = (operations: Operation[]) => report(operations, { currencies: ["USD", "EUR"] }).groups[0]!.costPerAcceptedResult;
    expect(cost([good("a"), good("b"), failed, good("e", { cost: { currency: "EUR", minor: "7" } })])).toEqual({ USD: { costMinor: "51", results: 2 }, EUR: { costMinor: "7", results: 1 } });
    expect(cost([failed]).USD).toBeNull();
    expect(cost([good("a"), good("b", { cost: null })])).toEqual({ USD: null, EUR: null });
    expect(cost([good("a"), operation("never", [["canceled", 1]], { attempts: 0, cost: null })]).USD).toEqual({ costMinor: "10", results: 1 });
    expect(report([good("a", { cost: { currency: "GBP", minor: "1" } }), good("b", { cost: null })]).checks).toEqual({ units: { unexpectedCurrencies: ["GBP"] }, nulls: { objective: 0, cost: 1 } });
  });

  it("reports latencies with their sample size, and separates cohorts", () => {
    const probe = { ...objective, cohort: "probe" };
    const result = report([operation("a", [["preparing", 10], ["completed", 100]]), operation("b", [["preparing", 30], ["completed", 60]]), operation("c", [["canceled", 5]], { attempts: 0 }),
      good("p", { frozen: { objective: probe, admittedAt: at(0), deadline: at(600) } })]);
    expect(result.groups.map(group => [group.objective.cohort, group.admitted])).toEqual([["pilot", 3], ["probe", 1]]);
    expect(result.groups[0]).toMatchObject({ queueMs: { sample: 2, p50: 10_000, p95: 30_000 }, executionMs: { sample: 2, p50: 30_000, p95: 90_000 } });
    expect(result.use).toBe("internal_review");
  });
});
