import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
  ABSENT, CATALOGUE_PATH, DECLARATIONS_FOLDER, PICKS_PATH, RECORDS_FOLDER, VERSION_REASONS, buildModelRecord, buildModelRecords, recordFiles, recordText, versionsNotListed,
} from "../../../scripts/build-model-records.mjs";
import { loadPhrases, scanText } from "../../../scripts/claims-scan.mjs";
import { INVENTORY } from "./inventory.ts";
import { MODEL_EVIDENCE_REGISTER, REGISTER_PATH } from "./model-evidence.ts";
import {
  FIELD_KIND_WORDS, NO_VALUE, codeWords, decisionNote, entryName, newerVersion, loadModelRecord, modelRecordId, otherVersionNote, parseModelRecord, plainText, rowText, sourceOf,
  typeWords, versionsNotDescribed,
} from "./model-record.ts";

const REBUILD = "Run node scripts/build-model-records.mjs from platform/apps/web and read the difference.";
const repository = new URL("../../../../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, repository));
const json = (path) => JSON.parse(read(path).toString("utf8"));
const catalogue = json(CATALOGUE_PATH), picks = json(PICKS_PATH);
const entry = (id) => catalogue.find(({ experimentId }) => experimentId === id);
const committed = catalogue.map(({ experimentId }) => json(`${RECORDS_FOLDER}/${experimentId.toLowerCase()}.json`));
const records = committed.map(parseModelRecord);
const record = (id) => records.find((item) => item.id === id);
const registerRow = (id) => MODEL_EVIDENCE_REGISTER.models.find(({ experimentId }) => experimentId === id);

test("each of the 92 catalogue models has one record, and a rebuild from the sources gives the same files", (t) => {
  const files = recordFiles(buildModelRecords(read));
  assert.equal(catalogue.length, 92);
  assert.deepEqual(readdirSync(new URL(`${RECORDS_FOLDER}/`, repository)).sort(), [...files.keys()].sort());
  assert.deepEqual(committed.map(({ id, slug, name }) => [id, slug, name]), catalogue.map(({ experimentId, slug, name }) => [experimentId, slug, name]));
  let bytes = 0;
  for (const [file, text] of files) {
    bytes += Buffer.byteLength(text);
    assert.ok(read(`${RECORDS_FOLDER}/${file}`).toString("utf8") === text, `${file} differs from its sources. ${REBUILD}`);
  }
  t.diagnostic(`${files.size - 1} records and their index hold ${bytes} bytes`);
  assert.ok(bytes < 1_100_000, `the records hold ${bytes} bytes, the most is 1.1 MB`);
});

/** One line for each source file that is gone or has changed, with the model whose record must be built again. */
const staleSources = (from) => records.flatMap(({ id, sources }) => sources.flatMap(({ path, sha256 }) => {
  let bytes;
  try { bytes = from(path); } catch { return [`${id}: ${path} is missing. ${REBUILD}`]; }
  return createHash("sha256").update(bytes).digest("hex") === sha256 ? [] : [`${id}: ${path} has changed. ${REBUILD}`];
}));

test("every source file exists with its recorded sha256, and a changed or missing one names the models to rebuild", () => {
  assert.deepEqual(staleSources(read), []);
  const file = `${DECLARATIONS_FOLDER}/credit-oracle-1.0.0.json`;
  const users = records.filter(({ sources }) => sources.some(({ path }) => path === file)).map(({ id }) => id);
  assert.deepEqual(users, ["GF-M06"]);
  assert.deepEqual(staleSources((path) => path === file ? Buffer.concat([read(path), Buffer.from("\n")]) : read(path)), [`GF-M06: ${file} has changed. ${REBUILD}`]);
  assert.deepEqual(staleSources((path) => { if (path === file) throw new Error("ENOENT"); return read(path); }), [`GF-M06: ${file} is missing. ${REBUILD}`]);
});

/* The next two tests read the sources again without the build script. */

const squeeze = (text) => text.replace(/\s+/g, " ").trim();
/** Text without the marks that a reader of the rendered page does not see. */
const unmarked = (text) => squeeze(text.replace(/^[ \t]*>[ \t]?/gm, "").replace(/\]\([^)\s]+\)/g, "").replace(/[`*[\]]/g, "").replaceAll("&apos;", "'"));
const opened = new Map();
/** A source file, once: JSON with the recorded digits of every number, or text without marks. */
const source = (path) => {
  if (!opened.has(path)) {
    const text = read(path).toString("utf8");
    opened.set(path, path.endsWith(".json") ? JSON.parse(text, (_key, value, { source: digits }) => typeof value === "number" ? digits : value) : unmarked(text));
  }
  return opened.get(path);
};
const at = (root, place) => place.split(/[.[\]{}]+/).filter(Boolean).reduce((node, key) =>
  Array.isArray(node) ? node[/^\d+$/.test(key) ? key : node.findIndex(({ id }) => id === key)] : node?.[key], root);
/** Every text of a record that names its source and its place. */
const statements = (node) => node === null || typeof node !== "object" ? []
  : typeof node.text === "string" ? [node] : Object.values(node).flatMap(statements);

const stands = (path, { text, place }) => {
  const file = source(path);
  if (typeof file !== "string") return typeof at(file, place) === "string" && squeeze(at(file, place)).includes(squeeze(text));
  const heading = path.endsWith(".md") && place !== "opening" ? unmarked(place) : "";
  return file.includes(unmarked(text)) && file.includes(heading);
};

test("every unit, rule, limit, use and question stands word for word at its place in its source", (t) => {
  let count = 0;
  for (const item of records) for (const statement of statements(item)) {
    count += 1;
    const { path } = sourceOf(item, statement);
    assert.ok(stands(path, statement), `${item.id}: not found in ${path} at ${statement.place}: ${statement.text.slice(0, 120)}`);
  }
  t.diagnostic(`${count} recorded texts found in their sources`);
  // Controls: one changed word, and a true text at a wrong place.
  const [limit, next] = record("GF-M06").limits.items, { path } = sourceOf(record("GF-M06"), limit);
  assert.ok(stands(path, limit));
  assert.equal(stands(path, { ...limit, text: `${limit.text} Approved.` }), false);
  assert.equal(stands(path, { ...limit, place: next.place }), false);
});

/** The paragraphs, list items, table cells and code descriptions of a written file, each as one text without marks. */
const blocks = (path) => read(path).toString("utf8").split(/\n(?=\s*(?:\n|[-*+] |#|\|))/)
  .flatMap((block) => block.split(/^\s*\|/.test(block) ? " | " : '"""')).map((block) => unmarked(block.replace(/^\s*(?:[-*+]|#+|\|) /, "")));

/** The words before and after a quote in the paragraph, list item, table cell or JSON text that holds it. */
function around(path, { text, place }) {
  const quoted = unmarked(text), start = quoted.slice(0, 40), end = quoted.slice(-40);
  const whole = path.endsWith(".json") ? [unmarked(at(source(path), place))] : blocks(path);
  const holder = (words) => whole.find((block) => block.includes(quoted)) ?? whole.find((block) => block.includes(words));
  const first = holder(start), last = holder(end);
  return { before: first.slice(0, first.indexOf(start)).trim(), after: last.slice(last.lastIndexOf(end) + end.length).trim() };
}

/** What a quote has lost: the words that say what it is about, or a condition after its last word. Null when it lost neither. */
function lost(path, statement) {
  const { text } = statement, { before, after } = around(path, statement);
  const named = /^[\w -]+? (?:is|are|=(?!=))/.test(text) && !/^[^.;]*\b(?:their|its|this|that|these|those)\b/.test(text);
  if (before && !/[.?!]$/.test(before) && !named && !text.endsWith("?")) return `its subject: ${before.slice(-60)}`;
  return !/[.?!]$/.test(text) && /^[;,:(]?\s*(?:\w+ )?(?:only|unless|except|provided|if|when|where|but|not)\b/.test(after) ? `its condition: ${after.slice(0, 60)}` : null;
}

const questions = ({ question }) => question.state === "recorded" ? [question.main, ...question.others] : [];

test("a rule or a question keeps the words that say what it is about and the condition that follows it", () => {
  for (const item of records) for (const statement of [...item.method.rules, ...questions(item)]) {
    const { path } = sourceOf(item, statement);
    if (!/\.tsx?$/.test(path)) assert.equal(lost(path, statement), null, `${item.id}: ${statement.text.slice(0, 80)}`);
  }
  // Controls: two recorded rules without their first words and without their last words.
  const cut = (id, words, remove) => {
    const rule = record(id).method.rules.find(({ text }) => text.includes(words));
    return lost(sourceOf(record(id), rule).path, { ...rule, text: rule.text.replace(remove, "") });
  };
  assert.match(cut("GF-M55", "positionScale x sum", /^.*: (?=positionScale)/), /^its subject: .*fraction_of_capital\):$/);
  assert.equal(cut("GF-M57", "gross minus transaction", /^Net PnL: /), "its subject: Net PnL:");
  assert.match(cut("GF-M15", "sum over simple paths", /; computed only when.*$/), /^its condition: ; computed only when/);
  // A use case names every model that it links to. The question of these five pairs is answered by another model of the use case.
  for (const [id, use] of [["GF-M15", "triage-fraud-alerts"], ["GF-M17", "review-trade-documents"], ["GF-M81", "assess-bank-capital"], ["GF-M82", "stress-test-liquidity"], ["GF-M83", "stress-test-liquidity"]])
    assert.ok(!questions(record(id)).some(({ place }) => place === `use case ${use}`), `${id} does not answer the question of ${use}`);
});

const shown = (value) => typeof value === "boolean" ? value ? "yes" : "no"
  : value === null || typeof value === "string" ? value : value.denominator === "1" ? value.numerator : `${value.numerator}/${value.denominator}`;

test("every example value keeps the digits of its file", (t) => {
  let count = 0;
  for (const item of records) for (const row of [...item.example.inputs ?? [], ...item.example.outputs ?? []]) {
    count += 1;
    const recorded = at(source(sourceOf(item, row).path), row.place), about = `${item.id}: ${row.place}`;
    if (row.form === "rows") assert.equal(recorded.length, row.rows, about);
    else if (row.form === "list") assert.deepEqual(row.values, recorded.map(shown), about);
    else assert.equal(row.value, shown(recorded), about);
  }
  t.diagnostic(`${count} example values compared with their files`);
  const decimals = record("GF-M06").example.outputs.find(({ label }) => label === "Sum of the weighted facts");
  assert.equal(decimals.value, "-2.000000000000");
});

/** The fields of an example whose recorded value has none of the types that the record gives for the field. */
function wrongTypes({ example, sources, ...item }) {
  const file = json(sources[example.source].path);
  const typeOf = (value) => value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
  return [["inputs", example.inputPlace], ["outputs", example.outputPlace]].flatMap(([name, place]) => Object.entries(at(file, place)).flatMap(([field, value]) => {
    const types = item[name].all[field]?.replace("?", "").split("|") ?? [typeOf(value)];
    return types.includes(typeOf(value)) || Number.isInteger(value) && types.includes("number") ? [] : [`${name}.${field}: ${typeOf(value)}`];
  }));
}

test("the types of a field fit its value in the example", () => {
  const recorded = committed.filter(({ example }) => example.state === "recorded");
  for (const item of recorded) assert.deepEqual(wrongTypes(item), [], item.id);
  // Control: a declared list of whole numbers is no group of fields.
  const claims = structuredClone(recorded.find(({ id }) => id === "GF-M12"));
  assert.equal(claims.inputs.all.hashBits, "integer");
  claims.inputs.all.hashBits = "object";
  assert.deepEqual(wrongTypes(claims), ["inputs.hashBits: integer"]);
});

/** What the reader of one label cannot know: which row it points to, or what a value below zero means. */
function unclear({ label, value, values = [value] }) {
  const name = label.replace(/ \(below zero means [^)]+\)$/, "");
  if (/^(?:The same|It|This|That|These|Those) | (?:of|on|to|at|in|with|before|after|for|from|below|above|than) (?:that|these|those|them|this(?! year))\b| it\b| the other (?!case)/.test(name)) return "another row";
  const signed = /below zero|\b(?:change|results?|returns?|difference|gain or loss|net (?:tone|income)|sum|cash flow|lower end)\b/i;
  return values.some((item) => item?.startsWith("-")) && !signed.test(label) ? "the sign" : null;
}

test("a label is clear without the rows around it, and no main result is left out of the example", (t) => {
  let below = 0;
  for (const { id, outputs, inputs, example } of records)
    for (const item of [...outputs.main ?? [], ...inputs.main ?? [], ...example.outputs ?? [], ...example.inputs ?? []]) {
      assert.equal(unclear(item), null, `${id}: ${item.label}`);
      below += Number([item.value, ...item.values ?? []].some((value) => value?.startsWith("-")));
    }
  t.diagnostic(`${below} example values below zero have a label that says what the sign means`);
  for (const [label, value, missing] of [["Amount of that claim", "100", "another row"], ["The same change in percent", "2", "another row"], ["Must a person look at it?", "yes", "another row"],
    ["Loss for one share if the deal fails", "-10", "the sign"], ["Units held at the end", "-1", "the sign"], ["Units held at the end", "1", null]]) assert.equal(unclear({ label, value }), missing, label);

  const hidden = committed.flatMap(({ id, outputs, example }) => (example.outputs ? outputs.main : []).flatMap(({ path }, position) =>
    example.outputs.some(({ field }) => field === position) ? [] : [`${id}: ${path}`]));
  assert.deepEqual(hidden, ["GF-M38: projection.zeroCashCrossing.date"]);
  // The cash of that example never reaches zero, so there is no day, and another row says so.
  assert.equal(rowText(record("GF-M38").example.outputs.find(({ place }) => place.endsWith("projection.zeroCashCrossing.status"))), "not reached");
});

/** True when a file holds the same input as an example, quotes one of its results, or names its file. */
function speaksOf(path, { text }, example, file) {
  const input = at(source(file), example.inputPlace), name = file.split("/").at(-1), bytes = read(path).toString("utf8");
  const holds = (node) => node !== null && typeof node === "object" && (isDeepStrictEqual(node, input) || Object.values(node).some(holds));
  return path.endsWith(".json") ? holds(source(path))
    : bytes.includes(name) || bytes.includes(`"${name.replace("-example.json", "")}"`) || example.outputs.some(({ value }) => /\d{3}/.test(value) && text.includes(value));
}

test("what a record says about the origin of its example is said about that example", (t) => {
  const counts = { "in the file of the example": 0, "in another file": 0, "not stated": 0 };
  for (const { id, example, sources } of committed) {
    if (example.state !== "recorded") continue;
    const { origin } = example, file = sources[example.source].path;
    counts[origin.state === "absent" ? "not stated" : origin.source === example.source ? "in the file of the example" : "in another file"] += 1;
    if (origin.state === "recorded" && origin.source !== example.source)
      assert.ok(speaksOf(sources[origin.source].path, origin, example, file), `${id}: ${sources[origin.source].path} does not deal with ${file}`);
  }
  t.diagnostic(`origin of the example: ${Object.entries(counts).map(([where, count]) => `${count} ${where}`).join(", ")}`);
  // Controls: another case of the same study, the test of another model, and a text without the result it should quote.
  const build = (id, change) => { const copy = structuredClone(picks.models[id]); change(copy.example.origin); return buildModelRecord(entry(id), copy, read); };
  assert.throws(() => build("GF-M26", (origin) => { origin.input = "cases[1].input"; }), /^Error: model_record_origin_of_other_example:GF-M26:/);
  assert.throws(() => build("GF-M29", (origin) => { origin.file = picks.models["GF-M30"].example.origin.file; }), /^Error: model_record_origin_of_other_example:GF-M29:.*test_ipo_declaration/);
  assert.throws(() => build("GF-M01", (origin) => { origin.value = "interval.lower"; }), /^Error: model_record_example_value_missing:GF-M01:interval\.lower/);
  assert.throws(() => build("GF-M01", (origin) => { origin.value = "output.interval.lower"; }), /^Error: model_record_origin_of_other_example:GF-M01:/);
  const spinOff = committed.find(({ id }) => id === "GF-M25"), ipo = committed.find(({ id }) => id === "GF-M30");
  assert.equal(speaksOf(ipo.sources[ipo.example.origin.source].path, ipo.example.origin, spinOff.example, spinOff.sources[spinOff.example.source].path), false);
});

/** The limits and the use that the result of an example states, read from its file without the build script. */
function saidByResult({ example, sources }) {
  const found = [];
  const visit = (node, name) => {
    if (typeof node === "string" ? /^(limitations?|notClaimed)$/.test(name) : false) found.push(squeeze(node));
    else if (Array.isArray(node)) for (const item of node) visit(item, name);
    else if (node !== null && typeof node === "object") for (const [key, item] of Object.entries(node)) visit(item, key);
  };
  const output = at(source(sources[example.source].path), example.outputPlace);
  visit(output, "");
  return { limits: [...new Set(found)], use: output.permittedUse };
}

test("the limits and the use that a recorded result states are in the record of its model", (t) => {
  let limits = 0, uses = 0;
  const missing = (item, said) => {
    const held = new Set([...item.limits.items, ...item.resultLimits ?? []].map(({ text }) => squeeze(text)));
    return said.limits.filter((text) => !held.has(text));
  };
  for (const item of committed) {
    if (item.example.state !== "recorded") continue;
    const said = saidByResult(item), own = item.limits.items.map(({ text }) => squeeze(text));
    assert.deepEqual(missing(item, said), [], item.id);
    for (const { text } of item.resultLimits ?? []) assert.ok(!own.includes(squeeze(text)), `${item.id} shows a limit twice: ${text}`);
    const named = (item.allowedUse.items ?? []).some(({ text }) => text === said.use);
    assert.equal(named, said.use !== undefined && item.example.version.note === undefined, `${item.id}: ${said.use}`);
    limits += item.resultLimits?.length ?? 0;
    uses += Number(named);
  }
  t.diagnostic(`${limits} more limits and ${uses} uses come from the results of the examples`);
  // Controls: a record without its result limits, and the use named by the result of another version.
  const trend = committed.find(({ id }) => id === "GF-M51");
  assert.equal(missing({ ...trend, resultLimits: undefined }, saidByResult(trend)).length, 3);
  assert.equal(saidByResult(committed.find(({ id }) => id === "GF-M56")).use, "research_signal_and_risk_only_not_execution");
  assert.ok(!record("GF-M56").allowedUse.items.some(({ text }) => text.includes("_")), "the example of GF-M56 comes from another version");
});

const described = records.filter(({ version }) => version.state === "described");

test("each described version is a declared version of the model, and every hand choice has a written reason and a proof", (t) => {
  assert.deepEqual(records.filter(({ version }) => version.state === "absent").map(({ id }) => id), catalogue.map(({ experimentId }) => experimentId)
    .filter((id) => !picks.models[id].version));
  for (const { id, version } of described) {
    const declaration = json(`${DECLARATIONS_FOLDER}/${version.file}`), pick = picks.models[id].version;
    assert.equal(declaration.modelDefinitionId, entry(id).id, id);
    assert.equal(declaration.producer.version, version.version, id);
    assert.ok(existsSync(new URL(version.calculation.path, repository)), `${id}: ${version.calculation.path}`);
    for (const { file: other, example } of version.others) {
      assert.equal(example, existsSync(new URL(`${DECLARATIONS_FOLDER}/${other.replace(".json", "-example.json")}`, repository)) ? other.replace(".json", "-example.json") : null, `${id}: ${other}`);
      assert.equal(json(`${DECLARATIONS_FOLDER}/${other}`).modelDefinitionId, entry(id).id, `${id}: ${other}`);
    }
    if (version.chosenBy === "hand") {
      assert.ok(version.others.length > 0 && pick.measuredIn.length > 0 && pick.reason.length > 60, id);
      assert.ok(!Object.values(VERSION_REASONS).includes(version.reason), id);
      // The studies measured this version, or a recorded decision names it and the reason says which version they measured.
      if (pick.measured) assert.ok(record(id).decision.text.includes(version.version) && version.reason.includes(pick.measured), id);
      for (const [name] of version.reason.matchAll(/[a-z0-9-]+-\d+\.\d+\.\d+/g)) assert.ok(version.others.some(({ file }) => file === `${name}.json`), `${id}: ${name}`);
    } else {
      assert.equal(version.reason, VERSION_REASONS[version.chosenBy], id);
      if (version.chosenBy === "only") assert.deepEqual(version.others, [], id);
    }
  }
  const hand = described.filter(({ version }) => version.chosenBy === "hand").map(({ id }) => id);
  t.diagnostic(`${described.length} described versions, ${hand.length} chosen by hand: ${hand.join(", ")}`);
});

const DECISIONS = "platform/services/quant-engine/OWNER-DECISIONS-2026-12-24.md";

test("every model with a recorded decision shows it word for word and names the version that carries it out", (t) => {
  const plain = (cell) => cell.replaceAll("`", "").trim(), versionIn = (words) => /[a-z][a-z-]*-\d+\.\d+\.\d+/.exec(words)?.[0];
  const decisions = new Map([...read(DECISIONS).toString("utf8").matchAll(/^\| (GF-M\d{2}) \(#\d+\) \| ([^|]+) \| ([^|]+) \|/gm)]
    .map(([, id, cell, by]) => [id, { text: plain(cell), version: versionIn(by) ?? versionIn(cell) ?? null }]));
  assert.ok(decisions.size > 0);
  const shown = new Map(records.flatMap(({ id, decision, sources }) => decision && sources[decision.source].path === DECISIONS
    ? [[id, { text: decision.text, version: decision.version }]] : []));
  assert.deepEqual(shown, decisions);
  const others = records.filter(({ id, decision }) => decision && !decisions.has(id));
  for (const { id, decision } of others) {
    assert.match(decision.text, new RegExp(`^${id} .*decision of \\d+ \\w+ \\d{4}`));
    assert.equal(decision.version, versionIn(decision.text), id);
  }
  // The note never says that a version follows a decision which another version carries out.
  const note = (id) => decisionNote(record(id));
  assert.equal(record("GF-M56").version.version, "carry-trade-1.1.0");
  assert.match(note("GF-M56"), / It is about the version described here\.$/);
  assert.match(note("GF-M51"), / names trend-following-1\.1\.0 as the version that carries it out\. That is not the version described here\.$/);
  assert.match(note("GF-M73"), / names no version that carries it out yet\.$/);
  assert.equal(note("GF-M06"), null);
  t.diagnostic(`recorded decisions: ${[...decisions.keys(), ...others.map(({ id }) => id)].join(", ")}`);
});

/** What the files of one model forbid, by version, read without the build script. */
function forbidden({ version }) {
  if (version.state !== "described") return {};
  return Object.fromEntries([version.file, ...version.others.map((other) => other.file)].flatMap((file) => {
    const own = json(`${DECLARATIONS_FOLDER}/${file}`), companion = `${DECLARATIONS_FOLDER}/accountability/${file}`;
    const uses = [...own.prohibitedUses ?? [], ...existsSync(new URL(companion, repository)) ? json(companion).prohibitedUses : []];
    return uses.length ? [[own.producer.version, uses]] : [];
  }));
}

test("a use that the file of any declared version forbids is shown with its version", (t) => {
  const shown = ({ version, prohibitedUse, otherProhibitedUse }) => Object.fromEntries([
    ...prohibitedUse.state === "recorded" ? [[version.version, prohibitedUse.items.map(({ text }) => text)]] : [],
    ...otherProhibitedUse.flatMap(({ versions, items }) => versions.map((other) => [other, items.map(({ text }) => text)])),
  ]);
  for (const item of records) assert.deepEqual(shown(item), forbidden(item), item.id);
  const own = records.filter(({ prohibitedUse }) => prohibitedUse.state === "recorded"), other = records.filter(({ otherProhibitedUse }) => otherProhibitedUse.length > 0);
  t.diagnostic(`prohibited use in the file of the described version: ${own.map(({ id }) => id).join(", ")}; of another version: ${other.map(({ id }) => id).join(", ")}`);
  const trend = record("GF-M51");
  assert.equal(trend.prohibitedUse.sentence, ABSENT.prohibitedUse);
  assert.notDeepEqual(shown({ ...trend, otherProhibitedUse: [] }), forbidden(trend));
  // A companion file that is added later reaches the record without a change to the picks.
  const added = `${DECLARATIONS_FOLDER}/accountability/${trend.version.file}`;
  const later = buildModelRecord(entry("GF-M51"), picks.models["GF-M51"], (path) => path === added ? Buffer.from('{"prohibitedUses":["Orders."]}') : read(path));
  assert.deepEqual([later.prohibitedUse.items[0].text, later.sources[later.prohibitedUse.items[0].source].path], ["Orders.", added]);
  assert.equal(otherVersionNote(trend.otherProhibitedUse[0].versions), "The files of trend-following-1.1.0, trend-following-1.2.0 and trend-following-1.3.0, other versions of this model, forbid these uses.");
  // Versions that forbid the same uses share one list.
  for (const { id, otherProhibitedUse } of records) assert.equal(new Set(otherProhibitedUse.map(({ items }) => items.map(({ text }) => text).join("\n"))).size, otherProhibitedUse.length, id);
  assert.ok(record("GF-M13").otherProhibitedUse.some(({ versions }) => versions.length > 1));
  assert.equal(otherVersionNote(["a-1.1.0"]), "The file of a-1.1.0, another version of this model, forbids these uses.");
  assert.equal(otherVersionNote(["a-1.0.0", "a-1.1.0", "b-1.0.0"]), "The files of a-1.0.0, a-1.1.0 and b-1.0.0, other versions of this model, forbid these uses.");
});

/** The version to describe: the admitted one, else the one connected to an API, else the only one. Null when a person must choose. */
function settled(versions, routed) {
  const admitted = versions.filter(({ relation }) => relation === "admitted_version");
  const connected = versions.filter(({ version }) => routed.includes(version.replaceAll(".", "_")));
  const [chosenBy, found] = admitted.length === 1 ? ["admitted", admitted] : connected.length === 1 ? ["routed", connected] : ["only", versions];
  return found.length === 1 ? { chosenBy, file: found[0].file } : null;
}

test("a version declared after the record was built is listed and fails nothing", (t) => {
  const row = (version, relation = "no_registered_experiment") => ({ version, file: `${version}.json`, relation });
  assert.deepEqual(settled([row("a-1.0.0"), row("a-1.1.0", "admitted_version")], ["a-1_0_0"]), { chosenBy: "admitted", file: "a-1.1.0.json" });
  assert.deepEqual(settled([row("a-1.0.0"), row("a-1.1.0")], ["a-1_0_0"]), { chosenBy: "routed", file: "a-1.0.0.json" });
  assert.deepEqual(settled([row("a-1.0.0")], []), { chosenBy: "only", file: "a-1.0.0.json" });
  assert.equal(settled([row("a-1.0.0"), row("a-1.1.0")], []), null);

  const credit = record("GF-M06"), declared = registerRow("GF-M06").declaredVersions;
  const later = { version: "credit-oracle-9.0.0", file: "credit-oracle-9.0.0.json" };
  assert.deepEqual(versionsNotDescribed(credit, [...declared.filter(({ file }) => [credit.version.file, ...credit.version.others.map((other) => other.file)].includes(file)), later]), [later]);
  assert.deepEqual(versionsNotDescribed(record("GF-M17"), [later]), [later]);

  // A higher number of the same name is the newer version. Another name is another calculation, and 1.10 comes after 1.9.
  const newer = (id, ...versions) => newerVersion(record(id), versions.map((version) => ({ version })));
  assert.equal(newer("GF-M07", "liquidity-stress-1.0.0", "liquidity-stress-1.10.0", "liquidity-stress-1.9.0"), "liquidity-stress-1.10.0");
  assert.equal(newer("GF-M07", "liquidity-stress-1.0.0", "liquidity-stress-0.9.0", "liquidity-stress-extra-2.0.0"), null);
  assert.equal(newer("GF-M17", "any-1.0.0"), null);

  // A record is written only when it lists every declared version, so "only" and a written number of versions are true.
  const [, file] = [...buildModelRecords()].find(([name]) => name === "gf-m16.json"), only = new Map([["gf-m16.json", file]]);
  const registered = (versions) => ({ models: [{ experimentId: "GF-M16", declaredVersions: versions.map((name) => ({ file: `${name}.json` })) }] });
  assert.deepEqual(versionsNotListed(only, registered(["tax-residency-1.0.0", "tax-residency-1.1.0", "tax-residency-1.2.0"])), ["GF-M16:tax-residency-1.2.0.json"]);
  assert.deepEqual(versionsNotListed(only, registered(["tax-residency-1.0.0", "tax-residency-1.1.0"])), []);
  const { version: chosen, ...rest } = picks.models["GF-M16"], build = (change) => () => buildModelRecord(entry("GF-M16"), { ...rest, version: { ...chosen, ...change } }, read);
  assert.throws(build({ others: [...chosen.others, "tax-residency-1.0.0.json"] }), /^Error: model_record_version_count_wrong:GF-M16:3/);
  assert.throws(build({ chosenBy: "only" }), /^Error: model_record_not_the_only_version:GF-M16/);

  // The register changes with other work, so a difference is printed here and never fails.
  for (const item of records) {
    const { declaredVersions, routedApiVersions } = registerRow(item.id);
    const newer = versionsNotDescribed(item, declaredVersions), rule = settled(declaredVersions, routedApiVersions);
    if (newer.length) t.diagnostic(`${item.id}: newer than the version described: ${newer.map(({ version }) => version).join(", ")}`);
    else if (rule && rule.file !== item.version.file) t.diagnostic(`${item.id}: the register now points to ${rule.file}, the record describes ${item.version.file}`);
    else if (!rule && item.version.state === "described" && item.version.chosenBy !== "hand") t.diagnostic(`${item.id}: no rule settles the version any more`);
  }
});

/** The parts that a person wrote. Everything else in a record is copied from a committed file. */
const WRITTEN = new Set(["label", "reason", "sentence", "note", "give", "does", "get"]);
const strings = (node, key = "", sourced = false) => typeof node === "string" ? [{ text: node, key, sourced }]
  : node === null || typeof node !== "object" ? []
    : Object.entries(node).flatMap(([name, item]) => strings(item, Array.isArray(node) ? key : name, sourced || "source" in node || "sha256" in node));

test("a claim phrase stands only in a copied text with its source, never in a sentence written for the page", (t) => {
  const phrases = loadPhrases("served");
  const hits = (items) => items.flatMap(({ id, ...item }) => strings(item).flatMap((found) =>
    scanText(found.text.replaceAll("\n", " "), "record.json", phrases).map(({ phrase, match }) => ({ id, phrase, match, ...found }))));
  const found = hits(records);
  assert.deepEqual(found.filter(({ key }) => WRITTEN.has(key)), []);
  assert.deepEqual(found.filter(({ sourced }) => !sourced), []);
  t.diagnostic(`${found.length} claim phrases in ${new Set(found.map(({ id }) => id)).size} models, all in copied texts`);
  const [written] = hits([{ id: "GF-M06", method: { state: "recorded", give: "You give facts to a certified model.", does: "It adds.", get: "You get a sum.", rules: [] } }]);
  assert.deepEqual([written.phrase, written.key, written.sourced], ["cert-certified", "give", false]);
});

test("a record takes nothing from the evidence register, the old write-ups or uncleared data", () => {
  const opened = [];
  buildModelRecords((path) => { opened.push(path); return read(path); });
  assert.ok(!opened.includes(REGISTER_PATH));
  assert.deepEqual(opened.filter((path) => path.startsWith("_models/")), []);
  assert.deepEqual(records.flatMap(({ id, sources }) => sources.filter(({ path }) => /ecb|usda|noaa/i.test(path)).map(({ path }) => `${id}: ${path}`)), []);
  const states = new Set(MODEL_EVIDENCE_REGISTER.models.map(({ evidenceState }) => evidenceState));
  for (const { id, ...item } of committed) for (const { text } of strings(item)) assert.ok(!states.has(text), `${id}: ${text}`);
});

test("an absent part has one plain sentence, and a model without a declaration shows no unit", () => {
  const sentences = new Set(Object.values(ABSENT));
  for (const sentence of [...sentences, ...Object.values(VERSION_REASONS)]) assert.match(sentence, /^[A-Z][^_{}[\]]+\.$/);
  for (const item of records) {
    for (const part of Object.values(item)) if (part?.state === "absent") assert.ok(sentences.has(part.sentence), `${item.id}: ${part.sentence}`);
    if (item.version.state === "described") continue;
    for (const [name, side] of [["outputs", item.outputs], ["inputs", item.inputs]]) {
      assert.notEqual(side.state, "declared", item.id);
      assert.equal(side.sentence, side.state === "absent" ? ABSENT[name] : ABSENT[`${name.slice(0, -1)}Names`], item.id);
      for (const field of [...side.main ?? [], ...item.example[name] ?? []]) assert.equal(field.unit, null, `${item.id}: ${field.label}`);
    }
  }
  // The only model without a recorded calculation: its files hold a checker for written answers.
  assert.deepEqual(records.filter(({ outputs }) => outputs.state === "absent").map(({ id }) => id), ["GF-M76"]);
  assert.match(record("GF-M76").method.does, /The assistant itself is not recorded\./);
});

test("a record that breaks its shape fails with the model id and the reason", () => {
  const broken = (id, change) => { const copy = structuredClone(committed.find((item) => item.id === id)); change(copy); return () => parseModelRecord(copy); };
  assert.throws(broken("GF-M06", (item) => { item.score = 5; }), /^Error: model_record_invalid:GF-M06:.*score/);
  assert.throws(broken("GF-M06", (item) => { delete item.limits; }), /^Error: model_record_invalid:GF-M06:limits:/);
  assert.throws(broken("GF-M06", (item) => { item.limits.items = []; }), /^Error: model_record_invalid:GF-M06:limits/);
  assert.throws(broken("GF-M06", (item) => { item.sources[0].sha256 = "unknown"; }), /^Error: model_record_invalid:GF-M06:sources\.0\.sha256:not a sha256/);
  assert.throws(broken("GF-M06", (item) => { item.limits.items[0].source = 99; }), /^Error: model_record_invalid:GF-M06:limits\.items\.0\.source:no source at position 99/);
  assert.throws(broken("GF-M06", (item) => { item.outputs.main[0].path = "creditGrade"; }), /^Error: model_record_invalid:GF-M06:outputs\.main:unknown field creditGrade/);
  assert.throws(broken("GF-M06", (item) => { item.outputs.main[0].kind = "stars"; }), /^Error: model_record_invalid:GF-M06:outputs\.main\.0\.kind/);
  assert.throws(broken("GF-M06", (item) => { item.example.inputs[0].field = 40; }), /^Error: model_record_invalid:GF-M06:example\.inputs:no main field at position 40/);
  assert.throws(broken("GF-M06", (item) => { item.example.outputs[0].value = 0.1; }), /^Error: model_record_invalid:GF-M06:example\.outputs/);
  assert.throws(broken("GF-M17", (item) => { item.outputs.main[0].unit = { text: "days", place: "units" }; }), /^Error: model_record_invalid:GF-M17:outputs:"[^"]+" has a unit and no declaration/);
  assert.throws(() => parseModelRecord(null), /^Error: model_record_invalid:unknown:/);
});

test("a changed unit, a missing source, an unknown field or an unproved choice stops the build and names the model", () => {
  const file = `${DECLARATIONS_FOLDER}/credit-oracle-1.0.0.json`, pick = picks.models["GF-M06"];
  const build = (change = () => {}, from = read) => { const copy = structuredClone(pick); change(copy); return buildModelRecord(entry("GF-M06"), copy, from); };
  const edited = (path, before, after) => (wanted) => {
    if (wanted !== path) return read(wanted);
    const text = read(path).toString("utf8");
    assert.ok(text.includes(before), before);
    return Buffer.from(text.replaceAll(before, after));
  };
  const text = read(`${RECORDS_FOLDER}/gf-m06.json`).toString("utf8");
  assert.equal(recordText(build()), text);
  // A changed unit no longer holds the words of the pick. A changed value or limit gives another record.
  assert.throws(() => build(undefined, edited(file, "Dimensionless probabilities", "Percentages")), /^Error: model_record_quote_missing:GF-M06:.*Dimensionless probabilities/);
  assert.notEqual(recordText(build(undefined, edited(pick.example.file, "0.119202922022", "0.119202922023"))), text);
  assert.notEqual(recordText(build(undefined, edited(file, json(file).limitations[0], "None."))), text);
  assert.throws(() => build((copy) => { copy.outputs[0].kind = "minor_units"; copy.outputs[0].words = "Dimensionless probabilities in [0,1], decimal strings."; }), /^Error: model_record_unit_kind_mismatch:GF-M06:probabilityOfDefault:minor_units/);
  assert.throws(() => build((copy) => { delete copy.outputs[0].unit; }), /^Error: model_record_unit_missing:GF-M06:probabilityOfDefault/);
  // A unit that is read from a declared name must stand in the name of its own field.
  assert.equal(record("GF-M06").example.inputs.find(({ place }) => place.endsWith("scorecard.horizonMonths")).unit.text, "Months");
  assert.throws(() => build((copy) => { copy.example.inputs.find(({ path }) => path === "scorecard.horizonMonths").unit = "inputSchema.properties.scorecard.required[1]"; }), /^Error: model_record_unit_of_other_field:GF-M06:scorecard\.horizonMonths:version/);
  // One declared sentence can hold the units of many fields. A field shows the words about itself, not those about its neighbour.
  for (const [id, side, name, words] of [["GF-M04", "inputs", "horizonMonths", /^Months$/], ["GF-M48", "inputs", "sweepPpm", /sweepPpm/], ["GF-M56", "outputs", "cip.basisBps", /^Bps$/]])
    assert.match(record(id)[side].main.find(({ path }) => path === name).unit.text, words, id);
  assert.throws(() => build(undefined, (path) => { if (path === file) throw new Error("ENOENT"); return read(path); }), new RegExp(`^Error: model_record_source_missing:GF-M06:${file}`));
  assert.throws(() => build((copy) => { copy.outputs[0].path = "creditGrade"; }), /^Error: model_record_field_not_declared:GF-M06:output:creditGrade/);
  assert.throws(() => build((copy) => { copy.example.outputs[0].path = "creditGrade"; }), /^Error: model_record_example_value_missing:GF-M06:creditGrade/);
  assert.throws(() => build((copy) => { copy.version.measuredIn = ["platform/evaluation/protocols/gfm10-fraud-graph-v1.json"]; }), /^Error: model_record_choice_not_measured:GF-M06/);
  assert.throws(() => build((copy) => { copy.version.measuredIn = []; }), /^Error: model_record_choice_not_proved:GF-M06/);
  assert.throws(() => build((copy) => { copy.version.measured = "credit-oracle-9.0.0"; }), /^Error: model_record_version_unknown:GF-M06:credit-oracle-9\.0\.0/);
  assert.throws(() => build((copy) => { copy.decision = { file: DECISIONS, quote: "Refuse outcomes that overlap" }; }), /^Error: model_record_decision_of_other_model:GF-M06/);
  const second = edited(DECISIONS, "| `trend-following-1.1.0` |", "| `trend-following-1.1.0` or `trend-following-1.2.0` |");
  assert.throws(() => buildModelRecord(entry("GF-M51"), picks.models["GF-M51"], second), /^Error: model_record_decision_version_unclear:GF-M51:trend-following-1\.1\.0,trend-following-1\.2\.0/);
  const carry = structuredClone(picks.models["GF-M56"]);
  delete carry.decision;
  assert.throws(() => buildModelRecord(entry("GF-M56"), carry, read), /^Error: model_record_choice_not_proved:GF-M56/);
  assert.throws(() => build((copy) => { copy.version.file = "fraud-graph-1.0.0.json"; }), /^Error: model_record_version_of_other_model:GF-M06/);
  assert.throws(() => build((copy) => { copy.method.get = "You get 97 results."; }), /^Error: model_record_method_number_not_recorded:GF-M06:97/);
  assert.throws(() => buildModelRecords((path) => path === PICKS_PATH ? Buffer.from(JSON.stringify({ models: {} })) : read(path)), /^Error: model_record_pick_missing:GF-M01/);
});

test("an id, a catalogue slug and a public slug open the record of one model, and no other file is loaded with it", async () => {
  for (const { slug, sourceSlug } of INVENTORY) {
    const id = modelRecordId(slug);
    assert.equal(record(id)?.slug, sourceSlug, slug);
    assert.equal(modelRecordId(sourceSlug), id, slug);
  }
  assert.equal(modelRecordId("cash-flow-runway"), "GF-M38");
  assert.deepEqual(await loadModelRecord("credit-oracle"), record("GF-M06"));
  assert.deepEqual(await loadModelRecord("gf-m06"), record("GF-M06"));
  for (const unknown of ["", "GF-M93", "no-such-model", "constructor"]) assert.equal(await loadModelRecord(unknown), null, unknown);
  const index = read(`${RECORDS_FOLDER}/index.ts`).toString("utf8");
  assert.equal([...index.matchAll(/\(\) => import\("\.\/gf-m\d\d\.json"\)/g)].length, 92);
  assert.doesNotMatch(index, /^\s*import\b/m);
  const reads = /(?:from|import|import\()\s*"[^"]*\.json"|node:fs/;
  assert.match('import data from "./model-records/gf-m01.json"', reads);
  assert.doesNotMatch(read("platform/apps/web/src/lib/site/model-record.ts").toString("utf8"), reads);
});

test("codes, types and values are printed in plain words with the recorded digits", () => {
  assert.equal(codeWords("minimum_variance"), "minimum variance");
  assert.equal(codeWords("rule:fanOut"), "rule: fan out");
  assert.equal(codeWords("per1000Words"), "per 1000 words");
  assert.equal(plainText({ text: "research_screen_only" }), "research screen only");
  assert.equal(plainText({ text: "Full experiment not_run; no claim" }), "Full experiment not_run; no claim", "a sentence stays word for word");
  assert.equal(plainText({ text: "trend-following-1.0.0" }), "trend-following-1.0.0");
  assert.equal(typeWords(["null", "integer"]), "whole number or empty");
  assert.equal(typeWords(["number", "string"]), "number or text");
  const row = { label: "Value", kind: "ratio", unit: null, source: 0, place: "value" };
  assert.equal(rowText({ ...row, form: "value", value: "0.10" }), "0.10");
  assert.equal(rowText({ ...row, form: "value", value: null }), NO_VALUE);
  assert.equal(rowText({ ...row, form: "list", values: ["31/470", null] }), `31/470, ${NO_VALUE}`);
  assert.equal(rowText({ ...row, form: "list", values: [] }), "none");
  assert.equal(rowText({ ...row, form: "rows", rows: 1 }), "1 row");
  assert.equal(rowText({ ...row, kind: "status", form: "value", value: "manual_escalation" }), "manual escalation");
  for (const item of records) for (const example of [...item.example.inputs ?? [], ...item.example.outputs ?? []]) {
    assert.ok(rowText(example).length > 0 && FIELD_KIND_WORDS[example.kind], `${item.id}: ${example.label}`);
    assert.ok(example.kind !== "status" || !rowText(example).includes("_"), `${item.id}: ${rowText(example)}`);
  }
  const nameOf = (id, text) => entryName(record(id), record(id).units.items.find((item) => item.text === text));
  assert.equal(nameOf("GF-M72", "hours"), "lookback hours");
  assert.equal(nameOf("GF-M14", "integer minutes"), "latency");
  const share = record("GF-M09").method.rules.find((rule) => rule.place.endsWith("concentration"));
  assert.deepEqual([entryName(record("GF-M09"), share), share.text.slice(0, 19)], ["concentration", "vendor annual spend"], "a formula that needs its name");
  assert.deepEqual(record("GF-M31").limits.items.map((item) => entryName(record("GF-M31"), item)).filter(Boolean), [], "a text in a list has no name");
  assert.equal(entryName(record("GF-M76"), record("GF-M76").units.items[0]), null, "a text in a written note has no name");
  assert.equal(entryName(record("GF-M12"), record("GF-M12").resultLimits[0]), "not claimed");
  assert.throws(() => sourceOf(record("GF-M06"), { source: 99 }), /model_record_source_unknown:GF-M06:99/);
});
