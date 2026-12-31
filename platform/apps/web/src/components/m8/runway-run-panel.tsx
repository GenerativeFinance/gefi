"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { RunwayExplanation } from "./runway-explanation";
import { formatMinor } from "@/lib/m8/authorized-cash";
import { isId } from "@/lib/m8/project-model-registry";
import { compareRunways, crossingText, runwayHref, runwayWarningText, staticRunwayText } from "@/lib/m8/runway-compare";
import { runwayOutcomeNote } from "@/lib/m8/runway-outcome-text";
import { canonicalRequest, datedItems, draftChanges, requestModel, setItemDate, setWorkspaceModel } from "@/lib/m8/runway-draft";
import {
  prepareRunwayRequest, reopenRunway, requestRunway, RunwayRequestError, type RunwayResult,
} from "@/lib/m8/runway-run";
import {
  runwayAttempts, runwayReadProblem, runwayRequestDigest, submitRunway, type RunwayProblem,
} from "@/lib/m8/runway-submission";
import { readWorkspaceModels } from "@/lib/m8/valuation-history";

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300";
const button = `inline-flex min-h-11 items-center rounded-md border border-slate-500 px-3 py-2 hover:border-cyan-300 disabled:opacity-60 ${focusRing}`;
const link = `inline-flex min-h-11 items-center text-cyan-300 underline ${focusRing}`;
const field = `block min-h-11 w-full min-w-0 rounded-md border border-slate-500 bg-slate-950 p-2 text-slate-100 ${focusRing}`;
const notice = "space-y-2 break-words rounded-md border border-amber-400/60 p-3";
const focused = "focus:outline focus:outline-2 focus:outline-cyan-300";

/**
 * What the page remembers while it stays open. The registry owns it, so hiding the tab or opening a receipt does not
 * lose the typed request. It is memory only: the inputs are never written to browser storage.
 */
export type RunwayDraft = {
  text: string;
  sent: { text: string; body: string } | null;
  shown: { text: string; body: string; runId: string; receiptId: string } | null;
  previousReceipt: string | null;
};
export const emptyRunwayDraft: RunwayDraft = { text: "", sent: null, shown: null, previousReceipt: null };

type Load =
  | { kind: "idle" }
  | { kind: "loading"; text: string }
  | { kind: "read_error"; text: string; receiptId?: string }
  | { kind: "submit_error"; problem: RunwayProblem }
  | { kind: "uncompleted"; reason: string; status: string; attemptId: string; replayed: boolean }
  | { kind: "result"; result: RunwayResult; title: string; replayed: boolean };

const requestStatus = (error: unknown) => error instanceof RunwayRequestError ? error.status : 0;
const readingReceipt: Load = { kind: "loading", text: "Checking the stored receipt…" };

export function RunwayRunPanel({ projectId, tenantId, userId, versionId, pathname, search, historicalReceipt, compareReceipt, canRun,
  draft, onDraft, focusNext, onStored }: {
  projectId: string; tenantId: string; userId: string; versionId: string; pathname: string; search: string;
  historicalReceipt: string | null; compareReceipt: string | null; canRun: boolean;
  draft: RunwayDraft; onDraft: (change: (draft: RunwayDraft) => RunwayDraft) => void;
  /** Set by an in-page action, so the next result or error takes focus. A page load or tab return never moves it. */
  focusNext: React.RefObject<boolean>; onStored: () => void;
}) {
  const historical = historicalReceipt !== null;
  // The figures are read again, never kept, when the panel comes back after a tab switch.
  const [resumed, setResumed] = useState(() => historicalReceipt ?? draft.shown?.receiptId ?? null);
  const [load, setLoad] = useState<Load>(resumed === null ? { kind: "idle" } : readingReceipt);
  const [attempts] = useState(() => runwayAttempts({ tenantId, userId, projectId, versionId }));
  const [formError, setFormError] = useState("");
  const [receiptInput, setReceiptInput] = useState("");
  const [retry, setRetry] = useState(0);
  const [modelRead, setModelRead] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const comparisonClosed = useRef(false);
  const formAlert = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const receiptHref = (id: string | null, compare: string | null = null) => runwayHref(pathname, search, { runwayReceipt: id, compareReceipt: compare });
  const moveFocus = () => { focusNext.current = true; };

  useEffect(() => {
    if (resumed === null) return;
    const controller = new AbortController();
    reopenRunway({ tenantId, projectId }, resumed, controller.signal).then(
      (result) => { if (!controller.signal.aborted) setLoad({ kind: "result", result, replayed: false,
        title: historical ? "Reopened historical result" : "Your last run, read again" }); },
      (error) => { if (!controller.signal.aborted) setLoad({ kind: "read_error", text: runwayReadProblem(requestStatus(error)) }); },
    );
    return () => controller.abort();
  }, [historical, projectId, resumed, retry, tenantId]);

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!focusNext.current || load.kind === "loading") return;
    if (historical && compareReceipt !== null && load.kind === "result") return; // the comparison takes focus when it settles
    focusNext.current = false;
    (load.kind === "idle" ? panelHeading : outcome).current?.focus();
  }, [compareReceipt, focusNext, historical, load]);
  useEffect(() => { if (formError) formAlert.current?.focus(); }, [formError]);

  const fail = (text: string) => {
    setFormError(text);
    formAlert.current?.focus(); // the same message twice in a row does not re-run the effect above
  };

  /** "check" and "new" are about the request sent last, so both must send exactly that one. "new" is the person's own choice to store another run. */
  async function send(text: string, mode: "run" | "check" | "new") {
    if (!canRun || pending.current) return;
    let body: string;
    try { body = prepareRunwayRequest(text); }
    catch {
      fail(text.trim() ? "Provide JSON with the current modelId, modelVersion and complete runway input. Use strings for exact minor units."
        : "Enter the request first. This page does not keep your inputs after a reload.");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    const live = () => !controller.signal.aborted;
    try {
      const digest = await runwayRequestDigest(body);
      if (!live()) return;
      if (mode !== "run" && attempts.last()?.digest !== digest) {
        fail("This is not the same request as the last one. Enter that request exactly, or use Run runway projection for this one.");
        return;
      }
      setFormError("");
      moveFocus();
      setLoad({ kind: "loading", text: "Submitting the run and checking its receipt…" });
      const sentBefore = draft.sent;
      onDraft((held) => ({ ...held, sent: { text, body }, shown: null, previousReceipt: held.shown?.receiptId ?? held.previousReceipt }));
      const scope = { projectId, tenantId };
      // Leaving the panel does not abort this request: an abort would make the service store a cancelled attempt.
      // Its key is already saved, so the same request finds the stored run later.
      const answer = await submitRunway(attempts, digest, mode === "new", (key) => requestRunway(scope, body, key, new AbortController().signal));
      if (answer.kind === "problem") {
        // Nothing was stored, so the recovery buttons go back to the request sent before this one.
        if (answer.refused) onDraft((held) => held.sent?.body === body ? { ...held, sent: sentBefore } : held);
        if (!live()) return;
        if (answer.code === "valuation_model_revision_changed") setModelRead((n) => n + 1);
        setLoad({ kind: "submit_error", problem: answer.problem });
        return;
      }
      const { run } = answer;
      onStored(); // also when the panel was left: the page is still open and its lists can catch up
      if (!live()) return;
      if (!run.receipt) {
        setLoad({ kind: "uncompleted", reason: run.result.wire.reason ?? "reason_unavailable",
          status: run.result.wire.status, attemptId: run.attempt.id, replayed: run.replayed });
        return;
      }
      const { id: receiptId, runId } = run.receipt;
      onDraft((held) => ({ ...held, shown: { text, body, runId, receiptId },
        previousReceipt: held.previousReceipt === receiptId ? null : held.previousReceipt }));
      try {
        const result = await reopenRunway(scope, receiptId, controller.signal, run.receipt);
        if (live()) setLoad({ kind: "result", result, replayed: run.replayed, title: run.replayed ? "Already submitted" : "New run result" });
      } catch (error) {
        // The run is stored, so only its receipt is read again. Nothing here offers another run.
        if (live()) setLoad({ kind: "read_error", receiptId, text: `The run is stored, but its result is not shown. ${runwayReadProblem(requestStatus(error))}` });
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const loading = load.kind === "loading";
  const edit = (text: string) => { setFormError(""); onDraft((held) => ({ ...held, text })); };
  const body = useMemo(() => canonicalRequest(draft.text), [draft.text]);
  const shown = !historical && load.kind === "result" ? draft.shown : null;
  const changed = shown !== null && shown.body !== body;
  const sentText = draft.sent?.text ?? draft.text;
  const sentDiffers = draft.sent !== null && draft.sent.body !== body;
  const recovery = (retryKind: "same_or_new" | "new") => canRun ? <div className="space-y-2">
    <p>{retryKind === "same_or_new" && "Checking again uses the same request key, so it cannot create a second run. "}
      A new attempt uses a new key and is stored as a separate run.</p>
    {draft.sent === null && <p>This page does not keep your inputs after a reload. Enter the same request above first.</p>}
    {sentDiffers && <p>{retryKind === "same_or_new" ? "These buttons send" : "This button sends"} the request you sent last, not the changes in the form.</p>}
    <div className="flex flex-wrap gap-2">
      {retryKind === "same_or_new" && <button type="button" className={button} onClick={() => void send(sentText, "check")}>Check the same request again</button>}
      <button type="button" className={button} onClick={() => void send(sentText, "new")}>Start a new attempt</button>
    </div>
  </div> : null;
  const shownModel = shown && requestModel(shown.body).id;
  // Read on every render: a request sent before a tab switch can settle while this panel is open.
  const last = load.kind === "idle" ? attempts.last() : null;
  const lastStored = load.kind === "result" ? null : attempts.lastStored();

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-4 rounded-md border border-slate-700 p-3 text-sm" data-testid="runway-run-panel">
      <h3 ref={panelHeading} tabIndex={-1} id={headingId} className={`text-lg font-semibold ${focused}`}>{historical ? "Historical runway receipt" : "Startup runway run"}</h3>
      <p>This page reopens a stored run, not a stored scenario. The service does not link runway runs to saved scenarios. Stored runs never change.</p>
      <p>Alert delivery unavailable. The runway service records no delivery outcome.</p>
      {historical ? (
        <Link className={link} href={receiptHref(null)} onClick={moveFocus}>Back to this version&apos;s runs</Link>
      ) : <>
        {canRun ? (
          <form onSubmit={(event) => { event.preventDefault(); void send(draft.text, "run"); }} noValidate className="space-y-3">
            <WorkspaceModelSelect projectId={projectId} tenantId={tenantId} refresh={modelRead} text={draft.text} disabled={loading}
              onText={edit} onUnreadable={() => fail("Correct the request JSON before you choose a model.")} />
            <div className="space-y-2">
              <label className="block font-semibold" htmlFor={headingId + "-input"}>Run request JSON</label>
              <p id={headingId + "-help"}>Use your current project model snapshot. Provide modelId, modelVersion and input with the cash schedule, hiring, funding and source freshness settings.</p>
              <textarea ref={input} id={headingId + "-input"} aria-describedby={`${headingId}-help${formError ? ` ${headingId}-error` : ""}`} aria-invalid={formError ? true : undefined}
                rows={5} required spellCheck={false} value={draft.text} disabled={loading} onChange={(event) => edit(event.currentTarget.value)}
                className={`${field} font-mono`} />
            </div>
            <DateEditor text={draft.text} disabled={loading} onText={edit} />
            {formError && <p ref={formAlert} id={headingId + "-error"} tabIndex={-1} role="alert" className={`${notice} ${focused}`}>{formError}</p>}
            <button className={button} type="submit" disabled={loading}>Run runway projection</button>
          </form>
        ) : <p>New runs require a matching current activation and a configured runtime.</p>}
        <div className="flex flex-wrap items-end gap-2">
          <label className="block min-w-0 max-w-full" htmlFor={headingId + "-receipt"}>Historical receipt ID
            <input id={headingId + "-receipt"} value={receiptInput} onChange={(event) => setReceiptInput(event.currentTarget.value)} className={field} />
          </label>
          {isId(receiptInput.trim()) && <Link className={button} href={receiptHref(receiptInput.trim())} onClick={moveFocus}>Open historical receipt</Link>}
        </div>
        {lastStored?.receiptId && !loading && <p>Your last stored run from this tab can be opened again.{" "}
          <Link className={link} href={receiptHref(lastStored.receiptId)} onClick={moveFocus}>Reopen your last run</Link></p>}
      </>}
      {loading && <p role="status">{load.text}</p>}
      {!historical && last && last.status !== "stored" && <div className={notice} data-testid="runway-unconfirmed">
        <p>{last.status === "sent" ? "Your last request was sent, but its result was not confirmed. A run may or may not be stored."
          : "Your last request was stored without a result."}</p>
        {recovery(last.status === "sent" ? "same_or_new" : "new")}
      </div>}
      {load.kind === "read_error" && <div className="space-y-2">
        <div ref={outcome} tabIndex={-1} role="alert" className={`${notice} ${focused}`}><p>{load.text}</p></div>
        <button type="button" className={button} onClick={() => {
          moveFocus();
          setLoad(readingReceipt);
          if (load.receiptId) setResumed(load.receiptId);
          setRetry((n) => n + 1);
        }}>Retry receipt</button>
      </div>}
      {load.kind === "submit_error" && <div className={notice}>
        <div ref={outcome} tabIndex={-1} role="alert" className={focused}><p>{load.problem.text}</p></div>
        {load.problem.retry && recovery(load.problem.retry)}
      </div>}
      {load.kind === "uncompleted" && <div className={notice}>
        <div ref={outcome} tabIndex={-1} role="status" className={`space-y-1 ${focused}`}>
          <p>{load.reason === "STALE_INPUT" ? "Run refused because the supplied source observation is stale."
            : load.reason === "valuation_request_cancelled" ? "The request was cut off before the model finished. The service stored a cancelled attempt with no result."
              : "The service recorded no runway artifact."}</p>
          {load.replayed && <p>Already submitted. This is the stored attempt; no second run was created.</p>}
          <p>Attempt <code className="break-all">{load.attemptId}</code> · {load.status} · <code className="break-all">{load.reason}</code></p>
        </div>
        {recovery(load.reason === "valuation_request_cancelled" ? "same_or_new" : "new")}
      </div>}
      {!historical && <p role="status" className={changed ? "break-words font-semibold" : "sr-only"} data-testid="runway-draft-status">
        {changed && shown ? <>Draft not run. These figures are from run <code className="break-all">{shown.runId}</code>. {draftChanges(shown.text, draft.text)}</> : ""}
      </p>}
      {changed && shown && <button type="button" className={button} onClick={() => { edit(shown.text); input.current?.focus(); }}>Discard change</button>}
      {load.kind === "result" && <>
        <div ref={outcome} tabIndex={-1} role="group" aria-label={load.title} className={focused}>
          {load.replayed && <p role="status" className="pb-3">Already submitted. This is the stored run; no second run was created.</p>}
          <RunwayResultView result={load.result} title={load.title} />
        </div>
        <RunwayExplanation result={load.result} projectId={projectId} />
        {!historical && <div className="flex flex-wrap gap-x-4">
          <Link className={link} href={receiptHref(load.result.receipt.id)} onClick={moveFocus}>Reopen this exact receipt</Link>
          {draft.previousReceipt && draft.previousReceipt !== load.result.receipt.id &&
            <Link className={link} href={receiptHref(load.result.receipt.id, draft.previousReceipt)} onClick={moveFocus}>Compare with your previous run</Link>}
          {shownModel && <Link className={link} scroll={false} href={runwayHref(pathname, search,
            { model: shownModel, scenario: null, after: null, run: load.result.receipt.runId })}>Show this run in saved valuations</Link>}
        </div>}
        {historical && <RunwayCompare key={compareReceipt} open={load.result} compareReceipt={compareReceipt} tenantId={tenantId} projectId={projectId}
          href={(id) => receiptHref(historicalReceipt, id)} focusNext={focusNext} closed={comparisonClosed} />}
      </>}
    </section>
  );
}

function WorkspaceModelSelect({ projectId, tenantId, refresh, text, disabled, onText, onUnreadable }: {
  projectId: string; tenantId: string; refresh: number; text: string; disabled: boolean; onText: (text: string) => void; onUnreadable: () => void;
}) {
  const [models, setModels] = useState<Awaited<ReturnType<typeof readWorkspaceModels>>>();
  const [retry, setRetry] = useState(0);
  const id = useId();
  useEffect(() => {
    const controller = new AbortController();
    readWorkspaceModels({ projectId, tenantId }, controller.signal).then((answer) => { if (!controller.signal.aborted) setModels(answer); }).catch(() => {});
    return () => controller.abort();
  }, [projectId, tenantId, refresh, retry]);
  if (!models) return <p role="status">Reading the workspace models you can use…</p>;
  if (models.kind !== "ok") return <div className="space-y-2">
    <p role="status">The workspace models could not be read. You can still enter modelId and modelVersion by hand.</p>
    <button type="button" className={button} onClick={() => { setModels(undefined); setRetry((n) => n + 1); }}>Read workspace models again</button>
  </div>;
  if (!models.data.length) return <p>No workspace model is available in this project. A run needs one.</p>;
  const named = requestModel(text);
  const chosen = models.data.find((model) => model.id === named.id);
  const apply = (modelId: string) => {
    const model = models.data.find((row) => row.id === modelId);
    if (model?.version === undefined) return;
    const next = setWorkspaceModel(text, { id: model.id, version: model.version });
    if (next === null) onUnreadable(); else onText(next);
  };
  return <div className="space-y-2">
    <label className="block font-semibold" htmlFor={id}>Workspace model for this run</label>
    <select id={id} aria-describedby={id + "-help"} className={`${field} sm:max-w-md`} disabled={disabled} value={chosen?.id ?? ""} onChange={(event) => apply(event.currentTarget.value)}>
      <option value="" disabled>Select a workspace model</option>
      {models.data.map((model) => <option key={model.id} value={model.id} disabled={model.version === undefined}>
        {model.name} · {model.version === undefined ? "revision not reported" : `revision ${model.version}`}</option>)}
    </select>
    <p id={id + "-help"}>Choosing a model fills modelId and modelVersion in the request. It does not load inputs from the model.</p>
    {named.id && !chosen && <p>The request names a model that is not in this project&apos;s list.</p>}
    {chosen?.version !== undefined && named.version !== chosen.version && <div className="space-y-2">
      <p role="status">The request uses {named.version === null ? "no revision" : `revision ${named.version}`}. The current revision is {chosen.version}.</p>
      <button type="button" className={button} disabled={disabled} onClick={() => apply(chosen.id)}>Use revision {chosen.version}</button>
    </div>}
  </div>;
}

function DateEditor({ text, disabled, onText }: { text: string; disabled: boolean; onText: (text: string) => void }) {
  const items = useMemo(() => datedItems(text), [text]);
  const [key, setKey] = useState("");
  // Holds a half-typed date so the native control is not reset; only a complete date is written into the request.
  const [typing, setTyping] = useState<string | null>(null);
  const id = useId();
  if (!text.trim()) return null;
  if (!items.length) return <p>Enter a complete request with cash events, funding or hires to change one date here.</p>;
  const item = items.find((row) => row.key === key) ?? items[0];
  return <fieldset className="min-w-0 space-y-2 rounded-md border border-slate-700 p-3">
    <legend className="px-1 font-semibold">Change one date</legend>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <div className="min-w-0"><label htmlFor={id + "-item"}>Dated item</label>
        <select id={id + "-item"} className={field} disabled={disabled} value={item.key} onChange={(event) => { setTyping(null); setKey(event.currentTarget.value); }}>
          {items.map((row) => <option key={row.key} value={row.key}>{row.label}</option>)}
        </select></div>
      <div className="min-w-0"><label htmlFor={id + "-date"}>Date</label>
        <input id={id + "-date"} type="date" className={field} disabled={disabled} aria-describedby={id + "-help"} value={typing ?? item.date}
          onBlur={() => setTyping(null)} onChange={(event) => {
            const value = event.currentTarget.value;
            setTyping(value);
            const next = setItemDate(text, item.key, value);
            if (next !== null) onText(next);
          }} /></div>
    </div>
    <p id={id + "-help"}>Only this date changes in the request. Names come from the ids in your request.</p>
  </fieldset>;
}

function RunwayCompare({ open, compareReceipt, tenantId, projectId, href, focusNext, closed }: {
  open: RunwayResult; compareReceipt: string | null; tenantId: string; projectId: string;
  href: (compare: string | null) => string; focusNext: React.RefObject<boolean>; closed: React.RefObject<boolean>;
}) {
  const [receiptInput, setReceiptInput] = useState("");
  const [other, setOther] = useState<{ kind: "ok"; result: RunwayResult } | { kind: "error"; text: string }>();
  const [retry, setRetry] = useState(0);
  const outcome = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const self = compareReceipt === open.receipt.id;
  useEffect(() => {
    if (compareReceipt === null || self) return;
    const controller = new AbortController();
    reopenRunway({ tenantId, projectId }, compareReceipt, controller.signal).then(
      (result) => { if (!controller.signal.aborted) setOther({ kind: "ok", result }); },
      (error) => { if (!controller.signal.aborted) setOther({ kind: "error", text: runwayReadProblem(requestStatus(error)) }); },
    );
    return () => controller.abort();
  }, [compareReceipt, projectId, retry, self, tenantId]);
  useEffect(() => {
    if (!focusNext.current || (!other && !self)) return;
    focusNext.current = false;
    outcome.current?.focus();
  }, [focusNext, other, self]);

  // Closing a comparison removes the link that was used, so focus goes back to this section's heading.
  useEffect(() => {
    if (compareReceipt !== null || !closed.current) return;
    closed.current = false;
    heading.current?.focus();
  }, [closed, compareReceipt]);

  const entered = receiptInput.trim();
  const comparison = other?.kind === "ok" ? compareRunways(open, other.result) : null;
  return <section aria-labelledby={id} className="min-w-0 space-y-3 border-t border-slate-700 pt-4" data-testid="runway-compare">
    <h4 ref={heading} tabIndex={-1} id={id} className={`font-semibold ${focused}`}>Compare stored runs</h4>
    {compareReceipt === null ? <>
      <p>Choose one other stored run. Use its receipt ID, or open Saved valuations below and choose Compare with the open run.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-0 max-w-full" htmlFor={id + "-input"}>Receipt ID to compare
          <input id={id + "-input"} className={field} value={receiptInput} onChange={(event) => setReceiptInput(event.currentTarget.value)} />
        </label>
        {isId(entered) && entered !== open.receipt.id &&
          <Link className={button} href={href(entered)} scroll={false} onClick={() => { focusNext.current = true; }}>Compare runs</Link>}
      </div>
      {entered === open.receipt.id && <p role="status">That run is already open. Choose a different run.</p>}
    </> : <>
      {!other && !self && <p role="status">Checking the second stored receipt…</p>}
      <div ref={outcome} tabIndex={-1} role="group" aria-labelledby={id} className={`min-w-0 space-y-3 ${focused}`}>
        {self && <p role="alert">That run is already open. Choose a different run.</p>}
        {other?.kind === "error" && <div role="alert" className={notice}>
          <p>The second run could not be compared. No difference is shown.</p><p>{other.text}</p></div>}
        {comparison?.kind === "mismatch" && <div role="status" className={notice}>
          <p>These runs cannot be compared. No difference is shown.</p>
          <ul className="list-disc pl-5">{comparison.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>}
        {comparison?.kind === "ok" && other?.kind === "ok" && <>
          <p role="status" className="break-words">{comparison.summary}</p>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Stored run comparison">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <caption className="text-left font-semibold">Two stored runs, {open.output.projection.startDate} to {open.output.projection.endExclusive} (end excluded)</caption>
              <thead><tr>{["Figure", "Open run", "Compared run", "Difference"].map((label) => <th key={label} scope="col" className="p-2 align-top">{label}</th>)}</tr></thead>
              <tbody>
                <tr className="border-t border-slate-700 align-top"><th scope="row" className="p-2 font-normal">Run</th>
                  <td className="p-2"><code className="break-all">{open.receipt.runId}</code></td>
                  <td className="p-2"><code className="break-all">{other.result.receipt.runId}</code></td><td className="p-2">—</td></tr>
                {comparison.rows.map((row) => <tr key={row.label} className="border-t border-slate-700 align-top">
                  <th scope="row" className="p-2 font-normal">{row.label}</th>
                  <td className="p-2 tabular-nums">{row.open}</td><td className="p-2 tabular-nums">{row.other}</td><td className="p-2 tabular-nums">{row.difference}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <p>Each run uses its own cash threshold, and the stored result does not record the amount.</p>
        </>}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {other?.kind === "error" && <button type="button" className={button} onClick={() => { focusNext.current = true; setOther(undefined); setRetry((n) => n + 1); }}>Retry second run</button>}
        <Link className={link} href={href(null)} scroll={false} onClick={() => { closed.current = true; }}>{other?.kind === "ok" ? "Remove comparison" : "Choose a different run"}</Link>
      </div>
    </>}
  </section>;
}

function RunwayResultView({ result, title }: { result: RunwayResult; title: string }) {
  const { receipt, output } = result;
  const warningsId = useId();
  const p = output.projection;
  const money = (minor: string) => formatMinor(minor, p.minorDigits, p.currency);
  return (
    <div className="space-y-3" data-testid="runway-result">
      <h4 className="font-semibold">{title}</h4>
      <dl className="grid gap-2 sm:grid-cols-[max-content_1fr] sm:gap-x-4">
        <dt>Run</dt><dd className="break-all"><code>{receipt.runId}</code></dd>
        <dt>Attempt</dt><dd className="break-all"><code>{receipt.attemptId}</code></dd>
        <dt>Manifest</dt><dd className="break-all"><code>{receipt.manifestId}</code></dd>
        <dt>Receipt</dt><dd className="break-all"><code>{receipt.id}</code></dd>
        <dt>Model version</dt><dd>{receipt.modelVersionId} · {output.modelVersion}</dd>
        <dt>Verified artifact SHA-256</dt><dd className="break-all"><code>{receipt.artifact.sha256}</code></dd>
        <dt>Projection horizon</dt><dd>{p.startDate} to {p.endExclusive} (end excluded)</dd>
        <dt>First threshold crossing</dt><dd>{crossingText(p.thresholdCrossing)}</dd>
        <dt>First zero cash or below</dt><dd>{crossingText(p.zeroCashCrossing)}</dd>
        <dt>Current net burn</dt><dd>{money(p.currentNetBurnMinor)}</dd>
        <dt>Static runway</dt><dd>{staticRunwayText(p.staticRunway)}. Uses base recurring inputs.
          {runwayOutcomeNote(output)?.map((sentence) => <p key={sentence} data-testid="runway-outcome-note">{sentence}</p>)}</dd>
        <dt>Receipts beyond the horizon</dt><dd>{money(p.pendingReceiptsMinor)}</dd>
        <dt>Source observation</dt><dd>{output.dataFreshness.status === "stale" ? "Stale" : "Fresh"} at projection start · {output.dataFreshness.sourceObservedOn} · {output.dataFreshness.ageDays} days old (limit {output.dataFreshness.maxAgeDays})</dd>
        <dt>Verified reconciliation residual</dt><dd>{money(p.reconciliationResidualMinor)}</dd>
      </dl>
      <section aria-labelledby={warningsId} className="space-y-1" data-testid="runway-warnings">
        <h5 id={warningsId} className="font-semibold">Warnings kept with this run</h5>
        {output.warnings.length ? <>
          <ul className="list-disc space-y-1 break-words pl-5">{output.warnings.map((code, index) =>
            <li key={index}>{runwayWarningText(code)}{code === "stale_source_observation" && <> <code className="break-all">{code}</code></>}</li>)}</ul>
          <p>They stay with this run. A new run has its own warnings.</p>
        </> : <p>The model reported no warnings.</p>}
      </section>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Monthly runway balances">
        <table className="w-full min-w-max border-collapse text-left">
          <caption className="text-left font-semibold">Monthly balances</caption>
          <thead><tr>{["Period start", "Opening", "Cash in", "Cash out", "Closing"].map((label) =>
            <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
          <tbody>{p.periods.map((period) => <tr key={period.startDate} className="border-t border-slate-700">
            <th scope="row" className="p-2 font-normal">{period.startDate}</th>
            {[period.openingMinor, period.inflowsMinor, period.outflowsMinor, period.closingMinor].map((amount, i) =>
              <td key={i} className="p-2">{money(amount)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer font-semibold">Dated cash postings</summary>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Runway posting amounts">
          <table className="w-full min-w-max border-collapse text-left">
            <thead><tr>{["Date", "Opening", "Cash in", "Cash out", "Closing"].map((label) =>
              <th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
            <tbody>{p.points.filter((point) => point.kind === "posting").map((point) => <tr key={point.date} className="border-t border-slate-700">
              <th scope="row" className="p-2 font-normal">{point.date}</th>
              {[point.openingMinor, point.inflowsMinor, point.outflowsMinor, point.closingMinor].map((amount, i) =>
                <td key={i} className="p-2">{money(amount)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
