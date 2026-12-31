"use client";

import { useState } from "react";
import { columnText, draftAt, emptyDraft, humanize, isColumn, readColumn, unitText, withDraft, type Draft, type FormNode, type Problem } from "@/lib/m8/model-run-form";
import { readable, type Money } from "@/lib/m8/model-run";
import { RowsText } from "./model-run-rows";

export const fieldId = (path: string) => `run-input-${path.replace(/[^A-Za-z0-9]+/g, "-") || "all"}`;
export const optionText = (value: string | number | null) => value === null ? "Not supplied" : typeof value === "string" && /^[a-z][a-z_]*$/.test(value) ? humanize(value) : String(value);
const control = "min-h-11 w-full min-w-0 rounded-md border bg-slate-950 px-3 py-2 text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const action = "min-h-11 rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const PAGE = 25;

type Shared = { root: Draft; onChange: (next: Draft) => void; problems: Problem[]; money: Money };
type Props = Shared & { node: FormNode; path: string; name: string };
const under = (problems: Problem[], path: string) => problems.filter(item => item.path === path || item.path.startsWith(`${path}.`));

function Errors({ path, problems }: { path: string; problems: Problem[] }) {
  const own = problems.filter(item => item.path === path);
  return own.length ? <p id={`${fieldId(path)}-error`} className="text-sm text-amber-300">{own.map(item => item.text).join(" ")}</p> : null;
}

/** One input of any shape the contract can state. The label is the field's own name in words, and its unit stands beside it. */
export function ModelRunField(props: Props) {
  const { node, path, name, root, onChange, problems, money } = props, id = fieldId(path), draft = draftAt(root, path);
  const set = (next: Draft | undefined) => onChange(withDraft(root, path, next));
  const own = problems.some(item => item.path === path), described = own ? `${id}-error` : undefined;
  if (node.kind === "object") return <fieldset id={id} tabIndex={-1} className="min-w-0 space-y-3 rounded-md border border-slate-700 p-3" aria-describedby={described}>
    <legend className="px-1 text-sm font-semibold">{humanize(name)}</legend>
    <Errors path={path} problems={problems} />
    <ObjectFields {...props} node={node} />
  </fieldset>;
  if (node.kind === "list") return <ListField {...props} node={node} />;
  if (node.kind === "fixed") return <div className="space-y-1 text-sm" id={id} tabIndex={-1}>
    <p><span className="font-semibold">{humanize(name)}</span>: {optionText(node.value as string | number | null)} <span className="text-slate-400">(the only value this version takes)</span></p>
    <Errors path={path} problems={problems} />
  </div>;
  const label = <label htmlFor={id} className="block text-sm font-semibold">{humanize(name)}{unitText(name) && <span className="font-normal text-slate-400"> · {unitText(name)}</span>}</label>;
  const border = own ? "border-amber-400" : "border-slate-500";
  if (node.kind === "choice") {
    const chosen = typeof draft === "object" && "option" in draft ? draft : { option: -1, value: "" };
    const option = node.options[chosen.option];
    return <div className="min-w-0 space-y-2">{label}
      <select id={id} className={`${control} ${border}`} value={chosen.option} aria-invalid={own || undefined} aria-describedby={described}
        onChange={event => { const next = Number(event.currentTarget.value), picked = node.options[next]; set({ option: next, value: picked ? emptyDraft(picked.node) : "" }); }}>
        <option value={-1}>Choose…</option>
        {node.options.map((item, index) => <option key={item.label} value={index}>{item.label}</option>)}
      </select>
      {option && option.node.kind === "object" ? <div className="space-y-3 border-l-2 border-slate-700 pl-3"><Errors path={path} problems={problems} /><ObjectFields {...props} node={option.node} /></div>
        : option && option.node.kind === "list" ? <ListField {...props} node={option.node} />
          : option && option.node.kind !== "fixed" ? <Scalar {...props} node={option.node} id={`${id}-value`} text={typeof chosen.value === "string" ? chosen.value : ""}
            onText={text => set({ option: chosen.option, value: text })} label={`${humanize(name)}: value`} describedBy={described} invalid={own} />
            : null}
      {(!option || option.node.kind !== "object") && <Errors path={path} problems={problems} />}
    </div>;
  }
  const text = typeof draft === "string" ? draft : "";
  const amount = node.kind === "text" && node.format === "amount" && unitText(name) === "minor units" && money && /^-?\d+$/.test(text.trim());
  return <div className="min-w-0 space-y-1">{label}
    <Scalar {...props} node={node} id={id} text={text} onText={set} describedBy={[described, amount && `${id}-reads`].filter(Boolean).join(" ") || undefined} invalid={own} />
    {amount && <p id={`${id}-reads`} className="text-xs text-slate-400">= {readable(name, text.trim(), money)}</p>}
    <Errors path={path} problems={problems} />
  </div>;
}

function Scalar({ node, id, text, onText, label, describedBy, invalid }: { node: FormNode; id: string; text: string; onText: (text: string) => void;
  label?: string; describedBy?: string; invalid: boolean }) {
  const shared = { id, value: text, "aria-label": label, "aria-invalid": invalid || undefined, "aria-describedby": describedBy,
    className: `${control} ${invalid ? "border-amber-400" : "border-slate-500"}` };
  if (node.kind === "enum" || node.kind === "boolean") return <select {...shared} onChange={event => onText(event.currentTarget.value)}>
    <option value="">Choose…</option>
    {node.kind === "boolean" ? <><option value="true">Yes</option><option value="false">No</option></>
      : node.values.map(value => <option key={String(value)} value={String(value)}>{optionText(value)}</option>)}
  </select>;
  if (node.kind === "json") return <textarea {...shared} rows={5} spellCheck={false} onChange={event => onText(event.currentTarget.value)} />;
  if (node.kind === "text" && node.long) return <textarea {...shared} rows={8} onChange={event => onText(event.currentTarget.value)} />;
  const shape = node.kind !== "text" ? undefined : node.format === "date" ? "YYYY-MM-DD" : node.shape;
  return <input {...shared} type="text" autoComplete="off" spellCheck={false} placeholder={shape} onChange={event => onText(event.currentTarget.value)} />;
}

export function ObjectFields({ node, path, name: _, ...shared }: Shared & { node: Extract<FormNode, { kind: "object" }>; path: string; name?: string }) {
  void _;
  const simple = (child: FormNode) => !["object", "list", "choice"].includes(child.kind);
  const at = (name: string) => path ? `${path}.${name}` : name;
  const fields = node.fields.map(({ name, node: child, required }) => {
    const absent = !required && draftAt(shared.root, at(name)) === undefined;
    return <div key={name} className={`min-w-0 space-y-2 ${simple(child) ? "" : "sm:col-span-2 lg:col-span-3"}`}>
      {!absent && <ModelRunField {...shared} node={child} path={at(name)} name={name} />}
      {!required && <button type="button" className={action} onClick={() => shared.onChange(withDraft(shared.root, at(name), absent ? emptyDraft(child) : undefined))}>
        {absent ? "Add" : "Leave out"} {humanize(name).toLowerCase()} (optional)</button>}
    </div>;
  });
  return <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">{fields}</div>;
}

/** Rows of a list. Rows with an error open by themselves, so that no error is out of sight. */
function ListField({ node, path, name, ...shared }: Shared & { node: Extract<FormNode, { kind: "list" }>; path: string; name: string }) {
  const id = fieldId(path), held = draftAt(shared.root, path);
  // A list that is one of several forms of a field is held inside that choice.
  const choice = typeof held === "object" && "option" in held ? held : null, draft = choice ? choice.value : held;
  const items = typeof draft === "object" && "items" in draft ? draft.items : [];
  const [shown, setShown] = useState(PAGE), [open, setOpen] = useState<Record<number, boolean>>({});
  const put = (next: Draft[]) => shared.onChange(withDraft(shared.root, path, choice ? { option: choice.option, value: { items: next } } : { items: next }));
  const full = node.max !== null && items.length >= node.max;
  const nested = (item: FormNode) => item.kind === "object" || item.kind === "list";
  const isRow = nested(node.item) || (node.item.kind === "choice" && node.item.options.some(option => nested(option.node)));
  const visible = Math.max(shown, ...under(shared.problems, path).map(item => Number(item.path.slice(path.length + 1).split(".")[0]) + 1 || 0));
  const title = (item: Draft, index: number) => {
    const chosen = typeof item === "object" && "option" in item ? item.value : item;
    const fields = typeof chosen === "object" && "fields" in chosen ? chosen.fields : {};
    const known = ["id", "name", "startDate", "date", "facilityId"].map(key => fields[key]).find(value => typeof value === "string" && value);
    return `${index + 1}${known ? ` · ${known}` : ""}`;
  };
  return <fieldset id={id} tabIndex={-1} className="min-w-0 space-y-2 rounded-md border border-slate-700 p-3" aria-describedby={shared.problems.some(item => item.path === path) ? `${id}-error` : undefined}>
    <legend className="px-1 text-sm font-semibold">{humanize(name)} <span className="font-normal text-slate-400">({items.length}{unitText(name) ? `, ${unitText(name)}` : ""})</span></legend>
    <Errors path={path} problems={shared.problems} />
    {isColumn(node.item) && <ColumnText node={node} name={name} id={`${id}-column`} items={items} onItems={put} />}
    {isRow && <RowsText node={node} name={name} id={`${id}-rows`} items={items} onItems={put} />}
    <div className={isRow ? "min-w-0 space-y-2" : "grid min-w-0 gap-2 sm:grid-cols-2"}>{items.slice(0, visible).map((item, index) => {
      const at = `${path}.${index}`, wrong = under(shared.problems, at).length > 0;
      const remove = <button type="button" className={`${action} shrink-0`} disabled={items.length <= node.min} aria-label={`Remove ${humanize(name)} ${index + 1}`}
        onClick={() => put(items.filter((_, other) => other !== index))}>Remove</button>;
      if (!isRow) return <div key={index} className="flex min-w-0 items-end gap-2"><div className="min-w-0 grow"><ModelRunField {...shared} node={node.item} path={at} name={`${name} ${index + 1}`} /></div>{remove}</div>;
      return <details key={index} open={wrong || (open[index] ?? items.length <= 3)} className="min-w-0 rounded-md border border-slate-700 p-2"
        onToggle={event => { const now = event.currentTarget.open; setOpen(state => state[index] === now ? state : { ...state, [index]: now }); }}>
        <summary className="min-h-11 cursor-pointer break-words py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">{humanize(name)} {title(item, index)}{wrong ? " · needs correction" : ""}</summary>
        <div className="space-y-3 pt-2">
          {node.item.kind === "object" ? <><Errors path={at} problems={shared.problems} /><ObjectFields {...shared} node={node.item} path={at} /></>
            : <ModelRunField {...shared} node={node.item} path={at} name={`${name} ${index + 1}`} />}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={action} disabled={full} onClick={() => put([...items.slice(0, index + 1), item, ...items.slice(index + 1)])} aria-label={`Copy ${humanize(name)} ${index + 1}`}>Copy</button>{remove}
          </div>
        </div>
      </details>;
    })}</div>
    <div className="flex flex-wrap gap-2">
      {items.length > visible && <button type="button" className={action} onClick={() => setShown(visible + PAGE)}>Show {Math.min(PAGE, items.length - visible)} more of {items.length}</button>}
      <button type="button" className={action} disabled={full} onClick={() => { put([...items, emptyDraft(node.item)]); setOpen(state => ({ ...state, [items.length]: true })); setShown(Math.max(visible, items.length + 1)); }}>
        Add to {humanize(name).toLowerCase()}</button>
    </div>
  </fieldset>;
}

/** All values of a list as text, so that a column of a spreadsheet can be pasted. The list changes only on request, and only when every line can be read. */
function ColumnText({ node, name, id, items, onItems }: { node: Extract<FormNode, { kind: "list" }>; name: string; id: string; items: Draft[]; onItems: (next: Draft[]) => void }) {
  const [text, setText] = useState<string | null>(null), [answer, setAnswer] = useState<{ text: string; wrong: boolean } | null>(null);
  const use = () => {
    const read = readColumn(node, text ?? "");
    if ("error" in read) return setAnswer({ text: `${read.error} The list was not changed.`, wrong: true });
    onItems(read.items);
    setText(null);
    setAnswer({ text: `The list now has ${read.items.length} value${read.items.length === 1 ? "" : "s"}.`, wrong: false });
  };
  return <div className="min-w-0 space-y-2">
    {text === null ? <button type="button" className={action} aria-label={`Paste or edit ${humanize(name).toLowerCase()} as text`} onClick={() => { setText(columnText(node.item, items)); setAnswer(null); }}>Paste or edit as text</button>
      : <><label htmlFor={id} className="block text-sm font-semibold">{humanize(name)}, one value per line</label>
        <textarea id={id} rows={8} spellCheck={false} autoComplete="off" className={`${control} ${answer?.wrong ? "border-amber-400" : "border-slate-500"} font-mono text-sm`} value={text}
          aria-invalid={answer?.wrong || undefined} aria-describedby={answer ? `${id}-answer` : undefined} onChange={event => setText(event.currentTarget.value)} />
        <div className="flex flex-wrap gap-2"><button type="button" className={action} onClick={use}>Use these values</button>
          <button type="button" className={action} onClick={() => { setText(null); setAnswer(null); }}>Cancel</button></div></>}
    <p id={`${id}-answer`} role="status" className={`text-sm ${answer?.wrong ? "text-amber-300" : ""}`}>{answer?.text}</p>
  </div>;
}
