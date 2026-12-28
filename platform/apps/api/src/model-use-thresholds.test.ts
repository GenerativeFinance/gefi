import { describe, expect, it } from "vitest";
import { compareDecimal, evaluateObservation, Observation, Thresholds } from "./model-use-thresholds.js";

const at = (hour: number) => new Date(Date.UTC(2030, 0, 1, hour)).toISOString();
const sha = "a".repeat(64);
const row = (metricId: string, dimension: string, limit: string, operator = "at_most", unit = "ratio") => ({ metricId, dimension, operator, limit, unit });
const strategy = {
  modelClass: "strategy_backtesting", rationale: "Synthetic", baseline: { id: "hold", statement: "Synthetic baseline" }, sourceMaxAgeHours: 24, minimumSample: 10,
  labels: { required: true, minimum: 5, maxDelayHours: 48 },
  criteria: [row("skill", "performance", "0.1", "at_least"), row("shift", "drift", "0.2"), row("width", "uncertainty", "0.5"), row("loss", "loss_limit", "9007199254740993", "at_most", "usd_minor")],
  notApplicable: [{ dimension: "calibration", reason: "No probabilities" }, { dimension: "override", reason: "No manual orders" }],
};
const seen = (change: object = {}, metrics: Record<string, string | [string, string, string]> = {}) => Observation.parse({
  window: { from: at(0), to: at(10) }, sources: [{ id: "feed", asOf: at(9), baselineSha256: sha }], sampleSize: 10, labelCount: 5,
  metrics: Object.entries({ skill: "0.3", shift: "0.1", width: "0.4", loss: "0", ...metrics }).map(([id, value]) => ({ id, unit: id === "loss" ? "usd_minor" : "ratio",
    value: Array.isArray(value) ? value[1] : value, interval: Array.isArray(value) ? [value[0], value[2]] : null })), ...change });
const run = (observation: Observation, now = at(11)) => {
  const { outcome, triggers, findings } = evaluateObservation(Thresholds.parse(strategy), new Map([["feed", sha]]), observation, new Date(now));
  return { outcome, triggers: triggers.map(trigger => trigger.kind), reasons: findings.map(finding => finding.reason) };
};

describe("model-use thresholds", () => {
  it("requires each class to set its own dimensions or explain an optional one", () => {
    const issue = (change: object) => Thresholds.safeParse({ ...strategy, ...change }).error?.issues.map(entry => entry.message) ?? [];
    expect(issue({})).toEqual([]);
    expect(issue({ notApplicable: [] })).toContain("threshold_dimension_missing");
    expect(issue({ criteria: strategy.criteria.filter(entry => entry.dimension !== "loss_limit") })).toContain("threshold_dimension_mandatory");
    expect(issue({ modelClass: "predictive_evaluation" })).toContain("threshold_dimension_mandatory");
    expect(issue({ labels: { required: false, reason: "none" } })).toContain("threshold_labels_required");
    expect(issue({ criteria: [...strategy.criteria, row("skill", "calibration", "1")] })).toEqual(expect.arrayContaining(["duplicate_threshold_metric", "threshold_both_set_and_waived"]));
  });

  it("compares exact decimals, beyond the integers a double can hold", () => {
    expect([compareDecimal("0.1", "0.10000000000000000001"), compareDecimal("-2", "-1.5"), compareDecimal("9007199254740993", "9007199254740992"), compareDecimal("-0.5", "-0.5")]).toEqual([-1, -1, 1, 0]);
    expect(run(seen({}, { loss: "9007199254740993" }))).toMatchObject({ outcome: "within_thresholds" });
    expect(run(seen({}, { loss: "9007199254740994" }))).toEqual({ outcome: "deteriorated", triggers: ["loss_limit_breached"], reasons: ["loss_limit_breached"] });
  });

  it("names each condition separately and only a demonstrated breach is deterioration", () => {
    expect(run(seen())).toEqual({ outcome: "within_thresholds", triggers: [], reasons: [] });
    expect(run(seen({ labelCount: 0 }))).toEqual({ outcome: "labels_absent", triggers: [], reasons: ["labels_not_due"] });
    expect(run(seen({ labelCount: 0 }), at(58))).toEqual({ outcome: "labels_absent", triggers: ["labels_delayed"], reasons: ["labels_overdue"] });
    expect(run(seen({ labelCount: 4 }))).toEqual({ outcome: "insufficient_sample", triggers: [], reasons: ["labels_below_minimum"] });
    expect(run(seen({ sampleSize: 9 }))).toEqual({ outcome: "insufficient_sample", triggers: [], reasons: ["sample_below_minimum"] });
    expect(run(seen({ window: { from: at(0), to: at(34) } }), at(35))).toEqual({ outcome: "stale_inputs", triggers: ["stale_inputs"], reasons: ["source_older_than_threshold"] });
    expect(run(seen({}, { shift: "0.3" }))).toEqual({ outcome: "deteriorated", triggers: ["distribution_shift"], reasons: ["drift_breached"] });
    expect(run(seen({}, { skill: ["-0.1", "0", "0.05"] }))).toEqual({ outcome: "deteriorated", triggers: ["deterioration"], reasons: ["performance_breached"] });
    // An interval that reaches the limit shows neither health nor deterioration.
    expect(run(seen({}, { skill: ["-0.1", "0", "0.2"] }))).toEqual({ outcome: "inconclusive", triggers: [], reasons: ["interval_reaches_limit"] });
  });

  it("does not read deterioration into metrics whose inputs, sample or labels are unusable, except a realized loss", () => {
    const bad = { skill: "-1", shift: "9" };
    expect(run(seen({ sampleSize: 1 }, bad)).triggers).toEqual([]);
    expect(run(seen({ sources: [{ id: "feed", asOf: at(9), baselineSha256: "b".repeat(64) }] }, bad))).toEqual({ outcome: "revised_inputs", triggers: ["revised_feed"], reasons: ["baseline_period_revised"] });
    // A shift is visible before the labels are.
    expect(run(seen({ labelCount: 0 }, bad))).toEqual({ outcome: "deteriorated", triggers: ["distribution_shift"], reasons: ["labels_not_due", "drift_breached"] });
    expect(run(seen({ sampleSize: 1, labelCount: 0 }, { loss: "9999999999999999" })).triggers).toEqual(["loss_limit_breached"]);
    expect(run(seen({ sources: [{ id: "another", asOf: at(9), baselineSha256: sha }] }))).toMatchObject({ outcome: "inconclusive", reasons: ["source_not_observed", "source_not_registered"] });
  });
});
