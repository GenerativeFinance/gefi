import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  CHARTS_FOLDER, DEFINITIONS_PATH, REGISTER_PATH, buildModelCharts, chartFile, chartText, chartTotals, parseDefinitions, staleChart,
} from "../../../scripts/build-model-charts.mjs";
import { loadPhrases, scanText } from "../../../scripts/claims-scan.mjs";
import {
  MADE_UP_DATA, MISSING, MOST_ROWS, ORIGIN_NOT_STATED, barShapes, compareOrder, compareValues, csvFile, csvOf, drawnNumber, fractionNote, joinPlace, linePoints,
  listText, numberForm, openingChoice, orderAxis, orderPhrase, orderSource, orderUnit, outcomeMeans, periodsOf, rangeOf, readRow, scalesOf, selectRows, statementSource,
  summarise, tableOf, valueAxis, valueSource, valueText, valueToY, viewProblems,
} from "./model-chart.ts";
import { CHART_MODELS, loadModelCharts, noChartReason, parseModelCharts } from "./model-charts/index.ts";

const repository = new URL("../../../../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, repository), "utf8");
const files = readdirSync(new URL(`${CHARTS_FOLDER}/`, repository)).filter((name) => name.endsWith(".json")).sort();
const readChart = (name) => read(`${CHARTS_FOLDER}/${name}`);
const definitions = parseDefinitions(JSON.parse(read(DEFINITIONS_PATH)));
const built = buildModelCharts();
const all = await Promise.all(CHART_MODELS.map(loadModelCharts));
const everyView = all.flatMap(({ model, views }) => views.map((view) => ({ model, view, where: `${model} ${view.id}` })));
const viewOf = (model, id) => everyView.find((item) => item.model === model && item.view.id === id).view;

/* ---------- a second reader of the records, separate from the one in the build script ---------- */

const records = new Map();
/** A record with its sha256. Every number keeps the digits of its file. */
function record(path) {
  if (!records.has(path)) {
    const text = read(path);
    const root = JSON.parse(text, (_key, value, context) => typeof value === "number" ? { digits: context.source } : value);
    records.set(path, { sha256: createHash("sha256").update(text).digest("hex"), root });
  }
  return records.get(path);
}
const PART = /\[("(?:[^"\\]|\\.)*")\]|\[(\d+)\]|([A-Za-z_]\w*)/g;
/** What stands at a printed place, such as `cases[0].paths["gap-wide"][2].value`. */
function standsAt(root, place) {
  assert.equal(place.replace(PART, "").replaceAll(".", ""), "", `every part of the place is read: ${place}`);
  return [...place.matchAll(PART)].reduce((value, [, quoted, index, name]) => value?.[quoted ? JSON.parse(quoted) : name ?? Number(index)], root);
}
/** The text of a recorded value: the digits of a number, a text, a yes or no, or a numerator with its denominator. A fraction without both is null. */
function written(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return String(value);
  if (Object.hasOwn(value, "digits")) return value.digits;
  const parts = [written(value.numerator), written(value.denominator)];
  return parts.every((part) => part === null) ? null : parts.join("/");
}
/** The recorded text at a source, after a check that the file is the one with the printed sha256. */
function textAt({ path, sha256, place }) {
  assert.equal(record(path).sha256, sha256, path);
  return written(standsAt(record(path).root, place));
}

/* ---------- made-up records for the rules and the drawing functions ---------- */

const RECORD = "platform/evaluation/results/gfm31-made-up.json";
const reader = (texts) => (path) => path in texts ? texts[path] : path === REGISTER_PATH ? read(path) : assert.fail(`not a file of this test: ${path}`);
const define = (view, model = {}) => parseDefinitions({
  $comment: "Made up for this test.", schema: "gefi.web.model-chart-sources.v1", models: { "GF-M31": {
    files: { record: { path: RECORD } }, units: { points: [], people: [] },
    test: { name: "Made-up test", outcome: "record:status" }, data: { label: MADE_UP_DATA, stated: "record:scope" }, views: [view], ...model,
  } },
});
/** The text of a made-up record. A value is written as it stands, so "0.10" keeps its zero and "null" stays null. */
const recordText = (rows, more = "") => `{"status":"passed","scope":"synthetic rows"${more},"rows":[${rows.map(([order, ...values]) =>
  `{"at":${JSON.stringify(order)},${values.map((value, index) => `"s${index + 1}":${value}`).join(",")}}`).join(",")}]}`;
const viewDefinition = (rows, { form = "line", kind = "step", unit = undefined, names = undefined, repeats = undefined, ...more } = {}) => ({
  id: "made-up", title: "Made-up rows", shows: "Rows that this test made up.", doesNotShow: "It shows no real record.", form, unit: "points",
  order: { label: "Step", kind, unit, names, repeats }, lists: [{ rows: "record:rows", order: "at" }],
  series: rows[0].slice(1).map((_value, index) => ({ id: `s${index + 1}`, label: `Series ${index + 1}`, field: `s${index + 1}`, role: "result" })),
  ...(rows.some((row) => row.includes("null")) ? { missing: "Some values are not recorded." } : {}), ...more,
});
/** A view over a made-up record, through the build script, the loader's checks and every rule. */
const made = (rows, options, more) => buildModelCharts(reader({ [RECORD]: recordText(rows, more) }), define(viewDefinition(rows, options)))["GF-M31"].views[0];
const refusal = (build) => { try { build(); } catch (error) { return error.message; } return null; };

const BOX = { left: 10, top: 20, width: 100, height: 200 };
const ticksOf = (axis) => axis.ticks.map((tick) => tick.text).join(" ");
const near = (found, wanted) => assert.ok(Math.abs(found - wanted) < 1e-9, `${found} is not ${wanted}`);

/* ---------- the committed files ---------- */

test("the committed chart files are what the build script makes of their sources, for the models of the loader", () => {
  assert.equal(staleChart(built, files, readChart), null);
  assert.deepEqual(files, CHART_MODELS.map(chartFile));
  assert.deepEqual(Object.keys(definitions.models), CHART_MODELS);
  assert.deepEqual(Object.values(built), all, "the loader returns the built charts, all rules checked");
  const again = Object.values(buildModelCharts()).map(chartText);
  assert.deepEqual(again, Object.values(built).map(chartText), "a second build gives the same bytes");
});

test("a changed digit, a changed source, a missing file and an extra file are found", () => {
  const changed = (name) => name === "gf-m31.json" ? readChart(name).replace("\"values\":[\"", "\"values\":[\"9") : readChart(name);
  assert.equal(staleChart(built, files, changed), "stale:gf-m31.json");
  assert.equal(staleChart(built, files.filter((name) => name !== "gf-m31.json"), readChart), "missing:gf-m31.json");
  assert.equal(staleChart(built, [...files, "gf-m99.json"], readChart), "unexpected:gf-m99.json");
  // One more space at the end of a source changes its sha256, and so the file that prints it.
  const { path } = built["GF-M31"].views[0].sources[0];
  const only = { ...definitions, models: { "GF-M31": definitions.models["GF-M31"] } };
  const later = buildModelCharts((name) => name === path ? `${read(name)} ` : read(name), only);
  assert.equal(staleChart({ ...built, ...later }, files, readChart), "stale:gf-m31.json");
});

test("every value, order value, limit, unit, outcome and data statement stands at its printed place with the printed digits", () => {
  let values = 0;
  for (const { view, where } of everyView) {
    for (const level of view.levels) assert.equal(textAt(statementSource(view, level)), level.value, `${where} ${level.id}`);
    const statements = [...view.units.flatMap((unit) => unit.stated), ...view.test.because, ...(view.data.stated ? [view.data.stated] : [])];
    if (view.test.recorded !== null) statements.push({ text: view.test.recorded, source: view.test.source, place: view.test.place });
    for (const statement of statements) assert.equal(textAt(statementSource(view, statement)), statement.text, `${where} ${statement.place}`);
    view.rows.forEach((row, index) => {
      const lead = row.at.findIndex((at) => at !== null);
      const order = view.order.from === "field" ? textAt(orderSource(view, row))
        : view.order.from === "key" ? String(row.at[lead]) : String(row.at[lead] + view.order.first);
      assert.equal(row.order, order, `${where} row ${index}`);
      const same = (item, value) => {
        const source = valueSource(view, row, item);
        assert.equal(value, source === null ? null : textAt(source), `${where} row ${index} ${item.id}`);
        if (value !== null) values += 1;
      };
      view.series.forEach((item, at) => same(item, row.values[at]));
      view.columns.forEach((item, at) => same(item, row.cells[at]));
    });
  }
  assert.equal(values, chartTotals(built).values);
});

test("no recorded row is left out without a word, and a named part of a list holds exactly the rows it names", () => {
  for (const { model, view, where } of everyView) {
    const { lists } = definitions.models[model].views.find((item) => item.id === view.id);
    view.lists.forEach((list, index) => {
      const { path } = view.sources.find((source) => source.id === list.source);
      const entries = Object.entries(standsAt(record(path).root, list.place));
      const kept = view.rows.map((row) => row.at[index]).filter((at) => at !== null);
      assert.equal(list.recorded, entries.length, where);
      assert.equal(new Set(kept).size, kept.length, `${where} uses a row once`);
      const { where: wanted = {}, keys, take } = lists[index];
      const matching = entries.filter(([key, item]) => (!keys || keys.includes(key))
        && Object.entries(wanted).every(([field, texts]) => [texts].flat().includes(written(standsAt(item, field)))));
      const named = take ? matching.slice(take.from, take.from + take.count) : matching;
      assert.deepEqual(kept.map(String).sort(), named.map(([key]) => key).sort(), `${where} list ${index}`);
      assert.equal(list.subset === null, named.length === entries.length, `${where} names its part of the list`);
      assert.equal(listText(list), list.subset === null ? `All ${entries.length} recorded entries.` : `${kept.length} of ${entries.length} recorded entries: ${list.subset}`, where);
    });
  }
});

test("a line stands on rows that really are in order, and bars never pretend to be a line", () => {
  // Read here with simple means: dates, months and quarters sort as texts, all other order values as numbers.
  const sorted = (kind, orders) => kind === "date" || kind === "month" || kind === "quarter" ? [...orders].sort() : [...orders].sort((a, b) => compareValues(a, b));
  for (const { view, where } of everyView) {
    const orders = view.rows.map((row) => row.order);
    if (view.order.kind === "name") assert.notEqual(view.form, "line", where);
    else assert.deepEqual(orders, sorted(view.order.kind, orders), where);
    assert.ok(orders.length <= MOST_ROWS, where);
    if (view.form !== "table") assert.deepEqual([...new Set([...view.series, ...view.levels].map((item) => item.unit))], [view.unit], `${where} has one unit on its axis`);
  }
});

test("the first view of every model draws something at once, and a table comes first only where every view is a table", () => {
  const tables = all.filter(({ views }) => views.every((view) => view.form === "table")).map(({ model }) => model);
  // These four models prepare figures and words for a text, so amounts, shares and words stand side by side.
  assert.deepEqual(tables, ["GF-M77", "GF-M78", "GF-M79", "GF-M80"]);
  for (const { model, views } of all.filter((item) => !tables.includes(item.model))) {
    assert.notEqual(views[0].form, "table", model);
    assert.ok(openingChoice(views[0]).series.length > 0, model);
  }
});

/* ---------- what the texts say ---------- */

test("a test that did not pass says so with a reason from the record, and the register names the same outcome", () => {
  const register = JSON.parse(read(REGISTER_PATH)).models;
  let compared = 0;
  for (const { model, view, where } of everyView) {
    const { recorded, outcome, note, because, source } = view.test;
    if (outcome === "passed") {
      assert.match(outcomeMeans(view), /^Passed means that the recorded checks agreed on small .+\. It does not mean that the model is right/, where);
      assert.equal(note !== null && outcomeMeans(view).endsWith(`ready to use. ${note}`), note !== null, where);
    } else {
      assert.equal(outcomeMeans(view), note, where);
      assert.ok(note.length > 0 && (recorded === null ? /names no outcome/.test(note) : because.length > 0), where);
      if (recorded !== null) assert.match(note, new RegExp(`${recorded}[: ]`), `${where} names the outcome in its sentence`);
    }
    if (recorded === null) continue;
    const { path } = view.sources.find((file) => file.id === source);
    const { registeredStudies, referenceStudies } = register.find((row) => row.experimentId === model);
    const study = registeredStudies.find((row) => row.outcome && path.endsWith(`/${row.studyId}/${row.outcome.attempt}`));
    const reference = referenceStudies.find((row) => path.endsWith(`/${row.studyId}-observed.json`));
    if (!study && !reference) continue;
    assert.equal(recorded, study ? study.outcome.recordedStatus : reference.status, where);
    compared += 1;
  }
  assert.ok(compared > everyView.length / 2, `${compared} views compared`);
  const outcomes = new Set(everyView.map(({ view }) => view.test.outcome));
  for (const outcome of ["passed", "failed", "inconclusive", null]) assert.ok(outcomes.has(outcome), String(outcome));
});

test("a view says when its numbers come from another version than the newest declared one, and only then", () => {
  const register = JSON.parse(read(REGISTER_PATH)).models;
  const parts = (version) => /^(.+)-(\d+\.\d+\.\d+)$/.exec(version)?.slice(1) ?? [version, ""];
  const named = new Map();
  /** The names of versions in a record: all of them, and those that stand in a field for the tested program. */
  const versions = (path) => {
    if (named.has(path)) return named.get(path);
    const found = { all: new Set(), tested: new Set() };
    const walk = (value, field, program) => {
      const tested = program || /^(modelVersion|extractorVersion|producer|producerVersions?|policy|subject|engine)$/.test(field);
      // One record writes "gefi_quant.runway.plan_runway@runway-1.0.0".
      const version = typeof value === "string" ? value.split("@").at(-1) : "";
      if (parts(version)[1] !== "") for (const names of tested ? [found.all, found.tested] : [found.all]) names.add(version);
      if (value !== null && typeof value === "object") for (const [key, item] of Object.entries(value)) walk(item, key, tested);
    };
    walk(record(path).root, "", false);
    named.set(path, found);
    return found;
  };
  const LIMIT = /the newer versions? of the model that (is|are) declared today/;
  const NOTE = /with an earlier version of the model than the (newest )?one that is declared today|used an earlier version of the model than the newest one that is declared today|another version than the one that is declared today|not with the whole version that is declared today/;
  const inNote = ({ test: { note } }) => NOTE.test(note ?? "");
  /** What is wrong with the sentence about the version of a view, or null. */
  const problem = (model, view) => {
    const declared = register.find((row) => row.experimentId === model).declaredVersions.map(({ version }) => version);
    const newest = (version) => declared.filter((item) => parts(item)[0] === parts(version)[0])
      .toSorted((x, y) => parts(x)[1].localeCompare(parts(y)[1], "en", { numeric: true })).at(-1);
    // The declaration of a version is there to name it. It holds no result.
    const records = view.sources.filter(({ path }) => !declared.some((version) => path.endsWith(`/declarations/${version}.json`))).map(({ path }) => versions(path));
    const [all, tested] = ["all", "tested"].map((group) => [...new Set(records.flatMap((found) => [...found[group]]))]);
    const old = all.filter((version) => newest(version) !== undefined && !all.includes(newest(version)));
    const others = old.length > 0 || declared.length === 0 || tested.some((version) => declared.includes(version)) ? old : tested;
    const said = [inNote(view), LIMIT.test(view.doesNotShow)];
    if (others.length === 0) return said.includes(true) ? "says it without a reason" : null;
    if (!said.includes(true)) return `is silent about ${others}`;
    if (said[1]) return null;
    const [before, now] = view.test.because.slice(-2).map(({ text }) => text);
    return others.includes(before) && declared.includes(now) && [undefined, now].includes(newest(before)) ? null : `names ${before} and ${now}`;
  };
  for (const { model, view, where } of everyView) assert.equal(problem(model, view), null, where);
  const listed = (wanted) => [...new Set(everyView.filter(wanted).map(({ model }) => model))].join(" ");
  assert.equal(listed(({ view }) => inNote(view)), "GF-M07 GF-M13 GF-M15 GF-M17 GF-M18 GF-M22 GF-M24 GF-M25 GF-M26 GF-M32 GF-M34 GF-M35 GF-M37 GF-M39 GF-M40 GF-M41 GF-M50 GF-M51 GF-M52 GF-M53 GF-M56 GF-M58 GF-M62 GF-M69 GF-M70 GF-M73 GF-M77 GF-M79 GF-M84 GF-M85 GF-M87 GF-M88");
  assert.equal(listed(({ view }) => LIMIT.test(view.doesNotShow)), "GF-M01 GF-M03 GF-M07 GF-M08 GF-M09 GF-M11 GF-M12 GF-M13 GF-M16 GF-M26 GF-M32 GF-M51 GF-M54 GF-M55");
  // The records of these models do not name the tested program in at least one view. A view that loses the source with the name turns up here.
  const nameless = ({ model, view }) => {
    const { declaredVersions } = register.find((row) => row.experimentId === model);
    return declaredVersions.length > 0 && view.sources.every(({ path }) => versions(path).tested.size === 0 && !declaredVersions.some(({ version }) => versions(path).all.has(version)));
  };
  assert.equal(listed(nameless), "GF-M04 GF-M05 GF-M08 GF-M13 GF-M20 GF-M57 GF-M60 GF-M66 GF-M67 GF-M77 GF-M80");
  for (const { view, where } of everyView.filter((item) => inNote(item.view) && item.view.test.outcome === "passed")) {
    assert.match(outcomeMeans(view), /ready to use\. (These cases were calculated with|The test used) (an earlier version|another version|the part of the model)/, where);
  }
  // A missing sentence, one that is not needed and one with the versions the wrong way round are found.
  const [old, current, failed] = [viewOf("GF-M40", "money-back"), viewOf("GF-M44", "energy-by-case"), viewOf("GF-M55", "result-by-date")];
  const silent = (view) => ({ ...view, doesNotShow: "It does not show a price.", test: { ...view.test, note: null, because: [] } });
  for (const [model, id, version] of [
    ["GF-M40", "money-back", "fund-performance-1.0.0"], ["GF-M52", "value-first-period", "cross-sectional-reversion-1.0.0"], ["GF-M55", "result-by-date", "macro-signal-1.0.0"],
    ["GF-M13", "fields-read", "trade-doc-labeled-ocr-1.0.0"], ["GF-M88", "end-values", "monte-carlo-1.0.0"],
    ["GF-M73", "extra-cost-of-the-trained-way", "execution-policy-1.0.0,execution-stress-1.0.0,execution-sim-1.0.0"],
  ]) assert.equal(problem(model, silent(viewOf(model, id))), `is silent about ${version}`);
  assert.equal(problem("GF-M44", { ...current, test: old.test }), "says it without a reason");
  assert.equal(problem("GF-M44", { ...current, doesNotShow: failed.doesNotShow }), "says it without a reason");
  assert.equal(problem("GF-M40", { ...old, test: { ...old.test, because: old.test.because.toReversed() } }), "names fund-performance-1.0.1 and fund-performance-1.0.0");
});

test("every view carries the label of its data, and a record that does not state the origin is said to be silent", () => {
  for (const { view, where } of everyView) {
    if (view.data.stated === null) assert.equal(view.data.label, ORIGIN_NOT_STATED, where);
    else {
      assert.equal(view.data.label, MADE_UP_DATA, where);
      assert.match(view.data.stated.text, /synthetic|fictional|invented|generated|authored/i, where);
    }
  }
  // The small fixed cases of GF-M38 name no origin. Its forecast test does. The worked example of GF-M26 names neither an origin nor an outcome.
  const silent = everyView.filter(({ view }) => view.data.stated === null);
  assert.deepEqual([...new Set(silent.map(({ model }) => model))], ["GF-M26", "GF-M38"]);
  for (const { view, where } of silent) {
    assert.doesNotMatch(JSON.stringify(rootOf(view, view.lists[0].source)), /synthetic|fictional|invented|made.up/i, where);
    assert.match(outcomeMeans(view), view.test.outcome === null ? /names no outcome/ : /whose origin the record does not state/, where);
  }
});

test("prices and other numbers that were given to a model are labelled as inputs", () => {
  const given = everyView.flatMap(({ model, view }) => [...view.series, ...view.columns].filter((item) => item.role === "input").map((item) => `${model} ${view.id} ${item.id}`));
  for (const wanted of ["GF-M04 curve-by-maturity today", "GF-M54 input-prices swing", "GF-M68 input-prices price", "GF-M53 input-prices rising", "GF-M64 input-price jump"]) {
    assert.ok(given.includes(wanted), wanted);
  }
  for (const { view, where } of everyView) {
    for (const item of [...view.series, ...view.columns, ...view.levels]) {
      const { source, place } = "place" in item ? item : view.lists[item.list];
      const inside = /(^|[.\]])inputs?([.[]|$)/.test(place) || (source === "inputs" && item.role !== "note");
      assert.equal(inside && !/\binput\b/i.test(item.label), false, `${where} ${item.id} stands in an input`);
      assert.equal(item.role === "input" && !item.label.startsWith("Input: "), false, `${where} ${item.id}`);
    }
  }
});

test("the texts hold no phrase of the claims list, no typed number and no value from a source that is not cleared", () => {
  const phrases = loadPhrases("served");
  // Three kinds of texts are quotes from a record and not words of the page: an input, the right answer of a test and what the record says about its data.
  const quoted = ({ role, value }) => value === "text" && (role === "input" || role === "actual");
  const said = ({ views, ...charts }) => chartText({ ...charts, views: views.map((view) => ({
    ...view, data: { ...view.data, stated: null },
    rows: view.rows.map((row) => ({ ...row, cells: row.cells.map((cell, index) => quoted(view.columns[index]) ? null : cell) })),
  })) });
  for (const charts of all) assert.deepEqual(scanText(said(charts), charts.model, phrases), [], charts.model);
  // GF-M11 checks a made-up draft with wrong sentences, GF-M13 reads an amount from a made-up invoice, and a plan of GF-M50 says which data it does not hold.
  assert.deepEqual(files.filter((name) => scanText(readChart(name), name, phrases).length > 0), ["gf-m11.json", "gf-m13.json", "gf-m50.json"]);
  assert.deepEqual(scanText(read(DEFINITIONS_PATH), DEFINITIONS_PATH, phrases), []);
  assert.ok(scanText("\"shows\": \"The model is trusted by 40 banks.\"", "planted.json", phrases).length > 0, "a planted claim is found");
  for (const { view, where } of everyView) {
    for (const text of [view.title, view.shows, view.doesNotShow, view.missing, view.order.repeats, view.test.name, view.test.note]) {
      assert.doesNotMatch(text ?? "", /\d/, `${where}: a number in a sentence comes from code, not from hand`);
    }
    for (const { path } of view.sources) assert.doesNotMatch(read(path), /\b(ECB|USDA|NOAA)\b/, path);
  }
});

const cellOf = (view, row, id) => row.cells[view.columns.findIndex((item) => item.id === id)];
const valueOf = (view, row, id) => row.values[view.series.findIndex((item) => item.id === id)];
const rootOf = (view, id) => record(view.sources.find((item) => item.id === id).path).root;
/** What stands in the record behind a row of the first list of its view, or undefined when that list has no such row. */
const entryOf = (view, row) => row.at[0] === null ? undefined : standsAt(rootOf(view, view.lists[0].source), view.lists[0].place)[row.at[0]];
const isAbove = (a, b) => compareValues(a, b) > 0;

test("the reason of each test that did not pass follows from the recorded numbers beside it", () => {
  const reasons = (model, id) => { const { test: { because, note } } = viewOf(model, id); return { note, text: (place) => because.find((item) => item.place.endsWith(place)).text }; };
  // "The range includes zero": its two ends stand on both sides of zero.
  const undecided = everyView.filter(({ view }) => /range .*(includes zero|below zero to above zero)/.test(view.test.note ?? ""));
  assert.deepEqual([...new Set(undecided.map(({ model }) => model))], ["GF-M02", "GF-M07", "GF-M09", "GF-M51", "GF-M58", "GF-M75"]);
  for (const { view, where } of undecided) {
    const [low, high] = [/interval(\[0\]|\.lower)$/i, /interval(\[1\]|\.upper)$/i].map((end) => view.test.because.find((item) => end.test(item.place)).text);
    assert.ok(isAbove("0", low) && isAbove(high, "0"), where);
  }
  // GF-M01: two of the numbers miss the limit, and the sentence names exactly these.
  const errors = viewOf("GF-M01", "error-against-last-number");
  assert.deepEqual(errors.rows.filter((row) => isAbove(row.values[0], errors.levels[0].value)).map((row) => row.name), ["Growth", "Inflation"]);
  assert.match(errors.test.note, /for growth and for inflation/);
  const band = reasons("GF-M06", "predicted-and-observed");
  assert.ok(isAbove(band.text("interval.upper"), band.text("threshold[1]")) && isAbove(band.text("threshold[1]"), band.text("interval.lower")));
  const fraud = reasons("GF-M10", "stolen-value-caught");
  assert.ok(isAbove("0", fraud.text("interval[1]")), "the whole range lies on the side of the simple ranking");
  const gap = reasons("GF-M49", "collections-by-week");
  assert.ok(isAbove(gap.text("interval.lower"), "0"), "the whole range lies on the side of the simple method");
  assert.equal(reasons("GF-M55", "total-by-method").text("metrics[2].value"), "1", "one trading signal differed");
  const { test: { because: [asked, ...reached] } } = viewOf("GF-M92", "range-by-history");
  for (const { text, place } of reached) assert.ok(isAbove(asked.text, text), place);
  const first = viewOf("GF-M68", "index-first-attempt").test.because.filter((item) => item.place.includes("criterionOutcomes"));
  assert.ok(first.length > 0 && first.every((item) => item.text === "failed"));
  // GF-M08: the sentence names all criteria that failed, and in each of them the whole range lies on the side of the simple method.
  const loans = viewOf("GF-M08", "money-error-by-group");
  const { decision, metrics } = rootOf(loans, "result");
  const failed = Object.keys(decision.criteria).filter((id) => decision.criteria[id] === "failed");
  assert.deepEqual(failed, ["cash-flow-error-future-time", "cash-flow-error-held-out-servicers", "ibs-default-future-time"]);
  for (const id of failed) {
    assert.ok(loans.test.because.some((item) => item.place === `decision.criteria["${id}"]`), id);
    assert.ok(isAbove(written(metrics[id.replace("-error-", "-error-difference-").replace("ibs-default-", "ibs-default-difference-")].interval.lower), "0"), id);
  }
  // Two more criteria of GF-M08 ended without a clear answer. Both compare the forecast of loans no longer paid back, for the groups that the view leaves out.
  assert.deepEqual(Object.keys(decision.criteria).filter((id) => decision.criteria[id] === "inconclusive"), ["ibs-default-held-out-servicers", "ibs-default-later-vintages"]);
  assert.match(viewOf("GF-M08", "default-by-month").doesNotShow, /the two other groups of loans, for which the comparison of this forecast with the simple method was inconclusive/);
  // GF-M12: the model and the comparison of identical photos found and missed the same pairs.
  const photos = viewOf("GF-M12", "reused-photos-found");
  const { model: near, exactBaseline: same } = rootOf(photos, "result").holdout;
  for (const count of ["truePositives", "falseNegatives", "falsePositives", "f1"]) assert.equal(written(near[count]), written(same[count]), count);
  for (const row of photos.rows) assert.equal(valueOf(photos, row, "model"), valueOf(photos, row, "simple"), row.name);
  // GF-M57: the test that passed was the second attempt, and the page says that the first one failed.
  for (const { view } of everyView.filter(({ model, view }) => model === "GF-M57" && view.lists[0].source === "report")) {
    assert.deepEqual([view.test.outcome, ...view.test.because.map((item) => item.text)], ["passed", "failed"]);
    assert.match(outcomeMeans(view), /An earlier attempt failed/);
  }
  // GF-M73: every run failed the same three criteria, cost more than both plans and completed no order that could be completed.
  const runs = viewOf("GF-M73", "extra-cost-of-the-trained-way");
  for (const row of runs.rows) {
    const { criteria } = entryOf(runs, row);
    assert.deepEqual(Object.keys(criteria).filter((id) => criteria[id] === "failed"), ["cost-vs-twap", "cost-vs-vwap", "feasible-completion"], row.order);
    assert.ok(row.values.every((value) => isAbove(value, "0")), row.order);
    assert.equal(compareValues(cellOf(runs, row, "filled"), "0"), 0, row.order);
  }
  // GF-M80: the draft that left out a known risk raised no warning, and its approval was allowed.
  const review = viewOf("GF-M80", "review-that-failed");
  const [warning, approval] = review.test.because.map(({ source, place }) => standsAt(rootOf(review, source), place.replace(/\.observed$/, "")));
  assert.deepEqual([warning.expected, warning.observed, approval.expected, approval.observed], [true, false, "unresolved_evidence_gaps", "allowed"]);
});

test("a value is missing where the record says why, and nowhere else", () => {
  const states = (model, id, column, series) => {
    const view = viewOf(model, id);
    const texts = (held) => [...new Set(view.rows.filter((row) => (valueOf(view, row, series) !== null) === held).map((row) => cellOf(view, row, column)))].sort();
    return { held: texts(true), missing: texts(false) };
  };
  assert.deepEqual(states("GF-M02", "asset-shares", "state", "first-asset"), { held: ["optimal"], missing: ["blocked", "infeasible"] });
  assert.deepEqual(states("GF-M53", "trades-rising", "state", "next-close"), { held: ["complete"], missing: ["awaiting_outcome"] });
  assert.deepEqual(states("GF-M53", "trades-rising", "state-confirmed", "confirmed").missing, ["awaiting_entry", "awaiting_outcome"]);
  assert.deepEqual(states("GF-M66", "prices-in-first-block", "state", "middle").missing, ["crossed_book_suppressed", "unreliable_book_awaiting_snapshot"]);
  assert.deepEqual(states("GF-M71", "return-by-date", "state", "after"), { held: ["positioned"], missing: ["skipped_fewer_than_2_assets"] });
  // In these two markets no breakout was confirmed, so the waiting method has no trade to draw.
  for (const id of ["trades-false-breakouts", "trades-calm-to-stress"]) {
    const view = viewOf("GF-M53", id);
    assert.deepEqual([...new Set(view.rows.map((row) => cellOf(view, row, "state-confirmed")))], ["not_entered_failed"], id);
  }
  const named = (model, id) => viewOf(model, id).rows.filter((row) => row.values.includes(null)).map((row) => row.name);
  assert.deepEqual(named("GF-M61", "close-or-fail"), ["Deal not yet announced"]);
  assert.deepEqual(named("GF-M56", "result-by-scenario"), [
    "Stopped: price older than the limit", "Stopped: borrowing just above the limit", "Input refused: exchange rate of zero", "Input refused: amount below zero",
  ]);
  const cases = viewOf("GF-M88", "simulated-and-exact");
  for (const row of cases.rows) assert.equal(row.values.includes(null), row.name.startsWith("Input refused: "), row.name);
  assert.deepEqual(named("GF-M09", "parts-of-the-score"), ["Computer security"]);
  // GF-M22: the scenarios without earnings are the ones that the model stopped, and the counts beside the cases are the counts of these scenarios.
  const isStopped = ({ computationStatus }) => computationStatus.startsWith("blocked_");
  const [paid, unpaid] = ["change-by-scenario", "change-by-scenario-less-cash"].map((id) => viewOf("GF-M22", id));
  assert.equal(paid.rows.length, unpaid.rows.length);
  for (const row of unpaid.rows) {
    const stopped = isStopped(entryOf(unpaid, row));
    assert.deepEqual([row.values.every((value) => value === null), row.name.endsWith(", stopped: too little money"), /^Paid in cash/.test(row.name)], [stopped, stopped, stopped], row.name);
  }
  const counted = viewOf("GF-M22", "scenarios-by-case");
  for (const row of counted.rows.filter((item) => !item.values.includes(null))) {
    const { cells } = entryOf(counted, row).observed;
    const stopped = cells.filter(isStopped).length;
    assert.deepEqual(row.values, [String(cells.length - stopped), String(stopped)], row.name);
  }
  // GF-M44: a stopped case has the cash of its first year and none for the second. GF-M69: only a case that was checked again has a share of companies chosen both times.
  const farm = viewOf("GF-M44", "energy-by-case");
  for (const row of farm.rows.filter((item) => !item.name.startsWith("Input refused: "))) {
    assert.deepEqual(["first-cash", "second-cash"].map((id) => cellOf(farm, row, id) === null), [false, row.name.startsWith("Stopped: ")], row.name);
  }
  const chosen = viewOf("GF-M69", "chosen-by-case");
  for (const row of chosen.rows) {
    const again = entryOf(chosen, row).observed.lookbackSensitivity?.length ?? 0;
    assert.deepEqual([cellOf(chosen, row, "same") !== null, again], row.name.startsWith("Checked again ") ? [true, 1] : [false, 0], row.name);
  }
  // GF-M07: money is missing exactly where the calculation stopped. GF-M83: an estimate is missing where the record calls it unavailable, or the case was refused.
  const left = viewOf("GF-M07", "cash-left-by-case");
  for (const row of left.rows.filter((item) => item.values[0] !== null)) assert.equal(valueOf(left, row, "gap") !== null, row.name.startsWith("Stopped: "), row.name);
  const passed = viewOf("GF-M83", "passed-on-by-case");
  for (const row of passed.rows) assert.equal(row.values[0] !== null, cellOf(passed, row, "state") === "estimated", row.name);
});

test("the other sentences that make a claim about the rows agree with the records", () => {
  // GF-M49: the last payment view is the forecast with the largest model error of the cash gap.
  const payments = viewOf("GF-M49", "worst-forecast-payments");
  const errors = rootOf(payments, "result").units.map((unit) => written(unit.model.cashGapAbsError));
  const worst = errors[Number(/^units\[(\d+)\]\.actual\.payments$/.exec(payments.lists[0].place)[1])];
  assert.ok(errors.every((error) => !isAbove(error, worst)));
  assert.equal(viewOf("GF-M49", "collections-by-week").lists[0].place, "units[0].actual.collections", "the first recorded forecast");
  // GF-M52: only the market where borrowed shares run out holds trades that could not have been made.
  const market = viewOf("GF-M52", "value-first-period");
  market.lists.forEach((list, index) => {
    const { failures } = standsAt(rootOf(market, "result"), list.place.replace(".output.dated", ".borrowAvailability"));
    assert.equal(failures.some((item) => item.kind === "trade" && item.state === "unavailable"), market.series[index].label === "Borrowed shares run out", list.place);
  });
  // GF-M55: only the rule without a limit uses more than the starting money. The model misses it by one binary digit.
  const totals = viewOf("GF-M55", "total-by-method");
  assert.deepEqual(totals.rows.filter((row) => isAbove(cellOf(totals, row, "most"), "1.000001")).map((row) => row.name), ["Simple inflation rule without a limit"]);
  // GF-M67: the model and the simple ranking are the ones that the protocol compares.
  const months = viewOf("GF-M67", "difference-by-month");
  const { primary, baseline } = JSON.parse(read("platform/evaluation/protocols/gfm67-ranking-walk-forward-v1.json")).comparison;
  assert.deepEqual(months.lists.slice(0, 2).map((list) => list.place), [`methods.${primary}.periods`, `methods.${baseline}.periods`]);
  assert.deepEqual(openingChoice(months).series.length, 2);
  // GF-M71: too few assets are left on the last date.
  const returns = viewOf("GF-M71", "return-by-date");
  const counts = returns.rows.map((row) => cellOf(returns, row, "assets"));
  assert.ok(counts.slice(0, -1).every((count) => isAbove(count, counts.at(-1))));
  // GF-M90: the model marks both plans with unpaid calls as not possible.
  for (const id of ["money-arrives-late", "blocked-cash"]) {
    const plan = viewOf("GF-M90", id);
    const { computationStatus, baseline: [only] } = standsAt(rootOf(plan, "reference"), plan.lists[0].place.replace(".baseline[0].periods", ""));
    assert.deepEqual([computationStatus, only.feasible], ["infeasible_scenario_constraints", false], id);
    assert.ok(plan.rows.some((row) => isAbove(valueOf(plan, row, "unpaid"), "0")), id);
  }
  // GF-M09: with its own limit the simpler rule raises many more alerts.
  const limits = viewOf("GF-M09", "own-limits");
  const [model, simple] = ["model", "baseline"].map((id) => Number(cellOf(limits, limits.rows.find((row) => row.order === id), "alerts")));
  assert.ok(simple > 2 * model);
  // GF-M06: the name of a band is made of its two recorded limits.
  const bands = viewOf("GF-M06", "predicted-and-observed");
  for (const row of bands.rows) {
    const entry = standsAt(rootOf(bands, "result"), bands.lists[0].place)[row.at[0]];
    assert.equal(row.name, `${written(entry.lower)} to ${written(entry.upper)}`);
  }
});

/* ---------- models with separate cases ---------- */

test("a case that the model refused or stopped keeps its row, says so in its name, and a refused one shows no result", () => {
  // The recorded words for a case with a result.
  const CALCULATED = ["computed", "computed_provisional", "computed_observed", "computed_partial_unresolved_evidence", "computed_with_diligence_gaps", "completed",
    "funded_scenario", "optimal", "technical_indication", "converged", "feasible", "compared", "first_vintage", "applied"];
  const names = [["input", /^Input refused: /], ["request", /^Request refused: /], ["stopped", /^(Stopped|Not possible|Refused|Left out|Not measured): |, (stopped: .+|not possible)$/]];
  const counts = { input: 0, request: 0, stopped: 0 };
  const other = new Set();
  for (const { model, view, where } of everyView.filter((item) => item.view.order.kind === "name")) for (const row of view.rows) {
    const entry = entryOf(view, row);
    const result = entry?.observed ?? entry?.revised ?? entry?.output ?? {};
    const refusal = written(result.errorCode ?? result.code ?? result.error?.code ?? entry?.publicError?.code ?? entry?.errorCode);
    const status = written(entry?.unavailableReason ?? (result.measurementStatus === "abstained" ? "abstained" : result.computationStatus)
      ?? entry?.computationStatus ?? entry?.feasibilityStatus ?? entry?.status);
    const recorded = status === "blocked" ? refusal === "UNSUPPORTED_CAPABILITY" ? "request" : "stopped" : refusal !== null ? "input"
      : status === null || CALCULATED.includes(status) ? null : "stopped";
    const said = names.find(([, words]) => words.test(row.name))?.[0] ?? null;
    if (said !== recorded) other.add(`${model} ${refusal ?? status}`);
    else if (recorded !== null) counts[recorded] += 1;
    if (said !== "input" && said !== "request") continue;
    const results = [...view.series, ...view.columns].map((item, at) => ({ ...item, value: [...row.values, ...row.cells][at] })).filter((item) => item.unit !== null && item.role !== "input");
    assert.ok(results.every(({ value }) => value === null), `${where} ${row.name}`);
  }
  for (const count of Object.values(counts)) assert.ok(count >= 20, JSON.stringify(counts));
  // These rows say it in other words, in a column beside the values or for a whole group of cases. GF-M32 and GF-M36 record the reason in another field.
  // The rows of GF-M01 and GF-M73 record the outcome of a check and not the state of a calculation.
  assert.deepEqual([...other].sort(), [
    "GF-M01 failed", "GF-M01 passed", "GF-M28 bargain_review_required", "GF-M32 computed", "GF-M36 computed_provisional",
    "GF-M46 unfunded_scenario", "GF-M73 failed", "GF-M75 null", "GF-M85 excluded_after_cutoff", "GF-M85 excluded_other_chain_address_reuse",
    "GF-M85 excluded_retracted", "GF-M85 excluded_stale", "GF-M85 uncertain_cluster_link_not_applied", "GF-M89 unavailable_no_identifiable_quotes",
  ]);
});

/** A recorded number as two whole numbers, the first divided by the second. */
function exact(text) {
  const [above, below = [1n, 1n]] = text.split("/").map((part) => {
    const [, whole, decimals = "", power = "0"] = /^(-?\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(part);
    const zeros = BigInt(power) - BigInt(decimals.length);
    return zeros < 0n ? [BigInt(whole + decimals), 10n ** -zeros] : [BigInt(whole + decimals) * 10n ** zeros, 1n];
  });
  return [above[0] * below[1], above[1] * below[0]];
}
const total = (texts) => texts.map(exact).reduce(([a, b], [c, d]) => [a * d + c * b, b * d], [0n, 1n]);
const sameTotal = (left, right) => { const [[a, b], [c, d]] = [total(left), total(right)]; return a * d === c * b; };
const column = (view, id) => view.rows.map((row) => view.series.some((item) => item.id === id) ? valueOf(view, row, id) : cellOf(view, row, id));

test("parts that stand beside their total add up to it", () => {
  assert.ok(sameTotal(["0.1", "1/5", "-1e-1"], ["2E-1"]) && !sameTotal(["0.1", "0.2"], ["0.30000000000000004"]));
  // The columns on both sides of the equals sign, and the number of rows that hold all of them.
  const sums = [
    ["GF-M19", "money-from-assets", ["gross"], ["costs", "net"], 3],
    ["GF-M21", "accounts-by-case", ["cash", "assets"], ["debt", "other", "owners"], 2],
    ["GF-M26", "from-profit-to-cash", ["profit"], ["tied-up", "cash"], 3],
    ["GF-M28", "price-and-value", ["whole", "bargain"], ["value", "goodwill"], 4],
    ["GF-M28", "extra-cost-by-month", ["new"], ["old", "extra"], 3],
    ["GF-M28", "extra-cost-by-case", ["all"], ["first", "second", "third"], 3],
    ["GF-M48", "loans-over-a-month", ["end", "planned", "extra"], ["start", "new"], 2],
    ["GF-M62", "money-after-the-round-trip", ["after"], ["before", "gain"], 9],
    ["GF-M80", "this-year-and-last-year", ["this-year"], ["last-year", "change"], 3],
    ["GF-M81", "money-by-case", ["all"], ["normal", "grown", "default"], 3],
    ["GF-M85", "known-and-unknown-senders", ["all"], ["known", "unknown"], 5],
    ["GF-M91", "large-claims-are-split", ["all"], ["own", "shared"], 4],
  ];
  for (const [model, id, left, right, count] of sums) {
    const view = viewOf(model, id);
    const sides = view.rows.map((_row, at) => [left, right].map((names) => names.map((name) => column(view, name)[at]))).filter((pair) => !pair.flat().includes(null));
    assert.equal(sides.length, count, `${model} ${id}`);
    for (const [whole, parts] of sides) assert.ok(sameTotal(whole, parts), `${model} ${id}: ${whole} and ${parts}`);
  }
  // These two models calculate with rounded numbers, so the last digits of a sum may differ.
  const close = (whole, parts, where) => assert.ok(Math.abs(drawnNumber(whole) - parts.reduce((sum, part) => sum + drawnNumber(part), 0)) < 1e-9, `${where}: ${whole} and ${parts}`);
  const bond = viewOf("GF-M59", "value-by-case");
  for (const row of bond.rows.filter((item) => !item.values.includes(null))) close(valueOf(bond, row, "value"), [valueOf(bond, row, "debt"), valueOf(bond, row, "right")], row.name);
  const shocks = viewOf("GF-M59", "parts-of-the-result");
  for (const row of shocks.rows) close(cellOf(shocks, row, "total"), row.values, row.name);
  const [paths, pieces] = ["result-by-path", "parts-of-the-result"].map((id) => viewOf("GF-M60", id));
  assert.deepEqual(paths.rows.map((row) => row.order), pieces.rows.map((row) => row.order));
  paths.rows.forEach((row, at) => {
    const parts = pieces.rows[at].values;
    assert.equal(row.values[0] === null, parts.includes(null), row.name);
    if (row.values[0] !== null) close(row.values[0], parts, row.name);
  });
  assert.deepEqual(paths.rows.filter((row) => row.values[0] !== null && isAbove(row.values[0], "0")).map((row) => row.name), ["Prices come together"]);
  // The costs of GF-M63 stand in two views.
  const [results, costs] = ["result-by-price-path", "costs-by-price-path"].map((id) => viewOf("GF-M63", id));
  results.rows.forEach((row, at) => {
    const whole = cellOf(results, row, "costs");
    assert.equal(costs.rows[at].order, row.order);
    assert.ok(whole === null ? costs.rows[at].values.every((value) => value === null) : sameTotal([whole], costs.rows[at].values), row.name);
  });
  // Whole columns: the two sides of the first entry, shares of one whole, and the steps from one amount to the next.
  const entry = viewOf("GF-M28", "opening-entry");
  assert.ok(sameTotal(column(entry, "left"), column(entry, "right")));
  const readings = viewOf("GF-M36", "two-readings");
  for (const { id } of readings.series) assert.ok(sameTotal(column(readings, id), ["1"]), id);
  // GF-M39: every future of a plan is counted once, and one that is not drawn never runs short.
  const shortage = viewOf("GF-M39", "first-shortage");
  for (const { id, list } of shortage.series) {
    const never = standsAt(rootOf(shortage, "reference"), shortage.lists[list].place).filter((item) => item.firstFundingGapDate === "no_funding_gap");
    assert.ok(sameTotal([...column(shortage, id).filter((share) => share !== null), ...never.map(({ frequency }) => written(frequency))], ["1"]), id);
  }
  // GF-M70: the two shares are all the money, except where a part stays in cash. A total follows from its months.
  const split = viewOf("GF-M70", "money-by-case");
  for (const row of split.rows.filter((item) => !item.values.includes(null))) {
    const { grossExposure, uninvestedCashMinor } = entryOf(split, row).observed.candidate;
    assert.ok(sameTotal(row.values, [written(grossExposure)]), row.name);
    for (const cash of [isAbove("1", written(grossExposure)), isAbove(written(uninvestedCashMinor), "0")]) assert.equal(cash, row.name.endsWith("a part stays in cash"), row.name);
  }
  const [monthly, together] = ["return-by-month", "return-by-case"].map((id) => viewOf("GF-M70", id));
  for (const { id } of monthly.series) {
    const [above, below] = column(monthly, id).map((text) => total(["1", text])).reduce(([a, b], [c, d]) => [a * c, b * d]);
    assert.ok(sameTotal([`${above}/${below}`], ["1", valueOf(together, together.rows[0], id)]), id);
  }
  const news = viewOf("GF-M72", "result-by-case");
  assert.ok(sameTotal(column(viewOf("GF-M72", "score-by-company"), "part").filter((part) => part !== null), [valueOf(news, news.rows[0], "before")]));
  const steps = viewOf("GF-M81", "changes-since-last-report");
  const [before, now] = steps.levels.map((level) => level.value);
  assert.ok(sameTotal([before, ...column(steps, "change")], [now]));
  const reasons = viewOf("GF-M79", "reasons-for-the-fall");
  const [complete, incomplete] = column(viewOf("GF-M79", "changes-by-case"), "capital");
  assert.ok(sameTotal(column(reasons, "complete"), [complete]) && sameTotal(column(reasons, "incomplete"), [incomplete]));
  const counted = viewOf("GF-M84", "capital-by-case");
  assert.ok(sameTotal(column(viewOf("GF-M84", "how-much-counts"), "counts"), [cellOf(counted, counted.rows[0], "counts")]));
});

test("a name written for a row says what the record holds there, and a sentence about a choice names the recorded choice", () => {
  const entries = (model, id) => { const view = viewOf(model, id); return view.rows.map((row) => [row.name, entryOf(view, row)]); };
  // GF-M13: the kind of document and the quality of the picture.
  const page = { commercial_invoice: "Invoice", bill_of_lading: "Shipping document", letter_of_credit: "Letter of credit", inspection_certificate: "Inspection certificate" };
  const picture = { clean: "clean", low_contrast: "faint print", erased_first_value: "one value erased", degraded: "poor print", erased: "erased" };
  for (const [name, { documentType, condition }] of entries("GF-M13", "fields-read")) assert.equal(name, `${page[documentType]}, ${picture[condition]}`);
  const field = { amount: "Amount of an invoice", shipper: "Sender on a shipping document", expiryDate: "Last day of a letter of credit", quantity: "Quantity on an inspection certificate" };
  for (const [name, entry] of entries("GF-M13", "single-fields")) assert.equal(name, `${field[entry.field]}, ${picture[entry.condition]}`);
  // GF-M32: the later rounds, and the sale price beside the yearly sales, both recorded in millionths.
  const rounds = { "0,0": "No later rounds", "200000,250000": "Two rounds as planned", "300000,350000": "Two larger rounds", "200000,1000000": "Not possible: second round takes everything" };
  for (const [name, { value }] of entries("GF-M32", "worth-by-new-shares")) assert.equal(name, rounds[value.map(written).join()]);
  for (const [name, { value }] of entries("GF-M32", "worth-by-sale-price")) assert.equal(name, `${{ 8: "Eight", 10: "Ten", 12: "Twelve" }[Number(written(value)) / 1e6]} times the yearly sales`);
  // GF-M57: five made-up markets with three windows each.
  for (const id of ["result-by-window", "mistaken-pairs"]) for (const [name, { seed, fold }] of entries("GF-M57", id)) {
    assert.equal(name, `Market ${Number(written(seed)) - 16900}, ${["first", "second", "third"][Number(written(fold))]} window`);
  }
  // GF-M51: the settings of each rule, and the best one was taken.
  const says = {
    moving_average_crossover: (fast, slow) => `Average of ${fast} days above average of ${slow} days`,
    time_series_momentum: (_fast, slow) => `Price higher than ${slow} days before`,
    channel_breakout: (_fast, slow) => `New highest or lowest price in ${slow} days`,
  };
  const rules = viewOf("GF-M51", "rules-tried");
  for (const [name, { parameters }] of entries("GF-M51", "rules-tried")) assert.equal(name, says[parameters.rule](written(parameters.fastBars), written(parameters.slowBars)));
  const best = rules.rows.reduce((top, row) => isAbove(row.values[0], top.values[0]) ? row : top);
  assert.deepEqual(entryOf(rules, best).parameters, rootOf(rules, "final").selection.chosen);
  // GF-M12: the strictest setting was taken, which allows no difference between two photos.
  const settings = viewOf("GF-M12", "how-alike-is-alike");
  const { chosenThreshold } = rootOf(settings, "result").selection;
  assert.ok(settings.rows.every((row, at) => at === 0 ? row.order === written(chosenThreshold) : isAbove(row.order, written(chosenThreshold))));
  // GF-M15: no owner picture was called complete by mistake.
  assert.deepEqual(viewOf("GF-M15", "ownership-picture").rows.map((row) => row.order).filter((key) => key.startsWith("complete|")), ["complete|trulyComplete=True"]);
  // GF-M20: the difference shrinks with more steps and keeps the limit that was set before the test.
  const formula = viewOf("GF-M20", "error-by-steps");
  formula.rows.forEach((row, at) => {
    assert.ok(isAbove(valueOf(formula, row, "limit"), valueOf(formula, row, "difference")), row.order);
    if (at > 0) assert.ok(isAbove(valueOf(formula, formula.rows[at - 1], "difference"), valueOf(formula, row, "difference")), row.order);
  });
  // GF-M37: the largest gain missed is the larger of the two gaps to the best possible split.
  const gains = viewOf("GF-M37", "gain-by-split");
  const possible = gains.rows.filter((row) => cellOf(gains, row, "possible") === "feasible");
  const top = gains.series.map((_item, at) => possible.reduce((high, row) => isAbove(row.values[at], high) ? row.values[at] : high, possible[0].values[at]));
  for (const row of viewOf("GF-M37", "largest-regret").rows) {
    const split = possible.find((item) => item.order === row.order);
    assert.equal(row.name.startsWith("Not possible: "), split === undefined, row.name);
    if (split === undefined) assert.equal(row.values[0], null, row.name);
    else assert.ok(Math.max(...split.values.map((value, at) => drawnNumber(top[at]) - drawnNumber(value))) === drawnNumber(row.values[0]), row.name);
  }
  // GF-M44: what is switched off, what does not run yet and which loan is left.
  const wind = viewOf("GF-M44", "short-cases");
  for (const row of wind.rows.filter((item) => item.values[0] !== null)) {
    const { generation: [first] } = entryOf(wind, row).observed;
    const [made, most] = [first.generationMwh, first.physicalEnvelopeMwh].map(written);
    assert.equal(isAbove(most, made), /, (a part|all) switched off$/.test(row.name), row.name);
    assert.equal(isAbove(made, "0"), !/(^Not started|start one month late|all switched off)/i.test(row.name), row.name);
    assert.equal(isAbove(cellOf(wind, row, "loan"), "0"), row.name.startsWith("Stopped: "), row.name);
  }
  // GF-M75: the portfolios without a cost are the ones that the model stopped, although a solution existed.
  const costs = viewOf("GF-M75", "cost-by-portfolio");
  const stopped = costs.rows.filter((row) => row.name.endsWith(", stopped: limits not kept"));
  assert.deepEqual(costs.rows.filter((row) => row.values.includes(null)), stopped);
  costs.rows.forEach((row, at) => assert.match(row.name, new RegExp(`^Portfolio ${at + 1}(,|$)`)));
  // GF-M85 and GF-M86: the reason in a name is the recorded reason.
  const left = { dust_below_threshold: "Too small to count", unfinalized: "Too new to be final", orphaned_reorg: "Taken back by the network", outside_block_range: "Outside the chosen period" };
  for (const [name, { reason }] of entries("GF-M85", "transfers-left-out")) assert.equal(name, left[reason]);
  const labels = viewOf("GF-M85", "age-of-the-labels");
  for (const row of labels.rows) {
    const age = valueOf(labels, row, "age");
    if (isAbove(age, labels.levels[0].value) || isAbove("0", age)) assert.match(cellOf(labels, row, "used"), /^excluded_/, row.name);
  }
  const place = { eligible: null, excluded_thin_depth: "too little on offer", excluded_stale_quote: "price too old", excluded_outlier: "price far from the others" };
  for (const [name, { decision }] of entries("GF-M86", "price-by-trading-place")) if (place[decision] !== null) assert.ok(name.endsWith(` place, ${place[decision]}`), name);
  const offers = viewOf("GF-M86", "money-on-offer");
  assert.deepEqual(offers.rows.filter((row) => row.values[0] !== null && isAbove(offers.levels[0].value, row.values[0])).map((row) => row.name), ["Fourth place, too little on offer"]);
  // GF-M87: a better level never adds points and a worse one never takes any away.
  const points = viewOf("GF-M87", "one-level-better-or-worse");
  for (const row of points.rows) {
    const [better, worse] = [valueOf(points, row, "better"), valueOf(points, row, "worse")];
    assert.ok((better === null || !isAbove(better, points.levels[0].value)) && !isAbove(points.levels[0].value, worse), row.name);
  }
});

test("a count that a sentence says in words is the count of its rows, of its series or of the things in the record", () => {
  const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const plural = (noun) => noun.replace(/([^aeiou])y$/, "$1ie").replace(/([^s])$/, "$1s");
  // The number stands in front of what the rows are: "seven made-up loans" over rows that are loans.
  let compared = 0;
  const wrong = (view) => {
    const noun = plural(view.order.label.split(" of ")[0].split(" ").at(-1).toLowerCase());
    const counts = [view.title, view.shows, view.test.name].flatMap((text) => [...text.matchAll(new RegExp(`\\b(${NUMBERS.join("|")})( [\\w-]+){0,3}? ${noun}\\b`, "gi"))]);
    compared += counts.length;
    return counts.filter(([, number]) => NUMBERS.indexOf(number.toLowerCase()) !== view.rows.length).map(([said]) => said);
  };
  for (const { view, where } of everyView) assert.deepEqual(wrong(view), [], where);
  assert.ok(compared > 25, `${compared} counts compared`);
  const loans = viewOf("GF-M84", "how-much-counts");
  assert.deepEqual(wrong({ ...loans, rows: loans.rows.slice(1) }), ["seven made-up loans"], "a row that is gone is found");
  // The other counts, each with what it counts.
  const rows = (view) => view.rows.length;
  const series = (view) => view.series.length;
  const kinds = (texts, at) => new Set(texts.map((text) => text.split(", ").at(at))).size;
  const only = (values) => { assert.equal(new Set(values).size, 1); return Number(values[0]); };
  for (const [model, id, said, count] of [
    ["GF-M06", "predicted-and-observed-by-group", "three sets of loans", (view) => view.rows.filter((row) => row.order !== "train (in-sample)").length],
    ["GF-M08", "money-error-by-group", "three years", (view) => Number(written(rootOf(view, "protocol").horizonMonths)) / 12],
    ["GF-M09", "parts-of-the-score", "two other suppliers", (view) => rootOf(view, "review").checks.find((check) => check.matches === false).expected.flat().length],
    ["GF-M13", "single-fields", "three picture qualities", (view) => kinds(view.rows.map((row) => row.name), -1)],
    ["GF-M16", "days-and-limit", "two places", (view) => only(view.rows.filter((row) => row.values[0] !== null)
      .map((row) => entryOf(view, row).observed.trace.filter((step) => step.countedDays !== undefined).length))],
    ["GF-M19", "cash-before-payout", "three assets", (view) => standsAt(rootOf(view, "reference"), view.lists[0].place.replace(/observed\.\w+$/, "input.assets")).length],
    ["GF-M30", "money-raised", "three prices", rows],
    ["GF-M39", "first-shortage", "three made-up plans", series],
    ["GF-M34", "shares-before-and-after", "two investors", (view) => view.rows.filter((row) => row.name.endsWith(" investor")).length],
    ["GF-M45", "money-by-month", "three made-up homes", (view) => rootOf(view, "reference").cases[0].input.phases.reduce((sum, { units }) => sum + Number(written(units)), 0)],
    ["GF-M51", "contract-change", "five made-up price paths", rows],
    ["GF-M51", "contract-change", "three different days", series],
    ["GF-M53", "signals-and-all-days", "six days", (view) => only(view.rows.map((row) => written(entryOf(view, row).sensitivity.breakEven[0].outcomeHorizonBars)))],
    ["GF-M57", "shares-that-disappear", "six shares", (view) => only(view.rows.map((row) => entryOf(view, row).input.assets.length))],
    ["GF-M60", "value-by-date", "three of the made-up paths", series],
    ["GF-M62", "money-after-the-round-trip", "three currencies", (view) => entryOf(view, view.rows[0]).cycles[0].observed.legs.length],
    ["GF-M70", "return-by-month", "three made-up months", rows],
    ["GF-M70", "return-by-month", "three ways", series],
    ["GF-M70", "return-by-case", "three ways", series],
    ["GF-M73", "shares-bought", "ten wanted shares", (view) => only(rootOf(view, "paper").rows.filter((row) => row.completionStatus === "complete").map((row) => written(row.filledShares)))],
    ["GF-M73", "shares-bought", "three ways", (view) => kinds(view.series.map((item) => item.label), 0)],
    ["GF-M73", "cost-by-market", "three ways", (view) => kinds(view.series.map((item) => item.label), 0)],
    ["GF-M75", "three-ways", "Three ways", rows],
    ["GF-M75", "three-ways-in-practice", "Three ways", rows],
    ["GF-M77", "review-of-the-memo", "four made-up memos", (view) => rootOf(view, "review").cases.length],
    ["GF-M79", "normal-and-crisis", "three results", (view) => view.columns.length],
    ["GF-M80", "review-that-failed", "four made-up yearly reports", (view) => rootOf(view, "second").cases.length],
    ["GF-M89", "known-moves-found-again", "eleven made-up option prices", rows],
    ["GF-M91", "parts-of-the-price", "three made-up groups", series],
  ]) {
    const view = viewOf(model, id);
    assert.ok([view.title, view.shows, view.doesNotShow, view.test.name].some((text) => text.includes(said)), `${model} ${id} says "${said}"`);
    assert.equal(count(view), NUMBERS.indexOf(said.split(" ")[0].toLowerCase()), `${model} ${id}: ${said}`);
  }
});

/* ---------- nothing is left out in silence ---------- */

const RESULTS = "platform/evaluation/results";
const studyEntries = readdirSync(new URL(`${RESULTS}/`, repository));
/** The recorded files of a study: every one in its folder, or the study itself when it is one file. */
const filesOf = (entry) => entry.endsWith(".json") ? [`${RESULTS}/${entry}`] : readdirSync(new URL(`${RESULTS}/${entry}/`, repository), { recursive: true })
  .filter((name) => name.endsWith(".json")).sort().map((name) => `${RESULTS}/${entry}/${name}`);
const NOT_PASSED = /^(development_)?(failed|inconclusive|incomplete)$/;
const outcomes = new Map();
/** Whether a recorded run has another outcome than passed, wherever its study keeps the word. */
function didNotPass(path) {
  if (!outcomes.has(path)) {
    const root = JSON.parse(read(path)) ?? {};
    const words = [root.status, root.decision?.status, root.contract?.states?.computation, root.syntheticOutcome, root.numericalStatus, root.mechanicalStatus];
    outcomes.set(path, words.some((word) => NOT_PASSED.test(word)));
  }
  return outcomes.get(path);
}
const pathOf = (view, id) => view.sources.find((file) => file.id === id).path;
/** The runs of the study behind a passed test that did not pass, without those that the view names. */
function silentAbout(view) {
  if (view.test.outcome !== "passed" || !pathOf(view, view.test.source).startsWith(`${RESULTS}/`)) return [];
  const named = view.test.because.map(({ source }) => pathOf(view, source));
  // GF-M57 keeps its failed run twice: the file that the run wrote, and a short record that names this file.
  const behind = named.map((path) => JSON.parse(read(path)).sourceAttempt?.path);
  const [entry] = pathOf(view, view.test.source).slice(RESULTS.length + 1).split("/");
  return filesOf(entry).filter((path) => didNotPass(path) && ![...named, ...behind].includes(path));
}

test("a run that did not pass is drawn, or named beside the test of the same study that passed", () => {
  for (const { view, where } of everyView) assert.deepEqual(silentAbout(view), [], where);
  const naming = everyView.filter(({ view }) => view.test.outcome === "passed" && view.test.because.some(({ text }) => NOT_PASSED.test(text)));
  assert.deepEqual([...new Set(naming.map(({ model }) => model))], ["GF-M01", "GF-M50", "GF-M54", "GF-M57", "GF-M67", "GF-M68"]);
  for (const { view, where } of naming) assert.ok(silentAbout({ ...view, test: { ...view.test, because: [] } }).length > 0, `${where}: silence is found`);
  // The register names the studies of each model. One that did not pass stands in a view of its own, and a run that did not pass is at least named.
  const drawn = (model) => everyView.filter((item) => item.model === model && NOT_PASSED.test(item.view.test.outcome)).map(({ view }) => pathOf(view, view.test.source));
  const named = (model) => everyView.filter((item) => item.model === model)
    .flatMap(({ view }) => view.test.because.filter(({ text }) => NOT_PASSED.test(text)).map(({ source }) => pathOf(view, source)));
  let studies = 0;
  for (const { experimentId, registeredStudies } of JSON.parse(read(REGISTER_PATH)).models) for (const { studyId, outcome } of registeredStudies) {
    if (outcome && NOT_PASSED.test(outcome.recordedStatus)) assert.ok(drawn(experimentId).some((path) => path.endsWith(`/${studyId}/${outcome.attempt}`)), `${experimentId} ${studyId}`);
    const entries = studyEntries.map((entry) => [entry, entry.replace(/\.json$/, "")]).filter(([, name]) => studyId.startsWith(name) || name.startsWith(studyId));
    const files = entries.flatMap(([entry]) => filesOf(entry));
    if (!files.some(didNotPass)) continue;
    studies += 1;
    assert.ok(drawn(experimentId).some((path) => files.includes(path)) || named(experimentId).some((path) => files.includes(path)), `${experimentId} hides ${studyId}`);
  }
  assert.ok(studies >= 20, `${studies} studies with a run that did not pass`);
});

test("where the views of a model pick entries out of a recorded list, a sentence says so for the entries that no view shows", () => {
  /** The lists that some view of a model picks entries from, each with the recorded entries that no view shows. */
  const hidden = ({ views }) => {
    const shown = new Map();
    const note = (path, place, at) => { const key = `${path}:${place}`; shown.set(key, (shown.get(key) ?? new Set()).add(String(at))); };
    for (const view of views) view.lists.forEach((list, index) => {
      const path = pathOf(view, list.source);
      // An entry is picked by a number inside the place of a list, or by a row.
      for (const part of list.place.matchAll(PART)) if (part[2] !== undefined) note(path, list.place.slice(0, part.index), part[2]);
      for (const { at } of view.rows) if (typeof at[index] === "number") note(path, list.place, at[index]);
    });
    return [...shown].map(([key, kept]) => {
      const cut = key.indexOf(":");
      const place = key.slice(cut + 1);
      return { place, left: Object.entries(standsAt(record(key.slice(0, cut)).root, place)).filter(([at]) => !kept.has(at)).map(([, entry]) => entry) };
    }).filter(({ left }) => left.length > 0);
  };
  const told = [
    ["GF-M04", "observations", "For the first tested month, "],
    ["GF-M04", "observations[0].generatedFullCurvesBp.conditionalJoint", "the first different curves of the many that the model generated"],
    ["GF-M16", "rows", "only the first of two versions of the model"],
    ["GF-M39", "cases[2].observed.firstFundingGapDateDistribution.outcomes", "only the futures in which money is missing"],
    ["GF-M49", "units", "For the first recorded forecast of the test"],
    ["GF-M54", "replays", "the model was given for each market"],
    ["GF-M66", "deterministic.observed.signalByDelay[0].samples", "only the times of the first block, without delay"],
    ["GF-M68", "collections.prices", "only the prices of the made-up share with the name A"],
    ["GF-M68", "periods", "only the ranking dates that were held back"],
    ["GF-M70", "cases", "only one of the three cases with the same numbers"],
    ["GF-M77", "cases[1].observed.groundingPayload.facts", "only the amounts of money"],
    ["GF-M78", "cases[0].observed.groundingPayload.facts", "whether the shares of all investors add up to the whole fund"],
    ["GF-M79", "cases[0].observed.scenarioPayload.facts", "only the reasons and the part without a reason"],
    ["GF-M79", "cases[1].observed.scenarioPayload.facts", "only the reasons and the part without a reason"],
    ["GF-M80", "cases[1].observed.financialsPayload.facts", "two figures that were corrected later"],
    ["GF-M83", "cases", "one of many further cases in the record"],
    ["GF-M83", "cases[0].observed.segments", "It does not show the business customers"],
    ["GF-M85", "cases", "only the cases with the same token and the refused ones"],
    ["GF-M88", "cases[1].observed.samplePaths", "at each step of one simulated path without randomness"],
  ];
  const found = all.flatMap((charts) => hidden(charts).map(({ place }) => `${charts.model} ${place}`)).sort();
  assert.deepEqual(found, told.map(([model, place]) => `${model} ${place}`));
  for (const [model, place, said] of told) {
    const texts = all.find((charts) => charts.model === model).views.flatMap((view) => [view.title, view.shows, view.doesNotShow, ...view.lists.map(listText)]);
    assert.ok(texts.some((text) => text.includes(said)), `${model} ${place} says "${said}"`);
  }
  // What some of these sentences say about the entries that are left out.
  const left = (model, place) => hidden(all.find((charts) => charts.model === model)).find((item) => item.place === place).left;
  const months = viewOf("GF-M70", "return-by-case");
  const same = ({ input, observed }) => JSON.stringify([input, observed]);
  assert.deepEqual(left("GF-M70", "cases").map(same), Array(2).fill(same(entryOf(months, months.rows[0]))));
  const pricesOf = ({ panel, methods }) => JSON.stringify([panel, methods.slowdown.trials.base.input.prices]);
  const drawnPrices = rootOf(viewOf("GF-M54", "input-prices"), "result").replays.filter((_replay, index) => index % 2 === 0).map(pricesOf);
  assert.deepEqual(left("GF-M54", "replays").map(pricesOf), drawnPrices, "the second test part of each market has the same prices");
  assert.ok(left("GF-M83", "cases").every((item) => item.id.startsWith("seeded-")));
  for (const item of rootOf(viewOf("GF-M83", "accounts-still-open"), "reference").cases) for (const segment of item.observed.segments?.slice(1) ?? []) {
    assert.equal(written(segment.accounts.inCohort), "0", `${item.id}: only private customers have accounts`);
  }
  assert.deepEqual(left("GF-M85", "cases").map((item) => item.id), ["bitcoin-bech32"]);
  // Without its view by case, a model hides the cases that no other view draws.
  const plans = all.find(({ model }) => model === "GF-M31");
  assert.deepEqual(hidden({ views: plans.views.filter(({ id }) => id !== "second-month-by-case") }).map(({ place, left: cases }) => [place, cases.map((item) => item.id)]), [
    ["cases", ["raised-threshold", "stale-source-blocked", "debt-policy-unsupported"]],
  ]);
});

test("the sentences and names beside the tested cases agree with the records", () => {
  const rowOf = (view, order) => view.rows.find((row) => row.order === order);
  const names = (view, wanted) => view.rows.filter(wanted).map((row) => row.name);
  // GF-M01: the older version missed the limit for unemployment only, first in the test and then in the practice run before the second test.
  const older = ["older-version-first-test", "older-version-second-test"].map((id) => viewOf("GF-M01", id));
  assert.deepEqual(older.map((view) => names(view, (row) => isAbove(row.values[0], view.levels[0].value))), [["Unemployment"], []]);
  const practice = Object.entries(rootOf(older[1], "practice").targets).filter(([, { metrics }]) => isAbove(written(metrics.overall.relativeMae), older[1].levels[0].value));
  assert.deepEqual(practice.map(([target]) => target), ["unemployment"]);
  for (const { test: { note } } of older) assert.match(note, /for unemployment the average error was larger/);
  // GF-M02: the sentence compares the two methods of the recorded difference.
  const ways = viewOf("GF-M02", "forecast-error");
  for (const way of /\["crps-(\w+)-minus-(\w+)"\]$/.exec(ways.test.because[0].place).slice(1)) {
    assert.ok(ways.test.note.includes(rowOf(ways, `${way}Joint`).name.replace("Draw", "drawing")), way);
  }
  // GF-M06: in every set that the model had not seen, more loans defaulted than predicted, and most of all in the later ones.
  const groups = viewOf("GF-M06", "predicted-and-observed-by-group");
  const gap = (row) => drawnNumber(valueOf(groups, row, "observed")) - drawnNumber(valueOf(groups, row, "predicted"));
  const [learned, later, lenders, both] = groups.rows.map(gap);
  assert.ok(Math.abs(learned) < 1e-9 && lenders > 0.02 && later > lenders && both > later);
  assert.match(groups.doesNotShow, /too few defaults in every set of loans that it had not seen/);
  // GF-M07: both methods were tried on the same companies.
  const flags = viewOf("GF-M07", "warnings-right-and-wrong");
  const [model, simple] = flags.rows;
  for (const pair of [["found", "missed"], ["false", "clear"]]) assert.ok(sameTotal(...[model, simple].map((row) => pair.map((id) => valueOf(flags, row, id)))), String(pair));
  // GF-M09: the parts add up to the new score, and one check failed: the one that the sentence is about.
  const score = viewOf("GF-M09", "parts-of-the-score");
  assert.ok(sameTotal(column(score, "part").filter((part) => part !== null), [score.levels[0].value]));
  assert.deepEqual(rootOf(score, "review").checks.filter((check) => check.matches === false).map((check) => [check.id, check.observed]), [["name-baseline", []]]);
  // GF-M14: every payment has an answer, and some payments did worse than on the direct route.
  const answers = viewOf("GF-M14", "payments-with-a-route");
  assert.ok(sameTotal(column(answers, "payments"), [written(rootOf(answers, "result").holdout.payments)]));
  const [away, worse] = column(viewOf("GF-M14", "worse-than-direct"), "payments");
  assert.ok(isAbove(away, worse) && isAbove(worse, "0"));
  // GF-M20: the allowed differences were set before the test.
  const steps = viewOf("GF-M20", "error-by-steps");
  assert.deepEqual([rootOf(steps, "convergence").protocol.declaredBeforeExecution, /set before the test/.test(steps.shows)], [true, true]);
  // GF-M29: no view draws the small cases of the second record, and the view says that there are some.
  const sales = viewOf("GF-M29", "three-sales");
  assert.ok(rootOf(sales, "replay").cases.length > 0 && sales.doesNotShow.includes("the other small cases that the same record checks"));
  // GF-M31: the plan in which more customers leave sells and earns less, and still ends with more cash.
  const plans = viewOf("GF-M31", "second-month-by-case");
  const [planned, churn] = ["reference-cohorts-hire-equity", "higher-churn"].map((id) => rowOf(plans, id));
  for (const [id, more, less] of [["sales", planned, churn], ["profit", planned, churn], ["cash", churn, planned]]) assert.ok(isAbove(valueOf(plans, more, id), valueOf(plans, less, id)), id);
  // GF-M34: the two investors held early contracts, which counted for nothing before.
  const owners = viewOf("GF-M34", "ownership-before-and-after");
  assert.deepEqual(owners.rows.filter((row) => row.name.endsWith(" investor")).map((row) => valueOf(owners, row, "before")), ["0/1", "0/1"]);
  // GF-M35: no recorded change of the split is left out.
  const prices = viewOf("GF-M35", "price-of-change-by-case");
  for (const row of prices.rows) assert.equal(row.values.filter((value) => value !== null).length, entryOf(prices, row).observed.breakpoints?.length ?? 0, row.name);
  // GF-M38: a day is recorded only where the cash fell below the warning level.
  const cash = viewOf("GF-M38", "first-month-by-case");
  for (const row of cash.rows) assert.equal(cellOf(cash, row, "day") !== null, entryOf(cash, row).observedTypeScript.projection.thresholdCrossing.status === "observed", row.name);
  // GF-M42: in a year in which the rule of the loan was broken, the owners got nothing. What they paid in at the start is the same in every case.
  const loan = viewOf("GF-M42", "owner-payments-by-case");
  for (const year of ["first", "second"]) {
    const broken = loan.rows.filter((row) => cellOf(loan, row, `rule-${year}`) === "breach");
    assert.ok(broken.length > 0 && broken.every((row) => valueOf(loan, row, year) === "0"), year);
  }
  assert.equal(new Set(loan.rows.filter((row) => !row.values.includes(null)).map((row) => written(entryOf(loan, row).observed.sponsorCashFlows[0].amountMinor))).size, 1);
  // GF-M50: the money did not add up in one practice run, and the other one that failed missed another rule.
  const deals = viewOf("GF-M50", "loss-by-place");
  const missed = ["practiceThree", "practiceFour"].map((id) => Object.entries(rootOf(deals, id).decision.criteria).filter(([, state]) => state === "failed").map(([rule]) => rule));
  assert.deepEqual(missed, [["conservation", "stress-exercised"], ["stress-exercised"]]);
  // GF-M51: the first run had chosen another rule than the final run.
  const markets = viewOf("GF-M51", "difference-by-market");
  const [chosenFirst, chosenLast] = [rootOf(markets, "first"), rootOf(viewOf("GF-M51", "rules-tried"), "final")].map((root) => root.selection.chosen.rule);
  assert.deepEqual([markets.shows.includes("another trend rule than the final run"), chosenFirst !== chosenLast], [true, true]);
  // GF-M54: the numbers of the repeat differ in their last digits only.
  const { differences } = rootOf(viewOf("GF-M54", "warnings-by-method"), "repeat");
  assert.ok(differences.length > 0 && differences.every(({ actual, archived }) => Math.abs(drawnNumber(written(actual)) - drawnNumber(written(archived))) < 1e-15));
  // GF-M62: the answer of the model stands beside every trade, and the refused trade is the one with the old price.
  const trades = viewOf("GF-M62", "money-after-the-round-trip");
  assert.deepEqual(names(trades, (row) => cellOf(trades, row, "answer") === "rejected_stale_quote"), names(trades, (row) => row.name.startsWith("Trade refused: ")));
  for (const row of trades.rows.filter((item) => !item.values.includes(null))) assert.equal(cellOf(trades, row, "answer") === "no_opportunity", !isAbove(cellOf(trades, row, "gain"), "0"), row.name);
  // GF-M67: in the practice run the lead of the model reaches from below zero to above zero.
  const [low, high] = viewOf("GF-M67", "average-by-method").test.because.slice(-2).map(({ text }) => text);
  assert.ok(isAbove("0", low) && isAbove(high, "0"));
  // GF-M75: the averages count the portfolios that have a cost, which are the ones with an answer.
  const books = viewOf("GF-M75", "cost-by-portfolio").rows.filter((row) => !row.values.includes(null)).length;
  assert.deepEqual(new Set(column(viewOf("GF-M75", "three-ways"), "books")), new Set([String(books)]));
  // GF-M83: the first group of customers is private, the second one never has enough changes for an estimate, and the date is about half a year away.
  const savers = viewOf("GF-M83", "passed-on-by-case");
  for (const row of savers.rows.filter((item) => cellOf(savers, item, "state") !== null)) {
    const [own, business] = entryOf(savers, row).observed.segments;
    assert.deepEqual([own.segment, business.segment, business.pricingBeta.reason, written(own.retention.atHorizons[1].day)], ["retail", "sme", "fewer_than_three_rate_changes", "180"], row.name);
  }
  // GF-M90: an investment is called rejected exactly where the record says so.
  const funds = viewOf("GF-M90", "money-by-case");
  for (const row of funds.rows) {
    const accepted = cellOf(funds, row, "accepted");
    assert.equal(accepted === null ? null : accepted === "true", /^Investment rejected: /.test(row.name) ? false : /accepted|kept for a payment/.test(row.name) ? true : null, row.name);
  }
});

test("what the records hold against a model stands in a view, and its sentence follows from the numbers", () => {
  const names = (view, wanted) => view.rows.filter(wanted).map((row) => row.name);
  const sha = (view, id) => record(pathOf(view, id)).sha256;
  // GF-M01: the share inside the range follows from the table of all estimates, and no number reaches the share that the range was made for.
  const [held, estimates] = ["range-held", "all-estimates"].map((id) => viewOf("GF-M01", id));
  for (const row of held.rows) {
    const mine = estimates.rows.filter((item) => cellOf(estimates, item, "number") === row.order);
    const inside = mine.filter((item) => {
      const [low, published, high] = ["lower", "published", "upper"].map((id) => cellOf(estimates, item, id));
      return !isAbove(low, published) && !isAbove(published, high);
    });
    assert.equal(cellOf(held, row, "count"), String(mine.length), row.name);
    assert.equal(compareValues(row.values[0], `${inside.length}/${mine.length}`), 0, row.name);
    assert.ok(isAbove(held.levels[0].value, row.values[0]), row.name);
  }
  // GF-M04, GF-M66: in every row the error of the model is larger than the one of expecting no change, and the note quotes exactly these numbers.
  for (const [model, id, quoted, ...compared] of [["GF-M04", "middle-forecast-error", 1, "model", "unchanged"], ["GF-M66", "error-by-delay", 2, "signal", "no-change"]]) {
    const view = viewOf(model, id);
    const pairs = view.rows.map((row) => compared.map((series) => valueOf(view, row, series)));
    for (const [mine, unchanged] of pairs) assert.ok(isAbove(mine, unchanged), `${id}: ${mine} and ${unchanged}`);
    assert.deepEqual(view.test.because.slice(quoted).map(({ text }) => text), pairs.flat(), id);
  }
  // GF-M06: these views read one of the recorded groups of loans, and each of them names it.
  const limits = everyView.filter(({ model, view }) => model === "GF-M06" && view.lists.some(({ place }) => place.startsWith("populations.heldOutLenders.")));
  assert.deepEqual(limits.map(({ view }) => view.id), ["predicted-and-observed", "approval-limits", "flag-limits"]);
  for (const { view, where } of limits) assert.match(`${view.shows} ${view.test.name}`, /lenders that the model had not seen|new lenders/, where);
  // GF-M12: both methods judged the same claims, and the one that finds more fraud also sends more honest claims on.
  const claims = viewOf("GF-M12", "claims-right-and-wrong");
  for (const pair of [["found", "missed"], ["false", "clear"]]) assert.ok(sameTotal(...claims.rows.map((row) => pair.map((id) => valueOf(claims, row, id)))), String(pair));
  for (const id of ["found", "false"]) assert.ok(isAbove(...claims.rows.map((row) => valueOf(claims, row, id))), id);
  // GF-M13: a way that accepts every field reaches the same counts, and the test that passed says so.
  const fields = viewOf("GF-M13", "fields-read");
  const { counts, baselineCounts } = rootOf(fields, "pages");
  assert.deepEqual(counts, baselineCounts);
  assert.match(outcomeMeans(fields), /gave the same counts in this test/);
  // GF-M03: the faulty inputs of the worked example stand in a table of their own, as many as the record holds.
  const refused = viewOf("GF-M03", "refused-inputs");
  assert.deepEqual(refused.rows.map((row) => [row.order, ...row.cells]), rootOf(refused, "example").refusalCases.map((item) => [item.id, item.errorCode, item.field]));
  // GF-M51: one view holds the markets with trends and the other one those without, and the record counts the same markets in which the rule was better.
  for (const [id, world] of [["difference-by-market", "trend"], ["difference-by-market-without-trend", "null"]]) {
    const view = viewOf("GF-M51", id);
    assert.deepEqual([...new Set(view.rows.map((row) => entryOf(view, row).world))], [world], id);
    assert.equal(names(view, (row) => isAbove(valueOf(view, row, "difference"), "0")).length, Number(written(rootOf(view, "first").holdout[world].marketsStrategyBetter)), id);
  }
  // GF-M52: the bars are the ends of the lines, period by period.
  const settings = viewOf("GF-M52", "chosen-and-fixed-settings");
  assert.equal(rootOf(settings, "windows").sourceAttemptSha256, sha(settings, "result"));
  for (const [id, period] of [["value-first-period", "first period"], ["value-second-period", "second period"]]) {
    const lines = viewOf("GF-M52", id);
    for (const [at, { label, list }] of lines.series.entries()) {
      const bar = settings.rows.find((row) => row.name === `${label}, ${period}`);
      assert.equal(lines.lists[list].place, `windows[${bar.at[0]}].output.dated`, bar.name);
      assert.ok(sameTotal([lines.rows.at(-1).values[at]], ["1", valueOf(settings, bar, "chosen")]), bar.name);
    }
  }
  // GF-M53: both costs belong to the same trades and are the whole difference between the bars. A view of single trades reads the lower cost and says so.
  const costs = viewOf("GF-M53", "result-by-cost");
  assert.equal(rootOf(costs, "regimes").sourceAttemptSha256, sha(costs, "result"));
  for (const row of costs.rows) {
    const sums = row.at.map((at) => rootOf(costs, "regimes").rows[at]);
    assert.deepEqual([sums[1].policy, sums[1].regime], [sums[0].policy, sums[0].regime], row.name);
    for (const [index, id] of ["lower", "higher"].entries()) {
      const paid = Array(Number(cellOf(costs, row, "trades"))).fill(`${written(sums[index].costBpsRoundTrip)}/10000`);
      assert.ok(sameTotal([valueOf(costs, row, "before")], [valueOf(costs, row, id), ...paid]), `${row.name} ${id}`);
    }
  }
  for (const { view, where } of everyView.filter(({ model, view }) => model === "GF-M53" && view.id.startsWith("trades-"))) for (const { place } of view.lists) {
    const [, cost] = /\["(\d+)"\]$/.exec(place);
    const tested = Object.keys(standsAt(rootOf(view, "result"), place.replace(/\["\d+"\]$/, "")));
    assert.ok(tested.length > 1 && tested.every((other) => !isAbove(cost, other)) && view.shows.includes("after the lower of the tested trading costs"), where);
  }
  // GF-M54: a method that trades loses more with the higher costs, and one that never warns pays nothing.
  const replay = viewOf("GF-M54", "paper-result-by-method");
  for (const { name, values: [before, lower, higher] } of replay.rows) {
    assert.deepEqual([isAbove(before, lower), isAbove(lower, higher)], Array(2).fill(name !== "Never warn"), name);
  }
  // GF-M39, GF-M59: a view by plan or by bond holds every one with numbers. The plans that are left out have the input of a drawn one, or a single future that never runs short.
  const cases = (view) => rootOf(view, "reference").cases;
  const drawn = (view) => view.lists.map(({ place }) => Number(/^cases\[(\d+)\]/.exec(place)[1])).sort((a, b) => a - b);
  const bonds = viewOf("GF-M59", "result-by-bond");
  assert.deepEqual(cases(bonds).flatMap(({ observed }, at) => observed.scenarios ? [at] : []), drawn(bonds));
  const plans = viewOf("GF-M39", "first-shortage");
  const others = cases(plans).filter((item, at) => item.observed.firstFundingGapDateDistribution?.outcomes && !drawn(plans).includes(at));
  const inputs = drawn(plans).map((at) => JSON.stringify(cases(plans)[at].input));
  const [single, ...rest] = others.filter(({ input }) => !inputs.includes(JSON.stringify(input))).map(({ observed }) => observed);
  assert.deepEqual([rest.length, written(single.feasibleScenarioCount), single.firstFundingGapDateDistribution.outcomes.map((item) => item.firstFundingGapDate)], [0, "1", ["no_funding_gap"]]);
  // GF-M40: the amounts are the ones before the fees. GF-M44: with a price below zero the running costs are not covered.
  const euro = viewOf("GF-M40", "turned-into-dollars");
  assert.match(standsAt(rootOf(euro, "reference"), euro.lists[0].place.replace(/records$/, "basis")), /before_fund_fees/);
  assert.match(euro.shows, /before the fees of the fund/);
  const farm = viewOf("GF-M44", "energy-by-case");
  assert.deepEqual(names(farm, (row) => cellOf(farm, row, "first-cash") !== null && isAbove("0", cellOf(farm, row, "first-cash"))), ["Stopped: price of electricity below zero"]);
  // GF-M65: the offers are drawn under one of the two assumptions, the sentence names it, and the other one gives another result.
  const offers = viewOf("GF-M65", "offers-by-time");
  assert.ok(offers.lists.every(({ place }) => place.includes(".touch.")) && offers.shows.includes("as soon as the market price reaches it"));
  const quoting = viewOf("GF-M65", "result-by-case");
  assert.ok(quoting.rows.some((row) => row.values[0] !== row.values[1]));
  // GF-M69: the share counts the companies chosen both times among those chosen at least once.
  const screen = viewOf("GF-M69", "chosen-by-case");
  for (const row of screen.rows.filter((item) => cellOf(screen, item, "same") !== null)) {
    const { selected, entering, leaving } = entryOf(screen, row).observed.lookbackSensitivity[0].lowVolatility;
    const both = selected.length - entering.length;
    assert.equal(compareValues(cellOf(screen, row, "same"), `${both}/${selected.length + leaving.length}`), 0, row.name);
    assert.equal(valueOf(screen, row, "calm"), String(both + leaving.length), row.name);
  }
  // GF-M71: "best of several settings" and "one fixed setting" are the sizes of the recorded grids.
  const returns = viewOf("GF-M71", "return-by-case");
  for (const row of returns.rows.filter((item) => / settings?$/.test(item.name))) {
    const sizes = Object.values(entryOf(returns, row).input.hyperparameterGrid).map((list) => list.length);
    assert.equal(sizes.some((size) => size > 1), row.name.endsWith("best of several settings"), row.name);
  }
  // GF-M75: the careful way was behind in the practice run and ahead in the test.
  for (const [id, ahead] of [["three-ways", true], ["three-ways-in-practice", false]]) {
    const ways = viewOf("GF-M75", id);
    const [careful, plain] = ["costAware", "baseline"].map((way) => valueOf(ways, ways.rows.find((row) => row.order === way), "after"));
    assert.deepEqual([isAbove(careful, plain), isAbove(plain, careful)], [ahead, !ahead], id);
  }
  // GF-M82: each change stands under both rules for the savings, and the rules do not give the same result.
  const shocks = viewOf("GF-M82", "change-by-rate-shock");
  for (const row of shocks.rows) {
    const { shockId, ...rules } = standsAt(rootOf(shocks, "reference"), shocks.lists[1].place)[row.at[1]];
    assert.deepEqual([row.order, ...["value", "value-paid-back", "income", "income-paid-back"].map((id) => valueOf(shocks, row, id))],
      [shockId, ...["deltaEveBehaviouralMinor", "deltaEveContractualMinor", "deltaNiiBehaviouralMinor", "deltaNiiContractualMinor"].map((field) => rules[field])], row.name);
  }
  assert.ok(shocks.rows.some((row) => valueOf(shocks, row, "value") !== valueOf(shocks, row, "value-paid-back")));
  // GF-M92: the two views together hold every recorded estimate, and the early year has no range in any of its rows.
  const [counted, early] = ["all-estimates", "early-year-without-range"].map((id) => viewOf("GF-M92", id));
  const { observations, sparseStress } = rootOf(counted, "result");
  assert.deepEqual([counted.rows.length, early.rows.length * early.lists.length], [observations.length, sparseStress.length]);
  assert.ok(sparseStress.every(({ lowerMinor, upperMinor, unavailableReason }) => lowerMinor === null && upperMinor === null && unavailableReason === "insufficient_resolved_cohorts"));
});

/* ---------- the rules ---------- */

test("each rule of a view refuses the fault it is there for", () => {
  const good = made([["1", "5", "2"], ["2", "null", "3"], ["4", "7", "1"]], {
    columns: [{ id: "note", label: "Note", field: "s2", unit: "people" }], levels: [{ id: "limit", label: "Limit", value: "record:limit" }],
  }, ",\"limit\":4");
  assert.deepEqual(viewProblems(good), []);
  const rows = (change) => ({ rows: good.rows.map((row, index) => ({ ...row, ...change(row, index) })) });
  const first = (list, change) => list.map((item, index) => index === 0 ? { ...item, ...change } : item);
  const faults = [
    ["id_shape", { id: "Made up" }],
    ["title_shape", { title: "made-up rows" }],
    ["text_not_one_sentence:shows", { shows: "One sentence. And another." }],
    ["text_not_one_sentence:doesNotShow", { doesNotShow: "No full stop" }],
    ["text_not_one_sentence:missing", { missing: "One sentence. And another." }],
    ["text_not_one_sentence:repeats", { order: { ...good.order, repeats: "two rows stand on one step." } }],
    ["text_not_one_sentence:note", { test: { ...good.test, note: "No full stop" } }],
    ["line_out_of_order:1", rows((_row, index) => ({ order: ["2", "1", "4"][index] }))],
    ["repeats_not_explained", rows((_row, index) => ({ order: ["1", "1", "4"][index] }))],
    ["repeats_explained_without_need", { order: { ...good.order, repeats: "Two rows stand on one step." } }],
    ["order_value:soon", rows((row, index) => index === 2 ? { order: "soon" } : {})],
    ["line_without_order", { order: { ...good.order, kind: "name" } }],
    ["repeats_without_order", { order: { ...good.order, kind: "name", repeats: "Two rows stand on one step." } }],
    ["line_with_one_row", { rows: good.rows.slice(0, 1) }],
    ["order_origin", { order: { ...good.order, field: null } }],
    ["order_origin", { order: { ...good.order, first: 1 } }],
    ["mixed_units:s1", { series: first(good.series, { unit: "people" }) }],
    ["mixed_units:limit", { levels: first(good.levels, { unit: "people" }) }],
    ["unit_unknown:metres", { columns: first(good.columns, { unit: "metres" }) }],
    ["unit_not_used:people", { columns: first(good.columns, { unit: "points" }) }],
    ["unit_shape:points (made up)", { units: first(good.units, { label: "points (made up)" }) }],
    ["column_unit:note", { columns: first(good.columns, { unit: null }) }],
    ["column_unit:note", { columns: first(good.columns, { value: "text" }) }],
    ["axis_unit_missing", { unit: null }],
    ["nothing_drawn_at_first", { series: good.series.map((item) => ({ ...item, opening: false })) }],
    ["missing_not_explained", { missing: null }],
    ["missing_explained_without_need", rows((row) => ({ values: row.values.map((value) => value ?? "0") }))],
    ["input_not_labelled:s1", { series: first(good.series, { role: "input" }) }],
    ["label_shape:Limit (points)", { levels: first(good.levels, { label: "Limit (points)" }) }],
    ["label_repeats:Series 2", { series: first(good.series, { label: "Series 2" }) }],
    ["id_repeats:series:s2", { series: first(good.series, { id: "s2" }) }],
    ["value_form:0:s1", rows((row, index) => index === 0 ? { values: ["five", row.values[1]] } : {})],
    ["value_form:0:s1", rows((row, index) => index === 0 ? { values: ["1/2", row.values[1]] } : {})],
    ["row_shape:0", rows((row, index) => index === 0 ? { values: row.values.slice(1) } : {})],
    ["row_without_source:0", rows((_row, index) => index === 0 ? { at: [null] } : {})],
    ["list_count:0", { rows: good.rows.slice(1) }],
    ["subset_not_named:0", { lists: first(good.lists, { recorded: 9 }) }],
    ["subset_named_without_need:0", { lists: first(good.lists, { subset: "only the first rows." }) }],
    ["subset_shape:0", { lists: first(good.lists, { recorded: 9, subset: "some rows" }) }],
    ["list_longer_than_source:0", { lists: first(good.lists, { recorded: 1 }) }],
    ["list_not_used:1", { lists: [...good.lists, good.lists[0]] }],
    ["list_unknown:s1", { series: first(good.series, { list: 4 }) }],
    ["source_unknown:record", { sources: first(good.sources, { id: "other" }) }],
    ["source_not_used:spare", { sources: [...good.sources, { ...good.sources[0], id: "spare" }] }],
    ["source_path:_models/GF-M31.json", { sources: first(good.sources, { path: "_models/GF-M31.json" }) }],
    ["level_value:limit", { levels: first(good.levels, { value: "four" }) }],
    ["test_note_missing", { test: { ...good.test, recorded: "failed", outcome: "failed" } }],
    ["test_reason_missing", { test: { ...good.test, recorded: "failed", outcome: "failed", note: "The test failed." } }],
    ["test_reason_missing", { test: { ...good.test, note: "An earlier attempt failed." } }],
    ["test_outcome", { test: { ...good.test, recorded: "failed" } }],
    ["test_source", { test: { ...good.test, place: null } }],
    ["made_up_label_missing", { data: { ...good.data, label: "Market data" } }],
    ["origin_not_stated_label", { data: { label: MADE_UP_DATA, stated: null } }],
    ["origin_stated_label", { data: { ...good.data, label: ORIGIN_NOT_STATED } }],
    ["period_calendar", { periods: { by: "year" } }],
    ["period_column:phase", { periods: { by: "column", column: "phase" } }],
    ["period_rows", { periods: { by: "rows", rows: 0 } }],
    ["table_with_axis_unit", { form: "table" }],
    ["table_holds_columns_only", { form: "table", unit: null }],
    ["no_rows", { rows: [] }],
    [`too_many_rows:${MOST_ROWS + 1}`, { rows: Array.from({ length: MOST_ROWS + 1 }, () => good.rows[0]) }],
  ];
  for (const [problem, change] of faults) assert.ok(viewProblems({ ...good, ...change }).includes(problem), `${problem} in ${viewProblems({ ...good, ...change })}`);
  // Text cells and names that a spreadsheet would run as a formula.
  const named = made([["a", "5"], ["b", "6"]], { form: "bars", kind: "name", names: { a: "First", b: "Second" } });
  assert.deepEqual(viewProblems(named), []);
  assert.ok(viewProblems({ ...named, rows: [{ ...named.rows[0], name: "=1+1" }, named.rows[1]] }).includes("text_starts_like_a_formula:=1+1"));
  assert.ok(viewProblems({ ...named, rows: named.rows.map((row) => ({ ...row, name: "Same" })) }).includes("name_repeats:Same"));
  // A rule that is added without a control here is found: the codes are read from the file that holds the rules.
  const text = read("platform/apps/web/src/lib/site/model-chart.ts");
  const [, rules] = /export function viewProblems([\s\S]+?)\n}\n/.exec(text);
  const codes = [...rules.matchAll(/(?:["`]|form\})(_?[a-z]+(?:_[a-z]+)+)["`:]/g)].map(([, code]) => code);
  assert.ok(codes.length > 50, `${codes.length} codes`);
  const controls = [...faults.map(([problem]) => problem.split(":")[0]), "text_starts_like_a_formula", "name_repeats"];
  assert.deepEqual(codes.filter((code) => !controls.some((control) => control.endsWith(code))), []);
});

test("every model of the catalogue has charts or one sentence that says why it has none, and never both", () => {
  const { models } = JSON.parse(read(REGISTER_PATH));
  assert.deepEqual(CHART_MODELS.filter((id) => !models.some((row) => row.experimentId === id)), []);
  for (const { experimentId } of models) {
    const reason = noChartReason(experimentId);
    assert.equal(CHART_MODELS.includes(experimentId), reason === null, experimentId);
    if (reason !== null) assert.match(reason, /^No chart: [^.\d]+\.$/, experimentId);
  }
  // Only this model has neither a registered study nor a study with fixed cases.
  const without = models.filter((row) => !CHART_MODELS.includes(row.experimentId));
  assert.deepEqual(without.map((row) => row.experimentId), ["GF-M76"]);
  assert.deepEqual([without[0].registeredStudies, without[0].referenceStudies], [[], []]);
  for (const id of ["GF-M31", "GF-M99", "constructor"]) assert.equal(noChartReason(id), null, id);
});

test("the loader gives one model at a time, null for a model without charts, and names the model and the reason of a fault", async () => {
  assert.equal(await loadModelCharts("GF-M76"), null);
  assert.equal(await loadModelCharts("constructor"), null);
  const text = readChart("gf-m31.json");
  const fault = (change, model = "GF-M31") => { const raw = JSON.parse(text); change(raw); return refusal(() => parseModelCharts(raw, model)); };
  assert.equal(fault(() => {}), null);
  assert.match(fault((raw) => { raw.views[0].rating = 5; }), /^model_charts_shape:GF-M31:views\.0:Unrecognized key: "rating"$/);
  assert.match(fault((raw) => { delete raw.views[0].test; }), /^model_charts_shape:GF-M31:views\.0\.test:/);
  assert.match(fault((raw) => { raw.views[0].rows[0].values[0] = 12; }), /^model_charts_shape:GF-M31:views\.0\.rows\.0\.values\.0:/);
  assert.match(fault((raw) => { raw.views[0].sources[0].sha256 = "none"; }), /^model_charts_shape:GF-M31:views\.0\.sources\.0\.sha256:/);
  assert.match(fault((raw) => { raw.schema = "gefi.web.model-charts.v2"; }), /^model_charts_shape:GF-M31:schema:/);
  assert.equal(fault(() => {}, "GF-M33"), "model_charts_other_model:GF-M33:GF-M31");
  assert.equal(fault((raw) => { raw.views[1].id = raw.views[0].id; }), "model_charts_view_repeats:GF-M31:cash-by-plan");
  assert.equal(fault((raw) => { raw.views[0].rows.reverse(); }), "model_charts_rule:GF-M31:cash-by-plan:line_out_of_order:1");
});

test("the drawing rules load no file, and the loader imports each model on its own", () => {
  const rules = read("platform/apps/web/src/lib/site/model-chart.ts");
  assert.deepEqual(rules.match(/^import .*$/gm), ["import type { EvidenceOutcome } from \"@gefi/schemas\";"]);
  const loader = read(`${CHARTS_FOLDER}/index.ts`);
  assert.deepEqual([...loader.matchAll(/import\("\.\/(gf-m\d{2}\.json)"\)/g)].map(([, name]) => name), files);
  assert.doesNotMatch(loader, /^import .*\.json/m);
  assert.doesNotMatch(rules + loader, /node:|readFileSync|process\.|import\(`/);
});

/* ---------- the build script ---------- */

test("the build script refuses a source that is missing, not cleared, of another model or not used", () => {
  const rows = [["1", "5"], ["2", "6"]];
  const build = (text, model, view) => {
    const files = text === null ? {} : { [RECORD]: text, "platform/evaluation/results/gfm31-spare.json": text };
    return refusal(() => buildModelCharts(reader(files), define({ ...viewDefinition(rows), ...view }, model)));
  };
  const text = recordText(rows);
  assert.equal(build(text), null);
  assert.equal(build(null), `model_charts:GF-M31:source_missing:${RECORD}`);
  for (const owner of ["ECB", "USDA", "NOAA"]) assert.equal(build(recordText(rows, `,"source":"${owner} data"`)), `model_charts:GF-M31:source_not_cleared:${RECORD}`);
  const other = { files: { record: { path: RECORD, names: "experimentId" } } };
  assert.equal(build(recordText(rows, ",\"experimentId\":\"GF-M31-CASH\""), other), null);
  assert.equal(build(recordText(rows, ",\"experimentId\":\"GF-M33\""), other), `model_charts:GF-M31:source_of_another_model:${RECORD}`);
  assert.equal(build(text, other), `model_charts:GF-M31:source_of_another_model:${RECORD}`);
  const spare = { record: { path: RECORD }, spare: { path: "platform/evaluation/results/gfm31-spare.json" } };
  assert.equal(build(text, { files: spare }), "model_charts:GF-M31:file_not_used:spare");
  assert.equal(build(text, {}, { lists: [{ rows: "other:rows", order: "at" }] }), "model_charts:GF-M31:file_not_named:other");
  const { models: { "GF-M31": model }, ...rest } = define(viewDefinition(rows));
  assert.equal(refusal(() => buildModelCharts(reader({ [RECORD]: text }), { ...rest, models: { "GF-M99": model } })), "model_charts:GF-M99:model_not_in_register");
});

test("the build script refuses a wrong place, a wrong field and values that do not belong together", () => {
  const rows = [["1", "5", "1"], ["2", "6", "2"], ["3", "7", "3"]];
  const seen = [];
  const build = (view, text = recordText(rows), model = {}) => {
    const message = refusal(() => buildModelCharts(reader({ [RECORD]: text }), define({ ...viewDefinition(rows), ...view }, model)));
    seen.push(message ?? "");
    return message?.replace(/^model_charts(_rule)?:GF-M31:made-up:/, "");
  };
  const series = (change) => ({ series: [{ id: "s1", label: "Series 1", field: "s1", role: "result", ...change }] });
  assert.equal(build({}), undefined);
  assert.equal(build({ lists: [{ rows: "record:entries", order: "at" }] }), "place_absent:record:entries");
  assert.equal(build({ lists: [{ rows: "record:empty", order: "at" }] }, recordText(rows, ",\"empty\":null")), "place_null:record:empty");
  assert.equal(build({ lists: [{ rows: "record:rows!", order: "at" }] }), "model_charts_place_unreadable:rows!");
  assert.equal(build({ lists: [{ rows: "record:status", order: "at" }] }), "rows_are_not_a_list:record:status");
  assert.equal(build({ test: { name: "Made-up test", outcome: "record:rows" } }), "statement_is_not_a_text:record:rows");
  assert.equal(build({ lists: [{ rows: "record:rows", order: "when" }] }), "order_value_missing:rows:0");
  assert.equal(build(series({ field: "s9" })), "field_missing:rows[0].s9");
  assert.equal(build(series({ field: "s9", optional: true })), "values_all_missing:s1");
  assert.equal(build({ lists: [{ rows: "record:rows", order: "at", where: { s9: "1" } }] }), "field_missing:rows:s9");
  assert.equal(build(series({}), recordText([["1", "5"], ["2", "{\"low\":6}"], ["3", "7"]])), "field_is_not_a_value:rows[1].s1");
  assert.equal(build(series({}), recordText([["1", "5"], ["2", "\"six\""], ["3", "7"]])), "value_is_not_a_number:s1:six");
  assert.equal(build(series({}), recordText([["1", "5"], ["2", "{\"numerator\":1,\"denominator\":2}"], ["3", "7"]])), "values_mix_number_forms:s1");
  assert.equal(build(series({}), recordText([["1", "5"], ["2", "null"], ["3", "7"]])), "missing_not_explained");
  assert.equal(build(series({}), recordText([["1", "5"], ["2", "{\"numerator\":null,\"denominator\":3}"], ["3", "7"]])), "missing_not_explained");
  assert.equal(build(series({}), recordText([["3", "5"], ["2", "6"], ["1", "7"]])), "line_out_of_order:1");
  assert.equal(build({ lists: [{ rows: "record:rows", order: "at", take: { from: 0, count: 2 } }] }), "subset_not_named:0");
  assert.equal(build({ lists: [{ rows: "record:rows", order: "at", where: { s2: "9" } }] }), "no_rows:rows");
  assert.equal(build({ unit: "metres" }), "unit_unknown:metres");
  assert.equal(build({ unit: undefined }), "unit_missing:s1");
  assert.equal(build({ ...series({}), order: { label: "Step", kind: "step", names: { 1: "First", 2: "Second" } } }), "name_missing:3");
  assert.equal(build({ ...series({}), order: { label: "Step", kind: "step", names: { 1: "First", 2: "Second", 3: "Third", 4: "Fourth" } } }), "name_not_used:4");
  assert.equal(build({ ...series({}), order: { label: "Step", kind: "step", names: "Group {s2}" } }, recordText([["1", "5", "1"], ["2", "6", "null"]])), "name_field_missing:s2");
  // The entries of an object have keys and no positions, and every wanted key has to be there.
  const byKey = recordText(rows, ",\"by\":{\"1\":{\"s1\":5},\"2\":{\"s1\":6}}");
  assert.equal(build({ ...series({}), lists: [{ rows: "record:by", order: { key: true }, keys: ["1", "2"] }] }, byKey), undefined);
  assert.equal(build({ ...series({}), lists: [{ rows: "record:by", order: { key: true }, keys: ["1", "9"] }] }, byKey), "key_missing:by:9");
  assert.equal(build({ ...series({}), lists: [{ rows: "record:by", order: { position: 1 } }] }, byKey), "position_without_a_list:by");
  // A second list beside the first: an entry that finds no row would be lost.
  const beside = (entries) => recordText(rows, `,"beside":[${entries.map(([key, value]) => `{"s2":${key},"s1":${value}}`).join(",")}]`);
  const [all, more] = [[[3, 70], [1, 50], [2, 60]], [[3, 70], [1, 50], [2, 60], [4, 80]]];
  const second = (join, field = {}) => ({ join, lists: [{ rows: "record:rows", order: "at", ...field }, { rows: "record:beside", ...field }], ...series({ list: 1 }) });
  const joined = (join, field) => buildModelCharts(reader({ [RECORD]: beside(all) }), define({ ...viewDefinition(rows), ...second(join, field) }))["GF-M31"].views[0].rows.map((row) => row.values[0]);
  assert.deepEqual(joined("position"), ["70", "50", "60"]);
  assert.deepEqual(joined("key", { key: "s2" }), ["50", "60", "70"]);
  assert.equal(build(second("position"), beside(more)), "list_longer_than_order:beside");
  assert.equal(build(second("key", { key: "s2" }), beside(more)), "key_without_partner:beside");
  assert.equal(build(second("key", { key: "s2" }), beside([...all, all[0]])), "key_without_partner:beside", "a key that stands twice");
  assert.equal(build(second(undefined), beside(all)), "join_missing");
  assert.equal(build({ lists: [{ rows: "record:rows" }] }), "order_missing:rows");
  assert.equal(build({ join: "order", lists: [{ rows: "record:rows", order: "at" }, { rows: "record:rows", order: "s2" }] }), "order_differs:rows");
  assert.equal(build(series({ list: 1 })), "list_unknown:s1");
  // Two lists that are joined by their order value: a repeated value would hide a row.
  const twice = { lists: [{ rows: "record:rows", order: "at" }, { rows: "record:rows", order: "at" }], join: "order" };
  assert.equal(build({ ...twice, ...series({ list: 1 }) }), undefined);
  assert.equal(build({ ...twice, ...series({ list: 1 }) }, recordText([["1", "5"], ["1", "6"]])), "join_order_repeats:rows:1");
  // A selector has to stand at one position in every row.
  const moving = JSON.stringify({ status: "passed", scope: "synthetic rows", rows: [
    { at: "1", by: [{ id: "a", v: 1 }, { id: "b", v: 2 }] },
    { at: "2", by: [{ id: "b", v: 3 }, { id: "a", v: 4 }] },
  ] });
  assert.equal(build(series({ field: "by[id=a].v" }), moving), "field_moves:s1:by[0].v:by[1].v");
  // It never takes the first of two entries that both fit.
  assert.equal(build(series({ field: "by[id=a].v" }), moving.replaceAll("\"b\"", "\"a\"")), "field_missing:rows[0].by[id=a].v");
  // A refusal that is added without a control here is found: the codes are read from the build script.
  const script = read("platform/apps/web/scripts/build-model-charts.mjs");
  const codes = [...script.matchAll(/\bfail\((`[^`]*`|"[^"]*")/g)].flatMap(([, text]) => text.match(/[a-z]+(?:_[a-z]*)+/g));
  assert.ok(codes.length > 20, `${codes.length} codes`);
  assert.deepEqual(codes.filter((code) => !seen.some((message) => message.includes(`:${code}`))), []);
});

test("the definitions refuse an unknown field, a wrong schema and a value typed by hand", () => {
  const raw = JSON.parse(read(DEFINITIONS_PATH));
  const fault = (change) => { const copy = structuredClone(raw); change(copy); return refusal(() => parseDefinitions(copy)); };
  assert.equal(fault(() => {}), null);
  assert.match(fault((copy) => { copy.models["GF-M31"].views[0].score = 5; }), /^model_chart_sources_shape:GF-M31\.views\.0:Unrecognized key: "score"$/);
  assert.match(fault((copy) => { copy.models["GF-M31"].views[0].lists[0].recorded = 4; }), /^model_chart_sources_shape:GF-M31\.views\.0\.lists\.0:Unrecognized key: "recorded"$/);
  assert.match(fault((copy) => { copy.models["GF-M31"].test.outcome = "passed"; }), /^model_chart_sources_shape:GF-M31\.test\.outcome:/);
  assert.match(fault((copy) => { copy.models["GF-M31"].views[0].levels[0].value = "120000"; }), /^model_chart_sources_shape:GF-M31\.views\.0\.levels\.0\.value:/);
  assert.match(fault((copy) => { copy.schema = "other"; }), /^model_chart_sources_shape:schema:/);
});

test("a further model with unordered cases gets a bars view and a table view without a change of the format", () => {
  const folder = "platform/services/quant-engine/tests/reference_studies";
  const names = {
    "zero-vol-delay": "Certain future, wait", "zero-vol-expand": "Certain future, grow",
    "zero-vol-abandon": "Certain future, stop", "zero-vol-delay-positive-rate": "Certain future, wait with interest",
    "one-step-european-call": "One step", "american-abandonment-64": "Many steps, stop", "expansion-32": "Many steps, grow",
    "no-arbitrage-grid": "Input refused: grid", "ambiguous-delay-salvage": "Input refused: unclear action", "physical-measure-rejected": "Input refused: policy",
  };
  const shared = { order: { label: "Case", kind: "name", names }, lists: [{ rows: "reference:cases", order: "id" }], missing: "A case with a refused input has no value." };
  const further = parseDefinitions({ $comment: "Made up for this test.", schema: "gefi.web.model-chart-sources.v1", models: { "GF-M20": {
    files: { reference: { path: `${folder}/real-options-2026-12-04-observed.json`, names: "cases[0].observed.model" } },
    units: { "US cents": ["reference:cases[0].observed.currency", "reference:cases[0].observed.minorDigits"], steps: [] },
    test: { name: "Small cases with known answers", outcome: "reference:status" }, data: { label: MADE_UP_DATA, stated: "reference:scope" },
    views: [
      { id: "value-by-case", title: "Value of a made-up project by case", shows: "The value of the project now and with the choice.",
        doesNotShow: "It shows no real project.", form: "bars", unit: "US cents", ...shared,
        series: [
          { id: "now", label: "Value without the choice", field: "observed.underlyingStaticNpvMinor", role: "comparison", optional: true },
          { id: "choice", label: "Value with the choice", field: "observed.flexiblePolicyValueMinor", role: "result", optional: true },
        ] },
      { id: "cases", title: "Every case with its method", shows: "The value and the method of every case.", doesNotShow: "It shows no real project.", form: "table", ...shared,
        columns: [{ id: "value", label: "Value with the choice", field: "observed.flexiblePolicyValueMinor", unit: "US cents", role: "result", optional: true },
          { id: "steps", label: "Steps", field: "observed.steps", unit: "steps", optional: true },
          { id: "method", label: "Method, as recorded", field: "observed.method", text: true, optional: true }] },
    ],
  } } });
  const { views: [bars, table], model, slug } = buildModelCharts(read, further)["GF-M20"];
  assert.deepEqual([model, slug.length > 0, bars.form, table.form], ["GF-M20", true, "bars", "table"]);
  assert.equal(bars.rows.length, record(`${folder}/real-options-2026-12-04-observed.json`).root.cases.length);
  const selection = selectRows(bars);
  const shapes = barShapes(selection, valueAxis(selection), BOX);
  assert.equal(shapes.length, bars.rows.length * 2);
  const without = shapes.filter((bar) => bar.state === "missing").map((bar) => bars.rows[bar.row].order);
  assert.deepEqual(new Set(without), new Set(["no-arbitrage-grid", "ambiguous-delay-salvage", "physical-measure-rejected"]));
  assert.equal(summarise(selection)[0].first, null, "cases without an order have no first and no last value");
  assert.deepEqual(tableOf(selectRows(table)).rows.at(-1), ["Input refused: policy", MISSING, MISSING, MISSING]);
  assert.equal(new Set(selectRows(table).rows).size, table.rows.length);
});

/* ---------- exact values ---------- */

test("values compare exactly, whatever their size and number of digits", () => {
  const long = "0.1234567890123456789012345678901234567890";
  assert.equal(compareValues(long, `${long.slice(0, -1)}1`), -1);
  assert.equal(Number(long) === Number(`${long.slice(0, -1)}1`), true, "a screen number cannot tell the two apart");
  assert.equal(compareValues("9007199254740993", "9007199254740992"), 1);
  assert.equal(compareValues("0.1", "0.10"), 0);
  assert.equal(compareValues("1/10", "0.1"), 0);
  assert.equal(compareValues("1/3", "0.3333333333333333333333333333"), 1);
  assert.equal(compareValues("-2/3", "-0.66"), -1);
  assert.equal(compareValues("1e-300", "0"), 1);
  assert.equal(compareValues("-1E+300", "-9.9e299"), -1);
  assert.equal(compareValues("-0", "0.000"), 0);
});

test("only plain decimals and exact fractions are numbers, and their texts are never changed", () => {
  for (const text of ["0", "-1", "0.10", "1e-17", "2.5E+3", "123456789012345678901234567890.000"]) assert.equal(numberForm(text), "decimal", text);
  for (const text of ["1/3", "-31/470"]) assert.equal(numberForm(text), "fraction", text);
  for (const text of ["", "01", ".5", "5.", "1,000", "NaN", "Infinity", "1/0", "1/-3", "1.5/2", "5 percent", "0x10"]) {
    assert.equal(numberForm(text), null, text);
    assert.throws(() => drawnNumber(text), /chart_value_cannot_be_drawn/, text);
  }
  assert.equal(valueText("0.10"), "0.10");
  assert.equal(valueText(null), "missing");
  assert.equal(drawnNumber("1/3"), 1 / 3);
  assert.equal(drawnNumber("-22222222222222222222222222222222222/33333333333333333333333333333333333"), -2 / 3);
  assert.ok(Object.is(drawnNumber("-0"), 0));
  assert.equal(drawnNumber("1e-320"), 1e-320);
  assert.throws(() => drawnNumber("1e400"), /chart_value_cannot_be_drawn:1e400/);
  assert.equal(fractionNote(made([["1", "5"], ["2", "6"]])), null);
  const thirds = [["1", "5", "{\"numerator\":\"1\",\"denominator\":\"3\"}"], ["2", "6", "{\"numerator\":2,\"denominator\":3}"]];
  const [whole, part] = viewDefinition(thirds).series;
  for (const options of [{ series: [part] }, { series: [whole], columns: [{ ...part, unit: "people" }] }]) assert.match(fractionNote(made(thirds, options)), /1\/4 is the same as 0\.25/);
});

test("order values keep to their kind", () => {
  assert.equal(compareOrder("date", "2026-02-28", "2026-03-01"), -1);
  assert.equal(compareOrder("month", "2026-12", "2027-01"), -1);
  assert.equal(compareOrder("month", "2026-02", "2026-01"), 1);
  assert.equal(compareOrder("quarter", "2026Q4", "2027Q1"), -1);
  assert.equal(compareOrder("quarter", "2026Q2", "2026Q1"), 1);
  assert.equal(compareOrder("step", "10", "9"), 1);
  assert.equal(compareOrder("size", "1/2", "0.5"), 0);
  assert.equal(compareOrder("probability", "0.05", "0.2"), -1);
  const refused = [
    ["date", "2026-02-30"], ["date", "2026-2-3"], ["date", "2026-01-01T00:00:00Z"], ["month", "2026-13"], ["quarter", "2026Q5"],
    ["step", "1.5"], ["probability", "1.01"], ["probability", "-0.1"], ["size", "large"], ["name", "a"],
  ];
  for (const [kind, text] of refused) {
    assert.throws(() => compareOrder(kind, text, text), new RegExp(`chart_order_value_wrong:${kind}`), text);
  }
  const phrase = (kind, order, unit) => orderPhrase({ order: { kind, unit } }, { order });
  assert.deepEqual([
    phrase("date", "2026-01-31", null), phrase("month", "2026-01", null), phrase("step", "3", "week"), phrase("size", "200", "US cents"),
    phrase("size", "4", null), phrase("probability", "0.5", null), phrase("name", "No hire", null),
  ],
    ["on 2026-01-31", "in 2026-01", "at week 3", "at 200 US cents", "at 4", "at 0.5", "for No hire"]);
  assert.equal(joinPlace("cases[0].points", 1, "closingMinor"), "cases[0].points[1].closingMinor");
  assert.equal(joinPlace("paths", "gap-wide", "[2]"), "paths[\"gap-wide\"][2]");
  assert.equal(joinPlace("", "rows", ""), "rows");
});

/* ---------- choosing rows ---------- */

const MONTHS = [["2025-11-30", "1", "9"], ["2025-12-31", "-2", "8"], ["2026-01-15", "null", "7"], ["2026-01-31", "4", "6"]];

test("a choice takes stored rows, series and periods only, and refuses everything else", () => {
  const view = made(MONTHS, { kind: "date", periods: { by: "year" } });
  assert.deepEqual(openingChoice(view), { series: ["s1", "s2"], period: "all", scale: "zero" });
  assert.deepEqual(periodsOf(view).map(({ id, label }) => [id, label]), [["all", "All: 2025-11-30 to 2026-01-31"], ["2025", "2025"], ["2026", "2026"]]);
  const chosen = selectRows(view, { series: ["s2", "s1"], period: "2026", scale: "fit" });
  assert.deepEqual(chosen.rows, view.rows.slice(2), "the rows are the stored rows themselves");
  assert.deepEqual(chosen.series, [0, 1], "the order of the view, not of the clicks");
  assert.deepEqual(selectRows(view, { series: [] }).series, []);
  assert.throws(() => selectRows(view, { series: ["s3"] }), /chart_series_unknown:made-up:s3/);
  assert.throws(() => selectRows(view, { period: "2024" }), /chart_period_unknown:made-up:2024/);
  assert.throws(() => selectRows(view, { scale: "log" }), /chart_scale_not_allowed:made-up:log/);
  assert.deepEqual(scalesOf(view), ["zero", "fit"]);
  const bars = made(MONTHS, { kind: "date", form: "bars" });
  assert.deepEqual(scalesOf(bars), ["zero"]);
  assert.throws(() => selectRows(bars, { scale: "fit" }), /chart_scale_not_allowed:made-up:fit/);
});

test("ready periods follow the calendar, blocks of rows or a recorded text", () => {
  const labels = (view) => periodsOf(view).map((period) => period.label);
  assert.deepEqual(labels(made(MONTHS, { kind: "date", periods: { by: "month" } })), ["All: 2025-11-30 to 2026-01-31", "2025-11", "2025-12", "2026-01"]);
  assert.deepEqual(labels(made(MONTHS, { kind: "date" })), ["All: 2025-11-30 to 2026-01-31"]);
  const steps = [["0", "1", "\"calm\""], ["1", "2", "\"calm\""], ["2", "3", "\"stress\""], ["3", "4", "null"], ["4", "5", "null"]];
  const phases = { series: [{ id: "s1", label: "Series 1", field: "s1", role: "result" }], columns: [{ id: "phase", label: "Phase", field: "s2", text: true }] };
  assert.deepEqual(labels(made(steps, { ...phases, periods: { by: "rows", rows: 2 } })), ["All: 0 to 4", "0 to 1", "2 to 3", "4"]);
  assert.deepEqual(labels(made(steps, { ...phases, periods: { by: "rows", rows: 5 } })), ["All: 0 to 4"], "one part is no choice");
  assert.deepEqual(labels(made(steps, { ...phases, periods: { by: "column", column: "phase" } })), ["All: 0 to 4", "Phase: calm", "Phase: stress", "Phase: missing"]);
  const named = { form: "bars", kind: "name", names: { a: "First", b: "Second", c: "Third" } };
  assert.deepEqual(labels(made([["a", "1"], ["b", "2"], ["c", "3"]], { ...named, periods: { by: "rows", rows: 2 } })), ["All 3 rows", "Rows 1 to 2", "Row 3"]);
  // A text that comes back later is not one period.
  assert.match(refusal(() => made([["0", "1", "\"calm\""], ["1", "2", "\"stress\""], ["2", "3", "\"calm\""]], { ...phases, periods: { by: "column", column: "phase" } })), /period_column:phase/);
});

/* ---------- axes ---------- */

const axisOf = (values, scale = "zero") => valueAxis(selectRows(made(values.map((value, index) => [String(index + 1), value])), { scale }));

test("the value axis has round ticks, holds every value and always names its scale", () => {
  assert.equal(ticksOf(axisOf(["12", "48"])), "0 10 20 30 40 50");
  assert.equal(axisOf(["12", "48"]).scaleText, "The value axis includes zero and runs from 0 to 50.");
  assert.equal(ticksOf(axisOf(["112", "148"], "fit")), "110 120 130 140 150");
  assert.equal(axisOf(["112", "148"], "fit").scaleText, "The value axis is fitted to the values and runs from 110 to 150, so it does not start at zero.");
  assert.equal(axisOf(["-3", "4"], "fit").scaleText, "The value axis is fitted to the values and runs from -3 to 4, so it includes zero.");
  assert.equal(ticksOf(axisOf(["-5", "3"])), "-6 -4 -2 0 2 4");
  assert.equal(ticksOf(axisOf(["-0.7", "-0.2"])), "-0.7 -0.6 -0.5 -0.4 -0.3 -0.2 -0.1 0");
  assert.equal(ticksOf(axisOf(["0.1", "0.3"])), "0 0.05 0.10 0.15 0.20 0.25 0.30", "0.3 stands on a tick and adds no empty step");
  assert.equal(ticksOf(axisOf(["1234567", "2500000"])), "0 500,000 1,000,000 1,500,000 2,000,000 2,500,000");
});

test("the value axis copes with one value, equal values, zeros, and very large, very small and very close values", () => {
  assert.equal(ticksOf(axisOf(["5", "5", "5"])), "0 1 2 3 4 5");
  assert.equal(ticksOf(axisOf(["5", "5"], "fit")), "4.4 4.6 4.8 5.0 5.2 5.4 5.6");
  assert.equal(ticksOf(axisOf(["-5", "-5"], "fit")), "-5.6 -5.4 -5.2 -5.0 -4.8 -4.6 -4.4");
  assert.equal(ticksOf(axisOf(["0", "0"])), "0 0.2 0.4 0.6 0.8 1.0");
  assert.equal(ticksOf(axisOf(["0", "0"], "fit")), "-1.0 -0.5 0 0.5 1.0");
  assert.equal(ticksOf(axisOf(["1e300", "-1e300"])), "-1e300 -5e299 0 5e299 1e300");
  assert.equal(ticksOf(axisOf(["0.0000000000000001", "3e-17"])), "0 2e-17 4e-17 6e-17 8e-17 1e-16");
  assert.equal(ticksOf(axisOf(["0.000001", "0.000004"])), "0 0.000001 0.000002 0.000003 0.000004");
  assert.equal(axisOf(["1e-320", "2e-320"]).ticks.length > 2, true);
  const close = axisOf(["9007199254740993", "9007199254740995"], "fit");
  assert.ok(close.min < 9007199254740993 && close.max > 9007199254740995, "values that a screen number cannot tell apart get room around them");
  assert.throws(() => axisOf(["1e308", "-1e308"]), /chart_range_cannot_be_drawn:made-up/);
  const nothing = valueAxis(selectRows(made(MONTHS, { kind: "date" }), { series: [] }));
  assert.equal(ticksOf(nothing), "0 0.2 0.4 0.6 0.8 1.0");
});

test("a recorded limit always stands inside the value axis", () => {
  const view = made([["1", "5"], ["2", "6"]], { levels: [{ id: "limit", label: "Limit", value: "record:limit" }] }, ",\"limit\":-40");
  for (const scale of scalesOf(view)) assert.ok(valueAxis(selectRows(view, { scale })).min <= -40, scale);
});

test("a line keeps the real distances of its order values, and its ticks quote recorded rows", () => {
  const axis = orderAxis(selectRows(made([["1", "0"], ["2", "0"], ["5", "0"]])));
  assert.deepEqual([axis.toScale, ...axis.positions], [true, 0, 0.25, 1]);
  assert.deepEqual(axis.ticks.map((tick) => tick.text), ["1", "2", "5"]);
  const dates = orderAxis(selectRows(made([["2026-01-01", "0"], ["2026-01-31", "0"], ["2026-03-02", "0"]], { kind: "date" })));
  assert.deepEqual(dates.positions, [0, 0.5, 1]);
  // These two times are one screen number apart at most, but their distance is exact.
  const late = orderAxis(selectRows(made([["9007199254740992", "0"], ["9007199254740993", "0"], ["9007199254740996", "0"]])));
  assert.deepEqual(late.positions, [0, 0.25, 1]);
  assert.deepEqual(late.ticks.map((tick) => tick.text), ["9007199254740992", "9007199254740993", "9007199254740996"]);
  const long = orderAxis(selectRows(made(Array.from({ length: 160 }, (_, index) => [String(index), "0"]))));
  assert.deepEqual(long.ticks.map((tick) => tick.text), ["0", "50", "100", "150"]);
  const days = orderAxis(selectRows(made(Array.from({ length: 28 }, (_, index) => [`2026-02-${String(index + 1).padStart(2, "0")}`, "0"]), { kind: "date" })));
  assert.ok(days.ticks.length <= 6 && days.ticks[0].text === "2026-02-01" && days.ticks.at(-1).text === "2026-02-28");
  const same = orderAxis(selectRows(made([["1", "0"], ["1", "1"]], { repeats: "Both rows stand on one step." })));
  assert.deepEqual(same.positions, [0.5, 0.5]);
});

test("bars stand at even distances, and every named case keeps its name", () => {
  const names = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`case-${index}`, `Case ${String.fromCharCode(65 + index)}`]));
  const axis = orderAxis(selectRows(made(Object.keys(names).map((id) => [id, "1"]), { form: "bars", kind: "name", names })));
  assert.equal(axis.toScale, false);
  assert.deepEqual(axis.ticks.map((tick) => tick.text), Object.values(names));
  const steps = orderAxis(selectRows(made([["1", "1"], ["10", "1"]], { form: "bars" })));
  assert.deepEqual(steps.positions, [0.25, 0.75]);
});

/* ---------- shapes ---------- */

test("a missing value breaks a line and is never drawn as zero", () => {
  const selection = selectRows(made([["0", "4", "0"], ["1", "null", "0"], ["2", "-4", "0"], ["3", "2", "0"], ["4", "null", "0"]]));
  const axis = valueAxis(selection);
  assert.equal(ticksOf(axis), "-4 -2 0 2 4");
  const [line, zeros] = linePoints(selection, axis, BOX);
  assert.deepEqual(line.points.map(({ x, y, text }) => [x, y, text]), [[10, 20, "4"], [35, null, "missing"], [60, 220, "-4"], [85, 70, "2"], [110, null, "missing"]]);
  assert.deepEqual(line.runs.map((run) => run.map((point) => point.row)), [[0], [2, 3]]);
  assert.deepEqual(zeros.points.map((point) => point.y), [120, 120, 120, 120, 120]);
  assert.equal(valueToY(axis, BOX, 0), 120);
  assert.throws(() => barShapes(selection, axis, BOX), /chart_form_has_no_bars:made-up/);
});

test("a period with one row gives one dot in the middle, and a series without values gives no dot", () => {
  const view = made(MONTHS, { kind: "date", periods: { by: "month" } });
  const one = selectRows(view, { period: "2025-12" });
  const [line] = linePoints(one, valueAxis(one), BOX);
  assert.deepEqual(line.runs.map((run) => run.map(({ x, text }) => [x, text])), [[[60, "-2"]]]);
  const gap = made([["1", "5"], ["2", "null"], ["3", "null"]], { periods: { by: "rows", rows: 1 } });
  const empty = selectRows(gap, { period: "rows-2" });
  assert.deepEqual(linePoints(empty, valueAxis(empty), BOX)[0].runs, []);
});

test("bars start at zero, grow with their value and keep a place for zero and for a missing value", () => {
  const view = made([["a", "30", "10"], ["b", "-10", "0"], ["c", "null", "20"]], { form: "bars", kind: "name", names: { a: "First", b: "Second", c: "Third" } });
  const selection = selectRows(view);
  const axis = valueAxis(selection);
  assert.equal(ticksOf(axis), "-10 0 10 20 30");
  const box = { left: 0, top: 0, width: 300, height: 200 };
  const upright = barShapes(selection, axis, box);
  assert.deepEqual(upright.map(({ row, series, state, text }) => [row, series, state, text]), [
    [0, "s1", "above", "30"], [0, "s2", "above", "10"], [1, "s1", "below", "-10"], [1, "s2", "zero", "0"], [2, "s1", "missing", "missing"], [2, "s2", "above", "20"],
  ]);
  // The zero line stands at y = 150 and one point is 5 units high.
  assert.deepEqual(upright.map(({ y, height }) => [y, height]), [[0, 150], [100, 50], [150, 50], [150, 0], [150, 0], [50, 100]]);
  assert.deepEqual(upright.map((bar) => bar.width), [24, 24, 24, 24, 24, 24]);
  assert.deepEqual(upright.slice(0, 2).map((bar) => bar.x), [25, 51], "two bars beside each other with a gap of 2, around the middle of the row");
  const lying = barShapes(selection, axis, { left: 0, top: 0, width: 400, height: 90 }, "lying");
  assert.deepEqual(lying.map(({ x, width }) => [x, width]), [[100, 300], [100, 100], [0, 100], [100, 0], [100, 0], [100, 200]]);
  assert.ok(lying.every((bar, index) => index === 0 || bar.y >= lying[index - 1].y + lying[index - 1].height), "no bar covers another");
  assert.throws(() => barShapes(selection, { ...axis, min: 5 }, box), /chart_bars_need_zero:made-up/);
  assert.throws(() => linePoints(selection, axis, box), /chart_form_has_no_line:made-up/);
});

/* ---------- words, table and CSV ---------- */

test("the summary quotes recorded rows for the first, last, lowest, highest and first value below zero", () => {
  const view = made([["2026-01-31", "0.10"], ["2026-02-28", "null"], ["2026-03-31", "-0.30"], ["2026-04-30", "-0.3"], ["2026-05-31", "1250.000000000000000001"]], { kind: "date" });
  const [summary] = summarise(selectRows(view));
  assert.deepEqual([summary.first, summary.last, summary.lowest, summary.highest, summary.belowZero].map((quote) => [quote.value, quote.order, quote.also]),
    [["0.10", "2026-01-31", 0], ["1250.000000000000000001", "2026-05-31", 0], ["-0.30", "2026-03-31", 1], ["1250.000000000000000001", "2026-05-31", 0], ["-0.30", "2026-03-31", 1]]);
  assert.equal(summary.lowest.source.place, "rows[2].s1");
  assert.equal(summary.lowest.source.path, RECORD);
  assert.deepEqual(summary.sentences, [
    "Series 1 (points): first 0.10 on 2026-01-31; last 1250.000000000000000001 on 2026-05-31; lowest -0.30 on 2026-03-31 and on 1 other row; highest 1250.000000000000000001 on 2026-05-31.",
    "The first value below zero is -0.30 on 2026-03-31.", "Missing on 1 of 5 rows.",
  ]);
});

test("a value of zero is not called a value below zero", () => {
  const sentence = (last) => summarise(selectRows(made([["1", "3"], ["2", "0"], ["3", last]])))[0].sentences[1];
  for (const zero of ["0.00", "-0.0", "0e5"]) assert.equal(sentence(zero), "No recorded value is below zero.", zero);
  assert.equal(sentence("-0.01"), "The first value below zero is -0.01 at 3.");
});

test("the summary tells one value, equal values, no value and cases without an order apart", () => {
  const view = made([["1", "5"], ["2", "5.0"], ["3", "null"]], { unit: "week", periods: { by: "rows", rows: 1 } });
  assert.deepEqual(summarise(selectRows(view))[0].sentences, [
    "Series 1 (points): first 5 at week 1; last 5.0 at week 2; lowest 5 at week 1 and on 1 other row; highest 5 at week 1 and on 1 other row.",
    "No recorded value is below zero.", "Missing on 1 of 3 rows.",
  ]);
  assert.deepEqual(summarise(selectRows(view, { period: "rows-1" }))[0].sentences, ["Series 1 (points): one recorded value, 5 at week 1.", "No recorded value is below zero."]);
  const [none] = summarise(selectRows(view, { period: "rows-3" }));
  assert.deepEqual([none.first, none.lowest, none.belowZero, none.missing], [null, null, null, 1]);
  assert.deepEqual(none.sentences, ["Series 1: no recorded value in these rows.", "Missing on 1 of 1 row."]);
  const named = made([["a", "-1"], ["b", "3"]], { form: "bars", kind: "name", names: { a: "First case", b: "Second case" } });
  assert.deepEqual(summarise(selectRows(named))[0].sentences, ["Series 1 (points): lowest -1 for First case; highest 3 for Second case.", "The first listed value below zero is -1 for First case."]);
});

test("a row that a list does not have has no source there, and its order value comes from the list that has it", () => {
  const rows = [["1", "5", "1"], ["2", "6", "2"], ["3", "7", "1"]];
  const group = (value) => ({ rows: "record:rows", order: "at", where: { s2: value }, subset: "only the rows of one group." });
  const [item] = viewDefinition(rows).series;
  const view = made(rows, {
    join: "order", lists: [group("2"), group("1")], missing: "Each group has its own steps.",
    series: [{ ...item, id: "two", label: "Second group" }, { ...item, id: "one", label: "First group", list: 1 }],
  });
  assert.deepEqual(view.rows.map(({ order, values }) => [order, ...values]), [["1", null, "5"], ["2", "6", null], ["3", null, "7"]]);
  assert.deepEqual(view.rows.map((row) => view.series.map((series) => valueSource(view, row, series)?.place ?? null)), [
    [null, "rows[0].s1"], ["rows[1].s1", null], [null, "rows[2].s1"],
  ]);
  assert.deepEqual(view.rows.map((row) => orderSource(view, row).place), ["rows[0].at", "rows[1].at", "rows[2].at"]);
  const places = csvOf(selectRows(view)).trim().split("\r\n").slice(1).map((line) => / (rows\[\d\])$/.exec(line)?.[1]);
  assert.deepEqual(places, ["rows[0]", "rows[1]", "rows[2]"], "the CSV text names the list that has the row");
});

test("one row in words holds the text and the source of each value", () => {
  const view = made(MONTHS, { kind: "date", columns: [{ id: "people", label: "People", field: "s2", unit: "people" }] });
  const reading = readRow(selectRows(view, { series: ["s1"] }), 2);
  assert.equal(reading.phrase, "on 2026-01-15");
  assert.deepEqual(reading.values.map(({ label, unit, text, source }) => [label, unit, text, source.place]), [
    ["Series 1", "points", "missing", "rows[2].s1"], ["People", "people", "7", "rows[2].s2"],
  ]);
  assert.throws(() => readRow(selectRows(view), 4), /chart_row_unknown:made-up:4/);
});

test("the table holds the same rows with the recorded texts and the word missing", () => {
  const view = made(MONTHS, { kind: "date" });
  const table = tableOf(selectRows(view, { period: "all", series: ["s1"] }));
  assert.deepEqual(table.head, [{ id: "order", label: "Step", unit: null }, { id: "s1", label: "Series 1", unit: "points" }]);
  assert.deepEqual(table.rows, [["2025-11-30", "1"], ["2025-12-31", "-2"], ["2026-01-15", "missing"], ["2026-01-31", "4"]]);
  assert.equal(table.caption, view.title);
  // A size keeps its unit in the head of the table.
  const sizes = made([["10", "1"], ["20", "2"]], { kind: "size", unit: "US cents" });
  assert.deepEqual(tableOf(selectRows(sizes)).head[0], { id: "order", label: "Step", unit: "US cents" });
  assert.match(csvOf(selectRows(sizes)), /^Step \(US cents\),Series 1 \(points\),/);
});

test("the CSV text holds the same rows with their data label, outcome and source, and keeps commas, quotes and fractions apart", () => {
  const rows = [["a, \"b\"", "{\"numerator\":\"1\",\"denominator\":\"3\"}", "\"x\\ny\""], ["c", "null", "\"plain\""]];
  const view = made(rows, {
    form: "bars", kind: "name", series: [{ id: "s1", label: "Series 1", field: "s1", role: "result" }], columns: [{ id: "s2", label: "Note", field: "s2", text: true }],
  });
  const source = `${RECORD} sha256:${createHash("sha256").update(recordText(rows)).digest("hex")}`;
  assert.equal(csvOf(selectRows(view)), [
    "Step,\"Series 1 (points), numerator\",\"Series 1 (points), denominator\",Note,Data,Test outcome,Source",
    `"a, ""b""",1,3,"x\ny",${MADE_UP_DATA},passed,${source} rows[0]`, `c,missing,missing,plain,${MADE_UP_DATA},passed,${source} rows[1]`, "",
  ].join("\r\n"));
  const named = made([["1", "0.10"], ["2", "-3"]], { form: "bars", kind: "step", names: { 1: "First", 2: "Second" } });
  assert.match(csvOf(selectRows(named)), /^Name,Step,Series 1 \(points\),Data,Test outcome,Source\r\nFirst,1,0\.10,/);
  const sized = made([["1", "2"], ["2", "3"]], { kind: "size", unit: "US cents" });
  assert.match(csvOf(selectRows(sized)), /^Step \(US cents\),Series 1 \(points\),/);
});

/* ---------- every committed view through every function ---------- */

test("every committed view draws in every period and scale, and prints recorded texts only", () => {
  for (const { view, where } of everyView) {
    for (const { id: period } of periodsOf(view)) for (const scale of scalesOf(view)) {
      const selection = selectRows(view, { series: view.series.map((item) => item.id), period, scale });
      const { rows } = selection;
      const at = `${where} ${period} ${scale}`;
      const recorded = rows.flatMap((row) => [...row.values, ...row.cells]).map(valueText);
      assert.deepEqual(tableOf(selection).rows.flatMap((cells) => cells.slice(1)), recorded, at);
      assert.equal(csvOf(selection).startsWith("\"") || /^[A-Z]/.test(csvOf(selection)), true, at);
      rows.forEach((_row, index) => assert.equal(readRow(selection, index).values.length, view.series.length + view.columns.length, at));
      if (view.form === "table") continue;
      const axis = valueAxis(selection);
      assert.ok(axis.ticks.length >= 2 && axis.ticks.length <= 12, `${at}: ${ticksOf(axis)}`);
      assert.equal(new Set(axis.ticks.map((tick) => tick.text)).size, axis.ticks.length, at);
      assert.equal(axis.ticks.some((tick) => tick.value === 0) || scale === "fit", true, at);
      const order = orderAxis(selection);
      assert.ok(order.positions.every((place) => place >= 0 && place <= 1) && order.ticks.length > 0, at);
      const inside = (value) => value >= BOX.top - 1e-9 && value <= BOX.top + BOX.height + 1e-9;
      const texts = view.form === "line" ? linePoints(selection, axis, BOX).flatMap(({ points }) => points.map((point) => { assert.ok(point.y === null || inside(point.y), at); return point.text; }))
        : barShapes(selection, axis, BOX).map((bar) => { assert.ok(inside(bar.y) && inside(bar.y + bar.height), at); return bar.text; });
      assert.deepEqual([...texts].sort(), rows.flatMap((row) => row.values).map(valueText).sort(), at);
      for (const { sentences, lowest, highest } of summarise(selection)) {
        assert.ok(sentences.length > 0, at);
        for (const quote of [lowest, highest]) if (quote) assert.equal(textAt(quote.source), quote.value, at);
      }
    }
  }
  near(valueToY({ min: 0, max: 3 }, BOX, 1), 20 + 200 * 2 / 3);
});

test("the downloaded file names the title, unit, test, outcome, data and every source file above the same rows", () => {
  for (const { view, where } of everyView) {
    const selection = selectRows(view);
    const [about, rows, ...rest] = csvFile(selection).split("\r\n\r\n");
    assert.deepEqual(rest, [], where);
    assert.equal(rows, csvOf(selection), where);
    const lines = about.split("\r\n");
    const has = (name, text) => assert.ok(lines.some((line) => line === `${name},${text}` || line === `${name},"${text.replaceAll('"', '""')}"`), `${where}: ${name}: ${text}`);
    has("Title", view.title);
    has("What it does not show", view.doesNotShow);
    has("Unit", view.unit ?? "Each column names its unit.");
    has("Test", view.test.name);
    has("Test outcome", view.test.recorded ?? "not recorded");
    has("Data", view.data.label);
    for (const { path, sha256 } of view.sources) has("Source file", `${path} sha256:${sha256}`);
    // A spreadsheet runs a text that starts like this as a formula.
    for (const line of lines) assert.match(line, /^[A-Z][A-Za-z ]+,"?[A-Za-z0-9]/, where);
  }
  const periods = viewOf("GF-M05", "cargo-small-port");
  const month = periodsOf(periods)[1];
  const part = selectRows(periods, { period: month.id });
  assert.ok(csvFile(part).includes(`Rows in this file,${part.rows.length} of ${periods.rows.length} (${month.label})\r\n`));
  assert.ok(part.rows.length < periods.rows.length);
});

test("a range is the pair of series that are its two ends, and the lower end is never above the upper one", () => {
  const found = everyView.filter(({ view }) => rangeOf(view) !== null);
  assert.deepEqual(found.map(({ where }) => where), [
    "GF-M01 growth-by-quarter", "GF-M01 inflation-by-quarter", "GF-M01 unemployment-by-quarter",
    "GF-M92 claims-by-year", "GF-M92 claims-by-year-second-method",
  ]);
  for (const { view, where } of found) {
    const [lower, upper] = rangeOf(view);
    for (const { values } of view.rows) if (values[lower] !== null && values[upper] !== null) assert.ok(compareValues(values[lower], values[upper]) <= 0, where);
  }
  const { series } = found[0].view;
  assert.equal(rangeOf({ ...found[0].view, series: series.filter(({ label }) => !label.startsWith("Upper")) }), null);
});

test("the order names its unit wherever its label does not say it", () => {
  assert.equal(orderUnit(viewOf("GF-M66", "prices-in-first-block")), "nanosecond");
  assert.equal(orderUnit(viewOf("GF-M49", "collections-by-week")), null);
  for (const { view, where } of everyView) {
    const { label, unit } = view.order;
    const { head } = tableOf(selectRows(view));
    assert.ok(unit === null || `${label} ${head[0].unit}`.toLowerCase().includes(unit.toLowerCase()), where);
  }
});
