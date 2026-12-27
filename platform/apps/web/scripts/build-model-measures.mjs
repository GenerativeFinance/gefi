/**
 * Builds the recorded measures of the model pages, from committed files only.
 *
 *   node scripts/build-model-measures.mjs           writes one file per model and the index, and prints the totals
 *   node scripts/build-model-measures.mjs --check   fails when a committed output differs from its sources
 *
 * `model-measure-sources.json` says which recorded values a measure uses, and holds the sentences written by hand. It
 * holds no recorded value: every value, count, date, quoted text, outcome and sha256 in an output is read here from its
 * source file, with the digits that stand there. Nothing is averaged, rounded or converted.
 *
 * "file:place" names a place in a file. In a JSON file a place reads like `cases[0].observed.points`. A key that is not a
 * plain name stands in quotes: `metrics["variance-reduction"].value`. In the definitions, `[id=x]` picks the one element
 * with that id, and the outputs hold its position. In a Markdown file a place is the start of a heading, or the start of
 * a heading and the name of a value below it: `GF-M88, simulation-runtime`. `{ at, words }` quotes a part of a longer
 * text, and the words must stand there. In any other text file the place is `text`, and the output holds the line.
 *
 * Five things are found by a rule and never listed by hand: the studies whose results the evidence register has not
 * read, the attempts at a study that the register does not keep, the test files of a model that the register does not
 * list, the worked examples in them that record a time, and the tests that did not pass and that no measure uses. The
 * build stops when one of the last has no sentence that says why.
 *
 * A measure also says by a rule when its test used an older version of the model than the newest declared one, or a
 * program that is no declared version.
 */
import "./ts-extension-hook.mjs";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
export const DEFINITIONS_PATH = "platform/apps/web/scripts/model-measure-sources.json";
export const REGISTER_PATH = "platform/docs/financial/model-evidence-register.json";
export const MEASURES_FOLDER = "platform/apps/web/src/lib/site/model-measures";
const EVALUATION = "platform/evaluation";
const EXAMPLES = "platform/services/quant-engine/tests";
const VERSIONS = "platform/services/quant-engine/declarations";
export const measureFile = (model) => `${model.toLowerCase()}.json`;

/* ---------- the shape of the definitions ---------- */

const Text = z.string().trim().min(1);
/** "file:place", such as "result:contract.states.computation". */
const Ref = z.string().regex(/^[a-z][a-zA-Z0-9]*:.+$/);
const Quote = z.union([Ref, z.strictObject({ at: Ref, words: Text })]);
const Facts = z.record(Text, Quote);
/** A recorded part names the records behind it. A part that no record holds says so in one sentence. */
const Part = z.union([z.strictObject({ text: Text.optional(), facts: Facts }), z.strictObject({ absent: Text })]);
const Column = z.strictObject({
  role: z.enum(["model", "baseline", "other", "difference", "ratio", "limit", "detail"]), label: Text, value: Ref,
  unit: Text.optional(),
  /** The place that holds both ends of the range: `lower` and `upper`, or a list of two. */
  range: Ref.optional(),
});
const Row = z.strictObject({
  label: Text,
  /** Words that replace `{name}` in every reference of this row. */
  with: z.record(z.string(), z.string()).optional(),
  unit: Text.optional(), about: Facts.optional(), outcome: Ref.optional(), note: Text.optional(),
  /** Why the record holds no value, for a row with a null. */
  missing: Text.optional(),
  figures: z.array(Column).optional(),
});
const Better = { side: z.enum(["lower", "higher", "nearer"]).nullable(), because: Text };
const Shared = {
  id: Text, title: Text, metric: Text, meaning: Text.optional(), better: z.strictObject(Better).optional(), test: Text,
  units: z.record(Text, z.array(Quote)), columns: z.array(Column).optional(), rows: z.array(Row).min(1),
  baseline: Part, sample: Part, range: Part.optional(), notes: z.array(Text).optional(),
  /** Limits in the words of the record. The ones that stand in its list of things not measured get a place of their own in the output. */
  limits: z.array(Quote).optional(),
};
const Measure = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("accuracy"), ...Shared }),
  z.strictObject({ kind: z.literal("portfolio"), ...Shared, costs: Part, period: Part }),
  z.strictObject({ kind: z.literal("speed"), ...Shared, basis: z.enum(["benchmark", "document"]), covers: z.strictObject({ text: Text, stated: Quote }), machine: Part, runs: Part }),
]);
const Test = z.strictObject({
  name: Text, protocol: Text.optional(), outcome: Quote.nullable(), otherAttempts: Facts.optional(), note: Text.optional(),
  /** Where the record says that its data is made up, or null when it says nothing about the origin. */
  data: Quote.nullable(),
  tested: Part,
});
/** A path, or a path with the reason for citing a file that does not name the model. */
const File = z.union([Text, z.strictObject({ path: Text, because: Text })]);
const Explanation = { name: Text, note: Text, file: Text, at: Text, words: Text };
const FileName = z.string().regex(/^[a-z][a-zA-Z0-9]*$/);
const ModelId = z.string().regex(/^GF-M\d{2}$/);
const Definitions = z.strictObject({
  $comment: Text, schema: z.literal("gefi.web.model-measure-sources.v1"),
  metrics: z.record(Text, z.strictObject({ meaning: Text, ...Better })),
  models: z.record(ModelId, z.strictObject({
    files: z.record(FileName, File), tests: z.record(Text, Test), measures: z.array(Measure),
    /** Recorded figures that are not shown, each with the reason. */
    leftOut: z.array(Text).optional(),
  }).refine((model) => model.measures.length + (model.leftOut?.length ?? 0) > 0, "nothing_defined")),
  /** Recorded reasons why a kind of measure does not exist, for models without such a measure. */
  reasons: z.record(ModelId, z.partialRecord(z.enum(["accuracy", "portfolio", "speed"]), z.strictObject({ file: Text, at: Text, reason: Text }))),
  /** The sentences for worked examples that record a time, and one plain name per file. */
  examples: z.strictObject({
    files: z.record(FileName, File), title: Text, metric: Text, unit: Text, column: Text, row: Text,
    /** A label and the field of a case. A field that the file does not hold for a case is left out. */
    facts: z.record(Text, Text),
    covers: z.strictObject({ text: Text, stated: Quote }), runs: Part, sample: Part, notes: z.array(Text), names: z.record(Text, Text),
  }),
  /** One plain name for each study whose results the evidence register has not read. */
  unread: z.record(Text, Text),
  /** A plain name and a sentence for each test file that records something other than "passed", with the words behind the sentence. */
  testFiles: z.record(Text, z.strictObject(Explanation)),
  /** The same for each registered test that did not pass and that no measure uses. The register or the result file holds the outcome. */
  explained: z.record(Text, z.strictObject(Explanation)),
  /** The roles that a version file may name as owner. Any other text stops the build, so that no person's name gets through. */
  roles: z.array(Text),
});

export function parseDefinitions(raw) {
  const read = Definitions.safeParse(raw);
  if (read.success) return read.data;
  const { path, message } = read.error.issues[0];
  throw new Error(`model_measure_sources_shape:${path.join(".")}:${message}`);
}

/* ---------- reading a record without losing a digit ---------- */

/** A number with the digits of its file: 0.10 stays 0.10. */
class Digits {
  constructor(text) { this.text = text; }
}

const parseExact = (text) => JSON.parse(text, (_key, value, context) => {
  if (typeof value !== "number") return value;
  if (typeof context?.source !== "string") throw new Error("model_measures_runtime_cannot_keep_digits");
  return new Digits(context.source);
});

/** The recorded text of a number, a text, a yes or no, or a numerator with its denominator. Undefined for anything else. */
function recordedText(value) {
  if (value === null) return null;
  if (value instanceof Digits) return value.text;
  if (typeof value === "string" || typeof value === "boolean") return String(value);
  if (typeof value !== "object" || !Object.hasOwn(value, "numerator") || !Object.hasOwn(value, "denominator")) return undefined;
  const [top, bottom] = [recordedText(value.numerator), recordedText(value.denominator)];
  return top === null || bottom === null ? null : `${top}/${bottom}`;
}

const STEP = /(?:^|\.)([A-Za-z_]\w*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]|\[([A-Za-z_]\w*)=([^\]]+)\]/y;
function stepsOf(place) {
  const steps = [];
  STEP.lastIndex = 0;
  while (STEP.lastIndex < place.length) {
    const found = STEP.exec(place);
    if (!found) throw new Error(`model_measures_place_unreadable:${place}`);
    const [, name, index, quoted, field, wanted] = found;
    steps.push(field !== undefined ? { field, wanted } : { key: index !== undefined ? Number(index) : name ?? JSON.parse(quoted) });
  }
  return steps;
}
const placeOf = (keys) => keys.map((key, index) => typeof key === "number" ? `[${key}]` : !/^[A-Za-z_]\w*$/.test(key) ? `[${JSON.stringify(key)}]` : index === 0 ? key : `.${key}`).join("");

/** Follows a place in a JSON file. Undefined where the file holds nothing. */
function follow(root, place) {
  let value = root;
  const keys = [];
  for (const { key: named, field, wanted } of stepsOf(place)) {
    const matches = field === undefined || !Array.isArray(value) ? [] : value.flatMap((item, index) => recordedText(item?.[field] ?? null) === wanted ? [index] : []);
    const key = field === undefined ? named : matches.length === 1 ? matches[0] : undefined;
    const held = Array.isArray(value) ? Number.isInteger(key) && key < value.length
      : value !== null && typeof value === "object" && !(value instanceof Digits) && typeof key === "string" && Object.hasOwn(value, key);
    if (!held) return undefined;
    value = value[key];
    keys.push(key);
  }
  return { value, place: placeOf(keys) };
}

/** Each heading of a Markdown file without its marks, and the text from that heading to the next one. */
function sectionsOf(text) {
  const sections = [];
  for (const line of text.split("\n")) {
    const title = /^#+ (.+)$/.exec(line)?.[1].replace(/[*`]/g, "");
    if (title !== undefined) sections.push({ heading: title, text: `${title}\n` });
    else if (sections.length > 0) sections.at(-1).text += `${line}\n`;
  }
  return sections;
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A value below a heading, such as "`mean-error` = 0.25 seconds (n=4)", as its digits, its unit and its count. */
function documentItem(section, name) {
  const found = [...section.text.matchAll(new RegExp(`\`${escaped(name)}\` = (\\S+) ([^;()]+?)(?: \\(n=(\\d+)\\))?[;.](?=\\s)`, "g"))];
  return found.length === 1 ? { value: found[0][1], unit: found[0][2], count: found[0][3] ?? null } : undefined;
}

/** The publishers whose values are not cleared for display, by their short and full names. Some records spell the name out or hold only a web address. */
const RESTRICTED = /\b(?:ECB|USDA|NOAA)\b|European Central Bank|Department of Agriculture|National Oceanic/i;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** The files that one output cites, numbered in the order in which it first cites them. */
function citations() {
  const sources = [];
  const cite = ({ path, sha256: digest }) => {
    const index = sources.findIndex((source) => source.path === path);
    return index >= 0 ? index : sources.push({ path, sha256: digest }) - 1;
  };
  return { sources, cite };
}

/** Opens the files of one model, and turns a reference into a recorded text with its source and place. */
function readerFor(model, files, read, refuse, cite) {
  const opened = new Map();
  const named = new RegExp(`(?<![a-z])gf-?m${model.slice(4)}(?!\\d)`, "i");
  const open = (name) => {
    if (opened.has(name)) return opened.get(name);
    const definition = Object.hasOwn(files, name) ? files[name] : refuse(`file_not_named:${name}`);
    const path = typeof definition === "string" ? definition : definition.path;
    let text;
    try { text = read(path); } catch { refuse(`source_missing:${path}`); }
    const markdown = path.endsWith(".md");
    // ECB, USDA and NOAA values are not cleared for display.
    if (RESTRICTED.test(text)) refuse(`source_not_cleared:${path}`);
    if (typeof definition === "string" && !markdown && !named.test(path) && !named.test(text)) refuse(`source_of_another_model:${path}`);
    const file = { path, sha256: sha256(text), text, root: path.endsWith(".json") ? parseExact(text) : null, sections: markdown ? sectionsOf(text) : null };
    opened.set(name, file);
    return file;
  };
  const refer = (ref) => {
    const cut = ref.indexOf(":");
    const file = open(ref.slice(0, cut));
    const place = ref.slice(cut + 1);
    if (file.root !== null) {
      const found = follow(file.root, place) ?? refuse(`place_missing:${ref}`);
      return { file, ...found, text: recordedText(found.value) };
    }
    if (file.sections === null) return place === "text" ? { file, place, value: file.text, text: file.text } : refuse(`place_unreadable:${ref}`);
    const [start, name, part = "value"] = place.split(", ");
    const sections = file.sections.filter(({ heading }) => heading.startsWith(start));
    if (sections.length !== 1) refuse(`heading_not_found_once:${ref}`);
    const [section] = sections;
    if (name === undefined) return { file, place: section.heading, value: section.text, text: section.text };
    const text = documentItem(section, name)?.[part] ?? refuse(`place_missing:${ref}`);
    return { file, place: `${section.heading}, ${name}`, value: text, text };
  };
  const statement = (quote) => {
    const { at, words } = typeof quote === "string" ? { at: quote } : quote;
    const { file, place, text } = refer(at);
    if (typeof text !== "string" || text.trim() === "") refuse(`statement_is_not_a_text:${at}`);
    if (words === undefined) return { text, source: cite(file), place };
    // A quote may run over a line end of its file. The output keeps the words with single spaces.
    const found = [...text.matchAll(new RegExp(words.split(/\s+/).map(escaped).join("\\s+"), "g"))];
    if (found.length === 0) refuse(`words_not_in_record:${at}:${words}`);
    if (place !== "text") return { text: words, source: cite(file), place };
    if (found.length !== 1) refuse(`words_not_found_once:${at}:${words}`);
    return { text: words, source: cite(file), place: `line ${text.slice(0, found[0].index).split("\n").length}` };
  };
  return { refer, statement, cite, unused: () => Object.keys(files).filter((name) => !opened.has(name)) };
}

/* ---------- one measure ---------- */

const fill = (value, words) => {
  if (typeof value === "string") return value.replace(/\{([a-zA-Z]\w*)\}/g, (whole, name) => Object.hasOwn(words, name) ? words[name] : whole);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item, words)]));
};
/** The other attempts at one study, each with a label. Several attempts of one kind are numbered. */
const attemptFacts = (attempts) => attempts.map((attempt) => {
  const { trial, text, source, place } = attempt;
  const same = attempts.filter((item) => item.trial === trial);
  const number = same.length === 1 ? "" : ` ${same.indexOf(attempt) + 1}`;
  return { label: trial ? `Trial run${number} during development` : `Earlier attempt${number}`, text, source, place };
});
/** Words by which a record says that its data is made up. */
const SAYS_MADE_UP = /synthetic|fictional|invented|hand-authored|hand-constructed|authored|generated/i;

function buildMeasure(definition, { tests, attempts, metrics, reader, constants, fail }) {
  const { refer, statement, cite } = reader;
  const facts = (quotes = {}) => Object.entries(quotes).map(([label, quote]) => ({ label, ...statement(quote) }));
  const part = (value) => "absent" in value ? { state: "absent", sentence: value.absent } : { state: "recorded", text: value.text ?? null, facts: facts(value.facts) };
  const test = tests[definition.test] ?? fail(`test_unknown:${definition.test}`);
  const metric = metrics[definition.metric] ?? fail(`metric_unknown:${definition.metric}`);
  const units = Object.keys(definition.units);

  const outcome = test.outcome === null ? null : statement(test.outcome);
  const stated = test.data === null ? null : statement(test.data);
  if (stated && !SAYS_MADE_UP.test(stated.text)) fail(`data_label_not_in_record:${stated.text}`);
  const rows = definition.rows.map((row) => {
    const words = row.with ?? {};
    const figures = [...definition.columns ?? [], ...row.figures ?? []].map((column) => {
      const { file, place, text } = refer(fill(column.value, words));
      if (text === undefined) fail(`value_is_not_a_number:${row.label}:${column.label}`);
      let range = null;
      if (column.range !== undefined && text !== null) {
        const held = refer(fill(column.range, words));
        if (held.file !== file) fail(`range_in_another_file:${row.label}:${column.label}`);
        const [low, high] = Array.isArray(held.value) ? held.value : [held.value?.lower ?? null, held.value?.upper ?? null];
        range = { low: recordedText(low ?? null), high: recordedText(high ?? null), place: held.place };
        if (typeof range.low !== "string" || typeof range.high !== "string") fail(`range_missing:${row.label}:${column.label}`);
      }
      return {
        role: column.role, label: column.label, value: text, unit: column.unit ?? row.unit ?? (units.length === 1 ? units[0] : fail(`unit_missing:${row.label}:${column.label}`)),
        range, source: cite(file), place, missing: text === null ? row.missing ?? fail(`missing_value_without_reason:${row.label}:${column.label}`) : null,
      };
    });
    if (row.missing !== undefined && figures.every((figure) => figure.value !== null)) fail(`reason_not_used:${row.label}`);
    return {
      label: row.label, figures, about: facts(fill(row.about ?? {}, words)),
      outcome: row.outcome === undefined ? null : statement(fill(row.outcome, words)), note: row.note ?? null,
    };
  });
  const madeUp = stated !== null;
  const limits = (definition.limits ?? []).map(statement);
  const measure = {
    id: definition.id, kind: definition.kind, title: definition.title,
    meaning: definition.meaning ?? metric.meaning,
    better: definition.better ?? { side: metric.side, because: metric.because },
    test: { id: definition.test, name: test.name, protocol: test.protocol ?? null, outcome, otherAttempts: [...attemptFacts(attempts.filter(({ study }) => study === definition.test)), ...facts(test.otherAttempts)], note: test.note ?? null },
    data: { label: madeUp ? constants.MADE_UP_DATA : constants.ORIGIN_NOT_STATED, stated },
    units: Object.entries(definition.units).map(([label, quotes]) => ({ label, stated: quotes.map(statement) })),
    rows,
    baseline: part(definition.baseline), sample: part(definition.sample), range: part(definition.range ?? { absent: constants.NO_RANGE }), tested: part(test.tested),
    ...(definition.kind === "portfolio" ? { costs: part(definition.costs), period: part(definition.period), notice: madeUp ? constants.MADE_UP_PRICES : null } : {}),
    ...(definition.kind === "speed" ? {
      basis: definition.basis, covers: { text: definition.covers.text, stated: statement(definition.covers.stated) }, machine: part(definition.machine), runs: part(definition.runs),
    } : {}),
    notes: definition.notes ?? [], limits: limits.filter(({ place }) => !constants.isGapPlace(place)), notMeasured: limits.filter(({ place }) => constants.isGapPlace(place)),
  };
  const short = constants.shortFormNote(measure);
  return short === null ? measure : { ...measure, notes: [...measure.notes, short] };
}

/* ---------- what is found by a rule ---------- */

const OUTCOMES = ["not_run", "blocked", "failed", "passed", "inconclusive"];
const readCommitted = (path) => readFileSync(join(repository, path), "utf8");
const listCommitted = (path) => readdirSync(join(repository, path), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile()).map((entry) => `${path}/${join(entry.parentPath, entry.name).slice(join(repository, path).length + 1)}`).sort();

/** The models that a record names where it first names any. A deeper level may quote the result of another model. */
function modelsNamed(root) {
  for (let level = [root]; level.length > 0; level = level.flatMap((item) => Object.values(item)).filter((item) => item !== null && typeof item === "object")) {
    const named = new Set(level.map(({ model }) => model).filter((model) => typeof model === "string" && /^GF-M\d{2}$/.test(model)));
    if (named.size > 0) return [...named];
  }
  return [];
}

/** Every test file that names one model: its id, its path, that model, the recorded status and the worked examples. Files that name no model or several are left out. */
function testFilesIn(read, list) {
  return list(EXAMPLES).filter((path) => path.endsWith("-observed.json")).flatMap((path) => {
    const root = JSON.parse(read(path));
    const models = modelsNamed(root);
    const status = root.status ?? null;
    if (status !== null && !OUTCOMES.includes(status)) throw new Error(`model_measures_status_unknown:${path}:${status}`);
    return models.length === 1 ? [{ id: basename(path, "-observed.json"), path, model: models[0], status, cases: Array.isArray(root.cases) ? root.cases : [] }] : [];
  });
}

/** The other attempts at one study, in their order, each with the outcome that its own file records. */
function otherAttempts(study, read, cite, refuse) {
  return study.others.map(({ path, trial }) => {
    const text = read(path);
    const root = JSON.parse(text);
    const place = STATUS_PLACES.find((at) => typeof follow(root, at)?.value === "string") ?? refuse(`attempt_without_outcome:${path}`);
    return { study: study.studyId, trial, text: follow(root, place).value, source: cite({ path, sha256: sha256(text) }), place };
  });
}

/** The definition of the measure for one test file with worked examples that record a time. */
function exampleMeasure(example, shared, fail) {
  const name = shared.names[example.id] ?? fail(`example_without_name:${example.id}`);
  const about = (index) => Object.fromEntries(Object.entries(shared.facts).map(([label, field]) => [label, `cases[${index}].${field}`])
    .filter(([, place]) => follow(example, place) !== undefined).map(([label, place]) => [label, `example:${place}`]));
  return {
    id: `examples-${example.id}`, kind: "speed", title: shared.title.replace("{name}", name), metric: shared.metric, test: example.id,
    units: { [shared.unit]: [] }, basis: "example",
    rows: example.cases.flatMap((item, index) => item.executionWallSeconds === undefined ? [] : [{
      label: shared.row.replace("{number}", String(index + 1)), about: about(index),
      figures: [{ role: "model", label: shared.column, value: `example:cases[${index}].executionWallSeconds` }],
    }]),
    baseline: { absent: "No other method was timed." }, sample: shared.sample, covers: shared.covers, runs: shared.runs,
    machine: { absent: "The computer is not recorded. The file records only the Python version." }, notes: shared.notes,
  };
}

const VERSION_NAME = /^(.+)-(\d+\.\d+\.\d+)$/;
/** The fields in which a record names the program that it tested. */
const TESTED_FIELD = /^(modelVersion|extractorVersion|producer|producerVersions?|policy|subject|engine)$/;
/**
 * How the version behind a measure stands to the declared versions of the model: "older" when the records name a version
 * but not the newest declared one of the same name, "undeclared" when they name the tested program and it is no declared
 * version at all, else null. Two versions have the same name when they differ only in the number.
 */
export function testedVersion(records, declared) {
  const named = new Set(), tested = new Set();
  const nameOf = (version) => VERSION_NAME.exec(version)?.[1];
  const walk = (value, program) => {
    // One record writes "gefi_quant.runway.plan_runway@runway-1.0.0".
    const version = typeof value === "string" ? value.split("@").at(-1) : "";
    if (nameOf(version) !== undefined) for (const names of program ? [named, tested] : [named]) names.add(version);
    if (value !== null && typeof value === "object") for (const [field, item] of Object.entries(value)) walk(item, program || TESTED_FIELD.test(field));
  };
  records.forEach((record) => walk(record, false));
  const older = [...new Set([...named].map(nameOf))].some((name) => {
    const newest = declared.filter((version) => nameOf(version) === name).toSorted((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
    return newest !== undefined && !named.has(newest);
  });
  if (older) return "older";
  return declared.length > 0 && tested.size > 0 && ![...tested].some((version) => declared.includes(version)) ? "undeclared" : null;
}
/** The positions of every source that a built measure names. */
const sourcesOf = (value) => value === null || typeof value !== "object" ? []
  : Object.entries(value).flatMap(([key, item]) => key === "source" && typeof item === "number" ? [item] : sourcesOf(item));

/** The first text in the recorded input of a worked example that says "synthetic", or null when none does. */
function syntheticInput(value, keys) {
  if (typeof value === "string") return /synthetic/i.test(value) ? `example:${placeOf(keys)}` : null;
  if (value === null || typeof value !== "object") return null;
  for (const [key, item] of Array.isArray(value) ? value.entries() : Object.entries(value)) {
    const found = syntheticInput(item, [...keys, key]);
    if (found) return found;
  }
  return null;
}

/** The status fields of a result file, in the order in which the evidence register reads them, then two more that only unread files use. */
const STATUS_PLACES = ["status", "decision.status", "contract.states.computation", "syntheticOutcome", "overallStatus", "numericalStatus"];
/** A file of a development run, judged by its path inside the study's own folder. The name of that folder does not count. */
const isDevelopment = (path) => /\/development[-/.]/.test(path);

/** The outcome that the files of one unread study record, and every status that was read. */
function unreadStudy(study, name, read, list, cite, outcomes) {
  const base = `${EVALUATION}/results/`;
  const files = study.unread.flatMap((path) => path.endsWith("/") ? list(`${base}${path.slice(0, -1)}`) : [`${base}${path}`]).filter((file) => file.endsWith(".json"));
  const statuses = files.flatMap((file) => {
    const text = read(file);
    const root = JSON.parse(text);
    const place = STATUS_PLACES.find((at) => outcomes.includes(follow(root, at)?.value));
    if (place === undefined) return [];
    const recordedPlan = root.protocolSha256 ?? root.protocol?.sha256;
    const use = typeof recordedPlan === "string" && recordedPlan !== study.planSha256 ? "other_plan" : isDevelopment(file.slice(base.length)) ? "development" : "result";
    return [{ text: follow(root, place).value, place, use, file, sha256: sha256(text) }];
  });
  const results = statuses.filter(({ use }) => use === "result");
  const deciding = new Set((results.length > 0 ? results : statuses.filter(({ use }) => use === "development")).map(({ text }) => text));
  const outcome = deciding.size === 1 ? [...deciding][0] : null;
  return {
    id: study.studyId, name, outcome,
    reason: outcome !== null ? null : deciding.size > 1 ? "Its result files record different outcomes, so no single outcome is given."
      : statuses.length > 0 ? "Its only recorded outcome belongs to another test plan, so none is given for this study." : "Its result files record no outcome.",
    read: statuses.map(({ text, place, use, file, sha256: digest }) => ({ text, source: cite({ path: file, sha256: digest }), place, use })),
    filesRead: files.length,
  };
}

/** The day on which each registered study's plan was registered, where the plan records one. */
function testDates(plans, read) {
  return Object.fromEntries(plans.flatMap(({ studyId, plan: path }) => {
    const text = read(path);
    const root = JSON.parse(text);
    const place = ["registeredAt", "registeredDate", "registration.declaredAt"].find((at) => /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(String(follow(root, at)?.value ?? "")));
    return place === undefined ? [] : [[studyId, { text: follow(root, place).value, path, sha256: sha256(text), place }]];
  }).sort(([a], [b]) => a < b ? -1 : 1));
}

/** The owner roles that version files record. A role that is not on the list stops the build. */
function ownerRoles(rows, roles, read, list) {
  const models = new Map(rows.flatMap((row) => row.declaredVersions.map(({ version }) => [version, row.experimentId])));
  const found = {};
  for (const path of list(VERSIONS)) {
    if (!path.endsWith(".json")) continue;
    const text = read(path);
    const { owner } = JSON.parse(text);
    if (owner === undefined || /^unassigned\b/i.test(String(owner))) continue;
    if (!roles.includes(owner)) throw new Error(`model_measures_owner_is_not_a_known_role:${path}`);
    const version = basename(path, ".json");
    const model = models.get(version);
    if (!model) throw new Error(`model_measures_owner_of_unknown_version:${path}`);
    (found[model] ??= []).push({ role: owner, version, path, sha256: sha256(text), place: "owner" });
  }
  return Object.fromEntries(Object.entries(found).sort(([a], [b]) => a < b ? -1 : 1));
}

/* ---------- all models ---------- */

/**
 * Every file by model id, and the small tables of the index. `read` gives the text of a repository path, `list` every
 * file below one, and `studies` what the register's own reader finds in the plans and results.
 */
export async function buildModelMeasures({
  read = readCommitted, list = listCommitted, definitions = parseDefinitions(JSON.parse(read(DEFINITIONS_PATH))), studies,
} = {}) {
  const constants = await import("../src/lib/site/model-measure.ts");
  const found = studies ?? await findStudies();
  const { models: rows } = JSON.parse(read(REGISTER_PATH));
  const testFiles = testFilesIn(read, list);
  const timed = testFiles.filter(({ cases }) => cases.some((item) => item.executionWallSeconds !== undefined));
  for (const id of Object.keys(definitions.examples.names)) if (!timed.some((example) => example.id === id)) throw new Error(`model_measures_example_name_not_used:${id}`);
  for (const id of Object.keys(definitions.unread)) if (!found.some((study) => study.studyId === id)) throw new Error(`model_measures_unread_name_of_unknown_study:${id}`);
  for (const id of [...Object.keys(definitions.models), ...Object.keys(definitions.reasons)]) if (!rows.some((row) => row.experimentId === id)) throw new Error(`model_measures_model_not_in_register:${id}`);
  const metricsUsed = new Set();
  const notesUsed = new Set();
  const files = {};
  for (const row of rows) {
    const model = row.experimentId;
    const refuse = (reason) => { throw new Error(`model_measures:${model}:${reason}`); };
    /** The plain name, the sentence and the recorded words behind it for one test. */
    const explanation = (id, { name, note, file, at, words }, cite) => {
      notesUsed.add(id);
      return { name, note, stated: readerFor(model, { file }, read, refuse, cite).statement({ at: `file:${at}`, words }) };
    };
    const definition = definitions.models[model] ?? { files: {}, tests: {}, measures: [], leftOut: [] };
    const own = timed.filter((example) => example.model === model);
    const unread = found.filter((study) => study.unread.length > 0 && study.model === model);
    const { sources, cite } = citations();
    const attempts = found.filter((study) => study.model === model).flatMap((study) => otherAttempts(study, read, cite, refuse));
    const listed = new Set([...row.referenceStudies, ...row.registeredStudies].map((study) => study.studyId));
    const unlisted = testFiles.filter((file) => file.model === model && !listed.has(file.id)).map(({ id, path, status }) => {
      const source = cite({ path, sha256: sha256(read(path)) });
      const known = definitions.testFiles[id] ?? (status === null || status === "passed" ? null : refuse(`test_file_without_note:${id}`));
      const { name, note, stated } = known === null ? { name: null, note: null, stated: null } : explanation(id, known, cite);
      return { id, name, text: status, source, place: status === null ? null : "status", note, stated };
    });
    // A test that did not pass and that no measure explains needs a sentence of its own.
    const unexplained = (tests) => tests.filter(({ id, outcome }) => outcome && outcome !== "passed" && !definition.measures.some((item) => item.test === id)).map(({ id }) => id);
    const notPassed = unexplained([
      ...(row.experiment ? [{ id: model, outcome: row.experiment.status }] : []), ...row.referenceStudies.map(({ studyId, status }) => ({ id: studyId, outcome: status })),
      ...row.registeredStudies.map(({ studyId, outcome }) => ({ id: studyId, outcome: outcome?.recordedStatus })),
    ]);
    if (definition.measures.length + own.length + unread.length + attempts.length + unlisted.length + notPassed.length === 0) continue;

    const measure = (item, tests, reader) => {
      metricsUsed.add(item.metric);
      const built = buildMeasure(item, { tests, attempts, metrics: definitions.metrics, reader, constants, fail: (reason) => refuse(`${item.id}:${reason}`) });
      const records = [...new Set(sourcesOf(built))].map((source) => sources[source].path).filter((path) => path.endsWith(".json")).map((path) => JSON.parse(read(path)));
      const tested = testedVersion(records, row.declaredVersions.map(({ version }) => version));
      return tested ? { ...built, notes: [...built.notes, tested === "older" ? constants.OLDER_VERSION_NOTE : constants.UNDECLARED_VERSION_NOTE] } : built;
    };
    const reader = readerFor(model, definition.files, read, refuse, cite);
    const measures = definition.measures.map((item) => measure(item, definition.tests, reader));
    for (const id of Object.keys(definition.tests)) if (!definition.measures.some((item) => item.test === id)) refuse(`test_not_used:${id}`);
    for (const name of reader.unused()) refuse(`file_not_used:${name}`);
    for (const example of own) {
      const shared = definitions.examples;
      const test = {
        [example.id]: {
          name: `Worked examples: ${shared.names[example.id]}`, outcome: "example:status", data: syntheticInput(example.cases[0].input, ["cases", 0, "input"]),
          tested: { absent: "The file records no date." },
        },
      };
      measures.push(measure(exampleMeasure(example, shared, refuse), test, readerFor(model, { ...shared.files, example: example.path }, read, refuse, cite)));
    }
    const studiesRead = unread.map((study) => {
      const name = definitions.unread[study.studyId] ?? refuse(`unread_study_without_name:${study.studyId}`);
      for (const other of [definition.tests, definitions.explained]) if ((other[study.studyId]?.name ?? name) !== name) refuse(`study_has_two_names:${study.studyId}`);
      return unreadStudy(study, name, read, list, cite, OUTCOMES);
    });
    const explained = [...notPassed, ...unexplained(studiesRead)].map((id) => ({ id, ...explanation(id, definitions.explained[id] ?? refuse(`failed_test_without_note:${id}`), cite) }));
    files[model] = constants.parseModelMeasures({
      schema: constants.MEASURES_SCHEMA, model, slug: row.slug, sources, measures, unread: studiesRead, attempts, testFiles: unlisted, explained, leftOut: definition.leftOut ?? [],
    }, model);
  }
  for (const name of Object.keys(definitions.metrics)) if (!metricsUsed.has(name)) throw new Error(`model_measures_metric_not_used:${name}`);
  for (const id of [...Object.keys(definitions.testFiles), ...Object.keys(definitions.explained)]) if (!notesUsed.has(id)) throw new Error(`model_measures_test_note_not_used:${id}`);

  const reasons = Object.fromEntries(Object.entries(definitions.reasons).map(([model, kinds]) => [model, Object.fromEntries(Object.entries(kinds).map(([kind, { file, at, reason }]) => {
    const refuse = (why) => { throw new Error(`model_measures:${model}:${kind}:${why}`); };
    if (files[model]?.measures.some((item) => item.kind === kind)) refuse("reason_for_a_measured_kind");
    const { sources, cite } = citations();
    const { text, place } = readerFor(model, { file }, read, refuse, cite).statement(`file:${at}`);
    return [kind, { text, ...sources[0], place, reason }];
  }))]));
  return { files, dates: testDates(found.filter((study) => study.model !== null), read), roles: ownerRoles(rows, definitions.roles, read, list), reasons };
}

/**
 * Every registered study with its plan, the result files that the register's reader leaves unread, and the attempts whose
 * outcome the register does not keep. `trial` is true for a run during development.
 */
export async function findStudies() {
  const { discoverRegisteredStudies } = await import("../../../ci/registered-studies.mts");
  const { studies, studiesWithoutAttempts } = await discoverRegisteredStudies({ protocols: join(repository, EVALUATION, "protocols"), results: join(repository, EVALUATION, "results") });
  const unread = new Map(studiesWithoutAttempts.map((study) => [study.studyId, study.unread]));
  return studies.map(({ studyId, catalogueExperimentId, protocolFile, resultsFolder, outcome, attempts }) => {
    const plan = `${EVALUATION}/protocols/${protocolFile}`;
    const others = attempts.filter(({ file }) => file !== outcome?.attempt).sort((a, b) => a.ordinal - b.ordinal)
      .map(({ file, stage }) => ({ path: `${EVALUATION}/results/${resultsFolder}/${file}`, trial: stage === "development" }));
    return { studyId, plan, planSha256: sha256(readCommitted(plan)), model: catalogueExperimentId, unread: unread.get(studyId) ?? [], others };
  }).sort((a, b) => a.studyId < b.studyId ? -1 : 1);
}

/* ---------- the texts of the outputs ---------- */

/** JSON with one line for each small entry, so that a change shows on the line of its value. */
function layout(value, indent = "") {
  const plain = (item) => item === null || typeof item !== "object";
  const line = JSON.stringify(value);
  if (plain(value) || line.length <= 200 || Object.values(value).every(plain)) return line;
  const inner = `${indent} `;
  const rows = Array.isArray(value) ? value.map((item) => layout(item, inner)) : Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${layout(item, inner)}`);
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return `${open}\n${rows.map((row) => inner + row).join(",\n")}\n${indent}${close}`;
}
export const measureText = (file) => `${layout(file)}\n`;

/** One line for each entry of a table. */
const table = (entries) => entries.map(([key, value]) => `  ${JSON.stringify(key)}: ${value},\n`).join("");
export const indexText = ({ files, dates, roles, reasons }) => `/**
 * Written by \`scripts/build-model-measures.mjs\`. Change \`scripts/model-measure-sources.json\` and run that script instead.
 *
 * One entry for each file, and three small tables that hold a line or two for some models or studies. Every entry names the
 * file, its sha256 and the place that it was read from. Server only. The imports are dynamic, so opening one model never
 * loads the figures or the tests of another, and nothing is read from disk at run time.
 */
import type { MeasureKind, OwnerRole, RecordedDate, RecordedReason } from "../model-measure.ts";

export const MEASURE_FILES: Readonly<Record<string, () => Promise<{ default: unknown }>>> = Object.freeze({
${table(Object.keys(files).map((model) => [model, `() => import("./${measureFile(model)}")`]))}});

/** The day on which the plan of a registered study was registered. A study that is not listed has no recorded date. */
export const TEST_DATES: Readonly<Record<string, RecordedDate>> = Object.freeze({
${table(Object.entries(dates).map(([key, value]) => [key, JSON.stringify(value)]))}});

/** The owner roles that version files record, by model. */
export const OWNER_ROLES: Readonly<Record<string, readonly OwnerRole[]>> = Object.freeze({
${table(Object.entries(roles).map(([key, value]) => [key, JSON.stringify(value)]))}});

/** Recorded reasons why a kind of measure does not exist, by model. */
export const RECORDED_REASONS: Readonly<Record<string, Readonly<Partial<Record<MeasureKind, RecordedReason>>>>> = Object.freeze({
${table(Object.entries(reasons).map(([key, value]) => [key, JSON.stringify(value)]))}});
`;

/** Every output by its file name. */
export const outputTexts = (built) => ({
  ...Object.fromEntries(Object.entries(built.files).map(([model, file]) => [measureFile(model), measureText(file)])), "index.ts": indexText(built),
});

/** The first difference between the committed folder and the built outputs, or null. */
export function staleMeasure(texts, committed, read) {
  const extra = committed.find((name) => !Object.hasOwn(texts, name));
  if (extra) return `unexpected:${extra}`;
  for (const [name, text] of Object.entries(texts)) {
    if (!committed.includes(name)) return `missing:${name}`;
    if (read(name) !== text) return `stale:${name}`;
  }
  return null;
}

/** Counts for the printed totals. They are counted here and written nowhere else. */
export function measureTotals({ files, dates, roles }) {
  const all = Object.values(files);
  const measures = all.flatMap((file) => file.measures);
  const figures = measures.flatMap((measure) => measure.rows.flatMap((row) => row.figures));
  const kind = (name) => all.filter((file) => file.measures.some((measure) => measure.kind === name)).length;
  return {
    files: all.length, accuracy: kind("accuracy"), portfolio: kind("portfolio"), speed: kind("speed"), measures: measures.length,
    rows: measures.reduce((sum, measure) => sum + measure.rows.length, 0),
    values: figures.filter((figure) => figure.value !== null).length, missing: figures.filter((figure) => figure.value === null).length,
    unread: all.reduce((sum, file) => sum + file.unread.length, 0), attempts: all.reduce((sum, file) => sum + file.attempts.length, 0),
    explained: all.reduce((sum, file) => sum + file.explained.length, 0), testFiles: all.reduce((sum, file) => sum + file.testFiles.length, 0), modelsWithTestFiles: all.filter((file) => file.testFiles.length > 0).length,
    sources: new Set(all.flatMap((file) => file.sources.map((source) => source.path))).size,
    dates: Object.keys(dates).length, roles: Object.keys(roles).length,
  };
}

const EMPTY = { files: {}, dates: {}, roles: {}, reasons: {} };
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = join(repository, MEASURES_FOLDER);
  const check = process.argv.includes("--check");
  if (!existsSync(join(folder, "index.ts"))) {
    if (check) throw new Error("model_measures_missing:index.ts");
    // The rules in `model-measure.ts` import the index, so a first run starts from an empty one.
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "index.ts"), indexText(EMPTY));
  }
  const built = await buildModelMeasures();
  const texts = outputTexts(built);
  const committed = readdirSync(folder);
  if (check) {
    const difference = staleMeasure(texts, committed, (name) => readFileSync(join(folder, name), "utf8"));
    if (difference) throw new Error(`model_measures_${difference}`);
  } else {
    for (const name of committed) if (!Object.hasOwn(texts, name)) rmSync(join(folder, name));
    for (const [name, text] of Object.entries(texts)) writeFileSync(join(folder, name), text);
  }
  const totals = measureTotals(built);
  const bytes = Object.values(texts).reduce((sum, text) => sum + Buffer.byteLength(text), 0);
  console.log(`${check ? "checked" : "wrote"} ${totals.files} model files (accuracy ${totals.accuracy} models, portfolio ${totals.portfolio}, speed ${totals.speed}): ` +
    `${totals.measures} measures, ${totals.rows} rows, ${totals.values} values, ${totals.missing} missing, ${totals.unread} unread studies, ` +
    `${totals.attempts} other attempts, ${totals.testFiles} test files of ${totals.modelsWithTestFiles} models that the register does not list, ${totals.explained} more failed tests with a sentence, ` +
    `${totals.dates} dated studies, ${totals.roles} models with an owner role, ${totals.sources} source files, ${bytes} bytes`);
}
