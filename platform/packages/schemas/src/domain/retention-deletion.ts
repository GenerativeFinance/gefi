/** Offline reference for #1253: what to redact or delete, what a hold stops, and what a restored backup must still
 * refuse. The owner's #1257 answers are recorded below; counsel has not reviewed them. It deletes nothing itself. */
import { z } from "zod";
import { Digest, Id, Timestamp, digest, immutable } from "./common";

/** `project_ended` counts from the end of the record's project, so nothing expires while the project is active. */
export const RetentionRule = z.strictObject({ classId: Id, startsAt: z.enum(["record_created", "project_ended"]).optional(), retentionDays: z.number().int().positive(), atEnd: z.enum(["redact", "delete"]), allowedUses: z.array(Id) });
export const RetentionPolicy = z.strictObject({ revision: Id, legalReviewRef: Id.nullable(), rules: z.array(RetentionRule).min(1) })
  .refine(p => new Set(p.rules.map(r => r.classId)).size === p.rules.length, "a class has one rule");
export const StoredRecord = z.strictObject({ id: Id, tenantId: Id, projectId: Id.optional(), classId: Id.nullable(), createdAt: Timestamp, contentDigest: Digest, content: z.string().nullable(), derivedFrom: z.array(Id) });
export type StoredRecord = z.infer<typeof StoredRecord>;
const Hold = z.strictObject({ id: Id, tenantId: Id, recordId: Id, authorityId: Id, reason: z.string().min(1), placedAt: Timestamp, releasedAt: Timestamp.nullable() });
export type Hold = z.infer<typeof Hold>;
const Project = z.strictObject({ tenantId: Id, id: Id, endedAt: Timestamp.nullable() });
export type Project = z.infer<typeof Project>;
const DeletionRequest = z.strictObject({ id: Id, tenantId: Id, recordId: Id, requestedBy: Id, at: Timestamp });

/* ---------- The owner's answers of 23 December 2026 (#1257 rows 1 and 2) ---------- */

export const dataClasses = ["public", "confidential_financial", "personal"] as const;
export const dataOrigins = ["synthetic", "fictional", "public_source", "partner", "customer"] as const;
/** The only origins that may be held before #1287 records "go". */
const beforeGate: readonly (typeof dataOrigins)[number][] = ["synthetic", "fictional", "public_source"];
/** Days kept after a project ends. A deletion request takes effect earlier. */
export const graceDays = 90;

const Gate = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not_decided") }), z.strictObject({ state: z.literal("no_go"), recordRef: Id, decidedAt: Timestamp }),
  z.strictObject({ state: z.literal("go"), recordRef: Id, decidedAt: Timestamp }),
]);
const Offered = z.strictObject({ classId: z.string().nullable(), origin: z.string().nullable() });
export type DataAdmission = "admitted" | "record_class_missing" | "record_class_unknown" | "record_origin_missing" | "record_origin_unknown" | "gate_not_passed" | "legal_review_missing";
/** Whether a record may be held now. The class never opens the gate: a partner figure marked public is still a partner figure. */
export function admitData(input: unknown, gateInput: unknown, legalReviewRef: string | null, now: string): DataAdmission {
  const { classId, origin } = Offered.parse(input), gate = Gate.parse(gateInput), at = Date.parse(Timestamp.parse(now));
  if (classId === null) return "record_class_missing";
  if (!(dataClasses as readonly string[]).includes(classId)) return "record_class_unknown";
  if (origin === null) return "record_origin_missing";
  if (!(dataOrigins as readonly string[]).includes(origin)) return "record_origin_unknown";
  if ((beforeGate as readonly string[]).includes(origin)) return "admitted";
  if (gate.state !== "go" || Date.parse(gate.decidedAt) > at) return "gate_not_passed";
  return legalReviewRef === null ? "legal_review_missing" : "admitted";
}

/** The owner's retention rule for all three classes. Uses are an input: the owner has not listed them per class. */
export const ownerRetentionPolicy = (allowedUses: Partial<Record<(typeof dataClasses)[number], string[]>>, legalReviewRef: string | null = null) => RetentionPolicy.parse({
  revision: "owner-2026-12-23", legalReviewRef,
  rules: dataClasses.map(classId => ({ classId, startsAt: "project_ended", retentionDays: graceDays, atEnd: "delete", allowedUses: allowedUses[classId] ?? [] })),
});

/** What remains of a removed record. It keeps the digest that receipts refer to, and no content. */
export type Tombstone = { recordId: string; tenantId: string; contentDigest: string; state: "record_redacted" | "record_deleted"; cause: "retention" | "request"; causeId: string; at: string };
export type RetentionAudit = { kind: string; recordId: string; tenantId: string; causeId: string; at: string };
export type Vault = { records: StoredRecord[]; tombstones: Tombstone[]; audit: RetentionAudit[] };

const recordKey = (r: { tenantId: string }, id: string) => `${r.tenantId}\0${id}`;
export function openVault(input: unknown): Vault {
  const records = z.array(StoredRecord).parse(input), keys = new Set(records.map(r => recordKey(r, r.id)));
  if (keys.size !== records.length) throw new Error("record_duplicate");
  for (const r of records) {
    if (r.classId === null) throw new Error(`record_class_missing:${r.id}`);
    if (r.derivedFrom.some(id => !keys.has(recordKey(r, id)))) throw new Error(`lineage_missing:${r.id}`);
  }
  return { records, tombstones: [], audit: [] };
}

/** Whether a class allows a use. A record without a class or rule allows none. */
export function classAllows(record: StoredRecord, policyInput: unknown, use: string): "allowed" | "record_class_missing" | "class_rule_missing" | "class_forbids_use" {
  if (record.classId === null) return "record_class_missing";
  const rule = RetentionPolicy.parse(policyInput).rules.find(r => r.classId === record.classId);
  return !rule ? "class_rule_missing" : rule.allowedUses.includes(use) ? "allowed" : "class_forbids_use";
}

const held = (holds: readonly Hold[], r: StoredRecord, at: number) => holds.some(h => h.tenantId === r.tenantId && h.recordId === r.id && Date.parse(h.placedAt) <= at && (h.releasedAt === null || at < Date.parse(h.releasedAt)));
/** A record and everything made from it, inside one tenant. */
function withDerived(records: readonly StoredRecord[], tenantId: string, recordId: string): StoredRecord[] {
  const found = new Set([recordId]);
  for (let size = 0; size !== found.size;) { size = found.size; for (const r of records) if (r.tenantId === tenantId && r.derivedFrom.some(id => found.has(id))) found.add(r.id); }
  return records.filter(r => r.tenantId === tenantId && found.has(r.id)).sort((a, b) => a.id < b.id ? -1 : 1);
}

export type RetentionStep = { recordId: string; tenantId: string; action: "redact" | "delete" | "blocked"; cause: "retention" | "request"; causeId: string; reason: string | null };
export type RetentionPlan = { now: string; policyRevision: string; steps: RetentionStep[] };

/** Decide at one fixed time. A hold stops every group it touches, and every group that shares a record with one of those. */
export function planRetention(vault: Vault, policyInput: unknown, holdInput: unknown, requestInput: unknown, now: string, projectInput: unknown = []): RetentionPlan {
  const policy = RetentionPolicy.parse(policyInput), holds = z.array(Hold).parse(holdInput), requests = z.array(DeletionRequest).parse(requestInput), at = Date.parse(Timestamp.parse(now));
  const projects = z.array(Project).parse(projectInput);
  if (new Set(projects.map(p => recordKey(p, p.id))).size !== projects.length) throw new Error("project_duplicate");
  const startOf = (r: StoredRecord, rule: z.infer<typeof RetentionRule>): string | null => {
    if (rule.startsAt !== "project_ended") return r.createdAt;
    const project = projects.find(p => p.tenantId === r.tenantId && p.id === r.projectId);
    if (!project) throw new Error(`project_unknown:${r.id}`);
    return project.endedAt;
  };
  const groups: { members: StoredRecord[]; action: "redact" | "delete"; cause: "retention" | "request"; causeId: string }[] = [];
  for (const q of requests) {
    if (Date.parse(q.at) > at) continue;
    const members = withDerived(vault.records, q.tenantId, q.recordId);
    if (members.some(r => r.id === q.recordId)) groups.push({ members, action: "delete", cause: "request", causeId: q.id });
    else if (!vault.tombstones.some(t => t.tenantId === q.tenantId && t.recordId === q.recordId)) throw new Error(`not_found:${q.id}`);
  }
  for (const r of vault.records) {
    const rule = policy.rules.find(x => x.classId === r.classId);
    if (!rule) throw new Error(`class_rule_missing:${r.id}`);
    const start = startOf(r, rule);
    if (start === null || at < Date.parse(start) + rule.retentionDays * 86_400_000 || (r.content === null && rule.atEnd === "redact")) continue;
    groups.push({ members: withDerived(vault.records, r.tenantId, r.id), action: rule.atEnd, cause: "retention", causeId: `${policy.revision}.${rule.classId}` });
  }
  const blocked = new Set(vault.records.filter(r => held(holds, r, at)));
  for (let size = -1; size !== blocked.size;) { size = blocked.size; for (const g of groups) if (g.members.some(r => blocked.has(r))) g.members.forEach(r => blocked.add(r)); }
  const steps = new Map<StoredRecord, RetentionStep>();
  for (const g of groups) for (const r of g.members) {
    // Deletion wins over redaction. A request comes first, so it stays the recorded cause.
    if (steps.has(r) && (g.action === "redact" || steps.get(r)!.action !== "redact")) continue;
    steps.set(r, { recordId: r.id, tenantId: r.tenantId, action: blocked.has(r) ? "blocked" : g.action, cause: g.cause, causeId: g.causeId, reason: blocked.has(r) ? "hold" : null });
  }
  return { now, policyRevision: policy.revision, steps: [...steps.values()].sort((a, b) => recordKey(a, a.recordId) < recordKey(b, b.recordId) ? -1 : 1) };
}

/** Apply a plan once. A step for a record that is already gone changes nothing, so an interrupted run can be repeated. */
export function applyRetention(vault: Vault, plan: RetentionPlan): Vault {
  let { records, tombstones, audit } = vault;
  for (const s of plan.steps) {
    const r = records.find(x => x.tenantId === s.tenantId && x.id === s.recordId);
    if (!r || s.action === "blocked" || (s.action === "redact" && r.content === null)) continue;
    const state = s.action === "delete" ? "record_deleted" as const : "record_redacted" as const;
    records = s.action === "delete" ? records.filter(x => x !== r) : records.map(x => x === r ? { ...r, content: null } : x);
    tombstones = [...tombstones.filter(t => !(t.tenantId === s.tenantId && t.recordId === s.recordId)), { recordId: r.id, tenantId: r.tenantId, contentDigest: r.contentDigest, state, cause: s.cause, causeId: s.causeId, at: plan.now }];
    audit = [...audit, { kind: `dataset.${state}`, recordId: r.id, tenantId: r.tenantId, causeId: s.causeId, at: plan.now }];
  }
  return immutable({ records, tombstones, audit }) as Vault;
}

/** Bring back a backup without bringing back what was removed after it. The tombstones are kept outside the backup. */
export function restoreBackup(backup: readonly StoredRecord[], tombstones: readonly Tombstone[], audit: readonly RetentionAudit[]): Vault {
  const mark = (r: StoredRecord) => tombstones.find(t => t.tenantId === r.tenantId && t.recordId === r.id);
  return immutable({ records: backup.filter(r => mark(r)?.state !== "record_deleted").map(r => mark(r) ? { ...r, content: null } : r), tombstones: [...tombstones], audit: [...audit] }) as Vault;
}

export function readRecord(vault: Vault, tenantId: string, recordId: string): { status: "available"; content: string } | { status: "record_redacted" | "record_deleted"; contentDigest: string } | { status: "not_found" } {
  const gone = vault.tombstones.find(t => t.tenantId === tenantId && t.recordId === recordId), r = vault.records.find(x => x.tenantId === tenantId && x.id === recordId);
  return gone ? { status: gone.state, contentDigest: gone.contentDigest } : r && r.content !== null ? { status: "available", content: r.content } : { status: "not_found" };
}
/** One digest for a plan, so the person who approves it approves these steps. */
export const planDigest = (plan: RetentionPlan) => digest("retention-plan", plan);
