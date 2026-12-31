/**
 * Rows copied from a spreadsheet, for a list of groups in the form of a model run (#2311). Nothing here changes the form:
 * the text becomes a grid, each column is given a field, and the result is either every row or the places to correct.
 */
import { emptyDraft, humanize, isColumn, listProblems, unitText, valueOf, withDraft, type Draft, type FormNode } from "./model-run-form.ts";

type List = Extract<FormNode, { kind: "list" }>;
/** One value of a row that a column can fill. */
export type RowField = { path: string; label: string; unit: string | null; node: FormNode; required: boolean };
export type Grid = { headers: string[]; rows: string[][] };
export type RowProblem = { row: number | null; column: number | null; text: string };
/** The path of a field, `LEFT_OUT`, or null while the person still has to choose. */
export type ColumnUse = string | null;
export const LEFT_OUT = "";

export const LIMITS = { bytes: 256 * 1024, rows: 2000, columns: 64, cell: 1000 } as const;

const single = (node: FormNode) => node.kind === "fixed" || isColumn(node);

/** The fields that columns can fill, or the name of a needed field that holds a list or has several forms and so has no single cell. */
export function rowFields(item: FormNode): { fields: RowField[] } | { unsupported: string } {
  if (item.kind !== "object") return { unsupported: "" };
  const fields: RowField[] = [];
  const visit = (node: Extract<FormNode, { kind: "object" }>, path: string, words: string): string | null => {
    for (const { name, node: child, required } of node.fields) {
      const at = path ? `${path}.${name}` : name, label = words ? `${words}, ${humanize(name).toLowerCase()}` : humanize(name);
      if (single(child)) fields.push({ path: at, label, unit: unitText(name), node: child, required });
      else if (child.kind === "object" && required) { const found = visit(child, at, label); if (found) return found; } else if (required) return label;
    }
    return null;
  };
  const unsupported = visit(item, "", "");
  return unsupported ? { unsupported } : { fields };
}

/** Cells as a spreadsheet copies them: tabs between cells, and quotes around a cell that holds a tab, a quote or a line break. */
export function readGrid(text: string, max: number | null): Grid | { error: string } {
  if (text.length > LIMITS.bytes || new TextEncoder().encode(text).length > LIMITS.bytes) return { error: `This text is larger than ${LIMITS.bytes / 1024} KiB, so it was not read.` };
  const most = Math.min(max ?? LIMITS.rows, LIMITS.rows), source = text.replace(/^\uFEFF/, "").replace(/[\r\n]+$/, "");
  if (source.trim() === "") return { error: "There is nothing to read." };
  const lines: string[][] = [[]];
  let at = 0;
  while (at <= source.length) {
    const line = lines.at(-1)!, where = `Row ${lines.length - 1 || "of headers"}`;
    let cell: string;
    if (source[at] === '"') {
      let end = at + 1;
      while (end < source.length && (source[end] !== '"' || source[end + 1] === '"')) end += source[end] === '"' ? 2 : 1;
      if (end >= source.length || !["\t", "\r", "\n", undefined].includes(source[end + 1])) return { error: `${where} has a quotation mark without its partner.` };
      cell = source.slice(at + 1, end).replaceAll('""', '"');
      at = end + 1;
    } else {
      const start = at;
      while (at < source.length && !"\t\r\n".includes(source[at]!)) at += 1;
      cell = source.slice(start, at);
    }
    cell = cell.trim();
    if (/[\t\r\n]/.test(cell)) return { error: `${where} has a cell with a tab or a line break. Remove it in the spreadsheet.` };
    if (cell.length > LIMITS.cell) return { error: `${where} has a cell of more than ${LIMITS.cell} characters.` };
    if (line.length === LIMITS.columns) return { error: `This has more than ${LIMITS.columns} columns.` };
    line.push(cell);
    if (at >= source.length) break;
    if (source[at] !== "\t") {
      if (source[at] === "\r" && source[at + 1] === "\n") at += 1;
      // The first line holds the headers.
      if (lines.length > most) return { error: `This has more than ${most} rows, the most this list can take from a paste.` };
      lines.push([]);
    }
    at += 1;
  }
  const [headers, ...rows] = lines as [string[], ...string[][]];
  if (headers.length === 1 && /[,;|]/.test(headers[0]!)) return { error: "The first row has no tabs between its cells. Copy the cells in the spreadsheet itself, not from a CSV file." };
  const empty = headers.findIndex(header => header === "");
  if (empty >= 0) return { error: `Column ${empty + 1} has no header. The first row must name every column.` };
  const plain = headers.map(plainName), twice = plain.findIndex((name, index) => plain.indexOf(name) !== index);
  if (twice >= 0) return { error: `Two columns are named "${short(headers[twice]!)}". Each column needs its own name.` };
  if (!rows.length) return { error: "There are headers but no rows under them." };
  for (const [index, row] of rows.entries()) {
    if (row.every(cell => cell === "")) return { error: `Row ${index + 1} is empty.` };
    if (row.length !== headers.length) return { error: `Row ${index + 1} has ${row.length} cell${row.length === 1 ? "" : "s"}, but there are ${headers.length} headers.` };
  }
  return { headers, rows };
}

const short = (text: string) => text.length > 40 ? `${text.slice(0, 40)}…` : text;
const plainName = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || text;
export const fieldName = ({ label, unit }: RowField) => unit ? `${label} (${unit})` : label;

/**
 * The field that each header names for certain: by its name in the contract, or by its label together with its unit. A label
 * without its unit gives no answer, because an amount in dollars must not be taken for one in cents. The person then chooses.
 */
export function matchColumns(fields: RowField[], headers: string[]): ColumnUse[] {
  const found = headers.map(header => {
    const name = plainName(header), named = fields.filter(field => [field.path, fieldName(field)].some(text => plainName(text) === name));
    return named.length === 1 ? named[0]!.path : null;
  });
  return found.map(path => path !== null && found.filter(other => other === path).length > 1 ? null : path);
}

const ERROR_VALUE = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!|ERROR!)/i;
/** A signed number starts with a minus too, and is not a formula. */
const FORMULA = /^[=+@]|^-(?![\d.])/;

/** The entry for one cell, or what is wrong with it. Undefined leaves an optional field out. */
function readCell({ node, required }: RowField, cell: string): { entry: Draft | undefined } | { error: string } {
  const none = node.kind === "choice" ? node.options.findIndex(option => option.node.kind === "fixed") : -1;
  const option = node.kind === "choice" ? node.options.findIndex(item => item.node.kind !== "fixed") : -1;
  if (cell === "") return !required ? { entry: undefined } : { error: none < 0 ? "is empty. A value is needed." : 'is empty. Write "none" where there is no value.' };
  const said = `is "${short(cell)}".`;
  if (ERROR_VALUE.test(cell)) return { error: `${said} The spreadsheet could not calculate it.` };
  if (FORMULA.test(cell)) return { error: `${said} It starts like a formula. Copy the value instead.` };
  if (node.kind === "fixed") {
    const same = node.value === null ? /^(none|null)$/i.test(cell) : String(node.value) === cell.toLowerCase() || String(node.value) === cell;
    return same ? { entry: "" } : { error: `${said} This version takes only ${node.value === null ? '"none"' : `"${String(node.value)}"`}.` };
  }
  if (none >= 0 && /^(none|null)$/i.test(cell)) return { entry: { option: none, value: "" } };
  const inner = node.kind === "choice" ? node.options[option]!.node : node;
  if ((inner.kind === "number" || inner.kind === "text" && inner.format === "amount") && /[,\s'’]/.test(cell)) return { error: `${said} Use a point for decimals and no other separators.` };
  let entry = cell;
  if (inner.kind === "boolean") entry = ({ yes: "true", no: "false" } as Record<string, string>)[cell.toLowerCase()] ?? cell.toLowerCase();
  if (inner.kind === "enum" && !inner.values.some(value => String(value) === cell)) {
    const labelled = inner.values.filter(value => typeof value === "string" && humanize(value).toLowerCase() === cell.toLowerCase());
    if (labelled.length !== 1) return { error: `${said} Use one of: ${inner.values.join(", ")}.` };
    entry = String(labelled[0]);
  }
  const [problem] = valueOf(inner, entry).problems;
  return problem ? { error: `${said} ${problem.text}` } : { entry: option < 0 ? entry : { option, value: entry } };
}

/** Every row as entries of the list, or each place to correct. Rows are counted from the first one under the headers. */
export function readRows(list: List, grid: Grid, uses: ColumnUse[]): { items: Draft[]; problems: [] } | { items: null; problems: RowProblem[] } {
  const read = rowFields(list.item), problems: RowProblem[] = [];
  if ("unsupported" in read) throw new Error("rows_unsupported");
  const columnOf = (path: string) => uses.indexOf(path);
  uses.forEach((use, column) => {
    if (use === null) problems.push({ row: null, column, text: "Choose the field for this column, or leave the column out." });
    else if (use !== LEFT_OUT && columnOf(use) !== column) problems.push({ row: null, column, text: "Another column already fills this field." });
  });
  for (const field of read.fields) if (field.required && field.node.kind !== "fixed" && columnOf(field.path) < 0) problems.push({ row: null, column: null, text: `No column fills ${fieldName(field)}.` });
  if (problems.length) return { items: null, problems };
  const items = grid.rows.map((cells, row) => read.fields.reduce<Draft>((item, field) => {
    const column = columnOf(field.path);
    if (column < 0) return item;
    const cell = readCell(field, cells[column]!);
    if ("error" in cell) { problems.push({ row, column, text: cell.error }); return item; }
    return cell.entry === undefined ? item : withDraft(item, field.path, cell.entry);
  }, emptyDraft(list.item)));
  // A row that lacks a cell would only repeat the same mistakes here.
  if (!problems.length) for (const { path, text } of listProblems(list, { items })) {
    const [row, ...rest] = path.split("."), place = rest.join("."), column = columnOf(place);
    problems.push({ row: path === "" || !/^\d+$/.test(row!) ? null : Number(row), column: column < 0 ? null : column, text });
  }
  return problems.length ? { items: null, problems } : { items, problems: [] };
}
