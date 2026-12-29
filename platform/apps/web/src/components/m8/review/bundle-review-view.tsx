"use client";

// #1295: the reviews of one stored result, from /reviews/bundle?project=…&kind=…&id=…. The API works out every state and
// decides every permission; a decision names the digest shown here, so it cannot land on evidence that changed meanwhile.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Id } from "@gefi/schemas/domain/common";
import { SubjectKind } from "@gefi/schemas/domain/evidence-bundle";
import { decideReview, printedRefusal, printedReviewState, readSubjectReviews, type BundleReview, type Decision, type ReviewSubject, type SubjectReviews } from "@/lib/m8/bundle-review";
import { currentAccess, statusText } from "@/lib/m8/run-record";
import { SCOPES, scopeLabel } from "@/lib/m8/review-scopes";
import { ExportPanel } from "../export/export-panel";
import { useFocusAfterAction } from "../focus-on-mount";
import { EvidenceItems } from "../run-record/evidence-items";
import { recordHref } from "@/lib/m8/run-record";
import { ClosedState, type Closed } from "../run-record/run-record-view";
import { RequestReview } from "./request-review";

type Page = { kind: "loading" } | Closed | { kind: "reviews"; view: SubjectReviews };
const tall = { minHeight: 44 };

async function open(projectId: string, subject: ReviewSubject): Promise<Page> {
  const access = await currentAccess(projectId);
  if (!access.ok) return access.state;
  const answer = await readSubjectReviews(projectId, subject);
  if (answer.ok) return { kind: "reviews", view: answer.data };
  return answer.status === 404 ? { kind: "not_found", text: "Not found or not shared with you" } : { kind: "unavailable", status: answer.status, code: answer.error };
}

export function BundleReviewView({ projectId, kind, id }: { projectId: string | null; kind: string | null; id: string | null }) {
  const [page, setPage] = useState<Page>({ kind: "loading" });
  const [count, setCount] = useState(0);
  const reload = useCallback(() => setCount((value) => value + 1), []);
  useEffect(() => {
    let live = true;
    const subject = { kind: SubjectKind.safeParse(kind).data, id: Id.safeParse(id).data };
    // A re-read after a decision keeps the page in place; a new link starts from the loading state.
    (async () => {
      const next: Page = Id.safeParse(projectId).success && subject.kind && subject.id ? await open(projectId!, subject as ReviewSubject) : { kind: "invalid_link" };
      if (live) setPage(next);
    })();
    return () => { live = false; };
  }, [projectId, kind, id, count]);
  if (page.kind === "loading") return <p role="status">Loading the evidence and its reviews…</p>;
  if (page.kind !== "reviews") return <ClosedState state={page} retry={reload} />;
  return <Body projectId={projectId!} view={page.view} reload={reload} />;
}

function Body({ projectId, view, reload }: { projectId: string; view: SubjectReviews; reload: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusAfterAction(heading);
  const { subject, bundle, viewer } = view;
  const names = new Map((view.eligibleReviewers ?? []).map((person) => [person.userId, person.displayName]));
  const name = (userId: string) => userId === viewer.userId ? "You" : names.get(userId) ?? `Member ${userId}`;
  const outcome = statusText(bundle.subject.status);
  return (
    <article className="col" style={{ gap: 24 }} data-testid="bundle-review">
      <header className="card col">
        <h2 ref={heading} tabIndex={-1} className="h3s any">{subject.kind.replaceAll("_", " ").replace("gfm", "GF-M")} <span className="mono">{subject.id}</span></h2>
        <dl className="kvs">
          <dt>Model</dt><dd className="any">{bundle.subject.modelDefinitionId} · {bundle.subject.modelVersionId}</dd>
          <dt>Project</dt><dd className="any">{projectId}</dd>
          <dt>Outcome</dt><dd>{outcome.label}. <span className="mu">{outcome.meaning}</span></dd>
          <dt>Evidence reviewed</dt><dd className="any mono xs">{view.subjectDigest}</dd>
          <dt>Whole bundle</dt><dd className="any mono xs">{bundle.bundleDigest}</dd>
        </dl>
        {subject.kind !== "gfm_experiment" && <p><Link href={recordHref(projectId, subject.id)}>Open the run record</Link></p>}
      </header>

      <section className="col" aria-labelledby="states-h">
        <h2 id="states-h" className="h3s">Review state for each use</h2>
        <dl className="g2" style={{ margin: 0 }}>
          {SCOPES.map(({ scope, label, meaning }) => {
            const state = printedReviewState(view.states[scope]);
            return <div key={scope} className="card" data-scope={scope} data-state={state.id}>
              <dt className="b">{label}</dt><dd style={{ margin: 0 }}><p><span className="chip ol">{state.title}</span></p><p className="sm mu" style={{ marginTop: 6 }}>{state.meaning}</p><p className="sm mu" style={{ marginTop: 6 }}>Approval would mean: {meaning}</p></dd></div>;
          })}
        </dl>
        {view.limitations.map((text) => <p key={text} className="sm mu">{text}</p>)}
      </section>

      <section className="col" aria-labelledby="evidence-h">
        <h2 id="evidence-h" className="h3s">What the review covers</h2>
        <p className="mu">A decision is bound to these items. Item 11 is the review itself, and a later replay does not reopen a decision.</p>
        <EvidenceItems bundle={bundle} />
      </section>

      <section className="col" aria-labelledby="reviews-h">
        <h2 id="reviews-h" className="h3s">Requests and decisions</h2>
        {view.reviews.length === 0 && <p>No review has been requested.</p>}
        {view.reviews.map((review) => <ReviewCard key={review.reviewId} review={review} viewerId={viewer.userId} name={name} current={view.subjectDigest} reload={reload} />)}
        {view.unscopedReviews.length > 0 && <p className="mu">{view.unscopedReviews.length} earlier review(s) named no use. They stay on the cash review page and approve nothing here.</p>}
      </section>

      <section className="card col" aria-labelledby="ask-h">
        <h2 id="ask-h" className="h3s">Ask for a review</h2>
        <RequestReview projectId={projectId} results={[{ name: "this result", view }]} onRequested={reload} />
      </section>

      <ExportPanel key={`${bundle.bundleDigest}`} projectId={projectId} view={view} />
      <p className="sm mu">Your role: {viewer.role}. A review is one person&apos;s decision on stored records. It is not a proof, and it does not promote or deploy a model.</p>
    </article>
  );
}

function ReviewCard({ review, viewerId, name, current, reload }: { review: BundleReview; viewerId: string; name: (id: string) => string; current: string; reload: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ id: string; title: string; meaning: string } | null>(null);
  const state = printedReviewState(review.state);
  const decided = review.decisions.some((decision) => decision.reviewerId === viewerId);
  const mayDecide = review.reviewerIds.includes(viewerId) && !decided && review.state !== "stale" && review.state !== "rejected";
  async function decide(decision: Decision) {
    if (!reason.trim()) return setMessage({ id: "decision-incomplete", title: "Give your reason", meaning: "Nothing was recorded." });
    setBusy(true);
    setMessage(null);
    const answer = await decideReview(review, decision, reason);
    setBusy(false);
    if (!answer.ok) return setMessage(printedRefusal(answer.status, answer.error));
    setMessage({ id: "decision-recorded", title: decision === "approve" ? "Your approval is recorded." : "Your rejection is recorded.", meaning: "It cannot be changed." });
    reload();
  }
  return (
    <article className="card col" data-review={review.reviewId} data-state={state.id}>
      <h3 className="h3s">{scopeLabel(review.scope)} · {state.title}</h3>
      <p className="mu">{state.meaning}</p>
      <dl className="kvs">
        <dt>Asked by</dt><dd className="any">{name(review.requestedBy)} on {review.createdAt}</dd>
        <dt>To check</dt><dd className="any">{review.reason}</dd>
        <dt>Reviewers</dt><dd className="any">{review.reviewerIds.map(name).join(", ")}</dd>
        {review.subjectDigest !== current && <><dt>Reviewed evidence</dt><dd className="any mono xs">{review.subjectDigest}<br />Now: {current}</dd></>}
      </dl>
      {review.decisions.map((decision) => (
        <p key={decision.decisionId} className="any"><span className="b">{name(decision.reviewerId)} {decision.decision === "approve" ? "approved" : "rejected"}</span> on {decision.createdAt}: {decision.reason}
          {!decision.counted && <span className="mu"> This approval no longer counts, because the reviewer may not review now.</span>}</p>))}
      {mayDecide && <form className="col" onSubmit={(event) => event.preventDefault()}>
        <label className="col b">Your reason
          <textarea rows={3} maxLength={2048} value={reason} onChange={(event) => setReason(event.currentTarget.value)} className="ctx" style={{ height: "auto", maxWidth: "none", padding: 10, fontWeight: 400 }} /></label>
        <div className="row"><button type="button" className="btn p" style={tall} disabled={busy} onClick={() => decide("approve")}>Approve for {scopeLabel(review.scope).toLowerCase()}</button>
          <button type="button" className="btn d" style={tall} disabled={busy} onClick={() => decide("reject")}>Reject</button></div>
        <p className="sm mu">Your first decision stands. It cannot be replaced.</p>
      </form>}
      <div role="status" data-testid="decision-result" data-state={message?.id}>{busy ? "Recording…" : message && <><p className="b">{message.title}</p><p className="any">{message.meaning}</p></>}</div>
    </article>
  );
}
