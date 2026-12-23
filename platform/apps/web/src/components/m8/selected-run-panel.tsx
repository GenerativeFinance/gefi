"use client";

// G01-S08 (#82): the run named by `run` in the /workspace/models address. A project run is read from the owner
// cash-run reader only after the page has checked access, the registry and the exact version; its verified figures
// stay in the authorized cash review, which re-verifies the artifact bytes. A browser-local run is read from this tab
// only and is never presented as a project result.
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { cashCall, runResponse, runsResponse, type CashRun } from "@/lib/m8/authorized-cash";
import { reviewLinkFor } from "@/lib/m8/cash-review-link";
import { initialRuns, percentText, type RunSnapshot } from "@/lib/m8/model-workspace";
import { localRunSummary, runReadState, runStateCopy, signedWhole, type RunParam, type RunState } from "@/lib/m8/selected-run";
import { formatCheckedAt } from "@/lib/m8/workspace-access-state";
import { useWorkspace } from "./workspace-provider";

/** What the page knows before the run itself is read. */
export type RunGate = "waiting" | "ready" | "expired" | "offline" | "not_granted" | "blocked";

type Loaded = { record: CashRun; checkedAt: string };
type Read = { kind: "idle" | "loading" } | { kind: RunState; data: Loaded | null; afterShown?: boolean };

const panel = "space-y-3 rounded-lg border border-slate-700 p-4 sm:p-6";
const button = "min-h-11 rounded-md border border-slate-500 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-60";
const linkStyle = "text-cyan-300 underline";
const focusStyle = "focus:outline focus:outline-2 focus:outline-cyan-300";
const LOCAL_SAMPLE = "/models/builder?model=MDL-0007&source=demo";
const growthOf = (run: RunSnapshot) => run.assumptions.find((a) => a.id === "A-03")?.value ?? NaN;
const growthText = (run: RunSnapshot) => `${percentText(growthOf(run))}% / month`;

export function SelectedRunPanel({ param, projectId, versionId, gate, settled, attempt, accessHref, signIn, retry, onBack, onExpired, onShowRun, claimFocus }: {
  param: Exclude<RunParam, { kind: "none" }>;
  projectId: string | null;
  versionId: string | null;
  gate: RunGate;
  /** The page's own access, registry and version reads have answered (the moment the page restores focus). */
  settled: boolean;
  attempt: number;
  accessHref: string;
  signIn: string;
  retry: () => void;
  onBack: () => void;
  onExpired: () => void;
  onShowRun: (runId: string) => void;
  /** Set when this panel owns focus (its own alert, or its "Try again"), so the page's next focus restore is skipped. */
  claimFocus: React.RefObject<boolean>;
}) {
  const { runs } = useWorkspace();
  const local = runs.filter((run) => run.origin === "local_session");
  if (param.kind === "local") return <LocalRun runId={param.runId} local={local} onBack={onBack} onShowRun={onShowRun} />;
  if (param.kind === "badid") {
    return (
      <section className={panel} aria-labelledby="registry-run-heading" data-testid="registry-run">
        <h2 id="registry-run-heading" className="break-all text-xl font-semibold">Selected run</h2>
        <div role="alert" className="space-y-2 rounded-md border border-amber-400/60 p-3" data-testid="run-badid">
          <p className="break-words">That run identifier is not valid.</p>
          <p className="break-words text-sm">Nothing was requested. Choose a run from the authorized cash review or the model builder instead.</p>
          <button type="button" className={button} onClick={onBack}>Back to model versions</button>
        </div>
      </section>
    );
  }
  if (!projectId || !versionId) return null;
  return <ProjectRun runId={param.runId} projectId={projectId} versionId={versionId} gate={gate} settled={settled} attempt={attempt}
    accessHref={accessHref} signIn={signIn} retry={retry} onBack={onBack} onExpired={onExpired} local={local} onShowRun={onShowRun}
    claimFocus={claimFocus} />;
}

function ProjectRun({ runId, projectId, versionId, gate, settled, attempt, accessHref, signIn, retry, onBack, onExpired, local, onShowRun, claimFocus }: {
  runId: string; projectId: string; versionId: string; gate: RunGate; settled: boolean; attempt: number; accessHref: string; signIn: string;
  retry: () => void; onBack: () => void; onExpired: () => void; local: RunSnapshot[]; onShowRun: (runId: string) => void;
  claimFocus: React.RefObject<boolean>;
}) {
  const [read, setRead] = useState<Read>({ kind: "idle" });
  const sequence = useRef(0);
  const alert = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The answer whose alert takes focus once it is on screen (true: the alert already on screen this render).
  const focusAlert = useRef<Read | boolean>(false);
  const focusHeading = useRef(false);
  // "Try again" stays mounted (and keeps focus) while the page and the run are read again.
  const [retrying, setRetrying] = useState<"unavailable" | "offline" | null>(null);
  const retryingRef = useRef<"unavailable" | "offline" | null>(null);
  const [retried, setRetried] = useState(false);
  const shownBefore = useRef(false);
  const onExpiredRef = useRef(onExpired);
  useEffect(() => { onExpiredRef.current = onExpired; });

  // Reads only once the page has confirmed access, the project grant and the exact version. A newer address, a recheck
  // or leaving the run aborts the read, and the sequence number drops an answer that was already in flight.
  useEffect(() => {
    if (gate !== "ready") return;
    const current = ++sequence.current;
    const controller = new AbortController();
    const live = () => current === sequence.current && !controller.signal.aborted;
    setRead({ kind: "loading" });
    (async () => {
      const [list, record] = await Promise.all([
        cashCall(`/v1/financial/cash-runs?projectId=${encodeURIComponent(projectId)}`, runsResponse, { signal: controller.signal }),
        cashCall(`/v1/financial/cash-runs/${encodeURIComponent(runId)}`, runResponse, { signal: controller.signal }),
      ]);
      if (!live()) return;
      const kind = runReadState({ list, record, online: navigator.onLine, runId, projectId, versionId });
      const data = record.ok && (kind === "authoritative" || kind === "stale") ? { record: record.data, checkedAt: formatCheckedAt(new Date()) } : null;
      const fromRetry = retryingRef.current !== null;
      // After "Try again", focus stays on that button when the answer still offers it, and otherwise moves to the
      // new answer: its alert, or the run heading once the run is shown.
      const next: Read = { kind, data, afterShown: shownBefore.current };
      if (fromRetry && (kind === "unavailable" || kind === "offline")) claimFocus.current = false;
      else if (kind !== "authoritative") { focusAlert.current = next; claimFocus.current = true; }
      else if (fromRetry) focusHeading.current = true;
      shownBefore.current = !!data;
      retryingRef.current = null;
      setRetrying(null);
      setRetried(fromRetry);
      setRead(next);
      if (kind === "expired") onExpiredRef.current();
    })();
    return () => { controller.abort(); sequence.current += 1; };
  }, [gate, projectId, versionId, runId, attempt, claimFocus]);

  // A recheck that no longer lists the project while the run is shown clears it and says so.
  // A recheck can start a new read before the access answer arrives, so "was shown" is remembered separately.
  useEffect(() => {
    if (gate !== "not_granted" || !shownBefore.current) return;
    shownBefore.current = false;
    const next: Read = { kind: "revoked", data: null, afterShown: true };
    focusAlert.current = next;
    claimFocus.current = true;
    setRead(next);
  }, [gate, claimFocus]);

  // A retry that the page answers without a run read (offline, signed out, no grant) ends here. With nothing left in
  // this panel to focus, the claim is released before the page's own focus restore runs.
  useEffect(() => {
    if (retryingRef.current === null || !settled || gate === "ready" || gate === "waiting") return;
    retryingRef.current = null;
    setRetrying(null);
    if (gate === "expired") focusAlert.current = claimFocus.current = true;
    else if (gate !== "offline") claimFocus.current = false;
  }, [settled, gate, claimFocus]);

  useEffect(() => {
    if (focusHeading.current && heading.current) {
      focusHeading.current = false;
      heading.current.focus();
    }
    const want = focusAlert.current;
    if (!want || (want !== true && want !== read)) return;
    // Once that answer is on screen the claim ends, even when it renders no alert, so the page's later focus restores
    // are never blocked.
    focusAlert.current = claimFocus.current = false;
    alert.current?.focus();
  }, [read, gate, claimFocus]);

  const shown = "data" in read ? read.data : null;
  const ctx = { runId, projectId, versionId, checkedAt: shown?.checkedAt ?? null, afterShown: ("afterShown" in read && !!read.afterShown) || !!shown };

  // Which state is visible: what the page knows first, then this run's own answer.
  let state: RunState | "loading" | null;
  if (gate === "expired") state = "expired";
  else if (gate === "offline") state = "offline";
  else if (read.kind === "revoked") state = "revoked";
  else if (gate === "not_granted" || gate === "blocked") state = null;
  else if (gate === "waiting" || read.kind === "idle" || read.kind === "loading") state = "loading";
  else state = read.kind;
  if (state === null) return null;
  // While a retry is pending, the answer it replaces stays visible with "Try again" disabled.
  const pending = retrying !== null && state === "loading";
  if (pending) state = retrying;

  const copy = runStateCopy(state, ctx);
  const identityVisible = !!shown && (state === "authoritative" || state === "stale" || state === "offline");
  const offline = state === "offline";
  const problem = state === "revoked" || state === "expired" || state === "missing" || state === "unavailable" ||
    (offline && !shown) || (state === "stale" && !shown);
  const tryAgain = () => {
    if (pending) return;
    retryingRef.current = state === "offline" ? "offline" : "unavailable";
    setRetrying(retryingRef.current);
    // The page skips its next focus restore: focus stays on this button.
    claimFocus.current = true;
    retry();
  };
  const body = shown?.record.manifest.body;
  const review = `/reviews/cash${reviewLinkFor({ project: projectId, version: versionId, run: runId })}`;

  return (
    <section className={panel} aria-labelledby="registry-run-heading" aria-busy={state === "loading" || pending} data-testid="registry-run">
      <h2 ref={heading} tabIndex={-1} id="registry-run-heading" className={`break-all text-xl font-semibold ${focusStyle}`}>Run {runId}</h2>
      <p role="status" aria-live="polite" className="break-all text-sm" data-testid="run-status">
        {state === "loading" ? `Loading ${runId}…` : pending ? `Trying again to read ${runId}…`
          : identityVisible ? `${runId} loaded` : retried && problem ? `Tried again: ${copy.title}` : ""}
      </p>
      {state === "loading" && <p className="break-words text-sm">{copy.detail}</p>}
      {problem && (
        <div ref={alert} tabIndex={-1} role="alert" data-testid={`run-${state}`}
          className={`space-y-2 rounded-md border border-amber-400/60 p-3 ${focusStyle}`}>
          <p className="break-words font-semibold">{copy.title}</p>
          <p className="break-words text-sm">{copy.detail}</p>
          <div className="flex flex-wrap gap-3">
            {state === "revoked" && <Link className={linkStyle} href={accessHref}>Check project access</Link>}
            {state === "expired" && <Link className={linkStyle} href={signIn}>Sign in through your organization</Link>}
            {(state === "missing" || state === "stale") && <button type="button" className={button} onClick={onBack}>Back to model versions</button>}
            {(state === "unavailable" || offline) && (
              <button type="button" className={`${button} ${pending ? "opacity-60" : ""}`} aria-disabled={pending || undefined} onClick={tryAgain}>Try again</button>
            )}
          </div>
        </div>
      )}
      {identityVisible && shown && (
        <>
          <div ref={state === "stale" ? alert : undefined} tabIndex={state === "stale" ? -1 : undefined}
            role={state === "stale" ? "alert" : undefined} data-testid={`run-${state}`}
            className={`space-y-1 rounded-md border p-3 ${state === "authoritative" ? "border-slate-600" : "border-amber-400/60"} ${focusStyle}`}>
            <p className="break-all font-semibold">{copy.title}</p>
            <p className="break-words text-sm">{copy.detail}</p>
            {offline && <p className="text-sm font-semibold">Loaded at {shown.checkedAt} · not rechecked</p>}
          </div>
          <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]" aria-label="Where this run came from">
            <dt className="font-semibold">Project</dt><dd className="break-all font-mono text-xs">{projectId}</dd>
            <dt className="font-semibold">Model version</dt><dd className="break-all font-mono text-xs">{versionId}{state === "stale" ? " (the version you asked for)" : ""}</dd>
            <dt className="font-semibold">Run</dt><dd className="break-all font-mono text-xs">{runId}</dd>
            <dt className="font-semibold">Kind</dt><dd>Authorized project run</dd>
            <dt className="font-semibold">Assumptions</dt><dd>— not reported by the run record</dd>
            <dt className="font-semibold">Datasets</dt>
            <dd className="break-all font-mono text-xs">{body?.datasets.length ? body.datasets.map((d) => `${d.datasetId} · snapshot ${d.snapshotId}`).join("; ") : "— none named by the run record"}</dd>
          </dl>
          <p className="text-sm">
            Figures for this run are verified in the authorized cash review, which checks the recorded result bytes before showing them.
          </p>
          <div className="flex flex-wrap gap-3">
            {offline
              ? <span className="text-sm text-slate-400" aria-disabled="true">Inspect authorized cash runs (needs a connection)</span>
              : <Link className={linkStyle} href={review}>Inspect authorized cash runs</Link>}
            {state === "stale" && <button type="button" className={button} onClick={onBack}>Back to model versions</button>}
          </div>
          <RunsTable caption={`Runs for ${versionId}`} rows={[
            { id: runId, kind: "Authorized project run", growth: "— not reported by the run record",
              closing: "— see the authorized cash review", runway: "— see the authorized cash review",
              firstNegative: "— see the authorized cash review", kept: `Project ${projectId}` },
            ...local.map((run) => localRow(run, onShowRun)),
          ]} />
        </>
      )}
    </section>
  );
}

type Row = { id: string; kind: string; growth: string; closing: string; runway: string; firstNegative: string; kept: string; action?: () => void };

function localRow(run: RunSnapshot, onShow?: (runId: string) => void, current = false): Row {
  const summary = localRunSummary(run.periods);
  return {
    id: run.id,
    kind: run.origin === "local_session" ? "Browser-local, not a project run" : "Demo fixture, not a project run",
    growth: growthText(run),
    closing: signedWhole(summary.closing),
    runway: summary.runway,
    firstNegative: summary.firstNegative ? `${summary.firstNegative.label} (${signedWhole(summary.firstNegative.cash)})` : "None",
    kept: run.origin === "local_session" ? "This browser tab only; lost on reload" : "Fixed demo record in this browser",
    action: onShow && !current && run.origin === "local_session" ? () => onShow(run.id) : undefined,
  };
}

function RunsTable({ caption, rows }: { caption: string; rows: Row[] }) {
  return (
    <div role="region" tabIndex={0} aria-label={caption} className={`overflow-x-auto ${focusStyle}`}>
      <table className="min-w-[760px] text-left text-sm">
        <caption className="pb-2 text-left font-semibold">{caption}</caption>
        <thead>
          <tr>{["Run", "Kind", "Growth", "Dec 2028 closing cash (USD)", "Runway", "First negative month", "Kept where", "Action"].map((label) =>
            <th key={label} scope="col" className="border-b border-slate-700 px-2 py-1 align-bottom">{label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="align-top">
              <th scope="row" className="break-all px-2 py-1 font-mono text-xs font-normal">{row.id}</th>
              <td className="px-2 py-1">{row.kind}</td>
              <td className="px-2 py-1">{row.growth}</td>
              <td className="px-2 py-1 font-mono">{row.closing}</td>
              <td className="px-2 py-1">{row.runway}</td>
              <td className="px-2 py-1">{row.firstNegative}</td>
              <td className="px-2 py-1">{row.kept}</td>
              <td className="px-2 py-1">{row.action
                ? <button type="button" className={button} onClick={row.action} aria-label={`Show ${row.id}`}>Show</button>
                : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LocalRun({ runId, local, onBack, onShowRun }: {
  runId: string; local: RunSnapshot[]; onBack: () => void; onShowRun: (runId: string) => void;
}) {
  const run = local.find((item) => item.id === runId);
  if (!run) {
    return (
      <section className={panel} aria-labelledby="registry-run-heading" data-testid="registry-run">
        <h2 id="registry-run-heading" className="break-all text-xl font-semibold">Run {runId}</h2>
        <div role="status" className="space-y-2 rounded-md border border-slate-600 p-3" data-testid="run-local-gone">
          <p className="break-words font-semibold">{runId} is not in this tab</p>
          <p className="break-words text-sm">
            It was calculated in an earlier page load or in another tab. Browser-local runs are never stored, so it cannot
            be reopened after a reload, and no other run is shown in its place.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link className={linkStyle} href={LOCAL_SAMPLE}>Open the local sample</Link>
            <button type="button" className={button} onClick={onBack}>Back to model versions</button>
          </div>
        </div>
      </section>
    );
  }
  const baseline = initialRuns().find((item) => item.id === "RUN-2291")!;
  const summary = localRunSummary(run.periods, baseline.periods);
  const growth = percentText(growthOf(run));
  return (
    <section className={panel} aria-labelledby="registry-run-heading" data-testid="registry-run">
      <h2 id="registry-run-heading" className="break-all text-xl font-semibold">Run {runId}</h2>
      <p className="break-all text-sm" data-testid="run-local-context">
        {run.modelId} v{run.modelVersion} · {run.assumptionVersion} · custom growth {growth}% · {run.id} · calculated in this tab · not a project run
      </p>
      <div role="status" className="space-y-1 rounded-md border border-slate-600 p-3" data-testid="run-local">
        <p className="break-all font-semibold">{runId} is not a project run</p>
        <p className="break-words text-sm">
          The {growth}% run was calculated in this tab. It is shown beside other runs for comparison but is never listed
          as a project result, and its address cannot be reopened after reload.
        </p>
      </div>
      <dl className="grid min-w-0 grid-cols-1 gap-3 min-[360px]:grid-cols-2" aria-label="Summary of this browser-local run">
        {[
          ["Runway", summary.runway],
          ["First month below zero", summary.firstNegative ? `${summary.firstNegative.label} (${signedWhole(summary.firstNegative.cash)} USD)` : "None inside Jan 2027 – Dec 2028"],
          ["Dec 2028 closing cash", `${signedWhole(summary.closing)} USD`],
          ["Compared with the RUN-2291 demo baseline", `${signedWhole(summary.difference ?? NaN)} USD`],
        ].map(([term, value]) => (
          <div key={term} className="min-w-0 rounded-md border border-slate-700 p-3">
            <dt className="text-sm text-slate-300">{term}</dt>
            <dd className="break-words text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-400">
        Kind: browser-local, not a project run. Kept where: this browser tab only; lost on reload. RUN-2291 is a fixed demo
        record, not a project run.
      </p>
      <CashChart runId={runId} points={summary.chart} />
      <RunsTable caption={`Runs for ${run.modelId} v${run.modelVersion} in this tab`} rows={[
        localRow(baseline),
        ...local.map((item) => localRow(item, onShowRun, item.id === runId)),
      ]} />
      <button type="button" className={button} onClick={onBack}>Back to model versions</button>
    </section>
  );
}

function CashChart({ runId, points }: { runId: string; points: { label: string; cash: number }[] }) {
  const [open, setOpen] = useState(false);
  const tableId = `exact-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const values = points.map((p) => p.cash);
  const lo = Math.min(0, ...values);
  const hi = Math.max(1, ...values);
  const top = 24, height = 170, step = 46, left = 40;
  const y = (value: number) => top + ((hi - value) / (hi - lo)) * height;
  const zero = y(0);
  const negativeAt = points.findIndex((p) => p.cash < 0);
  const firstNegative = negativeAt >= 0 ? points[negativeAt] : undefined;
  const lastPositive = negativeAt > 0 ? points[negativeAt - 1] : undefined;
  const reading = firstNegative
    ? `Month-end cash ${lastPositive ? `is last above zero at the end of ${lastPositive.label} (${signedWhole(lastPositive.cash)} USD) and ` : ""}is first below zero at the end of ${firstNegative.label} (${signedWhole(firstNegative.cash)} USD); Dec 2028 ends at ${signedWhole(points.at(-1)!.cash)} USD.`
    : `Month-end cash stays above zero in every month of 2028 and ends Dec 2028 at ${signedWhole(points.at(-1)!.cash)} USD.`;
  return (
    <figure className="space-y-2">
      <figcaption className="space-y-1">
        <span className="block font-semibold">Month-end cash in 2028, {runId} (this tab only)</span>
        <span className="block text-sm" data-testid="run-chart-reading">{reading}</span>
      </figcaption>
      <div role="region" tabIndex={0} aria-label="Month-end cash chart, 2028" className={`overflow-x-auto ${focusStyle}`}>
        <svg viewBox="0 0 600 240" style={{ minWidth: 600, display: "block" }} role="img"
          aria-label={`Bar chart of month-end cash in USD for each month of 2028. ${reading} Exact values are in the table.`}>
          <defs>
            <pattern id={`${tableId}-neg`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="#f59e0b" opacity="0.35" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#f59e0b" strokeWidth="3" />
            </pattern>
          </defs>
          <text x="4" y="14" fill="#cbd5e1" fontSize="12">USD · bars above the line are positive, hatched bars below it are negative</text>
          <line x1={left - 4} x2={left + step * 12} y1={zero} y2={zero} stroke="#94a3b8" />
          <text x="4" y={zero + 4} fill="#cbd5e1" fontSize="12">0</text>
          {points.map((p, i) => {
            const x = left + i * step + 8;
            const barTop = p.cash >= 0 ? y(p.cash) : zero;
            return (
              <g key={p.label}>
                <rect x={x} y={barTop} width={30} height={Math.max(1, Math.abs(y(p.cash) - zero))}
                  fill={p.cash >= 0 ? "#22d3ee" : `url(#${tableId}-neg)`} stroke={p.cash >= 0 ? "none" : "#f59e0b"} />
                <text x={x + 15} y={top + height + 22} textAnchor="middle" fill="#cbd5e1" fontSize="12">{p.label.slice(0, 3)}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <button type="button" className={button} aria-expanded={open} aria-controls={tableId} onClick={() => setOpen((v) => !v)}>
        Exact values table
      </button>
      <div id={tableId} hidden={!open} role="region" tabIndex={open ? 0 : -1} aria-label="Exact values: month-end cash in 2028"
        className={`overflow-x-auto ${focusStyle}`}>
        <table className="text-left text-sm">
          <caption className="pb-1 text-left">Month-end cash, USD, whole dollars</caption>
          <thead><tr><th scope="col" className="px-2 py-1">Month</th><th scope="col" className="px-2 py-1 text-right">Month-end cash (USD)</th></tr></thead>
          <tbody>{points.map((p) => (
            <tr key={p.label}><th scope="row" className="px-2 py-1 font-normal">{p.label}</th><td className="px-2 py-1 text-right font-mono">{signedWhole(p.cash)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </figure>
  );
}
