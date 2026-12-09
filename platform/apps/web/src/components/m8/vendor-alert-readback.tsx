import fixture from "@/lib/m8/vendor-alert-fixture.json";

const source = `https://github.com/GenerativeFinance/gefi/blob/${fixture.source.revision}/platform/evaluation/results/gfm09-reviewer-case/`;
const ratio = ({ numerator, denominator }: { numerator: string; denominator: string }) => `${numerator}/${denominator}`;
const reasonLabels: Record<string, string> = {
  score_delta_at_or_above_threshold: "Score change meets the material-change threshold",
  rule_version_changed: "The rule version changed since the published assessment",
};

export function VendorAlertReadback() {
  const { policyRevision: revision } = fixture;
  return (
    <section className="card col" aria-labelledby="vendor-alert-heading">
      <h2 id="vendor-alert-heading">Vendor alert history · synthetic example</h2>
      <p>Read-only fixture for <code>{fixture.vendorId}</code>. Reviewer disposition is unrecorded.</p>
      <p>
        On <time dateTime={revision.effectiveOn}>{revision.effectiveOn}</time> the example revises the risk-review threshold
        from {revision.previousThreshold} ({revision.from}) to {revision.reviewThreshold} ({revision.to}).
        The original observation would fall below the revised threshold. Its open alert retains the original rule.
      </p>
      {fixture.alerts.map((alert, index) => (
        <article className="card col" key={alert.caseId} aria-labelledby={`vendor-alert-${alert.caseId}`}>
          <h3 id={`vendor-alert-${alert.caseId}`}>{index === 0 ? "Original alert" : "Later alert"} · {alert.caseId}</h3>
          <dl className="kvs">
            <dt>Assessment date</dt><dd><time dateTime={alert.asOf}>{alert.asOf}</time></dd>
            <dt>Alert status</dt><dd>{alert.status === "open" ? "Open · review required" : alert.status}</dd>
            <dt>Recorded policy</dt><dd><code>{alert.ruleVersion}</code> · risk-review threshold {alert.reviewThreshold}</dd>
            <dt>Proposed score</dt><dd>{ratio(alert.proposedScore)}</dd>
            <dt>Published score</dt><dd>{ratio(alert.publishedScore)} · held pending review</dd>
          </dl>
          <ul className="sm">{alert.reasons.map((reason) => <li key={reason}>{reasonLabels[reason] ?? reason}</li>)}</ul>
          <details>
            <summary>Evidence and recorded identity</summary>
            <ul className="col" aria-label={`Sources for ${alert.caseId}`}>
              {alert.evidence.map((item) => (
                <li key={item.recordId} className="sm">
                  <b>{item.recordId}</b> · {item.use}
                  <div>{item.sourceId} · <code>{item.sourceVersion}</code></div>
                  <div>Observed <time dateTime={item.observedOn}>{item.observedOn}</time> · available <time dateTime={item.availableOn}>{item.availableOn}</time></div>
                </li>
              ))}
            </ul>
            <dl className="kvs xs" style={{ overflowWrap: "anywhere" }}>
              <dt>Policy SHA-256</dt><dd><code>{alert.policySha256}</code></dd>
              <dt>Assessment SHA-256</dt><dd><code>{alert.assessmentSha256}</code></dd>
            </dl>
          </details>
        </article>
      ))}
      <p className="sm">The reviewer study remains {fixture.source.studyStatus}. The earlier incident replay remains {fixture.source.originalIncidentStudy.status}.</p>
      <div className="row">
        <a href={source + "attempt-1.json"}>Read the original reviewer attempt</a>
        <a href={source + "authorized-readback.json"}>Read the reference receipt</a>
      </div>
    </section>
  );
}
