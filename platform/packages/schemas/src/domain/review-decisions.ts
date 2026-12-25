/** Offline reference for #1551: several people decide on one exact result, and their conditions and dissent travel
 * with it. A record is append-only. It is not stored, and it grants no access. */
import { z } from "zod";
import { Digest, Id, Timestamp, canonical, digest, immutable } from "./common";

const Money = z.strictObject({ currency: z.string().regex(/^[A-Z]{3}$/), minor: z.string().regex(/^(0|[1-9][0-9]{0,17})$/) });
export const ReviewSubject = z.strictObject({
  runDigest: Digest, assumptionsDigest: Digest, evidenceDigest: Digest,
  attachments: z.array(z.strictObject({ id: Id, sha256: Digest })), requiredAttachments: z.array(Id),
  scope: Id, preparerIds: z.array(Id).min(1), revision: z.number().int().positive(),
});
export type ReviewSubject = z.infer<typeof ReviewSubject>;
export const ReviewPolicy = z.strictObject({
  revision: Id, approvalsRequired: z.number().int().min(1).max(20),
  /** `blocks`: a standing rejection or change request stops use. `recorded`: use may proceed, with the dissent attached. */
  dissent: z.enum(["blocks", "recorded"]),
});
const Reviewer = z.strictObject({ grantId: Id, reviewerId: Id, scope: Id, from: Timestamp, until: Timestamp, conflict: z.string().min(1).nullable() });
const Condition = z.strictObject({ id: Id, statement: z.string().min(1), dueAt: Timestamp, amount: Money });

const base = { id: Id, at: Timestamp, actorId: Id };
export const ReviewEvent = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal("decide"), grantId: Id, subjectDigest: Digest,
    decision: z.enum(["approve", "approve_with_conditions", "request_changes", "reject"]), rationaleRef: Id, conditions: z.array(Condition) }),
  z.strictObject({ ...base, kind: z.literal("retract"), grantId: Id }),
  z.strictObject({ ...base, kind: z.literal("evidence_for_condition"), grantId: Id, conditionId: Id, occurredAt: Timestamp, amount: Money, evidenceDigest: Digest }),
  z.strictObject({ ...base, kind: z.literal("revoke_grant"), grantId: Id }),
  z.strictObject({ ...base, kind: z.literal("reassign"), fromGrantId: Id, to: Reviewer }),
  z.strictObject({ ...base, kind: z.literal("withdraw_submission") }),
  z.strictObject({ ...base, kind: z.literal("supersede"), bySubjectDigest: Digest }),
]);
export type ReviewEvent = z.infer<typeof ReviewEvent>;
type Decision = Extract<ReviewEvent, { kind: "decide" }>;
export type ReviewResult = "recorded" | "duplicate" | "event_invalid" | "event_id_conflict" | "event_out_of_order" | "review_closed"
  | "grant_unknown" | "grant_inactive" | "grant_scope" | "self_review" | "reviewer_conflicted" | "stale_revision" | "attachment_missing"
  | "conditions_mismatch" | "condition_unknown" | "nothing_to_retract" | "already_decided" | "reviewer_already_assigned" | "actor_not_permitted";
export type ReviewRecord = {
  subject: ReviewSubject; subjectDigest: string; policy: z.infer<typeof ReviewPolicy>; administrators: string[];
  reviewers: z.infer<typeof Reviewer>[]; events: ReviewEvent[];
  /** Every attempt, including refused ones. */
  history: { eventId: string | null; actorId: string | null; at: string | null; result: ReviewResult }[];
};

export async function openReview(input: { subject: unknown; policy: unknown; reviewers: unknown; administrators: unknown }): Promise<ReviewRecord> {
  const subject = ReviewSubject.parse(input.subject);
  const reviewers = z.array(Reviewer).min(1).parse(input.reviewers);
  if (new Set(reviewers.map(r => r.grantId)).size !== reviewers.length || new Set(reviewers.map(r => r.reviewerId)).size !== reviewers.length) throw new Error("reviewer_duplicate");
  return immutable({ subject, subjectDigest: await digest("review-subject", subject), policy: ReviewPolicy.parse(input.policy),
    administrators: z.array(Id).parse(input.administrators), reviewers, events: [], history: [] }) as ReviewRecord;
}

const revokedAt = (record: ReviewRecord, grantId: string) => record.events.find(e => e.kind === "revoke_grant" && e.grantId === grantId)?.at ?? null;
const reassigned = (record: ReviewRecord, grantId: string) => record.events.some(e => e.kind === "reassign" && e.fromGrantId === grantId);
/** Each reviewer's standing decision: their latest, unless they retracted it. */
function standing(record: ReviewRecord): Decision[] {
  const latest = new Map<string, Decision>();
  for (const event of record.events) {
    if (event.kind === "decide") latest.set(event.grantId, event);
    if (event.kind === "retract") latest.delete(event.grantId);
  }
  return [...latest.values()];
}

function check(record: ReviewRecord, event: ReviewEvent): ReviewResult {
  if (record.events.some(e => e.kind === "withdraw_submission" || e.kind === "supersede")) return "review_closed";
  if (event.kind === "withdraw_submission") return record.subject.preparerIds.includes(event.actorId) ? "recorded" : "actor_not_permitted";
  if (event.kind === "supersede") return event.bySubjectDigest === record.subjectDigest ? "stale_revision"
    : record.administrators.includes(event.actorId) ? "recorded" : "actor_not_permitted";
  const grantId = event.kind === "reassign" ? event.fromGrantId : event.grantId;
  const grant = record.reviewers.find(r => r.grantId === grantId);
  if (!grant) return "grant_unknown";
  if (event.kind === "revoke_grant") return !record.administrators.includes(event.actorId) ? "actor_not_permitted" : revokedAt(record, grantId) ? "grant_inactive" : "recorded";
  if (event.kind === "reassign") {
    if (!record.administrators.includes(event.actorId)) return "actor_not_permitted";
    if (reassigned(record, grantId) || standing(record).some(d => d.grantId === grantId)) return "already_decided";
    if (record.reviewers.some(r => r.reviewerId === event.to.reviewerId || r.grantId === event.to.grantId)) return "reviewer_already_assigned";
    return "recorded";
  }
  if (grant.reviewerId !== event.actorId) return "actor_not_permitted";
  const at = Date.parse(event.at);
  if (revokedAt(record, grantId) || reassigned(record, grantId) || at < Date.parse(grant.from) || at >= Date.parse(grant.until)) return "grant_inactive";
  if (grant.scope !== record.subject.scope) return "grant_scope";
  if (record.subject.preparerIds.includes(event.actorId)) return "self_review";
  if (grant.conflict !== null) return "reviewer_conflicted";
  if (event.kind === "retract") return standing(record).some(d => d.grantId === grantId) ? "recorded" : "nothing_to_retract";
  if (event.kind === "evidence_for_condition") {
    return standing(record).some(d => d.conditions.some(c => c.id === event.conditionId)) && Date.parse(event.occurredAt) <= at ? "recorded" : "condition_unknown";
  }
  if (event.subjectDigest !== record.subjectDigest) return "stale_revision";
  const present = new Set(record.subject.attachments.map(a => a.id));
  const approving = event.decision === "approve" || event.decision === "approve_with_conditions";
  if (approving && !record.subject.requiredAttachments.every(id => present.has(id))) return "attachment_missing";
  const others = standing(record).filter(d => d.grantId !== grantId).flatMap(d => d.conditions.map(c => c.id));
  const ids = event.conditions.map(c => c.id);
  if ((event.decision === "approve_with_conditions") !== (ids.length > 0) || new Set([...ids, ...others]).size !== ids.length + others.length
    || event.conditions.some(c => Date.parse(c.dueAt) <= at)) return "conditions_mismatch";
  return "recorded";
}

/** Add one event. A refusal changes nothing except the history, so a concurrent reviewer's dissent is never lost. */
export function recordReview(record: ReviewRecord, input: unknown): { record: ReviewRecord; result: ReviewResult } {
  const parsed = ReviewEvent.safeParse(input);
  const event = parsed.success ? parsed.data : null;
  let result: ReviewResult = "event_invalid";
  if (event) {
    const previous = record.events.find(e => e.id === event.id);
    const last = record.events.at(-1);
    result = previous ? (canonical(previous) === canonical(event) ? "duplicate" : "event_id_conflict")
      : last && Date.parse(event.at) < Date.parse(last.at) ? "event_out_of_order" : check(record, event);
  }
  const accepted = event !== null && result === "recorded";
  const next: ReviewRecord = { ...record,
    reviewers: accepted && event.kind === "reassign" ? [...record.reviewers, event.to] : record.reviewers,
    events: accepted ? [...record.events, event] : record.events,
    history: [...record.history, { eventId: event?.id ?? null, actorId: event?.actorId ?? null, at: event?.at ?? null, result }] };
  return { record: immutable(next) as ReviewRecord, result };
}

export type ConditionState = { id: string; state: "met" | "open" | "expired" | "reassess"; dueAt: string; setBy: string };
export type DownstreamUse = {
  allowed: boolean;
  status: "pending" | "changes_requested" | "rejected" | "approved" | "conditions_open" | "reassessment_required" | "withdrawn" | "superseded" | "stale_revision";
  subjectDigest: string; policyRevision: string; scope: string;
  approvals: string[]; dissent: { reviewerId: string; decision: string; rationaleRef: string }[];
  conditions: ConditionState[]; outstanding: string[];
};

/** What a report, funding submission or export must carry, and whether it may use the result now. */
export function downstreamUse(record: ReviewRecord, subjectDigest: string, now: string): DownstreamUse {
  Timestamp.parse(now);
  const decisions = standing(record);
  const name = (grantId: string) => record.reviewers.find(r => r.grantId === grantId)!.reviewerId;
  const conditions = decisions.flatMap(d => d.conditions.map((c): ConditionState => {
    const evidence = record.events.slice(record.events.indexOf(d)).filter((e): e is Extract<ReviewEvent, { kind: "evidence_for_condition" }> => e.kind === "evidence_for_condition" && e.conditionId === c.id);
    // Late or for another amount is not the event that was approved. Only the reviewer who set the condition can clear that, by deciding again.
    const exact = evidence.every(e => canonical(e.amount) === canonical(c.amount) && Date.parse(e.occurredAt) <= Date.parse(c.dueAt));
    const state = evidence.length ? (exact ? "met" : "reassess") : Date.parse(now) > Date.parse(c.dueAt) ? "expired" : "open";
    return { id: c.id, state, dueAt: c.dueAt, setBy: name(d.grantId) };
  }));
  const approvals = decisions.filter(d => d.decision === "approve" || d.decision === "approve_with_conditions").map(d => name(d.grantId)).sort();
  const dissent = decisions.filter(d => d.decision === "reject" || d.decision === "request_changes")
    .map(d => ({ reviewerId: name(d.grantId), decision: d.decision, rationaleRef: d.rationaleRef }));
  const status = ((): DownstreamUse["status"] => {
    if (subjectDigest !== record.subjectDigest) return "stale_revision";
    if (record.events.some(e => e.kind === "supersede")) return "superseded";
    if (record.events.some(e => e.kind === "withdraw_submission")) return "withdrawn";
    if (record.policy.dissent === "blocks" && dissent.some(d => d.decision === "reject")) return "rejected";
    if (record.policy.dissent === "blocks" && dissent.length) return "changes_requested";
    if (approvals.length < record.policy.approvalsRequired) return "pending";
    if (conditions.some(c => c.state === "reassess" || c.state === "expired")) return "reassessment_required";
    return conditions.some(c => c.state === "open") ? "conditions_open" : "approved";
  })();
  const decided = new Set(decisions.map(d => d.grantId));
  const outstanding = record.reviewers.filter(r => !decided.has(r.grantId) && !reassigned(record, r.grantId) && !revokedAt(record, r.grantId)
    && r.conflict === null && !record.subject.preparerIds.includes(r.reviewerId)).map(r => r.reviewerId).sort();
  return { allowed: status === "approved", status, subjectDigest: record.subjectDigest, policyRevision: record.policy.revision,
    scope: record.subject.scope, approvals, dissent, conditions, outstanding };
}
