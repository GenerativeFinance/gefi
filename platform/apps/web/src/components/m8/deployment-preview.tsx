"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { RELEASE, DEPLOYMENT_STATES, reviewOperation, simulatedOperation, storyMetrics, type DeploymentState, type Operation, type OperationReview } from "@/lib/m8/deployment-preview";
import { deploymentContextHref, jobExampleHref } from "@/lib/m8/operation-context";
import styles from "./deployment-preview.module.css";

type Receipt = NonNullable<ReturnType<typeof simulatedOperation>>;
export function DeploymentPreview({ initialState = "degraded" }: { initialState?: DeploymentState }) {
  const [state, setState] = useState<DeploymentState>(initialState);
  function selectState(next: DeploymentState) {
    setState(next);
    // Preserve the selected example for browser Back without resetting this mounted simulation history.
    window.history.replaceState(window.history.state, "", `/deployments?state=${next}`);
  }
  const [operation, setOperation] = useState<Operation>("pause");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [review, setReview] = useState<OperationReview | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error && !error.startsWith("Enter a reason")) errorMessage.current?.focus(); }, [error]);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const snapshot = DEPLOYMENT_STATES[state];
  const metrics = storyMetrics(state);
  useEffect(() => { if (review) reviewHeading.current?.focus(); }, [review]);
  useEffect(() => { if (receipt) receiptHeading.current?.focus(); }, [receipt]);
  function clearReview() { setReview(null); setError(""); setReceipt(null); }
  function inspect(event: FormEvent) {
    event.preventDefault(); setReceipt(null);
    const result = reviewOperation(state, operation, reason);
    setReview(result.ok ? result.review : null); setError(result.ok ? "" : result.message);
    if (!result.ok && /Enter a reason/.test(result.message)) reasonInput.current?.focus();
  }
  function recordSimulation() {
    if (!review) return;
    const next = simulatedOperation(review, state, receipts.length + 1);
    if (!next) { setError("The selected story or review changed. Inspect it again; no simulation was recorded."); setReview(null); return; }
    setReceipts([...receipts, next]); setReceipt(next); selectState(next.result); setReview(null);
  }
  return <div className={`col ${styles.view}`}>
    <section className="card col" aria-labelledby="dep-decision-heading">
      <div className="ch"><h2 id="dep-decision-heading" className="b">DEP-009 · paper-scoring decision</h2><span className="chip sim">Demo deployment — no live service</span></div>
      <label className={`sm ${styles.field}`}>Deployment state example<select className="btn" value={state} onChange={event => { selectState(event.target.value as DeploymentState); clearReview(); }}>
        {Object.entries(DEPLOYMENT_STATES).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
      </select></label>
      <dl className={styles.facts}><dt>Affected model run</dt><dd>MDL-0012 v0.5 · PRJ-011 · DEP-009. No financial run or output receipt is linked.</dd><dt>Can its result be used?</dt><dd>Financial use is unestablished. This is a paper-deployment story, not an approved cash result. A pause or rollback cannot authorize, change or export a financial result.</dd><dt>Current stage</dt><dd>{snapshot.stage}</dd><dt>Last event</dt><dd>{snapshot.event} · fixed story, no live timestamp</dd><dt>Next step · owner</dt><dd>{snapshot.next}</dd></dl>
      <p className={`sm mu ${styles.copy}`}>State selection opens independent examples. It does not change a running service. Marketplace entitlement, model release review and financial execution remain separate.</p>
    </section>

    <section className="card col" aria-labelledby="release-heading">
      <h2 id="release-heading" tabIndex={-1} className="b">Immutable release reference · MDL-0012 v0.5</h2>
      <p className={`sm ${styles.copy}`}>Review: approved with conditions (fixture). Artifact validation: not established. Deployment: {snapshot.stage}. These are separate dimensions; the review label does not establish operational permission.</p>
      <details><summary>Artifact, evidence, access, runtime and intended-use constraints</summary>
        <dl className={`${styles.facts} sm`}><dt>Project · deployment</dt><dd>{RELEASE.project} · {RELEASE.deployment} · Paper only</dd><dt>Artifact digest</dt><dd>Unavailable. The original abbreviated 7d1a…3c is not a usable immutable digest.</dd><dt>Intended use</dt><dd>{RELEASE.intendedUse}</dd><dt>Inputs · outputs</dt><dd>{RELEASE.policy}. Per-row predictions are not present in this page.</dd><dt>Evaluation · review</dt><dd>{RELEASE.evaluation}; {RELEASE.review}</dd><dt>Evidence</dt><dd>No digest-bound acceptance record. Classifier-training verification is not integrated; numeric proof examples do not cover this release.</dd><dt>Current access · licence</dt><dd>Unknown. The original story&apos;s licences are not current-use authorization. Server-bound grants, dates and permitted use are required.</dd><dt>Runtime · location</dt><dd>No endpoint or runtime configured here. Original eu-central region is simulated, not residency evidence. No credentials are displayed.</dd><dt>Cost · resource budget</dt><dd>Original story: 200 USD/month budget, no measured billing record or enforceable ceiling. CPU, memory and actual cost are unknown.</dd><dt>Consumers</dt><dd>{RELEASE.consumers.join("; ")} (fictional). No marketplace subscription is attached in the story.</dd></dl>
      </details>
      <p className="sm">A DEP-009-bound review or evidence link is unavailable because the complete artifact digest and service linkage are missing. The scoped destinations below preserve this example and explain the missing bindings; they cannot approve or attest it.</p>
      <nav className="row" aria-label="Release reference destinations"><Link className="btn s" href="/models?source=demo&q=MDL-0012">Inspect MDL-0012 v0.5</Link><Link className="btn s" href={deploymentContextHref("reviews", state)}>Review DEP-009 prerequisites</Link><Link className="btn s" href={deploymentContextHref("evidence", state)}>Inspect DEP-009 evidence</Link></nav>
    </section>

    <section className="card col" id="h-slo" aria-labelledby="dep-monitoring-heading">
      <h2 id="dep-monitoring-heading" className="b">Incident and monitoring scope</h2>
      <p className="sm">DEP-009 · Paper · original M8 simulated 24-hour window; start/end timestamps not recorded. No live traffic, service availability or measured financial value.</p>
      {metrics ? <div className="tw" role="region" tabIndex={0} aria-label="Deployment example metrics"><table className={`tbl sm ${styles.table}`}><caption>Fixed illustration, not current telemetry; each value keeps its source and unit</caption><thead><tr><th scope="col">Metric</th><th scope="col">Value · denominator</th><th scope="col">Limit · interpretation</th></tr></thead><tbody>
        <tr><th scope="row">Input freshness</th><td>{metrics.freshnessHours === null ? "Unknown in this story" : `${metrics.freshnessHours} hours · DS-0108`}</td><td>Story limit 24 hours{metrics.breachHours === null ? "" : `; exceeded by ${metrics.breachHours} hours`}</td></tr>
        <tr><th scope="row">Request errors</th><td>{metrics.errors} / {metrics.requests} requests · {metrics.errorPercent}</td><td>Story limit 1%; a transport statistic, not model quality</td></tr>
        <tr><th scope="row">Latency p50 / p95</th><td>{metrics.latencyP50Ms} / {metrics.latencyP95Ms} ms · original fixture</td><td>Story p95 limit 250 ms; raw request timings unavailable, quantiles not independently recomputed</td></tr>
        <tr><th scope="row">Availability · drift</th><td>Unknown · denominator/distribution unavailable</td><td>No uptime or predictive-quality score inferred</td></tr>
        <tr><th scope="row">Delayed-label quality</th><td>Unknown · no matured labels evaluated here</td><td>Not replaced by uptime or request success</td></tr>
      </tbody></table></div> : <p role="status" className="sm">Telemetry withheld for {snapshot.label.toLowerCase()}. No current values or healthy status are inferred from a stale, failed or inactive story.</p>}
      <details><summary>INC-0012 · investigate the original freshness story</summary><p className="xs mu">Original story clock times; timezone and full dates were not recorded.</p><ol className="col sm"><li>07:48: freshness issue identified for DS-0108.</li><li>08:05: expired connector credential proposed as cause; not a live diagnosis.</li><li>08:20: 1104 scores described as affected in the original story; no records inspected here.</li><li>09:10: custodian notification described; no message sent.</li></ol><p className="sm">A runtime operator would check current data rights, timestamps and consumers before acknowledgement. Refreshing this UI does not fix a connector.</p><Link className="btn s" href="/data?dataset=DS-0108%405">Inspect DS-0108 v5 metadata separately</Link></details>
    </section>

    <section className="card col" aria-labelledby="dep-operation-heading">
      <h2 id="dep-operation-heading" className="b">Review a proposed operational effect</h2>
      <form className="col" onSubmit={inspect}>
        <label className={`sm ${styles.field}`}>Proposed operation<select className="btn" value={operation} onChange={event => { setOperation(event.target.value as Operation); clearReview(); }}><option value="pause">Pause new work</option><option value="rollback">Rollback to an earlier artifact</option><option value="retire">Retire deployment</option></select></label>
        <label className={`sm ${styles.field}`}>Review reason<textarea ref={reasonInput} rows={3} value={reason} aria-invalid={error.startsWith("Enter a reason")} aria-describedby={error ? "dep-operation-error" : undefined} onChange={event => { setReason(event.target.value); clearReview(); }}/></label>
        <button className="btn" type="submit">Inspect proposed effect</button>
      </form>
      {error && <p ref={errorMessage} tabIndex={-1} role="alert" id="dep-operation-error">{error}</p>}
      {operation === "rollback" && <div className="sm"><p>No eligible rollback target:</p><ul>{RELEASE.rollbackTargets.map(target => <li key={target.version}>MDL-0012 v{target.version}: {target.reason}. Digest unavailable.</li>)}</ul><p>No target is auto-selected and the current artifact remains unaltered.</p></div>}
      {review && <section className="col" aria-labelledby="dep-impact-heading"><h3 id="dep-impact-heading" ref={reviewHeading} tabIndex={-1} className="b">Unsubmitted {review.operation} impact review</h3><dl className={`${styles.facts} sm`}><dt>Scope</dt><dd>{review.project} / {review.deployment} / {review.model} v{review.version} · {review.state}</dd><dt>Intent</dt><dd>{review.operation === "pause" ? "Stop admission of new paper scores for the two story consumers" : "Remove this deployment from future story use; retain its history"}</dd><dt>Reason</dt><dd>{review.reason}</dd><dt>Jobs · consumers</dt><dd>No in-flight job is stopped or acknowledged here. A real worker must acknowledge cancellation; these two consumers would require explicit notice and handling.</dd><dt>Financial effects</dt><dd>No open orders or positions closed, no funds moved, no result approval revoked or granted. Subscription/billing changes require their own contract.</dd><dt>Resume · recovery</dt><dd>{review.operation === "pause" ? "A real resume requires fresh data, current rights and runtime acknowledgement; no resume service is offered" : "Retirement has no resume in this example; a new release would need independent review"}</dd><dt>Authorization</dt><dd>Not checked · service operation unavailable</dd><dt>Acknowledgement</dt><dd>Not sent · no service response or durable receipt</dd></dl><button className="btn" type="button" disabled={receipts.length >= 50} onClick={recordSimulation}>Record simulation only</button><p className="xs mu">Changes only this page&apos;s teaching state. This is not a release approval or a live operational request.</p></section>}
      <button className="btn" type="button" disabled>Apply operation · unavailable</button>
      {receipt && <section className="col" aria-labelledby="dep-receipt-heading"><h3 id="dep-receipt-heading" ref={receiptHeading} tabIndex={-1} className="b">Simulation recorded · no service action</h3><p className="sm">{receipt.id} · {receipt.review.deployment} · {receipt.review.model} v{receipt.review.version} · {receipt.review.operation} → {receipt.result}</p><p className="sm">Authorization: not_checked · service acknowledgement: not_sent. Existing job leases and financial outputs were not changed.</p></section>}
      {receipts.length > 0 && <details><summary>Local simulation history · {receipts.length}</summary><p className="xs mu">Read-only snapshots for this mounted page; navigation/reload clears them. No durable operational audit record.</p><ol className="col sm">{receipts.map(row => <li key={row.id}>{row.id}: {row.review.project}/{row.review.deployment} · {row.review.state} → {row.result} · reason:{row.review.reason} · authorization:{row.authorization}, acknowledgement:{row.serviceAcknowledgement}</li>)}</ol></details>}
    </section>
    <p className="sm">The job snapshots are separate examples, not jobs proven to belong to DEP-009. Their original attempt, lease and worker-cancellation semantics are preserved.</p>
    <nav className="row" aria-label="Related job examples"><Link className="btn" href={jobExampleHref("retry-running", state)}>Inspect recovered job sample</Link><Link className="btn" href={jobExampleHref("cancel-requested", state)}>Inspect pending cancellation sample</Link></nav>
  </div>;
}
