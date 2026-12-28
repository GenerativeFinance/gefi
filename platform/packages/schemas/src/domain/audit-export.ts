/** Offline reference for #1557: one bounded, repeatable export of an organization's audit events. It reads events that
 * already carry the chain fields of the tenant writer (#1275), and it does not replace that writer or its verifier. */
import { z } from "zod";
import { Digest, Id, Timestamp, canonical, digest, immutable } from "./common";

const Subject = z.string().min(1).max(200);
export const ChainedEvent = z.strictObject({
  sequence: z.number().int().positive(), previousHash: Digest, hash: Digest, organizationId: Id, actorId: Subject, actorRole: Id,
  kind: Subject, subjectType: Subject, subjectId: Subject, result: Id, createdAt: Timestamp, payload: z.record(z.string(), z.unknown()),
  /** The project it is about, or null when it is about none or that is not known. */
  projectId: Id.nullable().optional(),
});
export type ChainedEvent = z.infer<typeof ChainedEvent>;
export const AuditFilter = z.strictObject({ from: Timestamp.nullable(), until: Timestamp.nullable(), actorRoles: z.array(Id).nullable(), kinds: z.array(Subject).nullable(),
  subjectTypes: z.array(Subject).nullable(), results: z.array(Id).nullable() });
export const AuditGrant = z.strictObject({ grantId: Id, auditorId: Id, organizationId: Id, policyRevision: Id, from: Timestamp, until: Timestamp, revokedAt: Timestamp.nullable(),
  subjectTypes: z.array(Subject).min(1), pageLimit: z.number().int().min(1).max(500),
  /** Only events about this project. Left out for the whole organization. */
  projectId: Id.optional() });
export type AuditGrant = z.infer<typeof AuditGrant>;

/** The exported row. Payloads never leave, and an actor appears as a role. */
const Row = z.strictObject({ position: z.number().int().positive(), kind: Subject, subjectType: Subject, subjectRef: Digest, actorRole: Id, result: Id, createdAt: Timestamp, previous: Digest, digest: Digest });
type Row = z.infer<typeof Row>;
const Manifest = z.strictObject({
  schema: z.literal("gefi-audit-export-v1"), exportId: Id, organizationId: Id, policyRevision: Id, timeBasis: z.literal("event createdAt, UTC"), frozenAt: Timestamp, filter: AuditFilter,
  coverage: z.enum(["full_history", "authorized_subset"]),
  /** Source checkpoints appear only for full history. In a subset they would show how much was left out. */
  source: z.strictObject({ firstSequence: z.number().int(), lastSequence: z.number().int(), startHash: Digest, endHash: Digest }).nullable(),
  exclusions: z.array(z.enum(["filtered", "outside_grant", "protected_record"])),
  /** Only for an export of one project: the reference that rows use for that project, so that the file has no identifier. */
  projectRef: Digest.optional(),
  rows: z.number().int().nonnegative(), start: Digest, end: Digest,
});
export type AuditManifest = z.infer<typeof Manifest>;
export type FrozenExport = { manifest: AuditManifest; manifestDigest: string; rows: Row[] };

export const grantState = (grant: AuditGrant, auditorId: string, organizationId: string, now: string) => {
  const at = Date.parse(Timestamp.parse(now));
  return grant.auditorId !== auditorId || grant.organizationId !== organizationId ? "not_found" as const
    : grant.revokedAt !== null && at >= Date.parse(grant.revokedAt) ? "revoked" as const
    : at < Date.parse(grant.from) || at >= Date.parse(grant.until) ? "expired" as const : "active" as const;
};

/** Fix the high-water mark and the rows now. Events that arrive later, including the record of this export, are not in it. */
export async function freezeExport(eventInput: unknown, input: { exportId: string; organizationId: string; auditorId: string; now: string; filter: unknown; grant: AuditGrant; protectedSubjectIds: readonly string[] }): Promise<FrozenExport> {
  const grant = AuditGrant.parse(input.grant), filter = AuditFilter.parse(input.filter);
  const state = grantState(grant, input.auditorId, input.organizationId, input.now);
  if (state !== "active") throw new Error(`grant_${state}`);
  const events = z.array(ChainedEvent).parse(eventInput).filter(e => e.organizationId === input.organizationId).sort((a, b) => a.sequence - b.sequence);
  events.forEach((e, i) => { if (e.sequence !== i + 1 || (i > 0 && e.previousHash !== events[i - 1]!.hash)) throw new Error(`source_gap_before:${e.sequence}`); });
  const exclusions = new Set<AuditManifest["exclusions"][number]>();
  const keep = (list: readonly string[] | null, value: string) => list === null || list.includes(value);
  const chosen = events.filter(e => {
    const at = Date.parse(e.createdAt);
    const reason = !grant.subjectTypes.includes(e.subjectType) || grant.projectId !== undefined && e.projectId !== grant.projectId ? "outside_grant" as const : input.protectedSubjectIds.includes(e.subjectId) ? "protected_record" as const
      : (filter.from !== null && at < Date.parse(filter.from)) || (filter.until !== null && at >= Date.parse(filter.until)) || !keep(filter.actorRoles, e.actorRole)
        || !keep(filter.kinds, e.kind) || !keep(filter.subjectTypes, e.subjectType) || !keep(filter.results, e.result) ? "filtered" as const : null;
    if (reason) exclusions.add(reason);
    return reason === null;
  });
  const reference = (type: string, id: string) => digest("audit-subject", { exportId: input.exportId, type, id });
  const start = await digest("audit-export-start", { exportId: Id.parse(input.exportId), organizationId: input.organizationId });
  const rows: Row[] = [];
  let previous = start;
  for (const [i, e] of chosen.entries()) {
    const body = { position: i + 1, kind: e.kind, subjectType: e.subjectType, subjectRef: await reference(e.subjectType, e.subjectId),
      actorRole: e.actorRole, result: e.result, createdAt: e.createdAt, previous };
    previous = await digest("audit-export-row", body);
    rows.push({ ...body, digest: previous });
  }
  const full = chosen.length === events.length && events.length > 0;
  const manifest = Manifest.parse({ schema: "gefi-audit-export-v1", exportId: input.exportId, organizationId: input.organizationId, policyRevision: grant.policyRevision, timeBasis: "event createdAt, UTC", frozenAt: input.now, filter,
    coverage: full ? "full_history" : "authorized_subset", exclusions: [...exclusions].sort(), ...(grant.projectId === undefined ? {} : { projectRef: await reference("project", grant.projectId) }), rows: rows.length, start, end: previous,
    source: full ? { firstSequence: 1, lastSequence: events.length, startHash: events[0]!.previousHash, endHash: events.at(-1)!.hash } : null });
  return immutable({ manifest, rows, manifestDigest: await digest("audit-export-manifest", manifest) }) as FrozenExport;
}

export type AuditPage = { rows: Row[]; next: number | null };
export type AccessRecord = { exportId: string; auditorId: string; at: string; outcome: string };
/** One page of a frozen export. The grant is read again each time, and every attempt is recorded without its contents. */
export function readPage(frozen: FrozenExport, request: { auditorId: string; organizationId: string; now: string; after: number; limit: number }, grant: AuditGrant): { page: AuditPage | null; access: AccessRecord } {
  const state = grantState(grant, request.auditorId, request.organizationId, request.now);
  const outcome = frozen.manifest.organizationId !== request.organizationId || state === "not_found" ? "not_found" : state !== "active" ? state
    : grant.policyRevision !== frozen.manifest.policyRevision ? "policy_changed"
    : !Number.isInteger(request.after) || request.after < 0 || request.after > frozen.rows.length || !Number.isInteger(request.limit) || request.limit < 1 || request.limit > grant.pageLimit ? "request_invalid" : "served";
  const access = { exportId: frozen.manifest.exportId, auditorId: request.auditorId, at: request.now, outcome };
  if (outcome !== "served") return { page: null, access };
  const end = Math.min(request.after + request.limit, frozen.rows.length);
  return { page: { rows: frozen.rows.slice(request.after, end), next: end < frozen.rows.length ? end : null }, access };
}

/** Check a saved export with only the manifest digest noted when it was issued. */
export async function verifyExport(manifestInput: unknown, rowInput: unknown, expectedDigest: string): Promise<{ ok: boolean; problems: string[]; coverage: AuditManifest["coverage"] | null }> {
  const manifest = Manifest.safeParse(manifestInput), rows = z.array(Row).safeParse(rowInput);
  if (!manifest.success || !rows.success) return { ok: false, problems: ["format_invalid"], coverage: null };
  const problems: string[] = [];
  if (await digest("audit-export-manifest", manifest.data) !== expectedDigest) problems.push("manifest_changed");
  let previous = manifest.data.start;
  for (const [i, row] of rows.data.entries()) {
    const { digest: own, ...body } = row;
    if (row.position !== i + 1) { problems.push(`position:${i + 1}`); break; }
    if (row.previous !== previous) { problems.push(`sequence:${i + 1}`); break; }
    if (await digest("audit-export-row", body) !== own) { problems.push(`row_changed:${i + 1}`); break; }
    previous = own;
  }
  if (!problems.length && (rows.data.length !== manifest.data.rows || previous !== manifest.data.end)) problems.push("end_mismatch");
  return { ok: !problems.length, problems, coverage: manifest.data.coverage };
}

/** A local stand-in for a monitoring system. It keeps one copy of each position and refuses a gap or a changed row. */
export class TestSink {
  readonly rows: Row[] = [];
  accept(batch: readonly Row[]): number {
    for (const row of batch) {
      const known = this.rows[row.position - 1];
      if (known) { if (canonical(known) !== canonical(row)) throw new Error("sink_conflict"); continue; }
      if (row.position !== this.rows.length + 1 || (this.rows.length && row.previous !== this.rows.at(-1)!.digest)) throw new Error("sink_gap");
      this.rows.push(row);
    }
    return this.rows.length;
  }
}
export type PushResult = { state: "complete" | "stopped"; acknowledged: number; failures: string[] };
/** Send from the last acknowledged position. A lost acknowledgment repeats the batch; the sink keeps one copy. */
export function pushExport(frozen: FrozenExport, send: (batch: readonly Row[]) => number, options: { from: number; batch: number; attempts: number }): PushResult {
  if (options.batch < 1 || options.attempts < 1 || options.from < 0) throw new Error("options_invalid");
  let acknowledged = options.from;
  const failures: string[] = [];
  while (acknowledged < frozen.rows.length) {
    const batch = frozen.rows.slice(acknowledged, acknowledged + options.batch);
    let next: number | null = null;
    for (let i = 0; i < options.attempts && next === null; i++) {
      try { const value = send(batch); if (value !== acknowledged + batch.length) throw new Error("checkpoint_invalid"); next = value; }
      catch (error) { failures.push(`${acknowledged + 1}:${error instanceof Error ? error.message : "unknown"}`); }
    }
    if (next === null) return { state: "stopped", acknowledged, failures };
    acknowledged = next;
  }
  return { state: "complete", acknowledged, failures };
}
