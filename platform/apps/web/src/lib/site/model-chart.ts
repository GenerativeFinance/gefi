/**
 * Drawing rules for the recorded rows on a model page: which rows are chosen, the axis, the points and bars, the text
 * summary, the table and the CSV text. Pure functions without React or file access, so the server, the browser and the
 * tests use the same rules. The rows come from `model-charts/index.ts`; this module never loads them.
 *
 * A recorded value is a text with the digits of its file: a decimal ("0.10", "1e-17") or an exact fraction ("31/470").
 * Comparisons are exact. `drawnNumber` turns a value into a screen number and is used for positions only. Every value
 * that is printed is the recorded text itself.
 *
 * A missing value is null. It is a gap in a line, an empty place among the bars and the word "missing" in a text. It is
 * never zero.
 */
import type { EvidenceOutcome } from "@gefi/schemas";

export const CHART_SCHEMA = "gefi.web.model-charts.v1";
/** The most rows one view may hold. */
export const MOST_ROWS = 400;
export const MISSING = "missing";
/** The data label of a view whose record says that its data is made up. */
export const MADE_UP_DATA = "Made-up (synthetic) data";
/** The data label of a view whose record says nothing about where its data comes from. */
export const ORIGIN_NOT_STATED = "The record does not state the origin of its data";

/** `line` needs a real order. `bars` is for separate cases or bands. `table` is the only form that may mix units. */
export type ChartForm = "line" | "bars" | "table";
/**
 * What the rows are ordered by. `step` is a whole-number count such as a week or a year number, `size` any other
 * quantity, `probability` a number from 0 to 1, and `name` a set of named cases without an order.
 */
export type OrderKind = "date" | "month" | "quarter" | "step" | "size" | "probability" | "name";
/**
 * `input`: given to the model. `result`: calculated by the model. `actual`: what the result was checked against.
 * `comparison`: a simpler method on the same data. `limit`: a recorded limit, floor or target.
 */
export type ChartRole = "input" | "result" | "actual" | "comparison" | "limit";
export type ChartScale = "zero" | "fit";
export type NumberForm = "decimal" | "fraction";

export type ChartSourceFile = Readonly<{ id: string; path: string; sha256: string }>;
/** A text copied from a record, with the file and the place it stands in. */
export type ChartStatement = Readonly<{ text: string; source: string; place: string }>;
/**
 * A unit in plain words and the recorded texts that state it. An empty list means that no text of the record states the
 * unit. Then the name of the field, or the way the record counts, is the only sign of it.
 */
export type ChartUnit = Readonly<{ label: string; stated: readonly ChartStatement[] }>;
export type ChartOrder = Readonly<{
  label: string;
  kind: OrderKind;
  /** The noun in a sentence: "week" gives "at week 3", "US cents" gives "at 200 US cents". Null for dates and names. */
  unit: string | null;
  /** Where the order value stands in the first list that has the row: a field, the key of the row, or its position. */
  from: "field" | "key" | "position";
  /** The field of the order value, or null when `from` is not "field". */
  field: string | null;
  /** The number of the first entry of the recorded list when `from` is "position". */
  first: number | null;
  /** One sentence that explains order values that stand on more than one row, or null when none does. */
  repeats: string | null;
}>;
/** A recorded list of rows. `recorded` counts the rows in the file and `kept` the rows this view uses. */
export type ChartList = Readonly<{ source: string; place: string; recorded: number; kept: number; subset: string | null }>;
export type ChartSeries = Readonly<{
  id: string; label: string; role: ChartRole; unit: string; list: number; field: string; number: NumberForm;
  /** True when the series is drawn before a visitor chooses anything. */
  opening: boolean;
}>;
/** A value that stands in the table and in the CSV text and is never drawn. A text column has no unit. */
export type ChartColumn = Readonly<{
  id: string; label: string; role: ChartRole | "note"; unit: string | null; list: number; field: string; value: NumberForm | "text";
}>;
/** One recorded value drawn straight across the chart, such as a required minimum. */
export type ChartLevel = Readonly<{ id: string; label: string; unit: string; value: string; source: string; place: string }>;
/** The ready periods of a view: calendar parts of the order value, blocks of rows, or runs of one recorded text. */
export type ChartPeriods =
  | Readonly<{ by: "year" }> | Readonly<{ by: "month" }>
  | Readonly<{ by: "rows"; rows: number }> | Readonly<{ by: "column"; column: string }>;
export type ChartRow = Readonly<{
  /** The recorded order value. */
  order: string;
  /** A plain name for the row, where the order value alone is not clear. */
  name?: string;
  /** The place of this row in each list of the view: a position from 0, a key, or null when the list has no such row. */
  at: readonly (number | string | null)[];
  values: readonly (string | null)[];
  cells: readonly (string | null)[];
}>;
export type ChartTest = Readonly<{
  name: string;
  /** The recorded text about the outcome, word for word, or null when the record holds none. */
  recorded: string | null;
  /** The same text when it is one of the platform's outcome words, otherwise null. */
  outcome: EvidenceOutcome | null;
  source: string | null;
  place: string | null;
  /** One plain sentence, required for every test without the recorded outcome "passed". */
  note: string | null;
  /** The recorded texts that the note rests on. */
  because: readonly ChartStatement[];
}>;
export type ChartData = Readonly<{ label: string; stated: ChartStatement | null }>;
export type ChartView = Readonly<{
  id: string;
  title: string;
  /** One sentence on what the view shows, and one on what it does not show. */
  shows: string;
  doesNotShow: string;
  form: ChartForm;
  /** The one unit of the value axis, or null for a table. */
  unit: string | null;
  units: readonly ChartUnit[];
  order: ChartOrder;
  sources: readonly ChartSourceFile[];
  lists: readonly ChartList[];
  series: readonly ChartSeries[];
  columns: readonly ChartColumn[];
  levels: readonly ChartLevel[];
  periods: ChartPeriods | null;
  /** One sentence on why values are missing, or null when none is. */
  missing: string | null;
  test: ChartTest;
  data: ChartData;
  rows: readonly ChartRow[];
}>;
export type ModelCharts = Readonly<{ schema: typeof CHART_SCHEMA; model: string; slug: string; views: readonly ChartView[] }>;

/* ---------- exact values ---------- */

type Exact = Readonly<{ top: bigint; bottom: bigint }>;
const DECIMAL = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d{1,4}))?$/;
const FRACTION = /^(-?(?:0|[1-9]\d*))\/([1-9]\d*)$/;

export function numberForm(text: string): NumberForm | null {
  return DECIMAL.test(text) ? "decimal" : FRACTION.test(text) ? "fraction" : null;
}

function exact(text: string): Exact {
  const fraction = FRACTION.exec(text);
  if (fraction) return { top: BigInt(fraction[1]), bottom: BigInt(fraction[2]) };
  const decimal = DECIMAL.exec(text);
  if (!decimal) throw new Error(`chart_value_not_a_number:${text}`);
  const [, sign, integer, part = "", power = "0"] = decimal;
  const digits = BigInt(`${sign}${integer}${part}`);
  const shift = Number(power) - part.length;
  return shift < 0 ? { top: digits, bottom: 10n ** BigInt(-shift) } : { top: digits * 10n ** BigInt(shift), bottom: 1n };
}

const minus = (a: Exact, b: Exact): Exact => ({ top: a.top * b.bottom - b.top * a.bottom, bottom: a.bottom * b.bottom });
const signOf = (value: bigint) => value < 0n ? -1 : value > 0n ? 1 : 0;

/** The nearest screen number: the quotient to twenty digits, read as a decimal. */
function screenNumber({ top, bottom }: Exact): number {
  if (top === 0n) return 0;
  const size = top < 0n ? -top : top;
  const shift = bottom.toString().length - size.toString().length + 20;
  const digits = shift < 0 ? size / (bottom * 10n ** BigInt(-shift)) : size * 10n ** BigInt(shift) / bottom;
  return Number(`${top < 0n ? "-" : ""}${digits}e${-shift}`);
}

/** Exact order of two recorded values: -1, 0 or 1. "0.1", "0.10" and "1/10" are equal. */
export const compareValues = (a: string, b: string): number => signOf(minus(exact(a), exact(b)).top);
/** A recorded value as a screen number, for positions only. Never print it. */
export const drawnNumber = (text: string): number => {
  const form = numberForm(text);
  const value = form === "fraction" ? screenNumber(exact(text)) : form === "decimal" ? Number(text) : NaN;
  if (!Number.isFinite(value)) throw new Error(`chart_value_cannot_be_drawn:${text}`);
  return value === 0 ? 0 : value;
};
/** The exact recorded text, or the word "missing". */
export const valueText = (value: string | null): string => value ?? MISSING;
/** One sentence to print beside a view that holds exact fractions, or null when it holds decimals only. */
export const fractionNote = (view: ChartView): string | null =>
  view.series.some((item) => item.number === "fraction") || view.columns.some((item) => item.value === "fraction")
    ? "Values with a slash are exact fractions, as recorded: 1/4 is the same as 0.25." : null;

/* ---------- order values ---------- */

const DAY = 86_400_000;
const whole = (value: number): Exact => ({ top: BigInt(value), bottom: 1n });

/** The order value on a scale of its kind: days, months, quarters or the number itself. A name has no scale. */
function orderNumber(kind: OrderKind, text: string): Exact {
  const wrong = () => new Error(`chart_order_value_wrong:${kind}:${text}`);
  if (kind === "date") {
    const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
    if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text) throw wrong();
    return whole(time / DAY);
  }
  if (kind === "month") {
    const parts = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(text);
    if (!parts) throw wrong();
    return whole(Number(parts[1]) * 12 + Number(parts[2]) - 1);
  }
  if (kind === "quarter") {
    const parts = /^(\d{4})Q([1-4])$/.exec(text);
    if (!parts) throw wrong();
    return whole(Number(parts[1]) * 4 + Number(parts[2]) - 1);
  }
  if (kind === "name" || numberForm(text) === null || (kind === "step" && !/^-?\d+$/.test(text))) throw wrong();
  const value = exact(text);
  if (kind === "probability" && (value.top < 0n || value.top > value.bottom)) throw wrong();
  return value;
}

/** Exact order of two order values of one kind: -1, 0 or 1. Names have no order and are refused. */
export const compareOrder = (kind: OrderKind, a: string, b: string): number => signOf(minus(orderNumber(kind, a), orderNumber(kind, b)).top);

/** The text that stands on the order axis and in the first column. */
export const orderText = (row: ChartRow): string => row.name ?? row.order;

/** The unit to print beside the name of the order, or null where it has none or its name says it already, as in "Week after the forecast date". */
export const orderUnit = ({ order: { kind, label, unit } }: ChartView): string | null =>
  kind === "size" || (unit !== null && !label.toLowerCase().includes(unit.toLowerCase())) ? unit : null;

/** The order value inside a sentence: "on 2026-01-31", "at week 3", "at 200 US cents", "for No hire". */
export function orderPhrase(view: ChartView, row: ChartRow): string {
  const { kind, unit } = view.order;
  if (row.name !== undefined || kind === "name") return `for ${orderText(row)}`;
  if (kind === "date") return `on ${row.order}`;
  if (kind === "month" || kind === "quarter") return `in ${row.order}`;
  return kind === "size" ? `at ${row.order}${unit ? ` ${unit}` : ""}` : `at ${unit ? `${unit} ` : ""}${row.order}`;
}

/* ---------- where a value stands ---------- */

export type ChartSource = Readonly<{ path: string; sha256: string; place: string }>;

const step = (at: number | string) => typeof at === "number" ? `[${at}]` : /^[A-Za-z_]\w*$/.test(at) ? `.${at}` : `[${JSON.stringify(at)}]`;
/** Joins a list place, a row and a field: "cases[0].points", 1 and "closingMinor" give "cases[0].points[1].closingMinor". */
export function joinPlace(list: string, at: number | string, field: string): string {
  const place = `${list}${step(at)}${field === "" || field.startsWith("[") ? "" : "."}${field}`;
  return place.startsWith(".") ? place.slice(1) : place;
}

const sourceFile = (view: ChartView, id: string): ChartSourceFile => {
  const file = view.sources.find((item) => item.id === id);
  if (!file) throw new Error(`chart_source_unknown:${view.id}:${id}`);
  return file;
};

/** The file, the sha256 and the exact place of one series or column value. Null when its list has no row here. */
export function valueSource(view: ChartView, row: ChartRow, item: Readonly<{ list: number; field: string }>): ChartSource | null {
  const at = row.at[item.list];
  if (at === null || at === undefined) return null;
  const { source, place } = view.lists[item.list];
  const { path, sha256 } = sourceFile(view, source);
  return { path, sha256, place: joinPlace(place, at, item.field) };
}

/** The file, the sha256 and the place of the order value of a row, in the first list that has the row. */
export const orderSource = (view: ChartView, row: ChartRow): ChartSource | null =>
  valueSource(view, row, { list: row.at.findIndex((at) => at !== null), field: view.order.field ?? "" });

/** The file, the sha256 and the place of a level, a unit, a test outcome or a data statement. */
export function statementSource(view: ChartView, statement: Readonly<{ source: string; place: string }>): ChartSource {
  const { path, sha256 } = sourceFile(view, statement.source);
  return { path, sha256, place: statement.place };
}

const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
/** Which recorded entries of a list the view uses: "All 5 recorded entries." or "8 of 96 recorded entries: only growth in region SYN-A." */
export function listText(list: ChartList): string {
  return list.subset === null ? `All ${list.recorded} recorded entries.` : `${list.kept} of ${list.recorded} recorded entries: ${list.subset}`;
}

/**
 * One to three plain sentences to print beside the outcome of the test: what "passed" means, or the note that says why the
 * test did not pass or has no recorded outcome. A passed test can have a note too, such as an earlier attempt that failed.
 */
export function outcomeMeans(view: ChartView): string {
  const { outcome, note } = view.test;
  if (outcome !== "passed") return note ?? "The record does not state an outcome.";
  const cases = view.data.stated === null ? "small cases whose origin the record does not state" : "small made-up cases";
  const passed = `Passed means that the recorded checks agreed on ${cases}. It does not mean that the model is right about real data or ready to use.`;
  return note === null ? passed : `${passed} ${note}`;
}

/* ---------- the rules every view must keep ---------- */

const ONE_SENTENCE = /^[A-Z][^\n]*[^.\s]\.$/;
const oneSentence = (text: string) => ONE_SENTENCE.test(text) && !/[.!?]["')]?\s+[A-Z]/.test(text);
const repeated = (texts: readonly string[]) => texts.filter((text, index) => texts.indexOf(text) !== index);

/**
 * Every rule that a view breaks, as short codes, or an empty list. The build script, the loader and the tests use this
 * one list: a line needs an ordered field that really is in order, a drawn view has one unit, a missing value is
 * explained, a subset is named, an input is labelled as an input and a test that did not pass says why.
 */
export function viewProblems(view: ChartView): string[] {
  const problems: string[] = [];
  const need = (kept: boolean, problem: string) => { if (!kept) problems.push(problem); };
  const { series, columns, lists, rows, order, levels, units, sources, test, data } = view;

  need(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(view.id), "id_shape");
  need(/^[A-Z][^\n]*[^.\s]$/.test(view.title), "title_shape");
  need(oneSentence(view.shows), "text_not_one_sentence:shows");
  need(oneSentence(view.doesNotShow), "text_not_one_sentence:doesNotShow");
  for (const [name, text] of [["missing", view.missing], ["repeats", order.repeats], ["note", test.note]] as const) {
    need(text === null || oneSentence(text), `text_not_one_sentence:${name}`);
  }

  need(rows.length > 0, "no_rows");
  need(rows.length <= MOST_ROWS, `too_many_rows:${rows.length}`);
  for (const [name, ids] of [["series", series], ["columns", columns], ["levels", levels], ["sources", sources]] as const) {
    for (const id of new Set(repeated(ids.map((item) => item.id)))) problems.push(`id_repeats:${name}:${id}`);
  }
  for (const id of new Set(repeated([...series, ...columns].map((item) => item.label)))) problems.push(`label_repeats:${id}`);
  // A label and its unit are printed as "label (unit)", so neither holds brackets of its own.
  for (const label of [order.label, ...[...series, ...columns, ...levels].map((item) => item.label)]) need(/^[A-Z][^()\n]*[^()\s.:]$/.test(label), `label_shape:${label}`);
  for (const { label } of units) need(/^[^()\n]*[^()\s.:]$/.test(label), `unit_shape:${label}`);

  const known = new Set(sources.map((source) => source.id));
  const statements = [
    ...units.flatMap((unit) => unit.stated), ...test.because, ...(data.stated ? [data.stated] : []), ...lists, ...levels,
    ...(test.source === null ? [] : [{ source: test.source }]),
  ];
  for (const id of new Set(statements.map((item) => item.source))) need(known.has(id), `source_unknown:${id}`);
  for (const id of known) need(statements.some((item) => item.source === id), `source_not_used:${id}`);
  for (const { path } of sources) need(/^platform\/(?!.*\.\.)[\w./-]+\.json$/.test(path) && !path.includes("_models"), `source_path:${path}`);

  lists.forEach((list, index) => {
    const kept = rows.filter((row) => row.at[index] !== null).length;
    need(list.kept === kept, `list_count:${index}`);
    need(list.kept <= list.recorded, `list_longer_than_source:${index}`);
    need((list.subset !== null) === (list.kept < list.recorded), list.subset === null ? `subset_not_named:${index}` : `subset_named_without_need:${index}`);
    need(list.subset === null || /^only [^\n]*[^.\s]\.$/.test(list.subset), `subset_shape:${index}`);
    need(index === 0 || [...series, ...columns].some((item) => item.list === index), `list_not_used:${index}`);
  });
  for (const item of [...series, ...columns]) need(item.list in lists, `list_unknown:${item.id}`);

  const labels = new Set(units.map((unit) => unit.label));
  const used = new Set([...series, ...columns, ...levels].flatMap((item) => item.unit === null ? [] : [item.unit]));
  for (const label of used) need(labels.has(label), `unit_unknown:${label}`);
  for (const label of labels) need(used.has(label), `unit_not_used:${label}`);
  if (view.form === "table") {
    need(view.unit === null, "table_with_axis_unit");
    need(series.length === 0 && levels.length === 0 && view.periods === null && columns.length > 0, "table_holds_columns_only");
  } else {
    need(view.unit !== null, "axis_unit_missing");
    need(series.length > 0 && series.some((item) => item.opening), "nothing_drawn_at_first");
    for (const item of [...series, ...levels]) need(item.unit === view.unit, `mixed_units:${item.id}`);
  }
  for (const item of columns) need((item.value === "text") === (item.unit === null), `column_unit:${item.id}`);
  for (const item of [...series, ...columns]) need(item.role !== "input" || /\binputs?\b/i.test(item.label), `input_not_labelled:${item.id}`);
  for (const item of levels) need(numberForm(item.value) !== null, `level_value:${item.id}`);

  let gaps = 0;
  rows.forEach((row, index) => {
    need(row.values.length === series.length && row.cells.length === columns.length && row.at.length === lists.length, `row_shape:${index}`);
    need(row.at.some((at) => at !== null), `row_without_source:${index}`);
    const check = (value: string | null | undefined, form: NumberForm | "text", list: number, id: string) => {
      if (value === null || value === undefined) gaps += 1;
      else need(row.at[list] !== null && (form === "text" ? value.trim() !== "" : numberForm(value) === form), `value_form:${index}:${id}`);
    };
    series.forEach((item, at) => check(row.values[at], item.number, item.list, item.id));
    columns.forEach((item, at) => check(row.cells[at], item.value, item.list, item.id));
  });
  need((view.missing !== null) === (gaps > 0), gaps > 0 ? "missing_not_explained" : "missing_explained_without_need");
  // A spreadsheet runs a text that starts like this as a formula.
  const texts = rows.flatMap((row) => [row.name, order.kind === "name" ? row.order : null, ...row.cells.filter((_cell, at) => columns[at]?.value === "text")]);
  for (const text of new Set(texts)) need(!/^[=+\-@\t\r]/.test(text ?? ""), `text_starts_like_a_formula:${text}`);

  need((order.from === "field") === (order.field !== null) && (order.from === "position") === (order.first !== null), "order_origin");
  if (order.kind === "name") {
    need(view.form !== "line", "line_without_order");
    need(order.repeats === null, "repeats_without_order");
    for (const text of new Set(repeated(rows.map(orderText)))) problems.push(`name_repeats:${text}`);
  } else {
    let ties = 0;
    let readable = true;
    for (const row of rows) {
      try { orderNumber(order.kind, row.order); } catch { readable = false; problems.push(`order_value:${row.order}`); }
    }
    for (let index = 1; readable && index < rows.length; index += 1) {
      const way = compareOrder(order.kind, rows[index - 1].order, rows[index].order);
      need(way <= 0, `${view.form}_out_of_order:${index}`);
      if (way === 0) ties += 1;
    }
    need((order.repeats !== null) === (ties > 0), ties > 0 ? "repeats_not_explained" : "repeats_explained_without_need");
    need(view.form !== "line" || rows.length > 1, "line_with_one_row");
  }

  const { periods } = view;
  if (periods?.by === "column") {
    const at = columns.findIndex((item) => item.id === periods.column);
    const texts = at < 0 ? [] : rows.map((row) => valueText(row.cells[at] ?? null)).filter((text, index, all) => text !== all[index - 1]);
    need(at >= 0 && repeated(texts).length === 0, `period_column:${periods.column}`);
  } else if (periods?.by === "rows") need(Number.isInteger(periods.rows) && periods.rows > 0, "period_rows");
  else if (periods) need(order.kind === "date" || (periods.by === "year" && (order.kind === "month" || order.kind === "quarter")), "period_calendar");

  const passed = test.outcome === "passed";
  need((test.recorded === null) === (test.source === null) && (test.source === null) === (test.place === null), "test_source");
  need(test.outcome === null || test.outcome === test.recorded, "test_outcome");
  need(passed || test.note !== null, "test_note_missing");
  need(test.note === null || test.outcome === null || test.because.length > 0, "test_reason_missing");

  need(data.stated !== null || data.label === ORIGIN_NOT_STATED, "origin_not_stated_label");
  need(data.stated === null || data.label !== ORIGIN_NOT_STATED, "origin_stated_label");
  need(data.stated === null || !/synthetic|fictional|invented|generated|authored/i.test(data.stated.text) || /made-up/i.test(data.label), "made_up_label_missing");
  return problems;
}

/* ---------- choosing rows ---------- */

export type ChartPeriod = Readonly<{ id: string; label: string; first: number; last: number }>;
export type ChartChoice = Readonly<{ series: readonly string[]; period: string; scale: ChartScale }>;
/** The chosen part of a view. Every drawing function reads this and nothing else. */
export type ChartSelection = Readonly<{
  view: ChartView;
  /** Positions of the chosen series in `view.series`, in the order of the view, whatever order they were chosen in. */
  series: readonly number[];
  period: ChartPeriod;
  scale: ChartScale;
  rows: readonly ChartRow[];
}>;

/** The periods a visitor can choose. The first is always every row; there are no others when the view names none. */
export function periodsOf(view: ChartView): readonly ChartPeriod[] {
  const { rows, periods, columns } = view;
  // A name such as "0.02 to 0.05" cannot stand at the end of a range, so named rows are counted.
  const named = view.order.kind === "name" || rows.some((row) => row.name !== undefined);
  const span = (first: number, last: number) => first === last ? (named ? `Row ${first + 1}` : rows[first].order)
    : named ? `Rows ${first + 1} to ${last + 1}` : `${rows[first].order} to ${rows[last].order}`;
  const all: ChartPeriod = {
    id: "all", first: 0, last: rows.length - 1, label: named ? `All ${counted(rows.length, "row")}` : `All: ${span(0, rows.length - 1)}`,
  };
  if (periods === null) return [all];
  const column = periods.by === "column" ? columns.findIndex((item) => item.id === periods.column) : -1;
  const part = (row: ChartRow, index: number) => periods.by === "year" ? row.order.slice(0, 4) : periods.by === "month" ? row.order.slice(0, 7)
    : periods.by === "rows" ? `rows-${Math.floor(index / periods.rows) + 1}` : valueText(row.cells[column]);
  const found: { id: string; label: string; first: number; last: number }[] = [];
  rows.forEach((row, index) => {
    const id = part(row, index);
    const last = found.at(-1);
    if (last?.id === id) last.last = index;
    else found.push({ id, label: id, first: index, last: index });
  });
  if (found.length < 2) return [all];
  return [all, ...found.map((period) => ({
    ...period,
    label: periods.by === "rows" ? span(period.first, period.last) : periods.by === "column" ? `${columns[column].label}: ${period.id}` : period.id,
  }))];
}

/** The scales a visitor can choose. Bars always start at zero, because their length is the value. */
export const scalesOf = (view: ChartView): readonly ChartScale[] => view.form === "line" ? ["zero", "fit"] : ["zero"];

/** What is shown before a visitor chooses anything: the opening series, every row, and an axis from zero. */
export const openingChoice = (view: ChartView): ChartChoice =>
  ({ series: view.series.filter((item) => item.opening).map((item) => item.id), period: "all", scale: "zero" });

/** The rows of a choice. Left-out parts take the opening choice. An unknown series, period or scale is refused. */
export function selectRows(view: ChartView, choice: Partial<ChartChoice> = {}): ChartSelection {
  const wanted = { ...openingChoice(view), ...choice };
  for (const id of wanted.series) if (!view.series.some((item) => item.id === id)) throw new Error(`chart_series_unknown:${view.id}:${id}`);
  const period = periodsOf(view).find((item) => item.id === wanted.period);
  if (!period) throw new Error(`chart_period_unknown:${view.id}:${wanted.period}`);
  if (!scalesOf(view).includes(wanted.scale)) throw new Error(`chart_scale_not_allowed:${view.id}:${wanted.scale}`);
  return {
    view, period, scale: wanted.scale,
    series: view.series.flatMap((item, index) => wanted.series.includes(item.id) ? [index] : []),
    rows: view.rows.slice(period.first, period.last + 1),
  };
}

/** What stands on one row: where the row is, and the text and source of every chosen series and every column. */
export type ChartReading = Readonly<{
  order: string;
  phrase: string;
  values: readonly Readonly<{ id: string; label: string; unit: string | null; text: string; source: ChartSource | null }>[];
}>;

/** One selected row in words, for stepping from point to point and for the box beside a pointer. */
export function readRow(selection: ChartSelection, index: number): ChartReading {
  const { view, rows, series } = selection;
  const row = rows[index];
  if (!row) throw new Error(`chart_row_unknown:${view.id}:${index}`);
  const say = (item: ChartSeries | ChartColumn, value: string | null) =>
    ({ id: item.id, label: item.label, unit: item.unit, text: valueText(value), source: valueSource(view, row, item) });
  return {
    order: orderText(row), phrase: orderPhrase(view, row),
    values: [...series.map((at) => say(view.series[at], row.values[at])), ...view.columns.map((column, at) => say(column, row.cells[at]))],
  };
}

/* ---------- axes ---------- */

export type ChartTick = Readonly<{ value: number; text: string }>;
export type ChartAxis = Readonly<{
  min: number; max: number; ticks: readonly ChartTick[]; scale: ChartScale;
  /** One sentence that always names the scale. Print it beside the chart. */
  scaleText: string;
}>;

/** A tick step of 1, 2 or 5 times a power of ten that crosses `range` in about `count` steps, or never in more. */
function roundStep(range: number, count: number, neverMore = false): Readonly<{ digit: number; power: number }> {
  const [head, power] = (range / count).toExponential().split("e").map(Number);
  // Between two round steps the nearer one wins, measured as a ratio.
  const [one, two, five] = neverMore ? [1, 2, 5] : [Math.sqrt(2), Math.sqrt(10), Math.sqrt(50)];
  return head <= one ? { digit: 1, power } : head <= two ? { digit: 2, power } : head <= five ? { digit: 5, power } : { digit: 1, power: power + 1 };
}

/** `steps` times the tick step, as a plain number text. Whole numbers of steps keep binary rounding out of the text. */
function tickText(steps: number, power: number): string {
  if (steps === 0) return "0";
  const sign = steps < 0 ? "-" : "";
  const digits = String(Math.abs(steps));
  if (power > 11 || power < -9) {
    const kept = digits.replace(/0+$/, "");
    return `${sign}${kept[0]}${kept.length > 1 ? `.${kept.slice(1)}` : ""}e${power + digits.length - 1}`;
  }
  const grouped = (text: string) => text.replace(/\B(?=(\d{3})+$)/g, ",");
  if (power >= 0) return `${sign}${grouped(`${digits}${"0".repeat(power)}`)}`;
  const padded = digits.padStart(1 - power, "0");
  return `${sign}${grouped(padded.slice(0, power))}.${padded.slice(power)}`;
}

/**
 * The value axis of a selection: a round range that holds every chosen value and every level, with round ticks. Scale
 * "zero" always includes zero. Scale "fit" holds only the values, and `scaleText` says so.
 */
export function valueAxis(selection: ChartSelection, count = 5): ChartAxis {
  const { view, scale } = selection;
  const values = [
    ...selection.rows.flatMap((row) => selection.series.flatMap((at) => row.values[at] === null ? [] : [drawnNumber(row.values[at])])),
    ...view.levels.map((level) => drawnNumber(level.value)),
  ];
  if (scale === "zero" || values.length === 0) values.push(0);
  let low = Math.min(...values);
  let high = Math.max(...values);
  const size = Math.max(Math.abs(low), Math.abs(high));
  // Equal values, or values that differ only past the twelfth digit, still get an axis with room around them.
  if (high - low <= size * 1e-12) {
    const room = size === 0 ? 1 : size / 10;
    if (scale === "fit") low -= room;
    high += room;
  }
  if (!Number.isFinite(high - low)) throw new Error(`chart_range_cannot_be_drawn:${view.id}`);
  const { digit, power } = roundStep(high - low, count);
  const length = Number(`${digit}e${power}`);
  // A value that stands on a tick may miss it by one binary digit. That must not add an empty step.
  const first = Math.floor(low / length + 1e-9);
  const last = Math.max(Math.ceil(high / length - 1e-9), first + 1);
  const ticks = Array.from({ length: last - first + 1 }, (_, index) => {
    const steps = (first + index) * digit;
    return { value: Number(`${steps}e${power}`), text: tickText(steps, power) };
  });
  const range = `from ${ticks[0].text} to ${ticks[ticks.length - 1].text}`;
  const scaleText = scale === "zero" ? `The value axis includes zero and runs ${range}.`
    : `The value axis is fitted to the values and runs ${range}, so ${first <= 0 && last >= 0 ? "it includes zero" : "it does not start at zero"}.`;
  return { min: ticks[0].value, max: ticks[ticks.length - 1].value, ticks, scale, scaleText };
}

export type OrderTick = Readonly<{ row: number; position: number; text: string }>;
export type OrderAxis = Readonly<{
  /** One place from 0 to 1 for each selected row. */
  positions: readonly number[];
  ticks: readonly OrderTick[];
  /** True when the places keep the real distances, false when the rows are spread evenly. */
  toScale: boolean;
}>;

/**
 * The order axis. A line keeps the real distances between its order values, also where they are longer than a screen
 * number can hold. Bars and names are spread evenly. A tick always stands at a recorded row and quotes its text. There
 * are at most `most` ticks, except that every named row has one, because a name that is left out cannot be guessed.
 */
export function orderAxis(selection: ChartSelection, most = 6): OrderAxis {
  const { view, rows } = selection;
  const { kind } = view.order;
  const toScale = view.form === "line";
  const last = rows.length - 1;
  const from = toScale ? orderNumber(kind, rows[0].order) : null;
  const length = from ? screenNumber(minus(orderNumber(kind, rows[last].order), from)) : 0;
  const positions = rows.map((row, index) => from === null ? (index + 0.5) / rows.length
    : length === 0 ? 0.5 : screenNumber(minus(orderNumber(kind, row.order), from)) / length);
  const tick = (index: number): OrderTick => ({ row: index, position: positions[index], text: orderText(rows[index]) });
  if (kind === "name" || rows.some((row) => row.name !== undefined)) return { positions, ticks: rows.map((_row, index) => tick(index)), toScale };
  // Round order values make the calmest axis. They are used where three or more recorded rows stand on them.
  if (length > 0 && !["date", "month", "quarter"].includes(kind)) {
    const { digit, power } = roundStep(length, Math.max(most - 1, 1), true);
    const size = exact(`${digit}e${power}`);
    const round = rows.flatMap((row, index) => {
      const value = orderNumber(kind, row.order);
      return value.top * size.bottom % (value.bottom * size.top) === 0n && row.order !== rows[index - 1]?.order ? [tick(index)] : [];
    });
    if (round.length > 2) return { positions, ticks: round, toScale };
  }
  const ticks: OrderTick[] = [];
  const room = 1 / Math.max(most - 1, 1);
  rows.forEach((_row, index) => {
    const before = ticks.at(-1);
    const fits = before === undefined || positions[index] - before.position >= room - 1e-9;
    // On a line the last row always has a tick, so a tick too close to it is left out.
    const crowdsLast = toScale && index > 0 && index < last && positions[last] - positions[index] < room - 1e-9;
    if (fits && !crowdsLast) ticks.push(tick(index));
  });
  return { positions, ticks, toScale };
}

/* ---------- shapes ---------- */

/** The plot area in screen units: x grows to the right and y grows downwards. */
export type ChartBox = Readonly<{ left: number; top: number; width: number; height: number }>;
export type ChartPoint = Readonly<{ row: number; x: number; y: number | null; text: string }>;
export type ChartLine = Readonly<{
  series: string;
  /** One point for each selected row. `y` is null where the value is missing. */
  points: readonly ChartPoint[];
  /** The points between two gaps. Join the points inside a run only. Draw a run of one point as a dot. */
  runs: readonly (readonly ChartPoint[])[];
}>;

const share = (axis: ChartAxis, value: number) => (value - axis.min) / (axis.max - axis.min);
/** The height of a value in the plot area, for points, ticks and levels. */
export const valueToY = (axis: ChartAxis, box: ChartBox, value: number): number => box.top + box.height * (1 - share(axis, value));

/**
 * The two series that are the lower and the upper end of one range, as positions in `view.series`, or null. Their labels
 * say it: "Lower end of the range" and "Upper end of the range".
 */
export function rangeOf(view: ChartView): readonly [lower: number, upper: number] | null {
  const lower = view.series.findIndex(({ label }) => label.startsWith("Lower end of "));
  const upper = lower < 0 ? -1 : view.series.findIndex(({ label }) => label === view.series[lower].label.replace("Lower", "Upper"));
  return upper < 0 ? null : [lower, upper];
}

/** The points of every chosen series. A missing value breaks the line. */
export function linePoints(selection: ChartSelection, axis: ChartAxis, box: ChartBox): readonly ChartLine[] {
  const { view, rows } = selection;
  if (view.form !== "line") throw new Error(`chart_form_has_no_line:${view.id}`);
  const { positions } = orderAxis(selection);
  return selection.series.map((at) => {
    const points = rows.map((row, index) => {
      const value = row.values[at];
      return { row: index, x: box.left + box.width * positions[index], y: value === null ? null : valueToY(axis, box, drawnNumber(value)), text: valueText(value) };
    });
    const runs: ChartPoint[][] = [];
    points.forEach((point, index) => {
      if (point.y === null) return;
      if (index === 0 || points[index - 1].y === null) runs.push([]);
      runs[runs.length - 1].push(point);
    });
    return { series: view.series[at].id, points, runs };
  });
}

export type ChartBar = Readonly<{
  row: number; series: string; x: number; y: number; width: number; height: number;
  /** A zero has a place and no length. A missing value has a place, no length and the text "missing". */
  state: "above" | "below" | "zero" | "missing";
  text: string;
}>;

/**
 * One bar for each chosen series of each row, from the zero line to the value. `upright` bars stand on a horizontal
 * zero line. `lying` bars start at a vertical zero line and leave room for long names.
 */
export function barShapes(selection: ChartSelection, axis: ChartAxis, box: ChartBox, direction: "upright" | "lying" = "upright", thickest = 24): readonly ChartBar[] {
  const { view, rows, series } = selection;
  if (view.form !== "bars") throw new Error(`chart_form_has_no_bars:${view.id}`);
  if (axis.min > 0 || axis.max < 0) throw new Error(`chart_bars_need_zero:${view.id}`);
  const across = direction === "upright" ? box.width : box.height;
  const along = direction === "upright" ? box.height : box.width;
  const band = across / rows.length;
  const slot = Math.min(band * 0.8 / Math.max(series.length, 1), thickest + 2);
  const thickness = Math.max(slot - 2, slot / 2);
  const zero = share(axis, 0) * along;
  return rows.flatMap((row, index) => series.map((at, place) => {
    const value = row.values[at];
    const start = band * (index + 0.5) + slot * (place - series.length / 2) + (slot - thickness) / 2;
    const length = value === null ? 0 : share(axis, drawnNumber(value)) * along - zero;
    const state = value === null ? "missing" as const : length === 0 && compareValues(value, "0") === 0 ? "zero" as const
      : compareValues(value, "0") < 0 ? "below" as const : "above" as const;
    const near = Math.min(zero, zero + length);
    const size = Math.abs(length);
    return {
      row: index, series: view.series[at].id, state, text: valueText(value),
      ...(direction === "upright"
        ? { x: box.left + start, y: box.top + box.height - near - size, width: thickness, height: size }
        : { x: box.left + near, y: box.top + start, width: size, height: thickness }),
    };
  }));
}

/* ---------- words, table and CSV ---------- */

/** One recorded value quoted with its row and its place. `also` counts further selected rows with an equal value. */
export type ChartQuote = Readonly<{ value: string; order: string; phrase: string; source: ChartSource; also: number }>;
export type ChartSummary = Readonly<{
  series: string; label: string; unit: string;
  /** First and last recorded value in the order of the rows. Both are null for named cases, which have no order. */
  first: ChartQuote | null; last: ChartQuote | null;
  lowest: ChartQuote | null; highest: ChartQuote | null;
  /** The first value below zero in the order of the rows, or null when no value is below zero. */
  belowZero: ChartQuote | null;
  missing: number;
  sentences: readonly string[];
}>;

/** A text summary of every chosen series. Each number in it is a recorded value; nothing is calculated or rounded. */
export function summarise(selection: ChartSelection): readonly ChartSummary[] {
  const { view, rows } = selection;
  const ordered = view.order.kind !== "name";
  return selection.series.map((at) => {
    const item = view.series[at];
    const held = rows.flatMap((row) => {
      const value = row.values[at];
      const source = valueSource(view, row, item);
      return value === null || source === null ? [] : [{ row, value, source }];
    });
    const quote = (found: (typeof held)[number] | undefined): ChartQuote | null => found ? {
      value: found.value, order: found.row.order, phrase: orderPhrase(view, found.row), source: found.source,
      also: held.filter((other) => other !== found && compareValues(other.value, found.value) === 0).length,
    } : null;
    const most = (way: number) => quote(held.reduce<(typeof held)[number] | undefined>(
      (best, next) => best === undefined || compareValues(next.value, best.value) === way ? next : best, undefined));
    const first = ordered ? quote(held[0]) : null;
    const last = ordered ? quote(held.at(-1)) : null;
    const lowest = most(-1);
    const highest = most(1);
    const belowZero = quote(held.find(({ value }) => compareValues(value, "0") < 0));
    const missing = rows.length - held.length;
    const say = (found: ChartQuote, repeat = false) => `${found.value} ${found.phrase}${repeat && found.also > 0 ? ` and on ${counted(found.also, "other row")}` : ""}`;
    const sentences = [
      ...(first && last && lowest && highest && held.length > 1
        ? [`${item.label} (${item.unit}): first ${say(first)}; last ${say(last)}; lowest ${say(lowest, true)}; highest ${say(highest, true)}.`]
        : first ? [`${item.label} (${item.unit}): one recorded value, ${say(first)}.`]
          : lowest && highest ? [`${item.label} (${item.unit}): lowest ${say(lowest, true)}; highest ${say(highest, true)}.`]
            : [`${item.label}: no recorded value in these rows.`]),
      ...(held.length === 0 ? [] : [belowZero ? `The first ${ordered ? "" : "listed "}value below zero is ${say(belowZero)}.` : "No recorded value is below zero."]),
      ...(missing === 0 ? [] : [`Missing on ${missing} of ${counted(rows.length, "row")}.`]),
    ];
    return { series: item.id, label: item.label, unit: item.unit, first, last, lowest, highest, belowZero, missing, sentences };
  });
}

export type ChartTable = Readonly<{
  caption: string;
  head: readonly Readonly<{ id: string; label: string; unit: string | null }>[];
  /** One text for each head entry: recorded texts and the word "missing". */
  rows: readonly (readonly string[])[];
}>;

/** The selected rows as a table: the order value, every chosen series, and every further column of the view. */
export function tableOf(selection: ChartSelection): ChartTable {
  const { view, rows, series } = selection;
  return {
    caption: view.title,
    head: [
      { id: "order", label: view.order.label, unit: orderUnit(view) },
      ...series.map((at) => ({ id: view.series[at].id, label: view.series[at].label, unit: view.series[at].unit })),
      ...view.columns.map((item) => ({ id: item.id, label: item.label, unit: item.unit })),
    ],
    rows: rows.map((row) => [orderText(row), ...series.map((at) => valueText(row.values[at])), ...row.cells.map(valueText)]),
  };
}

const csvCell = (text: string) => /[",\r\n]/.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text;

/**
 * The same rows as a CSV text. A fraction takes two columns, because a spreadsheet reads "1/20" as a date. The last
 * columns repeat the data label, the test outcome and the source of every row, so that a copied row keeps them.
 */
export function csvOf(selection: ChartSelection): string {
  const { view, rows, series } = selection;
  const items = [
    ...series.map((at) => ({ ...view.series[at], form: view.series[at].number as NumberForm | "text", read: (row: ChartRow) => row.values[at] })),
    ...view.columns.map((item, at) => ({ ...item, form: item.value, read: (row: ChartRow) => row.cells[at] })),
  ];
  const named = rows.some((row) => row.name !== undefined);
  const head = [
    ...(named ? ["Name"] : []), orderUnit(view) === null ? view.order.label : `${view.order.label} (${orderUnit(view)})`,
    ...items.flatMap(({ label, unit, form }) => {
      const title = unit === null ? label : `${label} (${unit})`;
      return form === "fraction" ? [`${title}, numerator`, `${title}, denominator`] : [title];
    }),
    "Data", "Test outcome", "Source",
  ];
  const lines = rows.map((row) => [
    ...(named ? [orderText(row)] : []), row.order,
    ...items.flatMap(({ form, read }) => {
      const value = read(row);
      return form !== "fraction" ? [valueText(value)] : value === null ? [MISSING, MISSING] : value.split("/");
    }),
    view.data.label, view.test.recorded ?? "not recorded",
    view.lists.flatMap((list, index) => {
      const at = row.at[index];
      if (at === null) return [];
      const { path, sha256 } = sourceFile(view, list.source);
      return [`${path} sha256:${sha256} ${joinPlace(list.place, at, "")}`];
    }).join("; "),
  ]);
  return [head, ...lines].map((line) => `${line.map(csvCell).join(",")}\r\n`).join("");
}

/**
 * The file that a visitor downloads: what the rows are, their unit, test, outcome, data label and source files first, then
 * an empty line and the rows of `csvOf`.
 */
export function csvFile(selection: ChartSelection): string {
  const { view, period, rows } = selection;
  const about = [
    ["Title", view.title],
    ["What it shows", view.shows],
    ["What it does not show", view.doesNotShow],
    ["Unit", view.unit ?? "Each column names its unit."],
    ["Rows in this file", `${rows.length} of ${view.rows.length} (${period.label})`],
    ...[...new Set(view.lists.map(listText))].map((text) => ["Rows of the record", text]),
    ["Test", view.test.name],
    ["Test outcome", view.test.recorded ?? "not recorded"],
    ["What the outcome means", outcomeMeans(view)],
    ["Data", view.data.label],
    ...[view.order.repeats, view.missing].flatMap((note) => note === null ? [] : [["Note", note]]),
    ...view.sources.map(({ path, sha256 }) => ["Source file", `${path} sha256:${sha256}`]),
  ];
  return `${about.map((line) => `${line.map(csvCell).join(",")}\r\n`).join("")}\r\n${csvOf(selection)}`;
}
