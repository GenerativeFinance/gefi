import type { JobStage, JobState } from "@gefi/schemas/domain/jobs";
import { StatePanel } from "./state-panel";
import {
  ceilingStatus,
  jobSummary,
  readableBytes,
  readableCostMicros,
  readableSeconds,
} from "@/lib/m8/job-readable";

const stageLabel: Record<JobStage, string> = {
  queued: "Queued",
  preparing: "Preparing",
  training: "Training",
  proving: "Proving",
  verifying: "Verifying",
  evaluating: "Evaluating",
  publishing: "Publishing",
  completed: "Completed",
  failed: "Failed",
  cancel_requested: "Cancellation requested",
  canceled: "Canceled",
};

function eventReason(event: JobState["events"][number]) {
  switch (event.reason) {
    case "lease_expired":
      if (event.stage === "queued")
        return "Expired lease recovered. Another attempt was queued.";
      return event.stage === "canceled"
        ? "Expired lease recovered. The supervisor confirmed the requested stop."
        : "Expired lease recovered after the worker stopped.";
    case "dispatch_redriven":
      return "Sent again by an authorised person after the dispatch deadline passed";
    case "lease_renewed":
      return "Lease renewed by the worker's heartbeat";
    case "resource_limit_exceeded":
      return "Resource limit exceeded";
    case "wall_limit_exceeded":
      return "Wall-clock limit exceeded";
    case "measurements_recorded":
      return "Measurements recorded";
    default:
      return event.reason ?? "—";
  }
}

export function JobHistory({ job }: { job: JobState }) {
  const { spec, measurements, events, stage } = job;
  const last = events.at(-1);
  const summary = jobSummary(job);
  const stoppedOnLimit =
    last?.reason === "resource_limit_exceeded" && job.leaseUntil !== null;
  const rows = [
    ["CPU time", readableSeconds(measurements.cpuSeconds), readableSeconds(spec.ceilings.cpuSeconds), ceilingStatus(measurements.cpuSeconds, spec.ceilings.cpuSeconds, "s")],
    ["Peak memory", readableBytes(measurements.peakMemoryBytes), readableBytes(spec.ceilings.memoryBytes), ceilingStatus(measurements.peakMemoryBytes, spec.ceilings.memoryBytes, "bytes")],
    ["Artifact size", readableBytes(measurements.artifactBytes), readableBytes(spec.ceilings.artifactBytes), ceilingStatus(measurements.artifactBytes, spec.ceilings.artifactBytes, "bytes")],
    ["Cost", readableCostMicros(measurements.costMicros), readableCostMicros(spec.ceilings.spendingMicros), ceilingStatus(measurements.costMicros, spec.ceilings.spendingMicros, "micro-units")],
    ["Wall time", "Not measured", readableSeconds(spec.ceilings.wallSeconds), "Not measured"],
  ] as const;
  const raw = [
    ["cpuSeconds", measurements.cpuSeconds, spec.ceilings.cpuSeconds],
    ["peakMemoryBytes / memoryBytes", measurements.peakMemoryBytes, spec.ceilings.memoryBytes],
    ["artifactBytes", measurements.artifactBytes, spec.ceilings.artifactBytes],
    ["costMicros / spendingMicros", measurements.costMicros, spec.ceilings.spendingMicros],
    ["wallSeconds", null, spec.ceilings.wallSeconds],
  ] as const;
  return (
    <section className="card col" aria-label="Job snapshot">
      <p>
        <span className="chip wa" data-testid="job-sample-label">
          Sample snapshot — not a live job
        </span>
      </p>
      <h2 id="job-summary-heading" tabIndex={-1}>{stageLabel[stage]}</h2>
      <dl className="kvs" data-testid="job-summary">
        <dt>Affected model run</dt>
        <dd>
          <code>{spec.runId}</code>
        </dd>
        <dt>Last recorded event</dt>
        <dd>
          {last ? (
            <>
              {stageLabel[last.stage]}
              {last.reason ? ` — ${eventReason(last)}` : ""} at{" "}
              <time dateTime={last.at}>{last.at}</time> (attempt {last.attempt})
            </>
          ) : (
            "None recorded"
          )}
        </dd>
        <dt>Can the financial result be used?</dt>
        <dd>{summary.result}</dd>
        <dt>Next step</dt>
        <dd>{summary.nextStep}</dd>
        <dt>Who acts</dt>
        <dd>{summary.actor}</dd>
      </dl>
      {stage === "cancel_requested" && (
        <StatePanel title="Worker acknowledgement pending" tone="warning">
          The recorded request has reached the service. The snapshot has no
          acknowledgement that execution stopped. Closing this page only affects
          the browser.
        </StatePanel>
      )}
      {stoppedOnLimit && (
        <StatePanel title="Resource limit exceeded" tone="error">
          The job failed and the snapshot still records a lease. Recovery
          requires the supervisor to confirm that execution stopped.
        </StatePanel>
      )}
      <div
        className="tw"
        tabIndex={0}
        role="region"
        aria-label="Retained job measurements"
      >
        <table className="tbl">
          <caption>Recorded use against configured ceilings</caption>
          <thead>
            <tr>
              <th scope="col">Resource</th>
              <th scope="col">Measured</th>
              <th scope="col">Ceiling</th>
              <th scope="col">Against ceiling</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([metric, observed, ceiling, status]) => (
              <tr key={metric}>
                <th scope="row">{metric}</th>
                <td>{observed}</td>
                <td>{ceiling}</td>
                <td>{status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div
        className="tw"
        tabIndex={0}
        role="region"
        aria-label="Job attempt history"
      >
        <table className="tbl">
          <caption>Recorded job events in service order</caption>
          <thead>
            <tr>
              <th scope="col">UTC timestamp</th>
              <th scope="col">Attempt</th>
              <th scope="col">Stage</th>
              <th scope="col">Reason</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event, index) => (
              <tr key={index}>
                <td>
                  <time dateTime={event.at}>{event.at}</time>
                </td>
                <td>
                  {event.attempt === 0 ? "Before first attempt" : event.attempt}
                </td>
                <td>{stageLabel[event.stage]}</td>
                <td>{eventReason(event)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p data-testid="job-review-boundary">
        Reviewing or exporting this result is not offered here: the job has{" "}
        {job.outputReceiptId
          ? "an output receipt, but"
          : stage === "completed"
            ? "completed, but this snapshot names no output receipt and"
            : "no output receipt and"}{" "}
        no linkage to a financial run is recorded in the job contract, so there
        is nothing reviewable to hand to evidence or reviews.
      </p>
      <details data-testid="job-technical-details">
        <summary>Technical details</summary>
        <dl className="kvs">
          <dt>Job</dt>
          <dd>
            <code>{spec.id}</code>
          </dd>
          <dt>Tenant and project</dt>
          <dd>
            {spec.scope.tenantId} / {spec.scope.projectId}
          </dd>
          <dt>Manifest digest</dt>
          <dd>
            <code>{spec.manifestId}</code>
          </dd>
          <dt>Job specification digest</dt>
          <dd>
            <code>{job.specDigest}</code>
          </dd>
          <dt>Attempts started</dt>
          <dd>
            {job.attempt} of {spec.maxAttempts}
          </dd>
          <dt>First started (UTC)</dt>
          <dd>{job.startedAt ?? "Unavailable"}</dd>
          <dt>Recorded lease expiry (UTC)</dt>
          <dd>{job.leaseUntil ?? "No active lease in snapshot"}</dd>
          <dt>Output receipt</dt>
          <dd>
            {job.outputReceiptId ??
              (stage === "completed"
                ? "Not named in this snapshot"
                : "None recorded")}
          </dd>
        </dl>
        <div
          className="tw"
          tabIndex={0}
          role="region"
          aria-label="Raw measurements"
        >
          <table className="tbl">
            <caption>Exact recorded values (contract field names)</caption>
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Measured</th>
                <th scope="col">Ceiling</th>
              </tr>
            </thead>
            <tbody>
              {raw.map(([field, observed, ceiling]) => (
                <tr key={field}>
                  <th scope="row">
                    <code>{field}</code>
                  </th>
                  <td>{observed ?? "null"}</td>
                  <td>{ceiling}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
