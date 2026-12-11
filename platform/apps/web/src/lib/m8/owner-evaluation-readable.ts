// #103: plain-language reading of a recorded owner reference study. What a count such as "15 of 15" covers, which
// availability states hold independently, whether two studies can be compared, and which criteria carry values on
// this page versus only a recorded match flag.
import type { ownerEvaluation } from "./owner-evaluation";

export type Study = (typeof ownerEvaluation)["profiles"][number];
export type Observation = Study["observations"][number];
type Labels = Record<string, string>;

const words = (value: string) => value.replaceAll("_", " ");

export function studyReading(study: Study, labels: Labels) {
  const cases = study.observations.length;
  const allMatched = study.observations.filter((item) => Object.values(item.criteria).every((c) => c.matches)).length;
  const criteria = Object.entries(study.metrics).map(([id, metric]) => ({
    id,
    label: labels[id] ?? id,
    unit: metric.unit,
    matched: metric.matched,
    applies: metric.denominator,
    note:
      metric.denominator < cases
        ? `Applies to ${metric.denominator} of ${cases} cases; the others record no value for it.`
        : `Applies to every case.`,
  }));
  return {
    headline:
      `${allMatched} of ${cases} recorded reference cases match the independent hand reference on every criterion ` +
      `that applies to them.`,
    countMeaning:
      `“${allMatched} of ${cases}” counts frozen public synthetic cases in which the engine’s recorded output equals ` +
      `${study.baseline_id} exactly. It is a numerical reference check, not a measured accuracy, return or forecast skill.`,
    covers: [
      `${cases} frozen public synthetic cases, all used as test cases (${study.protocol.excluded.length} excluded).`,
      `${criteria.length} criteria: ${criteria.map((c) => `${c.label} (${c.unit})`).join("; ")}.`,
      `Period basis: ${study.horizon}.`,
      `Inputs: ${study.cost_basis}`,
    ],
    notCovered: [
      `No fitted or held-out experiment: ${study.protocol.splits.train.length} training and ` +
        `${study.protocol.splits.validation.length} validation cases. ${study.design}`,
      `No investment performance: no return, drawdown, risk or benchmark measure was recorded.`,
      `No uncertainty estimate: the check is exact match or mismatch.`,
      `No project data: the cases are public synthetic fixtures, so the result says nothing about a project’s own figures.`,
      `Full model experiment ${words(study.experiment_status)}; proof ${words(study.proof_status)}; privacy ${words(study.privacy_status)}.`,
    ],
    criteria,
  };
}

export type Availability = { id: string; label: string; state: string; tone: "ok" | "wa" | "bad"; detail: string };

// Three independent labels: a published check can pass while the full experiment is pending and project use is blocked.
export function studyAvailability(study: Study): Availability[] {
  const passed = study.status === "passed";
  const experimentDone = study.experiment_status === "passed";
  return [
    {
      id: "reference",
      label: "Published reference check",
      state: passed ? "Passed" : words(study.status),
      tone: passed ? "ok" : "bad",
      detail: "Recorded against public synthetic cases at a pinned source revision.",
    },
    {
      id: "experiment",
      label: "Full experiment",
      state: experimentDone ? "Completed" : `Pending · ${words(study.experiment_status)}`,
      tone: experimentDone ? "ok" : "wa",
      detail: "A fitted, held-out evaluation with uncertainty has not been recorded for this study.",
    },
    {
      id: "project",
      label: "Project capability",
      state: "Blocked",
      tone: "bad",
      detail:
        "No authorized project evidence is connected to this page; a project result needs its own run, attempt and evidence read.",
    },
  ];
}

export type Comparison =
  | { kind: "same" }
  | { kind: "compatible" }
  | { kind: "incompatible"; differences: { field: string; base: string; other: string }[] };

// Compare the recorded method boundaries before treating match counts as comparable.
export function compareStudies(base: Study, other: Study, labels: Labels): Comparison {
  if (base.profile === other.profile) return { kind: "same" };
  const differences: { field: string; base: string; other: string }[] = [];
  if (base.horizon !== other.horizon) differences.push({ field: "Period basis", base: base.horizon, other: other.horizon });
  if (base.baseline_id !== other.baseline_id) differences.push({ field: "Reference baseline", base: base.baseline_id, other: other.baseline_id });
  const cutoffs = (study: Study) => [...new Set(study.observations.map((observation) => observation.information_cutoff))].sort().join(", ");
  const baseCutoffs = cutoffs(base);
  const otherCutoffs = cutoffs(other);
  if (baseCutoffs !== otherCutoffs) differences.push({ field: "Information cutoffs (UTC)", base: baseCutoffs, other: otherCutoffs });
  const ids = [...new Set([...Object.keys(base.metrics), ...Object.keys(other.metrics)])];
  for (const id of ids) {
    const a = base.metrics[id];
    const b = other.metrics[id];
    if (a?.unit === b?.unit) continue;
    differences.push({ field: labels[id] ?? id, base: a ? a.unit : "Not measured", other: b ? b.unit : "Not measured" });
  }
  return differences.length ? { kind: "incompatible", differences } : { kind: "compatible" };
}

// Each criterion of one case, readable before any raw JSON. A criterion recorded without expected/observed values is a
// metadata record only: the page holds the match flag, not the bytes it was computed from.
export function caseReading(observation: Observation, study: Study, labels: Labels) {
  const rows = Object.entries(observation.criteria).map(([id, item]) => {
    const values = item.expected !== undefined || item.actual !== undefined;
    return {
      id,
      label: labels[id] ?? id,
      unit: study.metrics[id]?.unit ?? "Not recorded",
      result: item.matches ? "Matched" : "Mismatch",
      values: values ? "Inspect expected and observed values below" : "Not available on this page",
      blocked: !values,
    };
  });
  const missing = Object.keys(study.metrics).filter((id) => !(id in observation.criteria));
  return {
    rows,
    blocked: rows.filter((row) => row.blocked),
    notApplicable: missing.map((id) => labels[id] ?? id),
    mismatches: rows.filter((row) => row.result === "Mismatch").length,
  };
}
