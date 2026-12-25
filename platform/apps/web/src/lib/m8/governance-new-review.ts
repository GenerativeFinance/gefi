import { z } from "zod";
import type { ActionOutcome } from "./governance-actions";
import { approvalsNotCounted, type ReviewRecord } from "./governance-review";

/**
 * A new review of the same model and intended use, opened from an earlier record. The owner API stores no link
 * between the two and has no list of reviews, so an unconfirmed answer is reported as exactly that.
 */
const uuid = z.uuid();
const REASON_LIMIT = 2048;
const REVIEWER_LIMIT = 10;

/** Stale, rejected, or approved by everyone without the service counting it. An ordinary blocked review needs its evidence first. */
export const offersNewReview = (record: Parameters<typeof approvalsNotCounted>[0]) =>
  record.effectiveStatus === "stale" || record.effectiveStatus === "rejected" || approvalsNotCounted(record);

export type NewReviewField = "artifactId" | "reviewers" | "reason";
export type NewReviewBody = { modelId: string; artifactId: string; intendedUse: string; reviewerIds: string[]; reason: string };

export const earlierReviewText = (id: string) => `Earlier review: ${id}.`;

/** The exact request, or the first field to correct. The page does not know who is signed in, so the service checks self-review. */
export function newReviewRequest(record: Pick<ReviewRecord, "review">, input: { artifactId: string; reviewers: string; reason: string }):
  { path: string; body: NewReviewBody } | { field: NewReviewField; error: string } {
  const artifactId = input.artifactId.trim().toLowerCase();
  if (!uuid.safeParse(artifactId).success) return { field: "artifactId", error: "Enter the full artifact ID." };
  const reviewerIds = input.reviewers.split(/[\s,]+/).filter(Boolean).map(id => id.toLowerCase());
  if (!reviewerIds.length) return { field: "reviewers", error: "Enter at least one reviewer member ID." };
  if (reviewerIds.length > REVIEWER_LIMIT) return { field: "reviewers", error: `Name ${REVIEWER_LIMIT} reviewers or fewer.` };
  if (reviewerIds.some(id => !uuid.safeParse(id).success)) return { field: "reviewers", error: "Enter each reviewer as a full member ID, separated by commas or spaces." };
  if (new Set(reviewerIds).size !== reviewerIds.length) return { field: "reviewers", error: "Name each reviewer once." };
  const reason = input.reason.trim();
  if (!reason) return { field: "reason", error: "Enter a reason. It is recorded with the new review." };
  if (reason.length > REASON_LIMIT) return { field: "reason", error: `Keep the reason to ${REASON_LIMIT} characters or fewer.` };
  return { path: "/api/control/v1/governance/reviews",
    body: { modelId: record.review.modelId, artifactId, intendedUse: record.review.scope.intendedUse, reviewerIds, reason } };
}

const created = z.object({
  review: z.object({
    id: uuid, modelId: z.string(), artifactId: z.string(), reviewerIds: z.array(z.string()), reason: z.string(),
    scope: z.object({ intendedUse: z.string() }),
  }),
  effectiveStatus: z.enum(["pending", "approved", "rejected", "stale", "blocked", "findings_open"]),
});

/** Codes the service returns before it stores anything. */
const refusals: Record<string, string> = {
  independent_current_reviewers_required: "Each reviewer must be a different current member whose role can review, and cannot be the person who submits this request. No review was requested.",
  stale_artifact: "This artifact belongs to an earlier version of the model. Enter the artifact of the current model version. No review was requested.",
  owned_artifact_required: "The service found no such artifact for this model in your organization. No review was requested.",
  review_submitter_required: "Your organization role cannot request a review. An owner, admin, analyst or developer can. No review was requested.",
  permission_denied: "Your organization role cannot request a review. An owner, admin, analyst or developer can. No review was requested.",
  authenticated_governance_required: "An authenticated session is required. Sign in through the configured service before you retry. No review was requested.",
  evidence_adapter_unavailable: "The evidence service is unavailable, so no review was requested. Retry when it is available.",
  invalid_governance_input: "The service rejected the submitted fields. No review was requested.",
};

export type NewReviewOutcome = ActionOutcome & { reviewId?: string };

/** Only a 201 that names a different review with the same submitted fields counts as recorded. */
export function newReviewOutcome(earlierId: string, sent: NewReviewBody, status: number | null, body: unknown): NewReviewOutcome {
  const unknown: NewReviewOutcome = { tone: "unknown",
    message: "The service did not confirm this request. A new review may or may not have been recorded, and this service has no list of reviews to check. Your text is kept. Sending it again can create a second review." };
  if (status === 201) {
    const parsed = created.safeParse(body);
    if (!parsed.success) return unknown;
    const { review, effectiveStatus } = parsed.data;
    const returned = [review.modelId, review.artifactId, review.scope.intendedUse, review.reason, ...review.reviewerIds];
    const requested = [sent.modelId, sent.artifactId, sent.intendedUse, sent.reason, ...sent.reviewerIds];
    if (review.id === earlierId || JSON.stringify(returned) !== JSON.stringify(requested)) return unknown;
    return effectiveStatus === "blocked"
      ? { tone: "recorded", reviewId: review.id, title: "Recorded, but blocked",
          message: `The service recorded review ${review.id} as blocked, because required evidence or permission is unavailable or failed. It cannot be approved in that state. The evidence is part of its scope, so once the evidence changes this review becomes stale and another request is needed.` }
      : { tone: "recorded", reviewId: review.id, title: "New review recorded",
          message: `The service recorded review ${review.id}. No earlier decision was copied, and review ${earlierId} is unchanged.` };
  }
  if (status === null) return unknown;
  const code = typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : null;
  if (code && Object.hasOwn(refusals, code)) return { tone: "refused", title: "Request refused", message: refusals[code] };
  if (status === 401) return { tone: "refused", title: "Request refused", message: refusals.authenticated_governance_required };
  if (status === 403) return { tone: "refused", title: "Request refused", message: "The service refused this request for your current membership or project access. No review was requested." };
  if (status === 400 || status === 413) return { tone: "refused", title: "Request refused", message: refusals.invalid_governance_input };
  return unknown;
}
