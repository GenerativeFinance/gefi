"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  readReviewRecord,
  reviewIdSchema,
  type ReviewRecord,
  type ReviewStatus,
} from "@/lib/m8/governance-review";
import { StatePanel } from "./state-panel";

const statuses: Record<ReviewStatus, string> = {
  pending: "Submitted · awaiting review",
  approved: "Approved by the assigned reviewers",
  rejected: "Rejected",
  stale: "Stale · a new review is required",
  blocked: "Blocked · required evidence unavailable or failed",
  findings_open: "Open blocking findings",
};

type View =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "loaded"; record: ReviewRecord }
  | null;

function Packet({ record }: { record: ReviewRecord }) {
  const { review, decisions, effectiveStatus, openFindings } = record;
  const { scope } = review;
  const evidence = scope.observation;
  return (
    <section className="card col" aria-label="Authorized review record">
      <h2>{statuses[effectiveStatus]}</h2>
      <p>
        The status reflects the last service response. The identities and
        evidence below are those recorded at submission.
      </p>
      <dl className="kvs">
        <dt>Review</dt>
        <dd>
          <code>{review.id}</code>
        </dd>
        <dt>Organization</dt>
        <dd>
          <code>{review.organizationId}</code>
        </dd>
        <dt>Model and version</dt>
        <dd>
          <code>{review.modelId}</code> · {scope.modelVersion}
        </dd>
        <dt>Artifact and digest</dt>
        <dd>
          <code>{review.artifactId}</code>
          <br />
          <code>{scope.artifactDigest}</code>
        </dd>
        <dt>Manifest digest</dt>
        <dd>
          <code>{evidence.manifestDigest ?? "Unavailable"}</code>
        </dd>
        <dt>Dataset digests</dt>
        <dd>
          {evidence.datasetDigests.length ? (
            <ul>
              {evidence.datasetDigests.map((value, index) => (
                <li key={index}>
                  <code>{value}</code>
                </li>
              ))}
            </ul>
          ) : (
            "Unavailable"
          )}
        </dd>
        <dt>Policy digest</dt>
        <dd>
          <code>{evidence.policyDigest}</code>
        </dd>
        <dt>Monitoring policy digest</dt>
        <dd>
          <code>{evidence.monitoringPolicyDigest}</code>
        </dd>
        <dt>Submitted scope digest</dt>
        <dd>
          <code>{review.scopeHash}</code>
        </dd>
        <dt>Intended use</dt>
        <dd>{scope.intendedUse}</dd>
        <dt>Submitted by</dt>
        <dd>
          <code>{review.requestedBy}</code>
        </dd>
        <dt>Request reason</dt>
        <dd>{review.reason}</dd>
        <dt>Submitted at (UTC)</dt>
        <dd>
          <time dateTime={review.createdAt}>{review.createdAt}</time>
        </dd>
      </dl>
      <p>
        Project, run, and individual dataset version identifiers are unavailable
        in this response. Release and sharing require separate current
        authorization.
      </p>
      <h3>Evidence recorded at submission</h3>
      <dl className="kvs">
        {(["evaluation", "proof"] as const).map((kind) => (
          <div className="contents" key={kind}>
            <dt>{kind === "evaluation" ? "Evaluation" : "Proof"}</dt>
            <dd>
              {evidence[kind].status.replaceAll("_", " ")} ·{" "}
              <code>
                {evidence[kind].artifactDigest ?? "Digest unavailable"}
              </code>
            </dd>
          </div>
        ))}
      </dl>
      <p>Blocking findings still open · {openFindings.length}</p>
      <h3>Recorded decisions</h3>
      {decisions.length ? (
        <div
          className="tw"
          tabIndex={0}
          role="region"
          aria-label="Recorded decision history"
        >
          <table className="tbl">
            <caption>Independent decisions on the original scope</caption>
            <thead>
              <tr>
                <th scope="col">Reviewer</th>
                <th scope="col">Recorded decision</th>
                <th scope="col">Reason</th>
                <th scope="col">Time (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {decisions.map((decision) => (
                <tr key={decision.id}>
                  <td>
                    <code>{decision.actorId}</code>
                  </td>
                  <td>
                    {decision.decision === "approve" ? "Approved" : "Rejected"}
                  </td>
                  <td>{decision.reason}</td>
                  <td>
                    <time dateTime={decision.createdAt}>
                      {decision.createdAt}
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>There are no recorded decisions for this request.</p>
      )}
    </section>
  );
}

function statusError(status: number) {
  if (status === 401)
    return "An active browser session is required. Sign in through the configured service before retrying.";
  if (status === 403)
    return "Your current membership or review assignment does not permit access.";
  if (status === 404 || status === 503)
    return "The review service or evidence adapter is unavailable. Retry when it is available.";
  return "The service could not return this review record. Try again.";
}

export function GovernanceReviewReader() {
  const [view, setView] = useState<View>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    request.current?.abort();
    const value = new FormData(event.currentTarget).get("reviewId");
    const id = reviewIdSchema.safeParse(
      typeof value === "string" ? value.trim().toLowerCase() : value,
    );
    if (!id.success) {
      setView({
        phase: "error",
        message: "Enter the UUID of a submitted review.",
      });
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setView({ phase: "loading" });
    const publish = (next: View) => {
      if (!controller.signal.aborted && request.current === controller)
        setView(next);
    };
    try {
      const response = await fetch(
        "/api/control/v1/governance/reviews/" + id.data,
        {
          cache: "no-store",
          signal: controller.signal,
          headers: { accept: "application/json" },
        },
      );
      if (!response.ok) {
        publish({ phase: "error", message: statusError(response.status) });
        return;
      }
      const record = await readReviewRecord(
        await response.json(),
        id.data,
      ).catch(() => null);
      publish(
        record
          ? { phase: "loaded", record }
          : {
              phase: "error",
              message:
                "The response could not be bound to this review and its submitted scope.",
            },
      );
    } catch {
      publish({
        phase: "error",
        message:
          "The review could not be loaded. Check the connection and retry.",
      });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return (
    <div className="col">
      <form
        className="card col"
        onSubmit={read}
        aria-busy={view?.phase === "loading"}
      >
        <label className="col">
          Review ID
          <input
            className="btn"
            name="reviewId"
            autoComplete="off"
            required
            maxLength={36}
            onChange={() => {
              request.current?.abort();
              setView(null);
            }}
          />
        </label>
        <div>
          <button className="btn p">Read review record</button>
        </div>
      </form>
      {view?.phase === "loading" && (
        <p role="status">Reading the current review state…</p>
      )}
      {view?.phase === "error" && (
        <div role="alert">
          <StatePanel title="Review record unavailable" tone="error">
            {view.message}
          </StatePanel>
        </div>
      )}
      {view?.phase === "loaded" && <Packet record={view.record} />}
    </div>
  );
}
