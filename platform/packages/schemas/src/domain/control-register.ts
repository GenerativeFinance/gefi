/** Offline reference for #1555: scoped obligations, the controls that answer them, and cases for failed tests.
 * It records reviewers' judgements. It decides no legal applicability and is not a certification. */
import { z } from "zod";
import { Digest, Id, immutable } from "./common";

const Day = z.iso.date();
const Text = z.string().min(1).max(500);
export const Obligation = z.strictObject({
  id: Id, entityId: Id, activity: Id, region: Id, framework: Id, version: Id, effectiveFrom: Day, reference: z.url(),
  applicability: z.enum(["in_scope", "excluded", "unknown"]), rationale: Text.nullable(), reviewerId: Id.nullable(), nextReviewOn: Day.nullable(),
}).refine(o => o.applicability === "unknown" || (o.rationale !== null && o.reviewerId !== null && o.nextReviewOn !== null), "a decided applicability needs a rationale, reviewer and next review");
export type Obligation = z.infer<typeof Obligation>;
const Evidence = z.strictObject({ id: Id, version: Id, sha256: Digest, collectedOn: Day, validUntil: Day });
const Exception = z.strictObject({ reason: Text, approverId: Id, expiresOn: Day });
export const Control = z.strictObject({
  id: Id, obligationIds: z.array(Id).min(1), ownerId: Id, procedure: Text, population: Text, dueOn: Day,
  requiredEvidence: z.array(Id).min(1), evidence: z.array(Evidence),
  test: z.strictObject({ on: Day, testerId: Id, result: z.enum(["passed", "failed"]), sampled: z.number().int().positive(), exceptions: z.number().int().nonnegative() }).nullable(),
  exception: Exception.nullable(),
}).refine(c => !c.exception || c.exception.approverId !== c.ownerId, "the owner cannot approve their own exception")
  .refine(c => !c.test || c.test.testerId !== c.ownerId, "the owner cannot test their own control")
  .refine(c => !c.test || (c.test.exceptions <= c.test.sampled && (c.test.result === "passed") === (c.test.exceptions === 0)), "result and exceptions disagree");
export type Control = z.infer<typeof Control>;

export type ControlState = { controlId: string; ownerId: string; state: "supported" | "failed" | "excepted" | "unresolved"; gaps: string[] };
export function controlState(input: unknown, today: string): ControlState {
  const c = Control.parse(input); Day.parse(today);
  const gaps = c.requiredEvidence.flatMap(id => {
    const items = c.evidence.filter(e => e.id === id && e.collectedOn <= today);
    return !items.length ? [`evidence_missing:${id}`] : items.some(e => today < e.validUntil) ? [] : [`evidence_expired:${id}`];
  });
  if (!c.test) gaps.push(today > c.dueOn ? "test_overdue" : "test_not_done");
  else if (c.test.on > today) gaps.push("test_in_future");
  if (c.test?.result === "failed") gaps.push("test_failed");
  const excepted = c.exception !== null && today < c.exception.expiresOn;
  if (c.exception !== null && !excepted) gaps.push("exception_expired");
  // An approved exception is shown as one. It never turns a gap into support.
  return { controlId: c.id, ownerId: c.ownerId, gaps: gaps.sort(), state: !gaps.length ? "supported" : excepted ? "excepted" : c.test?.result === "failed" ? "failed" : "unresolved" };
}

export type ScopeGrant = { entityIds: readonly string[]; revokedOn: string | null };
/** The matrix one reader may see. Rows outside the grant are absent and are not counted. */
export function controlMatrix(obligationInput: unknown, controlInput: unknown, today: string, grant: ScopeGrant) {
  const obligations = z.array(Obligation).parse(obligationInput), controls = z.array(Control).parse(controlInput);
  if (new Set(obligations.map(o => o.id)).size !== obligations.length || new Set(controls.map(c => c.id)).size !== controls.length) throw new Error("identity_duplicate");
  if (controls.some(c => c.obligationIds.some(id => !obligations.some(o => o.id === id)))) throw new Error("obligation_unknown");
  if (grant.revokedOn !== null && today >= grant.revokedOn) throw new Error("not_found");
  const states = new Map(controls.map(c => [c.id, controlState(c, today)]));
  return obligations.filter(o => grant.entityIds.includes(o.entityId)).map(o => {
    const mapped = controls.filter(c => c.obligationIds.includes(o.id)).map(c => states.get(c.id)!);
    const reviewDue = o.nextReviewOn !== null && today >= o.nextReviewOn;
    const status = o.applicability === "excluded" && !reviewDue ? "excluded" as const : o.applicability === "unknown" || reviewDue ? "applicability_open" as const
      : today < o.effectiveFrom ? "not_yet_effective" as const : !mapped.length ? "no_control" as const : mapped.every(m => m.state === "supported") ? "evidence_complete" as const : "gap" as const;
    return { obligationId: o.id, entityId: o.entityId, framework: o.framework, version: o.version, status, controls: mapped };
  });
}
/** Someone is asked for one piece of evidence by a day. It is answered by evidence put on file later that is valid on that day. */
export type EvidenceRequest = { id: string; controlId: string; evidenceId: string; assigneeId: string; dueOn: string; note: string; askedBy: string; at: string;
  answer: { version: string; by: string; on: string } | null; /** Why nobody waits for it any more. */ ended: "withdrawn" | "not_needed" | "asked_again" | null; endReason: string | null };
export const requestState = (request: Pick<EvidenceRequest, "answer" | "ended" | "dueOn">, today: string) =>
  request.ended ?? (request.answer ? request.answer.on > request.dueOn ? "answered_late" as const : "answered" as const : today > request.dueOn ? "overdue" as const : "open" as const);
/** Evidence in the order it was collected, for the same reader. */
export const evidenceIndex = (obligations: unknown, controlInput: unknown, today: string, grant: ScopeGrant) => {
  const visible = new Set(controlMatrix(obligations, controlInput, today, grant).flatMap(r => r.controls.map(c => c.controlId)));
  return z.array(Control).parse(controlInput).filter(c => visible.has(c.id)).flatMap(c => c.evidence.map(e => ({ controlId: c.id, ...e })))
    .sort((a, b) => a.collectedOn < b.collectedOn ? -1 : a.collectedOn > b.collectedOn ? 1 : a.id < b.id ? -1 : 1);
};

const CaseEvent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("contain"), on: Day, actorId: Id, interimLimit: Text }),
  z.strictObject({ kind: z.literal("remediate"), on: Day, actorId: Id, evidenceSha256: Digest }),
  z.strictObject({ kind: z.literal("retest"), on: Day, actorId: Id, result: z.enum(["passed", "failed"]) }),
  z.strictObject({ kind: z.literal("close"), on: Day, actorId: Id, rationale: Text }),
  z.strictObject({ kind: z.literal("policy_revised"), on: Day, actorId: Id, policyRevision: Id }),
]);
export type RemediationCase = { id: string; controlId: string; policyRevision: string; materiality: "high" | "medium" | "low"; ownerId: string; dueOn: string;
  state: "open" | "contained" | "remediated" | "retested" | "closed"; events: z.infer<typeof CaseEvent>[] };

export function openCase(control: unknown, input: { id: string; policyRevision: string; materiality: RemediationCase["materiality"]; dueOn: string }): RemediationCase {
  const c = Control.parse(control);
  if (c.test?.result !== "failed") throw new Error("no_failed_test");
  return immutable({ id: Id.parse(input.id), controlId: c.id, policyRevision: Id.parse(input.policyRevision), materiality: input.materiality, ownerId: c.ownerId, dueOn: Day.parse(input.dueOn), state: "open", events: [] }) as RemediationCase;
}

/** Contain, remediate, retest, close, in that order. A failed retest or a policy revision reopens the case and keeps its history. */
export function advanceCase(item: RemediationCase, input: unknown): RemediationCase {
  const e = CaseEvent.parse(input), last = item.events.at(-1);
  if (last && e.on < last.on) throw new Error("event_out_of_order");
  const from = { contain: ["open"], remediate: ["contained"], retest: ["remediated"], close: ["retested"], policy_revised: ["open", "contained", "remediated", "retested", "closed"] }[e.kind];
  if (!from.includes(item.state)) throw new Error(`not_allowed_from_${item.state}`);
  if ((e.kind === "contain" || e.kind === "remediate") && e.actorId !== item.ownerId) throw new Error("owner_required");
  const remediator = [...item.events].reverse().find(x => x.kind === "remediate")?.actorId;
  if ((e.kind === "retest" || e.kind === "close") && (e.actorId === item.ownerId || e.actorId === remediator)) throw new Error("independence_required");
  if (e.kind === "policy_revised" && e.policyRevision === item.policyRevision) throw new Error("policy_unchanged");
  const state = e.kind === "contain" ? "contained" : e.kind === "remediate" ? "remediated" : e.kind === "retest" ? (e.result === "passed" ? "retested" : "contained") : e.kind === "close" ? "closed" : "open";
  return immutable({ ...item, state, policyRevision: e.kind === "policy_revised" ? e.policyRevision : item.policyRevision, events: [...item.events, e] }) as RemediationCase;
}
