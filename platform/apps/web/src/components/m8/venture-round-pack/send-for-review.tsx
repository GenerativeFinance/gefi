"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { printedReviewState, readSubjectReviews, type SubjectReviews } from "@/lib/m8/bundle-review";
import { strongestReview } from "@/lib/m8/run-bundle";
import { ExportPanel } from "../export/export-panel";
import { RequestReview } from "../review/request-review";
import { reviewHref } from "../run-record/run-record-view";
import { tall } from "./fields";

type Result = { name: string; runId: string };

/** The review state of the exact runs on this page. A run made later has its own reviews and never takes over these. */
export function SendForReview({ projectId, results, missing, goTo }: { projectId: string; results: Result[]; missing: string | null; goTo: (id: string) => void }) {
  const [views, setViews] = useState<{ name: string; view: SubjectReviews }[] | { code: string } | null>(null);
  const [count, setCount] = useState(0);
  const reload = useCallback(() => setCount((value) => value + 1), []);
  const ids = results.map((result) => result.runId).join(",");
  useEffect(() => {
    let live = true;
    (async () => {
      const read = await Promise.all(results.map(async ({ name, runId }) => ({ name, answer: await readSubjectReviews(projectId, { kind: "valuation_run", id: runId }) })));
      if (!live) return;
      const bad = read.find((entry) => !entry.answer.ok)?.answer;
      setViews(bad && !bad.ok ? { code: bad.error } : read.map(({ name, answer }) => ({ name, view: (answer as { data: SubjectReviews }).data })));
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ids` names every result that is read
  }, [projectId, ids, count]);

  return (
    <section className="col" aria-labelledby="send-h" data-testid="send">
      <h2 id="send-h" className="h3s">Review and export</h2>
      {views && "code" in views && <div className="st" role="alert"><p>The reviews could not be read. Code: <code>{views.code}</code></p><button type="button" className="btn" style={tall} onClick={reload}>Try again</button></div>}
      {Array.isArray(views) && views.length > 0 && <ul className="col" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {views.map(({ name, view }) => { const state = printedReviewState(strongestReview(view.states)); return (
          <li key={view.subject.id} className="card" data-review-of={name} data-state={state.id}><p><span className="b">{name}</span>: {state.title}. <span className="mu">{state.meaning}</span></p>
            <Link href={reviewHref(projectId, "valuation_run", view.subject.id)}>Open the review of the {name.toLowerCase()}</Link></li>); })}
      </ul>}
      {missing ? <div className="st" data-state="G11-S26.notready"><p>Calculate both parts before sending for review.</p><button type="button" className="btn" style={tall} onClick={() => goTo(missing)}>Go to the part that needs work</button></div>
        : Array.isArray(views) && <div className="card col"><h3 className="h3s">Send for review</h3><RequestReview key={ids} projectId={projectId} results={views} onRequested={reload} /></div>}
      {Array.isArray(views) && views.filter(({ view }) => Object.values(view.states).includes("approved")).map(({ name, view }) =>
        <ExportPanel key={view.bundle.bundleDigest} projectId={projectId} view={view} name={name} />)}
      <p className="sm mu">This page does not record approvals. A reviewer decides on the review page.</p>
    </section>
  );
}
