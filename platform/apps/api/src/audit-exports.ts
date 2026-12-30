// Bounded, repeatable exports of an organization's audit events (#1557), served by audit-export-routes.ts. An owner or admin grants one
// auditor certain kinds of record for a limited time. An export fixes its filter, its last event and its manifest digest. No row is stored:
// each page is computed again from the audit chain, so a change to the source shows as a mismatch instead of a different page.
import { randomUUID } from "node:crypto";
import { appendAuditEvent, AUDIT_CHAIN_SEALED, verifyAuditChain } from "@gefi/audit-events";
import type { AuditExportRecordRow, MemoryStore, Repository } from "@gefi/db";
import { AuditFilter, freezeExport, readPage, type AuditGrant, type AuditManifest, type ChainedEvent } from "@gefi/schemas/domain/audit-export";
import { digest, Id, Timestamp } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { auditProjects } from "./audit-projects.js";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";

const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/), Reason = z.string().trim().min(1).max(500), Subject = z.string().min(1).max(200);
const MAX_GRANT_DAYS = 90, MAX_PAGE = 500;
const GrantInput = z.strictObject({ auditorId: z.uuid(), policyRevision: Id, from: Timestamp, until: Timestamp, subjectTypes: z.array(Subject).min(1).max(50), pageLimit: z.number().int().min(1).max(MAX_PAGE), projectId: Id.optional(), reason: Reason });
const ReasonInput = z.strictObject({ reason: Reason });
const ProtectionInput = z.strictObject({ subjectId: Subject, protected: z.boolean(), reason: Reason });
const ExportInput = z.strictObject({ grantId: z.uuid(), filter: AuditFilter });
const PageInput = z.strictObject({ after: z.number().int(), limit: z.number().int() });

type Export = { grantId: string; filter: z.infer<typeof AuditFilter>; frozenAt: string; throughSequence: number; throughHash: string; actorRoles: Record<string, string>; manifest: AuditManifest; manifestDigest: string;
  /** For a grant on one project: the events about it, fixed with the export, because what they are about can be deleted later. */
  projectSequences?: number[] };
type Tx = { state: MemoryStore; actor: Principal; now: Date };
/** A refusal that was recorded. It is returned, not thrown, so that its audit event commits. */
export type Refused = { refused: string };
const no = (code: string): never => { throw new Error(code); };

export function createAuditExports(repository: Repository, principal: { organizationId: string; subject: string }, services: { now?: () => Date } = {}) {
  const { organizationId } = principal, clock = services.now ?? (() => new Date());
  const run = <T>(work: (tx: Tx) => Promise<T>) => repository.transaction(organizationId, state => work({ state, actor: currentPrincipal(state, principal.subject, organizationId), now: clock() }));
  const administers = (actor: Principal) => actor.role === "owner" || actor.role === "admin";
  /** Someone who may not decide learns nothing about grants or exports. */
  const requireAdministrator = (actor: Principal) => { if (!administers(actor)) throw new AccessError(404, "not_found"); };

  const recordDigest = (row: Pick<AuditExportRecordRow, "sequence" | "kind" | "subjectId" | "actorId" | "record" | "previousDigest" | "createdAt">) => digest("audit-export-record-v1", { sequence: row.sequence, kind: row.kind,
    subjectId: row.subjectId, actorId: row.actorId, record: row.record, previousDigest: row.previousDigest, createdAt: row.createdAt.toISOString() });
  async function history(state: MemoryStore) {
    const rows = state.auditExportRecords.filter(row => row.organizationId === organizationId).sort((a, b) => a.sequence - b.sequence);
    let previous: string | null = null;
    for (const [index, row] of rows.entries()) {
      if (row.sequence !== index + 1 || row.previousDigest !== previous || await recordDigest(row) !== row.recordDigest) no("audit_export_history_changed");
      previous = row.recordDigest;
    }
    return rows;
  }
  const event = (tx: Tx, kind: string, subjectId: string, payload: Record<string, unknown>) => { appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: `audit_export.${kind}`, subjectType: "audit_export", subjectId, payload, createdAt: tx.now }); };

  function grantOf(rows: readonly AuditExportRecordRow[], grantId: string): AuditGrant | null {
    const row = rows.find(r => r.kind === "granted" && r.subjectId === grantId);
    if (!row) return null;
    const { reason: _reason, ...grant } = row.record as z.infer<typeof GrantInput>;
    return { grantId, organizationId, ...grant, revokedAt: rows.find(r => r.kind === "revoked" && r.subjectId === grantId)?.createdAt.toISOString() ?? null };
  }
  function protectedIn(rows: readonly AuditExportRecordRow[], before = Infinity) {
    const ids = new Set<string>();
    for (const row of rows) if (row.sequence < before) { if (row.kind === "protected") ids.add(row.subjectId); else if (row.kind === "released") ids.delete(row.subjectId); }
    return [...ids].sort();
  }

  const chainOf = (state: MemoryStore) => state.auditEvents.filter(e => e.organizationId === organizationId && e.sequence != null).sort((a, b) => a.sequence! - b.sequence!);
  /** Stored events carry neither a role nor a result. The role is the actor's membership when the export was frozen. */
  function chained(state: MemoryStore, through: number, roles: Record<string, string>, limit: { projectId: string; sequences: readonly number[] } | null): ChainedEvent[] {
    const about = new Set(limit?.sequences);
    return chainOf(state).filter(e => e.sequence! <= through).map(e => {
      const stated = Id.safeParse(e.payload.outcome ?? e.payload.decision);
      return { sequence: e.sequence!, previousHash: e.previousHash!, hash: e.hash!, organizationId, actorId: e.actorId ?? "system", actorRole: e.actorId ? roles[e.actorId] ?? "not_a_member" : "system",
        kind: e.kind, subjectType: e.subjectType, subjectId: e.subjectId, result: stated.success ? stated.data : "recorded", createdAt: new Date(e.createdAt).toISOString(), payload: {}, ...(limit && { projectId: about.has(e.sequence!) ? limit.projectId : null }) };
    });
  }

  async function append(tx: Tx, rows: AuditExportRecordRow[], key: string, inputHash: string, kind: AuditExportRecordRow["kind"], subjectId: string, record: unknown) {
    const last = rows.at(-1), base = { sequence: (last?.sequence ?? 0) + 1, kind, subjectId, actorId: tx.actor.userId, record, previousDigest: last?.recordDigest ?? null, createdAt: tx.now };
    const row: AuditExportRecordRow = { id: randomUUID(), organizationId, ...base, recordDigest: await recordDigest(base), idempotencyKey: key, inputHash };
    tx.state.auditExportRecords.push(row);
    return row;
  }
  /** One keyed write. The same key and input returns what was recorded the first time. */
  function write<T>(key: string, input: unknown, work: (tx: Tx, rows: AuditExportRecordRow[], inputHash: string) => Promise<AuditExportRecordRow | Refused>, view: (row: AuditExportRecordRow) => T): Promise<T | Refused> {
    Key.parse(key);
    return run(async tx => {
      const rows = await history(tx.state), inputHash = await digest("audit-export-request-v1", input);
      const prior = rows.find(row => row.actorId === tx.actor.userId && row.idempotencyKey === key);
      if (prior && prior.inputHash !== inputHash) no("idempotency_conflict");
      const made = prior ?? await work(tx, rows, inputHash);
      return "refused" in made ? made : view(made);
    });
  }
  const exportView = (row: AuditExportRecordRow) => { const { manifest, manifestDigest, grantId } = row.record as Export; return { id: row.subjectId, grantId, manifest, manifestDigest }; };

  return {
    grant(key: string, raw: unknown) {
      const input = GrantInput.parse(raw), length = Date.parse(input.until) - Date.parse(input.from);
      return write(key, { grant: input }, async (tx, rows, inputHash) => {
        requireAdministrator(tx.actor);
        if (input.auditorId === tx.actor.userId) throw new AccessError(403, "audit_export_independence_required");
        if (!tx.state.memberships.some(m => m.organizationId === organizationId && m.userId === input.auditorId && !m.removedAt)) no("audit_export_auditor_not_a_member");
        if (input.projectId !== undefined && !tx.state.domainProjects.some(row => row.organizationId === organizationId && row.id === input.projectId)) no("audit_export_project_unknown");
        if (length <= 0 || length > MAX_GRANT_DAYS * 86_400_000 || Date.parse(input.until) <= tx.now.getTime()) no("audit_export_period_invalid");
        const id = randomUUID();
        event(tx, "granted", id, { auditorId: input.auditorId, subjectTypes: input.subjectTypes, until: input.until, ...(input.projectId === undefined ? {} : { projectId: input.projectId }) });
        return append(tx, rows, key, inputHash, "granted", id, input);
      }, row => ({ id: row.subjectId, ...row.record as z.infer<typeof GrantInput> }));
    },
    revoke(grantId: string, key: string, raw: unknown) {
      const input = ReasonInput.parse(raw);
      return write(key, { revoke: grantId, ...input }, async (tx, rows, inputHash) => {
        requireAdministrator(tx.actor);
        const grant = grantOf(rows, grantId);
        if (!grant) throw new AccessError(404, "not_found");
        if (grant.revokedAt) no("audit_export_grant_revoked");
        event(tx, "revoked", grantId, { auditorId: grant.auditorId });
        return append(tx, rows, key, inputHash, "revoked", grantId, input);
      }, row => ({ id: row.subjectId, revokedAt: row.createdAt.toISOString() }));
    },
    /** Keep every event about one record out of exports, for example under a legal hold, or end that. */
    protect(key: string, raw: unknown) {
      const input = ProtectionInput.parse(raw), kind = input.protected ? "protected" as const : "released" as const;
      return write(key, { protection: input }, async (tx, rows, inputHash) => {
        requireAdministrator(tx.actor);
        if (protectedIn(rows).includes(input.subjectId) === input.protected) no("audit_export_protection_unchanged");
        event(tx, kind, input.subjectId, {});
        return append(tx, rows, key, inputHash, kind, input.subjectId, { reason: input.reason });
      }, row => ({ subjectId: row.subjectId, protected: row.kind === "protected" }));
    },
    /** Fix what is exported now. Events after this moment, including the record of this export, are not in it. */
    create(key: string, raw: unknown) {
      const input = ExportInput.parse(raw);
      return write(key, { export: input }, async (tx, rows, inputHash) => {
        const { state, actor, now } = tx, grant = grantOf(rows, input.grantId), at = now.toISOString();
        const refuse = (reason: string): Refused => { event(tx, "refused", input.grantId, { step: "create", outcome: reason }); return { refused: reason }; };
        if (!grant || grant.auditorId !== actor.userId) return refuse("not_found");
        const chain = chainOf(state), last = chain.at(-1), seal = chain[0]?.kind === AUDIT_CHAIN_SEALED ? chain[0].payload : null;
        // Events from before the chain are counted by its seal. Only `gefi.audit-chain/v1`, which reads them all, can check that count.
        const checked = verifyAuditChain(chain, seal ? { unchained: { count: seal.sealedEvents as number, digest: seal.sealedDigest as string } } : {});
        if (!checked.ok || !last) return refuse(checked.ok ? "source_empty" : `source_${checked.broken!.reason}`);
        const actorRoles = Object.fromEntries(state.memberships.filter(m => m.organizationId === organizationId && !m.removedAt).map(m => [m.userId, m.role]));
        const id = randomUUID(), { projectId } = grant, projectOf = projectId === undefined ? null : auditProjects(state, organizationId);
        const projectSequences = projectOf && chain.filter(e => projectOf(e) === projectId).map(e => e.sequence!), limit = projectSequences && { projectId: projectId!, sequences: projectSequences };
        let frozen;
        try { frozen = await freezeExport(chained(state, last.sequence!, actorRoles, limit), { exportId: id, organizationId, auditorId: actor.userId, now: at, filter: input.filter, grant, protectedSubjectIds: protectedIn(rows) }); }
        catch (error) { const reason = /^grant_(revoked|expired)$/.exec((error as Error).message)?.[1]; if (!reason) throw error; return refuse(reason); }
        event(tx, "exported", id, { grantId: input.grantId, rows: frozen.manifest.rows, coverage: frozen.manifest.coverage });
        return append(tx, rows, key, inputHash, "exported", id, { grantId: input.grantId, filter: input.filter, frozenAt: at, throughSequence: last.sequence!, throughHash: last.hash!, actorRoles, manifest: frozen.manifest, manifestDigest: frozen.manifestDigest, ...(projectSequences && { projectSequences }) } satisfies Export);
      }, exportView);
    },
    /** One page. The grant, the protected records and the source are read again, and every attempt is recorded. */
    page(exportId: string, raw: unknown): Promise<Refused | (ReturnType<typeof exportView> & { rows: unknown[]; next: number | null })> {
      const { after, limit } = PageInput.parse(raw);
      z.uuid().parse(exportId);
      return run(async tx => {
        const { state, actor, now } = tx, rows = await history(state), at = now.toISOString();
        const done = (outcome: string) => event(tx, outcome === "served" ? "read" : "refused", exportId, { step: "page", after, limit, outcome });
        const refuse = (reason: string): Refused => { done(reason); return { refused: reason }; };
        const row = rows.find(r => r.kind === "exported" && r.subjectId === exportId), saved = row?.record as Export | undefined, grant = saved && grantOf(rows, saved.grantId);
        if (!row || !saved || !grant || grant.auditorId !== actor.userId) return refuse("not_found");
        const compute = (protectedSubjectIds: string[]) => freezeExport(chained(state, saved.throughSequence, saved.actorRoles, grant.projectId === undefined ? null : { projectId: grant.projectId, sequences: saved.projectSequences ?? [] }), { exportId, organizationId, auditorId: grant.auditorId, now: saved.frozenAt, filter: saved.filter,
          grant: { ...grant, revokedAt: null }, protectedSubjectIds });
        const before = protectedIn(rows, row.sequence), added = protectedIn(rows).filter(id => !before.includes(id));
        // The hashes are checked again as well: a changed payload would not show in an exported row.
        const source = chainOf(state).filter(e => e.sequence! <= saved.throughSequence), seal = source[0]?.kind === AUDIT_CHAIN_SEALED ? source[0].payload : null;
        const intact = verifyAuditChain(source, { head: { sequence: saved.throughSequence, hash: saved.throughHash }, ...(seal ? { unchained: { count: seal.sealedEvents as number, digest: seal.sealedDigest as string } } : {}) });
        if (!intact.ok) return refuse("source_changed");
        const frozen = await compute(before);
        if (frozen.manifestDigest !== saved.manifestDigest) return refuse("source_changed");
        if (added.length && (await compute([...before, ...added])).manifest.rows !== frozen.manifest.rows) return refuse("record_protected");
        const { page, access } = readPage(frozen, { auditorId: actor.userId, organizationId, now: at, after, limit }, grant);
        if (!page) return refuse(access.outcome);
        done("served");
        return { ...exportView(row), ...page };
      });
    },
    /** An owner or admin sees every grant, protection and export. An auditor sees their own. */
    list: () => run(async tx => {
      const rows = await history(tx.state), all = administers(tx.actor);
      const grants = rows.filter(row => row.kind === "granted").map(row => grantOf(rows, row.subjectId)!).filter(grant => all || grant.auditorId === tx.actor.userId);
      return { readerId: tx.actor.userId, grants, exports: rows.filter(row => row.kind === "exported" && (all || row.actorId === tx.actor.userId)).map(exportView), ...(all ? { protectedSubjectIds: protectedIn(rows) } : {}) };
    }),
  };
}
