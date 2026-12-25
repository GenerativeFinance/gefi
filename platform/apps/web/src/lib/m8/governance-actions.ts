import { z } from "zod";
import { everyReviewerDecided } from "./governance-review";

/**
 * Review actions on one loaded governance record (#98). The browser does not
 * know the reader's assignment, so each form is offered where the record's
 * state allows it and the owner API decides. Every refusal is reported as that
 * refusal, and an unconfirmed response is never shown as a recorded action.
 */
export type ReviewAction = "finding" | "remediate" | "resolve" | "approve" | "reject";

type Event = { id: string; kind: string; actorId: string; reason: string; payload: Record<string, unknown> };
type Record_ = {
  review: { id: string; requestedBy: string; reviewerIds?: readonly string[] };
  decisions?: readonly { actorId: string; decision: "approve" | "reject"; createdAt: string }[];
  effectiveStatus: "pending" | "approved" | "rejected" | "stale" | "blocked" | "findings_open";
  events: Event[];
  openFindings: string[];
};

const uuid = z.uuid();
const reason = z.string().trim().min(1).max(2048);

export type NoticeAction = ReviewAction | "authorize" | "execute" | "request";

export const actionLabels: Record<NoticeAction, string> = {
  finding: "Record finding",
  remediate: "Record remediation",
  resolve: "Resolve finding",
  approve: "Record approval",
  reject: "Record rejection",
  authorize: "Authorize release",
  execute: "Execute release",
  request: "Request a new review",
};

/** Which forms the record's current state can accept. Authorization stays with the service. */
export function offeredActions(record: Record_) {
  const status = record.effectiveStatus;
  const findingsOpen = record.events
    .filter((event) => event.kind === "finding.opened" && record.openFindings.includes(event.id))
    .map((event) => ({
      id: event.id,
      reason: event.reason,
      ownerId: event.actorId,
      remediations: record.events.filter(
        (later) => later.kind === "finding.remediated" && later.payload.findingId === event.id,
      ),
    }));
  const open = status === "pending" || status === "findings_open";
  const { decisions, review: { reviewerIds } } = record;
  const allDecided = !!reviewerIds?.length && !!decisions && everyReviewerDecided({ review: { reviewerIds }, decisions });
  const decide = open && !allDecided;
  return {
    finding: status === "pending" || status === "findings_open" || status === "approved",
    findings: findingsOpen,
    approve: status === "pending" && decide,
    reject: decide,
    /** Replaces the decision form only; a finding can still be recorded. */
    decisionClosed: !open || !allDecided ? null
      : status === "pending"
        ? "Every assigned reviewer has already approved, and a recorded decision cannot be changed. The service does not count all of those approvals now. Restore the reviewer's access, or request a new review."
        : "Every assigned reviewer has already recorded a decision, and a recorded decision cannot be changed. The open findings can still be resolved by their owners.",
    closedReason:
      status === "stale"
        ? "This review is stale. Its scope no longer matches the current policy or evidence, so no new finding, remediation or decision can apply to it. Request a new review below."
        : status === "blocked"
          ? "Required evidence is unavailable or failed. Actions on this review stay closed until the evidence owner restores it."
          : status === "rejected"
            ? "This review was rejected. Recorded decisions are immutable; a new review can be requested below."
            : null,
  };
}

export type ActionInput = { action: ReviewAction; reason: string; findingId?: string; severity?: "blocking" | "advisory" };

/** The exact request for one action, or the input error to show beside the form. */
export function actionRequest(reviewId: string, input: ActionInput) {
  if (!uuid.safeParse(reviewId).success) return { error: "This review identifier is not valid." } as const;
  const why = reason.safeParse(input.reason);
  if (!why.success)
    return { error: input.reason.trim() ? "Keep the reason to 2048 characters or fewer." : "Enter a reason. It is recorded in the review history." } as const;
  const base = "/api/control/v1/governance/reviews/" + reviewId;
  if (input.action === "finding")
    return { path: base + "/findings", body: { severity: input.severity === "advisory" ? "advisory" : "blocking", reason: why.data } } as const;
  if (input.action === "remediate" || input.action === "resolve") {
    if (!uuid.safeParse(input.findingId).success) return { error: "Choose the finding this action applies to." } as const;
    return { path: base + "/remediation", body: { findingId: input.findingId, action: input.action, reason: why.data } } as const;
  }
  return { path: base + "/decisions", body: { decision: input.action, reason: why.data } } as const;
}

const refusals: Record<string, string> = {
  assigned_reviewer_required: "Only a reviewer assigned to this review can record a finding.",
  assigned_independent_reviewer_required: "Only an assigned reviewer who did not request this review can record a decision.",
  finding_owner_required: "Only the reviewer who opened this finding can resolve it.",
  review_submitter_required: "Only the person who requested this review can record remediation.",
  finding_scope_required: "That finding does not belong to this review.",
  review_scope_required: "Your current membership or assignment does not include this review.",
  authenticated_governance_required: "An authenticated session is required. Sign in through the configured service before retrying.",
  owned_artifact_required: "The reviewed model or artifact is no longer available in this organization.",
  immutable_decision: "You already recorded a different decision. Recorded decisions cannot be changed.",
  review_findings_open: "Approval was refused because blocking findings are open. The refusal was recorded in the history.",
  review_stale: "Approval was refused because the review is stale. The refusal was recorded in the history.",
  review_rejected: "Approval was refused because the review has been rejected. The refusal was recorded in the history.",
  review_blocked: "Approval was refused because required evidence is unavailable or failed. The refusal was recorded in the history.",
  evidence_adapter_unavailable: "The evidence service is unavailable, so nothing was recorded. Retry when it is available.",
  invalid_governance_input: "The service rejected the submitted fields. Nothing was recorded.",
  permission_denied: "Your organization role does not permit this review action. Nothing was recorded.",
};

export type ActionOutcome = {
  tone: "recorded" | "refused" | "unknown";
  message: string;
  /** Overrides the tone's default title when the outcome is more specific (e.g. a recorded blocked release). */
  title?: string;
};

const recordedText: Record<ReviewAction, string> = {
  finding: "Finding recorded.",
  remediate: "Remediation recorded. The finding stays open until its owner resolves it.",
  resolve: "Finding resolved by its owner.",
  approve: "Approval recorded for the submitted scope. Release still needs a separate authorization.",
  reject: "Rejection recorded.",
};

const recordedShape: Record<ReviewAction, z.ZodType> = {
  finding: z.object({ finding: z.object({ id: uuid, kind: z.literal("finding.opened") }).passthrough() }).passthrough(),
  remediate: z.object({ event: z.object({ id: uuid, kind: z.literal("finding.remediated") }).passthrough() }).passthrough(),
  resolve: z.object({ event: z.object({ id: uuid, kind: z.literal("finding.resolved") }).passthrough() }).passthrough(),
  approve: z.object({ decision: z.object({ id: uuid, kind: z.literal("decision.recorded"), payload: z.object({ decision: z.literal("approve") }).passthrough() }).passthrough() }).passthrough(),
  reject: z.object({ decision: z.object({ id: uuid, kind: z.literal("decision.recorded"), payload: z.object({ decision: z.literal("reject") }).passthrough() }).passthrough() }).passthrough(),
};

/**
 * Interpret one action response. Only a 2xx body that names the recorded event
 * counts as recorded; anything the service did not confirm is "unknown" and the
 * record is re-read before anyone retries.
 */
export function actionOutcome(action: ReviewAction, status: number | null, body: unknown, knownEventIds: readonly string[] = []): ActionOutcome {
  const unknown = {
    tone: "unknown",
    message:
      "The service did not confirm whether this action was recorded. The record has been re-read below; check its history before submitting again, because a repeated finding or remediation is recorded twice.",
  } as const;
  if (status === null) return unknown;
  if (status >= 200 && status < 300) {
    const parsed = recordedShape[action].safeParse(body);
    if (!parsed.success) return unknown;
    const recorded = (body as { decision?: { id: string } }).decision?.id;
    const repeat = recorded !== undefined && knownEventIds.includes(recorded);
    return { tone: "recorded", message: repeat ? "This decision was already recorded; nothing new was added." : recordedText[action] };
  }
  const code = typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : null;
  if (code && refusals[code]) return { tone: "refused", message: refusals[code] };
  if (status === 401) return { tone: "refused", message: refusals.authenticated_governance_required };
  if (status === 403) return { tone: "refused", message: "The service refused this action for your current membership or assignment. Nothing was recorded." };
  if (status === 400 || status === 413) return { tone: "refused", message: refusals.invalid_governance_input };
  // 5xx (including the web proxy's own control_api_unavailable) or an unexpected status: the request may have reached the owner.
  return unknown;
}
