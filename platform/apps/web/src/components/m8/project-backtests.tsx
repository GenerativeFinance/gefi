"use client";

// #1549: save, preview, approve, run, reopen and compare project backtests through the #1548 API. The address holds the
// project, study, version, run and compared runs, so a reload or a shared link reopens them after access is checked again.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BacktestComparison } from "./backtest-comparison";
import { BacktestForm, type Draft } from "./backtest-form";
import { BacktestRun } from "./backtest-run";
import { BacktestStudy } from "./backtest-study";
import { usePublishServiceSession } from "./service-frame";
import { signInHref } from "@/lib/m8/organization-sign-in";
import { APPROVAL_LABEL, comparedKeys, listStudies, lostAccess, sampleInput, type Answer, type Problem } from "@/lib/m8/project-backtests";
import { isId } from "@/lib/m8/project-model-registry";
import { workspaceAccess, type WorkspaceAccess } from "@/lib/m8/workspace-access";

export const panel = "min-w-0 space-y-3 rounded-lg border border-slate-700 p-4 sm:p-6";
export const button = "min-h-11 rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-50";
export const field = "min-h-11 w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100";
export const link = "break-all text-cyan-300 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const PROBLEMS: Record<Exclude<Problem["kind"], "refused">, string> = {
  signed_out: "Your session has ended, so everything from this project was cleared. Sign in again to continue.",
  denied: "Your access does not cover this project's backtests. Nothing is shown.",
  not_found: "Not found, or your access does not cover it.",
  invalid_identity: "That link is not valid. Choose from the lists instead.",
  unavailable: "The backtest service did not answer. Nothing was lost; try again.",
  malformed: "The service answered with data this page cannot check, so nothing is shown.",
};
export type Address = { project?: string | null; study?: string | null; version?: number | null; run?: string | null; compare?: string[] };
/** null while the answer is on its way. */
export type Load<T> = Answer<T> | null;

export function ProblemNote({ problem, retry }: { problem: Problem; retry?: () => void }) {
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => { alert.current?.focus(); }, [problem]);
  return <div ref={alert} tabIndex={-1} role="alert" data-testid={`problem-${problem.kind}`} className="space-y-2 rounded-md border border-amber-400/60 p-3 focus:outline focus:outline-2 focus:outline-cyan-300">
    <p className="break-words">{problem.kind === "refused" ? problem.text : PROBLEMS[problem.kind]}</p>
    {retry && (problem.kind === "unavailable" || problem.kind === "malformed") && <button type="button" className={button} onClick={retry}>Try again</button>}
  </div>;
}
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="grid min-w-0 gap-x-4 gap-y-1 text-sm sm:grid-cols-[14rem_1fr]">
    {rows.map(([name, value]) => <div key={name} className="contents"><dt className="text-slate-400">{name}</dt><dd className="mb-2 min-w-0 break-words sm:mb-0">{value}</dd></div>)}
  </dl>;
}
/** A table that scrolls inside its own box, reachable by keyboard. */
export function Scroll({ label, children }: { label: string; children: ReactNode }) {
  return <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">{children}</div>;
}

type Access = { kind: "loading" | "signed_out" | "denied" | "unavailable" | "offline" } | { kind: "ok"; data: WorkspaceAccess };
const ACCESS: Record<Exclude<Access["kind"], "ok">, string> = {
  loading: "Checking workspace access…", signed_out: "Sign in to see your projects.", denied: "This session does not have workspace access.",
  unavailable: "The workspace access service is unavailable. Try checking again.", offline: "You are offline. Saved studies cannot be read or changed until you are back online.",
};

export function ProjectBacktests() {
  const router = useRouter(), pathname = usePathname(), params = useSearchParams(), publish = usePublishServiceSession();
  const project = params.get("project"), study = params.get("study"), run = params.get("run"), slot = params.get("slot");
  const version = /^[1-9]\d{0,8}$/.test(params.get("version") ?? "") ? Number(params.get("version")) : null;
  const compare = comparedKeys(params.get("compare"));
  const [access, setAccess] = useState<Access>({ kind: "loading" });
  const [checks, setChecks] = useState(0);
  const [listed, setListed] = useState<{ project: string; answer: Awaited<ReturnType<typeof listStudies>> }>();
  const [refresh, setRefresh] = useState(0);
  // The draft is the analyst's own typing. It survives a lost connection, but not a change of project or lost access.
  const [draft, setDraft] = useState<Draft | null>(null);
  // So does the reason a reviewer is typing, for the version it is about.
  const [review, setReview] = useState({ of: "", reason: "" });

  const href = useCallback((next: Address & { slot?: string }) => {
    const query = new URLSearchParams(), moved = next.project !== undefined && next.project !== project;
    const pick = <T,>(given: T | undefined, now: T) => given !== undefined ? given : moved ? null : now;
    const values = { project: next.project === undefined ? project : next.project, study: pick(next.study, study), version: pick(next.version, version), run: pick(next.run, run), slot: next.slot,
      compare: (pick(next.compare, compare) ?? []).join(",") };
    for (const [name, value] of Object.entries(values)) if (value) query.set(name, String(value));
    return query.size ? `${pathname}?${query}` : pathname;
  }, [compare, pathname, project, run, study, version]);
  const go = (next: Address, mode: "push" | "replace" = "push") => router[mode](href(next), { scroll: false });

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      if (!navigator.onLine) return setAccess({ kind: "offline" });
      const response = await fetch("/api/workspace/access", { cache: "no-store", signal: controller.signal });
      const parsed = response.ok ? workspaceAccess.safeParse(await response.json().catch(() => null)) : null;
      controller.signal.throwIfAborted();
      setAccess(parsed?.success ? { kind: "ok", data: parsed.data } : { kind: response.status === 401 ? "signed_out" : response.status === 403 ? "denied" : "unavailable" });
    })().catch(() => { if (!controller.signal.aborted) setAccess({ kind: navigator.onLine ? "unavailable" : "offline" }); });
    return () => controller.abort();
  }, [checks]);
  const recheck = useCallback(() => { setAccess({ kind: "loading" }); setChecks(n => n + 1); }, []);
  // A page left open is checked again when the reader returns, and shows nothing private in between.
  useEffect(() => {
    const visible = () => document.visibilityState === "hidden" ? setAccess({ kind: "loading" }) : recheck();
    const offline = () => setAccess({ kind: "offline" });
    document.addEventListener("visibilitychange", visible); addEventListener("offline", offline); addEventListener("online", recheck);
    return () => { document.removeEventListener("visibilitychange", visible); removeEventListener("offline", offline); removeEventListener("online", recheck); };
  }, [recheck]);

  const granted = access.kind === "ok" && project !== null && isId(project) && access.data.projectIds.includes(project) ? project : null;
  useEffect(() => { publish(access.kind === "loading" ? { outcome: "checking" } : access.kind === "ok" ? { outcome: "current", userId: access.data.userId, projectId: granted } : { outcome: access.kind }); }, [access, granted, publish]);
  useEffect(() => {
    if (!granted) return;
    const controller = new AbortController();
    listStudies(granted, controller.signal).then(answer => setListed({ project: granted, answer }), () => {});
    return () => controller.abort();
  }, [granted, refresh, checks]);
  const list = listed?.project === granted ? listed?.answer : undefined;
  const lost = access.kind === "signed_out" || access.kind === "denied" || list !== undefined && lostAccess(list) || access.kind === "ok" && project !== null && !granted;
  useEffect(() => { if (lost) { setDraft(null); setReview({ of: "", reason: "" }); setListed(now => now && lostAccess(now.answer) ? now : undefined); } }, [lost]);
  /** Any part of the page that learns access is gone clears every part. */
  const onLost = useCallback(() => { setListed(undefined); setDraft(null); recheck(); }, [recheck]);
  const changed = () => setRefresh(n => n + 1);

  return <div className="min-w-0 space-y-4">
    <section className={panel} aria-labelledby="backtest-project">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="backtest-project" className="text-xl font-semibold">Project</h2>
        <button type="button" className={button} onClick={recheck}>Check access again</button>
      </div>
      <p role="status" data-testid="backtest-access">{access.kind === "ok" ? `${access.data.projectIds.length} ${access.data.projectIds.length === 1 ? "project" : "projects"} available to you.` : ACCESS[access.kind]}</p>
      {access.kind === "signed_out" && <Link className={link} href={signInHref(params.size ? `${pathname}?${params}` : pathname)}>Sign in through your organization</Link>}
      {access.kind === "ok" && <>
        <label htmlFor="backtest-project-id" className="block text-sm font-semibold">Authorized project</label>
        <select id="backtest-project-id" className={`${field} sm:max-w-md`} value={granted ?? ""} onChange={event => { setDraft(null); go({ project: event.currentTarget.value || null }); }}>
          <option value="">Select a project</option>
          {access.data.projectIds.map(id => <option key={id}>{id}</option>)}
        </select>
        {project && !granted && <ProblemNote problem={{ kind: "denied" }} />}
      </>}
    </section>

    {granted && <section className={panel} aria-labelledby="backtest-studies" aria-busy={!list}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="backtest-studies" className="text-xl font-semibold">Studies</h2>
        {list?.kind === "ok" && <button type="button" className={button} disabled={draft !== null} onClick={() => { setDraft({ study: "", name: "", reason: "First version", head: null, from: null, input: sampleInput("steady") }); }}>New study</button>}
      </div>
      {!list && <p role="status">Loading studies…</p>}
      {list && list.kind !== "ok" && <ProblemNote problem={list} retry={changed} />}
      {list?.kind === "ok" && (list.data.studies.length === 0 ? <p>No backtests yet. Start with a new study on made-up prices.</p> :
        <ul className="space-y-2" aria-label="Saved studies">{list.data.studies.map(row => <li key={row.definitionId} className="text-sm">
          <Link className={link} scroll={false} aria-current={row.definitionId === study ? "true" : undefined} onClick={() => setDraft(null)} href={href({ study: row.definitionId, version: row.version, run: null })}>{row.name}</Link>
          {" "}· version {row.version} · {APPROVAL_LABEL[row.approval]}</li>)}</ul>)}
      {list?.kind === "ok" && list.data.studies.length >= 200 && <p className="text-sm">Only the first 200 studies, by ID, are listed.</p>}
    </section>}

    {granted && list?.kind === "ok" && access.kind === "ok" && <>
      {draft && <BacktestForm key={`${draft.study}/${draft.from}`} project={granted} draft={draft} onChange={setDraft} onLost={onLost} onClose={() => setDraft(null)}
        onSaved={(saved, at) => { setDraft(null); changed(); go({ study: saved, version: at, run: null }); }} />}
      {!draft && study && (isId(study) && version ? <BacktestStudy key={`${study}/${version}/${checks}`} project={granted} study={study} version={version} userId={access.data.userId}
        reason={review.of === `${granted}/${study}/${version}` ? review.reason : ""} onReason={reason => setReview({ of: `${granted}/${study}/${version}`, reason })}
        href={href} refresh={refresh} onLost={onLost} onChanged={changed} onEdit={setDraft} onRun={key => go({ run: key })} /> : <ProblemNote problem={{ kind: "invalid_identity" }} />)}
      {!draft && run && (isId(run) ? <BacktestRun key={`${run}/${checks}`} project={granted} run={run} slot={slot} refresh={refresh} compare={compare} onLost={onLost} onSettled={changed} onCompare={keys => go({ compare: keys })} />
        : <ProblemNote problem={{ kind: "invalid_identity" }} />)}
      {!draft && compare.length > 0 && <BacktestComparison key={checks} project={granted} runs={compare} href={href} onLost={onLost} onCompare={keys => go({ compare: keys })} />}
    </>}
  </div>;
}
