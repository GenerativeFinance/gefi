"use client";

// #2267: the explanation of one stored runway result that works without an assistant: each figure with its date and origin,
// the limits, the way to the sources, and why there is no AI text. There is no send button, because nothing could answer.
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { EXPLANATION_STATES, explainedFigures, FIGURE_KINDS, readRunInputs, RUNWAY_LIMITS } from "@/lib/m8/runway-explanation";
import { recordHref } from "@/lib/m8/run-record";
import type { RunwayResult } from "@/lib/m8/runway-run";

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const link = `inline-flex min-h-11 items-center text-cyan-300 underline ${focusRing}`;

const button = `min-h-11 rounded-md border border-slate-500 px-3 py-2 hover:border-cyan-300 ${focusRing}`;

/** Read when the reader opens it, never kept: closing it, another result or lost access removes the values. */
function Inputs({ result }: { result: RunwayResult }) {
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [answer, setAnswer] = useState<Awaited<ReturnType<typeof readRunInputs>> | { kind: "error" }>();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setAnswer(undefined);
    readRunInputs(result, controller.signal).then((read) => { if (!controller.signal.aborted) setAnswer(read); }, () => { if (!controller.signal.aborted) setAnswer({ kind: "error" }); });
    return () => controller.abort();
  }, [open, result, retry]);
  const list = (rows: readonly { label: string; value: string }[]) => rows.map((row, index) => <div key={index} className="border-t border-slate-800 pt-2">
    <dt>{row.label}</dt><dd className="break-words font-semibold tabular-nums">{row.value}</dd></div>);
  return <details data-testid="runway-inputs" onToggle={(event) => { setOpen(event.currentTarget.open); if (!event.currentTarget.open) setAnswer(undefined); }}>
    <summary className={`min-h-11 cursor-pointer py-3 font-semibold ${focusRing}`}>Inputs of this run</summary>
    {open && <div className="space-y-2">
      {!answer && <p role="status">Reading the stored inputs…</p>}
      {answer?.kind === "none" && <p role="status">No inputs can be shown. The run stored none, or your access does not include its model.</p>}
      {answer?.kind === "mismatch" && <p role="alert">The stored inputs do not agree with this result, so they are not shown. Ask a project owner to check the run.</p>}
      {answer?.kind === "error" && <div className="space-y-2"><p role="alert">The stored inputs could not be read under your current access.</p>
        <button type="button" className={button} onClick={() => setRetry((count) => count + 1)}>Read the inputs again</button></div>}
      {answer?.kind === "ok" && <>
        <p className="break-words">Origin: {answer.origin}</p>
        <dl className="space-y-2">{list(answer.rows)}{list(answer.dated)}</dl>
        {answer.left > 0 && <p>{answer.left} more dated entries are not listed here.</p>}
      </>}
    </div>}
  </details>;
}

export function RunwayExplanation({ result, projectId }: { result: RunwayResult; projectId: string }) {
  const id = useId();
  const { receipt, output } = result, { dataFreshness: source } = output;
  return <section aria-labelledby={id} className="min-w-0 space-y-3 border-t border-slate-700 pt-4" data-testid="runway-explanation">
    <h4 id={id} className="font-semibold">What this result rests on</h4>
    <p className="break-words">Run <code className="break-all">{receipt.runId}</code>, {output.modelVersion}. Its source data was observed on {source.sourceObservedOn}, {source.ageDays === 1 ? "1 day" : `${source.ageDays} days`} before the start.</p>
    <dl className="space-y-2">
      {explainedFigures(result).map((figure) => <div key={figure.id} className="border-t border-slate-800 pt-2">
        <dt>{figure.label}</dt>
        <dd className="break-words"><span className="font-semibold tabular-nums">{figure.value}</span> · {figure.kind}, {FIGURE_KINDS[figure.kind]} · {figure.when}</dd>
      </div>)}
    </dl>
    <Inputs key={receipt.id} result={result} />
    <h5 className="font-semibold">Limits</h5>
    <ul className="list-disc space-y-1 break-words pl-5">
      {RUNWAY_LIMITS.map((text) => <li key={text}>{text}</li>)}
      <li>The figures use the funding plan <code className="break-all">{output.fundingScenarioId}</code> as entered.</li>
    </ul>
    <div className="flex flex-wrap gap-x-4">
      <Link className={link} href={recordHref(projectId, receipt.runId)}>Open the full record of this run</Link>
      <Link className={link} href="/models/startup-runway-tracker">Read the method and limits of this model</Link>
    </div>
    <h5 className="font-semibold">Kinds of explanation</h5>
    <dl className="space-y-2" data-testid="runway-explanation-states">
      {EXPLANATION_STATES.map((row) => <div key={row.id}>
        <dt>{row.name}: <span className="font-semibold">{row.state}</span></dt><dd className="break-words">{row.text}</dd>
      </div>)}
    </dl>
  </section>;
}
