/**
 * What was measured for one model: the recorded error of its results, what a recorded strategy or hedge replay gave, and
 * the time of one calculation. Also what the records say about its tests, its versions and its owner.
 *
 * Every figure comes from a file in `model-measures/`, written by `scripts/build-model-measures.mjs` from committed
 * records. A value is a text with the digits of its record, and names its source file, that file's sha256 and the place
 * inside it. Outcomes, versions and test lists are read from the evidence register (`model-evidence.ts`) when the page is
 * built. They are never copied here. A study that the register has not read shows the outcome that its own result file
 * records, and leaves that list as soon as the register reads it. What the register does not keep comes from the files
 * themselves: the other attempts at a study, and the test files of a model that the register does not list.
 *
 * Server only: the register is a large file. A page passes on the parts it shows.
 */
import { EVIDENCE_OUTCOMES, statusMapping, type EvidenceOutcome } from "@gefi/schemas";
import { z } from "zod";
import { findEntry } from "./inventory.ts";
import { MODEL_EVIDENCE_REGISTER, modelEvidenceFor, type EvidencePair, type RegisterFile, type RegisterRow } from "./model-evidence.ts";
import { MEASURE_FILES, OWNER_ROLES, RECORDED_REASONS, TEST_DATES } from "./model-measures/index.ts";

export const MEASURES_SCHEMA = "gefi.web.model-measures.v1";
export const MEASURE_KINDS = ["accuracy", "portfolio", "speed"] as const;
export type MeasureKind = (typeof MEASURE_KINDS)[number];

/* ---------- fixed sentences ---------- */

/** The data label of a figure whose record says that its data is made up. */
export const MADE_UP_DATA = "Made-up (synthetic) data";
/** The data label of a figure whose record says nothing about where its data comes from. */
export const ORIGIN_NOT_STATED = "The record does not state the origin of its data";
/** Printed with every portfolio result whose record says that its prices are made up. */
export const MADE_UP_PRICES = "Made-up prices. Not real market history and not a forecast.";
/** What the word "passed" means. Print it next to the outcomes. */
export const PASSED_MEANS = "Passed means that the recorded checks agreed on small made-up cases. It does not mean that the model is right about real data or ready to use.";
/** The same sentence for passed tests with these data labels. It says "made-up" only of cases that a record calls made up. */
export function passedMeans(labels: readonly string[]): string {
  if (!labels.includes(ORIGIN_NOT_STATED)) return PASSED_MEANS;
  return PASSED_MEANS.replace("small made-up cases.", labels.includes(MADE_UP_DATA) ? "small cases. Some are made up, and for others the record does not state the origin." : "small cases whose origin the record does not state.");
}
export const NO_RANGE = "No range is recorded for these figures.";
/** Printed with every time. */
export const NOT_A_SERVICE_TIME = "This is the time of one calculation on one computer. It is not the speed of a hosted service.";
export const NONE_RECORDED = "None recorded";
export const NOT_A_ZERO = "This is not a measured zero. The records hold nothing to count.";
export const ABSENT_MEASURE: Readonly<Record<MeasureKind, string>> = Object.freeze({
  accuracy: "No accuracy test is recorded for this model, so no figure is shown.",
  portfolio: "No portfolio test is recorded.",
  speed: "The time for one calculation has not been measured for this model.",
});
export const NO_TEST = "No test with a recorded outcome exists for this model.";
/** GeFi keeps the pages of the 92 models. This is a fact about the pages; the evidence register has its own entry for an owner. */
export const MAINTAINER = "Maintainer: GeFi.";
export const MAINTAINER_MEANS = "GeFi keeps this page and its record. No person is named, and this is no approval of the model.";
export const NO_REGISTER_OWNER = "The evidence register assigns no owner.";
export const REGISTER_OWNER_UNREAD = "The evidence register could not be read, so this page cannot say whether it assigns an owner.";
export const NO_CONTRIBUTORS = "No contributor is named. There are no ratings, and none are collected.";

/* ---------- the shape of a measure file ---------- */

/** A committed file, by its path in the repository. */
export type MeasureSource = Readonly<{ path: string; sha256: string }>;
/** A recorded text or value, word for word. `source` counts from 0 in the `sources` of the same file. */
export type Statement = Readonly<{ text: string; source: number; place: string }>;
/** A recorded text or value with a plain label in front of it. */
export type Fact = Statement & Readonly<{ label: string }>;
/** A part that the records either hold or do not hold. `text` is a plain sentence. `facts` are the recorded words behind it, at least one. */
export type Part =
  | Readonly<{ state: "recorded"; text: string | null; facts: readonly Fact[] }>
  | Readonly<{ state: "absent"; sentence: string }>;
/** A unit in plain words and the recorded texts that state it. An empty list means that only the field name shows it. */
export type MeasureUnit = Readonly<{ label: string; stated: readonly Statement[] }>;

/**
 * `model`: the model's own figure. `baseline`: the same figure for the method that the test plan compares it with.
 * `other`: the same figure for one more method in the same test. `difference`: the recorded difference between model and
 * baseline; its label says which one is taken from which. `ratio`: the model's figure divided by the baseline's.
 * `limit`: a limit that the test plan set before the run. `detail`: any other recorded figure of the same row.
 */
export const FIGURE_ROLES = ["model", "baseline", "other", "difference", "ratio", "limit", "detail"] as const;
export type FigureRole = (typeof FIGURE_ROLES)[number];
export type Figure = Readonly<{
  role: FigureRole;
  label: string;
  /** The recorded digits: a decimal ("0.10") or an exact fraction ("31/32"). Null when the record holds no value; `missing` then says why. */
  value: string | null;
  unit: string;
  /** The recorded range around the value, with the place that holds both ends. */
  range: Readonly<{ low: string; high: string; place: string }> | null;
  source: number;
  place: string;
  missing: string | null;
}>;
export type MeasureRow = Readonly<{
  label: string;
  figures: readonly Figure[];
  /** Recorded facts about this row alone, such as the number of loans, the dates or the size of a timed calculation. */
  about: readonly Fact[];
  /** The outcome that the file records for this row's own rule, or null when it records none for the row. */
  outcome: Statement | null;
  note: string | null;
}>;
export type MeasureTest = Readonly<{
  /** The id of the registered study, the experiment or the test file. Measures with one id come from one test. */
  id: string;
  name: string;
  /** The version of the registered experiment's plan ("v1"), or null when the test is not that experiment. */
  protocol: string | null;
  /** The outcome that the file records for the whole test, word for word, or null when it records none. */
  outcome: Statement | null;
  /** Outcomes of other attempts at the same test, and recorded words about them. */
  otherAttempts: readonly Fact[];
  /** One plain sentence on what the outcome says about these figures. Required unless the outcome is "passed". */
  note: string | null;
}>;
type MeasureBase = Readonly<{
  id: string;
  title: string;
  /** One plain sentence on what the figure means. */
  meaning: string;
  /** Which side is better. `side` is null when neither the record nor the usual definition settles it. */
  better: Readonly<{ side: "lower" | "higher" | "nearer" | null; because: string }>;
  test: MeasureTest;
  data: Readonly<{ label: string; stated: Statement | null }>;
  units: readonly MeasureUnit[];
  rows: readonly MeasureRow[];
  /** What the model is compared with. For a portfolio measure this is the benchmark. */
  baseline: Part;
  /** What was counted, and how many. */
  sample: Part;
  /** Which range the figures carry and how it was made, or the sentence that none is recorded. */
  range: Part;
  /** The day of the test as its files record it. */
  tested: Part;
  /** Plain sentences a reader needs beside the figures. */
  notes: readonly string[];
  /** Limits in the words of the record. */
  limits: readonly Statement[];
  /** Things that the record lists as not measured, in its own words. Each is a name, such as "network or venue latency", and not a sentence. */
  notMeasured: readonly Statement[];
}>;
export type AccuracyMeasure = MeasureBase & Readonly<{ kind: "accuracy" }>;
export type PortfolioMeasure = MeasureBase & Readonly<{
  kind: "portfolio";
  costs: Part;
  /** The dates or bars that the replay covers. */
  period: Part;
  /** `MADE_UP_PRICES` when the record says that the data is made up, otherwise null. */
  notice: string | null;
}>;
/**
 * `benchmark`: a run made to take the time. `example`: one small worked example that was timed while it was checked.
 * `document`: a time published in the experiment document.
 */
export type SpeedBasis = "benchmark" | "example" | "document";
export type SpeedMeasure = MeasureBase & Readonly<{
  kind: "speed";
  basis: SpeedBasis;
  /** What the clock covered, in plain words and in the words of the record or of the code that took the time. */
  covers: Readonly<{ text: string; stated: Statement }>;
  machine: Part;
  runs: Part;
}>;
export type Measure = AccuracyMeasure | PortfolioMeasure | SpeedMeasure;

/** A study whose results the register keeps as unread, with the outcome that its own files record. */
export type UnreadStudy = Readonly<{
  id: string;
  name: string;
  outcome: EvidenceOutcome | null;
  /** Why no outcome is given, or null when there is one. */
  reason: string | null;
  /** Every outcome read, with its file. Development runs and files of another plan do not decide the study's outcome. */
  read: readonly (Statement & Readonly<{ use: "result" | "development" | "other_plan" }>)[];
  /** How many JSON files of the study were read, with or without an outcome. */
  filesRead: number;
}>;
/** An attempt at a registered study whose outcome the register does not keep, with the outcome in its own file. */
export type OtherAttempt = Statement & Readonly<{
  study: string;
  /** True for a trial run during development, false for an earlier attempt at the test itself. */
  trial: boolean;
}>;
/** A test file that names this model and no other, and that the register does not list for it. */
export type TestFile = Readonly<{
  id: string;
  /** A plain name, a plain sentence on the outcome and the recorded words behind it. Null together, and never null when the outcome is not "passed". */
  name: string | null;
  note: string | null;
  stated: Statement | null;
  /** The outcome that the file records, word for word, and its place. Null together when it records none. */
  text: string | null;
  place: string | null;
  source: number;
}>;
/** Why a registered test did not pass, for a test that no measure uses. The outcome itself stands in the evidence register or in `unread`. */
export type ExplainedTest = Readonly<{ id: string; name: string; note: string; stated: Statement }>;
/** One file of `model-measures/`. A model has one when any of its lists holds something, so a file may hold tests alone. */
export type ModelMeasures = Readonly<{
  schema: typeof MEASURES_SCHEMA;
  model: string;
  slug: string;
  sources: readonly MeasureSource[];
  measures: readonly Measure[];
  unread: readonly UnreadStudy[];
  attempts: readonly OtherAttempt[];
  testFiles: readonly TestFile[];
  explained: readonly ExplainedTest[];
  /** Figures that a committed record holds and this page leaves out, each with the reason. */
  leftOut: readonly string[];
}>;

const Text = z.string().trim().min(1);
const Index = z.int().min(0);
const Outcome = z.enum(EVIDENCE_OUTCOMES as [EvidenceOutcome, ...EvidenceOutcome[]]);
const Quoted = { text: Text, source: Index, place: Text };
const StatementShape = z.strictObject(Quoted);
const FactShape = z.strictObject({ label: Text, ...Quoted });
const PartShape = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("recorded"), text: Text.nullable(), facts: z.array(FactShape).min(1) }),
  z.strictObject({ state: z.literal("absent"), sentence: Text }),
]);
const Base = {
  id: Text, title: Text, meaning: Text,
  better: z.strictObject({ side: z.enum(["lower", "higher", "nearer"]).nullable(), because: Text }),
  test: z.strictObject({
    id: Text, name: Text, protocol: Text.nullable(), outcome: StatementShape.nullable(), otherAttempts: z.array(FactShape), note: Text.nullable(),
  }),
  data: z.strictObject({ label: z.enum([MADE_UP_DATA, ORIGIN_NOT_STATED]), stated: StatementShape.nullable() }),
  units: z.array(z.strictObject({ label: Text, stated: z.array(StatementShape) })).min(1),
  rows: z.array(z.strictObject({
    label: Text,
    figures: z.array(z.strictObject({
      role: z.enum(FIGURE_ROLES), label: Text, value: Text.nullable(), unit: Text,
      range: z.strictObject({ low: Text, high: Text, place: Text }).nullable(), source: Index, place: Text, missing: Text.nullable(),
    })).min(1),
    about: z.array(FactShape), outcome: StatementShape.nullable(), note: Text.nullable(),
  })).min(1),
  baseline: PartShape, sample: PartShape, range: PartShape, tested: PartShape,
  notes: z.array(Text), limits: z.array(StatementShape), notMeasured: z.array(StatementShape),
};
const MeasureShape = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("accuracy"), ...Base }),
  z.strictObject({ kind: z.literal("portfolio"), ...Base, costs: PartShape, period: PartShape, notice: z.literal(MADE_UP_PRICES).nullable() }),
  z.strictObject({
    kind: z.literal("speed"), ...Base, basis: z.enum(["benchmark", "example", "document"]),
    covers: z.strictObject({ text: Text, stated: StatementShape }), machine: PartShape, runs: PartShape,
  }),
]);
const FileShape: z.ZodType<ModelMeasures> = z.strictObject({
  schema: z.literal(MEASURES_SCHEMA), model: z.string().regex(/^GF-M\d{2}$/), slug: Text,
  sources: z.array(z.strictObject({ path: Text, sha256: z.string().regex(/^[a-f0-9]{64}$/) })).min(1),
  measures: z.array(MeasureShape),
  unread: z.array(z.strictObject({
    id: Text, name: Text, outcome: Outcome.nullable(), reason: Text.nullable(),
    read: z.array(z.strictObject({ ...Quoted, use: z.enum(["result", "development", "other_plan"]) })), filesRead: Index,
  })),
  attempts: z.array(z.strictObject({ study: Text, trial: z.boolean(), ...Quoted })),
  testFiles: z.array(z.strictObject({
    id: Text, name: Text.nullable(), text: Outcome.nullable(), source: Index, place: Text.nullable(), note: Text.nullable(), stated: StatementShape.nullable(),
  })),
  explained: z.array(z.strictObject({ id: Text, name: Text, note: Text, stated: StatementShape })),
  leftOut: z.array(Text),
});

/* ---------- rules that a shape cannot state ---------- */

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d{1,4})?(?:\/[1-9]\d*)?$/;
/** True for a recorded decimal or an exact fraction. */
export const isRecordedNumber = (text: string): boolean => NUMBER.test(text);

/** The recorded word as one of the platform's outcome words, or null. */
export const outcomeWord = (text: string | null | undefined): EvidenceOutcome | null =>
  EVIDENCE_OUTCOMES.find((outcome) => outcome === text) ?? null;

/** The units of a time, in the words the figures use. */
export const TIME_UNITS: readonly string[] = ["seconds", "thousandths of a second", "billionths of a second"];

/**
 * The only recorded places that hold the time of one calculation, each confirmed from the code or the record that took
 * the time. A field such as `compute.wallSeconds` holds the time of a whole study and is refused. To show a new time,
 * confirm first what its clock covered, then add its place here.
 */
export const ONE_CALCULATION_TIMES: readonly Readonly<{ path: RegExp; place: RegExp }>[] = Object.freeze([
  { path: /\/services\/quant-engine\/tests\/[a-z0-9-]+-observed\.json$/, place: /^cases\[\d+\]\.executionWallSeconds$/ },
  { path: /\/real-options-reference-observed\.json$/, place: /^analyticConvergence\[\d+\]\.executionWallSeconds$/ },
  { path: /\/monte-carlo-reference-observed\.json$/, place: /^executionWallSeconds$/ },
  { path: /\/black-variance-curve-[0-9-]+-observed\.json$/, place: /^cases\[\d+\]\.observed\.measuredRuntimeSeconds$/ },
  { path: /\/gfm09-identity-review-[0-9-]+\/worked-observation\.json$/, place: /^wallNanoseconds$/ },
  { path: /\/gfm10-fraud-graph\/final-attempt-1\.json$/, place: /^latency\.probe\[\d+\]\.probe\.(?:p50Ns|minNs|maxNs)$/ },
  { path: /\/gfm13-independent-review\/attempt-1\.json$/, place: /^runtime\.medianCompositionWallNanoseconds$/ },
  { path: /\/gfm13-review-[0-9-]+\/composed-known-reference\.json$/, place: /^latency\.medianWallNanoseconds$/ },
  { path: /\/gfm13-synthetic-full-page-ocr\/attempt-1\.json$/, place: /^medianOcrWallNanoseconds\.[a-z_]+$/ },
  { path: /\/gfm39-fund-lifecycle\/bounds[a-z-]*\/measurements\.json$/, place: /^results\[\d+\]\.wallMilliseconds$/ },
  { path: /\/gfm66-exact-clock-benchmark-v1\.json$|\/gfm66-benchmark-lane\/benchmark\.json$/, place: /^performance\.(?:medianWallNs|throughput\[\d+\]\.wallNs)$/ },
  { path: /\/gfm75-joint-lots\/maximum-domain-observation\.json$/, place: /^resources\.wallSecondsObserved$/ },
  { path: /\/irrbb-gap-ledger-[0-9-]+\/maximum-book\.json$/, place: /^elapsedSeconds$/ },
  { path: /\/deposit-retention-[0-9-]+\/performance\.json$/, place: /^(?:maximumBook\.wallSecondsIncludingJson|comparison5000\.newTwoCurvesPlusVarianceSeconds)$/ },
  { path: /\/GFM-EXPERIMENTS\.md$/, place: /, (?:simulation|calibration)-runtime$/ },
]);
export const isOneCalculationTime = (path: string, place: string): boolean =>
  ONE_CALCULATION_TIMES.some((time) => time.path.test(path) && time.place.test(place));

const partsOf = (measure: Measure): readonly Part[] => [measure.baseline, measure.sample, measure.range, measure.tested,
  ...(measure.kind === "portfolio" ? [measure.costs, measure.period] : measure.kind === "speed" ? [measure.machine, measure.runs] : [])];
const repeated = (names: readonly string[]): string | undefined => names.find((name, index) => names.indexOf(name) !== index);
const inWords = (items: readonly (string | number)[]): string => items.length === 1 ? String(items[0]) : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** Every recorded number that a measure shows: the figures, the ends of their ranges, and the facts of its rows and parts. */
const numbersIn = (measure: Measure): readonly string[] => [
  ...measure.rows.flatMap((row) => [...row.figures.flatMap(({ value, range }) => [value, range?.low, range?.high]), ...row.about.map((fact) => fact.text)]),
  ...partsOf(measure).flatMap((part) => part.state === "recorded" ? part.facts.map((fact) => fact.text) : []),
].filter((text): text is string => typeof text === "string" && isRecordedNumber(text));
/** Explains the short form of very small numbers, such as "7.9e-05", for exactly the exponents that a measure shows. Null when it shows none. */
export function shortFormNote(measure: Measure): string | null {
  const found = [...new Set(numbersIn(measure).flatMap((text) => /[eE][+-]?\d+/.exec(text)?.[0].toLowerCase() ?? []))];
  if (found.length === 0) return null;
  if (found.some((form) => !form.startsWith("e-"))) throw new Error(`model_measures_short_form_unknown:${found.join(",")}`);
  const places = (form: string) => Number(form.slice(2));
  const forms = found.sort((a, b) => places(a) - places(b));
  return `In the recorded digits, ${inWords(forms)} ${forms.length === 1 ? "means" : "mean"} that the decimal point moves ${inWords(forms.map(places))} places to the left.`;
}

/** True for a place in the list of a record that names what its test did not measure. */
export const isGapPlace = (place: string): boolean => /^(?:unmeasured|unavailableMetrics)\[/.test(place);

/** What is wrong with one measure, in the order found. An empty list means that every rule holds. */
export function measureProblems(measure: Measure, sources: readonly MeasureSource[]): string[] {
  const problems: string[] = [];
  const units = measure.units.map((unit) => unit.label);
  const figures = measure.rows.flatMap((row) => row.figures.map((figure) => ({ row, figure, name: `${row.label}:${figure.label}` })));
  const twice = repeated(units) ?? repeated(measure.rows.map((row) => row.label))
    ?? measure.rows.map((row) => repeated(row.figures.map((figure) => figure.label))).find((label) => label !== undefined);
  if (twice !== undefined) problems.push(`label_repeats:${twice}`);
  for (const unit of units) if (!figures.some(({ figure }) => figure.unit === unit)) problems.push(`unit_not_used:${unit}`);
  for (const { figure, name } of figures) {
    if (!units.includes(figure.unit)) problems.push(`unit_missing:${name}`);
    if (figure.value === null ? figure.missing === null : figure.missing !== null) problems.push(`missing_value_without_reason:${name}`);
    if (figure.value !== null && !isRecordedNumber(figure.value)) problems.push(`value_is_not_a_number:${name}`);
    if (figure.range && ![figure.range.low, figure.range.high].every(isRecordedNumber)) problems.push(`range_is_not_a_number:${name}`);
  }
  // An error with a sign is better the nearer it is to zero. "Lower is better" would praise a large error below zero.
  if (measure.kind === "accuracy" && measure.better.side === "lower") for (const { figure, name } of figures)
    if (["model", "baseline", "other"].includes(figure.role) && Number(figure.value?.split("/")[0]) < 0) problems.push(`error_with_a_sign_called_lower:${name}`);
  if (figures.some(({ figure }) => figure.range) !== (measure.range.state === "recorded")) problems.push("range_not_explained");
  if (measure.test.outcome?.text !== "passed" && measure.test.note === null) problems.push("outcome_without_note");
  if ((measure.data.label === MADE_UP_DATA) !== (measure.data.stated !== null)) problems.push("data_label_without_record");
  for (const part of partsOf(measure)) if (part.state === "recorded" && part.facts.length === 0) problems.push("part_without_record");
  const short = shortFormNote(measure);
  if (short !== null && !measure.notes.includes(short)) problems.push("short_form_not_explained");
  if (measure.limits.some((limit) => isGapPlace(limit.place)) || !measure.notMeasured.every((gap) => isGapPlace(gap.place))) problems.push("limit_and_gap_mixed_up");
  if (measure.kind === "portfolio" && (measure.notice !== null) !== (measure.data.label === MADE_UP_DATA)) problems.push("notice_missing");
  if (measure.kind === "speed") {
    for (const unit of units) if (!TIME_UNITS.includes(unit)) problems.push(`unit_is_not_a_time:${unit}`);
    for (const row of measure.rows) if (row.about.length === 0) problems.push(`size_missing:${row.label}`);
    for (const { figure } of figures) {
      const path = sources[figure.source]?.path ?? "";
      if (!isOneCalculationTime(path, figure.place)) problems.push(`not_the_time_of_one_calculation:${path}:${figure.place}`);
    }
  }
  return problems;
}

/** Every recorded text or value in a file, wherever it stands. */
function sourceUses(value: unknown): number[] {
  if (value === null || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(sourceUses);
  return Object.entries(value).flatMap(([key, item]) => key === "source" && typeof item === "number" ? [item] : sourceUses(item));
}

/** Checks one measure file: its shape first, then every rule. An error names the model and the reason. */
export function parseModelMeasures(raw: unknown, model: string): ModelMeasures {
  const read = FileShape.safeParse(raw);
  if (!read.success) {
    const { path, message } = read.error.issues[0];
    throw new Error(`model_measures_shape:${model}:${path.join(".")}:${message}`);
  }
  const file = read.data;
  const refuse = (reason: string): never => { throw new Error(`model_measures_rule:${model}:${reason}`); };
  if (file.model !== model) refuse(`file_of_another_model:${file.model}`);
  const lists = [file.measures, file.unread, file.attempts, file.testFiles, file.explained];
  if (lists.every((list) => list.length === 0)) refuse("nothing_recorded");
  const uses = new Set(sourceUses(lists));
  file.sources.forEach((source, index) => { if (!uses.has(index)) refuse(`source_not_used:${source.path}`); });
  for (const index of uses) if (index >= file.sources.length) refuse(`source_unknown:${index}`);
  const twice = repeated(file.sources.map((source) => source.path)) ?? repeated([...file.measures, ...file.unread].map((item) => item.id))
    ?? repeated(file.testFiles.map((item) => item.id)) ?? repeated([...file.explained.map((item) => item.id), ...new Set([...file.testFiles.map((item) => item.id), ...file.measures.map(({ test }) => test.id)])]);
  if (twice !== undefined) refuse(`id_repeats:${twice}`);
  for (const measure of file.measures) {
    const [problem] = measureProblems(measure, file.sources);
    if (problem) refuse(`${measure.id}:${problem}`);
  }
  for (const study of file.unread) if ((study.outcome === null) !== (study.reason !== null)) refuse(`${study.id}:unread_outcome_without_reason`);
  for (const { id, name, note, stated, text, place } of file.testFiles) {
    if ((text === null) !== (place === null)) refuse(`${id}:outcome_without_place`);
    if (new Set([name, note, stated].map((part) => part === null)).size > 1 || (name === null && text !== null && text !== "passed")) refuse(`${id}:outcome_without_note`);
  }
  return file;
}

/* ---------- one model ---------- */

/** The register row for a page slug, a catalogue slug or a model id such as "GF-M20", or null. */
export function measureRow(key: string, register: RegisterFile | null = MODEL_EVIDENCE_REGISTER): RegisterRow | null {
  const slug = findEntry(key)?.sourceSlug ?? key;
  return register?.models.find((row) => row.slug === slug || row.experimentId === key) ?? null;
}

/** The models that have a file here, in catalogue order. A file may hold tests alone, so this is not the list of measured models. */
export const MODELS_WITH_A_FILE: readonly string[] = Object.freeze(Object.keys(MEASURE_FILES));

/** The checked file of one model, or null when the model has none. Loads no other model's file. */
export async function loadModelMeasures(key: string): Promise<ModelMeasures | null> {
  const model = measureRow(key)?.experimentId ?? key;
  if (!Object.hasOwn(MEASURE_FILES, model)) return null;
  return parseModelMeasures((await MEASURE_FILES[model]()).default, model);
}

/** The link to a committed file on the code host. */
export const measureSourceHref = (source: Readonly<{ path: string }>): string =>
  `https://github.com/GenerativeFinance/gefi/blob/main/${source.path}`;

/* ---------- why there is no figure ---------- */

/** Model families for which a portfolio result has no meaning, with the reason. Trading and allocation models are not listed. */
const NO_PORTFOLIO: Readonly<Record<string, string>> = Object.freeze({
  "Macro / Investing": "This model estimates economic figures. It does not choose holdings or trades.",
  "NLP / Investing": "This model reads company filings. It does not choose holdings or trades.",
  Investing: "This model estimates interest rates. It does not choose holdings or trades.",
  Macro: "This model estimates quantities of goods. It does not choose holdings or trades.",
  "Credit / Risk": "This model estimates the risk of a loan. It does not choose holdings or trades.",
  Credit: "This model estimates what happens to mortgages. It does not choose holdings or trades.",
  Risk: "This model checks whether cash lasts in a stress case. It does not choose holdings or trades.",
  "Ops / Risk": "This model compares suppliers. It does not choose holdings or trades.",
  "Fraud / AML": "This model checks payments. It does not choose holdings or trades.",
  AML: "This model explains payment alerts. It does not choose holdings or trades.",
  Insurance: "This model checks insurance claims. It does not choose holdings or trades.",
  "Trade Finance / Compliance": "This model reads trade documents. It does not choose holdings or trades.",
  Payments: "This model compares payment routes. It does not choose holdings or trades.",
  Compliance: "This model checks facts about a company or a person. It does not choose holdings or trades.",
  "Compliance / NLP": "This model reads rule texts. It does not choose holdings or trades.",
  ESG: "This model sorts sustainability topics. It does not choose holdings or trades.",
  Valuation: "This model values one company or one project that you describe. It does not choose holdings or trades.",
  "M&A": "This model works on one deal that you describe. It does not choose holdings or trades.",
  "Venture / Growth": "This model works on the figures of one company or one fund that you enter. It does not choose holdings or trades.",
  "Private Funds": "This model reports on a fund whose figures you enter. It does not choose holdings or trades.",
  "Capital Budgeting": "This model works on one project that you describe. It does not choose holdings or trades.",
  "Project Finance": "This model works on one project that you describe. It does not choose holdings or trades.",
  "Real Estate": "This model works on one property, one lease or one purchase that you describe. It does not choose holdings or trades.",
  Treasury: "This model works on the cash and debt of one company. It does not choose holdings or trades.",
  "Structured Finance": "This model works out who is paid from one pool of loans. It does not choose holdings or trades.",
  "Generative / Copilot": "This model answers questions in words. It does not choose holdings or trades.",
  "Generative / Documents": "This model works on documents and facts that you supply. It does not choose holdings or trades.",
  "Generative / Narrative": "This model works on documents and facts that you supply. It does not choose holdings or trades.",
  "Banking / Provisioning": "This model works out expected losses on loans. It does not choose holdings or trades.",
  "Banking / ALM": "This model works on the balance sheet of one bank. It does not choose holdings or trades.",
  "Banking / Capital": "This model works out required capital for one bank. It does not choose holdings or trades.",
  "Crypto / Compliance": "This model checks wallets. It does not choose holdings or trades.",
  "Crypto / Risk": "This model watches for warning signs. It does not choose holdings or trades.",
  "Primitives / Simulation": "This model is a building block that other models use. It does not choose holdings or trades.",
  "Primitives / Volatility": "This model is a building block that other models use. It does not choose holdings or trades.",
  "Primitives / Treasury": "This model plans the cash of one fund. It does not choose holdings or trades.",
  "Insurance / Pricing": "This model works out insurance prices. It does not choose holdings or trades.",
  "Insurance / Reserving": "This model works out insurance reserves. It does not choose holdings or trades.",
});
/** Families whose models choose holdings or trades, so a portfolio test would have a meaning. */
const PORTFOLIO_FAMILIES = /^(?:Trading \/ |Optimisation \/ Investing$)/;
/** Models that advise on an investment although their family does not. */
const PORTFOLIO_MODELS: readonly string[] = ["GF-M37"];
/** Charts that show errors or trading results of small made-up cases for a model without such a measure. The page names them, so that "not measured" does not deny them. */
export const CASE_CHARTS: Readonly<Record<string, Partial<Record<MeasureKind, string>>>> = Object.freeze({
  "GF-M11": { accuracy: "faults-caught" },
  "GF-M37": { portfolio: "gain-by-split" },
  "GF-M61": { accuracy: "score-by-method", portfolio: "close-or-fail" },
  "GF-M70": { portfolio: "return-by-case" },
  "GF-M71": { accuracy: "error-without-input", portfolio: "return-by-date" },
  "GF-M72": { portfolio: "result-by-case" },
});

export type RecordedReason = MeasureSource & Readonly<{ text: string; place: string; reason: string }>;
export type MeasureAbsence = Readonly<{
  /** The first sentence to print. */
  sentence: string;
  /** Why there is no figure. */
  reason: string;
  /** The words of the record behind the reason, or null when no record gives one. */
  recorded: RecordedReason | null;
  /** The id of a chart on the page that shows such values of small cases, or null. */
  chart: string | null;
}>;
export type OutcomeCount = Readonly<{ outcome: EvidenceOutcome | null; label: string; count: number }>;
export type MeasureSet = Readonly<{
  kind: MeasureKind;
  state: "measured" | "not_measured" | "does_not_apply";
  measures: readonly Measure[];
  absence: MeasureAbsence | null;
  /** The tests behind the measures, counted once each by their recorded outcome. Failed and inconclusive come first. */
  outcomes: readonly OutcomeCount[];
}>;

const OUTCOME_ORDER: readonly (EvidenceOutcome | null)[] = ["failed", "inconclusive", "blocked", "not_run", null, "passed"];
/** The platform's display label of an outcome. */
export const outcomeLabel = (outcome: EvidenceOutcome | null): string => outcome === null ? "No outcome recorded" : statusMapping("outcome", outcome).label;
/** Counts outcomes. Failed and inconclusive come first, so that they are read first. */
export const countOutcomes = (outcomes: readonly (EvidenceOutcome | null)[]): readonly OutcomeCount[] =>
  OUTCOME_ORDER.map((outcome) => ({ outcome, label: outcomeLabel(outcome), count: outcomes.filter((item) => item === outcome).length }))
    .filter((item) => item.count > 0);
const VIEW_WORDS: Readonly<Record<string, string>> = { failed: "a test that failed", inconclusive: "a test without a clear answer", passed: "a test that passed", blocked: "a test that was blocked", not_run: "a test that has not run" };
/** What the chart views of a page show, counted as views: several of them can show one test, so this is no number of tests. */
export function viewsSentence(outcomes: readonly (EvidenceOutcome | null)[]): string {
  const parts = countOutcomes(outcomes).map(({ outcome, count }) => ({ count, words: outcome === null ? "a record without an outcome" : VIEW_WORDS[outcome] }));
  const said = parts.length === 1 ? `Each of them shows ${parts[0].words}` : parts.map(({ count, words }) => `${count} ${count === 1 ? "shows" : "show"} ${words}`).join(", ");
  return `${outcomes.length} views of recorded rows. ${said}. Several views can show the same test.`;
}
const outcomeWords = (counts: readonly OutcomeCount[]): string => counts.map(({ outcome, count }) =>
  `${count} ${outcome === null ? "without a recorded outcome" : outcomeLabel(outcome).toLowerCase()}`).join(", ");
const several = (count: number, one: string, more = `${one}s`): string => `${count} ${count === 1 ? one : more}`;

function absenceOf(kind: MeasureKind, model: string, file: ModelMeasures | null, row: RegisterRow | null): Pick<MeasureSet, "state" | "absence"> {
  const recorded = RECORDED_REASONS[model]?.[kind] ?? null, chart = CASE_CHARTS[model]?.[kind] ?? null;
  const absent = (state: "not_measured" | "does_not_apply", sentence: string, reason: string) =>
    ({ state, absence: { sentence, reason: recorded?.reason ?? reason, recorded, chart } });
  if (kind === "speed") return absent("not_measured", ABSENT_MEASURE.speed,
    "No committed record holds the time of a single calculation. The time of a whole test run is not shown, because it covers many calculations.");
  if (kind === "accuracy") return absent("not_measured", ABSENT_MEASURE.accuracy, testsOnRecord(file, row).length > 0
    ? chart ? "The charts show an error of small made-up cases. They check the calculation and are not an accuracy test."
      : "The recorded tests of this model check other things. None of them records an error or accuracy figure." : NO_TEST);
  const family = String((row as Readonly<Record<string, unknown>> | null)?.family ?? "");
  if (row === null || PORTFOLIO_FAMILIES.test(family) || PORTFOLIO_MODELS.includes(model))
    return absent("not_measured", ABSENT_MEASURE.portfolio, chart ? "The charts show results of small made-up cases. They check the calculation and are not a portfolio test."
      : "No committed record holds a result of a strategy, a hedge or a trading replay for this model.");
  const reason = NO_PORTFOLIO[family];
  if (!reason) throw new Error(`model_measures_family_without_reason:${model}:${family}`);
  return absent("does_not_apply", "Does not apply.", reason);
}

/** Printed with a measure whose test used an older version of the model than the newest declared one. The build script finds them by a rule. */
export const OLDER_VERSION_NOTE = "The test behind these figures used an earlier version of the model than the newest one that is declared today.";
/** Printed with a measure whose test names the program it ran, when that program is no declared version of the model. The build script finds them by a rule. */
export const UNDECLARED_VERSION_NOTE = "The test behind these figures ran a program that is not itself one of the declared versions of this model.";

/**
 * Says when figures come from another version of the test plan than the one the register now uses. The register decides,
 * so the note appears and disappears with it.
 */
function withPlanNote(measure: Measure, row: RegisterRow | null): Measure {
  const now = row?.experiment?.protocolVersion;
  if (measure.test.protocol === null || now === undefined || now === measure.test.protocol) return measure;
  return { ...measure, notes: [...measure.notes, `These figures come from version ${measure.test.protocol} of the test plan. The evidence register now uses version ${now}. No committed document gives the figures of that version.`] };
}

/** The measures of one kind for one model, or the reason why there are none. `file` is the model's measure file or null. */
export function measureSet(kind: MeasureKind, model: string, file: ModelMeasures | null, row: RegisterRow | null): MeasureSet {
  const measures = (file?.measures ?? []).filter((measure) => measure.kind === kind).map((measure) => withPlanNote(measure, row));
  if (measures.length === 0) return { kind, measures, outcomes: [], ...absenceOf(kind, model, file, row) };
  const tests = new Map(measures.map((measure) => [measure.test.id, outcomeWord(measure.test.outcome?.text)]));
  return { kind, state: "measured", measures, absence: null, outcomes: countOutcomes([...tests.values()]) };
}

/** One short sentence on a set for an overview. It counts tests and never picks one figure. */
export function measureGlance(set: MeasureSet): string {
  if (set.absence) return set.state === "does_not_apply" ? `${set.absence.sentence} ${set.absence.reason}` : `Not measured. ${set.absence.reason}`;
  if (set.kind === "speed") {
    const examples = set.measures.every((measure) => measure.kind === "speed" && measure.basis === "example");
    return examples ? "One calculation was timed on small worked examples only. Larger sizes have not been measured."
      : `One calculation was timed in ${several(new Set(set.measures.map((measure) => measure.test.id)).size, "record")}. This is not the speed of a hosted service.`;
  }
  const tests = set.outcomes.reduce((sum, item) => sum + item.count, 0);
  const madeUp = set.measures.every((measure) => measure.data.label === MADE_UP_DATA);
  return `Measured in ${several(tests, "test")}${madeUp ? " on made-up data" : ""}: ${outcomeWords(set.outcomes)}.`;
}

/* ---------- tests, statistics and people ---------- */

/** A date as its record writes it, with the file and the place. */
export type RecordedDate = MeasureSource & Readonly<{ text: string; place: string }>;
export type RecordedTest = Readonly<{
  /**
   * The first three are listed by the evidence register. `unlisted_file`: a test file that names this model and that the
   * register does not list. `measure_record`: the record behind a measure of this page that is in neither of the lists.
   */
  kind: "experiment" | "reference_study" | "registered_study" | "unlisted_file" | "measure_record";
  id: string;
  /** A plain name for the test, where the model's file gives one. */
  name: string | null;
  outcome: EvidenceOutcome | null;
  label: string;
  /** Where the outcome was read, or null when no outcome is recorded. */
  readFrom: "register" | "result_file" | "test_file" | null;
  /** The day on which the test plan was registered, as recorded, or null when no date is recorded. */
  date: string | null;
  /** What the test shows and what it does not, with the reason when it failed or stayed inconclusive. Then other attempts, and where the outcome was read. */
  note: string | null;
  /** The recorded words behind the note of a test that no measure uses, or null. */
  stated: Statement | null;
  /** The other attempts at a registered study, in order. The note names their outcomes in one sentence. */
  otherAttempts: readonly OtherAttempt[];
}>;

/** The studies that the register still lists as unread, with the outcome that their own files record. */
export function unreadStudies(file: ModelMeasures | null, row: RegisterRow | null): readonly UnreadStudy[] {
  if (row === null) return [];
  const unread = new Set(row.registeredStudies.filter((study) => study.discovery === "results_unread").map((study) => study.studyId));
  return (file?.unread ?? []).filter((study) => unread.has(study.id));
}

/** Where the outcome of an unread study comes from, or why there is none. */
function unreadNote(study: UnreadStudy): string {
  const from = study.outcome === null ? study.reason : study.read.some((item) => item.use === "result") ? "The outcome shown is the one that its result file records."
    : "The outcome shown comes from a trial run during development. Its files record no outcome of a final run.";
  return `The evidence register has not read this result. ${from}`;
}

/** What the other attempts at a study recorded, in one sentence for earlier attempts and one for trial runs. A note that tells of the first attempt already says the former. */
function attemptsNote(attempts: readonly OtherAttempt[], own: string | null): string {
  const sentence = (trial: boolean, one: string, more: string) => {
    const words = attempts.filter((attempt) => attempt.trial === trial).map(({ text }) => text.replace(/^development_/, "").replaceAll("_", " "));
    return words.length === 0 ? [] : [words.length === 1 ? `${one} is recorded as ${words[0]}.` : `${words.length} ${more} are recorded as ${inWords(words)}.`];
  };
  return [...(/\bfirst attempt\b/.test(own ?? "") ? [] : sentence(false, "An earlier attempt", "earlier attempts")), ...sentence(true, "A trial run during development", "trial runs during development")].join(" ");
}

/** Every test on record for one model: what the evidence register lists, then the test files and the records behind the measures that it does not list. */
export function testsOnRecord(file: ModelMeasures | null, row: RegisterRow | null): readonly RecordedTest[] {
  const fromFiles = new Map(unreadStudies(file, row).map((study) => [study.id, study]));
  // The name of a test, and the sentence on it with the outcomes for which it holds: the register may come to keep another one.
  const told = new Map<string, Pick<RecordedTest, "name" | "note" | "stated"> & Readonly<{ outcomes: readonly RecordedTest["outcome"][] }>>();
  for (const { id, name } of file?.unread ?? []) told.set(id, { name, note: null, stated: null, outcomes: [] });
  for (const { id, name, note, stated, text } of file?.testFiles ?? []) told.set(id, { name, note, stated, outcomes: [outcomeWord(text)] });
  for (const { id, name, note, stated } of file?.explained ?? []) told.set(id, { name, note, stated, outcomes: EVIDENCE_OUTCOMES.filter((outcome) => outcome !== "passed") });
  for (const { test: { id, name, note, outcome } } of file?.measures ?? []) told.set(id, { name, note, stated: null, outcomes: [outcomeWord(outcome?.text)] });
  const noteOn = (id: string, outcome: RecordedTest["outcome"]) => told.get(id)?.outcomes.includes(outcome) ? told.get(id)?.note ?? null : null;
  const test = (item: Pick<RecordedTest, "kind" | "id" | "outcome" | "readFrom"> & Partial<RecordedTest>): RecordedTest => {
    const own = noteOn(item.id, item.outcome);
    return {
      date: null, otherAttempts: [], ...item, name: told.get(item.id)?.name ?? null, label: outcomeLabel(item.outcome),
      note: [own, item.note].filter(Boolean).join(" ") || null, stated: own === null ? null : told.get(item.id)?.stated ?? null,
    };
  };
  const listed: RecordedTest[] = row === null ? [] : [
    ...(row.experiment ? [test({
      kind: "experiment", id: row.experimentId, outcome: row.experiment.status, readFrom: "register", date: row.experiment.registeredAt,
      note: row.experiment.attemptStatuses.length > 1 ? `Attempts in order: ${row.experiment.attemptStatuses.map((status) => outcomeLabel(status).toLowerCase()).join(", ")}.` : null,
    })] : []),
    ...row.referenceStudies.map((study) => test({ kind: "reference_study", id: study.studyId, outcome: study.status, readFrom: "register" })),
    ...row.registeredStudies.map((study) => {
      const own = fromFiles.get(study.studyId);
      const outcome = study.outcome?.recordedStatus ?? own?.outcome ?? null;
      const otherAttempts = (file?.attempts ?? []).filter((attempt) => attempt.study === study.studyId);
      return test({
        kind: "registered_study", id: study.studyId, outcome,
        readFrom: study.outcome?.recordedStatus ? "register" : own?.outcome ? "result_file" : null,
        date: TEST_DATES[study.studyId]?.text ?? null, otherAttempts,
        note: own ? unreadNote(own)
          : study.discovery === "no_results" ? "No result is recorded for this study."
            : study.discovery === "results_unread" ? "The evidence register has not read this result, and this page has not read its files." : attemptsNote(otherAttempts, noteOn(study.studyId, outcome)),
      });
    }),
  ];
  const known = new Set(listed.map(({ id }) => id));
  const files = (file?.testFiles ?? []).filter(({ id }) => !known.has(id)).map(({ id, text }) => test({
    kind: "unlisted_file", id, outcome: outcomeWord(text), readFrom: text === null ? null : "test_file",
    note: "This test file names the model. The evidence register does not list it.",
  }));
  for (const { id } of files) known.add(id);
  const records = new Map((file?.measures ?? []).flatMap((measure) => known.has(measure.test.id) ? [] : [[measure.test.id, outcomeWord(measure.test.outcome?.text)]]));
  return [...listed, ...files, ...[...records].map(([id, outcome]) => test({
    kind: "measure_record", id, outcome, readFrom: outcome === null ? null : "result_file",
    note: "This is the record behind a measure on this page. The evidence register does not list it.",
  }))];
}

/** Studies whose outcome differs from the experiment's, both outcomes side by side, as the register keeps them. */
export const disagreementsOf = (row: RegisterRow | null, register: RegisterFile | null = MODEL_EVIDENCE_REGISTER): readonly EvidencePair[] =>
  row === null ? [] : modelEvidenceFor(row.slug, register).pairs;

export type Counted = Readonly<{ count: number; text: string; note: string | null }>;
export type ModelStatistics = Readonly<{
  versions: Counted;
  tests: Counted & Readonly<{ outcomes: readonly OutcomeCount[] }>;
  /** The rows kept for the charts and tables of the page. */
  rows: Counted;
  /** First and last registration day of the test plans. `count` is the number of tests with a recorded date. */
  dates: Counted & Readonly<{ first: string | null; last: string | null }>;
}>;

const counted = (count: number, text: string, note: string | null = null): Counted => count === 0 ? { count, text: NONE_RECORDED, note: note ?? NOT_A_ZERO } : { count, text, note };

/** Counts from the records. `views` are the chart and table views of the page, or null when it has none. */
export function modelStatistics(file: ModelMeasures | null, row: RegisterRow | null, views: readonly Readonly<{ rows: readonly unknown[] }>[] | null): ModelStatistics {
  const tests = testsOnRecord(file, row);
  const outcomes = countOutcomes(tests.map((test) => test.outcome));
  const days = tests.flatMap((test) => test.date === null ? [] : [test.date.slice(0, 10)]).sort();
  const [first = null, last = null] = [days[0], days.at(-1)];
  const undated = tests.length - days.length;
  const versions = row?.declaredVersions.length ?? 0;
  const rows = (views ?? []).reduce((sum, view) => sum + view.rows.length, 0);
  const unlisted = tests.filter((test) => test.kind === "unlisted_file" || test.kind === "measure_record").length;
  const unread = row === null ? "The evidence register could not be read, so nothing is counted." : null;
  const testsNote = tests.length === 0 ? unread ?? NO_TEST
    : row === null ? "The evidence register could not be read. Only the tests in the files of this page are counted."
      : unlisted === 0 ? null : unlisted === tests.length ? "The evidence register lists none of these tests." : `The evidence register does not list ${unlisted} of these tests.`;
  return {
    versions: counted(versions, several(versions, "declared version"), unread),
    tests: { ...counted(tests.length, `${several(tests.length, "test")}: ${outcomeWords(outcomes)}`, testsNote), outcomes },
    rows: counted(rows, several(rows, "stored row")),
    dates: {
      ...counted(days.length, first === last ? `Test plan registered on ${first}` : `Test plans registered from ${first} to ${last}`,
        tests.length > 0 && undated > 0 ? `${several(undated, "test")} on record ${undated === 1 ? "has" : "have"} no recorded date.` : unread),
      first, last,
    },
  };
}

export type OwnerRole = MeasureSource & Readonly<{ role: string; version: string; place: string }>;
export const ownerRoleSentence = ({ role, version }: Pick<OwnerRole, "role" | "version">): string => `The version file of ${version} names a role as its owner: ${role}. It names no person.`;
export type ModelPeople = Readonly<{
  /** Roles that a version file names as owner. A role is a job, not a person. */
  roles: readonly OwnerRole[];
  sentences: readonly string[];
}>;

/** What the register says about owners, by exact version (#2324): an owner of one version is never given to another. */
export function registerOwnerSentence(row: Pick<RegisterRow, "declaredVersions"> | null): string {
  if (row === null) return REGISTER_OWNER_UNREAD;
  const owned = row.declaredVersions.filter(({ owner }) => owner !== null), all = row.declaredVersions.length;
  if (!owned.length) return NO_REGISTER_OWNER;
  return `The evidence register records an owner for ${owned.length} of ${all} declared version${all === 1 ? "" : "s"}: ${owned.map(({ version, owner }) => `${version} (${owner})`).join(", ")}.`;
}

/** The maintainer, the owner role where a version file records one, what the evidence register says, and the plain facts that nobody is named and nothing has been rated. */
export function modelPeople(model: string, row: RegisterRow | null): ModelPeople {
  const roles = OWNER_ROLES[model] ?? [];
  return {
    roles,
    sentences: [
      MAINTAINER, MAINTAINER_MEANS,
      ...roles.map(ownerRoleSentence),
      registerOwnerSentence(row),
      NO_CONTRIBUTORS,
    ],
  };
}

export type MeasuredModel = Readonly<{
  model: string;
  accuracy: MeasureSet;
  portfolio: MeasureSet;
  speed: MeasureSet;
  tests: readonly RecordedTest[];
  unread: readonly UnreadStudy[];
  disagreements: readonly EvidencePair[];
  statistics: ModelStatistics;
  people: ModelPeople;
  /** The files behind every `source` number in the measures, the tests and the unread studies. */
  sources: readonly MeasureSource[];
  leftOut: readonly string[];
}>;

/**
 * Everything this module knows about one model, for a page slug, a catalogue slug or a model id. `views` are the chart
 * and table views of the page. `register` is null when the register could not be read; the measures still show.
 */
export async function measuredModel(
  key: string, views: readonly Readonly<{ rows: readonly unknown[] }>[] | null = null, register: RegisterFile | null = MODEL_EVIDENCE_REGISTER,
): Promise<MeasuredModel> {
  const model = measureRow(key)?.experimentId;
  if (!model) throw new Error(`model_measures_model_unknown:${key}`);
  const row = measureRow(key, register);
  const file = await loadModelMeasures(model);
  return {
    model,
    accuracy: measureSet("accuracy", model, file, row),
    portfolio: measureSet("portfolio", model, file, row),
    speed: measureSet("speed", model, file, row),
    tests: testsOnRecord(file, row),
    unread: unreadStudies(file, row),
    disagreements: disagreementsOf(row, register),
    statistics: modelStatistics(file, row, views),
    people: modelPeople(model, row),
    sources: file?.sources ?? [],
    leftOut: file?.leftOut ?? [],
  };
}
