/**
 * Builds the recorded chart rows of the model pages, from committed files only.
 *
 *   node scripts/build-model-charts.mjs           writes one file per model and prints the totals
 *   node scripts/build-model-charts.mjs --check   fails when a committed file differs from its sources
 *
 * `model-chart-sources.json` says which rows, order field, series, units and test a view uses, and holds the sentences
 * written by hand. It holds no recorded value: every value, row count, unit text, outcome and sha256 in an output is read
 * here from its source file, with the digits that stand there. Nothing is averaged, rounded, sorted by size or converted.
 *
 * A place in a file reads like `cases[0].observed.points`. In the definitions, `[id=no-hire]` picks the one element with
 * that id. The outputs hold the resolved position. A key that is not a plain name stands in quotes: `paths["gap-wide"]`.
 *
 * To add a model: write its entry in `model-chart-sources.json`, run this script, and add one line to the map in
 * `src/lib/site/model-charts/index.ts`. Separate cases take the order kind "name" and the form "bars" or "table".
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { CHART_SCHEMA, compareOrder, joinPlace, numberForm } from "../src/lib/site/model-chart.ts";
import { parseModelCharts } from "../src/lib/site/model-charts/index.ts";

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
export const DEFINITIONS_PATH = "platform/apps/web/scripts/model-chart-sources.json";
export const REGISTER_PATH = "platform/docs/financial/model-evidence-register.json";
export const CHARTS_FOLDER = "platform/apps/web/src/lib/site/model-charts";
export const chartFile = (model) => `${model.toLowerCase()}.json`;

/* ---------- the shape of the definitions ---------- */

const Text = z.string().trim().min(1);
/** "file:place", such as "result:contract.states.computation". */
const Ref = z.string().regex(/^[a-z][a-zA-Z0-9]*:.+$/);
const Role = z.enum(["input", "result", "actual", "comparison", "limit"]);
const Units = z.record(Text, z.array(Ref));
const Test = z.strictObject({ name: Text, outcome: Ref.nullable(), note: Text.optional(), because: z.array(Ref).optional() });
const Data = z.strictObject({ label: Text, stated: Ref.nullable() });
const Item = { id: Text, label: Text, list: z.int().min(0).optional(), field: z.string(), unit: Text.optional(), optional: z.literal(true).optional() };
const View = z.strictObject({
  id: Text, title: Text, shows: Text, doesNotShow: Text,
  form: z.enum(["line", "bars", "table"]),
  unit: Text.optional(),
  units: Units.optional(),
  order: z.strictObject({
    label: Text, kind: z.enum(["date", "month", "quarter", "step", "size", "probability", "name"]), unit: Text.optional(), repeats: Text.optional(),
    /** Plain names for order values, or a text with fields of the row, such as "{lower} to {upper}". */
    names: z.union([z.record(z.string(), Text), Text]).optional(),
  }),
  /** How several lists make one row: by equal order value, by equal key field, or by equal position. "order" also sorts one list. */
  join: z.enum(["order", "key", "position"]).optional(),
  lists: z.array(z.strictObject({
    rows: Ref,
    /** The order value: a field, the key of the entry, or its position in the file, where the number is that of the first entry. */
    order: z.union([z.string(), z.strictObject({ key: z.literal(true) }), z.strictObject({ position: z.int() })]).optional(),
    key: Text.optional(),
    /** Keeps the rows whose recorded text at each field is the wanted one, or one of the wanted ones. */
    where: z.record(z.string(), z.union([z.string(), z.array(z.string()).min(1)])).optional(),
    keys: z.array(Text).min(1).optional(),
    take: z.strictObject({ from: z.int().min(0), count: z.int().min(1) }).optional(),
    subset: Text.optional(),
  })).min(1),
  series: z.array(z.strictObject({ ...Item, role: Role, opening: z.literal(false).optional() })).optional(),
  columns: z.array(z.strictObject({ ...Item, role: z.enum([...Role.options, "note"]).optional(), text: z.literal(true).optional() })).optional(),
  levels: z.array(z.strictObject({ id: Text, label: Text, unit: Text.optional(), value: Ref })).optional(),
  periods: z.unknown().optional(),
  missing: Text.optional(),
  test: Test.optional(),
  data: Data.optional(),
});
const Model = z.strictObject({
  /**
   * `names` is the place where the file names the model, so that a row never comes from another model's record. A file
   * that names no model leaves it out, and then its path must name the model.
   */
  files: z.record(z.string().regex(/^[a-z][a-zA-Z0-9]*$/), z.strictObject({ path: Text, names: Text.optional() })),
  units: Units, test: Test, data: Data, views: z.array(View).min(1),
});
const Definitions = z.strictObject({
  $comment: Text, schema: z.literal("gefi.web.model-chart-sources.v1"), models: z.record(z.string().regex(/^GF-M\d{2}$/), Model),
});

export function parseDefinitions(raw) {
  const read = Definitions.safeParse(raw);
  if (read.success) return read.data;
  const { path, message } = read.error.issues[0];
  throw new Error(`model_chart_sources_shape:${path.slice(1).join(".") || path.join(".")}:${message}`);
}

/* ---------- reading a record without losing a digit ---------- */

/** A number with the digits of its file: 0.10 stays 0.10. */
class Digits {
  constructor(text) { this.text = text; }
}

const parseExact = (text) => JSON.parse(text, (_key, value, context) => {
  if (typeof value !== "number") return value;
  if (typeof context?.source !== "string") throw new Error("model_charts_runtime_cannot_keep_digits");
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
    if (!found) throw new Error(`model_charts_place_unreadable:${place}`);
    const [, name, index, quoted, field, wanted] = found;
    steps.push(field !== undefined ? { field, wanted } : { key: index !== undefined ? Number(index) : name ?? JSON.parse(quoted) });
  }
  return steps;
}

/** Follows a place. `state` is "null" where the record holds null on the way, and "absent" where it holds nothing. */
function follow(root, place) {
  let value = root;
  let at = "";
  for (const { key: named, field, wanted } of stepsOf(place)) {
    if (value === null) return { state: "null" };
    const matches = field === undefined || !Array.isArray(value) ? [] : value.flatMap((item, index) => item !== null && recordedText(item[field]) === wanted ? [index] : []);
    const key = field === undefined ? named : matches.length === 1 ? matches[0] : undefined;
    const held = Array.isArray(value) ? Number.isInteger(key) && key < value.length
      : typeof value === "object" && !(value instanceof Digits) && typeof key === "string" && Object.hasOwn(value, key);
    if (!held) return { state: "absent" };
    value = value[key];
    at = joinPlace(at, key, "");
  }
  return { state: value === null ? "null" : "found", value, place: at };
}

/* ---------- one view ---------- */

/** Joins the lists of a view into rows: one entry or null for each list, with the order value of the row. */
function joinLists(view, lists, fail) {
  const orderOf = (list, entry) => {
    const { order } = list.definition;
    const value = typeof order === "string" ? recordedText(follow(entry.item, order).value ?? undefined)
      : order.key ? String(entry.at) : typeof entry.at === "number" ? String(entry.at + order.position) : fail(`position_without_a_list:${list.place}`);
    return typeof value === "string" ? value : fail(`order_value_missing:${list.place}:${entry.at}`);
  };
  const [lead, ...others] = lists;
  if (others.length === 0) {
    const rows = lead.entries.map((entry) => ({ order: orderOf(lead, entry), entries: [entry] }));
    // The sort is stable: rows with the same order value keep their recorded order.
    return view.join === "order" ? rows.sort((a, b) => compareOrder(view.order.kind, a.order, b.order)) : rows;
  }
  if (view.join === "position") {
    for (const list of others) if (list.entries.length > lead.entries.length) fail(`list_longer_than_order:${list.place}`);
    return lead.entries.map((entry, index) => ({ order: orderOf(lead, entry), entries: [entry, ...others.map((list) => list.entries[index] ?? null)] }));
  }
  if (view.join === "key") {
    const keyed = lists.map((list) => new Map(list.entries.map((entry) => [recordedText(follow(entry.item, list.definition.key).value ?? undefined), entry])));
    keyed.forEach((map, index) => {
      if (map.size !== lists[index].entries.length || [...map.keys()].some((key) => typeof key !== "string" || !keyed[0].has(key))) fail(`key_without_partner:${lists[index].place}`);
    });
    return [...keyed[0]].map(([key, entry]) => ({ order: orderOf(lead, entry), entries: keyed.map((map) => map.get(key) ?? null) }));
  }
  if (view.join !== "order") fail("join_missing");
  const rows = new Map();
  lists.forEach((list, index) => list.entries.forEach((entry) => {
    const order = orderOf(list, entry);
    const row = rows.get(order) ?? { order, entries: lists.map(() => null) };
    if (row.entries[index] !== null) fail(`join_order_repeats:${list.place}:${order}`);
    row.entries[index] = entry;
    rows.set(order, row);
  }));
  return view.order.kind === "name" ? [...rows.values()] : [...rows.values()].sort((a, b) => compareOrder(view.order.kind, a.order, b.order));
}

function buildView(view, model, open, fail) {
  const refer = (ref) => {
    const cut = ref.indexOf(":");
    const file = open(ref.slice(0, cut));
    const found = follow(file.root, ref.slice(cut + 1));
    if (found.state !== "found") fail(`place_${found.state}:${ref}`);
    return { file, ...found };
  };
  const statement = (ref) => {
    const { file, value, place } = refer(ref);
    const text = recordedText(value);
    return text === undefined ? fail(`statement_is_not_a_text:${ref}`) : { text, source: file.id, place };
  };

  const lists = view.lists.map((definition, index) => {
    const { file, value, place } = refer(definition.rows);
    if (typeof value !== "object" || value instanceof Digits) fail(`rows_are_not_a_list:${definition.rows}`);
    const all = Array.isArray(value) ? value.map((item, at) => ({ at, item })) : Object.entries(value).map(([at, item]) => ({ at, item }));
    const { where = {}, keys, take } = definition;
    let entries = all.filter(({ item }) => Object.entries(where).every(([field, wanted]) => {
      const found = follow(item, field);
      if (found.state === "absent") fail(`field_missing:${place}:${field}`);
      return [wanted].flat().includes(recordedText(found.value ?? null) ?? "null");
    }));
    if (keys) entries = keys.map((key) => entries.find(({ at }) => String(at) === key) ?? fail(`key_missing:${place}:${key}`));
    if (take) entries = entries.slice(take.from, take.from + take.count);
    if (entries.length === 0) fail(`no_rows:${place}`);
    const order = definition.order ?? (index > 0 && view.join !== "order" ? null : fail(`order_missing:${place}`));
    if (index > 0 && view.join === "order" && JSON.stringify(order) !== JSON.stringify(view.lists[0].order)) fail(`order_differs:${place}`);
    return { definition, file, place, recorded: all.length, entries };
  });
  const joined = joinLists(view, lists, fail);

  /** One value with its place in the row. A value is null where the record holds null, or nothing in an optional field. */
  const read = (entry, { field, optional }, list) => {
    if (entry === null) return { value: null };
    const found = follow(entry.item, field);
    if (found.state === "null" || (found.state === "absent" && optional)) return { value: null, place: found.place };
    const value = found.state === "absent" ? undefined : recordedText(found.value);
    return value === undefined ? fail(`${found.state === "absent" ? "field_missing" : "field_is_not_a_value"}:${joinPlace(lists[list].place, entry.at, field)}`) : { value, place: found.place };
  };
  const collect = (definitions, kind) => definitions.map((definition) => {
    const list = definition.list ?? 0;
    const cells = joined.map(({ entries }) => list in lists ? read(entries[list], definition, list) : fail(`list_unknown:${definition.id}`));
    const values = cells.map(({ value }) => value);
    const forms = definition.text ? ["text"] : [...new Set(values.filter((value) => value !== null).map((value) => numberForm(value) ?? fail(`value_is_not_a_number:${definition.id}:${value}`)))];
    if (forms.length !== 1) fail(`${forms.length === 0 ? "values_all_missing" : "values_mix_number_forms"}:${definition.id}`);
    // A selector such as [classId=common] has to stand at the same position in every row, because the output holds one field.
    const places = [...new Set(cells.flatMap(({ place }) => place ?? []))];
    if (places.length > 1) fail(`field_moves:${definition.id}:${places.slice(0, 2).join(":")}`);
    const { id, label, role = "note", unit = view.unit ?? null } = definition;
    const field = places[0] ?? definition.field;
    if (!definition.text && unit === null) fail(`unit_missing:${id}`);
    const shared = { id, label, role, unit: definition.text ? null : unit, list, field };
    return { values, item: kind === "series" ? { ...shared, number: forms[0], opening: definition.opening ?? true } : { ...shared, value: forms[0] } };
  });
  const series = collect(view.series ?? [], "series");
  const columns = collect(view.columns ?? [], "columns");
  const levels = (view.levels ?? []).map(({ id, label, unit = view.unit, value }) => {
    const { text, source, place } = statement(value);
    return { id, label, unit, value: text, source, place };
  });

  const known = { ...model.units, ...view.units };
  const used = new Set([view.unit, ...[...series, ...columns].map(({ item }) => item.unit), ...levels.map((level) => level.unit)].filter((unit) => unit));
  const units = [...used].map((label) => ({ label, stated: (known[label] ?? fail(`unit_unknown:${label}`)).map(statement) }));

  const test = view.test ?? model.test;
  const outcome = test.outcome === null ? null : statement(test.outcome);
  const data = view.data ?? model.data;
  const { names, repeats, unit, label, kind } = view.order;
  const { order } = view.lists[0];
  const nameOf = (row) => {
    if (names === undefined) return {};
    if (typeof names === "object") return { name: names[row.order] ?? fail(`name_missing:${row.order}`) };
    const list = row.entries.findIndex((entry) => entry !== null);
    return { name: names.replace(/\{([^}]+)\}/g, (_whole, field) => read(row.entries[list], { field }, list).value ?? fail(`name_field_missing:${field}`)) };
  };
  if (typeof names === "object") for (const key of Object.keys(names)) if (!joined.some((row) => row.order === key)) fail(`name_not_used:${key}`);

  const built = {
    id: view.id, title: view.title, shows: view.shows, doesNotShow: view.doesNotShow, form: view.form, unit: view.unit ?? null, units,
    order: {
      label, kind, unit: unit ?? null, from: typeof order === "string" ? "field" : order.key ? "key" : "position",
      field: typeof order === "string" ? order : null, first: order.position ?? null, repeats: repeats ?? null,
    },
    lists: lists.map(({ definition, file, place, recorded }, index) => ({
      source: file.id, place, recorded, kept: joined.filter(({ entries }) => entries[index] !== null).length, subset: definition.subset ?? null,
    })),
    series: series.map(({ item }) => item), columns: columns.map(({ item }) => item), levels,
    periods: view.periods ?? null, missing: view.missing ?? null,
    test: {
      name: test.name, recorded: outcome?.text ?? null, outcome: ["not_run", "blocked", "failed", "passed", "inconclusive"].includes(outcome?.text) ? outcome.text : null,
      source: outcome?.source ?? null, place: outcome?.place ?? null, note: test.note ?? null, because: (test.because ?? []).map(statement),
    },
    data: { label: data.label, stated: data.stated === null ? null : statement(data.stated) },
    rows: joined.map((row, index) => ({
      order: row.order, ...nameOf(row), at: row.entries.map((entry) => entry?.at ?? null),
      values: series.map(({ values }) => values[index]), cells: columns.map(({ values }) => values[index]),
    })),
  };
  const cited = new Set([...built.lists, ...levels, ...units.flatMap((item) => item.stated), ...built.test.because, built.test, built.data.stated].flatMap((item) => item?.source ?? []));
  const sources = Object.keys(model.files).filter((id) => cited.has(id)).map((id) => ({ id, path: open(id).path, sha256: open(id).sha256 }));
  const { units: builtUnits, order: builtOrder, ...rest } = built;
  const { id, title, shows, doesNotShow, form, unit: axis, ...after } = rest;
  return { id, title, shows, doesNotShow, form, unit: axis, units: builtUnits, order: builtOrder, sources, ...after };
}

/* ---------- all models ---------- */

const readCommitted = (path) => readFileSync(join(repository, path), "utf8");

/** Every chart file as an object, by model id. `read` gives the text of a repository path. */
export function buildModelCharts(read = readCommitted, definitions = parseDefinitions(JSON.parse(read(DEFINITIONS_PATH)))) {
  const slugs = new Map(JSON.parse(read(REGISTER_PATH)).models.map((row) => [row.experimentId, row.slug]));
  return Object.fromEntries(Object.entries(definitions.models).map(([id, model]) => {
    const refuse = (reason) => { throw new Error(`model_charts:${id}:${reason}`); };
    const slug = slugs.get(id) ?? refuse("model_not_in_register");
    const files = new Map();
    const open = (name) => {
      if (files.has(name)) return files.get(name);
      const file = Object.hasOwn(model.files, name) ? model.files[name] : refuse(`file_not_named:${name}`);
      let text;
      try { text = read(file.path); } catch { refuse(`source_missing:${file.path}`); }
      // ECB, USDA and NOAA values are not cleared for display.
      if (/\b(ECB|USDA|NOAA)\b/.test(text)) refuse(`source_not_cleared:${file.path}`);
      const root = parseExact(text);
      const owner = file.names === undefined ? file.path : recordedText(follow(root, file.names).value ?? null);
      if (!new RegExp(`(?<![a-z])gf-?m${id.slice(4)}(?!\\d)`, "i").test(owner ?? "")) refuse(`source_of_another_model:${file.path}`);
      files.set(name, { id: name, path: file.path, sha256: createHash("sha256").update(text).digest("hex"), root });
      return files.get(name);
    };
    const views = model.views.map((view) => buildView(view, model, open, (reason) => refuse(`${view.id}:${reason}`)));
    for (const name of Object.keys(model.files)) if (!files.has(name)) refuse(`file_not_used:${name}`);
    return [id, parseModelCharts({ schema: CHART_SCHEMA, model: id, slug, views }, id)];
  }));
}

/** The text of one chart file: indented, with every row on one line. */
export function chartText(charts) {
  const rows = [];
  const outline = { ...charts, views: charts.views.map((view) => ({ ...view, rows: view.rows.map((row) => `row ${rows.push(JSON.stringify(row)) - 1}`) })) };
  return `${JSON.stringify(outline, null, 2).replace(/^( +)"row (\d+)"/gm, (_whole, space, index) => `${space}${rows[Number(index)]}`)}\n`;
}

/** Counts for the printed totals. They are counted here and written nowhere else. */
export function chartTotals(all) {
  const views = Object.values(all).flatMap((charts) => charts.views);
  const values = views.flatMap((view) => view.rows.flatMap((row) => [...row.values, ...row.cells]));
  const form = (name) => views.filter((view) => view.form === name).length;
  return {
    models: Object.keys(all).length, views: views.length, lines: form("line"), bars: form("bars"), tables: form("table"),
    rows: views.reduce((sum, view) => sum + view.rows.length, 0), values: values.filter((value) => value !== null).length,
    missing: values.filter((value) => value === null).length,
    sources: new Set(views.flatMap((view) => view.sources.map((source) => source.path))).size,
  };
}

/** The first difference between the committed folder and the built files, or null. */
export function staleChart(all, committed, read) {
  const wanted = Object.fromEntries(Object.entries(all).map(([model, charts]) => [chartFile(model), chartText(charts)]));
  const extra = committed.find((name) => name.endsWith(".json") && !Object.hasOwn(wanted, name));
  if (extra) return `unexpected:${extra}`;
  for (const [name, text] of Object.entries(wanted)) {
    if (!committed.includes(name)) return `missing:${name}`;
    if (read(name) !== text) return `stale:${name}`;
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = join(repository, CHARTS_FOLDER);
  const all = buildModelCharts();
  const committed = existsSync(folder) ? readdirSync(folder) : [];
  if (process.argv.includes("--check")) {
    const difference = staleChart(all, committed, (name) => readFileSync(join(folder, name), "utf8"));
    if (difference) throw new Error(`model_charts_${difference}`);
  } else {
    mkdirSync(folder, { recursive: true });
    for (const name of committed) if (name.endsWith(".json") && !Object.keys(all).some((model) => chartFile(model) === name)) rmSync(join(folder, name));
    for (const [model, charts] of Object.entries(all)) writeFileSync(join(folder, chartFile(model)), chartText(charts));
  }
  const totals = chartTotals(all);
  const bytes = Object.values(all).reduce((sum, charts) => sum + Buffer.byteLength(chartText(charts)), 0);
  console.log(`${process.argv.includes("--check") ? "checked" : "wrote"} ${totals.models} models: ${totals.views} views (${totals.lines} lines, ${totals.bars} bars, ${totals.tables} tables), ` +
    `${totals.rows} rows, ${totals.values} values, ${totals.missing} missing, ${totals.sources} source files, ${bytes} bytes`);
}
