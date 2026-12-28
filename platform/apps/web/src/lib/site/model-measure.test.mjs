// What was measured: every recorded value against its file by a second reader, every hand-written sentence against the
// figures beside it, every test that the evidence register does not list, and controls that show that a changed value, a
// missing source, a hidden failed test and an unknown field are found.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { loadPhrases, scanText } from "../../../scripts/claims-scan.mjs";
import {
  DEFINITIONS_PATH, MEASURES_FOLDER, REGISTER_PATH, buildModelMeasures, findStudies, measureFile, measureTotals, outputTexts, parseDefinitions, staleMeasure, testedVersion,
} from "../../../scripts/build-model-measures.mjs";
import { INVENTORY } from "./inventory.ts";
import {
  ABSENT_MEASURE, FIGURE_ROLES, MADE_UP_DATA, MADE_UP_PRICES, MEASURE_KINDS, MODELS_WITH_A_FILE, NONE_RECORDED, NOT_A_SERVICE_TIME, NOT_A_ZERO, NO_CONTRIBUTORS,
  MAINTAINER, MAINTAINER_MEANS, NO_REGISTER_OWNER, NO_RANGE, NO_TEST, OLDER_VERSION_NOTE, REGISTER_OWNER_UNREAD, UNDECLARED_VERSION_NOTE, ORIGIN_NOT_STATED, PASSED_MEANS, countOutcomes, disagreementsOf, isGapPlace, isOneCalculationTime, isRecordedNumber,
  loadModelMeasures, measureGlance, measureProblems, measureRow, measureSet, measureSourceHref, measuredModel, modelPeople, modelStatistics, registerOwnerSentence, outcomeLabel,
  outcomeWord, parseModelMeasures, shortFormNote, testsOnRecord, unreadStudies,
} from "./model-measure.ts";
import { MEASURE_FILES, OWNER_ROLES, RECORDED_REASONS, TEST_DATES } from "./model-measures/index.ts";

const repository = new URL("../../../../../../", import.meta.url);
const texts = new Map();
const read = (path) => {
  if (!texts.has(path)) texts.set(path, readFileSync(new URL(path, repository), "utf8"));
  return texts.get(path);
};
const committed = readdirSync(new URL(`${MEASURES_FOLDER}/`, repository));
const files = committed.filter((name) => name.endsWith(".json")).sort().map((name) => JSON.parse(read(`${MEASURES_FOLDER}/${name}`)));
const fileOf = (model) => files.find((file) => file.model === model);
const measures = files.flatMap((file) => file.measures.map((measure) => ({ file, measure, name: `${file.model}/${measure.id}` })));
const register = JSON.parse(read(REGISTER_PATH));
const rowOf = (model) => register.models.find((row) => row.experimentId === model);
const definitions = parseDefinitions(JSON.parse(read(DEFINITIONS_PATH)));
const studies = await findStudies();
const built = await buildModelMeasures({ studies });
const BAD = ["failed", "inconclusive"];

/* ---------- a second reader of the sources ---------- */

/** Numbers keep the digits of the file. */
const roots = new Map();
const rootOf = (path) => {
  if (!roots.has(path)) roots.set(path, JSON.parse(read(path), (_key, value, context) => typeof value === "number" ? { digits: context.source } : value));
  return roots.get(path);
};
const PART = /\[("(?:[^"\\]|\\.)*")\]|\[(\d+)\]|([A-Za-z_]\w*)/g;
function standsAt(root, place) {
  assert.equal(place.replace(PART, "").replaceAll(".", ""), "", `unreadable place ${place}`);
  return [...place.matchAll(PART)].reduce((value, [, quoted, index, name]) => value?.[quoted ? JSON.parse(quoted) : name ?? Number(index)], root);
}
/** The text of a recorded value: digits, a word, or a fraction. Null for a recorded null, undefined where nothing stands. */
const written = (value) => value === null || value === undefined ? value : typeof value !== "object" ? String(value)
  : Object.hasOwn(value, "digits") ? value.digits : Object.hasOwn(value, "numerator") ? `${written(value.numerator)}/${written(value.denominator)}` : undefined;

/** The section below one heading of a Markdown file, and the values that it gives for one named item. */
function inDocument(path, place) {
  const lines = read(path).split("\n");
  const headings = lines.flatMap((line, index) => /^#+ /.test(line) ? [{ index, title: line.replace(/^#+ /, "").replace(/[*`]/g, "") }] : []);
  const found = headings.filter(({ title }) => place === title || place.startsWith(`${title}, `));
  assert.equal(found.length, 1, `${path}: ${place}`);
  const [{ index, title }] = found;
  const section = lines.slice(index, headings.find((heading) => heading.index > index)?.index ?? lines.length).join("\n");
  if (place === title) return { whole: null, parts: section };
  const item = place.slice(title.length + 2);
  const from = section.split(`\`${item}\` = `);
  assert.equal(from.length, 2, `${path}: ${place}`);
  const [, value, unit, count] = /^(\S+) ([^;()]+?)(?: \(n=(\d+)\))?[;.]\s/.exec(from[1]);
  return { whole: [value, unit, count], parts: null };
}
/** True when a recorded text stands at its place. A text that is not a number may be a quoted part of a longer one. */
function stands({ text, place }, path) {
  const line = /^line (\d+)$/.exec(place);
  if (line) {
    const from = read(path).split("\n").slice(Number(line[1]) - 1);
    return from.slice(0, 6).join(" ").replace(/\s+/g, " ").includes(text) && from[0].includes(text.split(" ")[0]);
  }
  if (path.endsWith(".md")) {
    const { whole, parts } = inDocument(path, place);
    return whole ? whole.includes(text) : parts.replace(/\s+/g, " ").includes(text);
  }
  const value = written(standsAt(rootOf(path), place));
  return value === text || (typeof value === "string" && !isRecordedNumber(value) && value.replace(/\s+/g, " ").includes(text));
}
/** Every recorded text in a value, wherever it stands. */
const statementsIn = (value) => value === null || typeof value !== "object" ? []
  : Object.hasOwn(value, "text") && Object.hasOwn(value, "source") ? [value] : Object.values(value).flatMap(statementsIn);
/** The recorded texts of one model's file, with the outcomes of its test files. */
const recordedIn = (file) => [...statementsIn([file.measures, file.unread, file.attempts, file.explained, file.testFiles.map((item) => item.stated)]), ...file.testFiles.filter((item) => item.text !== null)];
const digest = (path) => createHash("sha256").update(readFileSync(new URL(path, repository))).digest("hex");
/** The last name in a place, without the word that only says that a value follows. */
const fieldOf = (place) => place.replace(/\.value$/, "").split(/[.[]/).filter(Boolean).at(-1).replace(/["\]]/g, "");

/* ---------- a second reader of the tests that the register does not keep ---------- */

const filesBelow = (folder) => readdirSync(new URL(`${folder}/`, repository), { recursive: true }).map((name) => `${folder}/${String(name).replaceAll("\\", "/")}`).sort();
/** Every model id in a record, with its depth. The outermost ones say which model was tested. A deeper one may stand in the quoted result of another model. */
const modelsIn = (value, depth = 0) => value === null || typeof value !== "object" ? []
  : [...(/^GF-M\d\d$/.test(value.model) ? [{ model: value.model, depth }] : []), ...Object.values(value).flatMap((item) => modelsIn(item, depth + 1))];
const TESTS = "platform/services/quant-engine/tests";
const testFiles = filesBelow(TESTS).filter((path) => path.endsWith("-observed.json")).flatMap((path) => {
  const root = JSON.parse(read(path));
  const found = modelsIn(root);
  const outermost = Math.min(...found.map(({ depth }) => depth));
  const [model, ...others] = new Set(found.filter(({ depth }) => depth === outermost).map((item) => item.model));
  return model === undefined || others.length > 0 ? [] : [{ model, id: path.split("/").at(-1).replace("-observed.json", ""), path, status: root.status ?? null }];
});
const listedIn = (row) => [...row.referenceStudies, ...row.registeredStudies].map((study) => study.studyId);
const unlistedOf = (row) => testFiles.filter(({ model, id }) => model === row.experimentId && !listedIn(row).includes(id));
/** Every attempt at a listed study except the one whose outcome the register keeps, found by the names in the study's folder. */
const attemptFiles = filesBelow("platform/evaluation/results").filter((path) => /\/(?:(?:development|final)-)?attempt-\d+\.json$/.test(path));
const attemptsOf = (row) => row.registeredStudies.filter((study) => study.outcome !== null).flatMap(({ studyId, outcome }) =>
  attemptFiles.filter((path) => `${studyId}-`.startsWith(`${path.split("/")[3]}-`) && !path.endsWith(`/${outcome.attempt}`)).map((path) => {
    const root = JSON.parse(read(path));
    return { study: studyId, path, status: root.status ?? root.decision?.status ?? root.contract?.states?.computation ?? root.syntheticOutcome };
  }));

/* ---------- the recorded values ---------- */

test("every figure and every range has the digits of its record, at the named place", () => {
  let checked = 0;
  for (const { file, measure, name } of measures) for (const row of measure.rows) for (const figure of row.figures) {
    const { path } = file.sources[figure.source];
    const where = `${name}: ${row.label}: ${figure.label}`;
    const value = path.endsWith(".md") ? inDocument(path, figure.place).whole[0] : written(standsAt(rootOf(path), figure.place));
    assert.equal(value, figure.value, where);
    assert.equal(figure.value === null, figure.missing !== null, where);
    if (figure.range) {
      const held = standsAt(rootOf(path), figure.range.place);
      assert.deepEqual((Array.isArray(held) ? held : [held.lower, held.upper]).map(written), [figure.range.low, figure.range.high], where);
    }
    checked += 1;
  }
  const { values, missing } = measureTotals(built);
  assert.equal(checked, values + missing);
  assert.ok(missing > 0 && values > 500);
});

test("every quoted word, count, date and outcome stands at its place", () => {
  let checked = 0;
  for (const file of files) for (const statement of recordedIn(file)) {
    assert.ok(stands(statement, file.sources[statement.source].path), `${file.model}: ${statement.place}: ${statement.text}`);
    checked += 1;
  }
  assert.ok(checked > 1000);
  // Controls: this reader does not accept another value, another place or another line.
  const [{ measure, file }] = measures.filter((item) => item.name === "GF-M12/reused-pictures");
  const count = { ...measure.rows[0].about[0] };
  const { path } = file.sources[count.source];
  assert.ok(stands(count, path));
  assert.ok(!stands({ ...count, text: `${count.text}0` }, path) && !stands({ ...count, place: `${count.place}x` }, path));
  assert.ok(!stands({ text: "wall time", place: "line 1" }, "platform/apps/web/package.json"));
});

test("every source file and every line of the index has the hash of its file", () => {
  const index = [TEST_DATES, OWNER_ROLES, RECORDED_REASONS].flatMap((table) => Object.values(table)).flatMap((entry) => Object.hasOwn(entry, "path") ? [entry] : Object.values(entry));
  const cited = [...files.flatMap((file) => file.sources), ...index];
  assert.ok(index.length > 40);
  const hashes = new Map();
  for (const { path, sha256 } of cited) {
    if (!hashes.has(path)) hashes.set(path, digest(path));
    assert.equal(hashes.get(path), sha256, path);
  }
  for (const entry of index) assert.ok(stands({ ...entry, text: entry.text ?? entry.role }, entry.path), entry.path);
  assert.ok(measureSourceHref(cited[0]).endsWith(`/blob/main/${cited[0].path}`));
});

/* ---------- the build ---------- */

test("the committed files equal a fresh build, and a second build gives the same bytes", async () => {
  const outputs = outputTexts(built);
  assert.equal(staleMeasure(outputs, committed, (name) => read(`${MEASURES_FOLDER}/${name}`)), null, "Run node scripts/build-model-measures.mjs.");
  assert.deepEqual(outputTexts(await buildModelMeasures({ studies: await findStudies() })), outputs);
  // A file is there for a model with a measure, an unread study, another attempt, a test file or a failed test, and for no other.
  for (const file of files) assert.ok(file.measures.length + file.unread.length + file.attempts.length + file.testFiles.length + file.explained.length > 0, file.model);
  assert.deepEqual(committed.filter((name) => name !== "index.ts").sort(), files.map((file) => measureFile(file.model)));
});

/** The definitions of a few models alone, without the names of the parts that are found by a rule. */
const only = (...models) => {
  const picked = Object.fromEntries(models.filter((model) => Object.hasOwn(definitions.models, model)).map((model) => [model, definitions.models[model]]));
  const used = new Set(Object.values(picked).flatMap((model) => model.measures.map((measure) => measure.metric)));
  return structuredClone({
    ...definitions, models: picked, metrics: Object.fromEntries(Object.entries(definitions.metrics).filter(([name]) => used.has(name))),
    examples: { ...definitions.examples, names: {} }, reasons: {}, unread: {}, testFiles: {}, explained: {},
  });
};
/** Builds a few models with changed files or definitions, and without their test files. `null` stands for a file that is not there. */
const buildWith = ({ models, changes = {}, change = () => {}, ...rest }) => {
  const small = only(...models);
  change(small);
  const own = studies.filter(({ model }) => models.includes(model)).map((study) => ({ ...study, unread: [] }));
  const rows = JSON.stringify({ ...register, models: register.models.filter((row) => models.includes(row.experimentId)) });
  return buildModelMeasures({ definitions: parseDefinitions(small), list: () => [], studies: own, ...rest, read: (path) => {
    if (path === REGISTER_PATH) return rows;
    if (!Object.hasOwn(changes, path)) return read(path);
    if (changes[path] === null) throw new Error("not there");
    const changed = changes[path](read(path));
    assert.notEqual(changed, read(path), `the control changes nothing in ${path}`);
    return changed;
  } });
};
const PICTURES = "platform/evaluation/results/gfm12-claim-image-reuse/final-attempt-1.json";
const WARNINGS = "platform/evaluation/results/gfm07-liquidity-early-warning/final-attempt-1.json";
const TRIAL = "platform/evaluation/results/gfm07-liquidity-early-warning/development-attempt-1.json";
const FAILED = `${TESTS}/reference_studies/stat-arb-2026-12-04-observed.json`;
const REVIEW = "platform/docs/generative/disclosure-review-evaluation.md";
const REVIEWED = "gfm80-deterministic-review";
const LEARNED_RULE = "gfm73-synthetic-execution";
/** Records that hold dates or values of the ECB, the USDA and the NOAA. The last two never write the short name in capital letters. */
const UNCLEARED = ["point-in-time-source-qualification/ecb-yc-2015-2025.json", "point-in-time-source-qualification/usda-grain-inspections.json", "gfm05-source-vintage/provider-metadata.json"].map((name) => `platform/evaluation/results/${name}`);

test("a changed value, a missing file and an extra file are found", async () => {
  const name = measureFile("GF-M07");
  const textWith = async (changes) => outputTexts(await buildWith({ models: ["GF-M07"], changes }))[name];
  const difference = (text, present = [name]) => staleMeasure({ [name]: text }, present, (file) => read(`${MEASURES_FOLDER}/${file}`));
  const same = await textWith({});
  assert.equal(difference(same), null);
  const [value] = fileOf("GF-M07").measures[0].rows[0].figures.map((figure) => figure.value);
  const changed = await textWith({ [WARNINGS]: (text) => text.replaceAll(value, `${value}1`) });
  assert.ok(changed.includes(`"value":"${value}1"`));
  assert.equal(difference(changed), `stale:${name}`);
  // One byte that no value uses still changes the hash of the source.
  assert.equal(difference(await textWith({ [WARNINGS]: (text) => `${text}\n` })), `stale:${name}`);
  assert.equal(difference(same, []), `missing:${name}`);
  assert.equal(difference(same, [name, "gf-m99.json"]), "unexpected:gf-m99.json");
});

/** The text of a JSON file with one more field at its start. The rest keeps its digits and its order. */
const withField = (text, name, value) => `{${JSON.stringify(name)}: ${JSON.stringify(value)},${text.slice(text.indexOf("{") + 1)}`;

test("the build refuses a definition or a source that does not hold, and names the model and the reason", async () => {
  const first = (small) => Object.values(small.models)[0];
  const reason = { name: definitions.unread[LEARNED_RULE], note: "The test failed: a control.", file: "platform/evaluation/protocols/gfm73-synthetic-execution-v1.json", at: "scope", words: "Registered conditional synthetic-simulator study" };
  const unreadFailure = (explained) => ({
    models: ["GF-M73"], studies: studies.filter(({ studyId }) => studyId === LEARNED_RULE), list: (path) => path.startsWith("platform/evaluation/results/") ? filesBelow(path) : [],
    change: (small) => Object.assign(small, { models: {}, metrics: {}, unread: { [LEARNED_RULE]: definitions.unread[LEARNED_RULE] }, explained }),
  });
  const controls = [
    [{ models: ["GF-M12"], changes: { [PICTURES]: null } }, `GF-M12:source_missing:${PICTURES}`],
    [{ models: ["GF-M12"], changes: { [PICTURES]: (text) => text.replaceAll("\"metrics\"", "\"measures\"") } }, "GF-M12:place_missing"],
    [{ models: ["GF-M12"], changes: { [PICTURES]: (text) => withField(text, "note", "Prices from the ECB") } }, "GF-M12:source_not_cleared"],
    ...UNCLEARED.map((path) => [{ models: ["GF-M12"], change: (small) => { first(small).files.result = { path, because: "A control." }; } }, `GF-M12:source_not_cleared:${path}`]),
    [{ models: ["GF-M12"], change: (small) => { first(small).files = { ...first(small).files, extra: PICTURES }; } }, "GF-M12:file_not_used:extra"],
    [{ models: ["GF-M12"], change: (small) => { first(small).files.result = "platform/evaluation/results/gfm15-kyb-entity-resolution/final-attempt-1.json"; } }, "GF-M12:source_of_another_model"],
    [{ models: ["GF-M12"], change: (small) => { first(small).tests.other = Object.values(first(small).tests)[0]; } }, "GF-M12:test_not_used:other"],
    [{ models: ["GF-M12"], change: (small) => { first(small).measures[0].test = "other"; } }, "GF-M12:reused-pictures:test_unknown:other"],
    [{ models: ["GF-M12"], change: (small) => { first(small).measures[0].metric = "other"; } }, "GF-M12:reused-pictures:metric_unknown:other"],
    [{ models: ["GF-M12"], change: (small) => { first(small).measures[0].units.points = []; } }, "GF-M12:reused-pictures:unit_missing"],
    [{ models: ["GF-M12"], change: (small) => { first(small).measures[0].limits = [{ at: "plan:dataRights", words: "never written" }]; } }, "GF-M12:words_not_in_record:plan:dataRights:never written"],
    [{ models: ["GF-M12"], change: (small) => { Object.values(first(small).tests)[0].data = "result:contract.states.computation"; } }, "GF-M12:reused-pictures:data_label_not_in_record:failed"],
    [{ models: ["GF-M12"], change: (small) => { first(small).measures[0].rows[0].missing = "No value."; } }, "GF-M12:reused-pictures:reason_not_used"],
    [{ models: ["GF-M12"], studies: [{ studyId: "gfm12-claim-image-reuse", model: "GF-M12", unread: ["gfm12-claim-image-reuse/"], others: [], plan: "platform/evaluation/protocols/gfm12-claim-image-reuse-v1.json" }],
      change: (small) => { small.unread["gfm12-claim-image-reuse"] = "Another name"; } }, "GF-M12:study_has_two_names:gfm12-claim-image-reuse"],
    [{ models: ["GF-M12"], studies: [{ studyId: "gfm12-new", model: "GF-M12", unread: ["gfm12-claim-image-reuse/"], others: [], plan: "platform/evaluation/protocols/gfm12-claim-image-reuse-v1.json" }] },
      "GF-M12:unread_study_without_name:gfm12-new"],
    [{ models: ["GF-M12"], change: (small) => { small.reasons["GF-M12"] = { accuracy: { file: PICTURES, at: "status", reason: "None." } }; } }, "GF-M12:accuracy:reason_for_a_measured_kind"],
    [{ models: ["GF-M07"], changes: { [TRIAL]: (text) => text.replaceAll("\"computation\"", "\"calculation\"") } }, `GF-M07:attempt_without_outcome:${TRIAL}`],
    // A test file that records a failed test cannot be left without a sentence on it.
    [{ models: ["GF-M57"], list: (path) => path === TESTS ? [FAILED] : [] }, "GF-M57:test_file_without_note:stat-arb-2026-12-04"],
    // The same holds for a failed test of the register that no measure uses, whether it is an experiment or a study.
    ...Object.entries({ "GF-M09": "gfm09-reviewer-case", "GF-M64": "GF-M64", "GF-M80": "gfm80-deterministic-review" }).map(([model, id]) => [{ models: [model] }, `${model}:failed_test_without_note:${id}`]),
    [{ models: ["GF-M12"], change: (small) => { small.models = {}; } }, "GF-M12:failed_test_without_note:gfm12-claim-image-reuse"],
    // And for a study that the register has not read, once its own result file records a failure.
    [unreadFailure({}), `GF-M73:failed_test_without_note:${LEARNED_RULE}`],
    [unreadFailure({ [LEARNED_RULE]: { ...reason, name: "Another name" } }), `GF-M73:study_has_two_names:${LEARNED_RULE}`],
    [{ models: ["GF-M80"], change: (small) => { small.explained = { [REVIEWED]: definitions.explained[REVIEWED] }; }, changes: { [REVIEW]: (text) => text.replace("zero omission flags", "one omission flag") } }, "GF-M80:words_not_in_record:"],
  ];
  for (const [input, expected] of controls) {
    const message = await buildWith(input).then(() => "nothing refused", (error) => error.message);
    assert.ok(message.startsWith(`model_measures:${expected}`), `expected ${expected}, got ${message}`);
  }
  // With a sentence the build goes on, and the list of the tests shows the sentence before the origin of the outcome.
  const { files: { "GF-M73": told } } = await buildWith(unreadFailure({ [LEARNED_RULE]: reason }));
  const listed = testsOnRecord(told, rowOf("GF-M73")).find(({ id }) => id === LEARNED_RULE);
  assert.deepEqual([listed.outcome, listed.name, listed.stated.text], ["failed", reason.name, reason.words]);
  assert.match(listed.note, /^The test failed: a control\. The evidence register has not read this result\./);
  const noted = (small) => { small.testFiles = structuredClone(definitions.testFiles); };
  await assert.rejects(buildWith({ models: ["GF-M57"], change: noted }), /model_measures_test_note_not_used:stat-arb-2026-12-04/);
  await assert.rejects(buildWith({ models: ["GF-M12"], change: (small) => { small.explained = { [REVIEWED]: definitions.explained[REVIEWED] }; } }), /model_measures_test_note_not_used:gfm80-deterministic-review/);
  await assert.rejects(buildWith({ models: ["GF-M57"], change: noted, list: (path) => path === TESTS ? [FAILED] : [], changes: { [FAILED]: (text) => text.replace("\"failed\"", "\"nearly passed\"") } }),
    /model_measures_status_unknown:.*stat-arb-2026-12-04-observed\.json:nearly passed/);
  // A value that the record holds as null needs a reason.
  await assert.rejects(buildWith({ models: ["GF-M56"], change: (small) => { for (const row of first(small).measures[0].rows) delete row.missing; } }),
    /model_measures:GF-M56:scenario-results:missing_value_without_reason/);
  // A role that is not on the list could be a person's name.
  const version = "platform/services/quant-engine/declarations/runway-1.0.0.json";
  await assert.rejects(buildWith({ models: ["GF-M12"], list: (path) => path.endsWith("/declarations") ? [version] : [], changes: { [version]: (text) => withField(text, "owner", "A. Person") } }),
    /model_measures_owner_is_not_a_known_role:.*runway-1\.0\.0\.json/);
  assert.throws(() => parseDefinitions({ ...definitions, note: "x" }), /model_measure_sources_shape:.*note/);
  // A definition cannot hold a value, only the place of one.
  const typed = only("GF-M12");
  (first(typed).measures[0].columns ?? first(typed).measures[0].rows[0].figures)[0].value = "0.68";
  assert.throws(() => parseDefinitions(typed), /model_measure_sources_shape:models\.GF-M12\.measures\.0/);
});

/* ---------- the shape and the rules of a file ---------- */

test("a file that breaks its shape or a rule is refused with the model and the reason", () => {
  const broken = (model, change) => {
    const file = structuredClone(fileOf(model));
    change(file, file.measures[0]);
    return () => parseModelMeasures(file, model);
  };
  assert.doesNotThrow(broken("GF-M12", () => {}));
  const portfolio = "GF-M52";
  const speed = "GF-M66";
  const timed = (file) => file.measures.find((measure) => measure.kind === "speed");
  const controls = [
    ["GF-M12", (file) => { file.rating = 5; }, /model_measures_shape:GF-M12:.*rating/i],
    ["GF-M12", (_file, measure) => { measure.rows[0].figures[0].rounded = "0.68"; }, /model_measures_shape:GF-M12:measures\.0\.rows\.0\.figures\.0/],
    ["GF-M12", (_file, measure) => { delete measure.rows[0].figures[0].unit; }, /model_measures_shape:GF-M12:measures\.0\.rows\.0\.figures\.0\.unit/],
    ["GF-M12", (_file, measure) => { measure.test.name = ""; }, /model_measures_shape:GF-M12:measures\.0\.test\.name/],
    ["GF-M12", (_file, measure) => { measure.data.label = "Real data"; }, /model_measures_shape:GF-M12:measures\.0\.data\.label/],
    ["GF-M12", (file) => { file.model = "GF-M13"; }, /model_measures_rule:GF-M12:file_of_another_model:GF-M13/],
    ["GF-M12", (file) => { file.sources.push({ path: "platform/extra.json", sha256: "0".repeat(64) }); }, /model_measures_rule:GF-M12:source_not_used:platform\/extra\.json/],
    ["GF-M12", (_file, measure) => { measure.rows[0].figures[0].source = 99; }, /model_measures_rule:GF-M12:source_unknown:99/],
    ["GF-M12", (file) => { file.measures.push(structuredClone(file.measures[0])); }, /model_measures_rule:GF-M12:id_repeats:reused-pictures/],
    ["GF-M12", (_file, measure) => { measure.test.note = null; }, /reused-pictures:outcome_without_note/],
    ["GF-M12", (_file, measure) => { measure.data.stated = null; }, /reused-pictures:data_label_without_record/],
    ["GF-M12", (_file, measure) => { measure.rows[0].figures[0].unit = "points"; }, /reused-pictures:unit_missing/],
    ["GF-M12", (_file, measure) => { measure.rows[0].figures[0].value = null; }, /reused-pictures:missing_value_without_reason/],
    ["GF-M12", (_file, measure) => { measure.rows[0].figures[0].value = "about 0.68"; }, /reused-pictures:value_is_not_a_number/],
    ["GF-M12", (_file, measure) => { measure.range = { state: "absent", sentence: NO_RANGE }; }, /reused-pictures:range_not_explained/],
    ["GF-M12", (_file, measure) => { measure.rows.push(structuredClone(measure.rows[0])); }, /reused-pictures:label_repeats/],
    ["GF-M12", (_file, measure) => { measure.rows[0].figures[0].value = "6.7e-05"; }, /reused-pictures:short_form_not_explained/],
    ["GF-M12", (_file, measure) => { measure.notMeasured.push({ ...measure.limits[0], place: "limitations[0]" }); }, /reused-pictures:limit_and_gap_mixed_up/],
    [portfolio, (file) => { file.measures.find((measure) => measure.kind === "portfolio").notice = null; }, /model_measures_rule:GF-M52:return-after-costs:notice_missing/],
    [portfolio, (file) => { delete file.measures.find((measure) => measure.kind === "portfolio").costs; }, /model_measures_shape:GF-M52:.*costs/],
    [speed, (file) => { timed(file).rows[0].about = []; }, /model_measures_rule:GF-M66:replay-time:size_missing/],
    [speed, (file) => { timed(file).rows[0].figures[0].place = "compute.wallSeconds"; }, /model_measures_rule:GF-M66:replay-time:not_the_time_of_one_calculation:.*:compute\.wallSeconds/],
    [speed, (file) => { timed(file).units[0].label = "replays"; for (const row of timed(file).rows) for (const figure of row.figures) figure.unit = "replays"; }, /GF-M66:replay-time:unit_is_not_a_time:replays/],
    ["GF-M16", (file) => { file.unread[1].reason = null; }, /model_measures_rule:GF-M16:.*unread_outcome_without_reason/],
    ["GF-M16", (file) => { file.unread = []; }, /model_measures_rule:GF-M16:nothing_recorded/],
    ["GF-M57", (file) => { file.testFiles = []; }, /model_measures_rule:GF-M57:source_not_used:.*stat-arb-2026-12-04-observed\.json/],
    ["GF-M57", (file) => { file.testFiles[0].note = null; }, /model_measures_rule:GF-M57:stat-arb-2026-12-04:outcome_without_note/],
    ["GF-M52", (file) => { file.testFiles[0].text = "failed"; }, /model_measures_rule:GF-M52:cross-sectional-reversion:outcome_without_note/],
    ["GF-M57", (file) => { file.testFiles[0].place = null; }, /model_measures_rule:GF-M57:stat-arb-2026-12-04:outcome_without_place/],
    ["GF-M57", (file) => { file.testFiles[0].text = "nearly passed"; }, /model_measures_shape:GF-M57:testFiles\.0\.text/],
    ["GF-M57", (file) => { file.testFiles.push(structuredClone(file.testFiles[0])); }, /model_measures_rule:GF-M57:id_repeats:stat-arb-2026-12-04/],
    ["GF-M57", (file) => { file.attempts[0].source = 99; }, /model_measures_rule:GF-M57:source_unknown:99/],
    ["GF-M80", (file) => { file.explained[0].note = ""; }, /model_measures_shape:GF-M80:explained\.0\.note/],
    ["GF-M80", (file) => { file.explained[0].stated = null; }, /model_measures_shape:GF-M80:explained\.0\.stated/],
    ["GF-M80", (file) => { file.explained[0].outcome = "failed"; }, /model_measures_shape:GF-M80:explained\.0/],
    ["GF-M80", (file) => { file.explained = []; }, /model_measures_rule:GF-M80:source_not_used:.*disclosure-review-evaluation\.md/],
    ["GF-M80", (file) => { file.explained.push(structuredClone(file.explained[0])); }, /model_measures_rule:GF-M80:id_repeats:gfm80-deterministic-review/],
    ["GF-M12", (file, measure) => { file.explained.push({ id: measure.test.id, name: "Another name", note: "Another reason.", stated: measure.data.stated }); }, /model_measures_rule:GF-M12:id_repeats:gfm12-claim-image-reuse/],
    ["GF-M08", (file) => { measureIn(file, "cash-forecast").better.side = "lower"; }, /model_measures_rule:GF-M08:cash-forecast:error_with_a_sign_called_lower:/],
  ];
  for (const [model, change, reason] of controls) assert.throws(broken(model, change), reason, String(reason));
  for (const { file, measure, name } of measures) assert.deepEqual(measureProblems(measure, file.sources), [], name);
});

test("every measure has a unit, a baseline, a sample, a named test, a data label and a statement on its range", () => {
  for (const { file, measure, name } of measures) {
    assert.ok(MEASURE_KINDS.includes(measure.kind) && measure.title && measure.meaning && measure.better.because && measure.test.name, name);
    for (const part of [measure.baseline, measure.sample, measure.range, measure.tested]) assert.ok(part.state === "recorded" ? part.facts.length > 0 : part.sentence, name);
    for (const figure of measure.rows.flatMap((row) => row.figures)) assert.ok(FIGURE_ROLES.includes(figure.role) && measure.units.some((unit) => unit.label === figure.unit), name);
    assert.equal(measure.data.label, measure.data.stated ? MADE_UP_DATA : ORIGIN_NOT_STATED, name);
    if (measure.data.stated) assert.match(measure.data.stated.text, /synthetic|fictional|invented|hand-authored|hand-constructed|authored|generated/i, name);
    if (measure.kind === "portfolio") {
      assert.equal(measure.notice, measure.data.stated ? "Made-up prices. Not real market history and not a forecast." : null, name);
      assert.ok(measure.costs && measure.period, name);
    }
    if (measure.kind === "speed") assert.ok(measure.covers.stated.text && measure.machine && measure.runs && measure.rows.every((row) => row.about.length > 0), name);
    for (const { path } of file.sources) assert.doesNotMatch(path, /(?:^|\/)_models\//, name);
    for (const gap of measure.notMeasured) assert.ok(isGapPlace(gap.place), name);
    // An error figure or a result never stands without a limit or a gap in the words of its record.
    if (measure.kind !== "speed") assert.ok(measure.limits.length + measure.notMeasured.length > 0, name);
    for (const figure of measure.rows.flatMap((row) => row.figures)) if (/from 0 to 1/.test(figure.unit)) {
      assert.notEqual(figure.role, "difference", `${name}: a difference can lie below zero`);
      assert.ok(figure.value === null || (amount(figure.value) >= 0 && amount(figure.value) <= 1), `${name}: ${figure.label}`);
    }
    // An error with a sign is best at zero, so a larger one below zero must not read as a better one.
    const signed = measure.rows.some((row) => row.figures.some((figure) => ["model", "baseline", "other"].includes(figure.role) && figure.value?.startsWith("-")));
    if (signed && measure.kind === "accuracy") assert.ok(["nearer", "higher"].includes(measure.better.side), name);
  }
  assert.equal(MADE_UP_PRICES, "Made-up prices. Not real market history and not a forecast.");
});

/** What the name of a recorded field says about its unit, and the words that must then stand in the unit or the label of the value. */
const SIZES = [
  [/[nN]anos(?:econds)?[A-Za-z]*$|Ns$/, /billionths? of a second/],
  [/[mM]illis(?:econds)?[A-Za-z]*$/, /thousandths? of a second/],
  [/(?<![nN]ano)(?<![mM]illi)[sS]econds[A-Za-z]*$/, /(?<!of a )\bseconds?\b/],
  [/(?:Minor|_minor)$/, /\bcents?\b|smallest/],
  [/[bB]ps$/, /basis points|hundredths of a percent/],
  [/[dD]ays$/, /\bdays?\b/i],
  [/(?:Usd|USD)$/, /\bdollars?\b/],
];
test("a value stands with the unit that the name of its field speaks of", () => {
  const found = SIZES.map(() => 0);
  const check = (place, words, name) => SIZES.forEach(([field, unit], index) => {
    if (!field.test(fieldOf(place))) return;
    found[index] += 1;
    assert.match(words, unit, `${name}: ${place}`);
  });
  for (const { file, measure, name } of measures) {
    for (const row of measure.rows) for (const figure of row.figures) if (!file.sources[figure.source].path.endsWith(".md")) check(figure.place, `${figure.unit} ${figure.label}`, name);
    for (const fact of statementsIn(measure)) if (fact.label && isRecordedNumber(fact.text) && !file.sources[fact.source].path.endsWith(".md")) check(fact.place, fact.label, name);
  }
  assert.ok(found.every((count) => count > 0), found.join());
});

/** Labels that speak of one method or one kind of result, and the recorded name that such a figure must stand at. */
const NAMED = [
  ["GF-M56", /^With the exchange rate fixed in advance \(independent calculation\)$/, /\.reference\.frozenForwardNetQuote$/],
  ["GF-M56", /^The model's own figure for a fixed exchange rate/, /\.observed\.hedged\.netPnl$/],
  ["GF-M56", /^Without a hedge/, /\.observed\.realised\.totalNet(?:Pnl|Return)$/],
  ["GF-M73", /minus equal slices over time/, /-vs-twap-bps"\]$/],
  ["GF-M73", /minus slices by expected trade/, /-vs-vwap-bps"\]$/],
  ["GF-M73", /^Equal slices over time/, /\.twap\./],
  ["GF-M73", /^Slices by expected trade/, /\.vwap\./],
  ["GF-M73", /^As early as possible/, /\.arrival_front_loaded\./],
  ["GF-M73", /^Everything at once/, /\.arrival\./],
  ["GF-M73", /^Learned rule(?:$|, among all orders$)/, /\.learned\./],
  ["GF-M75", /^Model, with its trading costs in view/, /costAware/],
  ["GF-M75", /^Older version/, /baseline/i],
];
test("a figure stands at the recorded name of the method that its label speaks of", () => {
  for (const [model, label, place] of NAMED) {
    const figures = measures.filter(({ file }) => file.model === model).flatMap(({ measure }) => measure.rows.flatMap((row) => row.figures)).filter((figure) => label.test(figure.label) && figure.value !== null);
    assert.ok(all(figures, (figure) => place.test(figure.place)), `${model}: ${label}: ${figures.map((figure) => figure.place)}`);
  }
  // The check of GF-M13 that compares only the text was scored on two sets of documents, and its row says so.
  const [{ baselines: { literalQuantity } }] = sourceWith(fileOf("GF-M13"), "gfm13-independent-review/attempt-1");
  assert.equal(["tp", "fp", "fn", "tn"].reduce((sum, name) => sum + amount(written(literalQuantity[name])), 0), 2);
  assert.match(measureIn(fileOf("GF-M13"), "differences-separate-cases").rows[1].label, /in the two sets of documents on which the simple check was scored$/);
  // The largest distance of GF-M88 is shown for each kind of simulated value, and the quantiles have the largest.
  const distances = measureIn(fileOf("GF-M88"), "simulated-averages").rows;
  assert.deepEqual(distances.map((row) => row.figures[0].place.split(", ").at(-1)), ["moment-error-z-max", "convergence-error-z-max", "quantile-error-z-max"]);
  assert.ok(valueIn(distances[2], "model") > valueIn(distances[0], "model"));
});

/** Fields with different names that hold the same quantity, one for the model and one for a comparison. */
const SAME_QUANTITY = [
  "model/baseline", "model/equal", "model/inverseVariance", "model/capped", "graph/amount", "strategy/baseline", "strategy/netMinor", "modelRelativeError/baselineRelativeError",
  "meanStrategySharpe/meanBuyAndHoldSharpe", "medianNetReturn/medianBuyAndHoldNetReturn", "meanCostAdjustedReturn/net", "meanNetPerCompleteAlert/net", "meanRankIC/exactRankIC",
  "totalNetPnl/frozenForwardNetQuote", "meanSquaredError/zeroForecastMeanSquaredError", "coverage/pointOnlyCoverage",
];
test("a row sets the model beside a comparison only where both figures hold the same quantity", () => {
  const nameOf = ({ place }) => fieldOf(place.split(", ").at(-1).replace(/\.(?:estimate|numerator)$/, "").replace(/(?:\[\d+\])+$/, ""));
  const pairsIn = (figures) => figures.filter(({ role }) => role === "model").flatMap((model) => figures
    .filter(({ role, unit }) => ["baseline", "other"].includes(role) && unit === model.unit).map((other) => [nameOf(model), nameOf(other)]).filter(([one, two]) => one !== two).map((pair) => pair.join("/")));
  const found = measures.flatMap(({ measure, name }) => measure.rows.flatMap((row) => pairsIn(row.figures).map((pair) => ({ pair, where: `${name}: ${row.label}` }))));
  assert.deepEqual(found.filter(({ pair }) => !SAME_QUANTITY.includes(pair)), []);
  assert.deepEqual(SAME_QUANTITY.filter((pair) => !found.some((item) => item.pair === pair)), []);
  // Control: lists that are exactly right and sets that were reported are two different counts.
  const [lists, reported] = measureIn(fileOf("GF-M13"), "wrong-pages").rows;
  assert.deepEqual(pairsIn([...lists.figures, ...reported.figures]), ["observed/tp"]);
});

test("no source and no text holds ECB, USDA or NOAA data, and the reason for leaving them out is given", () => {
  const publisher = /\b(?:ECB|USDA|NOAA)\b|European Central Bank|Department of Agriculture|National Oceanic/i;
  for (const path of new Set(files.flatMap((file) => file.sources.map((source) => source.path)))) assert.doesNotMatch(read(path), publisher, path);
  const named = files.filter((file) => file.leftOut.some((reason) => /\b(?:ECB|USDA|NOAA)\b/.test(reason)));
  assert.deepEqual(named.map((file) => file.model), ["GF-M04", "GF-M05"]);
  for (const file of files) assert.doesNotMatch(JSON.stringify({ ...file, leftOut: [] }), publisher, file.model);
});

/* ---------- speed ---------- */

test("the time of a whole study is never offered as the speed of a model", () => {
  const shown = new Set(measures.filter(({ measure }) => measure.kind === "speed")
    .flatMap(({ file, measure }) => measure.rows.flatMap((row) => row.figures.map((figure) => `${file.sources[figure.source].path}#${figure.place}`))));
  // Every place in the records whose name speaks of a time. The list of allowed places admits exactly the ones that are shown.
  const TIME = /(?:seconds|millis(?:econds)?|nanoseconds|wallNs|p50Ns|minNs|maxNs)[A-Za-z]*$/i;
  const places = (value, way = "") => value === null || typeof value !== "object" ? /\d/.test(String(value)) ? [way] : []
    : Object.entries(value).flatMap(([key, item]) => places(item, Array.isArray(value) ? `${way}[${key}]` : /^[A-Za-z_]\w*$/.test(key) ? `${way ? `${way}.` : ""}${key}` : `${way}[${JSON.stringify(key)}]`));
  const records = ["platform/evaluation/results", "platform/services/quant-engine/tests"].flatMap((folder) =>
    readdirSync(new URL(`${folder}/`, repository), { recursive: true }).map((name) => `${folder}/${String(name).replaceAll("\\", "/")}`)).filter((path) => path.endsWith(".json")).sort();
  const times = records.flatMap((path) => {
    const text = readFileSync(new URL(path, repository), "utf8");
    return /seconds|millis|wallNs|p50Ns/i.test(text) ? places(JSON.parse(text)).filter((place) => TIME.test(fieldOf(place))).map((place) => ({ path, place })) : [];
  });
  const refused = times.filter(({ path, place }) => !isOneCalculationTime(path, place));
  assert.ok(refused.length > 100, "the records hold many times of whole studies");
  for (const whole of ["compute.wallSeconds", "runtime.wallSeconds", "resources.wallSeconds"]) assert.ok(refused.some(({ place }) => place === whole), whole);
  for (const { path, place } of times) if (isOneCalculationTime(path, place)) assert.ok(shown.has(`${path}#${place}`), `${path}#${place} is allowed and not shown`);
  for (const place of shown) { const cut = place.indexOf("#"); assert.ok(isOneCalculationTime(place.slice(0, cut), place.slice(cut + 1)), place); }
  assert.match(NOT_A_SERVICE_TIME, /not the speed of a hosted service/);
});

/* ---------- the sentences written by hand ---------- */

const amount = (text) => { const [top, bottom = "1"] = text.split("/"); return Number(top) / Number(bottom); };
const measureIn = (file, id) => file.measures.find((measure) => measure.id === id);
/** The value of the figure with a role in a row. `index` counts figures of the same role. */
const valueIn = (row, role, index = 0) => amount(row.figures.filter((figure) => figure.role === role)[index].value);
const factIn = (row, label) => row.about.find((fact) => fact.label === label)?.text;
const differenceOf = (measure, row = 0) => measure.rows[row].figures.find((figure) => figure.role === "difference");
const acrossZero = ({ low, high }) => amount(low) < 0 && amount(high) > 0;
const all = (rows, holds) => rows.length > 0 && rows.every(holds);
const passed = ({ measure }) => measure.test.outcome.text === "passed";
const without = ({ measure }) => measure.test.outcome === null;
const sourceWith = (file, words) => file.sources.map((source) => source.path).filter((path) => path.includes(words)).map(rootOf);
const metricIn = (root, id) => amount(written(root.metrics.find((metric) => metric.id === id).value));
const close = (one, other, share = 1e-9) => Math.abs(one - other) <= share * Math.max(1, Math.abs(one), Math.abs(other));
/** The start of the paths of the five runs of the learned trading rule of GF-M73. */
const LEARNED = "gfm73-synthetic-execution-v1/final-seed-";

/**
 * What each hand-written sentence claims, checked against the figures beside it or against the record. The text on the
 * left is the start of the sentence.
 */
const CLAIMS = [
  ["The test failed: for growth and for inflation the average error", ({ file }) => measureIn(file, "factor-error").rows.map((row) => valueIn(row, "ratio") > 1).join() === "true,true,false"
    && all(measureIn(file, "factor-error").rows, (row) => valueIn(row, "ratio") > 1 === valueIn(row, "model") > valueIn(row, "baseline"))],
  ["The test failed: for unemployment the average error", ({ file }) => measureIn(file, "first-error").rows.map((row) => valueIn(row, "model") > valueIn(row, "baseline")).join() === "false,false,true"],
  ["The test is inconclusive: in the forecast of the return, the recorded range for the difference between the two main methods", ({ file }) => acrossZero(differenceOf(measureIn(file, "return-forecast")).range)
    && all(sourceWith(file, "gfm02-regime-distribution/final-"), (root) => Object.entries(root.contract.criterionOutcomes).filter(([, outcome]) => outcome !== "passed").join() === "crps-conditional-minus-pooled,inconclusive")],
  ["The test is inconclusive: in the band of predicted risk", ({ file }) => all(measureIn(file, "one-in-ten-group").rows, (row) => amount(row.figures[0].range.high) > valueIn(row, "limit") && row.outcome.text === "inconclusive")],
  ["The test is inconclusive: the recorded range for the difference between the model and a simpler rule", ({ measure }) => acrossZero(differenceOf(measure).range)],
  ["The test failed: for some groups of loans the simpler method was closer.", ({ file }) => {
    const rows = file.measures.flatMap((measure) => measure.rows);
    return ["failed", "passed", "inconclusive"].every((word) => rows.some((row) => row.outcome.text === word)) && all(rows.filter((row) => row.outcome.text === "failed"), (row) => valueIn(row, "difference") > 0);
  }],
  ["A gap above zero means that too much cash was expected", ({ file, measure }) => all(measure.rows, ({ figures: [figure] }) => {
    const { modelMinor, actualMinor } = standsAt(rootOf(file.sources[figure.source].path), figure.place.replace(/\.modelRelativeError$/, ""));
    return amount(figure.value) > 0 === amount(written(modelMinor)) > amount(written(actualMinor));
  })],
  ["The file records no outcome. It only describes one run.", without],
  ["The test failed: ranking payments by their amount alone", ({ file }) => valueIn(measureIn(file, "fraud-ranking").rows[0], "baseline") > valueIn(measureIn(file, "fraud-ranking").rows[0], "model")],
  ["Many payments have the same score.", ({ measure: { rows: [row] } }) => valueIn(row, "difference") < valueIn(row, "model") - valueIn(row, "baseline") - 0.001],
  ["The test failed: the model found exactly the same pairs as looking for exact matches, because the setting chosen on the training data allowed no difference", ({ file, measure: { rows: [row] } }) =>
    valueIn(row, "model") === valueIn(row, "baseline") && factIn(row, "Reused pairs found by the model") === factIn(row, "Reused pairs found by exact matching")
      && all(sourceWith(file, "gfm12-claim-image-reuse/final-"), ({ holdout, selection }) => [holdout.threshold, selection.chosenThreshold].map(written).join() === "0,0"
        && all(Object.values(holdout.byTransform), ({ modelFound, baselineFound }) => written(modelFound) === written(baselineFound)))],
  ["The result file records counts and no outcome. The test plan sets no pass mark.", (item) => without(item) && all(sourceWith(item.file, "gfm13-synthetic-ocr-probe-v1"), (plan) => /No efficacy threshold/.test(plan.report))],
  ["The file calls itself a diagnosis.", (item) => without(item) && all(sourceWith(item.file, "gfm13-review-"), (root) => /diagnos/i.test(JSON.stringify(root)))],
  ["Counting the pages only says whether a set has a wrong page. It gives no list, so these figures cannot be set against the figure of the model.", ({ file, measure, row }) =>
    row.figures.every((figure) => figure.role !== "model") && row.figures.reduce((sum, figure) => sum + amount(figure.value), 0) === amount(factIn(measure.rows[0], "Sets of documents"))
      && all(sourceWith(file, "gfm13-independent-review-v1"), (plan) => /^Flag a bundle only when a document's received count differs/.test(plan.baselines.pageCountOnly))],
  [OLDER_VERSION_NOTE, (item) => testedNote(item) === OLDER_VERSION_NOTE],
  [UNDECLARED_VERSION_NOTE, (item) => testedNote(item) === UNDECLARED_VERSION_NOTE],
  ["The record states no size for these examples.", ({ file, measure }) => all(measure.rows, ({ figures: [figure] }) =>
    standsAt(rootOf(file.sources[figure.source].path), figure.place.replace(/executionWallSeconds$/, "input")) !== undefined)],
  ["This test ran the runway engine in the code.", ({ file }) => all(sourceWith(file, "gfm38-receipt-timing-v1"), (plan) => plan.producer === "gefi_quant.runway.plan_runway@runway-1.0.0")],
  ["The files record times and no outcome.", without],
  ["The test failed: the error of the forecast cash gap was larger", ({ file }) => valueIn(measureIn(file, "cash-gap").rows[0], "model") > valueIn(measureIn(file, "cash-gap").rows[0], "baseline")],
  ["The test is inconclusive: the recorded range for the difference between the model and always holding", ({ file }) => acrossZero(differenceOf(measureIn(file, "return-for-risk")).range)],
  ["Half of the markets did better than the figure shown", ({ measure }) => all(measure.rows.flatMap((row) => row.figures), (figure) => /median/i.test(figure.place))],
  ["Passed means that the calculations agreed with an independent calculation.", (item) => passed(item) && (!item.text.includes("another version of Python")
    || all(sourceWith(item.file, "gfm54-purged-replay/reference-python311"), (root) => root.status === "failed" && root.python.startsWith("3.11.") && root.differences.length === 3
      && all(root.differences, ({ actual, archived }) => written(actual) !== written(archived) && close(amount(written(actual)), amount(written(archived)), 1e-15))))
    && (!item.text.includes("compared digit by digit") || all(sourceWith(item.file, "verification/legacy-strict-archive-diagnostic"), (root) => root.strictArchiveStatus === "failed" && root.canonicalOwnerStatus === "passed"
      && root.differences.length === 5 && all(root.differences, ({ absoluteDifference }) => amount(written(absoluteDifference)) > 0 && amount(written(absoluteDifference)) < 1e-9)))],
  ["Some shares could not be borrowed when the rule needed them.", ({ measure }) => all(measureIn(fileOf("GF-M52"), "return-after-costs").rows, (row) =>
    (factIn(row, "Check of the borrowed shares, as recorded") === "unavailable") === (measure.rows.find((item) => item.label === row.label).note !== null))],
  ["These averages were worked out after the test, from the trades that the test had saved.", ({ file }) => all(sourceWith(file, "gfm53-event-replay/paper-by-regime"), (root) => /^post_observation_description_/.test(root.scope)
    && root.sourceAttemptSha256 === file.sources.find(({ path }) => path.endsWith("gfm53-event-replay/attempt-1.json")).sha256)],
  ["Trades that were still open when the prices ended are not counted in the averages.", ({ file }) => all(sourceWith(file, "gfm53-event-replay/paper-by-regime"), ({ rows }) => rows.some(({ statusCounts }) => statusCounts.awaiting_outcome)
    && all(rows, ({ complete, statusCounts }) => written(complete) === (statusCounts.complete ? written(statusCounts.complete) : "0")))],
  ["No signal in restless prices was confirmed, so this rule made no trade.", ({ file, row }) => factIn(row, "Completed trades after confirmed signals") === "0"
    && valueIn(measureIn(file, "signals-confirmed").rows.find(({ label }) => label === "Signals in restless prices"), "model") === 0],
  ["Without a warning there is no share to count.", ({ file }) => all(measureIn(file, "turning-points-found").rows, (row) => row.figures.find((figure) => figure.label === "Never a warning").value === "0.0")],
  ["Never giving a warning had the smallest error in every row.", ({ measure }) => all(measure.rows, (row) => row.figures.reduce((least, figure) => amount(figure.value) < amount(least.value) ? figure : least).label === "Never a warning")],
  ["The test failed: for one event, the match between the ranking and the later returns differed from the independent calculation. The model ranked two equal positions apart", ({ file }) =>
    all(sourceWith(file, "gfm55-release-replay/attempt-1"), (root) => metricIn(root, "signal-errors") === 1 && metricIn(root, "ledger-errors") === 0
      && root.checks.filter((check) => !check.matches).map(({ path }) => path).join() === "2028-07-12.informationCoefficient")
    && all(sourceWith(file, "gfm55-release-replay/rank-diagnostic"), ({ rows }) => rows.filter((row) => row.exactRankIC && !close(amount(written(row.exactRankIC)), amount(written(row.observedRankIC)))).map(({ event }) => event).join() === "2028-07-12")],
  ["Both simple rules earned more than the model", ({ measure: { rows: [row] } }) => all(row.figures.filter((figure) => figure.label.startsWith("Simple rule")), (figure) => amount(figure.value) > valueIn(row, "model"))],
  ["The model works out its own figure for a fixed exchange rate from the first day. It leaves out later changes of the interest rates.", ({ file, measure }) => all(sourceWith(file, "gfm56-carry-paper/attempt-1"), ({ observations }) => {
    // The two figures differ in the cases with a later change of a rate, and in no other.
    const compared = observations.filter(({ reference, observed }) => reference?.frozenForwardNetQuote && observed?.hedged);
    return compared.length === measure.rows.filter((row) => row.figures.some((figure) => figure.role === "other" && figure.value !== null)).length && all(compared, ({ input: { quote, marks }, reference, observed }) =>
      marks.slice(0, -1).some((mark) => mark.baseRate !== quote.baseRate || mark.quoteRate !== quote.quoteRate) === !close(amount(written(reference.frozenForwardNetQuote)), amount(written(observed.hedged.netPnl))));
  })],
  ["The prices end before the contract does, so this result cannot be worked out.", ({ row }) => factIn(row, "Reason, as recorded") === "unavailable_truncated_maturity"],
  ["The model gave no result, because the input broke one of its limits.", ({ row }) => /^(?:unavailable_stale_quote|infeasible_leverage)$/.test(factIn(row, "Reason, as recorded"))],
  ["Passed means that the recorded checks of the calculation agreed. The test sets no limit for the return. The first attempt failed", (item) => passed(item)
    && item.measure.test.otherAttempts.map((fact) => fact.text)[0] === "failed" && /audit canary was invalid/.test(item.measure.test.otherAttempts[1].text)],
  ["This check failed. Run a second time, the calculation gave results that were not exactly the same, because the order of its additions was not fixed. The file was kept. A later check of the same cases, after the correction, passed.", ({ file, testFile }) => {
    const [first, later] = [rootOf(file.sources[testFile.source].path), rootOf(`${TESTS}/reference_studies/stat-arb-deterministic-2026-12-04-observed.json`)];
    return testFile.text === "failed" && /summation order/.test(testFile.stated.text) && later.status === "passed" && JSON.stringify(first.cases.map(({ id, input }) => [id, input])) === JSON.stringify(later.cases.map(({ id, input }) => [id, input]))
      && rowOf(file.model).referenceStudies.some((study) => study.studyId === "stat-arb-deterministic-2026-12-04" && study.status === "passed");
  }],
  ["The test is inconclusive: the recorded range for the average result of the pairs", ({ file }) => acrossZero(measureIn(file, "average-result").rows[0].figures[0].range)],
  ["The last two rows repeat the first pair under harder conditions. They do not count for the average.", ({ file, measure }) => {
    const [{ population }] = sourceWith(file, "/protocols/gfm58-");
    const parents = measure.rows.map((row) => population.find((pair) => pair.id === factIn(row, "Name of the pair in the file")).parent);
    const counted = parents.filter((parent) => parent === undefined).length;
    return counted === parents.length - 2 && all(parents.slice(-2), (parent) => parent === factIn(measure.rows[0], "Name of the pair in the file"))
      && measureIn(file, "average-result").sample.facts.some((fact) => fact.label === "Pairs" && amount(fact.text) === counted);
  }],
  ["The record gives no result. The borrowed money was withdrawn", ({ row }) => factIn(row, "Name of the scenario in the file") === "funding-withdrawn"],
  ["The record gives no result. There was no price at which", ({ row }) => factIn(row, "Name of the scenario in the file") === "curve-twist-no-exit"],
  ["The model found no opportunity. The figures show what the trip would have cost.", ({ row }) => factIn(row, "Answer of the model, as recorded") === "no_opportunity" && valueIn(row, "model") < 0],
  ["The model refused this trade, because one price was too old.", ({ row }) => factIn(row, "Answer of the model, as recorded") === "rejected_stale_quote"],
  ["The figures are for a trade that is filled as far as the offer allows.", ({ row }) => factIn(row, "Name of the scenario in the file") === "partial-residuals"],
  ["Nothing could be traded, so nothing was earned.", ({ row }) => valueIn(row, "detail") === 0 && valueIn(row, "model", 1) === 0],
  ["The rules of the test did not allow the trade", ({ row }) => /^excluded_/.test(factIn(row, "State of the trade, as recorded"))],
  ["The trade had started. Too little was traded when the first contract had to be replaced", ({ row }) => factIn(row, "State of the trade, as recorded") === "blocked_roll_liquidity" && amount(factIn(row, "Costs up to that day, in US dollars")) > 0],
  ["The wrong quotes stand among the held-back prices", ({ file, row }) => valueIn(row, "detail") < valueIn(row, "model") / 1000
    && all(sourceWith(file, "gfm64-svi-synthetic-holdout-v1"), (plan) => /Dislocated holdout K=115 additionally \+0\.02 IV/.test(plan.generator.noise))],
  ["The model reports such contradictions. It does not repair them.", ({ file, row }) => amount(factIn(row, "Contradictions that the model reported")) > 0
    && all(sourceWith(file, "gfm64-svi-synthetic-holdout-v1"), (plan) => /; no repair$/.test(plan.generator.inconsistentOverride))],
  ["The rule did not earn money in any of these sequences.", ({ measure }) => all(measure.rows.flatMap((row) => row.figures), (figure) => amount(figure.value) <= 0)],
  ["Passed means that the replay agreed exactly with the expected rows.", passed],
  ["In both rows the error of the model is larger", ({ measure }) => measure.rows.length === 2 && all(measure.rows, (row) => valueIn(row, "model") > valueIn(row, "baseline"))],
  ["The first attempt failed: it used some data that had not been published yet.", (item) => passed(item) && item.measure.test.otherAttempts[0].text === "failed"],
  ["The rule of the model lost money in every period.", ({ measure }) => measure.rows.length === 4 && all(measure.rows, (row) => valueIn(row, "model") < 0)],
  ["The average is below zero for all three rules", ({ measure: { rows: [row] } }) => row.label.startsWith("Average") && Math.max(valueIn(row, "model"), valueIn(row, "baseline"), valueIn(row, "baseline", 1)) < 0],
  ["The test failed: in every run the learned rule was dearer than the simple rules, and it completed none of the orders.", ({ file }) => all(measureIn(file, "extra-cost").rows, (row) => valueIn(row, "difference") > 0 && valueIn(row, "difference", 1) > 0)
    && all(measureIn(file, "orders-completed").rows, (row) => valueIn(row, "model") === 0 && valueIn(row, "model", 1) === 0)],
  ["The figures cover only the orders for which enough could be traded.", ({ measure, file }) => all(sourceWith(file, LEARNED), ({ measurement: { feasiblePopulationIds, descriptive } }) =>
    String(feasiblePopulationIds.length) === measure.sample.facts.find(({ label }) => label === "Orders for which enough could be traded").text && amount(written(descriptive.fullPopulationCaseCount)) > feasiblePopulationIds.length)],
  ["Both simple rules trade in the same way in this test, because the expected trade is the same in every part of the trading time. So both differences are equal.", ({ measure, file }) =>
    all(measure.rows, (row) => valueIn(row, "difference") === valueIn(row, "difference", 1)) && all(sourceWith(file, LEARNED), ({ input }) => new Set(input.forecastVolumes.map(written)).size === 1)],
  ["The figures are recorded as exact fractions", ({ measure }) => all(measure.rows.flatMap((row) => row.figures), (figure) => figure.value.includes("/"))],
  ["Equal slices were cheapest in the first market.", ({ measure }) => measure.rows.map((row) => row.figures.reduce((least, figure) => amount(figure.value) < amount(least.value) ? figure : least).label).join()
    === "Equal slices over time,Learned rule"],
  ["In the earlier trial run the older version earned more on average, and the range of the difference includes zero.", ({ measure }) => {
    const { value, range } = differenceOf(measure, measure.rows.findIndex((row) => row.label.startsWith("Earlier trial run")));
    return amount(value) < 0 && acrossZero(range);
  }],
  ["In the first group the older version earned more.", ({ measure }) => measure.rows.filter((row) => / group: /.test(row.label)).map((row) => row.figures[0].value === null ? "none" : valueIn(row, "difference") < 0).join() === "true,false,false,none"],
  ["The model refused every portfolio of this group, so there is nothing to compare.", ({ row }) => factIn(row, "Portfolios compared") === "0" && amount(factIn(row, "Portfolios in this group")) > 0],
  ["The record calls these decimal numbers an approximation, made for people to read. The exact fractions stand in the result file.", ({ file, measure }) => {
    // Every decimal is the fraction at the same place in the result file, written with fewer digits.
    const [exact] = sourceWith(file, "gfm75-cost-mechanics/final-attempt-1");
    const names = { "final.observed.": "descriptive.", "final.regimes": "descriptive.regimes", "final.comparisonReturns.": "descriptive.returns." };
    const shown = measure.rows.flatMap((row) => row.figures).filter((figure) => figure.value !== null && figure.place.startsWith("final."));
    return read("platform/evaluation/GFM75-COST-MECHANICS.md").includes("`summary.json` is a human-readable approximation; raw rational observations are") && all(shown, ({ value, place }) => {
      const start = Object.keys(names).find((name) => place.startsWith(name));
      return close(amount(value), amount(written(standsAt(exact, place.replace(start, names[start])))), 1e-12);
    });
  }],
  ["The file records one run and no outcome.", without],
  ["The file records times and no outcome.", without],
  ["This time includes writing the result as text.", ({ row }) => row.figures[0].place.endsWith("IncludingJson")],
  ["This time does not include writing the result.", ({ row }) => !row.figures[0].place.endsWith("IncludingJson")],
  ["Not all of these cases are harmless. In some of them money was lost, but in another kind of incident or outside the time that the rule looks at.", ({ file, measure: { rows: [row] } }) => all(sourceWith(file, "gfm_protocols/GF-M87"), (plan) => {
    const { kind, date, lossMinor, rootCauseFixed } = plan.population.perturbationGrid.syntheticIncidents;
    const cases = kind.flatMap((name) => date.flatMap((day) => lossMinor.flatMap((loss) => rootCauseFixed.map(() => ({ lost: loss !== "0", serious: ["exploit", "oracle_manipulation", "governance_attack"].includes(name) && loss !== "0" && day === "2026-06-01" })))));
    const others = cases.filter(({ serious }) => !serious);
    return String(others.length) === factIn(row, "Cases") && others.some(({ lost }) => lost) && others.some(({ lost }) => !lost);
  })],
  ["The values below zero mean that the simulated averages were a little too low.", ({ measure }) => all(measure.rows, (row) => valueIn(row, "model") < 0 && valueIn(row, "detail") < valueIn(row, "detail", 1))],
  ["The model did not accept these prices. The figure belongs to the curve that it had fitted before it refused them.", ({ row }) => factIn(row, "Accepted by the model (0 means no, 1 means yes)") === "0"],
  ["In the recorded digits, ", ({ measure, text }) => text === shortFormNote(measure)],
  ["The test failed: the amounts paid in the end fell inside the range", ({ file }) => all(measureIn(file, "cost-range").rows, (row) => valueIn(row, "model") < valueIn(row, "limit"))],
  ["The test failed: one check did not give the answer that the test plan expected.", () => {
    const lost = rootOf("platform/evaluation/results/gfm09-reviewer-case/attempt-1.json").checks.filter(({ matches }) => matches !== true);
    return lost.length === 1 && lost[0].id === "name-baseline" && lost[0].observed.length === 0
      && /Their supplied names end in different legal suffixes/.test(read("platform/evaluation/results/gfm09-reviewer-case/README.md").replace(/\s+/g, " "));
  }],
  ["The test failed: a draft report said nothing about risks", () => {
    const lost = rootOf(`platform/evaluation/results/${REVIEWED}/attempt-2.json`).cases.flatMap(({ id, findings }) => findings.filter(({ matched }) => matched !== true).map((finding) => ({ case: id, ...finding })));
    return all(lost, (item) => item.case === "missingRiskSection" && /^omitted_risk\.(?:visibility|approval_refusal|approved_export_refusal)$/.test(item.id)) && lost.length === 3
      && lost.filter(({ observed }) => observed === "allowed").length === 2
      && /Both retained attempts predate .* refuse approval when a supplied risk source is cited by no redline\..* No later attempt has been recorded here\./.test(read(REVIEW).replace(/\s+/g, " "));
  }],
];
/** Sentences that explain how a test works. They compare no figures. Each stands on words in one of the model's own sources, or says what no record holds. */
const EXPLAINS = [
  ["The market state is given to the model in this test.", /Alternating known calm and stressed regimes\.|scenario class is known ahead of time/],
  ["The record says nothing about the time of a larger calculation.", null],
  ["The result assumes a trade at the very price that gave the signal.", /This is existing event-close arithmetic, not an executable entry/],
  ["The model does not find turning points by itself. It checks warnings that a user supplies.", /Evaluates supplied probabilities; no predictive model/],
  ["The made-up prices come from the same kind of curve that the model fits. This makes the test easier", /Same-family SVI-generated truth favors raw-SVI fitting/],
  ["The user supplies the signals.", /same supplied signals and limits/],
  ["The test used the earlier version of the model.", /"positions":\s*"pairs-trading-1\.0\.0"/],
  ["The learned rule is another version of the model.", /"learnedPolicy": \{"learning"/],
  ["The test used another version of the model, which looks at each asset alone.", /unchanged `strategy-nonlinear-costs-1\.0\.0` producer\.|existing separable nonlinear-cost constructor/],
  ["The right labels were made with the same written rules", /declared in this protocol from the documented attribution rules/],
  ["The incidents were made from a rule that the model follows.", /Labels are constructed from the issue rule/],
  ["The made-up data had a gap at the moment of the alarm.", /the declared outage covers 12:20 and 12:21/],
  ["The test failed: one wrong input was not refused as a whole", /Only `crossed-quote` mismatches: it is computed, with `c90` excluded as `CROSSED_QUOTE`\. The other ten return their registered codes\./],
];
/** Every sentence written by hand about a result, with the row, the figure or the test file that it stands beside. */
const sentences = files.flatMap((file) => [
  ...file.measures.flatMap((measure) => [
    ...[measure.test.note, ...measure.notes].map((text) => ({ text, measure, row: null })),
    ...measure.rows.flatMap((row) => [row.note, ...row.figures.map((figure) => figure.missing)].map((text) => ({ text, measure, row }))),
  ].map((item) => ({ ...item, file, name: `${file.model}/${measure.id}` }))),
  ...[...file.testFiles, ...file.explained].map((testFile) => ({ text: testFile.note, testFile, file, name: `${file.model}: ${testFile.id}` })),
]).filter(({ text }) => text !== null);

test("every hand-written sentence about a result agrees with the figures beside it", () => {
  const used = new Set();
  for (const item of sentences) {
    const claims = CLAIMS.filter(([start]) => item.text.startsWith(start));
    const explains = EXPLAINS.filter(([start]) => item.text.startsWith(start));
    assert.equal(claims.length + explains.length, 1, `${item.name}: this sentence needs a check: ${item.text}`);
    for (const [start, holds] of claims) assert.equal(holds(item), true, `${item.name}: ${start}`);
    for (const [start, words] of explains) assert.ok(words === null || item.file.sources.some(({ path }) => words.test(read(path).replace(/\s+/g, " "))), `${item.name}: ${start}`);
    used.add([...claims, ...explains][0][0]);
  }
  for (const [start] of [...CLAIMS, ...EXPLAINS]) assert.ok(used.has(start), `no sentence starts with: ${start}`);
});

/** What is left out of a page, and why: each reason is checked against the records that it speaks of. */
const LEFT_OUT = [
  ["GF-M04", "The records also check on which dates the interest rate curves of the European Central Bank (ECB) were available. That check holds no error of the model.", () => {
    const { source, scope, months } = rootOf(UNCLEARED[0]);
    return /ECB/.test(source) && scope === "availability_metadata_only" && all(months, (month) => Object.hasOwn(month, "completeCurveVisibleAt"));
  }],
  ["GF-M05", "The records also look at grain export figures of the United States Department of Agriculture (USDA) and at ship data of the United States ocean agency (NOAA).", () =>
    /Department of Agriculture/.test(rootOf(UNCLEARED[1]).source) && rootOf(UNCLEARED[2]).sources.some(({ id }) => id.startsWith("noaa-"))],
  ["GF-M61", "The test on made-up deals also scored a probability that each deal closes. The test supplied that probability, and the model never works one out", () =>
    /Score the frozen caller forecast/.test(rootOf("platform/evaluation/protocols/gfm61-merger-availability-v1.json").metrics.brier)],
  ["GF-M63", "The result file also describes how much the gap between the two contract prices changed from day to day. This is a property of the made-up prices", (file) =>
    all(sourceWith(file, "gfm63-fixed-calendar-replay/final-"), (root) => amount(written(root.evaluation.descriptive.heldoutStability.maxAbsoluteAdjacentChange)) > 0)],
  ["GF-M73", "The test also followed a third simple rule, which trades as early as possible. Its cost is recorded only as an exact fraction with very many digits, so it is not shown. In every run the learned rule was dearer than this rule too.",
    (file) => all(sourceWith(file, LEARNED), ({ measurement: { pairedPenalisedBpsExact, values } }) => {
      const { numerator, denominator } = pairedPenalisedBpsExact.arrival_front_loaded;
      return numerator.length > 60 && BigInt(numerator) > 0n && BigInt(denominator) > 0n && !Object.keys(values).some((name) => /arrival/.test(name));
    })],
];
test("a figure is left out only for a reason that the records still bear out", () => {
  assert.deepEqual(LEFT_OUT.map(([model]) => model), files.flatMap((file) => file.leftOut.map(() => file.model)));
  for (const [model, start, holds] of LEFT_OUT) {
    assert.ok(fileOf(model).leftOut.some((reason) => reason.startsWith(start)), `${model}: ${fileOf(model).leftOut}`);
    assert.equal(holds(fileOf(model)), true, `${model}: ${start}`);
  }
});

test("hand-written texts hold no recorded number, so a changed record cannot leave an old one behind", () => {
  // Texts that name a place, a file, a test or a quote are not sentences. The quote itself is checked against its file.
  const sentencesIn = (value, key = "") => typeof value === "string" ? /^[a-z][a-zA-Z0-9]*:./.test(value) || ["path", "at", "words", "id", "test", "metric", "kind", "protocol", "file", "schema"].includes(key) ? [] : [value]
    : value === null || typeof value !== "object" ? []
      : Object.entries(value).flatMap(([name, item]) => ["files", "with"].includes(name) ? [] : [...(["about", "facts", "units", "otherAttempts"].includes(key) ? [name] : []), ...sentencesIn(item, name)]);
  const written_ = sentencesIn({ ...definitions, unread: Object.values(definitions.unread), $comment: null });
  assert.ok(written_.length > 900);
  // "From 0 to 1" is the scale of a unit, F1 the name of a score, and a run has a number of its own.
  const allowed = (text) => text.replace(/\bF1\b/g, "").replace(/\b(?:Run|Example) \d+\b/g, "").replace(/\b(?:from )?0 to 1\b|\(1\)|\b[01]\b/g, "");
  assert.deepEqual(written_.filter((text) => /\d/.test(allowed(text))), []);
});

/* ---------- outcomes ---------- */

/** Every outcome that the register, a result file or a test file records for one model, counted without the module and without the script. */
const recordedOutcomes = (row) => {
  const own = fileOf(row.experimentId);
  const outcomes = [
    ...(row.experiment ? [[row.experimentId, row.experiment.status]] : []), ...row.referenceStudies.map((study) => [study.studyId, study.status]),
    ...row.registeredStudies.map((study) => [study.studyId, study.outcome?.recordedStatus ?? own?.unread.find((item) => item.id === study.studyId)?.outcome ?? null]),
    ...unlistedOf(row).map(({ id, status }) => [id, status]),
  ];
  // A measure may rest on a record that is in none of these lists. It is a test on record as well.
  for (const { test: { id, outcome } } of own?.measures ?? []) if (!outcomes.some(([known]) => known === id)) outcomes.push([id, outcome?.text ?? null]);
  return outcomes;
};

test("a failed or inconclusive test is listed and counted first, for every model that has one", async () => {
  let models = 0;
  for (const row of register.models) {
    const outcomes = recordedOutcomes(row);
    const { tests, statistics, accuracy, portfolio, speed } = await measuredModel(row.experimentId);
    assert.deepEqual(tests.map((item) => [item.id, item.outcome]), outcomes, row.experimentId);
    for (const item of tests) assert.equal(item.label, outcomeLabel(item.outcome));
    const bad = outcomes.filter(([, outcome]) => BAD.includes(outcome));
    if (bad.length > 0) {
      models += 1;
      assert.ok(BAD.includes(statistics.tests.outcomes[0].outcome), row.experimentId);
      assert.equal(statistics.tests.outcomes.filter((item) => BAD.includes(item.outcome)).reduce((sum, item) => sum + item.count, 0), bad.length, row.experimentId);
      assert.match(statistics.tests.text, /^\d+ tests?: \d+ (?:failed|inconclusive)/, row.experimentId);
    }
    // The test behind a measure stands in the list, and the measure shows the outcome that the list gives for it.
    for (const measure of [accuracy, portfolio, speed].flatMap((set) => set.measures)) {
      const [, listed] = outcomes.find(([id]) => id === measure.test.id);
      if (measure.test.outcome !== null) assert.equal(outcomeWord(measure.test.outcome.text), listed, `${row.experimentId}/${measure.id}`);
      if (measure.test.outcome !== null) assert.notEqual(outcomeWord(measure.test.outcome.text), null, `${row.experimentId}/${measure.id}`);
    }
  }
  assert.ok(models > 10);
  assert.deepEqual(countOutcomes(["passed", null, "inconclusive", "failed", "passed"]).map((item) => [item.outcome, item.count]), [["failed", 1], ["inconclusive", 1], [null, 1], ["passed", 2]]);
  assert.match(PASSED_MEANS, /small made-up cases/);
});

test("every test file and every other attempt at a study is on record, and a failed one says so in words", async () => {
  let [unlisted, others, failed] = [0, 0, 0];
  for (const row of register.models) {
    const file = fileOf(row.experimentId);
    const { tests } = await measuredModel(row.experimentId);
    const mine = unlistedOf(row);
    unlisted += mine.length;
    assert.deepEqual((file?.testFiles ?? []).map((item) => [item.id, file.sources[item.source].path, item.text, item.place]), mine.map(({ id, path, status }) => [id, path, status, status && "status"]), row.experimentId);
    for (const item of tests.filter(({ kind }) => kind === "unlisted_file")) {
      assert.match(item.note, /This test file names the model\. The evidence register does not list it\.$/, item.id);
      assert.equal(item.readFrom, item.outcome === null ? null : "test_file", item.id);
      if (item.outcome === null || item.outcome === "passed") continue;
      failed += 1;
      assert.ok(item.name && item.stated && item.note.startsWith(file.testFiles.find(({ id }) => id === item.id).note), item.id);
    }
    const attempts = attemptsOf(row);
    others += attempts.length;
    assert.deepEqual((file?.attempts ?? []).map((item) => [item.study, file.sources[item.source].path, item.text]).sort(), attempts.map(({ study, path, status }) => [study, path, status]).sort(), row.experimentId);
    for (const attempt of file?.attempts ?? []) {
      assert.equal(attempt.trial, /\/development-attempt-/.test(file.sources[attempt.source].path), attempt.study);
      const listed = tests.find(({ id }) => id === attempt.study);
      assert.ok(listed.otherAttempts.includes(attempt) || listed.otherAttempts.some((item) => item.place === attempt.place && item.source === attempt.source), attempt.study);
      assert.ok(listed.note.includes(attempt.text.replace("development_", "").replaceAll("_", " ")), `${attempt.study}: ${listed.note}`);
    }
    // Each test that did not pass has a plain name and says what failed, or what the data cannot tell.
    for (const item of tests.filter(({ outcome }) => outcome !== null && outcome !== "passed")) {
      assert.ok(item.name, `${row.experimentId}/${item.id}`);
      assert.match(item.note ?? "", item.outcome === "inconclusive" ? /^The test is inconclusive: \w/ : /^(?:The test failed: \w|This check failed\. \w)/, `${row.experimentId}/${item.id}`);
      // The words behind the sentence stand beside it, or beside the figures of the measure.
      assert.ok(item.stated !== null || file.measures.some((measure) => measure.test.id === item.id && item.note.startsWith(measure.test.note)), `${row.experimentId}/${item.id}`);
    }
  }
  assert.ok(unlisted > 100 && others > 20 && failed > 0);
  const testOf = async (model, id) => (await measuredModel(model)).tests.find((item) => item.id === id);
  const older = await testOf("GF-M57", "stat-arb-2026-12-04");
  assert.deepEqual([older.kind, older.outcome, older.label], ["unlisted_file", "failed", outcomeLabel("failed")]);
  // An earlier attempt is named once: by the sentence on the test, or by the sentence that the attempts give.
  for (const [model, id, told, computed] of [["GF-M57", "stat-arb-selection-synthetic-v1-study", 1, 0], ["GF-M68", "gfm68-point-in-time-replay", 1, 0], ["GF-M80", REVIEWED, 0, 1], ["GF-M82", "gfm82-irrbb-fixed-floating-replay", 0, 1]]) {
    const { note, otherAttempts } = await testOf(model, id);
    assert.equal(otherAttempts.filter(({ trial }) => !trial).length, 1, id);
    assert.deepEqual([(note.match(/\bfirst attempt\b/gi) ?? []).length, (note.match(/An earlier attempt is recorded as /g) ?? []).length], [told, computed], `${id}: ${note}`);
  }
  assert.match((await testOf("GF-M06", "gfm06-credit-calibration")).note, /^The test is inconclusive: .* A trial run during development is recorded as passed\.$/);
  assert.equal((await testOf("GF-M50", "gfm50-stress-conservation")).note, "5 trial runs during development are recorded as incomplete, incomplete, failed, failed and passed.");
});

test("results that disagree stand side by side, with both outcomes", async () => {
  const found = register.models.filter((row) => row.disagreements.length > 0);
  assert.ok(found.length > 0);
  for (const row of found) {
    const { disagreements, tests } = await measuredModel(row.slug);
    assert.deepEqual(disagreements.map((pair) => pair.studyId), row.disagreements.map((pair) => pair.studyId), row.experimentId);
    for (const pair of row.disagreements) {
      assert.equal(tests.find((item) => item.id === pair.studyId).outcome, pair.studyStatus);
      assert.equal(tests.find((item) => item.kind === "experiment").outcome, pair.experimentStatus);
      assert.notEqual(pair.studyStatus, pair.experimentStatus);
    }
  }
  assert.deepEqual(disagreementsOf(null), []);
  // Two tests of the same question with different answers are both shown.
  const nowcast = await measuredModel("GF-M01");
  assert.deepEqual([...new Set(nowcast.accuracy.measures.map((measure) => measure.test.outcome.text))].sort(), ["failed", "passed"]);
});

/* ---------- studies that the register has not read ---------- */

test("the outcome of an unread study is read from its own files, and leaves the list when the register reads it", async () => {
  const open = register.models.flatMap((row) => row.registeredStudies.filter((study) => study.discovery === "results_unread").map((study) => [row.experimentId, study.studyId])).sort();
  assert.deepEqual(files.flatMap((file) => file.unread.map((study) => [file.model, study.id])).sort(), open);
  for (const file of files) for (const study of file.unread) {
    const own = studies.find((item) => item.studyId === study.id);
    const paths = own.unread.flatMap((path) => path.endsWith("/")
      ? readdirSync(new URL(`platform/evaluation/results/${path}`, repository), { recursive: true }).map((name) => `platform/evaluation/results/${path}${name}`) : [`platform/evaluation/results/${path}`])
      .filter((path) => path.endsWith(".json"));
    assert.equal(study.filesRead, paths.length, study.id);
    for (const item of study.read) {
      const { path } = file.sources[item.source];
      assert.ok(paths.includes(path), path);
      const root = JSON.parse(read(path));
      const plan = root.protocolSha256 ?? root.protocol?.sha256;
      assert.equal(item.use === "other_plan", typeof plan === "string" && plan !== digest(own.plan), path);
      assert.equal(item.use === "development", item.use !== "other_plan" && /development/.test(path.slice(path.indexOf("/results/") + 9).replace(study.id, "")), path);
    }
    const deciding = ["result", "development"].map((use) => study.read.filter((item) => item.use === use)).find((items) => items.length > 0) ?? [];
    const words = [...new Set(deciding.map((item) => item.text))];
    assert.equal(study.outcome, words.length === 1 ? words[0] : null, study.id);
    assert.equal(study.reason === null, study.outcome !== null, study.id);
  }
  // As soon as the register has read a study, its own outcome counts and the study is no longer called unread.
  const file = await loadModelMeasures("GF-M73");
  const row = structuredClone(rowOf("GF-M73"));
  const study = row.registeredStudies.find((item) => item.studyId === "gfm73-synthetic-execution");
  assert.ok(unreadStudies(file, row).some((item) => item.id === study.studyId));
  assert.equal(testsOnRecord(file, row).find((item) => item.id === study.studyId).readFrom, "result_file");
  study.discovery = "attempts_read";
  study.outcome = { attempt: "attempt-1.json", kind: "final", recordedStatus: "inconclusive" };
  assert.ok(!unreadStudies(file, row).some((item) => item.id === study.studyId));
  const now = testsOnRecord(file, row).find((item) => item.id === study.studyId);
  assert.deepEqual([now.outcome, now.readFrom, now.note], ["inconclusive", "register", null]);
});

test("the sentence on a failed test goes when the register comes to keep another outcome", async () => {
  const later = async (model, id, outcome) => {
    const row = structuredClone(rowOf(model));
    if (id === model) row.experiment.status = outcome;
    else row.registeredStudies.find((study) => study.studyId === id).outcome.recordedStatus = outcome;
    return testsOnRecord(await loadModelMeasures(model), row).find((item) => item.id === id);
  };
  for (const [model, id] of files.flatMap((file) => [...file.explained.map((item) => [file.model, item.id]), ...file.model === "GF-M12" ? [[file.model, file.measures[0].test.id]] : []])) {
    const kept = await later(model, id, "failed");
    assert.match(kept.note, /^The test failed: /, id);
    const changed = await later(model, id, "passed");
    assert.deepEqual([changed.outcome, changed.name, changed.stated], ["passed", kept.name, null], id);
    assert.doesNotMatch(changed.note ?? "", /The test failed/, id);
  }
});

/* ---------- why there is no figure ---------- */

test("a model without a figure says whether it was not measured or does not apply, and why", async () => {
  for (const row of register.models) {
    const model = await measuredModel(row.experimentId);
    for (const kind of MEASURE_KINDS) {
      const set = model[kind];
      const own = (fileOf(row.experimentId)?.measures ?? []).filter((measure) => measure.kind === kind);
      assert.equal(set.measures.length, own.length);
      assert.equal(set.state === "measured", own.length > 0, `${row.experimentId}/${kind}`);
      if (own.length > 0) { assert.equal(set.absence, null); assert.match(measureGlance(set), /^(?:Measured in \d+ tests?|One calculation was timed)/); continue; }
      assert.ok(set.absence.sentence && set.absence.reason, `${row.experimentId}/${kind}`);
      assert.equal(set.absence.sentence, set.state === "does_not_apply" ? "Does not apply." : ABSENT_MEASURE[kind]);
      assert.match(measureGlance(set), set.state === "does_not_apply" ? /^Does not apply\. / : /^Not measured\. /);
      assert.ok(set.state !== "does_not_apply" || kind === "portfolio", `${row.experimentId}/${kind}`);
      const recorded = RECORDED_REASONS[row.experimentId]?.[kind] ?? null;
      assert.deepEqual(set.absence.recorded, recorded);
      if (recorded) assert.equal(set.absence.reason, recorded.reason);
      else if (kind === "accuracy") assert.equal(set.absence.reason === NO_TEST, recordedOutcomes(row).length === 0, row.experimentId);
    }
  }
  // A trading model without a replay is "not measured". Only a model that chooses no holdings reads "does not apply".
  for (const row of register.models) if (/^Trading \//.test(row.family)) assert.notEqual(measureSet("portfolio", row.experimentId, null, row).state, "does_not_apply", row.experimentId);
  assert.throws(() => measureSet("portfolio", "GF-M01", null, { ...rowOf("GF-M01"), family: "A new family" }), /model_measures_family_without_reason:GF-M01:A new family/);
  // The models of one family work on different things, so the sentence of the family names all of them.
  assert.match(measureSet("portfolio", "GF-M47", null, rowOf("GF-M47")).absence.reason, /^This model works on one property, one lease or one purchase that you describe\./);
  assert.equal(ABSENT_MEASURE.accuracy, "No accuracy test is recorded for this model, so no figure is shown.");
  // Every model has a test on record by now, so the sentence for none is checked on a row without its tests.
  const untested = { ...rowOf("GF-M03"), experiment: null, referenceStudies: [], registeredStudies: [], otherEvidence: [] };
  assert.equal(measureSet("accuracy", "GF-M03", null, untested).absence.reason, NO_TEST);
  assert.notEqual(measureSet("accuracy", "GF-M03", null, rowOf("GF-M03")).absence.reason, NO_TEST);
});

test("figures from an older version of the test plan say so for as long as the register uses another one", () => {
  const noted = files.flatMap((file) => ["accuracy", "portfolio", "speed"].flatMap((kind) => measureSet(kind, file.model, file, rowOf(file.model)).measures
    .filter((measure) => measure.notes.some((note) => /version v\d+ of the test plan/.test(note))).map(() => file.model)));
  const differing = measures.filter(({ file, measure }) => measure.test.protocol !== null && measure.test.protocol !== rowOf(file.model).experiment?.protocolVersion).map(({ file }) => file.model);
  assert.deepEqual(noted, differing);
  assert.ok(noted.length > 0);
  const [model] = noted;
  const same = structuredClone(rowOf(model));
  same.experiment.protocolVersion = "v1";
  assert.ok(measureSet("accuracy", model, fileOf(model), same).measures.every((measure) => !measure.notes.some((note) => /of the test plan/.test(note))));
});

/** The sentence that a measure needs about the version its test ran, or null. Worked out here without the build script. */
function testedNote({ file, measure }) {
  const parts = (version) => /^(.+)-(\d+\.\d+\.\d+)$/.exec(version)?.slice(1) ?? [version, ""];
  const programs = ["modelVersion", "extractorVersion", "producer", "producerVersion", "producerVersions", "policy", "subject", "engine"];
  const texts = (value, under = false) => typeof value === "string" ? [{ version: value.split("@").at(-1), under }]
    : value !== null && typeof value === "object" ? Object.entries(value).flatMap(([field, item]) => texts(item, under || programs.includes(field))) : [];
  const used = new Set([...JSON.stringify(measure).matchAll(/"source":(\d+)/g)].map(([, index]) => file.sources[index].path));
  const found = [...used].filter((path) => path.endsWith(".json")).flatMap((path) => texts(JSON.parse(read(path)))).filter(({ version }) => parts(version)[1] !== "");
  const named = new Set(found.map(({ version }) => version)), ran = new Set(found.filter(({ under }) => under).map(({ version }) => version));
  const declared = rowOf(file.model).declaredVersions.map(({ version }) => version);
  const older = [...named].some((version) => {
    const newest = declared.filter((item) => parts(item)[0] === parts(version)[0]).toSorted((x, y) => parts(x)[1].localeCompare(parts(y)[1], "en", { numeric: true })).at(-1);
    return newest !== undefined && !named.has(newest);
  });
  if (older) return OLDER_VERSION_NOTE;
  return declared.length > 0 && ran.size > 0 && declared.every((version) => !ran.has(version)) ? UNDECLARED_VERSION_NOTE : null;
}
test("figures say when their test used an older version of the model or a program that is no declared version, and only then", () => {
  const needed = measures.map((item) => testedNote(item)), sentences = [OLDER_VERSION_NOTE, UNDECLARED_VERSION_NOTE];
  measures.forEach(({ measure, name }, index) => assert.deepEqual(measure.notes.filter((note) => sentences.includes(note)), needed[index] ? [needed[index]] : [], name));
  for (const each of [...sentences, null]) assert.ok(needed.includes(each), String(each));
  assert.deepEqual([...new Set(measures.filter((_, index) => needed[index] === UNDECLARED_VERSION_NOTE).map(({ file }) => file.model))], ["GF-M13", "GF-M21", "GF-M22", "GF-M73", "GF-M88"]);
  assert.equal(testedVersion([{ by: "gefi_quant.a@a-1.9.0" }], ["a-1.9.0", "a-1.10.0"]), "older");
  assert.equal(testedVersion([{ by: "a-1.9.0" }, ["a-1.10.0"]], ["a-1.9.0", "a-1.10.0"]), null);
  assert.equal(testedVersion([{ by: "a-1.0.0" }], ["a-more-1.1.0"]), null);
  assert.equal(testedVersion([{ producer: { version: "a-1.0.0" } }], ["a-more-1.1.0"]), "undeclared");
  assert.equal(testedVersion([{ producer: "a-1.0.0" }], []), null);
});

test("the label of a difference or a ratio agrees with the values and with the better side", () => {
  let checked = 0;
  for (const { measure, name } of measures) for (const row of measure.rows) for (const figure of row.figures) {
    const [, side, verdict] = /\((above|below) (?:zero|1): the (?:model|curve|signal) did (better|worse)\)/.exec(figure.label) ?? [];
    if (!side) continue;
    checked += 1;
    const where = `${name}: ${row.label}: ${figure.label}`;
    // The size of a gap has no sign, so less is better although the gap itself is best near zero.
    const sizes = figure.label.startsWith("Size of the model's gap");
    assert.equal(sizes ? "nearer" : (side === "above") === (verdict === "better") ? "higher" : "lower", measure.better.side, where);
    const pair = ["model", "baseline"].map((role) => row.figures.filter((item) => item.role === role));
    if (pair.some((found) => found.length !== 1)) continue;
    const [model, baseline] = pair.map(([item]) => sizes ? Math.abs(amount(item.value)) : amount(item.value));
    if (figure.role === "ratio") assert.ok(close(amount(figure.value), model / baseline), where);
    else if (measure.notes.some((note) => note.startsWith("Many payments have the same score."))) assert.equal(Math.sign(amount(figure.value)), Math.sign(model - baseline), where);
    else assert.ok(close(amount(figure.value), model - baseline), where);
  }
  assert.ok(checked > 30);
  // Falls are recorded as positive sizes, so the smaller figure is the better one.
  const falls = measures.filter(({ measure }) => measure.id === "largest-fall");
  assert.ok(falls.length > 0 && falls.every(({ measure }) => measure.better.side === "lower" && all(measure.rows.flatMap((row) => row.figures), (figure) => amount(figure.value) >= 0)));
});

test("the digits in short form are explained in words", () => {
  const measure = (...values) => ({ ...measureIn(fileOf("GF-M12"), "reused-pictures"), rows: [{ about: [], figures: values.map((value) => ({ value, range: null })) }] });
  assert.equal(shortFormNote(measure("0.10", null, "31/32")), null);
  assert.equal(shortFormNote(measure("6.7e-05")), "In the recorded digits, e-05 means that the decimal point moves 5 places to the left.");
  assert.equal(shortFormNote(measure("1e-11", "2.5e-9", "1e-11")), "In the recorded digits, e-9 and e-11 mean that the decimal point moves 9 and 11 places to the left.");
  assert.throws(() => shortFormNote(measure("6.7e+05")), /model_measures_short_form_unknown:/);
  for (const text of ["0", "-0.5", "31/32", "1e-09", "12.50"]) assert.ok(isRecordedNumber(text), text);
  for (const text of ["", "about 3", "3 %", "1/0x", "NaN", "Infinity", "1,000"]) assert.ok(!isRecordedNumber(text), text);
  assert.equal(outcomeWord("passed"), "passed");
  for (const text of ["passed_with_remarks", "PASS", "", undefined]) assert.equal(outcomeWord(text), null, String(text));
});

/* ---------- names, counts and people ---------- */

test("a test has one plain name, and its id is known to the register or stands in the path of a source", async () => {
  const names = new Map();
  const claim = (id, name) => { assert.equal(names.get(id) ?? name, name, id); names.set(id, name); };
  for (const file of files) {
    const row = rowOf(file.model);
    const known = new Set([row.experimentId, ...listedIn(row), ...file.testFiles.map((item) => item.id)]);
    for (const measure of file.measures) {
      claim(measure.test.id, measure.test.name);
      assert.ok(known.has(measure.test.id) || file.sources.some(({ path }) => path.includes(measure.test.id)), `${file.model}: ${measure.test.id}`);
    }
    for (const item of [...file.unread, ...file.explained, ...file.testFiles.filter(({ name }) => name !== null)]) claim(item.id, item.name);
    for (const item of (await measuredModel(file.model)).tests) assert.equal(item.name, names.get(item.id) ?? null, item.id);
  }
  // An outcome that comes only from a trial run during development says so.
  const [trial, final] = [["GF-M51", "gfm51-roll-development"], ["GF-M61", "gfm61-merger-availability"]];
  const noteOf = async ([model, id]) => (await measuredModel(model)).tests.find((item) => item.id === id).note;
  assert.match(await noteOf(trial), /comes from a trial run during development/);
  assert.match(await noteOf(final), /is the one that its result file records\.$/);
});

test("the statistics equal counts that are made here from the same records", async () => {
  // The day on which a plan was registered: any field near the top of the plan whose name speaks of it.
  const plans = new Map(register.models.flatMap((row) => row.registeredStudies.map((study) => [study.studyId, study.protocolFile])));
  const dayIn = (path) => {
    const root = JSON.parse(read(`platform/evaluation/protocols/${path}`));
    const fields = [root, root.registration ?? {}].flatMap((part) => Object.entries(part)).filter(([key, value]) => /^(?:registered(?:At|Date)|declaredAt)$/.test(key) && /^\d{4}-\d{2}-\d{2}/.test(String(value)));
    assert.ok(new Set(fields.map(([, value]) => String(value).slice(0, 10))).size <= 1, path);
    return fields[0]?.[1] ?? null;
  };
  const days = new Map([...plans].map(([id, path]) => [id, dayIn(path)]));
  assert.deepEqual(Object.keys(TEST_DATES).sort(), [...days].filter(([, day]) => day !== null).map(([id]) => id).sort());
  let [empty, added] = [0, 0];
  for (const row of register.models) {
    const outcomes = recordedOutcomes(row);
    const views = [{ rows: ["a", "b"] }, { rows: ["c"] }];
    const { statistics } = await measuredModel(row.experimentId, views);
    const dates = outcomes.map(([id]) => id === row.experimentId ? row.experiment?.registeredAt : days.get(id)).filter(Boolean).map((day) => day.slice(0, 10)).sort();
    assert.deepEqual([statistics.versions.count, statistics.tests.count, statistics.rows.count, statistics.dates.count], [row.declaredVersions.length, outcomes.length, 3, dates.length], row.experimentId);
    assert.deepEqual([statistics.dates.first, statistics.dates.last], [dates[0] ?? null, dates.at(-1) ?? null], row.experimentId);
    for (const part of [statistics.versions, statistics.tests, statistics.dates]) if (part.count === 0) { empty += 1; assert.ok(part.text === NONE_RECORDED && part.note, row.experimentId); }
    assert.equal((await measuredModel(row.experimentId)).statistics.rows.note, NOT_A_ZERO);
    // A count that holds more than the register lists says how many tests the register does not list.
    const extra = outcomes.length - listedIn(row).length - (row.experiment ? 1 : 0);
    if (extra > 0) { added += 1; assert.equal(statistics.tests.note, extra === outcomes.length ? "The evidence register lists none of these tests." : `The evidence register does not list ${extra} of these tests.`, row.experimentId); }
    else assert.equal(statistics.tests.note, outcomes.length > 0 ? null : NO_TEST, row.experimentId);
  }
  assert.ok(empty > 0 && added > 0);
});

test("GeFi is the maintainer, only a recorded role is given as an owner, and no person, rating or score is named", async () => {
  // Every version file that has an owner field, read again. Its folder has one more folder with such files.
  const folder = "platform/services/quant-engine/declarations/";
  const recorded = readdirSync(new URL(folder, repository), { recursive: true }).map(String).filter((name) => name.endsWith(".json")).flatMap((name) => {
    const { owner } = JSON.parse(readFileSync(new URL(`${folder}${name}`, repository), "utf8"));
    return owner === undefined || /^unassigned/i.test(owner) ? [] : [[`${folder}${name}`, owner]];
  }).sort();
  assert.deepEqual(Object.values(OWNER_ROLES).flat().map((item) => [item.path, item.role]).sort(), recorded);
  assert.ok(recorded.length > 0 && recorded.every(([, role]) => definitions.roles.includes(role)));
  const ownerSentence = (row) => {
    const owned = row.declaredVersions.filter(({ owner }) => owner !== null), all = row.declaredVersions.length;
    return owned.length === 0 ? NO_REGISTER_OWNER
      : `The evidence register records an owner for ${owned.length} of ${all} declared version${all === 1 ? "" : "s"}: ${owned.map(({ version, owner }) => `${version} (${owner})`).join(", ")}.`;
  };
  for (const row of register.models) {
    const { people } = await measuredModel(row.experimentId);
    const roles = OWNER_ROLES[row.experimentId] ?? [];
    assert.deepEqual(people.sentences, [
      MAINTAINER, MAINTAINER_MEANS, ...roles.map(({ role, version }) => `The version file of ${version} names a role as its owner: ${role}. It names no person.`), ownerSentence(row), NO_CONTRIBUTORS,
    ], row.experimentId);
    for (const { version } of roles) assert.ok(row.declaredVersions.some((item) => item.version === version), version);
  }
  // The register names exactly the versions whose own file or companion record names an owner, and no version beside them (#2324).
  assert.deepEqual(register.models.flatMap((row) => row.declaredVersions).filter(({ owner }) => owner !== null).map(({ version, owner }) => [version, owner]).sort(),
    recorded.map(([path, role]) => [path.split("/").at(-1).replace(/\.json$/, ""), role]).sort());
  assert.equal(registerOwnerSentence(rowOf("GF-M31")), "The evidence register records an owner for 1 of 3 declared versions: startup-1.0.0 (Founder).");
  assert.deepEqual([MAINTAINER, MAINTAINER_MEANS, NO_REGISTER_OWNER], ["Maintainer: GeFi.", "GeFi keeps this page and its record. No person is named, and this is no approval of the model.", "The evidence register assigns no owner."]);
  assert.deepEqual([NO_CONTRIBUTORS], ["No contributor is named. There are no ratings, and none are collected."]);
  assert.match(modelPeople("GF-M01", { ...rowOf("GF-M01"), declaredVersions: [{ version: "x-1.0.0", owner: "somebody" }] }).sentences[2], /^The evidence register records an owner/);
  // A register that could not be read does not say that nobody is assigned.
  const unread = modelPeople("GF-M01", null).sentences;
  assert.ok(unread.includes(REGISTER_OWNER_UNREAD) && !unread.includes(NO_REGISTER_OWNER) && unread[0] === MAINTAINER);
});

/* ---------- what a page receives ---------- */

/** Every text that a page could print for one model, without paths, hashes and ids. `quotes` is false to leave out the words of the records. */
const printed = (value, quotes = true, key = "") => typeof value === "string" ? ["path", "sha256", "id", "studyId"].includes(key) ? [] : [value]
  : value === null || typeof value !== "object" || (!quotes && Object.hasOwn(value, "text") && Object.hasOwn(value, "source")) ? []
    : Object.entries(value).flatMap(([name, item]) => printed(item, quotes, Array.isArray(value) ? key : name));

test("no text makes a claim that the claims scan forbids, or offers what does not exist", async () => {
  const phrases = loadPhrases("served");
  const praise = /\b(?:trusted|best (?:model|method|choice|in)|proven|guarantee[ds]?|recommended|top.rated|approved|out of 5|stars)\b/i;
  let scanned = 0;
  for (const { slug } of INVENTORY) {
    const model = await measuredModel(slug, [{ rows: ["a"] }]);
    const glances = MEASURE_KINDS.map((kind) => measureGlance(model[kind]));
    const shown = [...printed(model), ...glances];
    scanned += shown.length;
    assert.deepEqual(shown.flatMap((text) => scanText(text, slug, phrases)), [], slug);
    for (const text of [...printed(model, false), ...glances]) assert.doesNotMatch(text, praise, `${slug}: ${text}`);
  }
  assert.ok(scanned > 10000);
  assert.match("This model is trusted by banks.", praise);
  // Control: the scan finds a claim in a sentence of this kind.
  assert.ok(scanText("The model is verified and runs in real-time.", "control", phrases).length >= 2);
});

test("the figures of GF-M06 carry a plain name, because a check of the public page forbids the short one", async () => {
  const check = read("platform/apps/web/scripts/credit-oracle-catalogue-browser-check.mjs");
  const [, forbidden] = /\/([^/\n]*AUC[^/\n]*)\//.exec(check);
  const model = await measuredModel("GF-M06", [{ rows: ["a"] }]);
  const everything = JSON.stringify(model) + read(`${MEASURES_FOLDER}/${measureFile("GF-M06")}`) + MEASURE_KINDS.map((kind) => measureGlance(model[kind])).join();
  assert.doesNotMatch(everything, new RegExp(forbidden));
  assert.match("ROC AUC 0.7", new RegExp(forbidden));
  assert.ok(model.accuracy.measures.some((measure) => measure.title && measure.meaning.startsWith("How well the ranking puts the true cases first.")));
});

test("one model loads alone, by page slug, catalogue slug or id, and nothing is read from disk", async () => {
  const index = read(`${MEASURES_FOLDER}/index.ts`);
  assert.deepEqual([...index.matchAll(/"(GF-M\d\d)": \(\) => import\("\.\/([a-z0-9-]+\.json)"\)/g)].map(([, model, name]) => [model, name]), files.map((file) => [file.model, measureFile(file.model)]));
  assert.deepEqual([...index.matchAll(/^import .*$/gm)].map(([line]) => line), ["import type { MeasureKind, OwnerRole, RecordedDate, RecordedReason } from \"../model-measure.ts\";"]);
  for (const text of [index, read("platform/apps/web/src/lib/site/model-measure.ts")]) assert.doesNotMatch(text, /node:|readFile|process\.|require\(/);
  assert.deepEqual(MODELS_WITH_A_FILE, files.map((file) => file.model));
  assert.deepEqual(Object.keys(MEASURE_FILES), files.map((file) => file.model));
  assert.deepEqual(await loadModelMeasures("GF-M12"), fileOf("GF-M12"));
  assert.equal(await loadModelMeasures("GF-M11"), null);
  assert.equal(await loadModelMeasures("no-such-model"), null);
  for (const entry of INVENTORY) for (const key of [entry.slug, entry.sourceSlug ?? entry.slug]) assert.ok(rowOf((await measuredModel(key)).model), key);
  assert.equal((await measuredModel("cash-flow-runway")).model, (await measuredModel("startup-runway-tracker")).model);
  await assert.rejects(measuredModel("no-such-model"), /model_measures_model_unknown:no-such-model/);
  assert.equal(measureRow("no-such-model"), null);
});

test("without the register the figures still show, and nothing is counted as zero", async () => {
  for (const row of register.models) {
    const model = await measuredModel(row.experimentId, null, null);
    const own = fileOf(row.experimentId)?.measures ?? [];
    assert.equal(MEASURE_KINDS.reduce((sum, kind) => sum + model[kind].measures.length, 0), own.length, row.experimentId);
    assert.deepEqual([model.disagreements, model.unread], [[], []]);
    for (const kind of MEASURE_KINDS) assert.ok(model[kind].measures.length > 0 || model[kind].absence.reason, `${row.experimentId}/${kind}`);
    assert.equal(model.statistics.versions.text, NONE_RECORDED);
    assert.match(model.statistics.versions.note, /could not be read/);
    // What the files of the page hold is still listed. The count says that it is only a part.
    assert.equal(model.tests.length, new Set([...(fileOf(row.experimentId)?.testFiles ?? []), ...own.map((measure) => measure.test)].map(({ id }) => id)).size, row.experimentId);
    assert.equal(model.statistics.tests.note, model.tests.length > 0 ? "The evidence register could not be read. Only the tests in the files of this page are counted."
      : "The evidence register could not be read, so nothing is counted.", row.experimentId);
  }
  assert.equal(modelStatistics(null, null, null).tests.note, "The evidence register could not be read, so nothing is counted.");
});
