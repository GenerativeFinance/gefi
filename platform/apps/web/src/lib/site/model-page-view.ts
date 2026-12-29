/**
 * What the two pages of one catalogue model show: /explore/models/<slug> on the public site and /models/<slug> in the
 * workspace. It joins the model's record, its recorded rows, its measured results, where it can run, its inventory entry
 * and its row of the evidence register, and decides once what both pages must say alike: the answers of the first screen,
 * the one main link, the actions, and one name for each recorded test.
 *
 * It adds no fact. A missing part is one plain sentence from the module that owns it, and evidence states come from the
 * register (`model-evidence.ts`).
 *
 * Server only: it loads the files of one model, and the browser gets only what a page passes on. The parts and what a
 * browser component needs stand in `model-page-parts.ts`.
 */
import { SAMPLE_EVALUATION } from "../m8/model-results.ts";
import { registerRecordFor, type RegisterRecord } from "../m8/model-register-record.ts";
import { findEntry, type InventoryEntry } from "./inventory.ts";
import { exampleQuestionFor, type ExampleQuestion } from "./model-example-questions.ts";
import type { ChartView } from "./model-chart.ts";
import { loadModelCharts, noChartReason } from "./model-charts/index.ts";
import { MODEL_EVIDENCE_REGISTER, modelEvidenceFor, type ChipTone, type ModelEvidence, type RegisterFile } from "./model-evidence.ts";
import leads from "./model-leads.json" with { type: "json" };
import { NO_TEST, measuredModel, outcomeLabel, outcomeWord, passedMeans, type Measure, type MeasureSet, type MeasuredModel, type RecordedTest } from "./model-measure.ts";
import { creditOracleSampleState } from "./model-page.ts";
import { EXAMPLE_ANCHOR, SAMPLE_ANCHOR, partAnchor, partTitle, type ModelPartId } from "./model-page-parts.ts";
import { FIELD_KIND_WORDS, QUESTION_KIND_WORDS, loadModelRecord, type FieldSide, type MainField, type ModelRecord } from "./model-record.ts";
import { modelRunState, runGlance, type ModelRunState } from "./model-run-state.ts";

/** The public site (light) or the workspace (dark). Both show the same parts. */
export type ModelAddress = "public" | "workspace";

/* ---------- long texts ---------- */

/** The most characters of a question or a summary that the first screen shows at once. */
export const LEAD_LENGTH = 230;
/** The same for a question that has the summary beside it. */
export const SHORT_LEAD_LENGTH = 150;
/**
 * The beginning of a long text and "…", which never stands alone on a line: the sentences that fit when they fill half
 * of the space, otherwise the words that fit. Null when the whole text fits. Print the whole text one step away.
 */
export function openingOf(text: string, most = LEAD_LENGTH): string | null {
  if (text.length <= most) return null;
  const start = text.slice(0, most + 1);
  const sentence = Math.max(...[". ", "? ", "! "].map((end) => start.lastIndexOf(end)));
  const opening = sentence >= most / 2 ? start.slice(0, sentence + 1) : start.slice(0, start.lastIndexOf(" ")).replace(/[\s,;:(–—-]+$/, "");
  return `${opening}\u00a0…`;
}

/* ---------- one name for one test ---------- */

const TEST_KIND_WORDS: Readonly<Record<RecordedTest["kind"], string>> = Object.freeze({
  experiment: "Registered experiment",
  reference_study: "Recorded worked examples",
  registered_study: "Registered study",
  unlisted_file: "Test file",
  measure_record: "Test record",
});

const resultFile = (view: ChartView): string | null =>
  view.sources.find(({ id }) => id === (view.test.source ?? view.lists[0].source))?.path ?? null;

/**
 * The id of the recorded test behind a view, or null when no test on record has its result file. The file stands in the
 * folder of the test or carries its id as a name, sometimes with "-observed" or a version behind it, or without the word
 * "study" at the end of the id.
 */
export function testIdOf(view: ChartView, ids: readonly string[]): string | null {
  const names = resultFile(view)?.replace(/\.json$/, "").split("/") ?? [];
  const named = (id: string) => names.some((name) => name.startsWith(id) && /^(?:-v\d+|-observed)?$/.test(name.slice(id.length)));
  return ids.find((id) => named(id) || named(id.replace(/-study$/, ""))) ?? null;
}

/**
 * The one name of each recorded test, by its id: the name beside its measures, else the name that its first view has,
 * else its kind and its id. The number of an attempt is no part of the name. Two tests that would share a name get their
 * id behind it.
 */
function testNames(tests: readonly RecordedTest[], views: readonly ChartView[]): ReadonlyMap<string, string> {
  const ids = tests.map(({ id }) => id);
  const names = tests.map(({ id, kind, name }): [string, string] => {
    const own = name ?? views.find((view) => testIdOf(view, ids) === id)?.test.name;
    return [id, own?.replace(/, \w+ attempt$/, "") ?? `${TEST_KIND_WORDS[kind]} · ${id}`];
  });
  return new Map(names.map(([id, name]) => [id, names.some(([other, same]) => other !== id && same === name) ? `${name} · ${id}` : name]));
}

/** A view with the agreed name of its test. A view of another run of the test than its first view says so in its note. */
function withTestName(view: ChartView, views: readonly ChartView[], names: ReadonlyMap<string, string>): ChartView {
  const ids = [...names.keys()], id = testIdOf(view, ids), { test } = view;
  if (id === null) return view;
  const first = views.find((other) => testIdOf(other, ids) === id)!;
  const otherRun = test.name !== first.test.name && resultFile(view) !== resultFile(first);
  return { ...view, test: { ...test, name: names.get(id)!, note: otherRun ? [`Run shown here: ${test.name}.`, test.note].filter(Boolean).join(" ") : test.note } };
}

const withNames = (set: MeasureSet, names: ReadonlyMap<string, string>): MeasureSet => ({
  ...set, measures: set.measures.map((measure): Measure => ({ ...measure, test: { ...measure.test, name: names.get(measure.test.id) ?? measure.test.name } })),
});

/* ---------- the first screen ---------- */

export type LeadText = Readonly<{
  /** `question` is recorded. `summary` was written for the catalogue and describes intended behaviour. */
  kind: "question" | "summary" | "none";
  /** What the page leads with: the whole text, or the beginning of a long one. */
  text: string;
  /** The whole text when `text` is only its beginning, otherwise null. */
  whole: string | null;
  /** Where the text comes from and how far it speaks for the model. */
  note: string;
  /** The recorded purpose, when it is no question and the page leads with the summary instead. Print it one step away. */
  purpose: Readonly<{ text: string; note: string }> | null;
}>;
export type OutputAnswer = Readonly<{
  /** Up to three main outputs, each with the way it is counted. */
  fields: readonly Readonly<{ label: string; unit: string }>[];
  /** The sentence to print when names have no declared unit or no output is recorded, otherwise null. */
  note: string | null;
}>;
/** One plain answer and the sentences behind it. */
export type UseAnswer = Readonly<{ answer: string; text: string }>;
export type EvidenceAnswer = Readonly<{
  /** The label and the sentence of the evidence register. */
  label: string; tone: ChipTone; sentence: string;
  /** How many tests are on record by outcome, failed and inconclusive ones first. */
  tests: string;
  /** Says that stored tests passed which the register does not count as evidence yet. Null when there are none. */
  stored: string | null;
  /** What "passed" means. Null when no test and no label says "passed". */
  passed: string | null;
}>;
/** The one main link of the page. `kind` names the rule that chose it. */
export type MainLink = Readonly<{ kind: "calculator" | "sample" | "results" | "example" | "method" | "missing"; label: string; href: string }>;

export const NO_QUESTION = "No research question is recorded for this model yet.";
export const INTENDED = "This summary from the research write-up describes intended behaviour, not something you can use today.";
export const USE_UNKNOWN = "We could not read whether this model can be used, so it is shown as not available.";

/**
 * The summary of GF-M01 still says that no accuracy study has run, but three are recorded. The public page keeps the
 * sentence until it is corrected and says beside it what is recorded; the workspace does not repeat it.
 */
const outdated = (record: ModelRecord, address: ModelAddress): boolean => record.id === "GF-M01" && address === "workspace";

/** Whether the text that is recorded as the question asks something. Some research notes hold a purpose instead. */
const asks = (text: string): boolean => text.includes("?");
/** A question from a study, a research note or a use case was not written for readers. The outdated summary of GF-M01 does not help them. */
const needsSummary = ({ id, question }: ModelRecord, summary: string | undefined): boolean =>
  summary !== undefined && id !== "GF-M01" && question.state === "recorded" && asks(question.main.text) && question.main.kind !== "readers";

function leadOf(record: ModelRecord, summary: string | undefined): LeadText {
  const lead = (kind: LeadText["kind"], text: string, note: string): LeadText => {
    const opening = openingOf(text, needsSummary(record, summary) ? SHORT_LEAD_LENGTH : LEAD_LENGTH);
    return { kind, text: opening ?? text, whole: opening === null ? null : text, note, purpose: null };
  };
  if (record.question.state === "recorded") {
    const { text, kind } = record.question.main, note = `${QUESTION_KIND_WORDS[kind]}.`;
    if (summary && !asks(text)) return { ...lead("summary", summary, `${NO_QUESTION} ${INTENDED}`), purpose: { text, note } };
    return lead("question", text, note);
  }
  return summary ? lead("summary", summary, `${NO_QUESTION} ${INTENDED}`) : { kind: "none", text: NO_QUESTION, whole: null, note: "No summary is written either.", purpose: null };
}

/** How a field is counted, in a few words. The declared words of its unit stand in the part about the field. */
export const fieldUnit = (field: Pick<MainField, "kind" | "unit">, side: Exclude<FieldSide, { state: "absent" }>): string =>
  field.kind === "number" && field.unit === null && side.state === "declared" ? "number without a declared unit" : FIELD_KIND_WORDS[field.kind];

function outputsOf({ outputs }: ModelRecord): OutputAnswer {
  if (outputs.state === "absent") return { fields: [], note: outputs.sentence };
  return { fields: outputs.main.slice(0, 3).map((field) => ({ label: field.label, unit: fieldUnit(field, outputs) })), note: outputs.sentence };
}

type Loaded = Pick<ModelPageView, "address" | "entry" | "record" | "views" | "measured" | "run" | "evidence" | "register" | "passed">;
/** The one model with a sample evaluation, while that sample can be opened. */
const sampleOpens = ({ entry }: Pick<Loaded, "entry">): boolean => entry.availability === "sample" && creditOracleSampleState() === "sample";

function usabilityOf(page: Loaded): UseAnswer {
  const { entry, register, run, views } = page;
  if (!register.loaded) return { answer: "No.", text: USE_UNKNOWN };
  if (run.calculator) return { answer: "Yes, with a separate calculator.", text: `${run.calculator.text} ${runGlance(run)}` };
  const own = "You cannot run it on your own numbers.";
  if (sampleOpens(page)) return { answer: "No, but there is a sample to read.", text: `The sample evaluation uses made-up data. ${own} ${runGlance(run)}` };
  const read = entry.availability === "sample" ? "Its sample evaluation can’t be opened right now." : `You can read how it works and see its ${views.length > 0 ? "recorded results" : "limits"} here.`;
  return { answer: "No, you can only read about it.", text: `${read} ${own} ${runGlance(run)}` };
}

const several = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;
const listed = (items: readonly string[]): string => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

function evidenceOf({ evidence, measured, passed: means }: Loaded): EvidenceAnswer {
  const { label, tone } = evidence.headline, { count, outcomes, note } = measured.statistics.tests;
  const passed = measured.tests.filter((test) => test.outcome === "passed").length;
  const words = outcomes.map((item) => `${item.count} ${item.outcome === null ? "without a recorded outcome" : item.outcome.replaceAll("_", " ")}`);
  return {
    label, tone, sentence: evidence.sentence.replace(`Recorded evidence: ${label}. `, ""),
    tests: count === 0 ? note ?? NO_TEST : `${several(count, "test")} on record: ${listed(words)}.`,
    stored: tone !== "absent" || passed === 0 ? null
      : passed === 1 ? "The stored test that passed is not yet part of the register’s evidence." : "The stored tests that passed are not yet part of the register’s evidence.",
    passed: passed > 0 || tone === "passed" ? means : null,
  };
}

/** The first rule that applies: the calculator, the sample, the recorded rows, the worked example, the method, what is missing. */
export function mainLinkOf(page: Pick<Loaded, "address" | "entry" | "record" | "views">): MainLink {
  const { address, entry, record, views } = page;
  if (entry.availability === "run") return { kind: "calculator", label: "Open the public calculator", href: `/explore/models/${entry.slug}#try` };
  if (sampleOpens(page)) return address === "public" ? { kind: "sample", label: "See the sample record", href: `#${SAMPLE_ANCHOR}` }
    : { kind: "sample", label: "Open the sample evaluation", href: SAMPLE_EVALUATION.href };
  if (views.length > 0) return { kind: "results", label: "See the recorded results", href: `#${partAnchor("charts")}` };
  if (record.example.state === "recorded") return { kind: "example", label: "Read the worked example", href: `#${EXAMPLE_ANCHOR}` };
  if (record.method.state === "recorded") return { kind: "method", label: "Read how it works", href: `#${partAnchor("method")}` };
  return { kind: "missing", label: "Read what is missing", href: `#${partAnchor("limits")}` };
}

/* ---------- what a visitor can do now ---------- */

export type ModelAction = Readonly<{
  id: "read" | "rows" | "download" | "run" | "keep" | "deploy";
  action: string;
  state: "available" | "separate" | "not_available";
  why: string;
  link: Readonly<{ label: string; href: string }> | null;
}>;
/** The words of a state. Print them; an icon or a colour only repeats them. */
export const ACTION_STATES: Readonly<Record<ModelAction["state"], string>> = Object.freeze({
  available: "Available", separate: "Separate calculator", not_available: "Not available",
});

/** Each action with its state and the reason. `download` says whether the charts of this page can hand out their rows as a file. */
export function modelActions({ entry, views, register, run, main }: ModelPageView, download: boolean): readonly ModelAction[] {
  const to = (id: ModelPartId) => ({ label: partTitle(id), href: `#${partAnchor(id)}` });
  const rows = views.length > 0;
  return [
    { id: "read", action: "Read about the model", state: "available", why: "Everything on this page is open to read.", link: null },
    rows ? { id: "rows", action: "See recorded results", state: "available", why: `${several(views.length, "view")} of recorded rows, each with its source.`, link: to("charts") }
      : { id: "rows", action: "See recorded results", state: "not_available", why: "No table of recorded results exists for this model.", link: null },
    { id: "download", action: "Download the rows", state: rows && download ? "available" : "not_available", link: null,
      why: !rows ? "There are no rows." : download ? "Each chart offers its rows as a file, with every recorded digit." : "This page has no file to download. The rows stand in the tables under Charts." },
    entry.availability === "run" ? { id: "run", action: "Run it on your own numbers", state: "separate", why: "The public calculator runs in your browser. The tests on this page did not measure it.", link: main }
      : { id: "run", action: "Run it on your own numbers", state: "not_available", link: to("technical"),
        why: register.loaded ? "No service on this site can start this model. The technical record lists what is missing." : USE_UNKNOWN },
    { id: "keep", action: "Save or share a result", state: "not_available", why: "No run of this model exists on this site, so there is no result to save or share.", link: null },
    { id: "deploy", action: "Deploy it", state: "not_available", why: run.sentence, link: to("deployment") },
  ];
}

/* ---------- one model ---------- */

export type ModelPageView = Readonly<{
  address: ModelAddress;
  entry: InventoryEntry;
  record: ModelRecord;
  /** The charts and tables of recorded rows. Each view carries the agreed name of its test. */
  views: readonly ChartView[];
  /** The sentence to print when there is no view, otherwise null. */
  noViews: string | null;
  /** Tests and measures carry the agreed names, so the name of a test is never null. */
  measured: Omit<MeasuredModel, "tests"> & Readonly<{ tests: readonly (RecordedTest & Readonly<{ name: string }>)[] }>;
  run: ModelRunState;
  evidence: ModelEvidence;
  register: RegisterRecord;
  /** What "passed" means on this page. It says "made-up" only of cases that a record calls made up. */
  passed: string;
  /** Records behind charts that stand in no list of tests and are counted nowhere, each once. */
  chartOnly: readonly Readonly<{ name: string; outcome: ChartView["test"]["outcome"]; label: string }>[];
  lead: LeadText;
  /** The written summary, when the page leads with a question instead. Null when there is nothing more to print. */
  summary: string | null;
  /** Says where the summary is out of date. Print it with the summary. Null for every other model. */
  summaryNote: string | null;
  /** Whether the summary stands on the first screen, beside a question that was not written for readers of this site. */
  summaryFirst: boolean;
  /** The example question that GeFi wrote for this model, and what the record says to it. */
  asked: ExampleQuestion;
  outputs: OutputAnswer;
  use: UseAnswer;
  answer: EvidenceAnswer;
  main: MainLink;
  /** The page of the same model on the other address. */
  other: Readonly<{ label: string; href: string }>;
}>;

/**
 * Everything the page of one model shows, for a catalogue slug, the slug of a public page or a model id. Loads the files
 * of that model alone. `source` is the evidence register; null stands for a register that could not be read.
 */
export async function loadModelPage(key: string, address: ModelAddress, source: RegisterFile | null = MODEL_EVIDENCE_REGISTER): Promise<ModelPageView> {
  const record = await loadModelRecord(key), entry = record && findEntry(record.slug);
  if (!record || !entry) throw new Error(`model_page_model_unknown:${key}`);
  const recorded = (await loadModelCharts(record.id))?.views ?? [];
  const measured = await measuredModel(record.id, recorded, source);
  const names = testNames(measured.tests, recorded);
  const views = recorded.map((view) => withTestName(view, recorded, names));
  const passedLabels = [
    ...[measured.accuracy, measured.portfolio, measured.speed].flatMap(({ measures }) => measures)
      .filter(({ test, rows }) => [test.outcome, ...rows.map(({ outcome }) => outcome)].some((outcome) => outcomeWord(outcome?.text) === "passed")).map(({ data }) => data.label),
    ...recorded.filter(({ test }) => test.outcome === "passed").map(({ data }) => data.label),
  ];
  const loaded: Loaded = {
    address, entry, record, run: modelRunState(record.slug), evidence: modelEvidenceFor(record.slug, source), register: registerRecordFor(record.slug, source),
    views, passed: passedMeans(passedLabels),
    measured: {
      ...measured, accuracy: withNames(measured.accuracy, names), portfolio: withNames(measured.portfolio, names), speed: withNames(measured.speed, names),
      tests: measured.tests.map((test) => ({ ...test, name: names.get(test.id)! })),
    },
  };
  const summary = outdated(record, address) ? undefined : (leads as Readonly<Record<string, string>>)[record.slug];
  const lead = leadOf(record, summary);
  const answer = evidenceOf(loaded), shown = lead.kind === "question" ? summary ?? null : null;
  const unlisted = views.filter((view) => testIdOf(view, [...names.keys()]) === null).map(({ test: { name, outcome } }) => ({ name, outcome, label: outcomeLabel(outcome) }));
  return {
    ...loaded,
    chartOnly: unlisted.filter(({ name, outcome }, at) => unlisted.findIndex((other) => other.name === name && other.outcome === outcome) === at),
    noViews: recorded.length > 0 ? null : noChartReason(record.id) ?? "No chart: no recorded rows were found for this model.",
    lead, summary: shown, summaryNote: shown !== null && record.id === "GF-M01" ? `This summary is out of date where it speaks of accuracy studies. ${answer.tests}` : null, summaryFirst: needsSummary(record, summary),
    asked: exampleQuestionFor(record.id), outputs: outputsOf(record), use: usabilityOf(loaded), answer, main: mainLinkOf(loaded),
    other: address === "public" ? { label: "Open this model in the workspace", href: `/models/${record.slug}` }
      : { label: "Open the public page of this model", href: `/explore/models/${entry.slug}` },
  };
}
