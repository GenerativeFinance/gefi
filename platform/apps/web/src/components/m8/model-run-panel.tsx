"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { changeable, draftAt, draftOf, emptyDraft, formNode, humanize, moneyOf, namedEntries, placeIn, readForm, shifted, valueOf, withDraft, type Draft, type Json, type Problem } from "@/lib/m8/model-run-form";
import { exactText, modelRunBody, moneyOfRun, openModelRun, plotOf, readable, readModelContract, reasonText, replayModelRun, resultFacts, runErrorText, startModelRun,
  type Replay, type RunContext, type ServedContract, type ShownRun } from "@/lib/m8/model-run";
import { readRunSummary, type RunSummary } from "@/lib/m8/model-run-summary";
import { FAILURE_MESSAGES, type Failure, type Outcome } from "@/lib/m8/project-model-registry";
import { readValuationHistory, readWorkspaceModels, type ValuationHistoryRow } from "@/lib/m8/valuation-history";
import { recordHref, reviewHref } from "@/lib/m8/run-record";
import Link from "next/link";
import { ModelRunChart } from "./model-run-chart";
import { ModelRunScenarios } from "./model-run-scenarios";
import { fieldId, ObjectFields } from "./model-run-fields";
import { ComparisonTable, ModelRunComparison, ModelRunResult, placeText, runButton, runSelect, runTitle, saveFile } from "./model-run-result";

/** Kept by the page while access is checked again, so leaving the tab does not lose what was typed. */
export type ModelRunDraft = { modelId: string; draft: Draft | null };
export const emptyModelRunDraft: ModelRunDraft = { modelId: "", draft: null };
type Models = Extract<Awaited<ReturnType<typeof readWorkspaceModels>>, { kind: "ok" }>["data"];
type Loaded = { contract: ServedContract; summary: RunSummary | null; models: Models };
type Message = { text: string; alert: boolean };
const STATUS: Record<ShownRun["status"], string> = {
  passed: "The model calculated a result.", inconclusive: "The model gave figures but does not call them a complete result. Do not use them as one.",
  blocked: "The model stopped: its rules do not allow a complete result for these inputs.", failed: "No result was stored for these inputs.", not_run: "The model has not run.",
};
const runLink = "inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const STEPS = [5, 10, 20], POINTS = [-2, -1, 0, 1, 2], MAX_FILE = 512 * 1024;

export function ModelRunPanel({ projectId, tenantId, versionId, canRun, held, onHeld, onStored }: {
  projectId: string; tenantId: string; versionId: string; canRun: boolean; held: ModelRunDraft; onHeld: (next: ModelRunDraft) => void; onStored: () => void;
}) {
  const [loaded, setLoaded] = useState<Outcome<Loaded>>(), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController(), scope = { projectId, tenantId };
    Promise.all([readModelContract(scope, versionId, controller.signal), readWorkspaceModels(scope, controller.signal)]).then(async ([contract, models]) => {
      const summary = contract.kind === "ok" ? await readRunSummary(contract.data.contract.experimentId, contract.data.version) : null;
      if (controller.signal.aborted) return;
      setLoaded(contract.kind !== "ok" ? contract : models.kind !== "ok" ? models : { kind: "ok", data: { contract: contract.data, models: models.data, summary } });
    }).catch(() => {});
    return () => controller.abort();
  }, [projectId, tenantId, versionId, attempt]);
  return <section aria-labelledby="model-run-heading" className="min-w-0 space-y-4 border-t border-slate-700 pt-4" data-testid="model-run-panel">
    <h3 id="model-run-heading" className="text-lg font-semibold">Run this model</h3>
    {!loaded ? <p role="status">Reading what this version needs…</p> : loaded.kind !== "ok" ? <div role="alert" className="space-y-2">
      <p>{contractProblem(loaded.kind)}</p>
      <button type="button" className={runButton} onClick={() => { setLoaded(undefined); setAttempt(value => value + 1); }}>Try again</button>
    </div> : <Workbench {...loaded.data} scope={{ projectId, tenantId }} canRun={canRun} held={held} onHeld={onHeld} onStored={onStored} />}
  </section>;
}
const contractProblem = (kind: Failure) => kind === "unavailable" ? "The service cannot describe this version right now, so it cannot be run from here. Nothing was changed."
  : kind === "malformed" ? "The service's description of this version could not be checked, so no form is shown." : FAILURE_MESSAGES[kind];

function Workbench({ contract: served, models, summary, scope, canRun, held, onHeld, onStored }: Loaded & { scope: RunContext["scope"]; canRun: boolean;
  held: ModelRunDraft; onHeld: (next: ModelRunDraft) => void; onStored: () => void }) {
  const { contract } = served, schema = contract.inputSchema;
  const form = useMemo(() => formNode(schema), [schema]);
  const draft = held.draft ?? emptyDraft(form), model = models.find(item => item.id === held.modelId) ?? (models.length === 1 ? models[0] : undefined);
  const [problems, setProblems] = useState<Problem[]>([]), [message, setMessage] = useState<Message | null>(null), [busy, setBusy] = useState("");
  const [runs, setRuns] = useState<ShownRun[]>([]), [openId, setOpenId] = useState(""), [otherId, setOtherId] = useState("");
  const sent = useRef<{ body: string; key: string } | null>(null), work = useRef<AbortController | null>(null);
  const status = useRef<HTMLParagraphElement>(null), result = useRef<HTMLHeadingElement>(null), toFocus = useRef("");
  useEffect(() => () => work.current?.abort(), []);
  const money = useMemo(() => moneyOf(valueOf(form, draft).value), [form, draft]);
  const open = runs.find(run => run.runId === openId) ?? null, other = runs.find(run => run.runId === otherId && run.runId !== openId) ?? null;
  const refused = useMemo(() => open?.input && open.refusedAt ? namedEntries(open.input, open.refusedAt) : [], [open]);
  // Only after the result is on the page can its heading take the focus. The next frame can come before that.
  useEffect(() => { if (open && toFocus.current === open.runId) { toFocus.current = ""; result.current?.focus(); } }, [open]);
  const needsDataset = contract.dataRequirement === "snapshot", runnable = canRun && served.execution.status === "available" && !needsDataset;

  const edit = (next: Draft) => { onHeld({ modelId: held.modelId, draft: next }); setProblems([]); };
  const say = (text: string, alert = false) => setMessage({ text, alert });
  const show = (run: ShownRun, focus = true) => {
    setRuns(kept => [run, ...kept.filter(item => item.runId !== run.runId)]);
    setOtherId(previous => openId && openId !== run.runId ? openId : previous);
    setOpenId(run.runId);
    if (focus) toFocus.current = run.runId;
  };
  const goTo = (path: string) => requestAnimationFrame(() => {
    // A missing optional field or an unnamed place has no control of its own: then the nearest one above it gets the focus.
    const parts = path.split(".");
    while (parts.length) { const target = document.getElementById(fieldId(parts.join("."))); if (target) return target.focus(); parts.pop(); }
    status.current?.focus();
  });
  /** The checked input of a set of entries, or null after its problems are shown and the first one has the focus. */
  const checked = (entries: Draft): Record<string, Json> | null => {
    const read = readForm(schema, form, entries);
    if (read.input) return read.input;
    setProblems(read.problems);
    say(`Nothing was run. ${read.problems.length} input${read.problems.length === 1 ? " needs" : "s need"} correction, starting with ${placeText(read.problems[0]!.path) || "the whole input"}: ${read.problems[0]!.text}`, true);
    goTo(read.problems[0]!.path);
    return null;
  };
  async function task<T>(name: string, action: (signal: AbortSignal) => Promise<T>) {
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    setBusy(name);
    setMessage(null);
    try { return await action(controller.signal); } catch { if (!controller.signal.aborted) say("The page could not complete this. Try again.", true); } finally {
      if (work.current === controller) { work.current = null; setBusy(""); }
    }
  }
  /** Stores one run. The key stays with the same request until the service gives a definite answer, so a retry never makes a second run. */
  async function store(input: Record<string, Json>, signal: AbortSignal) {
    if (!model?.version) return void say("Choose a workspace model that has a saved revision.", true);
    const body = modelRunBody({ modelId: model.id, modelVersion: model.version }, input, served.run.maxRequestBytes);
    if (!body) return void say(runErrorText({ status: 413, code: "valuation_request_too_large" }), true);
    if (sent.current?.body !== body) sent.current = { body, key: crypto.randomUUID() };
    const answer = await startModelRun({ scope, versionId: served.id, modelId: model.id, modelVersion: model.version }, body, sent.current.key, signal);
    if (signal.aborted) return;
    if (!answer.ok) {
      if (answer.status >= 400 && answer.status < 500) sent.current = null;
      say(`${runErrorText(answer)} (${answer.code})`, true);
      return;
    }
    sent.current = null;
    onStored();
    return answer.data;
  }
  const start = () => {
    if (busy) return;
    const input = checked(draft);
    if (input) void task("run", async signal => {
      const run = await store(input, signal);
      if (!run) return;
      show(run);
      const [entry, second] = run.refusedAt === null ? [] : namedEntries(input, run.refusedAt);
      if (entry !== undefined && second === undefined) setProblems([{ path: placeIn(form, draft, entry), text: `The model refused this: ${reasonText(run.reason ?? "")}.` }]);
      say(run.unread ? runErrorText({ status: 502, code: run.unread }) : "The run is stored in this project.", !!run.unread);
    });
  };
  const load = (input: unknown, from: string) => {
    try {
      const next = draftOf(form, input as Json);
      onHeld({ modelId: held.modelId, draft: next });
      setProblems([]);
      say(`The inputs of ${from} are in the form. Nothing was run.`);
      return true;
    } catch { say(`The inputs of ${from} do not fit this version, so the form was not changed.`, true); return false; }
  };
  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_FILE) return say("That file is larger than 512 KiB, so it was not read.", true);
    let value: unknown;
    try { value = JSON.parse(await file.text()); } catch { return say("That file is not valid JSON, so the form was not changed.", true); }
    load(value, "the file");
  }

  return <>
    <Method contract={served} summary={summary} />
    {needsDataset ? <p>This version runs only on a dataset of this project, so its inputs cannot be typed here.</p>
      : !runnable ? <p>This version cannot be run in this project now. Its saved runs can still be opened below.</p>
        : models.length === 0 ? <p>This project has no workspace model yet. A run is stored under one, so create a model first.</p>
          : <form noValidate className="min-w-0 space-y-4" onSubmit={event => { event.preventDefault(); start(); }}>
            <p className="text-sm">You supply every input. Nothing is filled in for you, and the service does not fetch market data for this run.</p>
            <label className="block text-sm font-semibold">Workspace model that keeps the run
              <select className={runSelect} value={model?.id ?? ""} onChange={event => { onHeld({ ...held, modelId: event.currentTarget.value }); }}>
                <option value="">Choose a workspace model</option>
                {models.map(item => <option key={item.id} value={item.id}>{item.name}{item.version ? ` · revision ${item.version}` : " · no saved revision"}</option>)}
              </select></label>
            <div className="flex flex-wrap items-center gap-2">
              <label className={`${runButton} inline-flex cursor-pointer items-center focus-within:outline focus-within:outline-2 focus-within:outline-cyan-300`}>Load inputs from a file
                <input type="file" accept="application/json,.json" className="sr-only" onChange={event => { const [file] = event.currentTarget.files ?? []; event.currentTarget.value = ""; void readFile(file); }} /></label>
              <button type="button" className={runButton} onClick={() => { const input = checked(draft); if (input) { saveFile(`gefi-${served.id}-inputs.json`, "application/json", JSON.stringify(input, null, 2)); say("The inputs are saved to a file on this device."); } }}>Save inputs to a file</button>
              <button type="button" className={runButton} onClick={() => { edit(emptyDraft(form)); say("The form is empty."); }}>Clear the form</button>
            </div>
            {form.kind === "object" && <ObjectFields node={form} path="" root={draft} onChange={edit} problems={problems} money={money} />}
            <button type="submit" className={`${runButton} border-cyan-400 font-semibold`} aria-disabled={!!busy}>{busy === "run" ? "Running…" : "Run the model"}</button>
          </form>}
    <p ref={status} tabIndex={-1} role={message?.alert ? "alert" : "status"} className="break-words focus:outline focus:outline-2 focus:outline-cyan-300" data-testid="model-run-message">
      {busy === "run" ? "The model is running…" : busy === "open" ? "Opening the saved run…" : busy === "replay" ? "Calculating the saved run again…" : message?.text}</p>
    {runnable && model && <Sensitivity form={form} draft={draft} money={money} busy={!!busy} check={checked} run={(inputs, each) => task("sensitivity", async signal => {
      for (const input of inputs) { const run = await store(input, signal); if (!run) return false; show(run, false); each(run); }
      return true;
    })} />}
    {!needsDataset && <ModelRunScenarios scope={scope} versionId={served.id} model={model} runnable={runnable} form={form} draft={draft} summary={summary} tables={contract.result.tables} busy={!!busy} check={checked}
      read={entries => readForm(schema, form, entries)} load={input => load(input, "the saved comparison") ? other => draftOf(form, other as Json) : null}
      onRun={run => show(run, false)} onStored={onStored} work={action => void task("scenarios", action)} />}
    <SavedRuns scope={scope} versionId={served.id} models={models} modelId={model?.id ?? ""} refresh={runs.length} busy={!!busy} onOpen={row => void task("open", async signal => {
      const answer = await openModelRun(scope, served.id, row, signal);
      if (signal.aborted) return;
      if (answer.ok) show(answer.data); else say(`${runErrorText(answer)} (${answer.code})`, true);
    })} />
    {open && <section className="min-w-0 space-y-4 rounded-md border border-slate-600 p-3 sm:p-4" aria-labelledby="model-run-result" data-testid="model-run-result">
      <h4 ref={result} tabIndex={-1} id="model-run-result" className="break-words text-base font-semibold focus:outline focus:outline-2 focus:outline-cyan-300">{runTitle(open)}</h4>
      <p data-testid="model-run-status"><strong>{open.status === "passed" ? "Calculated" : open.status === "inconclusive" ? "Inconclusive" : open.status === "blocked" ? "Stopped" : "Refused or failed"}.</strong> {STATUS[open.status]}
        {open.status !== "passed" && open.reason && <> {reasonText(open.reason)} (<code className="break-all">{open.reason}</code>).</>}
        {open.refusedAt && <> The model names this input: <strong data-testid="model-run-refused-at">{placeText(refused.length === 1 && refused[0]!.length > open.refusedAt.length ? refused[0]! : open.refusedAt)}</strong>.
          {refused.length > 1 && ` ${refused.length} of these inputs have that name, and the model does not say which one it refused.`}</>}</p>
      <p className="text-sm">A calculation on the inputs you gave. It is not a forecast, a price or advice, and no one has reviewed it.</p>
      <div className="flex flex-wrap gap-2">
        {open.bytes && open.receipt && <button type="button" className={runButton} onClick={() => saveFile(`gefi-run-${open.runId.slice(0, 8)}.json`, "application/json", open.bytes!)}>Save the stored result (JSON)</button>}
        {open.input && <button type="button" className={runButton} onClick={() => load(open.input, `run ${open.runId.slice(0, 8)}`)}>Put its inputs in the form</button>}
        {open.refusedAt && refused.length === 1 && problems[0]?.path === placeIn(form, draft, refused[0]!) && <button type="button" className={runButton} onClick={() => goTo(problems[0]!.path)}>Go to the refused input</button>}
        {open.receipt && <ReplayButton key={open.runId} run={open} busy={!!busy} replay={() => task("replay", signal => replayModelRun(scope, served.id, open, crypto.randomUUID(), signal))} />}
      </div>
      {runs.length > 1 && <label className="block text-sm font-semibold">Compare with
        <select className={runSelect} value={other?.runId ?? ""} onChange={event => setOtherId(event.currentTarget.value)}>
          <option value="">No comparison</option>{runs.filter(run => run.runId !== open.runId).map(run => <option key={run.runId} value={run.runId}>{runTitle(run)} · {run.status}</option>)}
        </select></label>}
      {other && <ModelRunComparison run={open} other={other} />}
      <ModelRunResult experimentId={contract.experimentId} run={open} other={other} tables={contract.result.tables} summary={summary} />
      {open.receipt && <p className="flex flex-wrap items-center gap-x-4 gap-y-1 break-words text-sm">
        <Link className={runLink} href={recordHref(scope.projectId, open.runId)}>Open the full record and its evidence</Link>
        <Link className={runLink} href={reviewHref(scope.projectId, "valuation_run", open.runId)}>Ask for a review of this run</Link>
        <span>The evidence file can be downloaded after a reviewer has approved this run.</span></p>}
      <details className="text-sm"><summary className="min-h-11 cursor-pointer py-2">Record of this run</summary>
        <dl className="space-y-1 break-all"><dt>Run</dt><dd><code>{open.runId}</code></dd><dt>Manifest</dt><dd><code>{open.manifestId}</code></dd>
          {open.receipt && <><dt>Receipt</dt><dd><code>{open.receipt.id}</code></dd><dt>SHA-256 of the result, checked on this device</dt><dd><code>{open.receipt.artifact.sha256}</code></dd></>}</dl></details>
    </section>}
  </>;
}

function Prose({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === "") return <>Not stated by this version.</>;
  if (Array.isArray(value)) return <ul className="list-disc space-y-1 pl-5">{value.map((item, index) => <li key={index}><Prose value={item} /></li>)}</ul>;
  if (typeof value === "object") return <dl className="space-y-1">{Object.entries(value).map(([name, item]) => <div key={name}><dt className="text-slate-400">{humanize(name)}</dt><dd className="break-words"><Prose value={item} /></dd></div>)}</dl>;
  return <>{String(value).replace(/^[a-z]+(_[a-z0-9]+)+$/, code => reasonText(code))}</>;
}

function Method({ contract: { contract, version }, summary }: { contract: ServedContract; summary: RunSummary | null }) {
  const rows: [string, unknown][] = [["Limits", contract.limitations], ["Permitted use", contract.permittedUse], ["Units", contract.units], ["Time horizon", contract.horizon],
    ["Rounding", contract.rounding], ["Missing values", contract.missingValues], ["When the model refuses", contract.validation.refusalCodes?.map(reasonText) ?? contract.validation.refusalNotes]];
  return <details className="min-w-0 rounded-md border border-slate-700 p-3 text-sm" data-testid="model-run-method">
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">How this version works and what it does not do ({contract.experimentId}, {version})</summary>
    {summary && <p className="break-words pt-2">{summary.method.give} {summary.method.does} {summary.method.get}</p>}
    <dl className="space-y-3 pt-2">{rows.map(([name, value]) => <div key={name}><dt className="font-semibold">{name}</dt><dd className="min-w-0 break-words">
      <Prose value={Array.isArray(value) && !value.length ? null : value} /></dd></div>)}</dl>
  </details>;
}

function ReplayButton({ run, busy, replay }: { run: ShownRun; busy: boolean; replay: () => Promise<Awaited<ReturnType<typeof replayModelRun>> | undefined> }) {
  const [answer, setAnswer] = useState<{ ok: true; data: Replay } | { ok: false; status: number; code: string }>();
  return <>
    <button type="button" className={runButton} aria-disabled={busy} onClick={() => { if (!busy) void replay().then(next => { if (next) setAnswer(next); }); }}>Calculate it again and compare</button>
    <p role="status" className="basis-full break-words text-sm" data-testid="model-run-replay">{!answer ? "" : !answer.ok ? `${runErrorText(answer)} (${answer.code})`
      : !answer.data.finished ? "The second calculation has not finished. Try again in a moment."
        : answer.data.status === "passed" ? `The second calculation gave exactly the same bytes as run ${run.runId.slice(0, 8)}. This shows the result can be repeated, not that it is right.`
          : `The second calculation did not confirm the stored result: ${reasonText(answer.data.reason)} (${answer.data.reason}).`}</p>
  </>;
}

function SavedRuns({ scope, versionId, models, modelId, refresh, busy, onOpen }: { scope: RunContext["scope"]; versionId: string; models: Models; modelId: string;
  refresh: number; busy: boolean; onOpen: (row: ValuationHistoryRow) => void }) {
  const { projectId, tenantId } = scope, [after, setAfter] = useState<string>(), [chosen, setChosen] = useState("");
  const selected = chosen || modelId, [page, setPage] = useState<Awaited<ReturnType<typeof readValuationHistory>>>();
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    readValuationHistory({ projectId, tenantId }, versionId, { model: selected, after }, controller.signal).then(next => { if (!controller.signal.aborted) setPage(next); }).catch(() => {});
    return () => controller.abort();
  }, [projectId, tenantId, versionId, selected, after, refresh]);
  if (!models.length) return null;
  return <section className="min-w-0 space-y-2" aria-labelledby="model-run-saved">
    <h4 id="model-run-saved" className="font-semibold">Open or compare saved runs</h4>
    <label className="block text-sm">Runs of
      <select className={runSelect} value={selected} onChange={event => { setChosen(event.currentTarget.value); setAfter(undefined); setPage(undefined); }}>
        <option value="">Choose a workspace model</option>{models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {!selected ? null : !page ? <p role="status">Reading saved runs…</p> : page.kind !== "ok" ? <p role="status">The saved runs could not be read.</p>
      : page.data.runs.length === 0 ? <p className="text-sm">No saved runs yet.</p> : <ul className="space-y-1 text-sm" aria-label="Runs that can be opened here">
        {page.data.runs.map(row => <li key={row.runId}><button type="button" className={`${runButton} w-full text-left sm:w-auto`} aria-disabled={busy} onClick={() => { if (!busy) onOpen(row); }}>
          Open {runTitle(row)} · {row.status ?? "outcome not readable"}</button></li>)}</ul>}
    {page?.kind === "ok" && <div className="flex flex-wrap gap-2">
      {after && <button type="button" className={runButton} onClick={() => setAfter(undefined)}>Newest runs</button>}
      {page.data.next && <button type="button" className={runButton} onClick={() => setAfter(page.data.next!)}>Older runs</button>}</div>}
  </section>;
}

function Sensitivity({ form, draft, money, busy, check, run }: { form: ReturnType<typeof formNode>; draft: Draft; money: ReturnType<typeof moneyOf>; busy: boolean;
  check: (draft: Draft) => Record<string, Json> | null; run: (inputs: Record<string, Json>[], each: (run: ShownRun) => void) => Promise<boolean | undefined> }) {
  const paths = useMemo(() => changeable(form, draft), [form, draft]);
  const [chosen, setChosen] = useState(""), [step, setStep] = useState(10), [figure, setFigure] = useState(""), [note, setNote] = useState("");
  const [points, setPoints] = useState<{ path: string; rows: { percent: number; used: string; run: ShownRun }[] }>({ path: "", rows: [] });
  const target = paths.find(item => item.path === chosen) ?? paths[0], path = target?.path;
  const nameOf = (at: string) => at.split(".").filter(part => !/^\d+$/.test(part)).at(-1) ?? at;
  const start = () => {
    const base = path === undefined ? undefined : draftAt(draft, path);
    if (busy || target === undefined || path === undefined || typeof base !== "string") return;
    const plan: { percent: number; used: string; input: Record<string, Json> }[] = [];
    for (const place of POINTS) {
      const used = shifted(base, place * step, target.decimal);
      if (plan.some(item => item.used === used)) continue;
      const input = check(withDraft(draft, path, used));
      if (!input) return setNote(`Nothing was run: with ${readable(nameOf(path), used, money)} the inputs are not allowed.`);
      plan.push({ percent: place * step, used, input });
    }
    if (plan.length < 2) return setNote(target.decimal ? "A share of zero is zero, so there is nothing to compare." : "This value is too small to change by whole units, so there is nothing to compare.");
    setNote("");
    setPoints({ path, rows: [] });
    let done = 0;
    void run(plan.map(item => item.input), stored => {
      const { percent, used } = plan[done++]!;
      setPoints(kept => ({ path, rows: [...kept.rows, { percent, used, run: stored }] }));
    }).then(complete => { if (complete === false) setNote(`Only ${done} of ${plan.length} runs were stored. The message above says why.`); });
  };
  const seen = points.rows.map(row => row.run.output ? resultFacts(row.run.output) : []);
  const whole = new Map(seen.flat().filter(fact => plotOf(fact.value) !== null && fact.name !== "minorDigits").map(fact => [fact.path, fact.name]));
  const moves = (key: string) => new Set(seen.flatMap(facts => facts.filter(fact => fact.path === key).map(fact => exactText(fact.value)))).size > 1;
  const keys = [...whole.keys()], units = keys.filter(key => /Minor|Ppm/.test(whole.get(key)!));
  const measure = whole.has(figure) ? figure : units.find(moves) ?? keys.find(moves) ?? units[0] ?? keys[0];
  const rows = points.rows.map(row => ({ ...row, fact: row.run.output && measure !== undefined ? resultFacts(row.run.output).find(item => item.path === measure) : undefined, money: moneyOfRun(row.run) }));
  const unit = measure === undefined ? "" : /Minor/.test(whole.get(measure)!) ? "minor" : /Ppm/.test(whole.get(measure)!) ? "ppm" : "";
  const shared = rows.find(row => row.money)?.money ?? null;
  return <details className="min-w-0 rounded-md border border-slate-700 p-3" data-testid="model-run-sensitivity">
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">See how one input changes the result</summary>
    <div className="min-w-0 space-y-3 pt-2">
      <p className="text-sm">This starts up to five runs. All other inputs stay as they are in the form, and every run is stored in this project. It shows the effect of one input, not how likely a change is.</p>
      {path === undefined ? <p className="text-sm">Fill in the form first. The numbers in it can then be changed here.</p> : <>
        <div className="flex min-w-0 flex-wrap items-end gap-3">
          <label className="min-w-0 text-sm">Input to change<select className={runSelect} value={path} onChange={event => setChosen(event.currentTarget.value)}>{paths.map(item => <option key={item.path} value={item.path}>{placeText(item.path)}</option>)}</select></label>
          <label className="text-sm">Step<select className={runSelect} value={step} onChange={event => setStep(Number(event.currentTarget.value))}>{STEPS.map(item => <option key={item} value={item}>{item}%</option>)}</select></label>
          <button type="button" className={runButton} aria-disabled={busy} onClick={start}>Start these runs</button>
        </div></>}
      <p role="status" className="break-words text-sm">{note || (points.rows.length ? `${points.rows.length} runs stored for ${placeText(points.path)}.` : "")}</p>
      {rows.length > 0 && <>
        {measure !== undefined && <label className="block text-sm">Figure to follow<select className={runSelect} value={measure} onChange={event => setFigure(event.currentTarget.value)}>
          {keys.map(item => <option key={item} value={item}>{placeText(item)}{moves(item) || rows.length < 2 ? "" : " (did not change)"}</option>)}</select></label>}
        {measure !== undefined && rows.length > 1 && <ModelRunChart title={`${placeText(measure)} by change of ${placeText(points.path).toLowerCase()} in %`}
          unit={unit === "minor" ? shared?.currency ?? "minor units" : unit === "ppm" ? "%" : ""}
          lines={[{ name: placeText(measure), points: rows.map(row => ({ x: String(row.percent), text: row.fact ? readable(row.fact.name, row.fact.value, row.money) : "No value",
            plot: row.fact && plotOf(row.fact.value) !== null ? plotOf(row.fact.value)! / (unit === "minor" ? 10 ** (row.money?.minorDigits ?? 0) : unit === "ppm" ? 10_000 : 1) : null })) }]} />}
        <ComparisonTable caption="Runs of this comparison" head={["Change", "Input used", measure === undefined ? "Figure" : placeText(measure), "Outcome"]}
          rows={rows.map(row => [`${row.percent > 0 ? "+" : ""}${row.percent}%`.replace("-", "−"), readable(nameOf(points.path), row.used, money),
            row.fact ? readable(row.fact.name, row.fact.value, row.money) : "No value", row.run.status === "passed" ? "Calculated" : `${row.run.status}${row.run.reason ? `: ${reasonText(row.run.reason)}` : ""}`])} />
      </>}
    </div>
  </details>;
}
