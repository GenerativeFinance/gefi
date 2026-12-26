// Pre-registered model-use thresholds and the outcome of one monitoring observation (#1543). Pure: no storage, no clock.
import { Digest, Id, Timestamp } from "@gefi/schemas/domain/common";
import { ModelClass } from "@gefi/schemas/domain/research-protocol";
import { z } from "zod";

const text = z.string().trim().min(1).max(1024);
/** Exact decimal: money is in minor units, and no value passes through floating point. */
const Decimal = z.string().max(40).regex(/^(0|-?[1-9][0-9]*|-?(0|[1-9][0-9]*)\.[0-9]*[1-9])$/);
export const Dimension = z.enum(["reconciliation", "performance", "calibration", "drift", "override", "uncertainty", "loss_limit"]);
type Dimension = z.infer<typeof Dimension>;
type ModelClass = z.infer<typeof ModelClass>;

/** The five dimensions every class must set a threshold for, or explain why none applies. */
const DECLARED: Dimension[] = ["performance", "calibration", "drift", "override", "uncertainty"];
/** Dimensions a class cannot declare inapplicable. */
const MANDATORY: Record<ModelClass, Dimension[]> = {
  financial_reconciliation: ["reconciliation"],
  predictive_evaluation: ["performance", "calibration", "drift", "uncertainty"],
  generative_diagnostics: ["performance", "drift", "override"],
  strategy_backtesting: ["performance", "drift", "uncertainty", "loss_limit"],
};
/** These compare model output with what happened, so they mean nothing until labels arrive. */
const NEEDS_LABELS: Dimension[] = ["performance", "calibration", "uncertainty"];
export const PREDICTIVE_CLASSES: ModelClass[] = ["predictive_evaluation", "strategy_backtesting"];

export const Thresholds = z.object({
  modelClass: ModelClass, rationale: text, baseline: z.object({ id: Id, statement: text }).strict(),
  sourceMaxAgeHours: z.number().int().positive().max(87_600), minimumSample: z.number().int().positive().safe(),
  labels: z.discriminatedUnion("required", [
    z.object({ required: z.literal(true), minimum: z.number().int().positive().safe(), maxDelayHours: z.number().int().positive().max(87_600) }).strict(),
    z.object({ required: z.literal(false), reason: text }).strict(),
  ]),
  criteria: z.array(z.object({ metricId: Id, dimension: Dimension, operator: z.enum(["at_most", "at_least"]), limit: Decimal, unit: Id }).strict()).min(1).max(32),
  notApplicable: z.array(z.object({ dimension: Dimension, reason: text }).strict()).max(5),
}).strict().superRefine((value, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  const set = new Set(value.criteria.map(row => row.dimension)), waived = new Set(value.notApplicable.map(row => row.dimension));
  if (new Set(value.criteria.map(row => row.metricId)).size !== value.criteria.length) reject("duplicate_threshold_metric");
  if ([...waived].some(dimension => set.has(dimension))) reject("threshold_both_set_and_waived");
  if (DECLARED.some(dimension => !set.has(dimension) && !waived.has(dimension))) reject("threshold_dimension_missing");
  if (MANDATORY[value.modelClass].some(dimension => !set.has(dimension))) reject("threshold_dimension_mandatory");
  if (!value.labels.required && value.criteria.some(row => NEEDS_LABELS.includes(row.dimension))) reject("threshold_labels_required");
});
export type Thresholds = z.infer<typeof Thresholds>;

export const Observation = z.object({
  window: z.object({ from: Timestamp, to: Timestamp }).strict(),
  sources: z.array(z.object({ id: Id, asOf: Timestamp, baselineSha256: Digest }).strict()).min(1).max(32),
  sampleSize: z.number().int().nonnegative().safe(), labelCount: z.number().int().nonnegative().safe(),
  metrics: z.array(z.object({ id: Id, unit: Id, value: Decimal, interval: z.tuple([Decimal, Decimal]).nullable() }).strict()).max(32),
}).strict().superRefine((value, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  if (Date.parse(value.window.from) >= Date.parse(value.window.to)) reject("observation_window_invalid");
  for (const rows of [value.sources, value.metrics]) if (new Set(rows.map(row => row.id)).size !== rows.length) reject("duplicate_observation");
  for (const { interval, value: point } of value.metrics) {
    if (interval && (compareDecimal(interval[0], point) > 0 || compareDecimal(point, interval[1]) > 0)) reject("observation_interval_invalid");
  }
});
export type Observation = z.infer<typeof Observation>;

export type Outcome = "within_thresholds" | "inconclusive" | "insufficient_sample" | "labels_absent" | "stale_inputs" | "revised_inputs" | "deteriorated";
export type Finding = { outcome: Exclude<Outcome, "within_thresholds">; reason: string; metricId?: string; observed?: string; interval?: [string, string] | null;
  limit?: string; operator?: string; unit?: string; sourceId?: string };
/** Why a claim is suspended. An insufficient sample or an inconclusive interval is no evidence of a fault and suspends nothing. */
export type Trigger = { kind: "labels_delayed" | "distribution_shift" | "revised_feed" | "stale_inputs" | "loss_limit_breached" | "deterioration"
  | "evidence_expired" | "review_missed" | "exception_expired" | "activation_inactive" | "manual"; detail: Record<string, unknown> };

export function compareDecimal(a: string, b: string): number {
  const scale = Math.max(...[a, b].map(value => value.split(".")[1]?.length ?? 0));
  const whole = (value: string) => {
    const [integer, fraction = ""] = value.split(".") as [string, string?];
    return BigInt(integer.replace("-", "") + fraction.padEnd(scale, "0")) * (value.startsWith("-") ? -1n : 1n);
  };
  const left = whole(a), right = whole(b);
  return left < right ? -1 : left > right ? 1 : 0;
}

const HOUR = 3_600_000;
export const labelsDueAt = (thresholds: Thresholds, windowTo: string) =>
  thresholds.labels.required ? new Date(Date.parse(windowTo) + thresholds.labels.maxDelayHours * HOUR) : null;

/**
 * One observation against its pre-registered thresholds. Each finding keeps its own reason, and the outcome is the most
 * serious finding. A metric is only judged when its inputs allow it: a value from stale or revised inputs, too small a
 * sample or missing labels never counts as deterioration. A realized loss is a fact, so the loss limit is always judged.
 */
export function evaluateObservation(thresholds: Thresholds, baselines: ReadonlyMap<string, string>, observation: Observation, now: Date) {
  const findings: Finding[] = [], triggers: Trigger[] = [];
  const windowTo = Date.parse(observation.window.to);
  for (const [sourceId, sha256] of baselines) {
    const source = observation.sources.find(row => row.id === sourceId);
    if (!source) { findings.push({ outcome: "inconclusive", reason: "source_not_observed", sourceId }); continue; }
    if (source.baselineSha256 !== sha256) {
      findings.push({ outcome: "revised_inputs", reason: "baseline_period_revised", sourceId });
      triggers.push({ kind: "revised_feed", detail: { sourceId, registeredSha256: sha256, observedSha256: source.baselineSha256 } });
    }
    if (windowTo - Date.parse(source.asOf) > thresholds.sourceMaxAgeHours * HOUR) {
      findings.push({ outcome: "stale_inputs", reason: "source_older_than_threshold", sourceId });
      triggers.push({ kind: "stale_inputs", detail: { sourceId, asOf: source.asOf, maxAgeHours: thresholds.sourceMaxAgeHours } });
    }
  }
  for (const source of observation.sources) if (!baselines.has(source.id)) findings.push({ outcome: "inconclusive", reason: "source_not_registered", sourceId: source.id });
  const inputsUsable = !findings.some(finding => finding.sourceId);

  const { labels } = thresholds;
  let labelsUsable = true;
  if (labels.required && observation.labelCount === 0) {
    labelsUsable = false;
    const due = labelsDueAt(thresholds, observation.window.to)!;
    findings.push({ outcome: "labels_absent", reason: due <= now ? "labels_overdue" : "labels_not_due" });
    if (due <= now) triggers.push({ kind: "labels_delayed", detail: { dueAt: due.toISOString() } });
  } else if (labels.required && observation.labelCount < labels.minimum) {
    labelsUsable = false;
    findings.push({ outcome: "insufficient_sample", reason: "labels_below_minimum" });
  }
  const sampleUsable = observation.sampleSize >= thresholds.minimumSample;
  if (!sampleUsable) findings.push({ outcome: "insufficient_sample", reason: "sample_below_minimum" });

  for (const criterion of thresholds.criteria) {
    const needsLabels = NEEDS_LABELS.includes(criterion.dimension);
    if (criterion.dimension !== "loss_limit" && (!inputsUsable || !sampleUsable || needsLabels && !labelsUsable)) continue;
    const metric = observation.metrics.find(row => row.id === criterion.metricId);
    const about = { metricId: criterion.metricId, limit: criterion.limit, operator: criterion.operator, unit: criterion.unit };
    if (!metric || metric.unit !== criterion.unit) {
      findings.push({ outcome: "inconclusive", reason: metric ? "metric_unit_mismatch" : "metric_missing", ...about });
      continue;
    }
    const [low, high] = metric.interval ?? [metric.value, metric.value];
    const [best, worst] = criterion.operator === "at_most" ? [low, high] : [high, low];
    const outside = (value: string) => criterion.operator === "at_most" ? compareDecimal(value, criterion.limit) > 0 : compareDecimal(value, criterion.limit) < 0;
    const observed = { ...about, observed: metric.value, interval: metric.interval };
    if (outside(best)) {
      findings.push({ outcome: "deteriorated", reason: `${criterion.dimension}_breached`, ...observed });
      triggers.push({ kind: criterion.dimension === "loss_limit" ? "loss_limit_breached" : criterion.dimension === "drift" ? "distribution_shift" : "deterioration",
        detail: { dimension: criterion.dimension, ...observed } });
    } else if (outside(worst)) findings.push({ outcome: "inconclusive", reason: "interval_reaches_limit", ...observed });
  }
  const order: Outcome[] = ["deteriorated", "revised_inputs", "stale_inputs", "labels_absent", "insufficient_sample", "inconclusive"];
  const outcome = order.find(candidate => findings.some(finding => finding.outcome === candidate)) ?? "within_thresholds";
  return { outcome, findings, triggers };
}
