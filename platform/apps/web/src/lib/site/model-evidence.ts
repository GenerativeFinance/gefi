/**
 * Register evidence for the public model detail page (#1280 PR 1).
 *
 * Every value shown comes from one of two sources and nothing else:
 * - the model evidence register (#1277), `platform/docs/financial/model-evidence-register.json`, one row per catalogue
 *   model: evidence state, the registered experiment and its attempts, reference studies, registered studies and the
 *   experiment-versus-study disagreements with their recorded direction;
 * - the #1289 evidence-status contract in `@gefi/schemas` (`modelDisplayLabel`, `STATUS_MAPPINGS`), which gives each
 *   machine value its one display label and meaning.
 *
 * Experiment and studies are kept apart, as the register keeps them: each is its own item with its own outcome, and a
 * disagreement is shown as both outcomes with the register's direction, never as one combined status.
 *
 * The register's `registeredStudies[].discovery` states (`results_unread`, `no_results`) and an attempt read without a
 * recorded status have no row in the #1289 contract yet. They are labelled in REGISTER_STUDY_STATES below, on their own
 * axis, and listed on the legend page as such; none maps to an outcome, so none can read as passed or not run.
 */
import register from "../../../../../docs/financial/model-evidence-register.json" with { type: "json" };
import {
  EVIDENCE_OUTCOMES, MODEL_LABEL_OUTCOME, ModelRegisterEntry, modelDisplayLabel, statusMapping,
  type EvidenceOutcome, type ModelDisplayLabel,
} from "@gefi/schemas";
import { z } from "zod";

export const REGISTER_PATH = "platform/docs/financial/model-evidence-register.json";
export const LEGEND_PATH = "/resources/evidence-labels";
const BLOB = "https://github.com/GenerativeFinance/gefi/blob/main/";

/** Versions with a generated model card in `platform/docs/models/cards` (`CARD_VERSIONS` in ci/model-cards.mts). */
export const MODEL_CARD_VERSIONS: readonly string[] = ["startup-1.0.0", "vc-valuation-1.0.0", "runway-1.0.0"];

/**
 * Studies whose results folder in `platform/evaluation/results` is not named for the study id. Each folder's attempt
 * file records the protocol sha256 that the register row holds.
 */
export const STUDY_RESULT_FOLDERS: Readonly<Record<string, string>> = Object.freeze({
  "gfm39-fund-lifecycle-conformance": "gfm39-fund-lifecycle",
  "stat-arb-selection-synthetic-v1-study": "stat-arb-selection-synthetic-v1",
});

/** Reference studies with no `<studyId>-observed.json` file, so no result link is shown. */
export const REFERENCE_STUDIES_WITHOUT_RESULT: readonly string[] = ["vc-portfolio-owner-reference"];

const Outcome = z.enum(EVIDENCE_OUTCOMES as [EvidenceOutcome, ...EvidenceOutcome[]]);
const RegisterRow = z.object({
  slug: z.string(),
  experimentId: z.string(),
  name: z.string(),
  availability: z.object({ catalogue: z.enum(["planned", "implemented"]) }).passthrough(),
  evidenceState: ModelRegisterEntry.shape.evidenceState,
  experiment: z.object({
    protocolVersion: z.string(), protocolSha256: z.string(), registeredAt: z.string().nullable(),
    status: Outcome, attemptStatuses: z.array(Outcome),
    /** Results of earlier protocol versions, which measured an earlier version of the model. */
    earlierVersions: z.array(z.object({ protocolVersion: z.string(), protocolSha256: z.string(), registeredAt: z.string(), modelVersion: z.string(), status: Outcome })).optional(),
  }).passthrough().nullable(),
  referenceStudies: z.array(z.object({ studyId: z.string(), status: Outcome })),
  /** The accountable owner of each exact version (#1278, #2324): null when no current record names one. Not a review or an approval. */
  declaredVersions: z.array(z.object({ version: z.string(), relation: z.string(),
    ownership: z.enum(["assigned", "unassigned", "conflicting", "stale"]), owner: z.string().nullable() }).passthrough()),
  registeredStudies: z.array(z.object({
    studyId: z.string(), experimentId: z.string(), protocolFile: z.string(), protocolSha256: z.string(),
    discovery: z.enum(["attempts_read", "results_unread", "no_results"]),
    outcome: z.object({ attempt: z.string(), kind: z.string(), recordedStatus: Outcome.nullable() }).nullable(),
  })),
  disagreements: z.array(z.object({
    studyId: z.string(), studyExperimentId: z.string(), studyStatus: Outcome, experimentStatus: Outcome, direction: z.string(),
  }).passthrough()),
}).passthrough();
const RegisterFile = z.object({ view: z.literal("model-evidence-register-v1"), models: z.array(RegisterRow) }).passthrough();
export type RegisterRow = z.infer<typeof RegisterRow>;
export type RegisterFile = z.infer<typeof RegisterFile>;

/** The committed register, checked once against the fields this page reads. A shape change fails the build. */
export const MODEL_EVIDENCE_REGISTER: RegisterFile = RegisterFile.parse(register);

/**
 * How a chip is drawn. Every tone has the same size and weight; tones differ in printed text, icon, border style and
 * colour, so no state is told apart by colour alone.
 * - absent: nothing is recorded (no admitted evidence, or a registered study with no results);
 * - unavailable: something is recorded but could not be read here (register row not loaded, results not read).
 */
export type ChipTone = EvidenceOutcome | "absent" | "unavailable";
export const CHIP_TONES: readonly ChipTone[] = [...EVIDENCE_OUTCOMES, "absent", "unavailable"];

export type EvidenceChip = Readonly<{
  /** The display label, verbatim from the #1289 contract (or REGISTER_STUDY_STATES). */
  label: string;
  tone: ChipTone;
  /** Legend anchor for this exact label. */
  href: string;
  /** The date the register records for this item, or that it records none. */
  date: string;
}>;

export type EvidenceItem = Readonly<{
  kind: "experiment" | "reference_study" | "registered_study";
  kindLabel: string;
  id: string;
  chip: EvidenceChip;
  meaning: string;
  /** Further register facts, each printed as recorded (attempt outcomes, protocol, attempt file). */
  facts: readonly string[];
  record: Readonly<{ href: string; label: string }>;
  /** The study's result file, or its attempt file when that records no outcome; null when there is no such file. */
  result: Readonly<{ href: string; label: string }> | null;
}>;

export type EvidencePair = Readonly<{
  studyId: string;
  experiment: EvidenceChip;
  study: EvidenceChip;
  /** The register's own direction value, e.g. `experiment_failed_study_passed`. */
  direction: string;
  sentence: string;
}>;

export type ModelEvidence = Readonly<{
  slug: string;
  experimentId: string | null;
  /** `modelDisplayLabel` over this row: the header chip. */
  headline: EvidenceChip;
  /** The info panel's evidence sentence: label and meaning from the contract. */
  sentence: string;
  items: readonly EvidenceItem[];
  pairs: readonly EvidencePair[];
  /** The generated model card for the row's admitted version, where one exists. */
  card: Readonly<{ href: string; version: string }> | null;
}>;

/** Labels for register study states the #1289 contract does not cover yet (see module comment). */
export const REGISTER_STUDY_STATES = Object.freeze({
  results_unread: { tone: "unavailable", label: "Results not read",
    meaning: "Retained results are named for this registered study, but the register's reader did not read them. No outcome is assumed; this is not \"not run\"." },
  no_results: { tone: "absent", label: "No results recorded",
    meaning: "Nothing in the results folder is named for this registered study." },
  status_not_recorded: { tone: "unavailable", label: "Outcome not recorded",
    meaning: "An attempt file was read, and it records no outcome. No outcome is assumed." },
} as const satisfies Record<string, { tone: ChipTone; label: string; meaning: string }>);
export type RegisterStudyState = keyof typeof REGISTER_STUDY_STATES;

/**
 * Meanings for the two model display labels that have no STATUS_MAPPINGS row. Both restate `modelDisplayLabel`'s own
 * documentation in `evidence-status.ts`; every other label's meaning is the contract row with the same label.
 */
export const MODEL_LABEL_NOTES: Readonly<Partial<Record<ModelDisplayLabel, string>>> = Object.freeze({
  "Evidence not loaded": "The register row could not be read. Nothing is assumed, and the page never says \"Not evaluated\" instead.",
  "Runnable in this project": "Needs an implemented catalogue entry, a passed current experiment and an active activation in the viewer's project. Public pages have no project, so they never show it.",
});

export const anchorFor = (kind: "model" | "row" | "study" | "tone", ...parts: string[]) =>
  [kind, ...parts].join("-").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const legend = (anchor: string) => `${LEGEND_PATH}#${anchor}`;

const outcomeChip = (outcome: EvidenceOutcome, date: string): EvidenceChip =>
  ({ label: statusMapping("outcome", outcome).label, tone: outcome, href: legend(anchorFor("row", "outcome", outcome)), date });

const NO_DATE = "Date not recorded in the register";

/** The minimal #1289 register entry for one row. */
export function registerEntry(row: RegisterRow): ModelRegisterEntry {
  return ModelRegisterEntry.parse({
    catalogueAvailability: row.availability.catalogue,
    evidenceState: row.evidenceState,
    latestExperimentOutcome: row.experiment?.status ?? null,
  });
}

/** The tone of a model display label: "Evidence not loaded" is unavailable; the two labels of a row with nothing admitted are absent. */
export function toneForModelLabel(label: ModelDisplayLabel): ChipTone {
  if (label === "Evidence not loaded") return "unavailable";
  if (label === "Research specification" || label === "No admitted evidence") return "absent";
  return MODEL_LABEL_OUTCOME[label] ?? "passed";
}

function studyChip(study: RegisterRow["registeredStudies"][number]): { chip: EvidenceChip; meaning: string } {
  const state: RegisterStudyState | null = study.discovery !== "attempts_read" ? study.discovery
    : study.outcome?.recordedStatus == null ? "status_not_recorded" : null;
  if (state === null) {
    const status = study.outcome!.recordedStatus!;
    return { chip: outcomeChip(status, NO_DATE), meaning: statusMapping("outcome", status).meaning };
  }
  const { tone, label, meaning } = REGISTER_STUDY_STATES[state];
  return { chip: { label, tone, href: legend(anchorFor("study", state)), date: NO_DATE }, meaning };
}

/** An attempt file that records no outcome is linked as an attempt file, not as a result. */
const resultLink = (studyId: string, file: string, status: EvidenceOutcome | null) =>
  ({ href: `${BLOB}platform/${file}`, label: `${status === null ? "Attempt file" : "Result"} of ${studyId}` });

/** The evidence a model page shows. `source` is the register; null stands for a register that could not be read. */
export function modelEvidenceFor(slug: string, source: RegisterFile | null = MODEL_EVIDENCE_REGISTER): ModelEvidence {
  const row = source?.models.find((m) => m.slug === slug) ?? null;
  const label = modelDisplayLabel(row === null ? null : registerEntry(row));
  const date = row?.experiment ? (row.experiment.registeredAt ? `Protocol registered ${row.experiment.registeredAt}` : NO_DATE) : NO_DATE;
  const headline: EvidenceChip = { label, tone: toneForModelLabel(label), href: legend(anchorFor("model", label)), date };
  if (row === null) {
    return { slug, experimentId: null, headline, sentence: `Recorded evidence: ${label}. ${MODEL_LABEL_NOTES[label]}`, items: [], pairs: [], card: null };
  }
  const state = statusMapping("ci_evidence_state", row.evidenceState);
  const experimentChip = (): EvidenceChip => ({ label: state.label, tone: state.outcome, href: legend(anchorFor("row", "ci_evidence_state", row.evidenceState)), date });

  const items: EvidenceItem[] = [];
  if (row.experiment) {
    const fileOf = (version: string) => `platform/evaluation/gfm_protocols/${version === "v1" ? "" : `${version}.`}${row.experimentId}.json`;
    const file = fileOf(row.experiment.protocolVersion);
    items.push({
      kind: "experiment", kindLabel: "Registered experiment", id: `${row.experimentId} · protocol ${row.experiment.protocolVersion}`,
      chip: experimentChip(), meaning: state.meaning,
      facts: [`Attempts, in order: ${row.experiment.attemptStatuses.map((s) => statusMapping("outcome", s).label).join(", ")}`,
        `Protocol sha256 ${row.experiment.protocolSha256}`],
      record: { href: BLOB + file, label: file },
      result: null,
    });
    for (const earlier of row.experiment.earlierVersions ?? []) {
      items.push({
        kind: "experiment", kindLabel: "Earlier registered experiment", id: `${row.experimentId} · protocol ${earlier.protocolVersion}`,
        chip: outcomeChip(earlier.status, `Protocol registered ${earlier.registeredAt}`), meaning: statusMapping("outcome", earlier.status).meaning,
        facts: [`Measured ${earlier.modelVersion}, an earlier version of this model`, `Protocol sha256 ${earlier.protocolSha256}`],
        record: { href: BLOB + fileOf(earlier.protocolVersion), label: fileOf(earlier.protocolVersion) },
        result: null,
      });
    }
  }
  for (const study of row.referenceStudies) {
    items.push({
      kind: "reference_study", kindLabel: "Reference study", id: study.studyId,
      chip: outcomeChip(study.status, NO_DATE), meaning: statusMapping("outcome", study.status).meaning,
      facts: ["Frozen reference check replayed for the producer; never an experiment."],
      record: { href: BLOB + REGISTER_PATH, label: REGISTER_PATH },
      result: REFERENCE_STUDIES_WITHOUT_RESULT.includes(study.studyId) ? null
        : resultLink(study.studyId, `services/quant-engine/tests/reference_studies/${study.studyId}-observed.json`, study.status),
    });
  }
  for (const study of row.registeredStudies) {
    const file = `platform/evaluation/protocols/${study.protocolFile}`;
    const { chip, meaning } = studyChip(study);
    items.push({
      kind: "registered_study", kindLabel: "Registered study", id: `${study.studyId} · ${study.experimentId}`,
      chip, meaning,
      facts: [study.outcome ? `Attempt file ${study.outcome.attempt} (${study.outcome.kind})` : `Register discovery state ${study.discovery}`,
        `Protocol sha256 ${study.protocolSha256}`],
      record: { href: BLOB + file, label: file },
      result: study.outcome
        ? resultLink(study.studyId, `evaluation/results/${STUDY_RESULT_FOLDERS[study.studyId] ?? study.studyId}/${study.outcome.attempt}`, study.outcome.recordedStatus) : null,
    });
  }

  const pairs = row.disagreements.map((pair): EvidencePair => {
    if (!row.experiment || pair.experimentStatus !== row.experiment.status) throw new Error(`register_pair_experiment_mismatch:${slug}`);
    if (pair.direction !== `experiment_${pair.experimentStatus}_study_${pair.studyStatus}`) throw new Error(`register_pair_direction_unreadable:${slug}`);
    const experiment = experimentChip();
    const study = outcomeChip(pair.studyStatus, NO_DATE);
    return {
      studyId: pair.studyId, experiment, study, direction: pair.direction,
      sentence: `The experiment and a registered study disagree. Experiment ${row.experimentId}: ${experiment.label}. `
        + `Study ${pair.studyId} (${pair.studyExperimentId}): ${study.label}. Neither outcome is changed or ranked.`,
    };
  });

  const carded = row.declaredVersions.find((v) => v.relation === "admitted_version" && MODEL_CARD_VERSIONS.includes(v.version));
  return {
    slug, experimentId: row.experimentId, headline, items, pairs,
    card: carded ? { version: carded.version, href: `${BLOB}platform/docs/models/cards/${carded.version}.md` } : null,
    // The label's own meaning, then (when the label comes from the catalogue entry rather than the evidence state) the
    // evidence state's meaning, so "Research specification" still says what the register admits.
    sentence: [`Recorded evidence: ${label}.`,
      ...(state.label === label ? [] : [statusMapping("catalogue_availability", row.availability.catalogue).meaning]), state.meaning].join(" "),
  };
}
