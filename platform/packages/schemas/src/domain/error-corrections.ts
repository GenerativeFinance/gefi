/** Offline reference for #1556: find every use of a wrong figure, hold it, correct it under review and track notices.
 * It holds no contact details, sends nothing and changes no stored record. */
import { z } from "zod";
import { Digest, Id, Timestamp, digest, immutable } from "./common";

export const nodeKinds = ["source", "model", "run", "review", "report", "application", "schedule", "recipient_copy"] as const;
const Node = z.strictObject({ id: Id, kind: z.enum(nodeKinds), projectId: Id, artifactDigest: Digest, dependsOn: z.array(Id) });
export type DependencyNode = z.infer<typeof Node>;

function dependents(byId: ReadonlyMap<string, DependencyNode>): Map<string, string[]> {
  const users = new Map<string, string[]>();
  for (const n of byId.values()) for (const id of new Set(n.dependsOn)) { const list = users.get(id); if (list) list.push(n.id); else users.set(id, [n.id]); }
  return users;
}

function graph(input: unknown): Map<string, DependencyNode> {
  const nodes = z.array(Node).parse(input);
  const byId = new Map(nodes.map(n => [n.id, n]));
  if (byId.size !== nodes.length) throw new Error("node_duplicate");
  if (nodes.some(n => n.dependsOn.some(id => !byId.has(id)))) throw new Error("dependency_missing");
  // Take away nodes whose dependencies are all gone. Whatever is left depends on itself.
  const waiting = new Map(nodes.map(n => [n.id, new Set(n.dependsOn).size]));
  const ready = nodes.filter(n => n.dependsOn.length === 0).map(n => n.id), users = dependents(byId);
  for (const id of ready) for (const user of users.get(id) ?? []) { const left = waiting.get(user)! - 1; waiting.set(user, left); if (left === 0) ready.push(user); }
  if (ready.length !== nodes.length) throw new Error("dependency_cycle");
  return byId;
}

/** Everything that depends on the origin, directly or not, in id order. An index that is incomplete is refused. */
export function affectedBy(nodeInput: unknown, originId: string): DependencyNode[] {
  const byId = graph(nodeInput);
  if (!byId.has(originId)) throw new Error("origin_unknown");
  const users = dependents(byId), affected = new Set([originId]);
  for (const id of affected) users.get(id)?.forEach(user => affected.add(user));
  affected.delete(originId);
  return [...affected].sort().map(id => byId.get(id)!);
}

export const ErrorCase = z.strictObject({
  id: Id, originId: Id,
  /** `later_revision`: the figure was right for what was known then. It is not an error and recalls nothing. */
  cause: z.enum(["source_error", "arithmetic_defect", "later_revision"]),
  occurredAt: Timestamp, discoveredAt: Timestamp, containedAt: Timestamp.nullable(),
  materiality: z.enum(["material", "not_material", "undetermined"]), authorityId: Id, notify: z.boolean(), notifyReason: z.string().min(1),
}).refine(c => Date.parse(c.occurredAt) <= Date.parse(c.discoveredAt) && (c.containedAt === null || Date.parse(c.discoveredAt) <= Date.parse(c.containedAt)), "times are out of order");
export type ErrorCase = z.infer<typeof ErrorCase>;

export type Hold = { nodeId: string; kind: DependencyNode["kind"]; projectId: string; artifactDigest: string; action: "hold" | "keep" };
/** The wrong artifact itself is held first, then everything that depends on it. */
export function assessError(caseInput: unknown, nodeInput: unknown) {
  const error = ErrorCase.parse(caseInput);
  const dependent = affectedBy(nodeInput, error.originId);
  const affected = [z.array(Node).parse(nodeInput).find(n => n.id === error.originId)!, ...dependent];
  const recall = error.cause !== "later_revision";
  return { recall, holds: affected.map((n): Hold => ({ nodeId: n.id, kind: n.kind, projectId: n.projectId, artifactDigest: n.artifactDigest, action: recall ? "hold" : "keep" })),
    minutesToContainment: error.containedAt === null ? null : Math.floor((Date.parse(error.containedAt) - Date.parse(error.discoveredAt)) / 60_000) };
}

const Amount = z.string().regex(/^(0|-?[1-9][0-9]{0,29})$/);
const Correction = z.strictObject({
  caseId: Id, nodeId: Id, originalDigest: Digest, revisedDigest: Digest, reason: z.string().min(1), preparedBy: Id, approvedBy: Id, approvedAt: Timestamp,
  changes: z.array(z.strictObject({ figureId: Id, currency: z.string().regex(/^[A-Z]{3}$/), originalMinor: Amount, revisedMinor: Amount })).min(1),
  originalDecision: z.string().min(1), revisedDecision: z.string().min(1),
});
export type IssuedCorrection = z.infer<typeof Correction> & { correctionDigest: string; deltas: { figureId: string; currency: string; deltaMinor: string }[] };

/** A correction names the exact held artifact and is approved by somebody other than its preparer. */
export async function issueCorrection(input: unknown, holds: readonly Hold[]): Promise<IssuedCorrection> {
  const c = Correction.parse(input);
  const held = holds.find(h => h.nodeId === c.nodeId && h.action === "hold");
  if (!held) throw new Error("not_held");
  if (held.artifactDigest !== c.originalDigest) throw new Error("original_mismatch");
  if (c.preparedBy === c.approvedBy) throw new Error("approval_not_independent");
  if (c.originalDigest === c.revisedDigest || c.changes.every(x => x.originalMinor === x.revisedMinor)) throw new Error("nothing_changed");
  if (new Set(c.changes.map(x => x.figureId)).size !== c.changes.length) throw new Error("figure_duplicate");
  return immutable({ ...c, deltas: c.changes.map(x => ({ figureId: x.figureId, currency: x.currency, deltaMinor: (BigInt(x.revisedMinor) - BigInt(x.originalMinor)).toString() })),
    correctionDigest: await digest("financial-correction", c) }) as IssuedCorrection;
}

/** What a reader gets for an artifact now. The original stays readable as history, never as the current result. */
export function currentAccess(holds: readonly Hold[], corrections: readonly IssuedCorrection[], nodeId: string, artifactDigest: string) {
  const hold = holds.find(h => h.nodeId === nodeId);
  // Only a correction of the held artifact answers this hold. An earlier one may be what was found wrong now.
  const fixed = corrections.filter(c => c.nodeId === nodeId && c.originalDigest === hold?.artifactDigest).at(-1);
  if (!hold || hold.action === "keep") return { status: "current" as const, serve: artifactDigest };
  if (fixed?.revisedDigest === artifactDigest) return { status: "corrected" as const, serve: artifactDigest };
  if (fixed && hold.artifactDigest === artifactDigest) return { status: "superseded" as const, serve: null, replacedBy: fixed.revisedDigest, reason: fixed.reason };
  return { status: "held" as const, serve: null };
}

const Notice = z.strictObject({ noticeId: Id, recipientRef: Id, at: Timestamp, event: z.enum(["queued", "delivery_failed", "unreachable", "acknowledged", "offline_copy_reported"]) });
export type NoticeEvent = z.infer<typeof Notice>;
/** The state of each recipient's latest notice in the test inbox. Only their own acknowledgment of that notice counts as one. */
export function noticeStatus(input: unknown, recipientRefs: readonly string[]) {
  const events = z.array(Notice).parse(input);
  if (events.some(e => !recipientRefs.includes(e.recipientRef))) throw new Error("recipient_unknown");
  return [...recipientRefs].sort().map(recipientRef => {
    const own = events.filter(e => e.recipientRef === recipientRef).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    // The latest notice is the one that began last. Reading an earlier one says nothing about it.
    const noticeId = [...new Set(own.map(e => e.noticeId))].at(-1), latest = own.filter(e => e.noticeId === noticeId);
    const delivery = latest.filter(e => e.event !== "offline_copy_reported").at(-1);
    const acknowledged = latest.some(e => e.event === "acknowledged");
    return { recipientRef, state: acknowledged ? "acknowledged" as const : delivery?.event ?? "not_notified" as const, offlineCopy: own.some(e => e.event === "offline_copy_reported") };
  });
}

const Closure = z.strictObject({
  ledgerDifferenceMinor: Amount, outstandingOwners: z.array(Id), impactReportDigest: Digest.nullable(), regressionCaseId: Id.nullable(),
  classifications: z.array(z.strictObject({ nodeId: Id, reviewerId: Id, usedWrongFigure: z.boolean() })),
  applicationResponses: z.array(z.strictObject({ nodeId: Id, response: z.enum(["amend", "withdraw", "no_change_needed"]), decidedBy: Id })),
});
/** Everything still open before the case can close. An empty list means it can. */
export function closureGaps(caseInput: unknown, holds: readonly Hold[], corrections: readonly IssuedCorrection[], notices: ReturnType<typeof noticeStatus>, input: unknown): string[] {
  const error = ErrorCase.parse(caseInput), c = Closure.parse(input), gaps: string[] = [];
  if (error.containedAt === null) gaps.push("not_contained");
  if (error.materiality === "undetermined") gaps.push("materiality_undetermined");
  if (c.ledgerDifferenceMinor !== "0") gaps.push("ledger_not_reconciled");
  if (c.impactReportDigest === null) gaps.push("impact_report_missing");
  if (c.regressionCaseId === null) gaps.push("regression_case_missing");
  c.outstandingOwners.forEach(id => gaps.push(`owner_outstanding:${id}`));
  for (const h of holds) {
    const classified = c.classifications.filter(x => x.nodeId === h.nodeId);
    if (classified.length !== 1) gaps.push(`unclassified:${h.nodeId}`);
    if (h.action === "hold" && classified[0]?.usedWrongFigure !== false && (h.kind === "report" || h.kind === "run") && !corrections.some(x => x.nodeId === h.nodeId && x.caseId === error.id)) gaps.push(`uncorrected:${h.nodeId}`);
    if (h.action === "hold" && h.kind === "application" && !c.applicationResponses.some(x => x.nodeId === h.nodeId)) gaps.push(`application_response_missing:${h.nodeId}`);
  }
  if (error.notify && !notices.length && holds.some(h => h.action === "hold" && h.kind === "recipient_copy")) gaps.push("notices_missing");
  if (error.notify) notices.filter(n => n.state !== "acknowledged" && n.state !== "unreachable").forEach(n => gaps.push(`notice_open:${n.recipientRef}`));
  return gaps.sort();
}
