import { serviceReport, type Operation, type ServiceObjective } from "@gefi/schemas/domain/service-report";
import { describe, expect, it } from "vitest";
import { createAlerts, createTelemetry, type AlertMessage, type TelemetryRecord } from "./service-telemetry.js";

const lists = { journeys: ["backtest"], cohorts: ["pilot", "probe"], stages: ["queued"], outcomes: ["on_time", "failed"], errors: ["capacity_reserved"] };
const MARKER = "PRIVATE-7f3a";
const start = "2026-12-14T10:00:00.000Z", later = "2026-12-21T01:00:00.000Z";
const objective = (cohort: string): ServiceObjective => ({ journey: "backtest", cohort, revision: 1, deadlineSeconds: 600, acceptanceRule: "published_receipt", targetBasisPoints: 9_000 });
const operation = (id: string, cohort: string, stage: "completed" | "failed", receiptPresent = stage === "completed"): Operation => ({ id: `${MARKER}-${id}`, admittedAt: start, revision: 1, attempts: 1, receiptPresent, customerCancelled: false, cost: null,
  frozen: { objective: objective(cohort), admittedAt: start, deadline: "2026-12-14T10:10:00.000Z" }, events: [{ stage: "queued", at: start, reason: null, revision: 0 }, { stage, at: "2026-12-14T10:01:00.000Z", reason: null, revision: 1 }] });
const report = (operations: Operation[], change: object = {}) => serviceReport({ window: { from: "2026-12-14T00:00:00Z", until: "2026-12-21T00:00:00Z" }, asOf: later, expectedPartitions: ["org"], partitions: [{ id: "org", readAt: later, operations }],
  currencies: ["USD"], traces: { expected: operations.length, received: operations.length }, ...change });
const probes = Array.from({ length: 9 }, (_, n) => operation(`p${n}`, "probe", "completed"));

describe("service telemetry", () => {
  it("exports no private marker from any field, and shows how many values it replaced", () => {
    const records: TelemetryRecord[] = [], telemetry = createTelemetry(record => records.push(record), lists);
    const hostile = { journey: MARKER, cohort: "pilot", stage: `queued ${MARKER}`, outcome: { toString: () => MARKER }, account: MARKER, [MARKER]: "x", baggage: { user: MARKER }, exemplar: MARKER, message: MARKER };
    telemetry.metric("jobs_total", 1, hostile);
    telemetry.metric(MARKER, Number.NaN, hostile);
    telemetry.span(MARKER, 5, hostile);
    telemetry.error(new Error(`failed for ${MARKER}`, { cause: MARKER }), hostile);
    telemetry.error(new Error("capacity_reserved"), { journey: "backtest" });
    telemetry.error(MARKER);
    telemetry.flush();
    expect(JSON.stringify(records)).not.toContain(MARKER);
    expect(records[0]).toEqual({ kind: "metric", name: "jobs_total", value: 1, fields: { journey: "other", cohort: "pilot", stage: "other", outcome: "other" } });
    expect(records.slice(4, 6)).toEqual([{ kind: "error", name: "capacity_reserved", fields: { journey: "backtest" } }, { kind: "error", name: "other", fields: {} }]);
    // Three fields in each of four calls, two unlisted names, one invalid number and two unlisted errors.
    expect(records.at(-1)).toEqual({ kind: "metric", name: "telemetry_other_values", value: 17, fields: {} });
  });

  it("raises an alert for a user failure while every probe succeeds, then escalates, records the response and resets", () => {
    const sent: AlertMessage[] = [], alerts = createAlerts(message => { sent.push(message); return true; }, 900_000), now = Date.parse(later);
    const failing = report([...probes, operation("u", "pilot", "failed")]);
    alerts.update(failing, now);
    alerts.update(failing, now + 1); // Not repeated.
    alerts.update(failing, now + 900_000);
    alerts.update(failing, now + 900_001);
    alerts.acknowledge("backtest", "pilot", "target_missed", now + 900_002);
    alerts.update(report([], { partitions: [] }), now + 900_003); // An empty report from a missing source resets nothing.
    expect(alerts.open()).toHaveLength(1);
    alerts.update(report([...probes, operation("u", "pilot", "completed")]), now + 900_004);
    expect(sent.map(message => [message.step, message.cohort, message.cause])).toEqual(["raised", "escalated", "acknowledged", "reset"].map(step => [step, "pilot", "target_missed"]));
    expect(alerts.open()).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain(MARKER);
    expect(() => alerts.acknowledge("backtest", "pilot", "target_missed", now)).toThrow("alert_not_open");
  });

  it("does not escalate an acknowledged alert, and raises again when a delivery failed", () => {
    let working = false;
    const sent: string[] = [], alerts = createAlerts(message => { if (working) sent.push(message.step); return working; }, 10), failing = report([operation("u", "pilot", "failed")]);
    alerts.update(failing, 0);
    expect(alerts.open()).toEqual([]);
    working = true;
    alerts.update(failing, 1);
    alerts.acknowledge("backtest", "pilot", "target_missed", 2);
    alerts.update(failing, 100);
    expect(sent).toEqual(["raised", "acknowledged"]);
  });

  it("changes the outcomes when an outcome record is lost, and not when the traces are lost", () => {
    const all = [operation("a", "pilot", "completed"), operation("b", "pilot", "completed")], whole = report(all), noTraces = report(all, { traces: { expected: 2, received: 0 } });
    expect({ ...noTraces, traces: null }).toEqual({ ...whole, traces: null });
    expect(noTraces.traces).toEqual({ expected: 2, received: 0 });
    expect(whole.groups[0]).toMatchObject({ onTimeRange: { low: 2, high: 2, of: 2 }, nextAction: "none" });
    const lost = report([all[0]!, operation("b", "pilot", "completed", false)]);
    expect(lost.groups[0]).toMatchObject({ onTimeRange: { low: 1, high: 2, of: 2 }, nextAction: "find_missing_outcomes" });
    const sent: AlertMessage[] = [], alerts = createAlerts(message => { sent.push(message); return true; }, 1);
    alerts.update(noTraces, 0);
    expect(sent).toEqual([]);
    alerts.update(lost, 0);
    expect(sent.map(message => message.cause)).toEqual(["outcome_evidence_missing"]);
  });
});
