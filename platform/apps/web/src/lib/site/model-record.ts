/**
 * What the committed files say about one catalogue model: its question, the version described and why that one, what
 * goes in and what comes out, the method, one worked example, and its limits and uses.
 *
 * Each model has its own file in `model-records/`, written by `scripts/build-model-records.mjs` from committed sources.
 * Every recorded text and value names its source file, the place inside it and the sha256 of that file. A part that no
 * file holds has one plain sentence instead. The evidence states are not copied here: a page reads them from the
 * evidence register (`model-evidence.ts`).
 *
 * Server only: opening one model loads one record, and the browser gets only what a page passes on.
 */
import { z } from "zod";
import { findEntry } from "./inventory.ts";
import { MODEL_ID_BY_SLUG, MODEL_RECORD_FILES } from "./model-records/index.ts";

const BLOB = "https://github.com/GenerativeFinance/gefi/blob/main/";

/** How a value is counted, in the words a page prints beside it. The recorded unit text says the same in full. */
export const FIELD_KIND_WORDS = Object.freeze({
  minor_units: "in the smallest unit of the currency, such as cents",
  money: "amount of money",
  ratio: "ratio",
  parts_per_million: "in millionths",
  basis_points: "in basis points, which are hundredths of a percentage point",
  percent: "in percent",
  probability: "probability",
  score: "score",
  shares: "shares",
  quantity: "quantity",
  count: "count",
  duration: "length of time",
  rate: "rate",
  number: "number",
  date: "date",
  timestamp: "date and time",
  month: "month",
  status: "word from a fixed list",
  text: "text",
  rows: "list",
  yes_no: "yes or no",
});
export type FieldKind = keyof typeof FIELD_KIND_WORDS;

/** Printed for a field of kind "number" whose `unit` is null. */
export const NO_UNIT = "No unit is declared for this field.";
/** The data label of an example whose record says that its numbers are made up. */
export const MADE_UP_EXAMPLE = "Made-up (synthetic) data";
/** Printed above the limits, because a limit can say that an experiment was not run although the register holds a later result. */
export const LIMITS_NOTE = "These limits are copied from the files of this model as they were written. Results that came later are shown with the evidence.";
/** Printed above the `resultLimits` of a record. */
export const RESULT_LIMITS_NOTE = "The recorded example gives these limits together with its result.";
/** Printed above the uses that the files of other versions of the model forbid. */
export const otherVersionNote = (versions: readonly string[]): string => versions.length === 1
  ? `The file of ${versions[0]}, another version of this model, forbids these uses.`
  : `The files of ${versions.slice(0, -1).join(", ")} and ${versions.at(-1)}, other versions of this model, forbid these uses.`;
/** Printed for an example value that the record leaves empty. */
export const NO_VALUE = "no value";

/** Where a recorded question comes from, and how far it speaks for the model. Print it with the question. */
export const QUESTION_KIND_WORDS = Object.freeze({
  readers: "Written for readers of this site",
  study: "Question of a recorded study",
  research: "Purpose in a research note. The calculation described here may do less",
  use_case: "Question of a use case on this site that names this model. The model may answer only a part of it",
});
export type QuestionKind = keyof typeof QUESTION_KIND_WORDS;

const TYPE_WORDS = Object.freeze({
  array: "list", boolean: "yes or no", integer: "whole number", null: "empty", number: "number", object: "group of fields", string: "text",
});
export type FieldType = keyof typeof TYPE_WORDS;

/* ---------- the shape of a record file ---------- */

const keys = <Key extends string>(words: Readonly<Record<Key, string>>) => Object.keys(words) as [Key, ...Key[]];
/** Checks a text without changing it, so that a recorded text stays as it is. */
const Text = z.string().regex(/\S/, "empty text");
const Position = z.int().min(0);
const Statement = z.strictObject({ text: Text, source: Position, place: Text });
const Absent = z.strictObject({ state: z.literal("absent"), sentence: Text });
const Part = z.discriminatedUnion("state", [z.strictObject({ state: z.literal("recorded"), items: z.array(Statement).min(1) }), Absent]);
const Kind = z.enum(keys(FIELD_KIND_WORDS));
const Unit = z.strictObject({ text: Text, place: Text });
const Question = z.strictObject({ kind: z.enum(keys(QUESTION_KIND_WORDS)), ...Statement.shape });

const type = `(?:${Object.keys(TYPE_WORDS).join("|")})`;
const fields = {
  main: z.array(z.strictObject({ path: Text, label: Text, kind: Kind, unit: Unit.nullable() })).min(1),
  all: z.record(Text, z.string().regex(new RegExp(`^${type}(?:\\|${type})*\\??$`), "unknown field type")),
  housekeeping: z.array(Text), source: Position,
};
const Side = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("declared"), ...fields }), z.strictObject({ state: z.literal("names_only"), sentence: Text, ...fields }), Absent,
]);

const Value = z.string().nullable();
const rowOf = <About extends z.ZodRawShape>(about: About) => z.union([
  z.strictObject({ ...about, place: Text, value: Value }),
  z.strictObject({ ...about, place: Text, values: z.array(Value) }),
  z.strictObject({ ...about, place: Text, rows: Position }),
]);
/** A row shows the main field at the position `field`, or has its own label and kind. */
const Row = z.union([rowOf({ field: Position, label: Text.optional() }), rowOf({ label: Text, kind: Kind, unit: Unit.optional() })]);

const RecordFile = z.strictObject({
  schemaVersion: z.literal(1), id: z.string().regex(/^GF-M\d{2}$/), slug: Text, name: Text,
  version: z.discriminatedUnion("state", [z.strictObject({
    state: z.literal("described"), version: Text, file: Text, source: Position,
    chosenBy: z.enum(["admitted", "routed", "only", "hand"]), reason: Text, others: z.array(z.strictObject({ file: Text, example: Text.nullable() })),
    calculation: z.strictObject({ path: Text, entry: Text }),
  }), Absent]),
  decision: z.strictObject({ ...Statement.shape, version: Text.nullable() }).optional(),
  question: z.discriminatedUnion("state", [z.strictObject({ state: z.literal("recorded"), main: Question, others: z.array(Question) }), Absent]),
  outputs: Side, inputs: Side, units: Part,
  method: z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("recorded"), give: Text, does: Text, get: Text, rules: z.array(Statement).min(1) }), Absent,
  ]),
  example: z.discriminatedUnion("state", [z.strictObject({
    state: z.literal("recorded"), source: Position, inputPlace: Text, inputs: z.array(Row).min(1), outputPlace: Text, outputs: z.array(Row).min(1),
    version: z.discriminatedUnion("state", [z.strictObject({ state: z.literal("recorded"), ...Statement.shape, note: Text.optional() }), Absent]),
    origin: z.discriminatedUnion("state", [z.strictObject({ state: z.literal("recorded"), ...Statement.shape, madeUp: z.boolean() }), Absent]),
    working: z.array(Statement),
  }), Absent]),
  period: Part, rounding: Part, missingValues: Part, allowedUse: Part, prohibitedUse: Part, limits: Part, checks: Part,
  otherProhibitedUse: z.array(z.strictObject({ versions: z.array(Text).min(1), items: z.array(Statement).min(1) })).min(1).optional(),
  resultLimits: z.array(Statement).min(1).optional(),
  sources: z.array(z.strictObject({ path: Text, sha256: z.string().regex(/^[a-f0-9]{64}$/, "not a sha256") })).min(1),
});
type RecordFile = z.infer<typeof RecordFile>;
type RowFile = z.infer<typeof Row>;

/* ---------- a record as a page reads it ---------- */

/** A text copied word for word from a committed file. `source` counts from 0 in the `sources` of the record. */
export type RecordedText = Readonly<{ text: string; source: number; place: string }>;
/** A part that no committed file holds, with the one sentence to print. */
export type AbsentPart = Readonly<{ state: "absent"; sentence: string }>;
export type TextPart = Readonly<{ state: "recorded"; items: readonly RecordedText[] }> | AbsentPart;
export type RecordedQuestion = RecordedText & Readonly<{ kind: QuestionKind }>;
/** `version` is the version that carries the decision out, named beside it in the same file. Null when none is named. */
export type RecordedDecision = RecordedText & Readonly<{ version: string | null }>;
export type DescribedVersion = Readonly<{
  state: "described"; version: string; file: string; source: number;
  /** `admitted`, `routed` and `only` follow a rule. `hand` is a written choice. `reason` is the sentence to print. */
  chosenBy: "admitted" | "routed" | "only" | "hand"; reason: string;
  /** The files of the other versions that were declared when the record was built, each with the file of its worked example, or null when none is stored. */
  others: readonly Readonly<{ file: string; example: string | null }>[];
  /** The code file and function that the version names. */
  calculation: Readonly<{ path: string; entry: string }>;
}>;
/**
 * One of the fields a reader needs first. `path` is its declared place, for example "weights[].weight". `unit` holds the
 * words of the declaration. They can be a part of the declared name, such as "Days" in "inflowDelayDays".
 */
export type MainField = Readonly<{ path: string; label: string; kind: FieldKind; unit: RecordedText | null }>;
export type FieldName = Readonly<{ name: string; types: readonly FieldType[]; optional: boolean }>;
export type FieldSide = Readonly<{
  /** `declared`: names and units come from the described version. `names_only`: the names come from a recorded test. */
  state: "declared" | "names_only";
  /** The sentence to print when the side is `names_only`, otherwise null. */
  sentence: string | null;
  /** The main fields, the most important one first. */
  main: readonly MainField[];
  /** Every top-level name except the housekeeping names, in the order of the source. */
  all: readonly FieldName[];
  /** Names that identify a run, repeat its status or always hold the same value. Show them apart. */
  housekeeping: readonly string[];
  source: number;
}> | AbsentPart;
export type ExampleRow = Readonly<{ label: string; kind: FieldKind; unit: RecordedText | null; source: number; place: string }> & (
  /** One value with its recorded digits. A fraction is written "31/470". */
  | Readonly<{ form: "value"; value: string | null }>
  | Readonly<{ form: "list"; values: readonly (string | null)[] }>
  /** A long list: only the number of its rows is kept. */
  | Readonly<{ form: "rows"; rows: number }>);
export type RecordedExample = Readonly<{
  state: "recorded"; source: number; inputs: readonly ExampleRow[]; outputs: readonly ExampleRow[];
  /** `note` is a sentence to print when the example was recorded with another version. */
  version: (RecordedText & Readonly<{ state: "recorded"; note?: string }>) | AbsentPart;
  /** What the record says about where the numbers come from. Print `MADE_UP_EXAMPLE` when `madeUp` is true. */
  origin: (RecordedText & Readonly<{ state: "recorded"; madeUp: boolean }>) | AbsentPart;
  /** The recorded steps from the inputs to the result. Often empty. */
  working: readonly RecordedText[];
}>;
export type RecordedMethod = Readonly<{
  state: "recorded";
  /** Three plain parts: what you give, what the calculation does, what you get. */
  give: string; does: string; get: string;
  /**
   * The recorded rules or formulas behind these sentences. Print each with its `entryName` when it has one: "net tone"
   * stands before a formula that does not say what it gives.
   */
  rules: readonly RecordedText[];
}>;
export type OtherProhibitedUse = Readonly<{ versions: readonly string[]; items: readonly RecordedText[] }>;
export type RecordSource = Readonly<{ path: string; sha256: string }>;
export type ModelRecord = Readonly<{
  id: string; slug: string; name: string;
  version: DescribedVersion | AbsentPart;
  /** A recorded decision about how this model must work, or which version is the current one. Print it with `decisionNote`. */
  decision: RecordedDecision | null;
  question: Readonly<{ state: "recorded"; main: RecordedQuestion; others: readonly RecordedQuestion[] }> | AbsentPart;
  outputs: FieldSide; inputs: FieldSide;
  method: RecordedMethod | AbsentPart;
  example: RecordedExample | AbsentPart;
  units: TextPart; period: TextPart; rounding: TextPart; missingValues: TextPart;
  allowedUse: TextPart; prohibitedUse: TextPart; limits: TextPart;
  /** What the files of other versions of this model forbid. Print each beside the prohibited use, under `otherVersionNote`. Often empty. */
  otherProhibitedUse: readonly OtherProhibitedUse[];
  /**
   * Limits that the result of the recorded example states itself and `limits` does not hold. Often empty. Print them under
   * `RESULT_LIMITS_NOTE`, each with its `entryName` when it has one: "not claimed" stands before a list of such claims.
   */
  resultLimits: readonly RecordedText[];
  /** What the calculation checks, refuses or cannot hold. */
  checks: TextPart;
  sources: readonly RecordSource[];
}>;

const unitFrom = (unit: { text: string; place: string } | null | undefined, source: number): RecordedText | null => unit ? { ...unit, source } : null;

function sideFrom(side: RecordFile["outputs"]): FieldSide {
  if (side.state === "absent") return side;
  return {
    state: side.state, sentence: side.state === "names_only" ? side.sentence : null,
    main: side.main.map((field) => ({ ...field, unit: unitFrom(field.unit, side.source) })),
    all: Object.entries(side.all).map(([name, types]) => ({
      name, types: types.replace("?", "").split("|") as FieldType[], optional: types.endsWith("?"),
    })),
    housekeeping: side.housekeeping, source: side.source,
  };
}

function rowFrom(row: RowFile, side: FieldSide, source: number, base: string): ExampleRow {
  const place = `${base}.${row.place}`, fields = side.state === "absent" ? [] : side.main;
  const about = "field" in row
    ? { ...fields[row.field], label: row.label ?? fields[row.field].label }
    : { label: row.label, kind: row.kind, unit: unitFrom(row.unit, side.state === "absent" ? source : side.source) };
  const shown = { label: about.label, kind: about.kind, unit: about.unit, source, place };
  if ("rows" in row) return { ...shown, form: "rows", rows: row.rows };
  return "values" in row ? { ...shown, form: "list", values: row.values } : { ...shown, form: "value", value: row.value };
}

/** What the shape alone cannot say: every position exists, every main field has a known name, and a unit has a declaration. */
function problems(file: RecordFile): readonly string[] {
  const found: string[] = [];
  const visit = (node: unknown, at: string) => {
    if (node === null || typeof node !== "object") return;
    for (const [key, item] of Object.entries(node)) {
      if (key === "source" && typeof item === "number" && item >= file.sources.length) found.push(`${at}source:no source at position ${item}`);
      visit(item, `${at}${key}.`);
    }
  };
  visit(file, "");
  for (const name of ["outputs", "inputs"] as const) {
    const side = file[name], main = side.state === "absent" ? [] : side.main;
    const rows = file.example.state === "absent" ? [] : file.example[name];
    if (side.state !== "absent") for (const { path } of main) {
      const top = /^[^.[{]+/.exec(path)?.[0] ?? "";
      if (!Object.hasOwn(side.all, top) && !side.housekeeping.includes(top)) found.push(`${name}.main:unknown field ${path}`);
    }
    if (side.state !== "declared") for (const item of [...main, ...rows])
      if ("unit" in item && item.unit) found.push(`${name}:"${item.label}" has a unit and no declaration`);
    for (const row of rows) if ("field" in row && row.field >= main.length) found.push(`example.${name}:no main field at position ${row.field}`);
  }
  return found;
}

/** Checks one record file and returns it as a page reads it. Throws with the model id, the place and the reason. */
export function parseModelRecord(data: unknown): ModelRecord {
  const id = String((data as { id?: unknown } | null)?.id ?? "unknown");
  const parsed = RecordFile.safeParse(data);
  if (!parsed.success) throw new Error(`model_record_invalid:${id}:${parsed.error.issues.map(({ path, message }) => `${path.join(".")}:${message}`).join(";")}`);
  const file = parsed.data, found = problems(file);
  if (found.length > 0) throw new Error(`model_record_invalid:${id}:${found.join(";")}`);
  const { example } = file, outputs = sideFrom(file.outputs), inputs = sideFrom(file.inputs);
  return {
    id: file.id, slug: file.slug, name: file.name, version: file.version, decision: file.decision ?? null, question: file.question,
    outputs, inputs, method: file.method,
    example: example.state === "absent" ? example : {
      state: "recorded", source: example.source,
      inputs: example.inputs.map((row) => rowFrom(row, inputs, example.source, example.inputPlace)),
      outputs: example.outputs.map((row) => rowFrom(row, outputs, example.source, example.outputPlace)),
      version: example.version, origin: example.origin, working: example.working,
    },
    units: file.units, period: file.period, rounding: file.rounding, missingValues: file.missingValues,
    allowedUse: file.allowedUse, prohibitedUse: file.prohibitedUse, otherProhibitedUse: file.otherProhibitedUse ?? [],
    limits: file.limits, resultLimits: file.resultLimits ?? [], checks: file.checks, sources: file.sources,
  };
}

/* ---------- loading and printing ---------- */

/** The model id for a model id, a catalogue slug or the slug of a public page. Null when no model has that name. */
export function modelRecordId(key: string): string | null {
  const id = key.toUpperCase(), slug = findEntry(key)?.sourceSlug;
  if (Object.hasOwn(MODEL_RECORD_FILES, id)) return id;
  return slug !== undefined && Object.hasOwn(MODEL_ID_BY_SLUG, slug) ? MODEL_ID_BY_SLUG[slug] : null;
}

/** The record of one model by id or slug, or null when no model has that name. Loads the file of that model alone. */
export async function loadModelRecord(key: string): Promise<ModelRecord | null> {
  const id = modelRecordId(key);
  return id === null ? null : parseModelRecord((await MODEL_RECORD_FILES[id]()).default);
}

/** The file behind a recorded text, a side, an example row or a version, with a link to read it. */
export function sourceOf(record: ModelRecord, item: Readonly<{ source: number }>): RecordSource & Readonly<{ href: string }> {
  const source = record.sources[item.source];
  if (!source) throw new Error(`model_record_source_unknown:${record.id}:${item.source}`);
  return { ...source, href: BLOB + source.path.split("/").map(encodeURIComponent).join("/") };
}

/** A recorded code in words: "rule:fanOut" gives "rule: fan out" and "per1000Words" gives "per 1000 words". */
export const codeWords = (code: string): string => code
  .replace(/(?<=[a-z])(?=\d+[A-Z])/g, " ")
  .replace(/([a-z\d])([A-Z])/g, (_pair, before: string, after: string) => `${before} ${after.toLowerCase()}`)
  .replaceAll("_", " ").replace(/:(?=\S)/g, ": ");

/** A recorded text for a reader. A bare code such as "research_screen_only" is written in words, any other text stays word for word. */
export const plainText = ({ text }: Readonly<{ text: string }>): string => /^[\w.:/-]*[a-z\d]_[\w.:/-]*$/i.test(text) ? codeWords(text) : text;

/**
 * The name under which a JSON file holds a recorded text, in words: "lookback hours" for a text at `units.lookbackHours`.
 * Print it before a unit such as "hours" and before a rule. Null when the text has no name of its own, as in a list or a
 * written note.
 */
export function entryName(record: ModelRecord, item: RecordedText): string | null {
  const name = /\.([A-Za-z]\w*)$/.exec(item.place)?.[1];
  return name !== undefined && sourceOf(record, item).path.endsWith(".json") ? codeWords(name) : null;
}

/** The address of a file in the folder of the declarations: of a version, or of its worked example. */
export const declarationHref = (file: string): string => `${BLOB}platform/services/quant-engine/declarations/${encodeURIComponent(file)}`;

/** The sentence to print with the decision of a record: which version carries it out. Null when the record holds no decision. */
export function decisionNote({ decision, version }: ModelRecord): string | null {
  if (decision === null) return null;
  const about = "This is a recorded decision about this model, word for word.";
  if (decision.version === null) return `${about} The same file names no version that carries it out yet.`;
  return version.state === "described" && version.version === decision.version
    ? `${about} It is about the version described here.`
    : `${about} The same file names ${decision.version} as the version that carries it out. That is not the version described here.`;
}

/** The types of a field in plain words, for example "whole number or empty". */
export const typeWords = (types: readonly FieldType[]): string =>
  [...types.filter((type) => type !== "null"), ...types.filter((type) => type === "null")].map((type) => TYPE_WORDS[type]).join(" or ");

/** The value of an example row as text. Digits stay as recorded, and a code is written in words. */
export function rowText(row: ExampleRow): string {
  if (row.form === "rows") return row.rows === 1 ? "1 row" : `${row.rows} rows`;
  const words = (value: string | null) => value === null ? NO_VALUE : row.kind === "status" ? codeWords(value) : value;
  return row.form === "value" ? words(row.value) : row.values.length > 0 ? row.values.map(words).join(", ") : "none";
}

const VERSION_NAME = /^(.+)-(\d+\.\d+\.\d+)$/;
/**
 * The newest declared version that differs from the described one only in its number, or null when the page describes the
 * newest one. A page must not leave a reader to compare the numbers.
 */
export function newerVersion(record: ModelRecord, declared: readonly Readonly<{ version: string }>[]): string | null {
  if (record.version.state !== "described") return null;
  const own = record.version.version, name = VERSION_NAME.exec(own)?.[1];
  const newest = [own, ...declared.map(({ version }) => version).filter((version) => name !== undefined && VERSION_NAME.exec(version)?.[1] === name)]
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1)!;
  return newest === own ? null : newest;
}

/**
 * The declared versions that a record does not know, because they were declared after it was built. The record still
 * describes the version it names, so a page can list these as newer. Pass the declared versions of the register row.
 */
export function versionsNotDescribed<Version extends Readonly<{ file: string }>>(record: ModelRecord, declared: readonly Version[]): readonly Version[] {
  const known = record.version.state === "described" ? [record.version.file, ...record.version.others.map(({ file }) => file)] : [];
  return declared.filter(({ file }) => !known.includes(file));
}
