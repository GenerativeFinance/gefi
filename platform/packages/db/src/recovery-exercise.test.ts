import { describe, expect, it } from "vitest";
import { recoveryExerciseRecord, type RecoveryExerciseInput } from "./recovery-exercise";

// Synthetic timestamps and digests only; no exercise has run.
const digest = (c: string) => `sha256:${c.repeat(64)}`;
const base: RecoveryExerciseInput = {
  exerciseId: "synthetic-exercise", environment: "staging", sourceRevision: "0".repeat(40),
  deployedImages: { api: digest("a"), quant: digest("b"), verifier: digest("c") },
  recoveredImages: { api: digest("a"), quant: digest("b"), verifier: digest("c") },
  backup: { id: "synthetic-backup", takenAt: "2026-12-14T09:50:00Z" },
  startedAt: "2026-12-14T09:00:00Z", incidentDeclaredAt: "2026-12-14T10:00:00Z",
  newestRestoredMarkerAt: "2026-12-14T09:50:00Z", apiReadyAt: "2026-12-14T11:30:00Z",
  restoreCheck: { checkedAt: "2026-12-14T11:40:00Z", status: "passed" }, endedAt: "2026-12-14T12:00:00Z",
  targets: { rpoSeconds: 15 * 60, rtoSeconds: 4 * 3600, source: "#1281 planning hypothesis" },
};

describe("recovery exercise record", () => {
  it("measures RPO from the newest restored marker and RTO to ready-with-check-passed", () => {
    const record = recoveryExerciseRecord(base);
    expect(record).toMatchObject({ result: "passed", causes: [], measured: { rpoSeconds: 600, rtoSeconds: 6000 } });
  });
  it("fails on a missed target and keeps the measured value", () => {
    expect(recoveryExerciseRecord({ ...base, newestRestoredMarkerAt: "2026-12-14T09:40:00Z" }))
      .toMatchObject({ result: "failed", causes: ["rpo_missed:1200s>900s"], measured: { rpoSeconds: 1200 } });
    expect(recoveryExerciseRecord({ ...base, restoreCheck: { checkedAt: "2026-12-14T14:01:00Z", status: "passed" }, endedAt: "2026-12-14T15:00:00Z" }))
      .toMatchObject({ result: "failed", causes: ["rto_missed:14460s>14400s"] });
  });
  it("fails when the recovered environment does not run the deployed images", () => {
    const record = recoveryExerciseRecord({ ...base, recoveredImages: { api: digest("a"), quant: digest("d"), verifier: digest("c"), extra: digest("e") } });
    expect(record).toMatchObject({ result: "failed", causes: ["image_mismatch:quant", "image_not_deployed:extra"] });
  });
  it("fails without restored markers, readiness or a restore check", () => {
    expect(recoveryExerciseRecord({ ...base, newestRestoredMarkerAt: null, apiReadyAt: null, restoreCheck: null }))
      .toMatchObject({ result: "failed", causes: ["no_marker_restored", "api_not_ready", "restore_check_not_run"],
        measured: { rpoSeconds: null, rtoSeconds: null } });
  });
  it("is inconclusive, not passed, while the restore check is blocked", () => {
    expect(recoveryExerciseRecord({ ...base, restoreCheck: { checkedAt: "2026-12-14T11:40:00Z", status: "blocked" } }))
      .toMatchObject({ result: "inconclusive", causes: ["restore_check_blocked"] });
    expect(recoveryExerciseRecord({ ...base, restoreCheck: { checkedAt: "2026-12-14T11:40:00Z", status: "failed" } }))
      .toMatchObject({ result: "failed", causes: ["restore_check_failed"] });
  });
  it("refuses impossible timelines and invalid targets", () => {
    expect(() => recoveryExerciseRecord({ ...base, incidentDeclaredAt: "2026-12-14T08:00:00Z" })).toThrow("recovery_exercise_times_out_of_order");
    expect(() => recoveryExerciseRecord({ ...base, startedAt: "yesterday" })).toThrow("recovery_exercise_time_invalid:startedAt");
    expect(() => recoveryExerciseRecord({ ...base, targets: { ...base.targets, rpoSeconds: 0 } })).toThrow("recovery_exercise_targets_invalid");
    expect(recoveryExerciseRecord({ ...base, newestRestoredMarkerAt: "2026-12-14T10:05:00Z" }).causes).toContain("marker_after_incident");
  });
});
