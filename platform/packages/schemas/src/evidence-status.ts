/**
 * One evidence-status contract (#1289).
 *
 * The machine outcome set is the repository's existing five values, `not_run | blocked | failed |
 * passed | inconclusive` (`domain/common.ts` `Status`), re-exported here unchanged. This module adds no
 * machine status value. It maps every value of the seven vocabularies below onto exactly one outcome,
 * one display label and a one-line meaning, and derives a model display label from a typed register
 * entry. Display labels are derived text; nothing stores them.
 *
 * Outcome of a mapped value = the strongest evidence outcome that value alone can support. A value that
 * describes availability, lifecycle or a check's existence supports no result, so it maps to `not_run`
 * (or `blocked` where the value says something prevents use). Each row also names its `axis`, so
 * lifecycle, availability, activation, capability, gate and evidence states stay distinguishable even
 * where they share an outcome. A `passed` label always names where the evidence came from.
 *
 * Research labels (R1 R&D and engineering strategy, non-negotiable principles; section 15.3) against
 * this contract. They are display vocabulary only:
 *
 * | Research label            | Contract                                                                 |
 * |---------------------------|--------------------------------------------------------------------------|
 * | Live production result    | Unreachable today. No vocabulary value, outcome or label maps to it, and |
 * |                           | MODEL_DISPLAY_LABELS cannot express it (no production release stage).    |
 * | Verified historical run   | Not reachable from these vocabularies: no admitted record is a verified  |
 * |                           | historical run. A future record type must add its own mapped value.      |
 * | Synthetic fixture         | ci_evidence_state `experiment_<outcome>` (registered experiments on      |
 * |                           | public synthetic populations): "Synthetic experiment passed", etc.        |
 * | Local demo                | public_availability `run` / `sample` (browser-local calculation or       |
 * |                           | fixture): outcome `not_run`; availability, not evidence.                 |
 * | Research specification    | catalogue_availability `planned`, public_availability `spec`,            |
 * |                           | model label "Research specification": outcome `not_run`.                 |
 * | Unavailable               | public_availability `down`, gate `blocked`, activation `revoked` or      |
 * |                           | `blocked`: outcome `blocked`; capability `unknown`: `inconclusive`.      |
 *
 * Sources (read by `evidence-status.test.ts`, which fails when any gains an unmapped value):
 * - outcome:                `packages/schemas/src/domain/common.ts` `Status`
 * - capability_state:       `apps/web/src/lib/m8/run-evidence-states.ts` `CAPABILITY_STATES`
 * - public_availability:    `apps/web/src/lib/site/inventory.ts` `Availability` / `AVAILABILITY_LABEL`
 * - catalogue_availability: `packages/schemas/src/domain/models.ts` `ModelDefinition.availability`
 * - activation_status:      `apps/api/src/model-activations.ts` `versionActivations` status
 * - ci_evidence_state:      `ci/experiment-coverage.mts` `evidenceState`
 * - gate_status:            `ci/gates.json` `status`; an `implemented` gate's label shows its `scope`
 *
 * The model display ladder (`modelDisplayLabel`) is proposed and awaits #1255 part 1 (answer due
 * 24 December 2026). See MODEL_LABEL_DECISION; it is not recorded as answered or as a default.
 */
import { z } from "zod";
import { Status } from "./domain/common";

/** The outcome set, unchanged from `domain/common.ts`. */
export const EvidenceOutcome = Status;
export type EvidenceOutcome = z.infer<typeof Status>;
export const EVIDENCE_OUTCOMES = Status.options;

export const STATUS_VOCABULARIES = [
  "outcome",
  "capability_state",
  "public_availability",
  "catalogue_availability",
  "activation_status",
  "ci_evidence_state",
  "gate_status",
] as const;
export type StatusVocabulary = (typeof STATUS_VOCABULARIES)[number];

/** What a value describes. Values on different axes are never merged into one badge. */
export type StatusAxis = "evidence" | "capability" | "availability" | "lifecycle" | "activation" | "gate";

export type StatusMapping = Readonly<{
  vocabulary: StatusVocabulary;
  value: string;
  axis: StatusAxis;
  outcome: EvidenceOutcome;
  label: string;
  meaning: string;
}>;

const row = (vocabulary: StatusVocabulary, value: string, axis: StatusAxis, outcome: EvidenceOutcome, label: string, meaning: string): StatusMapping =>
  Object.freeze({ vocabulary, value, axis, outcome, label, meaning });

/** One row per source value. `gate_status` `implemented` is a template: see gateStatusLabel. */
export const STATUS_MAPPINGS: readonly StatusMapping[] = Object.freeze([
  row("outcome", "not_run", "evidence", "not_run", "Not run", "No attempt of this check is recorded."),
  row("outcome", "blocked", "evidence", "blocked", "Blocked", "An attempt could not proceed; the record names why."),
  row("outcome", "failed", "evidence", "failed", "Failed", "An attempt ran and did not meet its criterion."),
  row("outcome", "passed", "evidence", "passed", "Passed in a recorded evidence check", "A stored evidence record for this axis meets its criterion."),
  row("outcome", "inconclusive", "evidence", "inconclusive", "Inconclusive", "An attempt ran and its criterion could not be decided."),

  row("capability_state", "supported", "capability", "passed", "Supported by this run's recorded artifact", "A recorded artifact for this run backs the mechanism, and the page can check what it covers."),
  row("capability_state", "unsupported", "capability", "not_run", "Unsupported", "No path exists for this run; nothing is called."),
  row("capability_state", "planned", "capability", "not_run", "Planned", "Tracked in a named issue; no result exists for this run."),
  row("capability_state", "not_integrated", "capability", "not_run", "Not integrated", "The mechanism exists elsewhere but is not part of this run."),
  row("capability_state", "unknown", "capability", "inconclusive", "Not recorded", "The record does not say, so nothing is assumed."),

  row("public_availability", "run", "availability", "not_run", "Runs in this browser", "A local calculation can be run on the page; availability is not evidence."),
  row("public_availability", "sample", "availability", "not_run", "Sample result shown", "A recorded fixture is shown; nothing runs."),
  row("public_availability", "spec", "availability", "not_run", "Research specification", "A written specification only; nothing runs."),
  row("public_availability", "down", "availability", "blocked", "Temporarily unavailable", "A page that normally runs cannot be used now; the reason is shown."),

  row("catalogue_availability", "planned", "lifecycle", "not_run", "Research specification", "The catalogue lists the model as planned; no executable version is accepted."),
  row("catalogue_availability", "implemented", "lifecycle", "not_run", "Implemented, needs project activation", "Code exists for the model; a project may use it only after an activation is recorded."),

  row("activation_status", "active", "activation", "passed", "Activation check passed in this project", "The project's activation was re-evaluated against its recorded evidence and still holds."),
  row("activation_status", "revoked", "activation", "blocked", "Activation revoked", "The project's activation was revoked; the model cannot run there."),
  row("activation_status", "blocked", "activation", "blocked", "Activation blocked", "Re-evaluation failed or the evidence changed; the model cannot run there."),

  row("ci_evidence_state", "experiment_not_run", "evidence", "not_run", "Experiment not run", "An experiment result is admitted, and its current attempt records not_run."),
  row("ci_evidence_state", "experiment_blocked", "evidence", "blocked", "Experiment blocked", "The current admitted experiment attempt was blocked; the record names why."),
  row("ci_evidence_state", "experiment_failed", "evidence", "failed", "Experiment failed", "The current admitted experiment attempt did not meet its registered criterion."),
  row("ci_evidence_state", "experiment_passed", "evidence", "passed", "Synthetic experiment passed", "The current admitted attempt met its registered criterion on a public synthetic population."),
  row("ci_evidence_state", "experiment_inconclusive", "evidence", "inconclusive", "Experiment inconclusive", "The current admitted experiment attempt could not decide its criterion."),
  row("ci_evidence_state", "reference_studies_only", "evidence", "not_run", "Reference studies only", "Reference studies are admitted; no experiment result is. Each study shows its own outcome."),
  row("ci_evidence_state", "no_admitted_evidence", "evidence", "not_run", "No admitted evidence", "Nothing is admitted for the model; a module or protocol alone does not change this."),

  row("gate_status", "implemented", "gate", "not_run", "Check implemented", "gates.json records that a check exists for this scope; its result is the CI run's, not this file's."),
  row("gate_status", "blocked", "gate", "blocked", "Release gate blocked", "gates.json records what release still requires."),
]);

export function statusMapping(vocabulary: StatusVocabulary, value: string): StatusMapping {
  const found = STATUS_MAPPINGS.find((m) => m.vocabulary === vocabulary && m.value === value);
  if (!found) throw new Error(`unmapped ${vocabulary} value: ${value}`);
  return found;
}

/** A gates.json entry's label: an implemented gate shows its scope, so "implemented" never reads as a pass. */
export function gateStatusLabel(gate: Readonly<{ status: string; scope?: string }>): string {
  const base = statusMapping("gate_status", gate.status).label;
  if (gate.status !== "implemented") return base;
  if (!gate.scope) throw new Error("an implemented gate must state its scope");
  return `${base} · ${gate.scope}`;
}

/* ------------------------------------------------------------------------------------------------ */
/* Model display label                                                                              */
/* ------------------------------------------------------------------------------------------------ */

export const CI_EVIDENCE_STATES = STATUS_MAPPINGS.filter((m) => m.vocabulary === "ci_evidence_state").map((m) => m.value) as readonly CiEvidenceState[];
export type CiEvidenceState = `experiment_${EvidenceOutcome}` | "reference_studies_only" | "no_admitted_evidence";

/**
 * The minimal register entry the label is derived from. A row of the merged model evidence register
 * (#1277, `docs/financial/model-evidence-register.json`) nests the same facts under other names;
 * `registerEntryFromRow` is the one projection from it. Project activation is a separate input: it is
 * per project, not per register row.
 */
export const ModelRegisterEntry = z.object({
  /** `domain/models.ts` catalogue availability. */
  catalogueAvailability: z.enum(["planned", "implemented"]),
  /** `ci/experiment-coverage.mts` evidenceState. */
  evidenceState: z.enum(["experiment_not_run", "experiment_blocked", "experiment_failed", "experiment_passed", "experiment_inconclusive", "reference_studies_only", "no_admitted_evidence"]),
  /** Outcome of the current experiment attempt, or null when no experiment result is admitted. */
  latestExperimentOutcome: Status.nullable(),
}).strict().superRefine((entry, ctx) => {
  const expected = entry.evidenceState.startsWith("experiment_") ? entry.evidenceState.slice("experiment_".length) : null;
  if (entry.latestExperimentOutcome !== expected) {
    ctx.addIssue({ code: "custom", message: `latestExperimentOutcome ${entry.latestExperimentOutcome} disagrees with evidenceState ${entry.evidenceState}` });
  }
});
export type ModelRegisterEntry = z.infer<typeof ModelRegisterEntry>;

/** The fields of a `model-evidence-register-v1` row that the label reads. Its other fields are ignored here. */
const EvidenceRegisterRow = z.object({
  availability: z.object({ catalogue: z.string() }),
  evidenceState: z.string(),
  experiment: z.object({ status: z.string() }).nullable(),
});

/**
 * Project one register row onto the entry. Throws when a value is unmapped, when a field the label needs
 * is absent, or when the experiment's status disagrees with the row's evidenceState.
 */
export function registerEntryFromRow(row: unknown): ModelRegisterEntry {
  const { availability, evidenceState, experiment } = EvidenceRegisterRow.parse(row);
  return ModelRegisterEntry.parse({ catalogueAvailability: availability.catalogue, evidenceState, latestExperimentOutcome: experiment?.status ?? null });
}

export type ProjectActivationStatus = "active" | "revoked" | "blocked";

/** The closed list of model display labels. None says available, GA, Beta or production. */
export const MODEL_DISPLAY_LABELS = [
  "Evidence not loaded",
  "Research specification",
  "No admitted evidence",
  "Reference studies only",
  "Experiment not run",
  "Experiment blocked",
  "Experiment inconclusive",
  "Experiment failed",
  "Synthetic experiment passed",
  "Runnable in this project",
] as const;
export type ModelDisplayLabel = (typeof MODEL_DISPLAY_LABELS)[number];

/**
 * #1255 part 1 approves the ladder. No answer is recorded and its default is not applicable before
 * 24 December 2026 (it is from that day on, once #1250 has the dated entry), so the state is neither "answered" nor "default applied, not decided".
 */
export const MODEL_LABEL_DECISION = Object.freeze({
  issue: 1255,
  part: 1,
  state: "awaiting answer" as "answered" | "default applied, not decided" | "awaiting answer",
  due: "2026-12-24",
  reference: null as string | null,
});

/**
 * Derive one model display label. `entry` null means the register row could not be read ("Evidence not
 * loaded", never "Not evaluated"). Evidence decides the label; "Runnable in this project" additionally
 * needs an implemented catalogue entry, a passed current experiment and an active project activation.
 * A revoked or blocked activation never hides the evidence label; it is shown on its own axis.
 */
export function modelDisplayLabel(entry: ModelRegisterEntry | null, activation: ProjectActivationStatus | null = null): ModelDisplayLabel {
  if (entry === null) return "Evidence not loaded";
  const parsed = ModelRegisterEntry.parse(entry);
  switch (parsed.evidenceState) {
    case "experiment_passed":
      return parsed.catalogueAvailability === "implemented" && activation === "active" ? "Runnable in this project" : "Synthetic experiment passed";
    case "experiment_failed":
      return "Experiment failed";
    case "experiment_inconclusive":
      return "Experiment inconclusive";
    case "experiment_blocked":
      return "Experiment blocked";
    case "experiment_not_run":
      return "Experiment not run";
    case "reference_studies_only":
      return "Reference studies only";
    case "no_admitted_evidence":
      return parsed.catalogueAvailability === "planned" ? "Research specification" : "No admitted evidence";
  }
}

/**
 * The outcome a model display label stands for (for chips that pair a label with an outcome). null: the
 * label is not an evidence outcome. "Runnable in this project" is a run-eligibility statement on the
 * activation axis; the page still shows the experiment's own label ("Synthetic experiment passed") beside it.
 */
export const MODEL_LABEL_OUTCOME: Readonly<Record<ModelDisplayLabel, EvidenceOutcome | null>> = Object.freeze({
  "Evidence not loaded": null,
  "Research specification": "not_run",
  "No admitted evidence": "not_run",
  "Reference studies only": "not_run",
  "Experiment not run": "not_run",
  "Experiment blocked": "blocked",
  "Experiment inconclusive": "inconclusive",
  "Experiment failed": "failed",
  "Synthetic experiment passed": "passed",
  "Runnable in this project": null,
});
