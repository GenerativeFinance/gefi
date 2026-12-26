"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import {
  approvalsNotCounted,
  readReviewRecord,
  releaseLabel,
  reviewerStanding,
  reviewNextActor,
  reviewIdSchema,
  type ReviewRecord,
  type ReviewStatus,
} from "@/lib/m8/governance-review";
import { effectiveDecision, reviewHistory, scopeChanges, withdrawnReleases } from "@/lib/m8/governance-review-history";
import { readReviewLocation, readSubmittedReviewArtifact, REVIEW_ID_ERROR, reviewLinkError, reviewRecordHref, type ReviewLocation } from "@/lib/m8/governance-review-finding";
import { offersNewReview, type NewReviewOutcome } from "@/lib/m8/governance-new-review";
import { SIGNED_OUT, SIGN_IN_OPTIONS } from "@/lib/m8/service-state-copy";
import { GovernanceNewReviewForm } from "./governance-new-review-form";
import { ActionNotice, GovernanceReviewActions, type ActionNoticeValue } from "./governance-review-actions";
import { StatePanel } from "./state-panel";

const statuses: Record<ReviewStatus, string> = {
  pending: "Submitted · awaiting review",
  approved: "Approved by the assigned reviewers",
  rejected: "Rejected",
  stale: "Stale · a new review is required",
  blocked: "Blocked · required evidence unavailable or failed",
  findings_open: "Open blocking findings",
};

const statusText = (record: ReviewRecord) => approvalsNotCounted(record)
  ? "Submitted · recorded approvals are not all counted now" : statuses[record.effectiveStatus];

type View =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "loaded"; record: ReviewRecord }
  | null;

type Navigate = (event: MouseEvent<HTMLAnchorElement>, location: ReviewLocation) => void;
const findingLinkId = (id: string) => `review-finding-artifact-${id}`;

function FindingArtifact({ record, location, navigate }: { record: ReviewRecord; location: ReviewLocation; navigate: Navigate }) {
  const { review, effectiveStatus } = record;
  const [artifact, setArtifact] = useState<Awaited<ReturnType<typeof readSubmittedReviewArtifact>> | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    const request = new AbortController();
    setArtifact(null);
    readSubmittedReviewArtifact(review, request.signal)
      .then(result => { if (!request.signal.aborted) setArtifact(result); })
      .catch(() => { if (!request.signal.aborted) setArtifact({ status: "unavailable" }); });
    return () => request.abort();
  }, [review]);
  const back = { ...location, artifact: false };
  return <section className="card col" aria-label="Submitted artifact evidence">
    <h5 ref={heading} tabIndex={-1}>Submitted artifact · Model v{review.scope.artifactModelVersion}</h5>
    {effectiveStatus === "stale" && <p>This submitted revision was superseded or its review scope changed. The artifact below belongs to the original review.</p>}
    <p>Artifact <code>{review.artifactId}</code> · recorded SHA-256 <code>{review.scope.artifactDigest}</code>.</p>
    {!artifact ? <p role="status">Reading the submitted artifact…</p>
      : artifact.status === "verified" ? <pre className="mono" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{artifact.text}</pre>
      : <p role="status">{artifact.status === "mismatched" ? "The returned artifact does not match the submitted revision."
        : artifact.status === "restricted" ? "The submitted artifact is unavailable under current access."
        : "The submitted artifact could not be loaded."}</p>}
    <div><a className="btn" href={reviewRecordHref(back)} onClick={event => navigate(event, back)}>Return to this finding</a></div>
  </section>;
}

function Packet({ record, location, navigate }: { record: ReviewRecord; location: ReviewLocation; navigate: Navigate }) {
  const { review, decisions, effectiveStatus, findings, openFindings, releases } = record;
  const { scope } = review;
  const evidence = scope.observation;
  const current = record.observation;
  const currentApproval = effectiveStatus === "approved" && current !== null;
  const decision = effectiveDecision(record);
  const changes = scopeChanges(record);
  const withdrawn = new Set(withdrawnReleases(record).map(release => release.id));
  const history = reviewHistory(record);
  const standing = reviewerStanding(record);
  return (
    <section className="card col" aria-label="Authorized review record" style={{ overflowWrap: "anywhere" }}>
      <h2>{effectiveStatus === "approved" && !currentApproval
        ? "Human approval recorded · current evidence unavailable"
        : statusText(record)}</h2>
      <dl className="kvs">
        <dt>Intended use</dt><dd>{scope.intendedUse}</dd>
        <dt>Request reason</dt><dd>{review.reason}</dd>
        <dt>Submitted artifact revision</dt><dd>Model v{scope.modelVersion} · artifact <code>{review.artifactId}</code> · SHA-256 <code>{scope.artifactDigest}</code></dd>
        <dt>Current use</dt><dd>{currentApproval ? "Review approved for its submitted scope. Inspect the separate authorization and execution records below before using the result." : "This packet does not establish current release permission."}</dd>
        <dt>Who acts next</dt><dd>{reviewNextActor(record)}</dd>
      </dl>
      <section className="card col" aria-labelledby="review-effective-decision">
        <h3 id="review-effective-decision">Effective decision · {decision.heading}</h3>
        <p>{decision.detail}</p>
      </section>
      <h3>Current evidence and blockers</h3>
      <p>The status and current evidence reflect the last service response. Refresh to recheck rights; submitted evidence below remains historical.</p>
      {current ? <ul>
        <li>Evidence adapter: {current.supported ? "available" : "cannot confirm required evidence or permission"}.</li>
        <li>Manifest: {current.manifestDigest ? "digest present" : "missing"}.</li>
        <li>Evaluation: {current.evaluation.status.replaceAll("_", " ")}; proof: {current.proof.status.replaceAll("_", " ")}. These are distinct evidence checks.</li>
        <li>Policy since submission: {current.policyDigest === evidence.policyDigest ? "unchanged in this response" : "changed; the earlier scope does not cover this policy"}.</li>
        <li>Allowed environments: {current.allowedEnvironments.join(", ") || "none"}.</li>
        <li>Dataset permission detail and individual dataset versions: unavailable in this response. No missing permission is inferred from a digest.</li>
      </ul> : <p>Current evidence detail is unavailable. The submitted snapshot is not a current rights check.</p>}
      {(effectiveStatus === "stale" || effectiveStatus === "blocked") && <>
        <h4>What changed since submission</h4>
        {changes === null ? <p>This response has no current evidence, so the change cannot be itemized.</p>
          : changes.length ? <ul aria-label="Changes since submission">{changes.map(change => <li key={change.kind}>{change.label}</li>)}</ul>
          : <p>No itemized evidence difference in this response.</p>}
      </>}
      <h3>Findings · submitted artifact revision</h3>
      <p>Open blocking findings: {openFindings.length}.</p>
      <p>Findings and automated evidence cannot record a reviewer decision.</p>
      {location.findingId && !findings.some(finding => finding.id === location.findingId) &&
        <p role="status">The selected finding is unavailable in this review.</p>}
      {findings.map(finding => {
        const selected = finding.id === location.findingId;
        const target = { reviewId: review.id, findingId: finding.id, artifact: true };
        return <article className="card col" key={finding.id}>
          <h4>{finding.resolved ? "Resolved" : "Open"} {finding.severity} finding</h4>
          <p>{finding.reason}</p>
          <p>Assigned reviewer and finding owner: <code>{finding.actorId}</code> · finding <code>{finding.id}</code>.</p>
          <p>{finding.resolved ? "Resolution recorded by the finding owner." : "The finding owner records resolution. The author can record remediation."} Source citation and proposed test are unavailable in this response.</p>
          {selected && location.artifact
            ? <FindingArtifact record={record} location={target} navigate={navigate} />
            : <div><a className="btn" id={findingLinkId(finding.id)} href={reviewRecordHref(target)} onClick={event => navigate(event, target)}>
              Open submitted artifact
            </a></div>}
        </article>;
      })}
      <h3>Release authorization and execution</h3>
      {releases.length ? releases.map(release => <article className="card col" key={release.id}>
        <h4>{withdrawn.has(release.id) ? "Executed, then withdrawn" : releaseLabel(release)}</h4>
        <p>{release.action} · {release.environment}. {release.currentlyEffective ? "Authorization is currently effective."
          : withdrawn.has(release.id) ? "Execution was reported completed under the submitted scope. It stays recorded and is not a current release permission."
          : "This record is not a current release permission."}</p>
        <p>{release.reason}</p>
        <p>No execution is inferred from approval. Authorization <code>{release.id}</code>.</p>
      </article>) : <p>No release authorization was supplied. Review approval does not establish execution.</p>}
      <h3>Assigned reviewers · {standing.filter(row => row.decision === "approve").length} of {standing.length} recorded an approval</h3>
      <ul aria-label="Assigned reviewers">{standing.map(row => <li key={row.reviewerId}>
        <code>{row.reviewerId}</code> · {row.decision === "approve" ? "approved" : row.decision === "reject" ? "rejected" : "no decision yet"}
        {row.at && <> · <time dateTime={row.at}>{row.at}</time> UTC</>}
      </li>)}</ul>
      {effectiveStatus === "pending" && standing.some(row => !row.decision) &&
        <p>The service does not report whether a reviewer with no decision still has access.</p>}
      <h3>Recorded decisions · original scope</h3>
      {decisions.length ? <ol className="col">{decisions.map(decision => <li key={decision.id}>
        <b>{decision.decision === "approve" ? "Approved" : "Rejected"}</b> — {decision.reason}
        <p>Independent assigned reviewer <code>{decision.actorId}</code> · <time dateTime={decision.createdAt}>{decision.createdAt}</time> UTC.</p>
        {effectiveStatus === "stale" && <p>This decision applies to the submitted revision only. Review the current artifact and evidence separately.</p>}
      </li>)}</ol> : <p>No recorded decisions for this request.</p>}
      <details className="card col"><summary>Inspect submitted identities and evidence</summary>
        <dl className="kvs">
          <dt>Review</dt><dd><code>{review.id}</code></dd>
          <dt>Organization</dt><dd><code>{review.organizationId}</code></dd>
          <dt>Model/version</dt><dd><code>{review.modelId}</code> · v{scope.modelVersion}</dd>
          <dt>Artifact SHA-256</dt><dd><code>{scope.artifactDigest}</code></dd>
          <dt>Manifest SHA-256</dt><dd><code>{evidence.manifestDigest ?? "Unavailable"}</code></dd>
          <dt>Dataset SHA-256</dt><dd>{evidence.datasetDigests.join(", ") || "Unavailable"}</dd>
          <dt>Policy SHA-256</dt><dd><code>{evidence.policyDigest}</code></dd>
          <dt>Monitoring policy SHA-256</dt><dd><code>{evidence.monitoringPolicyDigest}</code></dd>
          <dt>Submitted scope SHA-256</dt><dd><code>{review.scopeHash}</code></dd>
          <dt>Submitted by</dt><dd><code>{review.requestedBy}</code></dd>
          <dt>Assigned reviewers</dt><dd>{review.reviewerIds.join(", ")}</dd>
          <dt>Submitted (UTC)</dt><dd><time dateTime={review.createdAt}>{review.createdAt}</time></dd>
          {(["evaluation", "proof"] as const).map(kind => <div className="contents" key={kind}><dt>Submitted {kind}</dt><dd>{evidence[kind].status.replaceAll("_", " ")} · <code>{evidence[kind].artifactDigest ?? "Digest unavailable"}</code></dd></div>)}
        </dl>
        {current && <><h4>Current response evidence identities</h4><dl className="kvs">
          <dt>Current policy SHA-256</dt><dd><code>{current.policyDigest}</code></dd>
          <dt>Current monitoring policy SHA-256</dt><dd><code>{current.monitoringPolicyDigest}</code></dd>
          <dt>Current manifest SHA-256</dt><dd><code>{current.manifestDigest ?? "Unavailable"}</code></dd>
          <dt>Current dataset SHA-256</dt><dd>{current.datasetDigests.join(", ") || "Unavailable"}</dd>
          <dt>Current evidence identity</dt><dd><code>{current.evidenceIdentity ?? "Unavailable"}</code></dd>
        </dl></>}
        <p>Project and run identifiers, assumption values, formulas, source documents and individual dataset versions are unavailable in this response. The manifest and dataset digests identify submitted evidence.</p>
      </details>
      <section className="col" aria-labelledby="review-history-heading">
        <h3 id="review-history-heading">Review history · {history.length} recorded entries</h3>
        <p>Recorded entries are append-only. This reader does not edit, merge or remove them, and later reviews do not change them.</p>
        <ol className="col" aria-label="Recorded review history">{history.map(entry => <li key={entry.source + entry.id} data-entry-id={entry.id}>
          <b>{entry.label}</b> · {entry.detail}
          <p><time dateTime={entry.at}>{entry.at}</time> UTC · actor <code>{entry.actorId}</code> · {entry.source === "release" ? "authorization" : "event"} <code>{entry.id}</code></p>
        </li>)}</ol>
        <p>Current assessment at this read: <b>{statusText(record)}</b>. This line is derived from the latest response and is not a recorded event.</p>
      </section>
    </section>
  );
}

function statusError(status: number) {
  if (status === 401)
    return SIGNED_OUT.text;
  if (status === 403)
    return "Your current membership or review assignment does not permit access.";
  if (status === 404 || status === 503)
    return "The review service or evidence adapter is unavailable. Retry when it is available.";
  return "The service could not return this review record. Try again.";
}

export function GovernanceReviewReader() {
  const [view, setView] = useState<View>(null);
  const [notice, setNotice] = useState<ActionNoticeValue | null>(null);
  /** A request answered after another record was opened. No list of reviews exists, so this stays until the page is left. */
  const [lateRequest, setLateRequest] = useState<ActionNoticeValue | null>(null);
  const [location, setLocation] = useState<ReviewLocation>({});
  const [reviewInput, setReviewInput] = useState("");
  // The field has no maxLength: cutting a pasted ID (a leading space is enough) would make a good ID look bad.
  // A bad ID is a field error, not a service answer. A new `attempt` remounts the alert, so it is announced again.
  const [idError, setIdError] = useState<{ message: string; attempt: number } | null>(null);
  const idField = useRef<HTMLInputElement>(null);
  const loadedId = useRef<string | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const focusNext = useRef(true);
  // Each selection (a read, or any edit of the Review ID) is a new generation. An action reply
  // that arrives for an earlier generation was still recorded by the owner, but it must not
  // re-read or announce into the record now selected, even when the same ID is selected again.
  const generation = useRef(0);
  const [selected, setSelected] = useState(0);
  const select = useCallback(() => {
    generation.current += 1;
    setSelected(generation.current);
  }, []);
  useEffect(() => {
    const findingId = location.findingId;
    if (view?.phase === "loaded" && focusNext.current && findingId && view.record.findings.some(finding => finding.id === findingId)) {
      if (!location.artifact) document.getElementById(findingLinkId(findingId))?.focus();
    } else if ((view?.phase === "loaded" || view?.phase === "error") && focusNext.current) {
      outcome.current?.focus();
    }
  }, [view, location]);

  /** Bind a callback to the selection it was created for; later selections make it a no-op. */
  function guard<A extends unknown[]>(owner: number, callback: (...args: A) => unknown) {
    return async (...args: A) => {
      if (owner === generation.current) await callback(...args);
    };
  }

  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    request.current?.abort();
    const value = new FormData(event.currentTarget).get("reviewId");
    const id = reviewIdSchema.safeParse(
      typeof value === "string" ? value.trim().toLowerCase() : value,
    );
    if (!id.success) {
      loadedId.current = undefined;
      select();
      setNotice(null);
      setView(null);
      setIdError(previous => ({ message: REVIEW_ID_ERROR, attempt: (previous?.attempt ?? 0) + 1 }));
      idField.current?.focus();
      return;
    }
    const next = location.reviewId === id.data ? location : { reviewId: id.data };
    if (reviewRecordHref(next) !== window.location.pathname + window.location.search) {
      window.history.pushState(null, "", reviewRecordHref(next));
    }
    setLocation(next);
    openReview(id.data);
  }

  /** Read one record. After an action the reader re-reads quietly, so focus stays on the action outcome. */
  const load = useCallback(async (id: string, announce: boolean) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const publish = (next: View) => {
      if (!controller.signal.aborted && request.current === controller) {
        // A failed re-read after an action is announced; the action notice stays above it.
        focusNext.current = announce || next?.phase === "error";
        setView(next);
      }
    };
    try {
      const response = await fetch(
        "/api/control/v1/governance/reviews/" + id,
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
        id,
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
  }, []);

  const openReview = useCallback((id?: string) => {
    loadedId.current = id;
    request.current?.abort();
    select();
    setReviewInput(id ?? "");
    setIdError(null);
    setNotice(null);
    setView(id ? { phase: "loading" } : null);
    if (id) void load(id, true);
  }, [load, select]);

  useEffect(() => {
    const sync = () => {
      const next = readReviewLocation(window.location.search);
      focusNext.current = true;
      setLocation(next);
      if (next.reviewId !== loadedId.current) openReview(next.reviewId);
      // Explained on arrival, without moving focus to the field.
      const message = reviewLinkError(window.location.search);
      setIdError(message ? { message, attempt: 0 } : null);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      request.current?.abort();
      loadedId.current = undefined;
    };
  }, [openReview]);

  // Whether the request form is on the page now. A re-read after another action can remove it while its request is in flight.
  const requestFormShown = useRef(false);
  useEffect(() => { requestFormShown.current = view?.phase === "loaded" && offersNewReview(view.record); }, [view]);

  /** Open a confirmed new review by an ordinary read, or report a late answer without leaving the record now open. */
  function settleRequest(owner: number, result: NewReviewOutcome) {
    const late = owner !== generation.current;
    if (!late && !result.reviewId && !requestFormShown.current) {
      // The form that would have shown this answer is gone, so the answer is kept here instead of being dropped.
      setLateRequest({ ...result, action: "request", message: "This answers the new review request you sent before this record changed. " + (result.tone === "refused" ? result.message
        : "The service did not confirm it. A new review may or may not have been recorded, and this service has no list of reviews to check.") });
    } else if (late && result.tone !== "refused") {
      setLateRequest({ ...result, action: "request", message: "This answers a request you sent from another record. " + (result.tone === "recorded" ? result.message
        : "The service did not confirm it. A new review may or may not have been recorded, and this service has no list of reviews to check.") });
    } else if (!late && result.reviewId) {
      const next = { reviewId: result.reviewId };
      focusNext.current = true;
      window.history.pushState(null, "", reviewRecordHref(next));
      setLocation(next);
      openReview(next.reviewId);
      setNotice({ ...result, action: "request" });
    }
  }

  const navigate: Navigate = (event, next) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    focusNext.current = true;
    if (next.artifact) {
      // Keep an addressable entry for this finding so Back returns to the link that opened it.
      window.history.replaceState(null, "", reviewRecordHref({ ...next, artifact: false }));
    }
    window.history.pushState(null, "", reviewRecordHref(next));
    setLocation(next);
  };

  return (
    <div className="col">
      <form
        className="card col"
        noValidate
        onSubmit={read}
        aria-busy={view?.phase === "loading"}
      >
        <label className="col">
          Review ID
          <input
            ref={idField}
            className="btn"
            style={{ minHeight: 44 }}
            name="reviewId"
            autoComplete="off"
            required
            value={reviewInput}
            aria-invalid={idError ? true : undefined}
            aria-describedby={idError ? "review-id-error" : undefined}
            onChange={event => {
              request.current?.abort();
              loadedId.current = undefined;
              setReviewInput(event.currentTarget.value);
              setIdError(null);
              select();
              setNotice(null);
              setView(null);
            }}
          />
        </label>
        {idError && (
          <p key={idError.attempt} id="review-id-error" role="alert" className="sm" style={{ color: "var(--bad)", overflowWrap: "anywhere" }}>
            {idError.message}
          </p>
        )}
        <div>
          <button className="btn p" style={{ minHeight: 44 }}>Read or refresh review record</button>
        </div>
      </form>
      {view?.phase === "loading" && (
        <p role="status">Reading the current review state…</p>
      )}
      {lateRequest && <ActionNotice notice={lateRequest} />}
      <div ref={outcome} tabIndex={-1} aria-label="Review read outcome">
      {notice && (view?.phase === "error" || notice.action === "request") && <ActionNotice notice={notice} />}
      {view?.phase === "error" && (
        <div role="alert">
          <StatePanel title="Review record unavailable" tone="error" action={view.message === SIGNED_OUT.text ? SIGN_IN_OPTIONS : undefined}>
            {view.message}
          </StatePanel>
        </div>
      )}
        {view?.phase === "loaded" && <Packet record={view.record} location={location} navigate={navigate} />}
      </div>
      {view?.phase === "loaded" && (
        <GovernanceReviewActions
          key={selected + ":" + view.record.review.id}
          record={view.record}
          refresh={guard(selected, () => load(view.record.review.id, false))}
          notice={notice?.action === "request" ? null : notice}
          onNotice={guard(selected, setNotice)}
        />
      )}
      {view?.phase === "loaded" && offersNewReview(view.record) && (
        <GovernanceNewReviewForm
          key={"new:" + selected + ":" + view.record.review.id}
          record={view.record}
          onOutcome={(result) => settleRequest(selected, result)}
        />
      )}
    </div>
  );
}
