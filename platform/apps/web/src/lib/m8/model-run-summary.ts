/**
 * What a reader needs first from a run (#1542): the main results of the model in plain words, and how it works. Both come from
 * the model's committed page record, and only when that record describes the version that ran.
 */
import { rowField, type ResultTable } from "@gefi/schemas/domain/model-contract";
import { z } from "zod";
import { MODEL_RECORD_FILES } from "../site/model-records/index.ts";
import { unitText, type Json } from "./model-run-form.ts";
import { exactText, isFraction, plotOf, resultFacts, tableRows, LONG, readable, type Money } from "./model-run.ts";

const pageRecord = z.object({
  version: z.object({ version: z.string() }),
  outputs: z.object({ main: z.array(z.object({ path: z.string().min(1), label: z.string().min(1), kind: z.string() })) }),
  method: z.object({ give: z.string(), does: z.string(), get: z.string() }),
});
type MainOutput = { path: string; label: string; kind: string };
export type RunSummary = { main: MainOutput[]; method: { give: string; does: string; get: string } };

/** The record's words for this version, or null when it has none or describes another version. */
export async function readRunSummary(experimentId: string, version: string, files = MODEL_RECORD_FILES): Promise<RunSummary | null> {
  if (!Object.hasOwn(files, experimentId)) return null;
  const parsed = pageRecord.safeParse(await files[experimentId]!().then(file => file.default, () => null));
  if (!parsed.success || parsed.data.version.version !== version) return null;
  const { outputs, method } = parsed.data;
  return { main: outputs.main.map(({ path, label, kind }) => ({ path, label, kind })), method: { give: method.give, does: method.does, get: method.get } };
}

const isRecord = (value: unknown): value is Record<string, Json> => typeof value === "object" && value !== null && !Array.isArray(value);
/** A fraction or a list of plain values reads as one result. Rows and groups of fields have their own places on the page. */
const single = (value: Json) => Array.isArray(value) ? value.every(item => !isRecord(item) || isFraction(item)) : !isRecord(value) || isFraction(value);

export type MainResult = { path: string; name: string; label: string; kind: string; value: Json };
/** The main results that stand outside the tables, in the record's order. A result that the model left empty stays, with null. */
export function mainResults(summary: RunSummary | null, output: Record<string, Json>): MainResult[] {
  return (summary?.main ?? []).flatMap(({ path, label, kind }) => {
    const steps = path.split(".");
    let value: Json | undefined = output;
    for (const step of steps) value = value === null ? null : isRecord(value) && Object.hasOwn(value, step) ? value[step] : undefined;
    return value === undefined || !single(value) ? [] : [{ path, name: steps.at(-1)!, label, kind, value }];
  });
}

/** A main result for reading. A yearly rate gets its percent beside it, and a list shows each of its values.
 * The exact value stays, except a very long one: that has its place in the tables and single values below, and in the saved result. */
export function mainText({ name, kind, value }: Pick<MainResult, "name" | "kind" | "value">, money: Money): string {
  if (Array.isArray(value)) return value.map(item => mainText({ name, kind, value: item }, money)).join(" · ") || "None";
  const text = readable(name, value, money), number = kind === "rate" ? plotOf(value) : null;
  if (number !== null && text.length > LONG) return `about ${Number((number * 100).toPrecision(6))}%`;
  if (number !== null) return `${text} (about ${Number((number * 100).toPrecision(6))}%)`;
  const short = text.replace(/^(about \S+) \(exactly [^)]*\)/, "$1");
  if (kind === "minor_units" && isFraction(value) && value.numerator !== null && !text.endsWith("minor units")) return `${short} minor units`;
  if (kind === "basis_points" && value !== null && !text.endsWith("basis points")) return `${short} basis points`;
  return kind === "status" ? text.replace(/^./, letter => letter.toUpperCase()) : short;
}

type DrawnSeries = { field: string; points: { plot: number | null }[] };

/**
 * The value that a table draws first: a main result, else the balance at the end of each period, else the first column.
 * A line that never moves says little, and one that only counts up by one, such as an age in months, repeats the axis. Both come after the others.
 */
export function firstField(series: DrawnSeries[], main: string | null): string | undefined {
  const fields = [...new Set(series.map(({ field }) => field))];
  const moves = (field: string) => series.some(item => item.field === field && new Set(item.points.flatMap(({ plot }) => plot === null ? [] : [plot])).size > 1);
  const counts = (field: string) => series.filter(item => item.field === field).every(({ points }) => points.length > 2 && points.every(({ plot }, place) => plot !== null && (place === 0 || plot - (points[place - 1]!.plot ?? NaN) === 1)));
  const closing = fields.filter(field => /(^|\.)closing[A-Z]/.test(field)), wanted = [...fields.filter(field => field === main), ...closing, ...fields];
  return wanted.find(field => moves(field) && !counts(field)) ?? wanted.find(moves) ?? wanted[0];
}

/** The names of the main results that this table holds in its rows. A name inside a group of the row is dotted: "pnl.total". */
export const mainFields = (summary: RunSummary | null, { path }: Pick<ResultTable, "path">) =>
  (summary?.main ?? []).filter(item => item.path.startsWith(`${path}.`)).map(item => item.path.slice(path.length + 1)).filter(name => !name.includes("[]"));

/** The column that names the row, such as an asset ID. */
const rowName = ({ fields, axis }: ResultTable) => fields.find(field => field.name === "id" || field.name === "name") ?? fields.find(field => /Id$/.test(field.name)) ?? fields.find(field => field.name === axis?.field);

/** The tables without the echoed inputs, which the form holds, and with the main results first: their tables lead, and in each their columns follow the ones that name the row. */
export function orderedTables(summary: RunSummary | null, declared: ResultTable[], output: Record<string, Json>): ResultTable[] {
  const tables = declared.filter(table => !table.path.startsWith("input."));
  const holds = (table: ResultTable) => mainFields(summary, table).length > 0;
  return [...tables.filter(holds), ...tables.filter(table => !holds(table))].map(table => {
    const main = mainFields(summary, table).flatMap(name => {
      const known = table.fields.find(field => field.name === name), values = known ? [] : tableRows(table, output).map(({ row }) => rowField(row, name) as Json | undefined);
      if (known) return [known];
      if (!values.some(value => value !== undefined && value !== null && single(value))) return [];
      return [{ name, kind: values.some(value => plotOf(value) !== null) ? "fraction" as const : "text" as const, unit: /Minor$/.test(name) ? "currency_minor" as const : null }];
    });
    const rest = table.fields.filter(field => !main.some(item => item.name === field.name));
    const named = rowName(table), naming = rest.filter(field => field === named || main.length > 0 && (field.name === table.axis?.field || ["id", "name", "startDate"].includes(field.name)));
    return { ...table, fields: [...naming, ...main, ...rest.filter(field => !naming.includes(field))] };
  });
}

/** One figure of a result, named so that the same figure can be found in another run of the version. */
export type Figure = { key: string; label: string; name: string; kind: MainResult["kind"] | null; value: Json; main: boolean };

/** What two runs can be compared on: the main results, those in the rows of a table included, and then every other single value. */
export function figuresOf(summary: RunSummary | null, tables: ResultTable[], output: Record<string, Json>, place: (path: string) => string): Figure[] {
  const main = mainResults(summary, output).filter(item => !Array.isArray(item.value)).map(item => ({ key: item.path, label: item.label, name: item.name, kind: item.kind, value: item.value, main: true }));
  const rows = tables.flatMap(table => mainFields(summary, table).flatMap(name => {
    const label = summary!.main.find(item => item.path === `${table.path}.${name}`)!, id = rowName(table)?.name;
    return tableRows(table, output).slice(0, 50).map(({ group, row }, index) => {
      const row_ = `${group ? `${group} / ` : ""}${id ? exactText(row[id]) ?? index + 1 : index + 1}`;
      return { key: `${table.path}#${index}.${name}`, label: `${label.label}: ${row_}`, name: name.split(".").at(-1)!, kind: label.kind, value: (rowField(row, name) ?? null) as Json, main: true };
    });
  }));
  const seen = new Set(main.map(item => item.key));
  return [...main, ...rows, ...resultFacts(output).filter(fact => !seen.has(fact.path) && fact.name !== "minorDigits")
    .map(fact => ({ key: fact.path, label: place(fact.path), name: fact.name, kind: null, value: fact.value, main: false }))];
}

/** A whole number, a decimal number or a ratio as an exact fraction. Null for anything else, such as a date or a name. */
function fractionOf(value: Json | undefined): { top: bigint; bottom: bigint; places: number | null } | null {
  const found = /^(-?)(\d+)(?:\.(\d+)|\/(\d+))?$/.exec(typeof value === "boolean" ? "" : exactText(value) ?? "");
  if (!found) return null;
  const [, sign, whole, part = "", under] = found, bottom = under ? BigInt(under) : 10n ** BigInt(part.length);
  return bottom === 0n ? null : { top: BigInt(`${sign}${whole}${part}`), bottom, places: under ? null : part.length };
}
/** How far a figure is from the same figure of the first run, exactly. Empty when there is no number, "Other currency" when amounts cannot be compared. */
function changeText(from: Figure | undefined, to: Figure, moneys: [Money, Money]): string {
  const a = fractionOf(from?.value), b = fractionOf(to.value);
  if (!a || !b || to.kind === "status" || /(^id|Id)$/.test(to.name)) return "";
  if ((unitText(to.name) === "minor units" || to.kind === "minor_units") && JSON.stringify(moneys[0]) !== JSON.stringify(moneys[1])) return "Other currency";
  let top = b.top * a.bottom - a.top * b.bottom, bottom = a.bottom * b.bottom;
  if (top === 0n) return "No change";
  const places = a.places === null || b.places === null ? null : Math.max(a.places, b.places), minus = top < 0n, size = (n: bigint) => n < 0n ? -n : n;
  let value: Json;
  if (places !== null) {
    const digits = String(size(top) * 10n ** BigInt(places) / bottom).padStart(places + 1, "0"), cut = digits.length - places;
    value = `${minus ? "-" : ""}${digits.slice(0, cut)}${places ? `.${digits.slice(cut)}` : ""}`;
  } else {
    let [x, y] = [size(top), bottom];
    while (y) [x, y] = [y, x % y];
    [top, bottom] = [top / x, bottom / x];
    value = { numerator: String(top), denominator: String(bottom) };
  }
  const text = to.kind ? mainText({ name: to.name, kind: to.kind, value }, moneys[1]) : readable(to.name, value, moneys[1]);
  return minus ? text : `+${text}`;
}

type RunFigures = { figures: Figure[]; money: Money; /** Why there are no figures. Such a run is not a difference. */ missing?: string | null };
/** The figures of several runs side by side: every main result, and each other figure that is not the same in all of them. `changes` compares each run with the first. */
export function figureRows(runs: RunFigures[]): { key: string; label: string; cells: string[]; changes: string[] }[] {
  const all = new Map<string, Figure>();
  for (const { figures } of runs) for (const figure of figures) if (!all.has(figure.key)) all.set(figure.key, figure);
  const rows = [...all.values()].map(({ key, label, main }) => {
    const found = runs.map(({ figures }) => figures.find(item => item.key === key));
    const cells = runs.map(({ money, missing }, index) => { const figure = found[index];
      return !figure ? missing ?? "No value" : figure.kind ? mainText({ name: figure.name, kind: figure.kind, value: figure.value }, money) : readable(figure.name, figure.value, money); });
    return { key, label, main, cells, differs: new Set(cells.filter((_, index) => !runs[index]!.missing)).size > 1,
      changes: found.map((figure, index) => index && figure ? changeText(found[0], figure, [runs[0]!.money, runs[index]!.money]) : "") };
  });
  // A digest differs whenever an input does, so it says nothing about the result.
  return rows.filter(row => row.main || !/sha256|digest/i.test(row.key) && row.differs).map(({ key, label, cells, changes }) => ({ key, label, cells, changes }));
}
