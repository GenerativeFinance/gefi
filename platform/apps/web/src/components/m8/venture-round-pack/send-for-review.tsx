"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { printedReviewState, readSubjectReviews, send } from "@/lib/m8/bundle-review";
import { reviewKey } from "@/lib/m8/round-pack-identity";
import { strongestReview } from "@/lib/m8/run-bundle";
import { ExportPanel } from "../export/export-panel";
import { RequestReview } from "../review/request-review";
import { reviewHref } from "../run-record/run-record-view";
import { tall } from "./fields";

type Result = { name: string; runId: string };
type Read = Result & { answer: Awaited<ReturnType<typeof readSubjectReviews>> };

/**
 * The review state of the exact runs on this page. A run made later has its own reviews and never takes over these. What was
 * read carries the selection it was read for, so a new selection or a new read shows nothing of the last one (#2325).
 */
export function SendForReview({ workspace, projectId, results, missing, goTo }: { workspace: string | null; projectId: string; results: Result[]; missing: string | null; goTo: (id: string) => void }) {
  const [count, setCount] = useState(0);
  const selection = reviewKey(workspace, projectId, results.map((result) => result.runId)), wanted = `${count} ${selection}`;
  const [read, setRead] = useState<{ wanted: string; reads: Read[] } | null>(null);
  const status = useRef<HTMLParagraphElement>(null), section = useRef<HTMLElement>(null);
  const reads = read?.wanted === wanted ? read.reads : null;
  useEffect(() => {
    const request = new AbortController();
    (async () => {
      const answers = await Promise.all(results.map(async ({ name, runId }) => ({ name, runId,
        answer: await readSubjectReviews(projectId, { kind: "valuation_run", id: runId }, (path, init) => send(path, { ...init, signal: request.signal })) })));
      if (!request.signal.aborted) setRead({ wanted, reads: answers });
    })();
    return () => request.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `wanted` names the workspace, the project and every result that is read
  }, [wanted]);
  // The control that asked for a new read is gone while it runs: focus waits on the status, then goes to the first control.
  function reload() { status.current?.focus(); setCount((value) => value + 1); }
  useEffect(() => {
    if (reads && document.activeElement === status.current) (section.current?.querySelector<HTMLElement>('[role="alert"] button, a[href], button') ?? status.current)?.focus();
  }, [reads]);

  const views = (reads ?? []).flatMap(({ name, answer }) => (answer.ok ? [{ name, view: answer.data }] : []));
  const failed = (reads ?? []).flatMap(({ name, answer }) => (answer.ok ? [] : [{ name, ...refusedRead(answer.status), code: answer.error }]));
  return (
    <section className="col" aria-labelledby="send-h" data-testid="send" ref={section}>
      <h2 id="send-h" className="h3s">Review and export</h2>
      <p ref={status} role="status" tabIndex={-1} className="sm mu" data-state={reads ? "reviews-read" : "reviews-loading"}>
        {!reads ? "Reading the reviews of these results…" : results.length === 0 ? "" : failed.length ? "Not every review could be read." : "The reviews below belong to the results shown above."}</p>
      {failed.length > 0 && <div className="st" role="alert">
        {failed.map(({ name, state, text, code }) => <p key={name} data-state={state}><span className="b">{name}</span>: {text} Code: <code>{code}</code></p>)}
        <button type="button" className="btn" style={tall} onClick={reload}>Try again</button></div>}
      {views.length > 0 && <ul className="col" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {views.map(({ name, view }) => { const state = printedReviewState(strongestReview(view.states)); return (
          <li key={view.subject.id} className="card" data-review-of={name} data-state={state.id}><p><span className="b">{name}</span>: {state.title}. <span className="mu">{state.meaning}</span></p>
            <Link href={reviewHref(projectId, "valuation_run", view.subject.id)}>Open the review of the {name.toLowerCase()}</Link></li>); })}
      </ul>}
      {missing ? <div className="st" data-state="G11-S26.notready"><p>Calculate both parts before sending for review.</p><button type="button" className="btn" style={tall} onClick={() => goTo(missing)}>Go to the part that needs work</button></div>
        : reads && failed.length === 0 && <div className="card col"><h3 className="h3s">Send for review</h3><RequestReview key={wanted} projectId={projectId} results={views} onRequested={reload} /></div>}
      {views.filter(({ view }) => Object.values(view.states).includes("approved")).map(({ name, view }) =>
        <ExportPanel key={`${wanted} ${view.bundle.bundleDigest}`} projectId={projectId} view={view} name={name} />)}
      <p className="sm mu">This page does not record approvals. A reviewer decides on the review page.</p>
    </section>
  );
}

function refusedRead(status: number): { state: string; text: string } {
  if (status === 401) return { state: "review-signed-out", text: "Your session has ended. Sign in again to see its reviews." };
  if (status === 403) return { state: "review-denied", text: "You may not see its reviews now. Ask a project owner." };
  if (status === 404) return { state: "review-missing", text: "The result was not found, or it is not shared with you." };
  return { state: "review-unread", text: "Its reviews could not be read. Nothing is shown in their place." };
}
