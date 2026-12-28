/**
 * Evidence-bundle reviews for cash runs, valuation runs and GF-M experiments (#1295), over the #1264 routes
 * (docs/financial/evidence-reviews.md). It reads, decides and describes; it renders nothing.
 *
 * The API derives every state and authorizes every decision. This module checks that an answer is about the result that
 * was asked for and that its digests recompute. A code it does not know prints as the raw code, never as a known state.
 */
import { z } from "zod";
import { Digest, Id, Timestamp } from "@gefi/schemas/domain/common";
import { ReviewScope, SubjectKind, verifyEvidenceBundle } from "@gefi/schemas/domain/evidence-bundle";

/** The states #1264 derives on each read. */
export const REVIEW_STATES = ["none", "pending", "approved", "rejected", "stale"] as const;
const State = z.enum(REVIEW_STATES);
export type ReviewState = z.infer<typeof State>;

export type PrintedState = { id: string; title: string; meaning: string; exportAllowed: boolean };

const STATE_TEXT: Record<ReviewState, PrintedState> = {
  none: { id: "review-none", title: "Not sent for review", meaning: "No review has been requested for this use of the result.", exportAllowed: false },
  pending: { id: "review-pending", title: "Review pending",
    meaning: "An assigned reviewer has not decided, or a reviewer who approved may no longer review. Nothing can be exported yet.", exportAllowed: false },
  approved: { id: "review-approved", title: "Approved for this use", meaning: "Every assigned reviewer approved exactly this evidence. Export is allowed.", exportAllowed: true },
  rejected: { id: "review-rejected", title: "Rejected", meaning: "A reviewer rejected exactly this evidence, with the reason shown. Nothing can be exported.", exportAllowed: false },
  stale: { id: "review-stale", title: "Stale · a new review is required", meaning: "A record the review covered has changed since. Export is blocked.", exportAllowed: false },
};

const refusal = (id: string, title: string, meaning: string): PrintedState => ({ id, title, meaning, exportAllowed: false });

/** The codes #1264 answers a decision with. Each prints its own state. */
export const DECISION_REFUSALS: Record<string, PrintedState> = {
  reviewer_is_requester: refusal("refused-requester", "You requested this review",
    "The person who requested a review cannot decide it. An assigned reviewer must."),
  reviewer_is_run_creator: refusal("refused-run-creator", "You created this run",
    "The person who created the run, or adopted the experiment, cannot review its result. An assigned reviewer must."),
  reviewer_not_a_person: refusal("refused-not-a-person", "Decisions need a signed-in person",
    "An AI tool, job or service principal cannot record a review decision."),
  reviewer_not_authorized: refusal("refused-not-authorized", "You may not review in this project",
    "Your current role or project permissions do not include reviewing this result."),
  reviewer_not_assigned: refusal("refused-not-assigned", "This review is not assigned to you",
    "Only the reviewers named when the review was requested can decide it."),
  evidence_review_stale: refusal("refused-stale", "The evidence changed before your decision",
    "Your decision named a digest that is no longer current, so it was not recorded. A new review is required."),
  evidence_review_decision_recorded: refusal("refused-already-decided", "You already decided this review",
    "Your first decision stands and cannot be replaced. Reload to read it."),
  not_found: refusal("refused-not-found", "Not found or not shared with you",
    "The review does not exist in this project, or your access does not cover its evidence."),
};

export function printedReviewState(state: string): PrintedState {
  if ((REVIEW_STATES as readonly string[]).includes(state)) return STATE_TEXT[state as ReviewState];
  return refusal("review-unrecognised", "Unrecognised answer", `The API returned "${state}", which this page does not know. Nothing is assumed.`);
}

/**
 * What to print when a decision was not confirmed. A lost or failed answer (no status, 499 or 5xx) does not show whether
 * the decision was stored, so it never says that none was. Sending the same decision again is safe: #1264 returns the first.
 */
export function printedRefusal(status: number, code: string): PrintedState {
  if (status < 400 || status === 499 || status >= 500) return refusal("decision-unconfirmed", "Decision not confirmed",
    `No usable answer came back (${code}). The decision may have been recorded. Reload the review before you decide again.`);
  return Object.hasOwn(DECISION_REFUSALS, code) ? DECISION_REFUSALS[code]!
    : refusal("refused-unrecognised", "Decision refused", `The API refused the decision with "${code}". No decision was recorded.`);
}

const REQUEST_REFUSALS: Record<string, string> = {
  reviewer_is_requester: "You cannot name yourself as the reviewer.",
  reviewer_is_run_creator: "The person who made the run cannot review it.",
  reviewer_not_a_person: "An AI tool, job or service principal cannot review.",
  reviewer_not_authorized: "Someone you chose may no longer review in this project. Reload to see who can.",
  not_found: "The result does not exist in this project, or your access does not cover it.",
  permission_denied: "You need permission to write evidence in this project.",
};

/** What to print when a review request was not confirmed. A lost or failed answer never says that nothing was stored. */
export function printedRequestRefusal(status: number, code: string): PrintedState {
  if (status < 400 || status === 499 || status >= 500) return refusal("request-unconfirmed", "Request not confirmed",
    `No usable answer came back (${code}). It may have been recorded. Send it again unchanged; that cannot create a second request.`);
  return refusal("request-refused", "Request refused", Object.hasOwn(REQUEST_REFUSALS, code) ? REQUEST_REFUSALS[code]!
    : `The API refused the request with "${code}".`);
}

export type Decision = "approve" | "reject";

/** A decision is sent only with the reviewer's own reason and the digest they read. The limit is the API's. */
export function decisionBody(decision: Decision, reason: string, subjectDigest: string) {
  const text = reason.trim();
  if (!text) throw new Error("decision_reason_required");
  if (text.length > 2048) throw new Error("decision_reason_too_long");
  if (!Digest.safeParse(subjectDigest).success) throw new Error("subject_digest_invalid");
  return { decision, reason: text, subjectDigest };
}

// ---- Reads and decisions through the same-origin proxy --------------------------------------------------------------

const Subject = z.object({ kind: SubjectKind, id: Id });
export type ReviewSubject = z.infer<typeof Subject>;
const Review = z.object({
  reviewId: z.uuid(), projectId: Id, subject: Subject, scope: ReviewScope, state: State, subjectDigest: Digest,
  requestedBy: z.uuid(), reviewerIds: z.array(z.uuid()).min(1), reason: z.string().min(1), createdAt: Timestamp,
  decisions: z.array(z.object({ decisionId: z.uuid(), reviewerId: z.uuid(), role: z.string(), permissions: z.array(z.string()),
    decision: z.enum(["approve", "reject"]), reason: z.string().min(1), createdAt: Timestamp, counted: z.boolean() })),
});
export type BundleReview = z.infer<typeof Review>;
const SubjectReviews = z.object({
  subject: Subject, subjectDigest: Digest, bundle: z.unknown(), states: z.record(ReviewScope, State), reviews: z.array(Review),
  /** Cash reviews from before scopes existed. They approve nothing here. */
  unscopedReviews: z.array(z.object({ reviewId: z.uuid(), scope: z.null() })), limitations: z.array(z.string()),
  /** The reader, as the API resolved them now. */
  viewer: z.object({ userId: z.uuid(), role: z.string(), permissions: z.array(z.string()) }),
  /** Who a request could name now; null when the reader may not request a review. */
  eligibleReviewers: z.array(z.object({ userId: z.uuid(), displayName: z.string(), role: z.string() })).nullable(),
});
export type SubjectReviews = Omit<z.infer<typeof SubjectReviews>, "bundle"> & { bundle: Awaited<ReturnType<typeof verifyEvidenceBundle>> };

export type Send = (path: string, init?: RequestInit) => Promise<Response>;
export const send: Send = (path, init) => fetch(`/api/control${path}`, { cache: "no-store", ...init });

type Answer<T> = { ok: true; data: T } | { ok: false; status: number; error: string };
async function call<T>(request: Send, path: string, read: (body: unknown) => T | Promise<T>, init?: RequestInit): Promise<Answer<T>> {
  let response: Response;
  try { response = await request(path, init); } catch { return { ok: false, status: 0, error: "control_api_unavailable" }; }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) return { ok: false, status: response.status, error: errorCode(body) };
  try { return { ok: true, data: await read(body) }; } catch { return { ok: false, status: 502, error: "unexpected_response" }; }
}
export const errorCode = (body: unknown) => z.object({ error: z.string() }).safeParse(body).data?.error ?? "unknown";

const reviewsPath = (projectId: string) => `/v1/projects/${encodeURIComponent(Id.parse(projectId))}/evidence-reviews`;
const sameSubject = (left: ReviewSubject, right: ReviewSubject) => left.kind === right.kind && left.id === right.id;

/** One result's bundle and reviews. An answer about another project or result, or whose digests do not recompute, is refused. */
export function readSubjectReviews(projectId: string, subject: ReviewSubject, request: Send = send): Promise<Answer<SubjectReviews>> {
  return call(request, `${reviewsPath(projectId)}?${new URLSearchParams({ kind: subject.kind, id: subject.id })}`, async (body) => {
    const view = SubjectReviews.parse(body);
    const bundle = await verifyEvidenceBundle(view.bundle);
    if (!sameSubject(view.subject, subject) || bundle.subject.kind !== subject.kind || bundle.subject.scope.projectId !== projectId
      || bundle.subjectDigest !== view.subjectDigest
      || view.reviews.some((review) => review.projectId !== projectId || !sameSubject(review.subject, subject))) throw new Error("response_mismatch");
    return { ...view, bundle };
  });
}

/** Sends one review request. The caller keeps the key and sends it again only to retry the same request. */
export function requestReview(projectId: string, subject: ReviewSubject, scope: ReviewScope, reviewerIds: string[], reason: string, key: string,
  request: Send = send): Promise<Answer<BundleReview>> {
  const body = JSON.stringify({ subject, scope, reviewerIds, reason: reason.trim() });
  return call(request, reviewsPath(projectId), (answer) => {
    const stored = Review.parse(answer);
    if (stored.projectId !== projectId || stored.scope !== scope || !sameSubject(stored.subject, subject)) throw new Error("response_mismatch");
    return stored;
  }, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body });
}

/** Records one decision and returns the review as the API now holds it. */
export function decideReview(review: BundleReview, decision: Decision, reason: string, request: Send = send): Promise<Answer<BundleReview>> {
  const body = JSON.stringify(decisionBody(decision, reason, review.subjectDigest));
  return call(request, `${reviewsPath(review.projectId)}/${review.reviewId}/decisions`, (answer) => {
    const stored = Review.parse(answer);
    if (stored.reviewId !== review.reviewId || stored.subjectDigest !== review.subjectDigest) throw new Error("response_mismatch");
    return stored;
  }, { method: "POST", headers: { "content-type": "application/json" }, body });
}

/**
 * Export needs the API's current approval for this use and a review that shows it for this exact evidence. The approval
 * binds `subjectDigest`; a new review or replay changes only `bundleDigest`, which never makes an approval stale.
 */
export function exportGate(view: Pick<SubjectReviews, "states" | "reviews" | "subjectDigest">, scope: ReviewScope): { allowed: boolean; state: PrintedState } {
  const state = view.states[scope];
  if (state === "approved" && !view.reviews.some((review) => review.scope === scope && review.state === "approved" && review.subjectDigest === view.subjectDigest)) {
    return { allowed: false, state: refusal("review-inconsistent", "Approval not shown", "The API reports an approval but returned no review that gives it. Export is blocked.") };
  }
  return { allowed: STATE_TEXT[state].exportAllowed, state: STATE_TEXT[state] };
}

/** States the #98 board brief draws that #1264 cannot return; listed, not faked. */
export const UNSUPPORTED_REVIEW_STATES = [
  { id: "changes-requested", missing: "#1264 records approve or reject only; no changes-requested decision exists." },
  { id: "changed-item", missing: "A review keeps one digest of the evidence, so the API cannot name which record changed." },
  { id: "ai-suggestion", missing: "No AI review or finding is recorded for a bundle (#1295 out of scope)." },
  { id: "reviewer-assignment-edit", missing: "Reviewers are named when the review is requested; no route reassigns them." },
] as const;
