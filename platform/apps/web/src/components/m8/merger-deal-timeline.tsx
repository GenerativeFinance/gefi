"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { exactReading, mergerAsOf, mergerSource, type MergerRead } from "@/lib/m8/merger-timeline";

export function MergerDealTimeline({ read }: { read: MergerRead }) {
  const archive = read.state === "available" ? read.archive : null;
  const [caseId, setCaseId] = useState(archive?.deals[0].id ?? "");
  const [asOf, setAsOf] = useState(archive?.deals[0].cutoff ?? "");
  const [display, setDisplay] = useState({ caseId, asOf, revision: 0 });
  const focus = useRef<HTMLHeadingElement>(null);
  const view = archive ? mergerAsOf(archive, display.caseId, display.asOf) : null;
  useEffect(() => { if (display.revision > 0) focus.current?.focus(); }, [display]);
  function submit(event: FormEvent) {
    event.preventDefault();
    setDisplay({ caseId, asOf, revision: display.revision + 1 });
  }
  const selected = archive?.deals.find((d) => d.id === display.caseId);
  const dirty = display.caseId !== caseId || display.asOf !== asOf;
  return (
    <section id="merger-timeline" className="card col" aria-labelledby="merger-heading" style={{ gap: 16, minWidth: 0 }}>
      <header>
        <div className="xs muted">GF-M61 · public synthetic archive · no project result</div>
        <h2 id="merger-heading">Deal timeline: what was public?</h2>
        <p>Inspect the seven invented cases retained in #823. Publication dates determine visibility, inclusive of that day;
          effective dates describe the terms or event. No signal, calibration or outcome score is recalculated here.</p>
      </header>
      {!archive ? <p role="status">Timeline unavailable. {read.state === "unavailable" ? read.reason : ""} Reload to retry the shipped archive.</p> : <>
        <form onSubmit={submit} className="col" style={{ gap: 12 }} aria-label="As-of deal timeline">
          <label>Synthetic case <select value={caseId} onChange={(event) => setCaseId(event.target.value)}>
            {archive.deals.map((d) => <option key={d.id} value={d.id}>Case {d.caseNumber}</option>)}
          </select></label>
          <label>As-of publication date <input type="text" inputMode="text" placeholder="YYYY-MM-DD" value={asOf}
            onChange={(event) => setAsOf(event.target.value)} aria-describedby="merger-date-help" /></label>
          <p id="merger-date-help" className="xs muted">Use YYYY-MM-DD. Dates and case labels belong to a synthetic scenario, including future calendar dates.</p>
          <button type="submit" className="btn">View timeline</button>
          {dirty && <p role="status" className="xs">Selection changed. Choose View timeline to update the displayed case and date.</p>}
        </form>
        {view?.state === "unavailable" ? <div role="alert"><h3 tabIndex={-1} ref={focus}>Timeline unavailable</h3><p>{view.reason} Correct the date or case and choose View timeline.</p></div> : view?.state === "available" && <div className="col" style={{ gap: 12 }} aria-label="Displayed deal timeline">
          <h3 tabIndex={-1} ref={focus}>Case {selected?.caseNumber} · public as of {view.asOf}</h3>
          <dl className="kvs">
            <dt>Public lifecycle</dt><dd>{view.lifecycle.replaceAll("_", " ")}</dd>
            <dt>Effective terms</dt><dd>{view.activeTerms ? `${view.activeTerms.id}: ${view.activeTerms.cashPerShare} USD cash + ${view.activeTerms.exchangeRatio} acquirer shares per target share` : "Unavailable · no published, effective terms"}</dd>
            <dt>Expected close / outside date</dt><dd>{view.schedule ? `${view.schedule.expectedCloseDate} / ${view.schedule.outsideDate}` : "Unavailable · no published schedule"}</dd>
            <dt>Settlement consideration</dt><dd>{view.terminal ? `${view.terminal.settledValuePerShare} USD per target share · evaluation-only recorded settlement` : "Unresolved · no public settlement value at this date; not zero"}</dd>
          </dl>
          {view.events.length === 0 ? <p>No announcement was public by this date. Later terms and outcome values are excluded.</p> : <ol className="col" style={{ gap: 12, paddingInlineStart: 24 }}>
            {view.events.map((event) => <li key={event.id} style={{ overflowWrap: "anywhere" }}>
              <strong>{event.title}</strong> · first published <time>{event.publishedDate}</time>
              {event.effectiveDate && <> · effective / observed <time>{event.effectiveDate}</time></>}
              <p>{event.detail}</p>
              <a href={mergerSource(archive, "protocol")}>Frozen scenario source</a> · JSON pointer <code>{event.sourcePointer}</code>
            </li>)}
          </ol>}
          <details>
            <summary>Original retained signal and identity</summary>
            {view.result ? <div className="col" style={{ gap: 8, overflowWrap: "anywhere" }}>
              <p>Historical signal at {view.result.cutoff}; terms {view.result.activeTermsId}; quote {view.result.quoteDate}. It stays unchanged when you view later publications.</p>
              {view.retainedTermsChanged && <p role="status">Later terms are now public. This retained signal still uses {view.result.activeTermsId}; no updated valuation has been run.</p>}
              <p>Conditional consideration {exactReading(view.result.consideration)} USD per target share; gross spread {exactReading(view.result.spread)} USD per target share.
                Scenario close net {exactReading(view.result.closeNet)} and failure net {exactReading(view.result.failureNet)} USD per target share.
                These are the recorded quote-based scenarios, not settlement proceeds or executable returns.</p>
              <p>Fixed scenario cost {archive.scenarioAssumptions.fixedCostPerShare} USD per target share; discount factor {archive.scenarioAssumptions.discountFactor}. No financing, borrow or market impact measured.</p>
              <dl className="kvs"><dt>Producer</dt><dd>{view.result.modelVersion}</dd><dt>Original signal SHA-256</dt><dd><code>{view.result.signalSha256}</code></dd>
                <dt>Configuration SHA-256</dt><dd><code>{view.result.configurationSha256}</code></dd>
                <dt>Source qualification</dt><dd>Caller-declared; not registry verified</dd></dl>
              <a href={mergerSource(archive, "report")}>Original result</a><code>{view.result.sourcePointer}</code>
            </div> : <p>Retained signal unavailable: {view.resultState.replaceAll("_", " ")}. No value has been substituted.</p>}
          </details>
        </div>}
        <details style={{ overflowWrap: "anywhere" }}>
          <summary>Archived evaluation through {archive.labelCutoff} · contains later outcomes</summary>
          <p>This separate historical section is not an as-of signal. Retrospective deal IDs may name later outcomes.</p>
          <p>Seven scenario cases; six original signals; five scored outcomes; two retained unscored cases. The registered synthetic check passed. Full empirical experiment: not_run.</p>
          <p>Mean Brier error on those same five outcomes: supplied forecasts {exactReading(archive.brier.suppliedForecastBrier.exact)};
            past-public-label baseline {exactReading(archive.brier.walkForwardBrier.exact)}; fixed 0.50 baseline {exactReading(archive.brier.fixedBaselineBrier.exact)}. No calibration or superiority claim.</p>
          <ul>{archive.deals.map((d) => <li key={d.id}>Case {d.caseNumber} · archive ID <code>{d.id}</code>: {d.unscoredReason ? `unscored · ${d.unscoredReason}` : "scored in the frozen five-case population"}</li>)}</ul>
          <p>{archive.unmeasured.join("; ")} remain unmeasured. No authorized execution or live trading is offered.</p>
          <p>Study {archive.studyId}; attempt {archive.attemptId}; registration <code>{archive.registrationCommit}</code>; producer {archive.producer.version}.</p>
          {(["protocol", "report"] as const).map((kind) => <p key={kind}><a href={mergerSource(archive, kind)}>Pinned {kind}</a> · SHA-256 <code>{archive.sources[kind].sha256}</code></p>)}
          <p>Source revision <code>{archive.sourceRevision}</code>. These are invented publication records, not authenticated filings or a durable project timeline.</p>
        </details>
      </>}
    </section>
  );
}
