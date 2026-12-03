import type { JobStage, JobState } from "@gefi/schemas/domain/jobs";
import { StatePanel } from "./state-panel";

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
      return event.stage === "queued"
        ? "Expired lease recovered. Another attempt was queued."
        : "Expired lease recovered after the worker stopped.";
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
  const stoppedOnLimit =
    last?.reason === "resource_limit_exceeded" && job.leaseUntil !== null;
  return (
    <section className="card col" aria-label="Job snapshot">
      <h2>{stageLabel[stage]}</h2>
      <dl className="kvs">
        <dt>Job</dt>
        <dd>
          <code>{spec.id}</code>
        </dd>
        <dt>Tenant and project</dt>
        <dd>
          {spec.scope.tenantId} / {spec.scope.projectId}
        </dd>
        <dt>Run</dt>
        <dd>
          <code>{spec.runId}</code>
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
      </dl>
      {stage === "cancel_requested" && (
        <StatePanel title="Worker acknowledgement pending" tone="warning">
          The recorded request has reached the service. The snapshot has no
          acknowledgement that execution stopped. Closing this page only affects
          the browser.
        </StatePanel>
      )}
      {stage === "canceled" && (
        <p>The recorded job has reached its canceled state.</p>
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
          <caption>Recorded measurements and configured ceilings</caption>
          <thead>
            <tr>
              <th scope="col">Resource</th>
              <th scope="col">Measured</th>
              <th scope="col">Ceiling</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                [
                  "CPU seconds",
                  measurements.cpuSeconds,
                  spec.ceilings.cpuSeconds,
                ],
                [
                  "Peak memory (bytes)",
                  measurements.peakMemoryBytes,
                  spec.ceilings.memoryBytes,
                ],
                [
                  "Artifact bytes",
                  measurements.artifactBytes,
                  spec.ceilings.artifactBytes,
                ],
                [
                  "Cost (micros)",
                  measurements.costMicros,
                  spec.ceilings.spendingMicros,
                ],
                ["Wall duration (seconds)", null, spec.ceilings.wallSeconds],
              ] as const
            ).map(([metric, observed, ceiling]) => (
              <tr key={metric}>
                <th scope="row">{metric}</th>
                <td>{observed ?? "Unavailable"}</td>
                <td>{ceiling}</td>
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
    </section>
  );
}
