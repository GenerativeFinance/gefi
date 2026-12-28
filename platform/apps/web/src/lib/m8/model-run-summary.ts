/**
 * What a reader needs first from a run (#1542): the main results of the model in plain words, and how it works. Both come from
 * the model's committed page record, and only when that record describes the version that ran.
 */
import { rowField, type ResultTable } from "@gefi/schemas/domain/model-contract";
import { z } from "zod";
import { MODEL_RECORD_FILES } from "../site/model-records/index.ts";
import type { Json } from "./model-run-form.ts";
import { isFraction, plotOf, tableRows, LONG, readable, type Money } from "./model-run.ts";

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

/** The names of the main results that this table holds in its rows. A name inside a group of the row is dotted: "pnl.total". */
export const mainFields = (summary: RunSummary | null, { path }: Pick<ResultTable, "path">) =>
  (summary?.main ?? []).filter(item => item.path.startsWith(`${path}.`)).map(item => item.path.slice(path.length + 1)).filter(name => !name.includes("[]"));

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
    const naming = main.length ? rest.filter(field => field.name === table.axis?.field || ["id", "name", "startDate"].includes(field.name)) : [];
    return { ...table, fields: [...naming, ...main, ...rest.filter(field => !naming.includes(field))] };
  });
}
