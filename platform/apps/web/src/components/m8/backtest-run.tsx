"use client";

import { useEffect, useRef, useState } from "react";
import { button, Facts, panel, ProblemNote, Scroll, type Load } from "./project-backtests";
import { APPROVAL_LABEL, COST_LABEL, describe, lostAccess, money, range, readRun, reasonText, RUN_LABEL, stateText, type Attempt } from "@/lib/m8/project-backtests";

export function BacktestRun({ project, run, slot, refresh, compare, onLost, onSettled, onCompare }: {
  project: string; run: string; slot: string | null; refresh: number; compare: string[]; onLost: () => void; onSettled: () => void; onCompare: (keys: string[]) => void;
}) {
  const [load, setLoad] = useState<Load<{ attempts: Attempt[] }>>(null);
  const [reads, setReads] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null), marked = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    readRun(project, run, controller.signal).then(answer => { if (lostAccess(answer)) onLost(); else setLoad(answer); }, () => {});
    return () => controller.abort();
  }, [project, run, reads, refresh, onLost]);
  const last = load?.kind === "ok" ? load.data.attempts.at(-1)! : null;
  // A run ends within ten seconds, or reads as interrupted after sixty. Until then the page asks again.
  useEffect(() => {
    if (last?.status !== "running") return;
    const timer = setTimeout(() => setReads(n => n + 1), 2_000);
    return () => clearTimeout(timer);
  }, [last]);
  const status = last?.status, before = useRef(status), settled = useRef(onSettled);
  useEffect(() => { settled.current = onSettled; });
  // The study's own list of runs is read again once a run it showed as running has ended.
  useEffect(() => { if (before.current === "running" && status && status !== "running") settled.current(); before.current = status; }, [status]);
  useEffect(() => { if (status) { if (slot && marked.current) { marked.current.scrollIntoView({ block: "center" }); marked.current.focus({ preventScroll: true }); } else heading.current?.focus(); } }, [status, slot]);

  if (!load) return <p role="status">Opening the run…</p>;
  if (load.kind !== "ok") return <ProblemNote problem={load} retry={() => { setLoad(null); setReads(n => n + 1); }} />;
  const attempt = last!, { result } = attempt;
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ requestKey: run, ...attempt }, null, 2)], { type: "application/json" }));
    const anchor = Object.assign(document.createElement("a"), { href: url, download: `${run}.json` });
    anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return <section className={panel} aria-labelledby="backtest-run">
    <h2 ref={heading} tabIndex={-1} id="backtest-run" className="break-words text-xl font-semibold focus:outline-none">Run of {attempt.definitionId} · version {attempt.version}</h2>
    <p role="status" data-testid="backtest-run-status"><strong>{RUN_LABEL[attempt.status]}</strong> · attempt {attempt.attempt}
      {attempt.status === "running" && ". This page updates by itself."}
      {attempt.status === "abandoned" && ". The server stopped before saving a result. Start a new run from the study."}
      {attempt.status === "failed" && `. ${attempt.reason === "producer_failed" ? "The calculation did not finish." : reasonText(attempt.reason ?? "unknown")}`}</p>
    {attempt.approvalNow !== "approved" && <p>This version is no longer approved ({APPROVAL_LABEL[attempt.approvalNow].toLowerCase()}). The saved result stays readable, but new runs are blocked.</p>}
    {load.data.attempts.length > 1 && <ol className="list-decimal pl-5 text-sm" aria-label="Attempts">{load.data.attempts.map(row => <li key={row.attempt}>{RUN_LABEL[row.status]} · {row.startedAt}</li>)}</ol>}
    {result && <>
      <Facts rows={[["Net result", <strong key="net">{money(result.summary.net, result.feed.currency)}</strong>], ["Before costs", money(result.summary.gross, result.feed.currency)],
        ...Object.entries(result.summary.costs).map(([name, value]): [string, string] => [COST_LABEL[name] ?? name, money(value, result.feed.currency)]),
        ["Closing cash", money(result.summary.closingCash, result.feed.currency)],
        ["Orders", `${result.result.counts.observed} filled, ${result.result.counts.excluded} excluded of ${result.result.counts.planned}`],
        ...Object.entries(result.result.benchmarks).map(([name, row]): [string, string] => [`Net per trade, less ${name === "cash" ? "cash" : `holding ${name.slice(5)}`}`, `${range(row.uncertainty.interval, result.feed.currency)} · ${row.status}: ${row.statusReason}`]),
        ["Strategy", describe(result.strategy)], ["Prices", `${result.feed.id} · ${result.setup.from} to ${result.setup.to} · synthetic`],
        ["Result SHA-256", <code key="result" className="break-all">{attempt.resultSha256}</code>], ["Software SHA-256", <code key="software" className="break-all">{attempt.producerSha256}</code>]]} />
      <ul className="list-disc pl-5 text-sm">{result.limitations.map(text => <li key={text}>{text}</li>)}</ul>
      <div className="flex flex-wrap gap-3"><button type="button" className={button} onClick={download}>Download this run (JSON)</button>
        {compare.includes(run) ? <button type="button" className={button} onClick={() => onCompare(compare.filter(key => key !== run))}>Remove from comparison</button>
          : <button type="button" className={button} disabled={compare.length >= 8} onClick={() => onCompare([...compare, run])}>Add to comparison</button>}</div>
      <Scroll label="Decisions of this run"><table className="w-full text-left text-sm"><caption className="mb-2 text-left font-semibold">Decisions</caption>
        <thead><tr>{["Decision", "Signal", "What happened", "Net result"].map(name => <th key={name} scope="col" className="py-1 pr-4">{name}</th>)}</tr></thead>
        <tbody>{result.slots.map(row => <tr key={row.id} ref={row.id === slot ? marked : undefined} tabIndex={row.id === slot ? -1 : undefined} aria-current={row.id === slot ? "true" : undefined}
          className={`border-t border-slate-800 ${row.id === slot ? "bg-slate-800 outline outline-2 outline-cyan-300" : ""}`}>
          <th scope="row" className="py-1 pr-4 font-normal">{row.id}</th><td className="pr-4">{row.signal === null ? "None" : row.signal > 0 ? "Long" : row.signal < 0 ? "Short" : "Flat"}</td>
          <td className="pr-4">{stateText(row.state)}</td><td className="whitespace-nowrap">{row.state === "traded" && row.net !== null ? money(row.net, result.feed.currency) : "—"}</td></tr>)}</tbody></table></Scroll>
    </>}
  </section>;
}
