/**
 * Evidence-bundle review states for valuation and runway runs (#1295), over the review model #1264 specifies.
 *
 * Status: provisional. #1264 has not merged, so no route returns these answers yet. The codes and derived states
 * below are the ones #1264's acceptance criteria name; an answer outside them prints its raw code under
 * "Unrecognised answer" rather than being mapped to a state the API did not return. AI suggestions and human
 * decisions are kept apart: only a decision by a person is a decision.
 */

/** Derived review states #1264 computes at read time against the current subject digest. */
export const REVIEW_STATES = ["none", "pending", "approved", "rejected", "stale"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export type PrintedState = { id: string; title: string; meaning: string; exportAllowed: boolean };

const STATE_TEXT: Record<ReviewState, PrintedState> = {
  none: { id: "review-none", title: "Not sent for review", meaning: "No review has been requested for this evidence bundle.", exportAllowed: false },
  pending: { id: "review-pending", title: "Review pending", meaning: "Assigned reviewers have not all decided. Nothing can be exported yet.", exportAllowed: false },
  approved: { id: "review-approved", title: "Approved for this bundle digest", meaning: "A current approval covers exactly this bundle digest. Export is allowed.", exportAllowed: true },
  rejected: { id: "review-rejected", title: "Rejected", meaning: "A reviewer rejected this bundle, with the reason shown. Nothing can be exported.", exportAllowed: false },
  stale: { id: "review-stale", title: "Stale · a new review is required", meaning: "A record the approval covered has changed since the decision. Export is blocked.", exportAllowed: false },
};

/** Refusal codes #1264 names for a decision. Each prints its own state; none reuses another's message. */
export const DECISION_REFUSALS: Record<string, PrintedState> = {
  reviewer_is_requester: { id: "refused-requester", title: "You requested this review",
    meaning: "The person who requested a review cannot decide it. Ask an assigned reviewer.", exportAllowed: false },
  reviewer_is_run_creator: { id: "refused-run-creator", title: "You created this run",
    meaning: "The person who created the run cannot review its result. Ask an assigned reviewer.", exportAllowed: false },
  reviewer_not_a_person: { id: "refused-not-a-person", title: "Decisions need a signed-in person",
    meaning: "An AI tool, job or service principal cannot record a review decision. A person must decide.", exportAllowed: false },
};

export function printedReviewState(state: string): PrintedState {
  if ((REVIEW_STATES as readonly string[]).includes(state)) return STATE_TEXT[state as ReviewState];
  return { id: "review-unrecognised", title: "Unrecognised answer", meaning: `The API returned "${state}", which this page does not know. Nothing is assumed.`, exportAllowed: false };
}

export function printedRefusal(code: string): PrintedState {
  return DECISION_REFUSALS[code] ?? { id: "refused-unrecognised", title: "Decision refused",
    meaning: `The API refused the decision with "${code}". No decision was recorded.`, exportAllowed: false };
}

export type Decision = "approve" | "reject";

/** A decision is sent only with a reason. The reason is the reviewer's own words; it is never generated. */
export function decisionBody(decision: Decision, reason: string, subjectDigest: string) {
  const text = reason.trim();
  if (!text) throw new Error("decision_reason_required");
  if (text.length > 2000) throw new Error("decision_reason_too_long");
  if (!/^[a-f0-9]{64}$/.test(subjectDigest)) throw new Error("subject_digest_invalid");
  return { decision, reason: text, subjectDigest };
}

export type Approval = { state: string; subjectDigest: string; changedItem?: string | null };

/**
 * Export follows the approval's binding. The approval binds `subjectDigest` (bundle items 1 to 10 and 12, #1262);
 * adding a review or replay record changes only `bundleDigest`, which therefore never makes the approval stale.
 */
export function exportGate(approval: Approval | null, current: { subjectDigest: string; bundleDigest?: string }) {
  if (!approval) return { allowed: false, state: STATE_TEXT.none, changedItem: null } as const;
  const printed = printedReviewState(approval.state);
  if (approval.state === "stale" || (approval.state === "approved" && approval.subjectDigest !== current.subjectDigest)) {
    const changedItem = approval.changedItem ?? null;
    return { allowed: false, state: STATE_TEXT.stale, changedItem,
      changed: changedItem ? `Changed since approval: ${changedItem}` : "Changed since approval: the API did not name the item" } as const;
  }
  return { allowed: printed.exportAllowed, state: printed, changedItem: null } as const;
}

/** States the #98 board draws that #1264 cannot return; listed, not faked. */
export const UNSUPPORTED_REVIEW_STATES = [
  { id: "changes-requested", missing: "#1264 records approve or reject only; no changes-requested decision exists." },
  { id: "ai-suggestion", missing: "No AI review or finding is recorded for a bundle (#1295 out of scope)." },
  { id: "reviewer-assignment-edit", missing: "#1264 names reviewers at creation; no reassignment route is specified." },
  { id: "refused-live-scope", missing: "#1264 refuses a live scope but names no code for it; until it does the refusal prints as unrecognised." },
] as const;
