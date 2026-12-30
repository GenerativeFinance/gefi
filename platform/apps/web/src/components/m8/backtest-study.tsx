"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Draft } from "./backtest-form";
import { button, Facts, field, link, panel, ProblemNote, type Address, type Load } from "./project-backtests";
import { APPROVAL_LABEL, describe, lostAccess, openStudy, reviewStudy, RUN_LABEL, startRun, type Problem, type Study } from "@/lib/m8/project-backtests";

const when = (text: string) => <time dateTime={text}>{text.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}</time>;

export function BacktestStudy({ project, study, version, userId, reason, onReason, href, refresh, onLost, onChanged, onEdit, onRun }: {
  project: string; study: string; version: number; userId: string; reason: string; onReason: (reason: string) => void; href: (next: Address) => string; refresh: number;
  onLost: () => void; onChanged: () => void; onEdit: (draft: Draft) => void; onRun: (key: string) => void;
}) {
  const [load, setLoad] = useState<Load<Study>>(null);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  // One key per intended run. This tab keeps it until the run is answered, so clicking again after a lost answer, a hidden
  // tab or a reload returns the same run and starts no second one.
  const slot = `gefi-backtest-run/${userId}/${project}/${study}/${version}`, page = useRef<AbortController>(null);
  useEffect(() => { page.current = new AbortController(); return () => page.current?.abort(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    openStudy(project, study, version, controller.signal).then(answer => { if (lostAccess(answer)) onLost(); else setLoad(answer); }, () => {});
    return () => controller.abort();
  }, [project, study, version, refresh, onLost]);

  if (!load) return <p role="status">Opening the study…</p>;
  if (load.kind !== "ok") return <ProblemNote problem={load} retry={() => { setLoad(null); onChanged(); }} />;
  const saved = load.data, { input, approval } = saved, { strategy, plan } = input;
  const newest = saved.versions.at(-1)!.version, material = saved.versions.find(row => row.version === version)?.materialSha256;
  const mine = saved.versions.some(row => row.materialSha256 === material && row.editorId === userId);

  async function act<T>(work: (signal: AbortSignal) => Promise<{ kind: "ok"; data: T } | Problem>, done: () => void) {
    setBusy(true); setProblem(undefined);
    try {
      const answer = await work(page.current!.signal);
      setBusy(false);
      if (lostAccess(answer)) return onLost();
      if (answer.kind !== "ok") setProblem(answer); else done();
      onChanged();
      return answer;
    } catch { /* the page was left */ }
  }
  const decide = (decision: string) => act(signal => reviewStudy(project, study, version, { decision, reason: reason.trim() }, signal), () => onReason(""));
  async function run() {
    const held = sessionStorage.getItem(slot), blocked = saved.runs?.some(row => row.requestKey === held && row.status === "failed");
    const mark = held && !blocked ? held : `bt-${crypto.randomUUID()}`;
    sessionStorage.setItem(slot, mark);
    const answer = await act(signal => startRun(project, study, version, mark, signal), () => { sessionStorage.removeItem(slot); onRun(mark); });
    // A lost answer or a run still going is looked up under its key, never started again.
    if (answer?.kind === "unavailable" || answer?.kind === "refused" && answer.code === "run_in_progress") { setProblem(undefined); onRun(mark); }
  }

  return <section className={panel} aria-labelledby="backtest-study">
    <h2 id="backtest-study" className="break-words text-xl font-semibold">{saved.name} · version {version}</h2>
    <p role="status" data-testid="backtest-approval"><strong>{APPROVAL_LABEL[approval.status]}</strong>
      {approval.reason && `: ${approval.reason}`}{approval.onVersion && approval.onVersion !== version && ` (decided on version ${approval.onVersion}, which has the same content)`}</p>
    {newest !== version && <p className="text-sm">A newer version exists. <Link className={link} scroll={false} href={href({ study, version: newest, run: null })}>Open version {newest}</Link></p>}
    <Facts rows={[["Strategy", `${describe(strategy)} · ${strategy.quantity} units for ${strategy.holdBars} bars`],
      ["Prices", `${input.feed.id} · version ${input.feed.vintage} · ${input.feed.currency} · synthetic`],
      ["Costs in basis points", `Fee ${plan.costs.feeBps} · half spread ${plan.costs.halfSpreadBps} · impact ${plan.costs.impactBpsPerParticipation} · funding ${plan.costs.fundingBpsAnnual} and borrowing ${plan.costs.borrowBpsAnnual} a year`],
      ["Fill delay", `${plan.costs.latencyBars} ${plan.costs.latencyBars === 1 ? "bar" : "bars"}`], ["Information cut-off", plan.informationCutoff],
      ["Benchmarks", plan.benchmarks.join(", ")], ["Limits", `${input.maxOrders} orders · ${plan.maxParticipation} of a day's volume · opening cash ${plan.openingCash}`],
      ["Block length", String(plan.blockLength)], ["Input SHA-256", <code key="sha" className="break-all">{saved.inputSha256}</code>], ["Reason for this version", saved.changeReason]]} />
    <div className="flex flex-wrap gap-3">
      <button type="button" className={button} disabled={busy || approval.status !== "approved" || saved.runs === null} onClick={() => void run()}>{busy ? "Working…" : "Run approved version"}</button>
      <button type="button" className={button} disabled={busy} onClick={() => onEdit({ study, name: saved.name, reason: "", head: newest, from: version, input })}>Edit as a new version</button>
    </div>
    {approval.status !== "approved" && <p className="text-sm">Only an approved version can run.</p>}
    {problem && <ProblemNote problem={problem} />}

    <h3 className="font-semibold">Review</h3>
    {mine && approval.status !== "approved" && <p className="text-sm">You saved this content, so someone else has to approve it.</p>}
    <label htmlFor="bt-decision" className="block text-sm font-semibold">Reason for the decision</label>
    <input id="bt-decision" className={field} value={reason} onChange={event => onReason(event.currentTarget.value)} />
    <div className="flex flex-wrap gap-3">
      {!mine && approval.status !== "approved" && <button type="button" className={button} disabled={busy || !reason.trim()} onClick={() => void decide("approved")}>Approve</button>}
      {approval.status !== "rejected" && <button type="button" className={button} disabled={busy || !reason.trim()} onClick={() => void decide("rejected")}>Reject</button>}
      {approval.status === "approved" && <button type="button" className={button} disabled={busy || !reason.trim()} onClick={() => void decide("withdrawn")}>Withdraw approval</button>}
    </div>

    <h3 className="font-semibold">Runs</h3>
    {saved.runs === null ? <p className="text-sm">Your access does not cover runs in this project.</p> : saved.runs.length === 0 ? <p className="text-sm">Nothing has run yet.</p> :
      <ul className="space-y-1 text-sm" aria-label="Runs of this study">{saved.runs.map(row => <li key={`${row.requestKey}/${row.attempt}`}>
        <Link className={link} scroll={false} href={href({ run: row.requestKey })}>{RUN_LABEL[row.status]}</Link> · version {row.version} · attempt {row.attempt} · {when(row.startedAt)}</li>)}</ul>}
    <h3 className="font-semibold">Versions</h3>
    <ul className="space-y-1 text-sm" aria-label="Versions of this study">{saved.versions.map(row => <li key={row.version}>
      <Link className={link} scroll={false} aria-current={row.version === version ? "true" : undefined} href={href({ study, version: row.version, run: null })}>Version {row.version}</Link> · {APPROVAL_LABEL[row.approval]} · {row.changeReason}</li>)}</ul>
  </section>;
}
