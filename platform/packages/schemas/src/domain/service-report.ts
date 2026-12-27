import { z } from "zod";
import { Id, immutable, Timestamp } from "./common";
import { costPerResult } from "./compute-quote";
import type { JobStage } from "./jobs";

/** An internal count of useful results, failures and unknowns (#1527). It reads the job ledger and nothing else: a probe or a trace
 * can neither add nor remove an outcome. It makes no uptime claim. */
export const ServiceObjective = z.object({ journey: Id, cohort: Id, revision: z.number().int().positive(), deadlineSeconds: z.number().int().positive().max(31_536_000),
  acceptanceRule: z.literal("published_receipt"), targetBasisPoints: z.number().int().min(1).max(10_000) }).strict();
export type ServiceObjective = z.infer<typeof ServiceObjective>;
/** The objective as it stood when the job was admitted. A later change applies only to later jobs. */
export const FrozenObjective = z.object({ objective: ServiceObjective, admittedAt: Timestamp, deadline: Timestamp }).strict();
export type FrozenObjective = z.infer<typeof FrozenObjective>;

export type Operation = {
  id: string; admittedAt: string; frozen: FrozenObjective | null;
  /** In order. `revision` is the ledger's own count, so a missing event shows up as a gap. */
  events: readonly { stage: JobStage; at: string; reason: string | null; revision: number }[]; revision: number;
  attempts: number; receiptPresent: boolean;
  /** Somebody checked that the customer asked for the cancellation. */
  customerCancelled: boolean;
  /** Settled cost with later adjustments. Null while it is unknown. */
  cost: { currency: string; minor: string } | null;
};
export type Outcome = "on_time" | "late" | "failed" | "overdue" | "unknown" | "open" | "excluded";

const TERMINAL: readonly JobStage[] = ["completed", "failed", "canceled"];
export function outcomeOf(operation: Operation, asOf: number): { outcome: Outcome; reason: string } {
  const { events, frozen } = operation, deadline = frozen ? Date.parse(frozen.deadline) : null;
  if (deadline === null) return { outcome: "unknown", reason: "objective_missing" };
  if (events.length !== operation.revision + 1 || events.some((event, n) => event.revision !== n)) return { outcome: "unknown", reason: "events_missing" };
  const terminal = events.find(event => TERMINAL.includes(event.stage)), cancelled = events.find(event => event.stage === "cancel_requested" || event.stage === "canceled");
  if (operation.customerCancelled && cancelled && Date.parse(cancelled.at) < deadline && (!terminal || terminal.revision >= cancelled.revision)) return { outcome: "excluded", reason: "customer_cancelled" };
  if (!terminal) return asOf >= deadline ? { outcome: "overdue", reason: `stuck_in_${events.at(-1)!.stage}` } : { outcome: "open", reason: "not_due" };
  if (terminal.stage !== "completed") return { outcome: "failed", reason: terminal.reason ?? terminal.stage };
  if (Date.parse(terminal.at) > deadline) return { outcome: "late", reason: "completed_late" };
  return operation.receiptPresent ? { outcome: "on_time", reason: "accepted" } : { outcome: "unknown", reason: "receipt_missing" };
}

const percentiles = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b), at = (p: number) => sorted.length === 0 ? null : sorted[Math.ceil(sorted.length * p / 100) - 1]!;
  return { sample: sorted.length, p50: at(50), p95: at(95) };
};
const tally = (values: readonly string[]) => Object.fromEntries([...new Set(values)].sort().map(value => [value, values.filter(other => other === value).length]));

/** One part of the ledger, for example one organisation. `readAt` is null when it could not be read. */
export type Partition = { id: string; readAt: string | null; operations: readonly Operation[] };
export type ReportInput = { window: { from: string; until: string }; asOf: string; expectedPartitions: readonly string[]; partitions: readonly Partition[];
  currencies: readonly string[]; traces: { expected: number; received: number } | null };

/** Counts the operations admitted in the window, by journey and cohort. The window stays as it was set, however late the report runs. */
export function serviceReport(input: ReportInput) {
  const from = Date.parse(Timestamp.parse(input.window.from)), until = Date.parse(Timestamp.parse(input.window.until)), asOf = Date.parse(Timestamp.parse(input.asOf));
  if (from >= until) throw new Error("invalid_window");
  const read = new Map(input.partitions.map(partition => [partition.id, partition]));
  if (read.size !== input.partitions.length) throw new Error("duplicate_partition");
  const missingPartitions = input.expectedPartitions.filter(id => !read.get(id)?.readAt), unexpectedPartitions = [...read.keys()].filter(id => !input.expectedPartitions.includes(id));
  // Read before the window closed, so its last jobs may be absent.
  const stalePartitions = input.partitions.filter(partition => partition.readAt && Date.parse(partition.readAt) < Math.min(until, asOf)).map(partition => partition.id);
  const operations = input.partitions.filter(partition => partition.readAt).flatMap(partition => partition.operations)
    .filter(operation => Date.parse(operation.admittedAt) >= from && Date.parse(operation.admittedAt) < until);
  // A job's id is unique only inside its own organisation.
  if (input.partitions.some(({ operations }) => new Set(operations.map(operation => operation.id)).size !== operations.length)) throw new Error("duplicate_operation");
  const withoutObjective = operations.filter(operation => !operation.frozen).length;
  const denominatorKnown = missingPartitions.length === 0 && stalePartitions.length === 0 && unexpectedPartitions.length === 0 && withoutObjective === 0;

  const key = (operation: Operation) => { const { journey, cohort, revision } = operation.frozen!.objective; return `${journey} ${cohort} ${revision}`; };
  const groups = [...new Set(operations.filter(operation => operation.frozen).map(key))].sort().map(name => {
    const members = operations.filter(operation => operation.frozen && key(operation) === name), { objective } = members[0]!.frozen!;
    const results = members.map(operation => ({ operation, ...outcomeOf(operation, asOf) })), count = (...outcomes: Outcome[]) => results.filter(result => outcomes.includes(result.outcome)).length;
    const onTime = count("on_time"), unknown = count("unknown"), failures = count("late", "failed", "overdue"), due = onTime + unknown + failures;
    const ratio = denominatorKnown && due > 0 ? { low: onTime, high: onTime + unknown, of: due } : null;
    const reaches = (part: number) => part * 10_000 >= objective.targetBasisPoints * due;
    const paid = members.filter(operation => operation.attempts > 0), costUnknown = paid.filter(operation => !operation.cost).length;
    const between = (start: (operation: Operation) => string | undefined, end: (operation: Operation) => string | undefined) => percentiles(members.flatMap(operation => {
      const a = start(operation), b = end(operation); return a && b ? [Date.parse(b) - Date.parse(a)] : [];
    }));
    const begun = (operation: Operation) => operation.events.find(event => event.stage === "preparing")?.at;
    const reasons = results.filter(result => ["late", "failed", "overdue"].includes(result.outcome)).map(result => result.reason);
    const unknownReasons = results.filter(result => result.outcome === "unknown").map(result => result.reason);
    const worst = Object.entries(tally(reasons)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    return { objective, admitted: members.length, due, onTime, failures, unknown, open: count("open"), excluded: count("excluded"), attempts: members.reduce((sum, operation) => sum + operation.attempts, 0),
      onTimeRange: ratio, target: ratio === null ? "undetermined" as const : reaches(ratio.low) ? "met" as const : reaches(ratio.high) ? "undetermined" as const : "missed" as const,
      failureReasons: tally(reasons), unknownReasons: tally(unknownReasons),
      queueMs: between(operation => operation.admittedAt, begun), executionMs: between(begun, operation => operation.events.find(event => TERMINAL.includes(event.stage))?.at),
      // Every attempt and every failed job is part of the cost. One unknown cost leaves all of them undefined.
      costPerAcceptedResult: Object.fromEntries(input.currencies.map(currency => {
        const known = paid.filter(operation => operation.cost?.currency === currency);
        return [currency, costUnknown > 0 ? null : costPerResult(known.map(operation => ({ accepted: ["on_time", "late"].includes(results.find(result => result.operation === operation)!.outcome), costMinor: operation.cost!.minor })))];
      })),
      nextAction: !denominatorKnown ? "restore_missing_sources" : unknown > 0 ? "find_missing_outcomes" : worst ? `investigate_${worst}` : "none" };
  });
  return immutable({ use: "internal_review", window: input.window, asOf: input.asOf, denominatorKnown, groups,
    sources: { missingPartitions, stalePartitions, unexpectedPartitions },
    checks: { units: { unexpectedCurrencies: [...new Set(operations.flatMap(operation => operation.cost && !input.currencies.includes(operation.cost.currency) ? [operation.cost.currency] : []))] },
      nulls: { objective: withoutObjective, cost: operations.filter(operation => operation.attempts > 0 && !operation.cost).length } },
    // Shown beside the outcomes, and never used for them.
    traces: input.traces });
}
export type ServiceReport = ReturnType<typeof serviceReport>;
