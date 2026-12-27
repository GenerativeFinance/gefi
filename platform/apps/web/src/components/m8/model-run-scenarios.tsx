"use client";

import { useMemo, useState } from "react";
import { draftAt, filledPlaces, unitText, withDraft, type Draft, type FormNode, type Json, type Problem } from "@/lib/m8/model-run-form";
import { csvCell, moneyOfRun, readable, reasonText, type Money, type ServedContract, type ShownRun } from "@/lib/m8/model-run";
import { figureRows, figuresOf, type RunSummary } from "@/lib/m8/model-run-summary";
import { ComparisonTable, placeText, runButton, runSelect, runTitle, saveFile } from "./model-run-result";

type Change = { path: string; value: string };
type Scenario = { id: number; name: string; changes: Change[] };
type Stored = { names: string[]; changes: string[]; runs: ShownRun[] };
const MAX_SCENARIOS = 4, MAX_CHANGES = 8;
const nameOf = (path: string) => path.split(".").filter(part => !/^\d+$/.test(part)).at(-1) ?? path;

/** Runs the form as the base, and once for each scenario that the person describes. No scenario is suggested. */
export function ModelRunScenarios({ form, draft, money, summary, tables, busy, check, read, run }: {
  form: FormNode; draft: Draft; money: Money; summary: RunSummary | null; tables: ServedContract["contract"]["result"]["tables"]; busy: boolean;
  check: (draft: Draft) => Record<string, Json> | null; read: (draft: Draft) => { input: Record<string, Json> | null; problems: Problem[] };
  run: (inputs: Record<string, Json>[], each: (run: ShownRun) => void) => Promise<boolean | undefined>;
}) {
  const places = useMemo(() => filledPlaces(form, draft), [form, draft]), first = places[0];
  const [scenarios, setScenarios] = useState<Scenario[]>([]), [next, setNext] = useState(1), [note, setNote] = useState("");
  const [stored, setStored] = useState<Stored>({ names: [], changes: [], runs: [] });
  const edit = (id: number, change: (scenario: Scenario) => Scenario) => setScenarios(kept => kept.map(item => item.id === id ? change(item) : item));
  const fresh = (): Change[] => first ? [{ path: first.path, value: first.entry }] : [];
  const changeText = ({ path, value }: Change) => `${placeText(path)}: ${readable(nameOf(path), value, money)}`;

  const start = () => {
    if (busy) return;
    if (!scenarios.length) return setNote("Add a scenario first.");
    const base = check(draft);
    if (!base) return setNote("Nothing was run: the inputs in the form need correction first.");
    const names = scenarios.map((item, index) => item.name.trim() || `Scenario ${index + 1}`);
    if (new Set(["Base", ...names]).size !== names.length + 1) return setNote("Nothing was run: give each scenario its own name. “Base” is the form itself.");
    const inputs = [base];
    for (const [index, { changes }] of scenarios.entries()) {
      if (new Set(changes.map(item => item.path)).size !== changes.length) return setNote(`Nothing was run: ${names[index]} changes the same input twice.`);
      if (changes.some(item => typeof draftAt(draft, item.path) !== "string")) return setNote(`Nothing was run: ${names[index]} changes an input that is no longer in the form.`);
      const { input, problems } = read(changes.reduce((entries, item) => withDraft(entries, item.path, item.value), draft));
      if (!input) return setNote(`Nothing was run: ${names[index]} is not allowed. ${placeText(problems[0]!.path) || "The whole input"}: ${problems[0]!.text}`);
      if (JSON.stringify(input) === JSON.stringify(base)) return setNote(`Nothing was run: ${names[index]} changes nothing.`);
      inputs.push(input);
    }
    setNote("");
    setStored({ names: ["Base", ...names], changes: ["The inputs in the form", ...scenarios.map(item => item.changes.map(changeText).join("; "))], runs: [] });
    let done = 0;
    void run(inputs, item => { done++; setStored(kept => ({ ...kept, runs: [...kept.runs, item] })); })
      .then(complete => { if (complete === false) setNote(`Only ${done} of ${inputs.length} runs were stored. The message above says why.`); });
  };

  const { runs } = stored, names = stored.names.slice(0, runs.length);
  const rows = figureRows(runs.map(item => ({ figures: item.output ? figuresOf(summary, tables, item.output, placeText) : [], money: moneyOfRun(item) })));
  const outcome = (item: ShownRun) => item.status === "passed" ? "Calculated" : `${item.status}${item.reason ? `: ${reasonText(item.reason)}` : ""}`;
  const save = () => saveFile(`gefi-scenarios-${runs[0]!.runId.slice(0, 8)}.csv`, "text/csv", [["Figure", ...names], ["Run", ...runs.map(item => item.runId)], ["Changed inputs", ...stored.changes.slice(0, runs.length)],
    ["Outcome", ...runs.map(outcome)], ...rows.map(row => [row.label, ...row.cells])].map(cells => cells.map(csvCell).join(",")).join("\r\n") + "\r\n");

  return <details className="min-w-0 rounded-md border border-slate-700 p-3" data-testid="model-run-scenarios">
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">Compare your own scenarios</summary>
    <div className="min-w-0 space-y-3 pt-2">
      <p className="text-sm">A scenario changes one or more inputs together. All others stay as they are in the form. The form runs first as the base, and every run is stored in this project. The names and this table stay on this page only, so save the table if you need it.</p>
      {!first ? <p className="text-sm">Fill in the form first.</p> : <>
        {scenarios.map((scenario, index) => <fieldset key={scenario.id} className="min-w-0 space-y-3 rounded-md border border-slate-700 p-3">
          <legend className="px-1 text-sm font-semibold">Scenario {index + 1}</legend>
          <label className="block text-sm">Name<input className={runSelect} maxLength={60} value={scenario.name} onChange={event => { const name = event.currentTarget.value; edit(scenario.id, item => ({ ...item, name })); }} /></label>
          {scenario.changes.map((change, at) => <ChangeRow key={at} change={change} places={places} label={`change ${at + 1} of scenario ${index + 1}`} removable={scenario.changes.length > 1}
            onChange={value => edit(scenario.id, item => ({ ...item, changes: item.changes.map((kept, place) => place === at ? value : kept) }))}
            onRemove={() => edit(scenario.id, item => ({ ...item, changes: item.changes.filter((_, place) => place !== at) }))} />)}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={runButton} disabled={scenario.changes.length >= MAX_CHANGES} onClick={() => edit(scenario.id, item => ({ ...item, changes: [...item.changes, ...fresh()] }))}>Change another input</button>
            <button type="button" className={runButton} onClick={() => setScenarios(kept => kept.filter(item => item.id !== scenario.id))}>Remove scenario {index + 1}</button>
          </div>
        </fieldset>)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={runButton} disabled={scenarios.length >= MAX_SCENARIOS} onClick={() => { setScenarios(kept => [...kept, { id: next, name: `Scenario ${next}`, changes: fresh() }]); setNext(value => value + 1); }}>Add a scenario</button>
          {scenarios.length > 0 && <button type="button" className={runButton} aria-disabled={busy} onClick={start}>Run the base and {scenarios.length} scenario{scenarios.length === 1 ? "" : "s"}</button>}
        </div></>}
      <p role="status" className="break-words text-sm">{note || (runs.length ? `${runs.length} of ${stored.names.length} runs stored.` : "")}</p>
      {runs.length > 0 && <>
        <ComparisonTable caption="Runs of these scenarios" head={["Scenario", "Changed inputs", "Run", "Outcome"]} rows={runs.map((item, index) => [names[index]!, stored.changes[index]!, runTitle(item), outcome(item)])} />
        {rows.length > 0 ? <ComparisonTable caption="Main results, and every other figure that differs" head={["Figure", ...names]} rows={rows.map(row => [row.label, ...row.cells])} />
          : <p className="text-sm">No single figure differs. Open a run to compare its rows.</p>}
        <button type="button" className={runButton} onClick={save}>Save this table (CSV)</button>
      </>}
    </div>
  </details>;
}

function ChangeRow({ change, places, label, removable, onChange, onRemove }: { change: Change; places: ReturnType<typeof filledPlaces>; label: string; removable: boolean;
  onChange: (change: Change) => void; onRemove: () => void }) {
  const place = places.find(item => item.path === change.path), unit = unitText(nameOf(change.path));
  const options = place?.node.kind === "enum" ? place.node.values.map(String) : place?.node.kind === "boolean" ? ["true", "false"] : null;
  return <div className="flex min-w-0 flex-wrap items-end gap-3">
    <label className="min-w-0 text-sm">Input to change<select className={runSelect} aria-label={`Input, ${label}`} value={place ? change.path : ""}
      onChange={event => { const path = event.currentTarget.value; onChange({ path, value: places.find(item => item.path === path)?.entry ?? "" }); }}>
      {!place && <option value="">No longer in the form</option>}{places.map(item => <option key={item.path} value={item.path}>{placeText(item.path)}</option>)}</select></label>
    <label className="min-w-0 text-sm">New value{unit && ` (${unit})`}{options
      ? <select className={runSelect} aria-label={`New value, ${label}`} value={change.value} onChange={event => onChange({ ...change, value: event.currentTarget.value })}>{options.map(item => <option key={item} value={item}>{readable("", item, null)}</option>)}</select>
      : <input className={runSelect} aria-label={`New value, ${label}`} value={change.value} onChange={event => onChange({ ...change, value: event.currentTarget.value })} />}</label>
    {removable && <button type="button" className={runButton} aria-label={`Remove this change, ${label}`} onClick={onRemove}>Remove this change</button>}
  </div>;
}
