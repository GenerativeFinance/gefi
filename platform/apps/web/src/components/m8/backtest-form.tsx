"use client";

import { useEffect, useRef, useState } from "react";
import { button, Facts, field, panel, ProblemNote } from "./project-backtests";
import { BacktestInput, listStudies, lostAccess, money, Preview, previewStudy, RULES, sampleInput, saveStudy, stateText, type Problem, type Rule } from "@/lib/m8/project-backtests";
import { isId } from "@/lib/m8/project-model-registry";
import type { z } from "zod";

/** `head` is the newest version the analyst has seen; `from` is the one being edited. Both are null for a new study. */
export type Draft = { study: string; name: string; reason: string; head: number | null; from: number | null; input: BacktestInput };
const MAX_FILE = 224 * 1024;

export function BacktestForm({ project, draft, onChange, onSaved, onLost, onClose }: {
  project: string; draft: Draft; onChange: (draft: Draft) => void; onSaved: (study: string, version: number) => void; onLost: () => void; onClose: () => void;
}) {
  const { input } = draft, { strategy, plan } = input, { costs } = plan;
  const [preview, setPreview] = useState<{ of: BacktestInput; data: z.infer<typeof Preview> }>();
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState<"preview" | "save">();
  const heading = useRef<HTMLHeadingElement>(null), result = useRef<HTMLHeadingElement>(null), request = useRef<AbortController>(null);
  useEffect(() => { heading.current?.focus(); return () => request.current?.abort(); }, []);
  // A preview speaks only for the exact input it was made from.
  const current = preview?.of === input ? preview.data : null;
  useEffect(() => { if (current) result.current?.focus(); }, [current]);

  const set = (next: Partial<BacktestInput>) => { request.current?.abort(); setBusy(undefined); setProblem(undefined); onChange({ ...draft, input: { ...input, ...next } }); };
  const text = (id: string, label: string, value: string, change: (value: string) => void, hint?: string) => <div className="min-w-0">
    <label htmlFor={`bt-${id}`} className="block text-sm font-semibold">{label}</label>
    <input id={`bt-${id}`} className={field} value={value} autoComplete="off" aria-describedby={hint ? `bt-${id}-hint` : undefined} onChange={event => change(event.currentTarget.value)} />
    {hint && <p id={`bt-${id}-hint`} className="text-xs text-slate-400">{hint}</p>}
  </div>;
  const whole = (id: string, label: string, value: number, change: (value: number) => void) => <div className="min-w-0">
    <label htmlFor={`bt-${id}`} className="block text-sm font-semibold">{label}</label>
    <input id={`bt-${id}`} className={field} type="number" min={0} step={1} value={Number.isNaN(value) ? "" : value} onChange={event => change(event.currentTarget.valueAsNumber)} />
  </div>;
  const cost = (id: "feeBps" | "halfSpreadBps" | "impactBpsPerParticipation" | "fundingBpsAnnual" | "borrowBpsAnnual", label: string) =>
    text(id, label, costs[id], value => set({ plan: { ...plan, costs: { ...costs, [id]: value } } }));

  async function readFile(file: File | undefined) {
    if (!file) return;
    const given = file.size > MAX_FILE ? null : BacktestInput.safeParse(await file.text().then(JSON.parse).catch(() => null));
    if (!given) return setProblem({ kind: "refused", code: "INPUT_TOO_LARGE", text: "That file is larger than 224 KB." });
    if (!given.success) return setProblem({ kind: "refused", code: "INPUT_FIELDS", text: "That file is not a backtest input. Your entries are unchanged." });
    set(given.data);
  }
  async function send(kind: "preview" | "save") {
    const controller = new AbortController(), { signal } = controller;
    request.current?.abort(); request.current = controller; setBusy(kind); setProblem(undefined);
    try {
      const answer = kind === "preview" ? await previewStudy(project, input, signal)
        : await saveStudy(project, draft.study, { name: draft.name.trim(), input, changeReason: draft.reason, headVersion: draft.head, derivedFrom: draft.from }, signal);
      setBusy(undefined);
      if (lostAccess(answer)) return onLost();
      if (answer.kind !== "ok") return setProblem(answer);
      if ("version" in answer.data) onSaved(draft.study, answer.data.version);
      else setPreview({ of: input, data: answer.data });
    } catch { /* replaced by a newer request, or the page was left */ }
  }
  /** After a conflict: save these entries as the version after the newest one, once the analyst has asked for that. */
  async function rebase() {
    const controller = new AbortController();
    request.current?.abort(); request.current = controller; setBusy("save");
    try {
      const answer = await listStudies(project, controller.signal);
      setBusy(undefined);
      if (lostAccess(answer)) return onLost();
      if (answer.kind !== "ok") return setProblem(answer);
      const newest = answer.data.studies.find(row => row.definitionId === draft.study)?.version;
      if (!newest) return setProblem({ kind: "not_found" });
      setProblem(undefined); onChange({ ...draft, head: newest });
    } catch { /* replaced by a newer request, or the page was left */ }
  }
  const conflict = problem?.kind === "refused" && problem.code === "version_conflict";
  const incomplete = !isId(draft.study) ? "Give the study an ID of letters, digits, hyphens or underscores." : !draft.name.trim() ? "Name the study." : !draft.reason.trim() ? "Say why you are saving this version." : !current ? "Preview these settings first." : null;

  return <section className={panel} aria-labelledby="backtest-form">
    <h2 ref={heading} tabIndex={-1} id="backtest-form" className="text-xl font-semibold focus:outline-none">{draft.head === null ? "New study" : `Edit ${draft.study} from version ${draft.from}${draft.head === draft.from ? "" : `, to follow version ${draft.head}`}`}</h2>
    <form className="space-y-5" onSubmit={event => { event.preventDefault(); void send("preview"); }}>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2"><legend className="mb-2 font-semibold">Study</legend>
        {draft.head === null && text("study", "Study ID", draft.study, study => onChange({ ...draft, study }), "Used in links. Letters, digits, hyphens and underscores.")}
        {text("name", "Name", draft.name, name => onChange({ ...draft, name }))}
        {text("reason", "Reason for this version", draft.reason, reason => onChange({ ...draft, reason }))}
      </fieldset>
      <fieldset className="min-w-0 space-y-3"><legend className="mb-2 font-semibold">Synthetic prices</legend>
        <p className="text-sm">{input.feed.id} · version {input.feed.vintage} · {Object.keys(input.bars).join(", ")} · {Object.values(input.bars).reduce((n, path) => n + path.length, 0)} daily prices</p>
        <div className="flex flex-wrap gap-3">
          {(["steady", "delayed"] as const).map(kind => <button key={kind} type="button" className={button} aria-pressed={input.feed.id === kind}
            onClick={() => { const { feed, bars, universe } = sampleInput(kind); set({ feed, bars, universe }); }}>{kind === "steady" ? "Use long swings" : "Use short cycle"}</button>)}
          <div className="min-w-0 max-w-full"><label htmlFor="bt-file" className="block text-sm font-semibold">Or open an input file (JSON)</label>
            <input id="bt-file" type="file" accept="application/json,.json" className="block w-full min-w-0 text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-solid file:border-slate-500 file:bg-transparent file:px-3 file:text-slate-100" onChange={event => { void readFile(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /></div>
        </div>
      </fieldset>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-3"><legend className="mb-2 font-semibold">Strategy</legend>
        <div className="min-w-0"><label htmlFor="bt-rule" className="block text-sm font-semibold">Rule</label>
          <select id="bt-rule" className={field} value={strategy.rule} onChange={event => set({ strategy: { ...strategy, rule: event.currentTarget.value as Rule } })}>{Object.entries(RULES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></div>
        {whole("fast", "Fast window (bars)", strategy.fastBars, fastBars => set({ strategy: { ...strategy, fastBars } }))}
        {whole("slow", "Slow window (bars)", strategy.slowBars, slowBars => set({ strategy: { ...strategy, slowBars } }))}
        {text("quantity", "Units per trade", strategy.quantity, quantity => set({ strategy: { ...strategy, quantity } }))}
        {whole("hold", "Holding period (bars)", strategy.holdBars, holdBars => set({ strategy: { ...strategy, holdBars } }))}
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={strategy.shortAllowed} onChange={event => set({ strategy: { ...strategy, shortAllowed: event.currentTarget.checked } })} />Allow short positions</label>
      </fieldset>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-3"><legend className="mb-2 font-semibold">Costs in basis points</legend>
        {cost("feeBps", "Fee")}{cost("halfSpreadBps", "Half spread")}{cost("impactBpsPerParticipation", "Impact at 100% of volume")}{cost("fundingBpsAnnual", "Funding, yearly")}{cost("borrowBpsAnnual", "Borrowing, yearly")}
        {whole("latency", "Fill delay (bars)", costs.latencyBars, latencyBars => set({ plan: { ...plan, costs: { ...costs, latencyBars } } }))}
      </fieldset>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-3"><legend className="mb-2 font-semibold">Limits and comparison</legend>
        {text("cutoff", "Information cut-off (UTC)", plan.informationCutoff, informationCutoff => set({ plan: { ...plan, informationCutoff } }))}
        {text("cash", `Opening cash (${input.feed.currency})`, plan.openingCash, openingCash => set({ plan: { ...plan, openingCash } }))}
        {text("participation", "Largest share of a day's volume", plan.maxParticipation, maxParticipation => set({ plan: { ...plan, maxParticipation } }), "0.1 means 10%.")}
        {whole("block", "Block length for intervals (trades)", plan.blockLength, blockLength => set({ plan: { ...plan, blockLength } }))}
        {whole("orders", "Most orders allowed", input.maxOrders, maxOrders => set({ maxOrders }))}
        <fieldset className="min-w-0"><legend className="text-sm font-semibold">Benchmarks</legend>
          {["cash", ...Object.keys(input.bars).map(asset => `hold:${asset}`)].map(name => <label key={name} className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={plan.benchmarks.includes(name)} onChange={event => set({ plan: { ...plan, benchmarks: event.currentTarget.checked ? [...plan.benchmarks, name] : plan.benchmarks.filter(other => other !== name) } })} />
            {name === "cash" ? "Cash" : `Hold ${name.slice(5)}`}</label>)}</fieldset>
      </fieldset>
      {problem && <ProblemNote problem={problem} />}
      {conflict && (draft.head === null ? <p className="text-sm">That study ID is taken. Choose another one above.</p> : <div className="space-y-2 text-sm">
        <p>Look at the newest version in the list above in a new tab, then keep your entries as the version after it, or discard them.</p>
        <button type="button" className={button} disabled={!!busy} onClick={() => void rebase()}>Keep my entries after the newest version</button></div>)}
      <div className="flex flex-wrap gap-3"><button type="submit" className={button} disabled={!!busy}>{busy === "preview" ? "Checking…" : "Preview exclusions and spend"}</button>
        <button type="button" className={button} onClick={onClose}>Discard changes</button></div>
    </form>
    {current && <div className="space-y-3 border-t border-slate-700 pt-3" data-testid="backtest-preview">
      <h3 ref={result} tabIndex={-1} className="text-lg font-semibold focus:outline-none">Before you save</h3>
      <p className="text-sm">Results are not shown here, so settings cannot be tuned to them. Orders that lack free cash are found only when the study runs, because that depends on earlier results.</p>
      <Facts rows={[["Decisions", `${current.decisions} from ${current.bars} prices`], ...Object.entries(current.states).map(([state, count]): [string, string] => [stateText(state), String(count)]),
        ["Orders", `${current.orders} of at most ${current.maxOrders}`],
        ["Enough data to decide", `${current.blocks >= current.blocksNeeded ? "Possibly" : "No"}: at most ${current.blocks} blocks of trades, and ${current.blocksNeeded} are needed`], ["Spend", `${money(current.spend.amount, current.spend.currency)}: ${current.spend.reason}`]]} />
      {current.exclusions.length > 0 && <details><summary className="cursor-pointer text-sm">Excluded decisions ({current.exclusions.length})</summary>
        <ul className="list-disc pl-5 text-sm">{current.exclusions.map(row => <li key={row.id}>{row.id} · {stateText(row.reason)}</li>)}</ul></details>}
    </div>}
    <button type="button" className={button} disabled={!!busy || incomplete !== null} aria-describedby="backtest-save-note" onClick={() => void send("save")}>{busy === "save" ? "Saving…" : "Save version"}</button>
    <p id="backtest-save-note" className="text-sm text-slate-400">{incomplete ?? "Saving does not run anything. Someone else has to approve this version first."}</p>
  </section>;
}
