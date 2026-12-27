import type { ServiceReport } from "@gefi/schemas/domain/service-report";

/** What may leave the platform as telemetry (#1527). Every value comes from a list that is fixed in advance, so private text has
 * nowhere to go: it becomes "other", and the count of such values is itself exported. */
export type TelemetryLists = { journeys: readonly string[]; cohorts: readonly string[]; stages: readonly string[]; outcomes: readonly string[]; errors: readonly string[] };
export type TelemetryRecord = { kind: "metric" | "span" | "error"; name: string; value?: number; fields: Record<string, string> };
const METRICS = ["jobs_total", "queue_ms", "execution_ms"], SPANS = ["admit", "dispatch", "execute", "publish"];
const FIELDS = { journey: "journeys", cohort: "cohorts", stage: "stages", outcome: "outcomes" } as const;

export function createTelemetry(sink: (record: TelemetryRecord) => void, lists: TelemetryLists) {
  let overflow = 0;
  const listed = (value: unknown, allowed: readonly string[]) => typeof value === "string" && allowed.includes(value) ? value : (overflow++, "other");
  /** Unknown keys, baggage and exemplars are dropped. They are never copied and then cleaned. */
  const fields = (input: Record<string, unknown>) => Object.fromEntries(Object.entries(FIELDS).filter(([key]) => input[key] !== undefined).map(([key, list]) => [key, listed(input[key], lists[list])]));
  const number = (value: number) => Number.isFinite(value) && value >= 0 ? value : (overflow++, 0);
  return {
    metric: (name: string, value: number, input: Record<string, unknown> = {}) => sink({ kind: "metric", name: listed(name, METRICS), value: number(value), fields: fields(input) }),
    span: (name: string, milliseconds: number, input: Record<string, unknown> = {}) => sink({ kind: "span", name: listed(name, SPANS), value: number(milliseconds), fields: fields(input) }),
    error: (error: unknown, input: Record<string, unknown> = {}) => sink({ kind: "error", name: listed(error instanceof Error ? error.message : null, lists.errors), fields: fields(input) }),
    /** Exported on purpose: a growing number means that values are being lost. */
    flush: () => sink({ kind: "metric", name: "telemetry_other_values", value: overflow, fields: {} }),
  };
}

export type AlertMessage = { step: "raised" | "escalated" | "acknowledged" | "reset"; journey: string; cohort: string; cause: "target_missed" | "outcome_evidence_missing"; at: string };
type Alert = Pick<AlertMessage, "journey" | "cohort" | "cause"> & { raisedAt: number; acknowledged: boolean; escalated: boolean };

/** One alert for each journey, cohort and cause. It names no institution, person, job or amount. */
export function createAlerts(deliver: (message: AlertMessage) => boolean, escalateAfterMs: number) {
  const open = new Map<string, Alert>();
  const send = (step: AlertMessage["step"], { journey, cohort, cause }: Pick<Alert, "journey" | "cohort" | "cause">, now: number) => deliver({ step, journey, cohort, cause, at: new Date(now).toISOString() });
  return {
    /** Raises, escalates or resets from one report. An alert whose delivery failed is raised again by the next report. */
    update(report: ServiceReport, now: number) {
      const wanted = new Map<string, Pick<Alert, "journey" | "cohort" | "cause">>();
      for (const { objective: { journey, cohort }, target, unknown } of report.groups) {
        if (target === "missed") wanted.set(`${journey} ${cohort} target`, { journey, cohort, cause: "target_missed" });
        if (unknown > 0 || !report.denominatorKnown) wanted.set(`${journey} ${cohort} evidence`, { journey, cohort, cause: "outcome_evidence_missing" });
      }
      for (const [key, alert] of wanted) if (!open.has(key) && send("raised", alert, now)) open.set(key, { ...alert, raisedAt: now, acknowledged: false, escalated: false });
      for (const [key, alert] of open) {
        // Without a full denominator a group can look healthy or be absent, so nothing is reset.
        if (!wanted.has(key)) { if (report.denominatorKnown && send("reset", alert, now)) open.delete(key); }
        else if (!alert.acknowledged && !alert.escalated && now - alert.raisedAt >= escalateAfterMs) alert.escalated = send("escalated", alert, now);
      }
    },
    acknowledge(journey: string, cohort: string, cause: AlertMessage["cause"], now: number) {
      const alert = [...open.values()].find(alert => alert.journey === journey && alert.cohort === cohort && alert.cause === cause);
      if (!alert) throw new Error("alert_not_open");
      if (!alert.acknowledged) alert.acknowledged = send("acknowledged", alert, now);
    },
    open: () => [...open.keys()],
  };
}
