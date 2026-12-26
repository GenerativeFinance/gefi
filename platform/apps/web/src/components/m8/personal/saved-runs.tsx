"use client";

// My workspace (#1256): the home view. The saved runs of the signed-in person, read from the service each time the
// view opens. A run is opened from this list, never by typing an identifier.
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  CALCULATOR_HREF, isPageRefusal, listRuns, runHref, runwayText, savedAtText, usdAmount, type Fetcher, type Outcome, type Refusal, type RunVersionView, type WorkspaceView,
} from "@/lib/m8/personal-workspace";
import { reportHref } from "@/lib/m8/personal-report";
import css from "./personal.module.css";

type Runs = { runs: RunVersionView[] };

export function SavedRuns({ asks, workspace, erasures, onRefusal }: { asks: Fetcher; workspace: WorkspaceView; erasures: number; onRefusal: (refusal: Refusal) => void }) {
  const [state, setState] = useState<Outcome<Runs> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void listRuns(controller.signal, asks).then((outcome) => {
      if (controller.signal.aborted) return;
      // Signed out, another account, or saving no longer offered: the whole page changes state and this list is dropped.
      if (isPageRefusal(outcome)) return onRefusal(outcome);
      setState(outcome);
    });
    return () => controller.abort();
  }, [asks, attempt, erasures, onRefusal]);
  const retry = () => { setState(null); setAttempt((n) => n + 1); };

  return (
    <section className={css.panel} aria-labelledby="personal-runs" data-testid="personal-runs">
      <h2 id="personal-runs" className={css.h2}>Saved runs</h2>
      {state === null && <p role="status">Reading your saved runs.</p>}
      {state && state.kind !== "ok" && (
        <>
          <p className={`${css.message} ${css.warn}`} role="alert">
            {state.kind === "unconfirmed" || state.kind === "refused" ? state.reason : "The workspace service did not find your saved runs."} No saved run is shown.
          </p>
          <div className={css.row}><button type="button" className={css.button} onClick={retry}>Read again</button></div>
        </>
      )}
      {state?.kind === "ok" && state.data.runs.length === 0 && (
        <>
          <p data-testid="personal-runs-empty">No saved runs. Calculate the runway example, then choose Save to My workspace.</p>
          <div className={css.row}><Link className={`${css.button} ${css.primary}`} href={CALCULATOR_HREF}>Open the runway calculator</Link></div>
        </>
      )}
      {state?.kind === "ok" && state.data.runs.length > 0 && (
        <>
          <p className={css.muted}>The latest version of each run, newest first. Times are the service&rsquo;s.</p>
          <div className={css.scroll} role="region" tabIndex={0} aria-label="Saved runs in My workspace">
            <table className={css.table}>
              <thead>
                <tr><th scope="col">Run</th><th scope="col">Version</th><th scope="col">Saved</th><th scope="col" className={css.num}>Runway</th><th scope="col" className={css.num}>Cash, Dec 2028</th></tr>
              </thead>
              <tbody>
                {state.data.runs.map((run) => (
                  <tr key={run.recordId}>
                    <th scope="row"><Link className={`${css.link} ${css.whole}`} href={runHref(run.displayId, run.version)}>{run.displayId}<span className="sr-only"> version {run.version}, open</span></Link></th>
                    <td>v{run.version}</td>
                    <td>{savedAtText(run.savedAt)}</td>
                    <td className={css.num}>{runwayText(run.summary.runwayMonths)}</td>
                    <td className={css.num}>{usdAmount(run.summary.closingCash)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={css.row}>
            <Link className={css.link} href={reportHref()}>Make a private report</Link>
            <Link className={css.link} href={CALCULATOR_HREF}>Calculate another example</Link>
          </div>
        </>
      )}
      <details className={css.details}>
        <summary>Details</summary>
        <dl className={css.facts}>
          <dt>Workspace record</dt><dd className={css.mono}>{workspace.workspaceId}</dd>
          <dt>Created</dt><dd>{savedAtText(workspace.createdAt)}</dd>
          <dt>Notice recorded</dt><dd className={css.mono}>{workspace.noticeVersion}</dd>
          {state?.kind === "ok" && state.data.runs.map((run) => (
            <div key={run.recordId} style={{ display: "contents" }}>
              <dt>{run.displayId} v{run.version} record</dt><dd className={css.mono}>{run.recordId}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}
