"use client";

// #2313: every stored result of one experiment, opened from one stored result. It has no file input: the receipt reader below
// it on the page stays offline. A failed or refused read removes everything that was shown.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { compareHistory, historyHref, parseHistoryLink, readExperimentHistory, readOlder, STATUS_TEXT, type ExperimentHistory, type HistoryState } from "@/lib/m8/experiment-history";
import { recordHref, statusText } from "@/lib/m8/run-record";
import { RecordedMetric } from "./recorded-metric";
import { ClosedState } from "./run-record/run-record-view";

const tall = { minHeight: 44 };
const recorded = (value: string | null) => value ?? "Not recorded";

export function ExperimentHistoryView({ projectId, resultId }: { projectId: string | null; resultId: string | null }) {
  const [state, setState] = useState<HistoryState | null>(null);
  const [count, setCount] = useState(0);
  const retry = useCallback(() => setCount((value) => value + 1), []);

  useEffect(() => {
    const request = new AbortController();
    const link = parseHistoryLink(projectId, resultId);
    const read = async (): Promise<HistoryState> => link ? readExperimentHistory(link, request.signal) : { kind: "invalid_link" };
    setState(null);
    void read().then((next) => { if (!request.signal.aborted) setState(next); });
    // Access can end while the tab is in the background. On return the rows are read again, and go if they may not be read now.
    const check = async () => {
      if (document.visibilityState !== "visible" || !link) return;
      const next = await read();
      if (!request.signal.aborted && next.kind !== "history") setState(next);
    };
    document.addEventListener("visibilitychange", check);
    return () => { request.abort(); document.removeEventListener("visibilitychange", check); };
  }, [projectId, resultId, count]);

  return (
    <section id="experiment-history" className="col" aria-labelledby="experiment-history-h" style={{ gap: 16 }}>
      <h2 id="experiment-history-h" className="h3s">Stored results of this experiment</h2>
      {state === null ? <p role="status">Loading the experiment history…</p>
        : state.kind !== "history" ? <ClosedState state={state} retry={retry} />
        : <History key={state.opened.id} history={state} show={setState} />}
    </section>
  );
}

function History({ history, show }: { history: ExperimentHistory; show: (state: HistoryState) => void }) {
  const { link, opened, rows, next } = history;
  const [other, setOther] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const compared = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (other) compared.current?.focus(); }, [other]);

  async function older() {
    const mine = request.current = new AbortController();
    setLoading(true);
    const answer = await readOlder(history, mine.signal);
    if (mine.signal.aborted) return;
    setLoading(false);
    show(answer);
  }
  const chosen = rows.find((row) => row.id === other);
  return (
    <div className="col" style={{ gap: 16 }} data-testid="experiment-history">
      <Opened row={opened} projectId={link.projectId} />
      <p>{next ? `The ${rows.length} newest results are listed. Older ones exist.` : rows.length === 1 ? "This is the only stored result of this experiment in this project."
        : `All ${rows.length} stored results are listed, newest first.`} {rows.length > 1 && "The order says when a result was stored. It is no ranking."}</p>
      <div className="tw" role="region" tabIndex={0} aria-label="Stored results">
        <table className="tbl">
          <thead><tr><th scope="col">Attempt</th><th scope="col">Outcome</th><th scope="col">Version</th><th scope="col">Completed (UTC)</th><th scope="col">Actions</th></tr></thead>
          <tbody>{rows.map((row) => {
            const name = row.attemptId ?? row.id, same = row.id === opened.id;
            return (
              <tr key={row.id} aria-current={same || undefined}>
                <th scope="row" className="any mono xs" style={{ whiteSpace: "normal" }}>{name}</th>
                <td>{statusText(row.wire.status).label}</td>
                <td className="any">{row.experimentVersion}</td>
                <td>{recorded(row.completedAt)}</td>
                <td>{same ? "Opened above" : <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <Link className="btn" style={tall} href={historyHref(link.projectId, row.id)} aria-label={`Open attempt ${name}`}>Open</Link>
                  <button type="button" className="btn" style={tall} aria-pressed={other === row.id} aria-label={`Compare attempt ${name} with the opened one`} onClick={() => setOther(row.id)}>Compare</button></span>}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      {next && <p><button type="button" className="btn" style={tall} disabled={loading} onClick={older}>{loading ? "Loading older results…" : "Show older results"}</button></p>}
      {chosen && <section className="card col" aria-labelledby="history-compare-h" data-testid="history-comparison">
        <h3 id="history-compare-h" ref={compared} tabIndex={-1} className="b any">Opened attempt and {chosen.attemptId ?? chosen.id}</h3>
        <Compared first={opened} second={chosen} />
      </section>}
    </div>
  );
}

function Opened({ row, projectId }: { row: ExperimentResult; projectId: string }) {
  return (
    <section className="card col any" aria-labelledby="opened-h" data-testid="opened-result">
      <h3 id="opened-h" className="b">Opened result · {statusText(row.wire.status).label}</h3>
      <p>{STATUS_TEXT[row.wire.status]}{row.wire.reason && <> Recorded reason: <code>{row.wire.reason}</code></>}</p>
      <dl className="kvs">
        <dt>Experiment and version</dt><dd>{row.experimentId} / {row.experimentVersion}</dd>
        <dt>Attempt</dt><dd className="mono xs">{recorded(row.attemptId)}</dd>
        <dt>Run</dt><dd className="mono xs">{row.attemptId ? <Link href={recordHref(projectId, row.wire.runId)}>{row.wire.runId}</Link> : `${row.wire.runId} · no attempt recorded`}</dd>
        <dt>Manifest</dt><dd className="mono xs">{row.manifestId}</dd>
        <dt>Started and completed (UTC)</dt><dd>{recorded(row.startedAt)} · {recorded(row.completedAt)}</dd>
        <dt>Proof</dt><dd>{statusText(row.states.proof).label}</dd>
      </dl>
      {row.metrics.length ? <ul aria-label="Recorded measurements">{row.metrics.map((metric) => <li key={metric.id}>{metric.id}: <RecordedMetric metric={metric} /></li>)}</ul>
        : <p>No measurements are recorded.</p>}
      <h4 className="b">Limitations</h4>
      <ul>{row.limitations.map((text, index) => <li key={index}>{text}</li>)}</ul>
      <p className="sm mu">A stored result is not a review, a proof or a publication. Reviews are on the run record.</p>
    </section>
  );
}

function Compared({ first, second }: { first: ExperimentResult; second: ExperimentResult }) {
  const answer = compareHistory(first, second);
  if (!answer.ok) return <p role="status">No difference is shown. {answer.reason}</p>;
  return (
    <div className="tw" role="region" tabIndex={0} aria-label="Differences">
      <table className="tbl">
        <caption>Chosen attempt minus the opened one. Neither is marked as better.</caption>
        <thead><tr><th scope="col">Measurement</th><th scope="col">Opened</th><th scope="col">Chosen</th><th scope="col">Difference</th></tr></thead>
        <tbody>{answer.metrics.map((metric) => <tr key={metric.id}><th scope="row">{metric.id} ({metric.unit}{metric.denominator === null ? "" : `, n=${metric.denominator}`})</th>
          <td>{metric.first}</td><td>{metric.second}</td><td>{metric.difference}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
