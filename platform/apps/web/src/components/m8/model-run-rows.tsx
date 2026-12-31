"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { humanize, type Draft, type FormNode } from "@/lib/m8/model-run-form";
import { fieldName, LEFT_OUT, LIMITS, matchColumns, readGrid, readRows, rowFields, type ColumnUse, type Grid, type RowProblem } from "@/lib/m8/model-run-rows";

const control = "min-h-11 w-full min-w-0 rounded-md border bg-slate-950 px-3 py-2 text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const action = "min-h-11 rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const SHOWN = 20;
const rows = (count: number) => `${count} row${count === 1 ? "" : "s"}`;

type Props = { node: Extract<FormNode, { kind: "list" }>; name: string; id: string; items: Draft[]; onItems: (next: Draft[]) => void };

/**
 * Rows copied from a spreadsheet, for a list whose rows have several fields (#2311). They are checked and shown first. The
 * form changes only on "Replace", with every row at once. The pasted text stays in this component and goes with it.
 */
export function RowsText(props: Props) {
  const { node, name, id, items, onItems } = props, read = useMemo(() => rowFields(node.item), [node]);
  const [open, setOpen] = useState(false), [done, setDone] = useState<{ before: Draft[]; after: Draft[] } | null>(null), [said, setSaid] = useState("");
  const start = useRef<HTMLButtonElement>(null), wasOpen = useRef(false);
  useEffect(() => { if (wasOpen.current && !open) start.current?.focus(); wasOpen.current = open; }, [open]);
  if ("unsupported" in read) return <p className="text-sm text-slate-400">Rows cannot be pasted here: {read.unsupported ? `each needs "${read.unsupported}", which does not fit in one cell` : "they do not all have the same named fields"}.</p>;
  const list = humanize(name).toLowerCase(), put = (next: Draft[], text: string) => { onItems(next); setOpen(false); setSaid(text); };
  return <div className="min-w-0 space-y-2">
    {open ? <Paste {...props} fields={read.fields} onCancel={() => { setOpen(false); setSaid("Nothing was changed."); }}
      onReplace={next => { setDone({ before: items, after: next }); put(next, `The list now has ${rows(next.length)}. Nothing was run.`); }} />
      : <button ref={start} type="button" className={action} aria-label={`Paste rows of ${list} from a spreadsheet`} onClick={() => { setOpen(true); setSaid(""); }}>Paste rows from a spreadsheet</button>}
    {/* After another change to the list, an undo would take that change back too. */}
    {!open && done?.after === items && <button type="button" className={`${action} ml-2`} aria-label={`Undo the paste into ${list}`}
      onClick={() => { put(done.before, `The list has its ${rows(done.before.length)} from before the paste again.`); setDone(null); start.current?.focus(); }}>Undo the paste</button>}
    <p id={`${id}-answer`} role="status" className="text-sm">{said}</p>
  </div>;
}

function Paste({ node, name, id, items, fields, onCancel, onReplace }: Props & { fields: Extract<ReturnType<typeof rowFields>, { fields: unknown }>["fields"]; onCancel: () => void; onReplace: (next: Draft[]) => void }) {
  const [text, setText] = useState(""), [error, setError] = useState(""), [grid, setGrid] = useState<Grid | null>(null), [uses, setUses] = useState<ColumnUse[]>([]), [certain, setCertain] = useState<boolean[]>([]);
  const area = useRef<HTMLTextAreaElement>(null), outcome = useRef<HTMLParagraphElement>(null);
  const read = useMemo(() => grid && readRows(node, grid, uses), [node, grid, uses]);
  useEffect(() => { area.current?.focus(); }, []);
  useEffect(() => { if (grid) outcome.current?.focus(); }, [grid]);
  const type = (next: string) => {
    setGrid(null);
    // A very large text is not even kept.
    setText(next.length > LIMITS.bytes ? "" : next);
    setError(next.length > LIMITS.bytes ? `This text is larger than ${LIMITS.bytes / 1024} KiB, so it was not read.` : "");
  };
  const check = () => {
    const next = readGrid(text, node.max);
    if ("error" in next) { setGrid(null); setError(next.error); area.current?.focus(); return; }
    const matched = matchColumns(fields, next.headers);
    setError(""); setUses(matched); setCertain(matched.map(use => use !== null)); setGrid(next);
  };
  const needed = fields.filter(field => field.required && field.node.kind !== "fixed"), optional = fields.filter(field => !field.required);
  const label = `${humanize(name)}, rows from a spreadsheet`;
  return <div className="min-w-0 space-y-3 rounded-md border border-slate-600 p-3" role="group" aria-label={label}>
    <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
    <p id={`${id}-help`} className="text-sm">Copy the cells with one row of headers on top and paste them here. Needed columns: {needed.map(fieldName).join("; ")}.
      {optional.length > 0 && ` Optional: ${optional.map(fieldName).join("; ")}.`} Dates as YYYY-MM-DD, and a point for decimals. The text stays on this page and is not stored.</p>
    <textarea ref={area} id={id} rows={6} spellCheck={false} autoComplete="off" wrap="off" className={`${control} ${error ? "border-amber-400" : "border-slate-500"} font-mono text-sm`} value={text}
      aria-invalid={!!error || undefined} aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`} onChange={event => type(event.currentTarget.value)} />
    <p id={`${id}-error`} role="alert" className="break-words text-sm text-amber-300">{error && `${error} The list was not changed.`}</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={action} onClick={check}>Check the rows</button><button type="button" className={action} onClick={onCancel}>Cancel</button></div>
    {grid && read && <div className="min-w-0 space-y-3">
      <p ref={outcome} tabIndex={-1} role="status" className="text-sm font-semibold focus:outline focus:outline-2 focus:outline-cyan-300">
        {read.items ? `${rows(grid.rows.length)} can be used. ${items.length ? `They replace the ${rows(items.length)} in the form now.` : "The list in the form is empty now."}`
          : `${read.problems.length} place${read.problems.length === 1 ? " needs" : "s need"} attention, so the rows cannot be used yet. The list was not changed.`}</p>
      {certain.includes(false) && <fieldset className="min-w-0 space-y-2"><legend className="text-sm font-semibold">Columns to confirm</legend>
        <p className="text-sm">These headers do not name a field and its unit exactly. The unit counts: 100 minor units are 1.00 in most currencies.</p>
        {grid.headers.map((header, column) => certain[column] ? null : <label key={column} className="block min-w-0 text-sm"><span className="break-words">Column &quot;{header}&quot; holds</span>
          <select className={`${control} ${uses[column] === null ? "border-amber-400" : "border-slate-500"}`} value={uses[column] ?? "?"} onChange={event => { const next = event.currentTarget.value; setUses(before => before.map((use, other) => other === column ? next === "?" ? null : next : use)); }}>
            <option value="?">Choose…</option><option value={LEFT_OUT}>Nothing the model needs. Leave it out.</option>
            {fields.map(field => <option key={field.path} value={field.path}>{fieldName(field)}</option>)}
          </select></label>)}</fieldset>}
      {read.problems.length > 0 && <ul className="list-disc space-y-1 break-words pl-5 text-sm text-amber-300" aria-label="Places that need attention">
        {read.problems.slice(0, SHOWN).map((problem, index) => <li key={index}>{placeOf(problem, grid)}{problem.text}</li>)}
        {read.problems.length > SHOWN && <li>And {read.problems.length - SHOWN} more.</li>}</ul>}
      <Preview grid={grid} uses={uses} fields={fields} problems={read.problems} label={label} />
      {read.items && <button type="button" className={`${action} border-cyan-400 font-semibold`} onClick={() => onReplace(read.items)}>{items.length ? `Replace the list with ${grid.rows.length === 1 ? "this row" : `these ${rows(grid.rows.length)}`}` : `Use ${grid.rows.length === 1 ? "this row" : `these ${rows(grid.rows.length)}`}`}</button>}
    </div>}
  </div>;
}

function placeOf({ row, column, text }: RowProblem, grid: Grid) {
  const at = [row !== null && `Row ${row + 1}`, column !== null && `${row === null ? "Column " : ""}"${grid.headers[column]}"`].filter(Boolean).join(", ");
  return at && `${at}${text.startsWith("is ") ? "" : ":"} `;
}

function Preview({ grid, uses, fields, problems, label }: { grid: Grid; uses: ColumnUse[]; fields: { path: string; label: string; unit: string | null }[]; problems: RowProblem[]; label: string }) {
  const wrong = new Set(problems.map(({ row, column }) => `${row}:${column}`)), left = grid.rows.length - SHOWN;
  return <div className="min-w-0 space-y-1"><div className="relative max-w-full overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" role="region" aria-label={`${label}: preview`} tabIndex={0}>
    <table className="text-left text-sm"><thead><tr><th scope="col" className="p-2">Row</th>{grid.headers.map((header, column) => {
      const field = fields.find(item => item.path === uses[column]);
      return <th key={column} scope="col" className="min-w-28 max-w-60 break-words p-2 align-bottom">{field ? field.label : header}
        <span className="block font-normal text-slate-400">{field ? field.unit ?? "" : uses[column] === LEFT_OUT ? "left out" : "not chosen yet"}</span></th>;
    })}</tr></thead><tbody>{grid.rows.slice(0, SHOWN).map((cells, row) => <tr key={row} className="border-t border-slate-700"><th scope="row" className="p-2 font-normal">{row + 1}</th>
      {cells.map((cell, column) => <td key={column} className={`max-w-60 break-words p-2 ${wrong.has(`${row}:${column}`) ? "text-amber-300 underline decoration-dotted" : uses[column] === LEFT_OUT ? "text-slate-400" : ""}`}>{cell || "(empty)"}{wrong.has(`${row}:${column}`) && <span className="sr-only"> needs correction</span>}</td>)}</tr>)}</tbody></table>
  </div>{left > 0 && <p className="text-sm">And {rows(left)} more, checked the same way.</p>}</div>;
}
