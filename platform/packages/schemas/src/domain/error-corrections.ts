/** Offline reference for #1556: find every use of a wrong figure, hold it, correct it under review and track notices.
 * It holds no contact details, sends nothing and changes no stored record. */
import { z } from "zod";
import { Digest, Id, Timestamp, digest, immutable } from "./common";

export const nodeKinds = ["source", "model", "run", "review", "report", "application", "schedule", "recipient_copy"] as const;
const Node = z.strictObject({ id: Id, kind: z.enum(nodeKinds), projectId: Id, artifactDigest: Digest, dependsOn: z.array(Id) });
export type DependencyNode = z.infer<typeof Node>;

function graph(input: unknown): Map<string, DependencyNode> {
  const nodes = z.array(Node).parse(input);
  const byId = new Map(nodes.map(n => [n.id, n]));
  if (byId.size !== nodes.length) throw new Error("node_duplicate");
  if (nodes.some(n => n.dependsOn.some(id => !byId.has(id)))) throw new Error("dependency_missing");
  const state = new Map<string, "open" | "done">();
  const visit = (id: string): void => {
    if (state.get(id) === "done") return;
    if (state.get(id) === "open") throw new Error("dependency_cycle");
    state.set(id, "open"); byId.get(id)!.dependsOn.forEach(visit); state.set(id, "done");
  };
  byId.forEach((_, id) => visit(id));
  return byId;
}

/** Everything that depends on the origin, directly or not, in id order. An index that is incomplete is refused. */
export function affectedBy(nodeInput: unknown, originId: string): DependencyNode[] {
  const byId = graph(nodeInput);
  if (!byId.has(originId)) throw new Error("origin_unknown");
  const affected = new Set([originId]);
  for (let size = 0; size !== affected.size;) { size = affected.size; for (const n of byId.values()) if (n.dependsOn.some(id => affected.has(id))) affected.add(n.id); }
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
export function assessError(caseInput: unknown, nodeInput: unknown) {
  const error = ErrorCase.parse(caseInput);
  const affected = affectedBy(nodeInput, error.originId);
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
  const fixed = corrections.filter(c => c.nodeId === nodeId).at(-1);
  if (!hold || hold.action === "keep") return { status: "current" as const, serve: artifactDigest };
  if (fixed?.revisedDigest === artifactDigest) return { status: "corrected" as const, serve: artifactDigest };
  if (fixed && hold.artifactDigest === artifactDigest) return { status: "superseded" as const, serve: null, replacedBy: fixed.revisedDigest, reason: fixed.reason };
  return { status: "held" as const, serve: null };
}

const Notice = z.strictObject({ noticeId: Id, recipientRef: Id, at: Timestamp, event: z.enum(["queued", "delivery_failed", "unreachable", "acknowledged", "offline_copy_reported"]) });
export type NoticeEvent = z.infer<typeof Notice>;
/** The latest state for each recipient in the test inbox. Only their own acknowledgment counts as one. */
export function noticeStatus(input: unknown, recipientRefs: readonly string[]) {
  const events = z.array(Notice).parse(input);
  if (events.some(e => !recipientRefs.includes(e.recipientRef))) throw new Error("recipient_unknown");
  return [...recipientRefs].sort().map(recipientRef => {
    const own = events.filter(e => e.recipientRef === recipientRef).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const delivery = own.filter(e => e.event !== "offline_copy_reported").at(-1);
    const acknowledged = own.some(e => e.event === "acknowledged");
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
  if (error.notify) notices.filter(n => n.state !== "acknowledged" && n.state !== "unreachable").forEach(n => gaps.push(`notice_open:${n.recipientRef}`));
  return gaps.sort();
}
