"use client";
import { useState } from "react";
import { formatMinor } from "@/lib/m8/report-format";
import {
  evaluationLedger, evidenceEdges, findingCounts, receiveDelayedLabel, recordFinding, reviewQueue, reviewSource,
  reviewWindow, startReview, statusOf, type Alert, type ReviewResult, type ReviewState,
} from "@/lib/m8/fraud-alert-review";

const FINDING_LABEL = { awaiting_review: "Awaiting review", confirmed_fraud: "Confirmed fraud", not_fraud: "Not fraud", inconclusive: "Inconclusive" } as const;
const LABEL_TEXT = { fraud: "Fraud (admitted before evaluation end)", legit: "Legitimate (admitted before evaluation end)", unlabelled: "No admitted adjudication" } as const;
const sourcePath = `https://github.com/GenerativeFinance/gefi/blob/${reviewSource.revision}/platform/evaluation/GFM10-DEVELOPMENT-TRACE.md`;

function UtcTime({ value }: { value: string }) {
  return <time dateTime={value}>{value.replace("T", " ").replace("Z", " UTC")}</time>;
}

export function FraudAlertReview() {
  const [state, setState] = useState<ReviewState>(startReview);
  const [notice, setNotice] = useState<{ id: string; message: string } | null>(null);
  const apply = (id: string, result: ReviewResult) => {
    setState(result.state);
    setNotice(result.ok ? null : { id, message: result.message });
  };
  const ledger = evaluationLedger();
  const counts = findingCounts(state);
  return (
    <section className="card col" aria-labelledby="fraud-alert-review-heading">
      <h2 id="fraud-alert-review-heading">Investigator alert review</h2>
      <p>Synthetic development trace (case <code>late-label-at-evaluation-end</code>). Rule points are uncalibrated and nothing here escalates, blocks or labels a payment.</p>
      <dl className="kvs">
        <dt>Evidence cutoff</dt><dd>Edges before <UtcTime value={reviewWindow.splitAt} /></dd>
        <dt>Evaluation end</dt><dd>Adjudications admitted strictly before <UtcTime value={reviewWindow.evaluationEnd} /></dd>
        <dt>Review budget</dt><dd>{reviewWindow.budget} alerts</dd>
      </dl>
      <ol className="col">
        {reviewQueue.map((alert) => (
          <AlertCard key={alert.transactionId} alert={alert} state={state} apply={apply}
            notice={notice?.id === alert.transactionId ? notice.message : null} />
        ))}
      </ol>
      <section className="col" aria-labelledby="fraud-review-ledger-heading">
        <h3 id="fraud-review-ledger-heading">Evaluation ledger</h3>
        <p>Counted from adjudications admitted before evaluation end only. Investigator findings and later adjudications do not change it.</p>
        <dl className="kvs">
          <dt>Reviewed alerts</dt><dd>{ledger.effectiveAlerts}</dd>
          <dt>True positives</dt><dd>{ledger.truePositives}</dd>
          <dt>False-positive reviews</dt><dd>{ledger.falsePositiveReviewVolume}</dd>
          <dt>Unlabelled reviews</dt><dd>{ledger.alertedUnlabelled}</dd>
        </dl>
        <p>Investigator findings: {counts.confirmed_fraud} confirmed fraud · {counts.not_fraud} not fraud · {counts.inconclusive} inconclusive · {counts.awaiting_review} awaiting review</p>
      </section>
      <dl className="kvs">
        <dt>Trace version</dt><dd><code>{reviewSource.modelVersion}</code> · <code>{reviewSource.profile}</code></dd>
        <dt>Retained result</dt><dd><code>{reviewSource.resultSha256.slice(0, 12)}</code> · source <code>{reviewSource.revision.slice(0, 12)}</code></dd>
      </dl>
      <a href={sourcePath}>Read the pinned GF-M10 development trace and limitations</a>
    </section>
  );
}

function AlertCard({ alert, state, apply, notice }: {
  alert: Alert; state: ReviewState; notice: string | null;
  apply: (id: string, result: ReviewResult) => void;
}) {
  const id = alert.transactionId;
  const status = statusOf(state, alert);
  const edges = evidenceEdges(alert);
  const headingId = `fraud-alert-${id}`;
  return (
    <li>
      <section className="col" aria-labelledby={headingId}>
        <h3 id={headingId}>Alert {alert.rank}: {id}</h3>
        <dl className="kvs">
          <dt>Rule points</dt><dd>{alert.ruleScore} (uncalibrated)</dd>
          <dt>Amount</dt><dd>{formatMinor(alert.amountMinor, reviewWindow.minorDigits, reviewWindow.currency)}</dd>
          <dt>Payer history</dt><dd>{alert.payerHistory}</dd>
          <dt>Adjudication</dt><dd>{LABEL_TEXT[status.label]}</dd>
          <dt>Finding</dt><dd data-finding={status.finding}>{FINDING_LABEL[status.finding]}</dd>
        </dl>
        {alert.reasons.length ? (
          <ul aria-label={`Evidence for ${id}`}>
            {alert.reasons.map((reason) => (
              <li key={reason.reasonCode}><code>{reason.reasonCode}</code>: {reason.supportingEdgeIds.join(", ")} · {reason.note}</li>
            ))}
          </ul>
        ) : <p>No admitted evidence edges. The payer had no history before the cutoff, so its score is a default, not an observation.</p>}
        {status.lateLabel && (
          <p>Delayed adjudication received: <strong>{status.lateLabel.label}</strong> at <UtcTime value={status.lateLabel.labelledAt} />. It arrived at or after evaluation end, so it is not counted and does not change the finding.</p>
        )}
        <div className="row">
          <button type="button" onClick={() => apply(id, recordFinding(state, id, "confirmed_fraud", edges))}>Confirm fraud citing evidence</button>
          <button type="button" onClick={() => apply(id, recordFinding(state, id, "not_fraud", edges))}>Record not fraud citing evidence</button>
          <button type="button" onClick={() => apply(id, recordFinding(state, id, "insufficient_evidence"))}>Insufficient evidence</button>
          {alert.delayedLabel && !status.lateLabel && (
            <button type="button" onClick={() => apply(id, receiveDelayedLabel(state, id))}>Receive delayed adjudication</button>
          )}
        </div>
        {notice && <p role="alert">{notice}</p>}
      </section>
    </li>
  );
}
