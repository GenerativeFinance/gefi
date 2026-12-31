"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { draftAt, filledPlaces, moneyOf, unitText, withDraft, type Draft, type FormNode, type Json, type Problem } from "@/lib/m8/model-run-form";
import { csvCell, moneyOfRun, readable, type RunContext, type ServedContract, type ShownRun } from "@/lib/m8/model-run";
import { figureRows, figuresOf, type RunSummary } from "@/lib/m8/model-run-summary";
import { changedInput, changesFor, comparisonErrorText, comparisonReason, listComparisons, readComparison, readSlot, resumeComparison, saveComparison, valueAt,
  type SavedComparison, type ScenarioChange, type ScenarioComparison, type ScenarioPlan, type ShownSlot } from "@/lib/m8/scenario-comparison";
import { ComparisonTable, placeText, runButton, runSelect, saveFile, shortId } from "./model-run-result";

type Change = { path: string; value: string };
type Scenario = { id: number; slotId?: string; name: string; changes: Change[] };
type Open = { comparison: ScenarioComparison; shown: ShownSlot[] };
type List = { saved: SavedComparison[]; unreadable: number };
const MAX_SCENARIOS = 4, MAX_CHANGES = 8, WAIT_MS = 2_000, WAITS = 40;
const STATES = { pending: "Not run yet", running: "Running now", completed: "Calculated", failed: "Failed", withheld: "Withheld" } as const;
const nameOf = (path: string) => path.split(".").filter(part => !/^\d+$/.test(part)).at(-1) ?? path;

/** Runs the form as the base, and once for each scenario that the person describes. No scenario is suggested. The project keeps the comparison (#2310). */
export function ModelRunScenarios({ scope, versionId, model, runnable, form, draft, summary, tables, busy, check, read, load, onRun, onStored, work }: {
  scope: RunContext["scope"]; versionId: string; model: { id: string; version?: number } | undefined; runnable: boolean;
  form: FormNode; draft: Draft; summary: RunSummary | null; tables: ServedContract["contract"]["result"]["tables"]; busy: boolean;
  check: (draft: Draft) => Record<string, Json> | null; read: (draft: Draft) => { input: Record<string, Json> | null; problems: Problem[] };
  /** Puts these inputs in the form and gives the entries, or null when they do not fit it. */
  load: (input: Record<string, Json>) => ((input: Record<string, Json>) => Draft) | null;
  onRun: (run: ShownRun) => void; onStored: () => void; work: (action: (signal: AbortSignal) => Promise<void>) => void;
}) {
  const places = useMemo(() => filledPlaces(form, draft), [form, draft]), first = places[0];
  const [scenarios, setScenarios] = useState<Scenario[]>([]), [next, setNext] = useState(1), [title, setTitle] = useState(""), [note, setNote] = useState("");
  const [list, setList] = useState<List | string>(), [chosen, setChosen] = useState(""), [open, setOpen] = useState<Open | null>(null);
  /** The comparison that the next run changes. Its plan is kept, so that an unchanged one is only continued. */
  const [editing, setEditing] = useState<{ id: string; modelId: string; revision: number; plan: string } | null>(null);
  const sent = useRef<{ body: string; key: string } | null>(null), heading = useRef<HTMLHeadingElement>(null), focus = useRef(false);
  useEffect(() => { if (open && focus.current) { focus.current = false; heading.current?.focus(); } }, [open]);
  const edit = (id: number, change: (scenario: Scenario) => Scenario) => setScenarios(kept => kept.map(item => item.id === id ? change(item) : item));
  const fresh = (): Change[] => first ? [{ path: first.path, value: first.entry }] : [];

  const refresh = async (signal: AbortSignal) => {
    const answer = await listComparisons(scope, versionId, signal);
    if (!signal.aborted) setList(answer.ok ? answer.data : comparisonErrorText(answer));
  };
  /** Shows a comparison with the exact runs that it points at. A run that is already on the page is not read again. */
  const present = async (comparison: ScenarioComparison, known: ShownSlot[], signal: AbortSignal) => {
    const shown = await Promise.all(comparison.slots.map(async slot => {
      const kept = slot.run && known.find(item => item.run?.runId === slot.run!.runId && item.slot.inputSha256 === slot.inputSha256);
      return kept ? { ...kept, slot } : readSlot(scope, versionId, slot, signal);
    }));
    if (signal.aborted) return shown;
    for (const { run } of shown) if (run && !known.some(item => item.run?.runId === run.runId)) onRun(run);
    setOpen({ comparison, shown });
    return shown;
  };
  /** Runs what is left, one scenario for each request, and shows each result as it is stored. */
  const advance = async (from: ScenarioComparison, known: ShownSlot[], retry: boolean, signal: AbortSignal) => {
    let current = from, shown = await present(current, known, signal), waits = 0, failed = retry ? current.slots.filter(slot => slot.state === "failed").length : 0;
    const stored = () => `${current.slots.filter(slot => slot.run).length} of ${current.slots.length} runs stored.`;
    while (!signal.aborted) {
      const waiting = current.slots.find(slot => slot.state === "pending" || slot.state === "running");
      if (!waiting && !failed) return setNote(stored());
      setNote(`${stored()} Running…`);
      const answer = await resumeComparison(scope, current, !waiting, signal);
      if (signal.aborted) return;
      if (!answer.ok && answer.code === "comparison_running" && waits++ < WAITS) {
        await new Promise(resolve => setTimeout(resolve, WAIT_MS));
        const read = await readComparison(scope, versionId, current.id, signal);
        if (signal.aborted) return;
        if (read.ok && read.data.revision === current.revision) { current = read.data; shown = await present(current, shown, signal); }
        continue;
      }
      if (!answer.ok) return setNote(`${stored()} ${comparisonErrorText(answer)}`);
      if (!waiting) failed--;
      current = answer.data;
      onStored();
      shown = await present(current, shown, signal);
      const after = current.slots.find(slot => slot.id === waiting?.id);
      if (after?.state === "pending" && after.reason) return setNote(`${stored()} ${after.name} was not run. ${comparisonReason(after.reason)}`);
    }
  };

  const start = () => {
    if (busy || !model) return;
    if (!model.version) return setNote("Choose a workspace model that has a saved revision.");
    if (!scenarios.length) return setNote("Add a scenario first.");
    const base = check(draft);
    if (!base) return setNote("Nothing was run: the inputs in the form need correction first.");
    const names = scenarios.map((item, index) => item.name.trim() || `Scenario ${index + 1}`);
    if (new Set(["base", ...names.map(name => name.normalize("NFKC").toLowerCase())]).size !== names.length + 1) return setNote("Nothing was run: give each scenario its own name. “Base” is the form itself.");
    const variants: ScenarioPlan["variants"] = [], changed = editing?.modelId === model.id ? editing : null;
    for (const [index, { slotId, changes }] of scenarios.entries()) {
      if (new Set(changes.map(item => item.path)).size !== changes.length) return setNote(`Nothing was run: ${names[index]} changes the same input twice.`);
      if (changes.some(item => typeof draftAt(draft, item.path) !== "string")) return setNote(`Nothing was run: ${names[index]} changes an input that is no longer in the form.`);
      const { input, problems } = read(changes.reduce((entries, item) => withDraft(entries, item.path, item.value), draft));
      if (!input) return setNote(`Nothing was run: ${names[index]} is not allowed. ${placeText(problems[0]!.path) || "The whole input"}: ${problems[0]!.text}`);
      if (JSON.stringify(input) === JSON.stringify(base)) return setNote(`Nothing was run: ${names[index]} changes nothing.`);
      const exact = changesFor(base, input, changes.map(item => item.path));
      if (!exact) return setNote(`Nothing was run: ${names[index]} changes more than single values, so it cannot be saved.`);
      variants.push({ ...(slotId && changed && { slotId }), name: names[index]!, changes: exact });
    }
    const plan: ScenarioPlan = { name: title.trim() || `Comparison with ${names.join(", ")}`.slice(0, 60).trim(), versionId, modelId: model.id, modelVersion: model.version, input: base, variants }, body = JSON.stringify([changed?.id, plan]);
    setNote("");
    work(async signal => {
      const known = open?.shown ?? [];
      if (changed && changed.plan === body && open?.comparison.id === changed.id) return advance(open.comparison, known, false, signal);
      // The key stays with the same plan until the service gives a definite answer, so a retry never saves it twice.
      if (sent.current?.body !== body) sent.current = { body, key: crypto.randomUUID() };
      const answer = await saveComparison(scope, plan, changed, sent.current.key, signal);
      if (signal.aborted) return;
      if (!answer.ok) {
        if (answer.status >= 400 && answer.status < 500) sent.current = null;
        return setNote(`Nothing was run. ${comparisonErrorText(answer)}`);
      }
      sent.current = null;
      const slots = answer.data.slots.slice(1), saved = { ...plan, variants: plan.variants.map((item, index) => ({ slotId: slots[index]!.id, name: item.name, changes: item.changes })) };
      setScenarios(kept => kept.map((item, index) => ({ ...item, slotId: slots[index]!.id })));
      setTitle(answer.data.name);
      setEditing({ id: answer.data.id, modelId: model.id, revision: answer.data.revision, plan: JSON.stringify([answer.data.id, saved]) });
      void refresh(signal);
      await advance(answer.data, known, false, signal);
    });
  };
  const reopen = () => work(async signal => {
    setNote("");
    const answer = await readComparison(scope, versionId, chosen, signal);
    if (signal.aborted) return;
    if (!answer.ok) { setOpen(null); return setNote(comparisonErrorText(answer)); }
    focus.current = true;
    await present(answer.data, [], signal);
    if (!signal.aborted) setNote(`${answer.data.slots.filter(slot => slot.run).length} of ${answer.data.slots.length} runs stored. Nothing was calculated to open this.`);
  });
  /** The form gets the base, and the scenarios get their changes. The next run then saves the next revision. */
  const toForm = ({ id, modelId, name, revision, input, slots }: ScenarioComparison) => {
    const entries = load(input);
    if (!entries) return;
    const kept = slots.slice(1).map((slot, index) => { const changed = changedInput(input, slot.changes), typed = changed && entries(changed);
      return { id: next + index, slotId: slot.id, name: slot.name, changes: slot.changes.map(({ path, value }) => { const entry = typed ? draftAt(typed, path) : undefined; return { path, value: typeof entry === "string" ? entry : String(value) }; }) }; });
    setScenarios(kept);
    setNext(next + kept.length);
    setTitle(name);
    setEditing({ id, modelId, revision, plan: "" });
    setNote(`Revision ${revision} is in the form. Running it saves revision ${revision + 1}. Runs of unchanged scenarios are kept.`);
  };

  /** Reads everything again first. When any figure may no longer be read, no file is made and the page shows why. */
  const save = ({ comparison: { id, revision } }: Open) => work(async signal => {
    const answer = await readComparison(scope, versionId, id, signal);
    if (signal.aborted) return;
    if (!answer.ok) { setOpen(null); return setNote(`No file was saved. ${comparisonErrorText(answer)}`); }
    const shown = await Promise.all(answer.data.slots.map(slot => readSlot(scope, versionId, slot, signal)));
    if (signal.aborted) return;
    setOpen({ comparison: answer.data, shown });
    const lost = shown.find(item => item.failure);
    if (lost) return setNote(`No file was saved. The run of ${lost.slot.name} cannot be read now. ${comparisonErrorText(lost.failure!)}`);
    if (answer.data.revision !== revision) return setNote("No file was saved. Another page saved a newer revision, which is shown now.");
    const { names, facts, figures } = tableOf({ comparison: answer.data, shown }), wide = (cells: string[], changes?: string[]) => cells.flatMap((cell, index) => index ? [cell, changes?.[index] ?? ""] : [cell]);
    const lines = [["Figure", ...wide(names, names.map(name => `${name}: change from Base`))], ["Run", ...wide(shown.map(item => item.run?.runId ?? ""))], ["Outcome", ...wide(facts.map(item => item.outcome))],
      ["Changed inputs", ...wide(facts.map(item => item.changes))], ...figures.map(row => [row.label, ...wide(row.cells, row.changes.map(text => text.replace(/^\+/, "")))]), ["Comparison", `${answer.data.name}, revision ${revision}`]];
    saveFile(`gefi-scenarios-${id.slice(0, 8)}-r${revision}.csv`, "text/csv", `${lines.map(cells => cells.map(csvCell).join(",")).join("\r\n")}\r\n`);
    setNote("The table is saved to a file on this device.");
  });
  const tableOf = ({ comparison, shown }: Open) => {
    const inputs = moneyOf(comparison.input);
    const changeText = ({ path, value }: ScenarioChange) => `${placeText(path)}: ${readable(nameOf(path), value, inputs)} (Base: ${readable(nameOf(path), valueAt(comparison.input, path), inputs)})`;
    return { names: shown.map(item => item.slot.name),
      facts: shown.map(({ slot, missing }) => ({ changes: slot.changes.map(changeText).join("; ") || "None", outcome: missing && missing !== STATES[slot.state] ? `${STATES[slot.state]}. ${missing}` : STATES[slot.state] })),
      figures: figureRows(shown.map(({ run, missing }) => ({ figures: run?.output ? figuresOf(summary, tables, run.output, placeText) : [], money: run ? moneyOfRun(run) : null, missing }))) };
  };
  const table = open && tableOf(open), left = open?.comparison.slots.some(slot => slot.state === "pending" || slot.state === "running"), failed = open?.comparison.slots.some(slot => slot.state === "failed" && slot.run);
  const several = `${scenarios.length} scenario${scenarios.length === 1 ? "" : "s"}`;

  return <details className="min-w-0 rounded-md border border-slate-700 p-3" data-testid="model-run-scenarios" onToggle={event => {
    if (!event.currentTarget.open || list !== undefined) return;
    const controller = new AbortController();
    void refresh(controller.signal);
  }}>
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">Compare your own scenarios</summary>
    <div className="min-w-0 space-y-3 pt-2">
      <p className="text-sm">A scenario changes one or more inputs together. All others stay as they are in the form. The form runs first as the base. This project keeps the comparison, its names and every run, so it can be opened or continued later.</p>
      {typeof list === "string" ? <p className="text-sm">The saved comparisons could not be read. {list}</p> : !list ? <p className="text-sm">Reading the saved comparisons…</p> : <>
        {list.saved.length > 0 ? <div className="flex min-w-0 flex-wrap items-end gap-3">
          <label className="min-w-0 text-sm">Saved comparison<select className={runSelect} value={chosen} onChange={event => setChosen(event.currentTarget.value)}>
            <option value="">Choose a saved comparison</option>
            {list.saved.map(item => <option key={item.id} value={item.id}>{item.name} · revision {item.revision} · {item.scenarios + 1} runs · {item.updatedAt.slice(0, 16).replace("T", " ")} UTC</option>)}</select></label>
          <button type="button" className={runButton} aria-disabled={busy || !chosen} onClick={() => { if (!busy && chosen) reopen(); }}>Open this comparison</button>
        </div> : <p className="text-sm">No comparison of this version is saved yet.</p>}
        {list.unreadable > 0 && <p className="text-sm">{list.unreadable} saved comparison{list.unreadable === 1 ? "" : "s"} of this project cannot be shown.</p>}</>}
      {!runnable || !model ? null : !first ? <p className="text-sm">Fill in the form first.</p> : <>
        <label className="block text-sm">Name of this comparison (optional)<input className={runSelect} maxLength={60} value={title} onChange={event => setTitle(event.currentTarget.value)} /></label>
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
        {editing && <p className="text-sm">Changes here are saved as the next revision of the comparison that you ran or opened last.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={runButton} disabled={scenarios.length >= MAX_SCENARIOS} onClick={() => { setScenarios(kept => [...kept, { id: next, name: `Scenario ${next}`, changes: fresh() }]); setNext(value => value + 1); }}>Add a scenario</button>
          {scenarios.length > 0 && <button type="button" className={runButton} aria-disabled={busy} onClick={start}>Run the base and {several}</button>}
          {editing && <button type="button" className={runButton} onClick={() => { setEditing(null); setTitle(""); setNote("The next run saves a new comparison."); }}>Start a new comparison</button>}
        </div></>}
      <p role="status" className="break-words text-sm">{note}</p>
      {open && table && <section className="min-w-0 space-y-3" aria-label={`Comparison ${open.comparison.name}`} data-testid="model-run-saved-comparison">
        <h4 ref={heading} tabIndex={-1} className="break-words font-semibold focus:outline focus:outline-2 focus:outline-cyan-300">{open.comparison.name} · revision {open.comparison.revision}</h4>
        {open.comparison.stale && !open.comparison.complete && <p className="text-sm">{comparisonReason(open.comparison.stale)}</p>}
        <div className="flex flex-wrap gap-2">
          {runnable && open.comparison.mayResume && left && <button type="button" className={runButton} aria-disabled={busy} onClick={() => { if (!busy) work(signal => advance(open.comparison, open.shown, false, signal)); }}>Continue this comparison</button>}
          {runnable && open.comparison.mayResume && !left && failed && <button type="button" className={runButton} aria-disabled={busy} onClick={() => { if (!busy) work(signal => advance(open.comparison, open.shown, true, signal)); }}>Run the failed ones again</button>}
          {runnable && <button type="button" className={runButton} aria-disabled={busy} onClick={() => { if (!busy) toForm(open.comparison); }}>Put this comparison in the form</button>}
          <button type="button" className={runButton} aria-disabled={busy} onClick={() => { if (!busy) save(open); }}>Save this table (CSV)</button>
        </div>
        <ComparisonTable caption="Runs of these scenarios" head={["Scenario", "Changed inputs", "Run", "Outcome"]} rows={open.shown.map(({ slot, run }, index) => [slot.name, table.facts[index]!.changes,
          run ? `Run ${shortId(run.runId)} · ${run.createdAt.slice(0, 16).replace("T", " ")} UTC` : "None shown", table.facts[index]!.outcome])} />
        {table.figures.length > 0 ? <ComparisonTable caption="Main results, and every other figure that differs, with the change from the base" head={["Figure", ...table.names]}
          rows={table.figures.map(row => [row.label, ...row.cells.map((cell, index) => row.changes[index] ? `${cell} (${row.changes[index]})` : cell)])} />
          : open.shown.some(item => item.run?.output) && <p className="text-sm">No single figure differs. Open a run to compare its rows.</p>}
      </section>}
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
