"use client";

// #1292: one stored run, opened from /workspace/runs?project=…&run=…. Everything shown comes from the owner API under the
// reader's current access; a failed read clears what was on screen. Reading stored evidence and asking for a new run are
// separate controls with separate results.
import Link from "next/link";
import { noticeRefusal } from "@/lib/pilot-notice";
import { guideEntry, guideHref } from "@/lib/site/model-guide-index";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { printedReviewState, readSubjectReviews, type SubjectReviews } from "@/lib/m8/bundle-review";
import { attemptTree, inputOrigin, NOT_RECORDED, parseRecordLink, readArtifact, readRunRecord, replayRun, runAgain, runModel, runResponseLabel,
  savedRuns, statusText, type RecordLink, type RunRecordState, type SavedRun } from "@/lib/m8/run-record";
import { compareBundles, printedItems, runStages, strongestReview } from "@/lib/m8/run-bundle";
import { ExportPanel } from "../export/export-panel";
import { ReceiptWarnings } from "../receipt-warnings";
import { useFocusAfterAction } from "../focus-on-mount";
import { historyHref } from "@/lib/m8/experiment-history";
import { EvidenceItems } from "./evidence-items";

type RecordState = Extract<RunRecordState, { kind: "record" }>;
type Evidence = { ok: true; view: SubjectReviews } | { ok: false; code: string };
type Page = { kind: "loading" } | Closed | { kind: "record"; record: RecordState; evidence: Evidence; readAt: string };

/** A valuation run pins a model; other runs are cash runs, or experiments adopted from an admission bundle. */
async function readEvidence(record: RecordState): Promise<Evidence> {
  const kinds = record.run.pin.status === "not_pinned" ? ["cash_run", "gfm_experiment"] as const : ["valuation_run"] as const;
  let code = "not_found";
  for (const kind of kinds) {
    const answer = await readSubjectReviews(record.link.projectId, { kind, id: record.link.runId });
    if (answer.ok) return { ok: true, view: answer.data };
    code = answer.error;
    if (answer.status !== 404) break;
  }
  return { ok: false, code };
}

export const recordHref = (projectId: string, runId: string, compare?: string) =>
  `/workspace/runs?${new URLSearchParams({ project: projectId, run: runId, ...(compare ? { compare } : {}) })}`;
export const reviewHref = (projectId: string, kind: string, id: string) => `/reviews/bundle?${new URLSearchParams({ project: projectId, kind, id })}`;

const tall = { minHeight: 44 };
const pathNow = () => window.location.pathname + window.location.search;

/** A state without record content. After "Try again" or a link it takes the focus, so a keyboard user lands on the message. */
export function Message({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusAfterAction(heading, id);
  return (
    <section className="st" data-state={id} role="alert">
      <h2 ref={heading} tabIndex={-1} className="h3s">{title}</h2>
      {children}
    </section>
  );
}

export type Closed = Exclude<RunRecordState, { kind: "record" }>;

/** The states in which no record content may be shown, shared with the other pages that open one stored result. */
export function ClosedState({ state, retry }: { state: Closed; retry: () => void }) {
  switch (state.kind) {
    case "invalid_link": return <Message id="G11-S10.invalid" title="This link does not name a project and a run."><Link className="btn" style={tall} href="/workspace/access">Go to your projects</Link></Message>;
    case "no_current_access": return <Message id="G11-S10.noaccess" title="You do not have access to this project now.">
      <p>The service does not say whether access was removed, expired or never given. Ask a project owner.</p></Message>;
    case "not_found": return <Message id="G11-S10.notfound" title="Not found or not shared with you."><p>Check the link with the person who sent it.</p></Message>;
    case "unavailable": return state.status === 401
      ? <Message id="G11-S10.signin" title="Your session has ended. Nothing from the record is shown.">
          <Link className="btn" style={tall} href={`/workspace/access/sign-in?${new URLSearchParams({ return: pathNow() })}`}>Sign in again</Link></Message>
      : <Message id="G11-S10.unavailable" title="The run service did not answer. Nothing is shown in its place.">
          <p>Code: <code>{state.code}</code></p><button type="button" className="btn" style={tall} onClick={retry}>Try again</button></Message>;
  }
}

export function RunRecordView({ projectId, runId, compareId }: { projectId: string | null; runId: string | null; compareId: string | null }) {
  const [page, setPage] = useState<Page>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    const request = new AbortController();
    setPage({ kind: "loading" });
    (async () => {
      const link = parseRecordLink(projectId, runId);
      const record: RunRecordState = link ? await readRunRecord(link, request.signal) : { kind: "invalid_link" };
      const next: Page = record.kind !== "record" ? record : { kind: "record", record, evidence: await readEvidence(record), readAt: new Date().toISOString() };
      if (!request.signal.aborted) setPage(next);
    })();
    return () => request.abort();
  }, [projectId, runId, attempt]);

  if (page.kind === "loading") return <p role="status" data-state="G11-S10.loading">Loading the run record…</p>;
  if (page.kind !== "record") return <ClosedState state={page} retry={retry} />;
  return <RecordBody key={page.readAt} {...page} compareId={compareId} reload={retry} />;
}

function RecordBody({ record, evidence, readAt, compareId, reload }: { record: RecordState; evidence: Evidence; readAt: string; compareId: string | null; reload: () => void }) {
  const { run, link, attempts } = record;
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusAfterAction(heading);
  const first = attempts.find((read) => read.attempt.parentAttemptId === null) ?? attempts[0]!;
  const outcome = statusText(first.evidence?.status);
  const view = evidence.ok ? evidence.view : null;
  const review = view ? strongestReview(view.states) : null;
  const items = view ? printedItems(view.bundle) : [];
  const missing = items.filter((item) => item.missing);
  const state = first.evidence?.status === "failed" ? "G11-S10.failed" : review === "stale" ? "G11-S10.stalereview" : view?.bundle.complete ? "G11-S10.complete" : "G11-S10.partial";
  return (
    <article className="col" style={{ gap: 24 }} data-state={state} data-testid="run-record">
      <header className="card split">
        <div className="wide" style={{ gap: 8 }}>
          <h2 ref={heading} tabIndex={-1} className="h3s any">Run <span className="mono">{run.runId}</span></h2>
          <dl className="kvs">
            <dt>Model</dt><dd className="any">{run.modelDefinitionId} · {run.modelVersionId}<br /><Link href={guideHref(run.modelVersionId)}>{guideEntry(run.modelVersionId) ? "Guide for this version" : "No guide for this version yet"}</Link></dd>
            <dt>Project</dt><dd className="any">{link.projectId}</dd>
            <dt>Inputs</dt><dd className="any">{inputOrigin(run)}</dd>
            <dt>Bundle digest</dt><dd className="any mono xs">{view ? view.bundle.bundleDigest : "No evidence bundle"}</dd>
          </dl>
        </div>
        <div className="nar col">
          <p><span className="chip ol">{outcome.label}</span></p>
          <p className="sm mu">{outcome.meaning}</p>
          {review && <><p><span className="chip ol">{printedReviewState(review).title}</span></p><p className="sm mu">{printedReviewState(review).meaning}</p></>}
          {view && <Link className="btn" style={tall} href={reviewHref(link.projectId, view.subject.kind, view.subject.id)}>Open the review</Link>}
        </div>
      </header>

      <section className="col" aria-labelledby="stages-h">
        <h2 id="stages-h" className="h3s">Stages</h2>
        <ol style={{ margin: 0, paddingLeft: 20, listStyle: "decimal" }}>
          {runStages(first, review, outcome.label).map((stage) => (
            <li key={stage.name} style={{ padding: "4px 0" }}><span className="b">{stage.name}</span>: {stage.done ? "done" : "not done"}. <span className="mu">{stage.text}</span></li>))}
        </ol>
      </section>

      {first.receipts[0] && <ReceiptWarnings receipt={first.receipts[0]} level="h2" className="btn" />}

      <section className="col" aria-labelledby="items-h">
        <h2 id="items-h" className="h3s">Evidence items</h2>
        {view ? <>
          <p>{missing.length === 0 ? "All twelve items are recorded. This does not mean the run passed or was approved."
            : <>{12 - missing.length} of 12 items recorded. Each missing item says why. <a href={`#item-${missing[0]!.number}`}>Go to the first missing item</a></>}</p>
          <EvidenceItems bundle={view.bundle} note={{ modelVersion: `${run.modelDefinitionId} · ${run.modelVersionId}`, configuration: inputOrigin(run),
            runtime: `Source revision ${run.sourceRevision}`, outcome: `${outcome.label}. ${outcome.meaning}` }} />
        </> : <p role="alert">The evidence for this run could not be read, so no item is shown. Code: <code>{evidence.ok ? "" : evidence.code}</code></p>}
        <p className="sm mu">Run logs are not recorded. <Link href="/deployments/jobs">Preview · synthetic job snapshots</Link> shows example jobs that do not belong to this run.</p>
      </section>

      <div className="g2">
        <ReadBack record={record} />
        <RunAgain record={record} view={view} reload={reload} />
      </div>

      <section className="col" aria-labelledby="attempts-h">
        <h2 id="attempts-h" className="h3s">Attempts</h2>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {attemptTree(attempts).map(({ read, depth }) => (
            <li key={read.attempt.id} className="any" style={{ marginLeft: depth * 16, padding: "4px 0" }}>
              {depth ? "Replay" : "Original"} · <span className="mono xs">{read.attempt.id}</span> · {read.attempt.createdAt}
              {depth === 0 ? ` · ${statusText(read.evidence?.status).label}` : read.receipts.length ? " · output bytes equal the original" : " · no matching output stored"}
              {read.evidence ? <> · <Link href={historyHref(link.projectId, read.evidence.id)}>Experiment history<span className="sr-only"> of attempt {read.attempt.id}</span></Link></>
                : depth === 0 && " · no stored result, so no experiment history"}
            </li>))}
        </ul>
      </section>

      <History record={record} compareId={compareId} view={view} />

      {view && <ExportPanel projectId={link.projectId} view={view} />}

      <footer className="card flat sm mu any">
        <dl className="kvs">
          <dt>Record id</dt><dd className="mono xs">{run.manifestId}</dd>
          <dt>Service</dt><dd>GeFi control API · version: Not returned</dd>
          <dt>Read at (UTC)</dt><dd>{readAt}</dd>
          <dt>Your role</dt><dd>{view?.viewer.role ?? "Not returned"}</dd>
        </dl>
        <p style={{ marginTop: 8 }}>Shows stored records for one run. It does not approve or validate the model.</p>
      </footer>
    </article>
  );
}

function ReadBack({ record }: { record: RecordState }) {
  const receipt = record.attempts.find((read) => read.attempt.parentAttemptId === null)?.receipts[0];
  const [result, setResult] = useState<"idle" | "loading" | { ok: true; url: string } | { ok: false; code: string }>("idle");
  const url = useRef<string | null>(null);
  useEffect(() => () => { if (url.current) URL.revokeObjectURL(url.current); }, []);
  async function read() {
    if (!receipt) return;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setResult("loading");
    const answer = await readArtifact(record.link, receipt);
    if (!answer.ok) return setResult(answer);
    url.current = URL.createObjectURL(new Blob([answer.bytes], { type: "application/json" }));
    setResult({ ok: true, url: url.current });
  }
  const mismatch = typeof result === "object" && !result.ok && result.code.includes("mismatch");
  return (
    <section className="card col" aria-labelledby="read-h">
      <h2 id="read-h" className="h3s">Read stored evidence</h2>
      <p className="mu">Fetches the stored output and compares its digest with the receipt. Nothing is calculated.</p>
      <button type="button" className="btn" style={tall} disabled={!receipt || result === "loading"} onClick={read}>Read stored evidence</button>
      {!receipt && <p>No output is stored for this run.</p>}
      <div role="status" aria-label="Read result" data-testid="read-result" className="any">
        {result === "loading" && "Reading…"}
        {typeof result === "object" && (result.ok
          ? <div data-state="G11-S14.match"><p>Stored evidence matches this record. It was read back; nothing was calculated.</p>
              <p className="mono xs">SHA-256 {receipt!.artifact.sha256}</p>
              <a className="btn" style={tall} href={result.url} download={`run-${record.link.runId.slice(0, 12)}-output.json`}>Save the stored output</a></div>
          : <div data-state={mismatch ? "G11-S14.mismatch" : "G11-S14.unavailable"}><p>{mismatch ? "Stored evidence does not match the opened result. The output is withheld."
              : "The stored output could not be read under your current access."}</p><p>Code: <code>{result.code}</code></p>
              {mismatch && <p className="mono xs">Receipt SHA-256 {receipt!.artifact.sha256}</p>}</div>)}
      </div>
    </section>
  );
}

type Answer = { state: string; text: string; runId?: string };

function RunAgain({ record, view, reload }: { record: RecordState; view: SubjectReviews | null; reload: () => void }) {
  const { run, link } = record;
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  // A key is kept until the service answers, so trying again after a lost answer cannot create a second run.
  const keys = useRef<Record<string, string>>({});
  const model = runModel(run);
  const may = (permission: string) => view?.viewer.permissions.includes(permission) ?? false;
  const blockedRun = !model ? "Only valuation runs can be run again from this page." : !run.input
    ? "This run stored a digest of its dataset inputs, not the inputs, so they must be entered again on the model page."
    : view?.viewer.role === "reviewer" ? "Reviewers can replay a run, but they cannot start a new one."
    : !may("runs:write") ? "You need permission to run models in this project." : null;
  const blockedReplay = !model ? "Only valuation runs can be replayed from this page." : !run.input
    ? "This run stored a digest of its dataset inputs, not the inputs, so a replay needs them entered again."
    : !["replay:run", "replay:read", "runs:write"].every(may) ? "You need permission to replay runs in this project." : null;

  async function press(name: "run" | "replay", send: (key: string) => Promise<Answer | { retry: string }>) {
    setBusy(true);
    setAnswer(null);
    const result = await send(keys.current[name] ??= crypto.randomUUID());
    if ("retry" in result) setAnswer({ state: "G11-S14.unconfirmed", text: `The service did not confirm the request (${result.retry}). It may have been recorded. Press the same button to ask again; that cannot create a second one.` });
    else { delete keys.current[name]; setAnswer(result); }
    setBusy(false);
  }
  const refused = (status: number, error: string) => status === 0 || status === 499 || status >= 500 ? { retry: error }
    : { state: "G11-S14.refused", text: noticeRefusal(error) ?? `The owner did not run it: ${error}. Nothing was added.` };

  return (
    <section className="card col" aria-labelledby="again-h">
      <h2 id="again-h" className="h3s">Ask the owner to run again</h2>
      <p className="mu">Sends the same stored inputs as a new run on the service. This record does not change.</p>
      <button type="button" className="btn" style={tall} disabled={busy || blockedRun !== null} aria-describedby="again-why" onClick={() => press("run", async (key) => {
        const sent = await runAgain(link, run, key);
        if (!sent.ok) return refused(sent.status, sent.error);
        return { state: sent.data.replayed ? "G11-S14.repeated" : "G11-S14.rerun", runId: sent.data.runId,
          text: `${runResponseLabel(sent.data, link.runId)}. ${sent.data.replayed ? "No new run was made." : "The new run has its own id; this record is unchanged."} Outcome: ${statusText(sent.data.result.wire.status).label}.` };
      })}>Ask the owner to run again</button>
      <p id="again-why" className="sm mu">{blockedRun}</p>
      <h3 className="h3s">Replay this run exactly</h3>
      <p className="mu">Runs the same pinned engine on the same inputs and compares every output byte. The result is a new attempt of this run.</p>
      <button type="button" className="btn" style={tall} disabled={busy || blockedReplay !== null} aria-describedby="replay-why" onClick={() => press("replay", async (key) => {
        const sent = await replayRun(link, run, key);
        if (!sent.ok) return refused(sent.status, sent.error);
        const { status, reason } = sent.data.replay;
        return { state: "G11-S14.replay", text: status === "passed" ? "The replay produced exactly the same output bytes. It is listed as a new attempt."
          : status === "blocked" ? `The replay did not run: ${reason}. It is listed as a new attempt.` : `The replay ended as ${statusText(status).label.toLowerCase()}: ${reason}. It is listed as a new attempt.` };
      })}>Replay exactly</button>
      <p id="replay-why" className="sm mu">{blockedReplay}</p>
      <div role="status" aria-label="New run result" data-testid="again-result" className="any" data-state={answer?.state}>
        {busy && "Waiting for the service…"}
        {answer && <><p>{answer.text}</p>
          {answer.runId && answer.runId !== link.runId && <p><Link href={recordHref(link.projectId, answer.runId)}>Open the new run</Link> · <Link href={recordHref(link.projectId, link.runId, answer.runId)}>Compare the two runs</Link></p>}
          {answer.state === "G11-S14.replay" && <button type="button" className="btn" style={tall} onClick={reload}>Reload the record</button>}</>}
      </div>
    </section>
  );
}

function History({ record, compareId, view }: { record: RecordState; compareId: string | null; view: SubjectReviews | null }) {
  const { run, link } = record;
  const model = runModel(run);
  const [runs, setRuns] = useState<{ rows: SavedRun[]; more: boolean } | string | null>(null);
  useEffect(() => {
    if (!model) return;
    const request = new AbortController();
    savedRuns(link.projectId, run.modelVersionId, model.modelId, request.signal).then((answer) => {
      if (!request.signal.aborted) setRuns(answer.ok ? { rows: answer.data.runs, more: answer.data.next !== null } : answer.error);
    });
    return () => request.abort();
  }, [link.projectId, run.modelVersionId, model?.modelId]);
  return (
    <section className="col" aria-labelledby="history-h">
      <h2 id="history-h" className="h3s">Other runs of this model version</h2>
      {!model && <p className="mu">{NOT_RECORDED}. Only valuation runs have a saved-run list here.</p>}
      {typeof runs === "string" && <p role="alert">The list could not be read. Code: <code>{runs}</code></p>}
      {model && runs === null && <p>Loading…</p>}
      {runs !== null && typeof runs === "object" && <>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {runs.rows.map((row) => <li key={row.runId} className="any" style={{ padding: "6px 0" }}>
            {row.createdAt} · {statusText(row.status).label} · {row.runId === link.runId ? <><span className="mono xs">{row.runId}</span> · this run</>
              : <><Link className="mono xs" href={recordHref(link.projectId, row.runId)}>{row.runId}</Link> · <Link href={recordHref(link.projectId, link.runId, row.runId)}>Compare with this run</Link></>}
            {row.revision.status === "stale" && " · the model has changed since"}</li>)}
        </ul>
        {runs.more && <p className="mu">Only the 20 newest runs are listed.</p>}
      </>}
      {compareId !== null && <Comparison link={link} view={view} compareId={compareId} />}
    </section>
  );
}

function Comparison({ link, view, compareId }: { link: RecordLink; view: SubjectReviews | null; compareId: string }) {
  const [other, setOther] = useState<Evidence | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let live = true;
    setOther(null);
    (async () => {
      const target = parseRecordLink(link.projectId, compareId);
      const record: RunRecordState = target ? await readRunRecord(target) : { kind: "invalid_link" };
      const next: Evidence = record.kind === "record" ? await readEvidence(record) : { ok: false, code: record.kind };
      if (live) { setOther(next); heading.current?.focus(); }
    })();
    return () => { live = false; };
  }, [link.projectId, compareId]);
  const rows = view && other?.ok ? compareBundles(view.bundle, other.view.bundle) : null;
  const count = (result: string) => rows?.filter((row) => row.result === result).length ?? 0;
  const differ = count("changed") + count("one_run_only");
  return (
    <section className="col" aria-labelledby="compare-h" data-testid="comparison" data-state={rows ? "G11-S16.diff" : undefined}>
      <h3 id="compare-h" ref={heading} tabIndex={-1} className="h3s any">Compared with run <span className="mono">{compareId}</span></h3>
      {other === null ? <p role="status">Loading the other run…</p>
        : !other.ok || !view ? <p role="alert">The two runs cannot be compared. Code: <code>{other.ok ? "evidence_unavailable" : other.code}</code></p>
        : !rows ? <p role="alert">These runs use different models.</p> : <>
          <p>{differ === 1 ? "1 item differs" : `${differ} items differ`}, {count("same")} same, {count("neither")} not recorded in either. No figure of one run is subtracted from the other here.</p>
          <table className="tbl run-compare"><thead><tr><th scope="col">Evidence item</th><th scope="col">Result</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.name}><th scope="row" style={{ whiteSpace: "normal" }}>{row.number}. {row.label}</th><td>{row.text}</td></tr>)}</tbody></table>
          <p><Link href={recordHref(link.projectId, compareId)}>Open the other run</Link></p></>}
    </section>
  );
}
