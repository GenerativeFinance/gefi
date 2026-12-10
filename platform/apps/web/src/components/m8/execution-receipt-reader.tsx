"use client";

import { useEffect, useRef, useState } from "react";
import { checkExecutionEvidence, executionSources, selectExecutionRecord, exactRatio, type ExecutionEvidence } from "@/lib/m8/execution-receipt";
import styles from "./execution-receipt.module.css";

type SourceCase = "retained" | "missing" | "mismatch";
const firstId = "paper-transfer-fixed-policy-v1/deep-flat/linear-impact/learned";

export function ExecutionReceiptReader() {
  const [sourceCase, setSourceCase] = useState<SourceCase>("retained");
  const [evidence, setEvidence] = useState<ExecutionEvidence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState(firstId);
  const focusAfterRecovery = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let current = true;
    const source = sourceCase === "missing" ? { ...executionSources, report: null } : sourceCase === "mismatch" ?
      { ...executionSources, report: { ...executionSources.report, policy: { ...executionSources.report.policy, version: "different-policy" } } } : executionSources;
    checkExecutionEvidence(source).then(result => { if (current) setEvidence(result); }).catch(reason => {
      if (current) setError(reason instanceof Error ? reason.message : "Evidence is unavailable.");
    });
    return () => { current = false; };
  }, [sourceCase]);
  useEffect(() => {
    if (evidence && focusAfterRecovery.current) { heading.current?.focus(); focusAfterRecovery.current = false; }
  }, [evidence]);
  function inspect(value: SourceCase, recover = false) {
    if (value === sourceCase) return;
    if (recover) setSelectedId(firstId);
    setEvidence(null); setError(null); focusAfterRecovery.current = recover; setSourceCase(value);
  }
  const selection = evidence ? selectExecutionRecord(evidence, selectedId) : null;
  const record = selection?.status === "available" ? selection.record : null;
  return <div className={styles.reader}>
    <section className="card col" aria-label="Execution evidence source">
      <h2>Inspect the retained paper result</h2>
      <p>Public synthetic evidence from #810 and the frozen #755 policy export. Read-only inspection; no trading, training or authorized model run occurs here.</p>
      <label htmlFor="execution-source">Source inspection</label>
      <select id="execution-source" value={sourceCase} onChange={event => inspect(event.target.value as SourceCase)}>
        <option value="retained">Pinned retained artifacts</option>
        <option value="missing">Missing report · recovery fixture</option>
        <option value="mismatch">Mismatched policy · recovery fixture</option>
      </select>
      {error ? <><p role="alert">{error}</p><button type="button" className="btn p" onClick={() => inspect("retained", true)}>Restore retained sources</button></> :
        !evidence ? <p role="status">Checking the retained source identities…</p> :
        <p role="status">Retained source identities match. Synthetic comparison: {evidence.comparisonStatus}. Empirical GF-M73: {evidence.empiricalStatus}. Uncertainty: unmeasured synthetic design.</p>}
    </section>
    {evidence && <>
      <section className="card col" aria-label="Choose execution record">
        <label htmlFor="execution-record">Paper record</label>
        <select id="execution-record" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
          {evidence.records.map(item => <option key={item.id} value={item.id}>{item.scenario} · {item.simulator}</option>)}
          <option value="not-retained">Missing record · selection fixture</option>
        </select>
        {selection?.status === "unavailable" && <p role="status">{selection.reason}</p>}
      </section>
      {record && <section className="card col" aria-label="Selected paper execution">
        <h2 ref={heading} tabIndex={-1}>Selected paper execution</h2>
        <p role="status">{record.scenario} · {record.simulator} · {record.status.replaceAll("_", " ")}</p>
        <p>{record.reason}</p>
        <dl className="kvs">
          <dt>Requested parent quantity</dt><dd>{record.requestedQuantity} shares</dd>
          <dt>Executed quantity</dt><dd>{record.executedQuantity} shares</dd>
          <dt>Unfilled remainder</dt><dd>{record.unfilledQuantity} shares{record.unfilledQuantity > 0 ? " · remains open" : " · no parent remainder"}</dd>
          <dt>Planned time horizon</dt><dd>{record.plannedHorizonBuckets} buckets × {record.bucketDurationMs} ms = {record.horizonMs} ms</dd>
          <dt>Observed buckets</dt><dd>{record.observedBuckets} of {record.plannedHorizonBuckets}</dd>
          <dt>Policy version</dt><dd>{record.policyVersion}</dd>
          <dt>Policy role</dt><dd>{record.policyLabel} · seed {record.policySeed}</dd>
          <dt>Currency and precision</dt><dd>{record.currency} · {record.minorDigits} minor digits</dd>
          <dt>Execution shortfall</dt><dd>{record.shortfallMinor ? `${exactRatio(record.shortfallMinor)} ${record.currency} minor units` : "Unavailable · no cost result retained"}</dd>
          <dt>Penalized cost</dt><dd>{record.penalizedCostBps ? `${exactRatio(record.penalizedCostBps)} bps of full parent arrival notional` : "Unavailable · no cost result retained"}</dd>
        </dl>
        <p>Requested parent shares equal executed shares plus the unfilled remainder. Child proposals can repeat an unacknowledged request; their sum is not a new parent quantity.</p>
        <div className="tw" tabIndex={0} role="region" aria-label="Selected execution trajectory"><table className="tbl sm">
          <caption>Recorded trajectory · elapsed time is relative to the declared bucket clock</caption>
          <thead><tr><th scope="col">Bucket</th><th scope="col">Elapsed ms</th><th scope="col">Proposed shares</th><th scope="col">Executed shares</th></tr></thead>
          <tbody>{record.trajectory.map(step => <tr key={step.bucket}><th scope="row">{step.bucket}</th><td>{step.elapsedMs}</td><td>{step.proposedShares ?? "Unavailable"}</td><td>{step.executedShares}</td></tr>)}</tbody>
        </table></div>
        <section aria-label="Selected record benchmark"><h3>Benchmark for this record</h3>
          {record.benchmark ? <p>{record.benchmark.label}: {record.benchmark.executedQuantity} executed shares, {record.benchmark.unfilledQuantity} unfilled shares; {exactRatio(record.benchmark.penalizedCostBps)} penalized bps. Original recorded cost; no new comparison or optimization.</p> :
            <p>No benchmark result retained. No zero cost, completion, savings or relative ranking is inferred.</p>}
        </section>
        <details><summary>Record identity, source and limits</summary>
          <dl className="kvs"><dt>Selected result key</dt><dd><code>{record.id}</code></dd><dt>Study attempt</dt><dd>{record.attemptId}</dd>
            <dt>Evidence scope</dt><dd>{record.scope}</dd><dt>Policy source revision</dt><dd><code>{record.policySourceSha}</code></dd>
            <dt>Worked export SHA-256</dt><dd><code>{record.policyWorkedSha256}</code></dd></dl>
          <p>{evidence.clockSource}. Absolute start and end timestamps are unavailable. No exchange calendar or live time horizon is inferred.</p>
          <p>Shared admission: not_admitted. These native artifacts contain no authorized project manifest, shared attempt lineage or output receipt. Existing shared admission and authorization remain required.</p>
          <p>The interrupted record is an independent synthetic reader fixture, not a producer attempt or benchmark evaluation.</p>
          <ul>{evidence.limitations.map(item => <li key={item}>{item}</li>)}</ul>
          <h3>Original artifact byte checksums</h3>
          <ul>{evidence.sources.map(source => <li key={source.path}><code>{source.path}</code><br /><code>{source.sha256}</code></li>)}</ul>
        </details>
      </section>}
    </>}
  </div>;
}
