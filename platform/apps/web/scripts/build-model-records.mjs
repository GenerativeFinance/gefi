/**
 * Builds one small record file for each catalogue model, from committed files only.
 *
 *   node scripts/build-model-records.mjs           writes the 92 records and their index
 *   node scripts/build-model-records.mjs --check   fails when a committed record differs from its sources
 *
 * `model-record-picks.json` says which version is described, which fields are the main ones and where each quoted text
 * stands. Every value, unit and limit in a record is read here from its source file, and a quote that is not found word
 * for word in its source stops the build. Written by hand are only the reason for a version, the field labels, the three
 * "how it works" sentences and the sentences printed for an absent part. A version chosen by hand needs a study that
 * measured it, or a recorded decision that names it.
 *
 * The evidence register is read for one thing: a record is written only when it lists every version that is declared at
 * that time. So the reason for a version is true, and no version can forbid a use that the page leaves out. `--check`
 * does not ask for this, because a version can be declared after the record was written. A page lists such a version. A
 * record never repeats an evidence state.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
export const PICKS_PATH = "platform/apps/web/scripts/model-record-picks.json";
export const CATALOGUE_PATH = "platform/apps/web/src/lib/m8/catalogue-definitions.json";
export const RECORDS_FOLDER = "platform/apps/web/src/lib/site/model-records";
export const DECLARATIONS_FOLDER = "platform/services/quant-engine/declarations";
export const REGISTER_PATH = "platform/docs/financial/model-evidence-register.json";
const INVENTORY_PATH = "platform/apps/web/src/lib/site/inventory.ts";
const USE_CASES_PATH = "platform/apps/web/src/lib/site/use-cases.ts";

/** Sentences the page prints when a part is not recorded. */
export const ABSENT = Object.freeze({
  version: "No version of this model is declared.",
  question: "No research question is recorded for this model yet.",
  outputs: "No output is recorded for this model.",
  inputs: "No input is recorded for this model.",
  outputNames: "No output is declared for this model. These names come from a recorded test, and no unit is declared for them.",
  inputNames: "No input is declared for this model. These names come from a recorded test, and no unit is declared for them.",
  units: "No unit is declared for this model.",
  period: "The period this model covers is not recorded.",
  method: "No method text is recorded for this model.",
  example: "No worked example is recorded for this model.",
  exampleOrigin: "The record does not state the origin of the numbers in this example.",
  exampleVersion: "The record does not name the version that produced this example.",
  rounding: "No rounding rule is recorded for this model.",
  missingValues: "How missing values are treated is not recorded for this model.",
  allowedUse: "No allowed use is recorded beyond reading this page.",
  prohibitedUse: "The file of this version has no separate list of prohibited uses. That does not mean that every use is allowed.",
  prohibitedUseUndeclared: "This model has no separate list of prohibited uses. That does not mean that every use is allowed.",
  limits: "No limits are recorded, because no version of this model is declared.",
  checks: "No list of the checks that the calculation makes is declared for this model.",
});

/** How a main field is counted. The unit text beside it must contain one of these words, or the build stops. */
const UNIT_KINDS = Object.freeze({
  minor_units: /minor/i,
  money: /money|currency|cash|amount|price|usd/i,
  ratio: /ratio|fraction|share|dimensionless|rational|multiple|multiplier|moic|tvpi|weight/i,
  parts_per_million: /ppm|parts per million|parts-per-million/i,
  basis_points: /bps|basis|\bbp\b/i,
  percent: /percent|%/i,
  probability: /probabilit/i,
  score: /score|z-score|risk in|points/i,
  shares: /share|unit/i,
  quantity: /quantit|tonne|barrel|mwh|unit|lot|contract/i,
  count: /count|integer|number|whole/i,
  duration: /day|date|month|week|year|period|second|hour|bar|\b[mn]s\b/i,
  rate: /rate|yield|return|volatilit|percent|annual|\birrs?\b/i,
  number: /./,
});
/** Kinds that need no recorded unit: the form of the value says what it is. */
const FORM_KINDS = Object.freeze(["date", "timestamp", "month", "status", "text", "rows", "yes_no"]);

/** Words with which an example file says that its numbers are made up. */
const MADE_UP = /synthetic|invented|fictional|made[- ]up|hypothetical/i;

/** Fields that identify a run or restate its status. They are listed apart from the fields a reader needs. */
const HOUSEKEEPING = new Set([
  "model", "modelVersion", "configurationSha256", "experimentStatus", "assurance", "sourceIdentityStatus",
  "requestedAssurance", "computationStatus", "artifactType", "artifactVersion", "artifactSha256", "projectionVersion",
  "computationInputSha256", "code", "errorCode", "field", "input", "permittedUse", "prohibitedUses", "limitations",
  "notClaimed", "units", "rules", "schemaVersion", "status", "version",
]);

/** Declared texts that say what a calculation checks, refuses or cannot hold. */
const CHECKS = ["bounds", "validation", "crossFieldValidation", "runtimeValidation", "refusals"];

const squeeze = (text) => text.replace(/\s+/g, " ").trim();

/** Markdown as a reader sees it: quote marks, bold marks, code marks and link targets removed, spaces joined. */
const readable = (markdown) => squeeze(markdown
  .replace(/^[ \t]*>[ \t]?/gm, "")
  .replace(/(^|[\s(["“—–/|])\*\*(?=\S)([^*]+?)\*\*(?=$|[\s.,;:!?)\]"”—–/|-])/g, "$1$2")
  .replace(/`/g, "")
  .replace(/\[([^\]]*)\]\([^)\s]+\)/g, "$1"));

/** A number with the digits its file holds: 0.10 stays 0.10. */
class Digits {
  constructor(text) { this.text = text; }
}

function parseExact(text) {
  return JSON.parse(text, (_key, value, context) => {
    if (typeof value !== "number") return value;
    if (typeof context?.source !== "string") throw new Error("model_record_runtime_cannot_keep_digits");
    return new Digits(context.source);
  });
}

/** "a.b[0]" and "cases[two_asset].input" to steps. A name in brackets picks the element with that id. */
function steps(place) {
  return [...place.matchAll(/([^.[\]{}]+)|\[([^\]]*)\]|\{([^}]*)\}/g)]
    .map(([, name, element, entry]) => name !== undefined ? { name } : element !== undefined ? { element } : { entry });
}

function valueAt(root, place) {
  let node = root;
  for (const step of steps(place)) {
    if (node === null || typeof node !== "object" || node instanceof Digits) return undefined;
    if (step.element !== undefined) {
      node = Array.isArray(node)
        ? node[/^\d+$/.test(step.element) ? Number(step.element) : node.findIndex((item) => item?.id === step.element)] : undefined;
    } else {
      const key = step.name ?? step.entry;
      node = Object.hasOwn(node, key) ? node[key] : undefined;
    }
    if (node === undefined) return undefined;
  }
  return node;
}

/** The declared name of an example place: positions and entry names are dropped. */
const declaredPath = (place) => place.replace(/\[[^\]]*\]/g, "[]").replace(/\{[^}]*\}/g, "{}");

/** Every branch a schema allows at one node, with references followed. */
function branches(node, root, depth = 0) {
  if (node === null || typeof node !== "object" || depth > 12) return [];
  if (typeof node.$ref === "string") {
    if (!node.$ref.startsWith("#/")) return [];
    const target = node.$ref.slice(2).split("/").reduce((at, key) => at?.[key.replaceAll("~1", "/").replaceAll("~0", "~")], root);
    const beside = Object.entries(node).filter(([key]) => key !== "$ref");
    return [...branches(target, root, depth + 1), ...(beside.length ? branches(Object.fromEntries(beside), root, depth + 1) : [])];
  }
  const own = Object.keys(node).some((key) => !["allOf", "oneOf", "anyOf", "if", "then", "else"].includes(key)) ? [node] : [];
  return [...own, ...["allOf", "oneOf", "anyOf"].flatMap((key) => (node[key] ?? []).flatMap((item) => branches(item, root, depth + 1))),
    ...["then", "else"].flatMap((key) => branches(node[key], root, depth + 1))];
}

/** A field that a schema requires by name without describing it. */
const NAMED_ONLY = Object.freeze({ described: false });

function schemaAt(schema, place) {
  let nodes = branches(schema, schema);
  for (const step of steps(place)) {
    nodes = nodes.flatMap((node) => {
      const next = step.element !== undefined
        ? [node.items, ...(node.prefixItems ?? [])]
        : step.entry !== undefined
          ? [node.additionalProperties, ...Object.values(node.patternProperties ?? {}), ...Object.values(node.properties ?? {})]
          : [node.properties?.[step.name] ?? (node.required?.includes(step.name) ? NAMED_ONLY : undefined)];
      return next.flatMap((item) => branches(item, schema));
    });
    if (nodes.length === 0) return [];
  }
  return nodes;
}

/** The type of one recorded value. A number is a whole number when its file writes it without a point and an exponent. */
const typeOf = (value) => value === null ? "null" : Array.isArray(value) ? "array"
  : value instanceof Digits ? /^-?\d+$/.test(value.text) ? "integer" : "number" : typeof value;

function typesOf(nodes) {
  const names = new Set();
  for (const node of nodes) {
    for (const type of [node.type ?? []].flat()) names.add(type);
    if (node.type === undefined) for (const value of node.enum ?? ("const" in node ? [node.const] : [])) names.add(typeOf(value));
  }
  return [...names].sort();
}

/** One allowed value in every branch: the field says the same thing on every run. */
function isFixed(nodes) {
  const values = new Set();
  for (const node of nodes) {
    if ("const" in node) values.add(JSON.stringify(node.const));
    else if (Array.isArray(node.enum)) for (const value of node.enum) values.add(JSON.stringify(value));
    else return false;
  }
  return values.size === 1;
}

/** Headed parts of a Markdown file, each with its own heading. A heading inside a code block is text. */
function markdownParts(text) {
  const parts = [{ place: "opening", lines: [] }];
  let code = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { code = !code; continue; }
    const heading = code ? null : /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (heading) parts.push({ place: readable(heading[1]), lines: [heading[1], ""] });
    else parts.at(-1).lines.push(line);
  }
  return parts.map(({ place, lines }) => ({ place, text: readable(lines.join("\n")) }));
}

/** The description lines of a calculation file, each with the function it belongs to. */
function pythonParts(text) {
  return [...text.matchAll(/(?:"""|''')([\s\S]*?)(?:"""|''')/g)].map((match) => {
    const owner = [...text.slice(0, match.index).matchAll(/^[ \t]*(?:async )?(?:def|class) (\w+)/gm)].at(-1);
    return { place: owner ? `description of ${owner[1]}` : "description of the file", text: squeeze(match[1].replace(/`/g, "")) };
  });
}

function openFiles(read, id) {
  const opened = new Map(), cited = [];
  const open = (path) => {
    if (!opened.has(path)) {
      let bytes;
      try { bytes = Buffer.from(read(path)); }
      catch { throw new Error(`model_record_source_missing:${id}:${path}`); }
      opened.set(path, { path, text: bytes.toString("utf8"), sha256: createHash("sha256").update(bytes).digest("hex") });
    }
    return opened.get(path);
  };
  const cite = (path) => {
    const file = open(path);
    let source = cited.findIndex((item) => item.path === path);
    if (source === -1) source = cited.push({ path, sha256: file.sha256 }) - 1;
    return source;
  };
  const json = (path) => {
    const file = open(path);
    try { return file.json ??= parseExact(file.text); }
    catch (error) { throw new Error(`model_record_source_unreadable:${id}:${path}:${error.message}`); }
  };
  /** A recorded text found word for word in its file, with the place it stands in. */
  const quote = (path, words, at) => {
    const wanted = squeeze(words);
    if (path.endsWith(".json")) {
      const value = valueAt(json(path), at);
      if (typeof value !== "string") throw new Error(`model_record_place_missing:${id}:${path}:${at}`);
      if (!squeeze(value).includes(wanted)) throw new Error(`model_record_quote_missing:${id}:${path}:${wanted.slice(0, 60)}`);
      return { text: wanted, source: cite(path), place: at };
    }
    const parts = path.endsWith(".md") ? markdownParts(open(path).text)
      : path.endsWith(".py") ? pythonParts(open(path).text)
        : [{ place: at ?? "page text", text: squeeze(open(path).text.replaceAll("&apos;", "'")) }];
    const part = parts.find((item) => item.text.includes(wanted) && (at === undefined || item.place === at || !path.endsWith(".md")));
    if (!part) throw new Error(`model_record_quote_missing:${id}:${path}:${wanted.slice(0, 60)}`);
    return { text: wanted, source: cite(path), place: part.place };
  };
  const has = (path) => { try { return Boolean(open(path)); } catch { return false; } };
  return { open, has, cite, json, quote, sources: () => cited };
}

/** A declared text part is one sentence, a list, or named sentences. All three become a list with places. */
function texts(files, path, key, value) {
  if (value === undefined || value === null) return [];
  if (typeof value === "string") return [{ text: value, source: files.cite(path), place: key }];
  if (value instanceof Digits) return [{ text: value.text, source: files.cite(path), place: key }];
  return Object.entries(value).flatMap(([name, item]) => texts(files, path, Array.isArray(value) ? `${key}[${name}]` : `${key}.${name}`, item));
}
const part = (items, sentence) => items.length ? { state: "recorded", items } : { state: "absent", sentence };

/** What a recorded fraction may hold. Any other key would be lost, so it stops the build. */
const FRACTION_KEYS = ["numerator", "denominator", "status", "unit", "scenarioId"];

/** One recorded value for a reader: the digits as written, a fraction, a short list, or the number of rows. */
function recordedValue(id, place, value, kind) {
  const fail = (reason) => { throw new Error(`model_record_example_value_${reason}:${id}:${place}`); };
  if (value === undefined) fail("missing");
  if (kind === "rows") {
    if (!Array.isArray(value)) fail("not_a_list");
    return { rows: value.length };
  }
  const scalar = (item) => {
    if (item === null) return null;
    if (item instanceof Digits) return item.text;
    if (typeof item === "boolean") return item ? "yes" : "no";
    if (typeof item === "string") return item;
    const { numerator, denominator } = item;
    if (Object.keys(item).some((key) => !FRACTION_KEYS.includes(key)) || typeof numerator !== "string" || typeof denominator !== "string") fail("not_readable");
    return scalar(denominator) === "1" ? scalar(numerator) : `${scalar(numerator)}/${scalar(denominator)}`;
  };
  if (Array.isArray(value)) {
    if (value.length > 12) fail("list_too_long");
    return { values: value.map(scalar) };
  }
  return { value: scalar(value) };
}

function checkForm(id, place, kind, recorded) {
  const forms = { date: /^\d{4}-\d{2}-\d{2}$/, timestamp: /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/, month: /^\d{4}-\d{2}$/ };
  const numeric = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:\/\d+)?$/;
  for (const value of recorded.values ?? [recorded.value]) {
    if (value === null || value === undefined) continue;
    const fits = kind in forms ? forms[kind].test(value) : kind === "yes_no" ? /^(yes|no)$/.test(value)
      : ["status", "text"].includes(kind) || !(kind in UNIT_KINDS) || numeric.test(value);
    if (!fits) throw new Error(`model_record_value_does_not_fit_kind:${id}:${place}:${kind}:${value}`);
  }
}

function buildQuestions(files, id, slug, picks = []) {
  const found = picks.map((pick) => {
    if (pick.quote) return { kind: pick.kind, ...files.quote(pick.file, pick.quote, pick.at) };
    if (pick.kind === "use_case") {
      const block = files.open(USE_CASES_PATH).text.split(/\n  \{\n/).find((item) => item.includes(`"slug": "${pick.at}"`));
      const question = /"question": "([^"]+)"/.exec(block ?? "")?.[1];
      const models = /"modelSlugs": \[([^\]]*)\]/.exec(block ?? "")?.[1] ?? "";
      if (!question || !pick.model || !models.includes(`"${pick.model}"`)) throw new Error(`model_record_question_missing:${id}:${pick.at}`);
      return { kind: pick.kind, text: question, source: files.cite(USE_CASES_PATH), place: `use case ${pick.at}` };
    }
    if (pick.kind === "readers") {
      const table = /const QUESTIONS[^{]*\{([\s\S]*?)\n\};/.exec(files.open(INVENTORY_PATH).text)?.[1] ?? "";
      const question = new RegExp(`"${slug}": "([^"]+)"`).exec(table)?.[1];
      if (!question) throw new Error(`model_record_question_missing:${id}:${slug}`);
      return { kind: pick.kind, text: question, source: files.cite(INVENTORY_PATH), place: `QUESTIONS, ${slug}` };
    }
    const question = valueAt(files.json(pick.file), pick.at ?? "question");
    if (typeof question !== "string") throw new Error(`model_record_question_missing:${id}:${pick.file}`);
    return { kind: pick.kind, text: question, source: files.cite(pick.file), place: pick.at ?? "question" };
  });
  return found.length ? { state: "recorded", main: found[0], others: found.slice(1) } : { state: "absent", sentence: ABSENT.question };
}

/**
 * The unit of a value in the words of the declaration. The kind must fit these words. The declared name of a field can
 * hold its unit too, as in "inflowDelayDays": the pick then points to this name in a `required` list.
 */
function buildUnit(files, id, path, pick, declaration) {
  const form = FORM_KINDS.includes(pick.kind);
  if (!form && !(pick.kind in UNIT_KINDS)) throw new Error(`model_record_unknown_unit_kind:${id}:${path}:${pick.kind}`);
  if (!declaration) {
    if (!form && pick.kind !== "number") throw new Error(`model_record_unit_not_declared:${id}:${path}:${pick.kind}`);
    return null;
  }
  if (pick.unit === undefined) {
    if (!form && pick.kind !== "number") throw new Error(`model_record_unit_missing:${id}:${path}`);
    return null;
  }
  const recorded = valueAt(declaration.json, pick.unit);
  if (typeof recorded !== "string") throw new Error(`model_record_unit_missing:${id}:${path}:${pick.unit}`);
  if (/\.required\[\d+\]$/.test(pick.unit) && steps(path).findLast(({ name }) => name)?.name !== recorded) throw new Error(`model_record_unit_of_other_field:${id}:${path}:${recorded}`);
  const { text, place } = files.quote(declaration.path, pick.words ?? recorded, pick.unit);
  if (text.length > 240) throw new Error(`model_record_unit_too_long:${id}:${path}:${pick.unit}`);
  if (!form && !UNIT_KINDS[pick.kind].test(text)) throw new Error(`model_record_unit_kind_mismatch:${id}:${path}:${pick.kind}`);
  return { text, place };
}

/** One main field: its declared place, a plain label, how it is counted and its unit. */
function buildField(files, id, side, pick, declaration) {
  const path = declaredPath(pick.path);
  if (declaration && schemaAt(declaration.json[`${side}Schema`], path).length === 0)
    throw new Error(`model_record_field_not_declared:${id}:${side}:${path}`);
  return { path, label: pick.label, kind: pick.kind, unit: buildUnit(files, id, path, pick, declaration) };
}

/** The top-level names of one side with their types: "null|string", and "array?" for a field that may be left out. */
function declaredNames(schema) {
  const required = new Set(), names = new Map();
  for (const node of branches(schema, schema)) {
    for (const name of node.required ?? []) required.add(name);
    for (const [name, value] of Object.entries(node.properties ?? {})) names.set(name, [...(names.get(name) ?? []), ...branches(value, schema)]);
  }
  const all = {}, housekeeping = [];
  for (const [name, nodes] of names) {
    if (HOUSEKEEPING.has(name) || isFixed(nodes)) housekeeping.push(name);
    else all[name] = typesOf(nodes).join("|") + (required.has(name) ? "" : "?");
  }
  return { all, housekeeping };
}

function recordedNames(value) {
  const all = {}, housekeeping = [];
  for (const [name, item] of Object.entries(value)) {
    if (HOUSEKEEPING.has(name)) housekeeping.push(name);
    else all[name] = typeOf(item);
  }
  return { all, housekeeping };
}

function openExample(files, id, pick) {
  if (!pick) return null;
  const document = files.json(pick.file), inputPlace = pick.input ?? "input", outputPlace = pick.output ?? "output";
  const input = valueAt(document, inputPlace), output = valueAt(document, outputPlace);
  if (input === undefined || output === undefined) throw new Error(`model_record_example_missing:${id}:${pick.file}`);
  return { document, inputPlace, outputPlace, input, output };
}

/** Two recorded values with the same names and the same digits. The order of the names does not count. */
function sameValue(a, b) {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  if (a instanceof Digits || b instanceof Digits) return a instanceof Digits && b instanceof Digits && a.text === b.text;
  const names = Object.keys(a);
  return Array.isArray(a) === Array.isArray(b) && names.length === Object.keys(b).length
    && names.every((name) => Object.hasOwn(b, name) && sameValue(a[name], b[name]));
}

/**
 * What a committed file says about where the numbers of an example come from. A statement in another file counts only
 * when that file holds the same input, or quotes a result of this example, or names the file of this example.
 */
function buildOrigin(files, id, pick, example, { document, input }) {
  if (!pick) return { state: "absent", sentence: ABSENT.exampleOrigin };
  const path = pick.file ?? example;
  const from = files.quote(path, pick.quote ?? String(valueAt(files.json(path), pick.at)), pick.at);
  if (path !== example) {
    const { text } = files.open(path), name = example.split("/").at(-1);
    const about = pick.input ? sameValue(valueAt(files.json(path), pick.input), input)
      : pick.value ? from.text.includes(recordedValue(id, pick.value, valueAt(document, pick.value)).value)
        : name.endsWith("-example.json") ? text.includes(name) || (text.includes(`"${name.replace("-example.json", "")}"`) && text.includes("-example.json"))
          : text.includes(example.split("/").slice(-2).join("/"));
    if (!about) throw new Error(`model_record_origin_of_other_example:${id}:${path}`);
  }
  return { state: "recorded", ...from, madeUp: MADE_UP.test(from.text) };
}

/**
 * One recorded case. A row that shows a main field names its position in `main` and takes its label, kind and unit from
 * there. Any other row has its own label and kind, and its own unit unless a main field of the same kind has one.
 */
function buildExample(files, id, pick, opened, main, declaration) {
  if (!opened) return { state: "absent", sentence: ABSENT.example };
  const { document, inputPlace, outputPlace } = opened, { file } = pick.example, source = files.cite(file);
  const stated = new Set([...main.inputs, ...main.outputs].filter(({ unit }) => unit).map(({ kind }) => kind));
  const rows = (side, root) => {
    const row = (item, about) => {
      const place = item.example ?? item.path, recorded = recordedValue(id, place, valueAt(root, place), item.kind);
      checkForm(id, place, item.kind, recorded);
      return { ...about, place, ...recorded };
    };
    return [
      ...(pick[side] ?? []).flatMap((item, field) => item.example === false ? []
        : [row(item, { field, ...(item.exampleLabel ? { label: item.exampleLabel } : {}) })]),
      ...(pick.example[side] ?? []).map((item) => {
        const unit = item.unit === undefined && stated.has(item.kind) ? null : buildUnit(files, id, item.path, item, declaration);
        return row(item, { label: item.label, kind: item.kind, ...(unit ? { unit } : {}) });
      }),
    ];
  };
  const inputs = rows("inputs", opened.input), outputs = rows("outputs", opened.output);
  const versionPlace = pick.example.version ?? `${outputPlace}.modelVersion`, version = valueAt(document, versionPlace);
  if (version !== undefined && typeof version !== "string") throw new Error(`model_record_example_version_unreadable:${id}`);
  const names = [declaration?.json.producer.version, declaration?.json.producer.implementationVersion].filter(Boolean);
  const { working = [] } = pick.example;
  return {
    state: "recorded", source, inputPlace, inputs, outputPlace, outputs,
    version: version === undefined ? { state: "absent", sentence: ABSENT.exampleVersion } : {
      state: "recorded", text: version, source, place: versionPlace,
      ...(names.length && !names.includes(version) ? { note: `This example was recorded with ${version}, not with the version described on this page.` } : {}),
    },
    origin: buildOrigin(files, id, pick.example.origin, file, opened),
    working: working.flatMap((place) => {
      const found = texts(files, file, place, valueAt(document, place));
      if (found.length === 0) throw new Error(`model_record_place_missing:${id}:${file}:${place}`);
      return found;
    }),
  };
}

function buildMethod(files, id, pick) {
  if (!pick) return { state: "absent", sentence: ABSENT.method };
  const rules = pick.rules.map((rule) => files.quote(rule.file, rule.quote, rule.at));
  if (rules.length === 0) throw new Error(`model_record_method_without_rule:${id}`);
  for (const sentence of [pick.give, pick.does, pick.get]) for (const digits of sentence.match(/\d+/g) ?? [])
    if (!rules.some(({ text }) => text.includes(digits))) throw new Error(`model_record_method_number_not_recorded:${id}:${digits}`);
  return { state: "recorded", give: pick.give, does: pick.does, get: pick.get, rules };
}

/**
 * A recorded decision about this model, word for word, with the version that carries it out. The line that holds the
 * decision must name the model. It names the version too, or no version when none carries the decision out yet.
 */
function buildDecision(files, id, pick) {
  if (!pick) return null;
  const decision = files.quote(pick.file, pick.quote);
  const line = files.open(pick.file).text.split("\n").find((item) => item.includes(id) && readable(item).includes(decision.text));
  if (!line) throw new Error(`model_record_decision_of_other_model:${id}:${pick.file}`);
  const versions = [...new Set(line.match(/[a-z][a-z\d-]*-\d+\.\d+\.\d+/g))];
  if (versions.length > 1) throw new Error(`model_record_decision_version_unclear:${id}:${versions.join(",")}`);
  return { ...decision, version: versions[0] ?? null };
}

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen"];

/**
 * Stops the build when no file supports a version that was chosen by hand, or when the written reason gives another number
 * of versions than the pick lists. `measured` names another version that the studies measured.
 */
function checkChoice(files, id, { chosenBy, reason, others = [], measuredIn = [], measured }, names, decision) {
  if (chosenBy === "only" && others.length > 0) throw new Error(`model_record_not_the_only_version:${id}`);
  if (chosenBy === "hand" && !reason.startsWith(`${COUNT_WORDS[others.length + 1]} versions were declared `)) throw new Error(`model_record_version_count_wrong:${id}:${others.length + 1}`);
  if (measured && !others.includes(`${measured}.json`)) throw new Error(`model_record_version_unknown:${id}:${measured}`);
  for (const study of measuredIn)
    if (!(measured ? [measured] : names).some((name) => files.open(study).text.includes(`"${name}"`))) throw new Error(`model_record_choice_not_measured:${id}:${study}`);
  const proved = measured ? names.some((name) => decision?.text.includes(name)) : measuredIn.length > 0;
  if (chosenBy === "hand" && !proved) throw new Error(`model_record_choice_not_proved:${id}`);
}

/** What a version forbids: in its own file, or in the companion file of the same name that some versions have. */
function prohibitedUses(files, file) {
  const companion = `${DECLARATIONS_FOLDER}/accountability/${file}`;
  return [`${DECLARATIONS_FOLDER}/${file}`, ...files.has(companion) ? [companion] : []]
    .flatMap((path) => texts(files, path, "prohibitedUses", files.json(path).prohibitedUses));
}

/** The worked example that stands beside a declaration, under the same name. */
const exampleOf = (file) => file.replace(/\.json$/, "-example.json");

/** The names under which a result states its own limits. */
const RESULT_LIMITS = ["limitations", "limitation", "notClaimed"];

/** The limits that a recorded result states itself, each one once and without those that the record holds already. */
function resultLimits(files, path, { outputPlace, output }, known) {
  const seen = new Set(known.map(({ text }) => squeeze(text)));
  const stated = (node, place) => node === null || typeof node !== "object" || node instanceof Digits ? [] : Object.entries(node).flatMap(([name, item]) => {
    const inner = Array.isArray(node) ? `${place}[${name}]` : `${place}.${name}`;
    return RESULT_LIMITS.includes(name) ? texts(files, path, inner, item) : stated(item, inner);
  });
  return stated(output, outputPlace).filter(({ text }) => !seen.has(squeeze(text)) && seen.add(squeeze(text)));
}

export function buildModelRecord(entry, pick, read) {
  const id = entry.experimentId, files = openFiles(read, id);
  let declaration = null;
  if (pick.version) {
    const path = `${DECLARATIONS_FOLDER}/${pick.version.file}`;
    declaration = { path, json: files.json(path) };
  }
  const own = declaration?.json, described = own?.producer.version;
  if (own && own.modelDefinitionId !== entry.id) throw new Error(`model_record_version_of_other_model:${id}:${pick.version.file}`);
  const decision = buildDecision(files, id, pick.decision);
  if (own) checkChoice(files, id, pick.version, [described, own.producer.implementationVersion].filter(Boolean), decision);
  const question = buildQuestions(files, id, entry.slug, pick.question), opened = openExample(files, id, pick.example);
  const side = (name, schema, namesSentence, absentSentence) => {
    const main = (pick[name] ?? []).map((field) => buildField(files, id, schema, field, declaration));
    if (declaration) return { state: "declared", main, ...declaredNames(own[`${schema}Schema`]), source: files.cite(declaration.path) };
    if (!opened) return { state: "absent", sentence: absentSentence };
    return { state: "names_only", sentence: namesSentence, main, ...recordedNames(opened[schema]), source: files.cite(pick.example.file) };
  };
  const outputs = side("outputs", "output", ABSENT.outputNames, ABSENT.outputs), inputs = side("inputs", "input", ABSENT.inputNames, ABSENT.inputs);
  const example = buildExample(files, id, pick, opened, { inputs: inputs.main ?? [], outputs: outputs.main ?? [] }, declaration);
  const declared = (key) => own ? texts(files, declaration.path, key, own[key]) : [];
  const quoted = (key) => (pick[key] ?? []).map((item) => files.quote(item.file, item.quote, item.at));
  const prohibited = own ? prohibitedUses(files, pick.version.file) : [];
  // A page must not hide what another version forbids because this version is described.
  // Versions whose files forbid the same uses in the same words share one list. Its places are those in the first file.
  const elsewhere = [];
  for (const file of pick.version?.others ?? []) {
    const { version } = files.json(`${DECLARATIONS_FOLDER}/${file}`).producer, items = prohibitedUses(files, file);
    const same = elsewhere.find((list) => list.items.length === items.length && list.items.every(({ text }, index) => text === items[index].text));
    if (same) same.versions.push(version);
    else if (items.length > 0) elsewhere.push({ versions: [version], items });
  }
  const studyLimits = !own && opened ? texts(files, pick.example.file, "limitations", opened.document.limitations) : [];
  const limits = [...declared("limitations"), ...quoted("limits"), ...studyLimits];
  const inResult = opened ? resultLimits(files, pick.example.file, opened, limits) : [];
  // The use that a result names counts for the version that gave the result, and for no other version.
  const resultUse = opened && !example.version.note
    ? texts(files, pick.example.file, `${opened.outputPlace}.permittedUse`, opened.output.permittedUse) : [];
  const studyUnits = !own && opened ? texts(files, pick.example.file, `${opened.outputPlace}.units`, opened.output.units) : [];
  return {
    schemaVersion: 1, id, slug: entry.slug, name: entry.name,
    version: own ? {
      state: "described", version: described, file: pick.version.file, source: files.cite(declaration.path),
      chosenBy: pick.version.chosenBy, reason: pick.version.reason ?? VERSION_REASONS[pick.version.chosenBy],
      others: (pick.version.others ?? []).map((file) => ({ file, example: files.has(`${DECLARATIONS_FOLDER}/${exampleOf(file)}`) ? exampleOf(file) : null })),
      calculation: { path: `platform/${own.producer.path}`, entry: own.producer.entry },
    } : { state: "absent", sentence: ABSENT.version },
    ...(decision ? { decision } : {}),
    question, outputs, inputs,
    units: part([...declared("units"), ...studyUnits, ...quoted("units")], ABSENT.units),
    method: buildMethod(files, id, pick.method),
    example,
    period: part(declared("horizon"), ABSENT.period),
    rounding: part([...declared("rounding"), ...quoted("rounding")], ABSENT.rounding),
    missingValues: part([...declared("missingValues"), ...quoted("missingValues")], ABSENT.missingValues),
    allowedUse: part([...declared("permittedUse"), ...resultUse], ABSENT.allowedUse),
    prohibitedUse: part(prohibited, own ? ABSENT.prohibitedUse : ABSENT.prohibitedUseUndeclared),
    ...(elsewhere.length ? { otherProhibitedUse: elsewhere } : {}),
    limits: part(limits, ABSENT.limits),
    ...(inResult.length ? { resultLimits: inResult } : {}),
    checks: part(CHECKS.flatMap(declared), ABSENT.checks),
    sources: files.sources(),
  };
}

/** Why a version is described, when a rule settles it. The words stay true after a newer version is declared. */
export const VERSION_REASONS = Object.freeze({
  admitted: "When this record was built, this was the version whose experiment result is admitted.",
  routed: "When this record was built, no version had an admitted experiment result, and this was the version connected to an API in the code.",
  only: "When this record was built, this was the only declared version of this model.",
});

export function buildModelRecords(read = (path) => readFileSync(resolve(repository, path))) {
  const catalogue = JSON.parse(Buffer.from(read(CATALOGUE_PATH)).toString("utf8"));
  const picks = JSON.parse(Buffer.from(read(PICKS_PATH)).toString("utf8"));
  const known = new Set(catalogue.map((entry) => entry.experimentId));
  for (const id of Object.keys(picks.models)) if (!known.has(id)) throw new Error(`model_record_pick_without_model:${id}`);
  return new Map(catalogue.map((entry) => {
    const pick = picks.models[entry.experimentId];
    if (!pick) throw new Error(`model_record_pick_missing:${entry.experimentId}`);
    return [fileName(entry.experimentId), buildModelRecord(entry, pick, read)];
  }));
}

/** The declared versions that a record does not list: "GF-M07:liquidity-stress-1.1.0.json". */
export function versionsNotListed(records, register) {
  const rows = new Map(register.models.map((row) => [row.experimentId, row]));
  return [...records.values()].flatMap(({ id, version }) => {
    const listed = version.state === "described" ? [version.file, ...version.others.map(({ file }) => file)] : [];
    return rows.get(id).declaredVersions.filter(({ file }) => !listed.includes(file)).map(({ file }) => `${id}:${file}`);
  });
}

const fileName = (id) => `${id.toLowerCase()}.json`;

/** JSON with one line for each small entry, so a changed value shows as one changed line. */
function layout(value, indent = "") {
  const plain = (item) => item === null || typeof item !== "object";
  const line = JSON.stringify(value);
  if (plain(value) || line.length <= 160 || Object.values(value).every(plain)) return line;
  if (!Array.isArray(value) && ("label" in value || "place" in value)) return line;
  const inner = `${indent} `, rows = Array.isArray(value) ? value.map((item) => layout(item, inner))
    : Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${layout(item, inner)}`);
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return `${open}\n${rows.map((row) => inner + row).join(",\n")}\n${indent}${close}`;
}
export const recordText = (record) => layout(record) + "\n";

function indexText(records) {
  const rows = [...records].map(([file, record]) => `  "${record.id}": () => import("./${file}"),`);
  const slugs = [...records.values()].map((record) => `  "${record.slug}": "${record.id}",`);
  return `// Written by scripts/build-model-records.mjs. Every import is dynamic, so opening one model never loads another.

/** The record file of each model, by model id. Read it through model-record.ts, which checks its shape. */
export const MODEL_RECORD_FILES: Readonly<Record<string, () => Promise<{ default: unknown }>>> = Object.freeze({
${rows.join("\n")}
});

/** The model id of each catalogue slug. */
export const MODEL_ID_BY_SLUG: Readonly<Record<string, string>> = Object.freeze({
${slugs.join("\n")}
});
`;
}

/** The text of every file in the records folder, by file name. */
export const recordFiles = (records) => new Map([...[...records].map(([file, record]) => [file, recordText(record)]), ["index.ts", indexText(records)]]);

function totals(records, files) {
  const all = [...records.values()], count = (test) => all.filter(test).length;
  const bytes = [...files.values()].reduce((sum, text) => sum + Buffer.byteLength(text), 0);
  const chosen = ["admitted", "routed", "only", "hand"].map((by) => `${by} ${count((r) => r.version.chosenBy === by)}`).join(", ");
  return [
    `${all.length} records and their index, ${bytes} bytes in all (${(bytes / 1_000_000).toFixed(3)} MB)`,
    `described version: ${count((r) => r.version.state === "described")} (${chosen}), none declared: ${count((r) => r.version.state === "absent")}`,
    `question: ${count((r) => r.question.state === "recorded")}`,
    `inputs and outputs declared: ${count((r) => r.outputs.state === "declared")}, names only: ${count((r) => r.outputs.state === "names_only")}`,
    `method: ${count((r) => r.method.state === "recorded")}, worked example: ${count((r) => r.example.state === "recorded")}`,
    `rounding: ${count((r) => r.rounding.state === "recorded")}, missing values: ${count((r) => r.missingValues.state === "recorded")}`,
    `allowed use: ${count((r) => r.allowedUse.state === "recorded")}, prohibited use: ${count((r) => r.prohibitedUse.state === "recorded")}, in the file of another version: ${count((r) => r.otherProhibitedUse)}, recorded decision: ${count((r) => r.decision)}`,
    `limits: ${count((r) => r.limits.state === "recorded")}, more limits in the result of the example: ${count((r) => r.resultLimits)}, source files cited: ${new Set(all.flatMap((r) => r.sources.map(({ path }) => path))).size}`,
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(repository, RECORDS_FOLDER), records = buildModelRecords(), files = recordFiles(records);
  const committed = existsSync(folder) ? readdirSync(folder).sort() : [];
  if (process.argv.includes("--check")) {
    const stale = [...files].filter(([file, text]) => !committed.includes(file) || readFileSync(resolve(folder, file), "utf8") !== text).map(([file]) => file);
    const extra = committed.filter((file) => !files.has(file));
    if (stale.length || extra.length) throw new Error(`model_records_stale:${[...stale, ...extra].join(",")}`);
    console.log("Model records match their sources.");
  } else {
    const missing = versionsNotListed(records, JSON.parse(readFileSync(resolve(repository, REGISTER_PATH), "utf8")));
    if (missing.length) throw new Error(`model_record_versions_not_listed:${missing.join(",")}`);
    mkdirSync(folder, { recursive: true });
    for (const file of committed) if (/^gf-m\d+\.json$/.test(file) && !files.has(file)) rmSync(resolve(folder, file));
    for (const [file, text] of files) writeFileSync(resolve(folder, file), text);
  }
  console.log(totals(records, files));
}
