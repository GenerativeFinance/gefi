// My workspace (#1256): the PostgreSQL personal unit of work. It is the only code that sets gefi.personal_subject, the
// setting the row-level-security policies of migrations 0060 and 0061 compare with a row's owner. The ordinary unit of work in
// repository.ts never sets it and does not list the personal tables, so an organisation request loads no personal row.
import { AUDIT_CHAIN_START, auditEventHash } from "@gefi/audit-events";
import type postgres from "postgres";
import type { MemoryAudit } from "./index";
import type { PersonalBrowserSession, PersonalReportCheckRow, PersonalReportRow, PersonalRunRow, PersonalSessionRow, PersonalState, PersonalStoreError, PersonalUnitOfWork,
  PersonalWorkspaceRow } from "./personal-store";
import type { Admission, TenantTurns } from "./admission";

export type { PersonalUnitOfWork } from "./personal-store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `<issuer>|<id>`, the form the identity verifier produces and the tables' CHECK requires. */
const SUBJECT = /^[a-z0-9-]+\|.+$/;
/** Audit events a personal request may append: `personal_run.saved` about a `personal_run`, and the like. */
const PERSONAL_EVENT = /^personal_[a-z_]+\.[a-z_.]+$/, PERSONAL_SUBJECT_TYPE = /^personal_[a-z_]+$/;
/** Stands in for the kind and subject type of the loaded chain link, whose own are not read. */
const CHAIN_LINK = "audit.chain.link";
const fail = (code: PersonalStoreError): never => { throw new Error(code); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** A unique constraint is the backstop behind the per-tenant lock. Its violation is reported by name, not as a raw error. */
const UNIQUE: Record<string, PersonalStoreError> = {
  personal_workspaces_one_per_person: "personal_workspace_exists",
  personal_runs_version_once: "personal_run_version_exists",
  personal_runs_request_once: "personal_run_request_exists",
  personal_sessions_sign_in_once: "personal_sign_in_already_used",
  personal_reports_version_once: "personal_report_version_exists",
  personal_reports_request_once: "personal_report_request_exists",
  personal_report_checks_once: "personal_report_check_exists",
};

export function personalUnitOfWork(client: postgres.Sql, turn: TenantTurns): PersonalUnitOfWork {
  return async (tenantId, caller, work, admission) => {
    if (!tenantId || !UUID.test(tenantId)) return fail("tenant_required");
    const subject = caller?.subject;
    if (typeof subject !== "string" || subject.length > 255 || !SUBJECT.test(subject)) return fail("personal_subject_required");
    const sessionId = typeof caller.sessionId === "string" && UUID.test(caller.sessionId) ? caller.sessionId : null;
    const tenant = tenantId.toLowerCase(); // as the database returns it
    const owned = (row: { organizationId: string; identitySubject: string }) =>
      (row.organizationId === tenant && row.identitySubject === subject) || fail("personal_owner_mismatch");
    try {
      return await turn(tenant, () => client.begin("isolation level read committed", async (sql) => {
        // The same per-tenant lock as the ordinary unit of work: run numbers and the audit chain need one writer at a time.
        await sql`select pg_advisory_xact_lock(hashtextextended(${tenant}::uuid::text, 59))`;
        await sql`select set_config('gefi.organization_id', ${tenant}, true)`;
        // The only place that sets the owner. It ends with the transaction, so a pooled connection carries nothing over.
        await sql`select set_config('gefi.personal_subject', ${subject}, true)`;
        if ((await sql`select 1 from organizations where id = ${tenant}`).length !== 1) return fail("tenant_not_provisioned");
        // Every read names the partition and the owner as well, so it stays correct for a role that bypasses the policies.
        const [workspace = null] = await sql<PersonalWorkspaceRow[]>`select * from personal_workspaces
          where organization_id = ${tenant} and identity_subject = ${subject}`;
        const [{ n: workspaceCount }] = await sql<{ n: number }[]>`select count(*)::int as n from personal_workspaces where organization_id = ${tenant}`;
        const runs = await sql<PersonalRunRow[]>`select * from personal_runs
          where organization_id = ${tenant} and identity_subject = ${subject} order by run_number, version`;
        const reports = [...await sql<PersonalReportRow[]>`select * from personal_reports
          where organization_id = ${tenant} and identity_subject = ${subject} order by report_number, version`];
        const reportChecks = [...await sql<PersonalReportCheckRow[]>`select * from personal_report_checks
          where organization_id = ${tenant} and identity_subject = ${subject} order by created_at, id`];
        const sessions = sessionId ? await sql<PersonalSessionRow[]>`select * from personal_sessions
          where id = ${sessionId} and organization_id = ${tenant} and identity_subject = ${subject}` : [];
        const [browserSession = null] = sessionId ? await sql<PersonalBrowserSession[]>`select id, identity_subject, created_at, expires_at, revoked_at, revoked_reason
          from browser_sessions where id = ${sessionId} and organization_id = ${tenant} and identity_subject = ${subject}` : [];
        // The last link of the partition's chain is usually an organisation's event. Only what the next link needs is
        // read (sequence and hash): its actor, kind, subject and payload never enter a personal request.
        const lastLink = (await sql<Pick<MemoryAudit, "id" | "organizationId" | "createdAt" | "sequence" | "previousHash" | "hash">[]>`
          select id, organization_id, created_at, sequence, previous_hash, hash from audit_events
          where organization_id = ${tenant} and sequence is not null order by sequence desc limit 1`)
          .map((link): MemoryAudit => ({ ...link, actorId: null, kind: CHAIN_LINK, subjectType: CHAIN_LINK, subjectId: link.id, payload: {} }));
        const state: PersonalState = {
          organizationId: tenant, subject, workspace, workspaceCount, runs: [...runs], reports, reportChecks, sessions: [...sessions],
          browserSession: browserSession && Object.freeze({ ...browserSession }), auditEvents: [...lastLink],
        };
        const before = structuredClone({ workspace: state.workspace, runs: state.runs, reports, reportChecks, sessions: state.sessions, auditEvents: state.auditEvents });
        const value = await work(state);
        /** Stores a new row, as the ordinary unit of work does: an id that already exists fails and is never overwritten. */
        const insert = (table: string, row: object) => sql`insert into ${sql(table)} ${sql(row as never)}`;

        if (before.workspace) {
          if (!same(before.workspace, state.workspace)) return fail("personal_workspace_immutable");
        } else if (state.workspace) {
          owned(state.workspace);
          await insert("personal_workspaces", state.workspace);
        }
        const workspaceId = state.workspace?.id;

        const oldRuns = new Map(before.runs.map(row => [row.id, row]));
        const keptRuns = new Set(state.runs.map(row => row.id));
        if (keptRuns.size !== state.runs.length || [...oldRuns.keys()].some(id => !keptRuns.has(id))) return fail("personal_deletion_not_supported");
        // A new version is inserted after the version it follows.
        const newRuns = state.runs.filter(row => !oldRuns.has(row.id)).sort((a, b) => a.runNumber - b.runNumber || a.version - b.version);
        // The one change to a stored run: its figures are erased, once, and nothing else of the row changes.
        const erasures: { id: string; runNumber: number; erasedAt: Date }[] = [];
        for (const row of state.runs) {
          const old = oldRuns.get(row.id);
          if (!old || same(old, row)) continue;
          if (old.erasedAt || !row.erasedAt || row.inputs !== null || row.summary !== null || row.digestKey !== null
            || !same({ ...old, inputs: null, summary: null, digestKey: null, erasedAt: null }, { ...row, erasedAt: null })) return fail("personal_run_append_only");
          erasures.push({ id: row.id, runNumber: row.runNumber, erasedAt: row.erasedAt });
        }
        // A run is erased whole: no version of it keeps its figures, and none is added in the same request.
        if (erasures.some(erased => state.runs.some(row => row.runNumber === erased.runNumber && !row.erasedAt))) return fail("personal_run_append_only");
        for (const row of newRuns) {
          owned(row);
          if (row.workspaceId !== workspaceId) return fail("personal_owner_mismatch");
          await insert("personal_runs", row);
        }
        for (const erased of erasures) {
          // Ids, numbers and digests stay; the trigger of migration 0060 allows exactly this change, once.
          const updated = await sql`update personal_runs set inputs = null, summary = null, digest_key = null, erased_at = ${erased.erasedAt}
            where id = ${erased.id} and organization_id = ${tenant} and identity_subject = ${subject} and erased_at is null returning id`;
          if (updated.length !== 1) return fail("personal_run_erasure_conflict");
        }

        // Report versions and their self-checks are appended, never changed. A new version is inserted after the
        // version it follows; the database checks that the run version it cites still holds its figures.
        const reportsNow = state.reports ?? [], oldReports = new Map(before.reports.map(row => [row.id, row]));
        const keptReports = new Set(reportsNow.map(row => row.id));
        if (keptReports.size !== reportsNow.length || [...oldReports.keys()].some(id => !keptReports.has(id))) return fail("personal_deletion_not_supported");
        for (const row of reportsNow) if (oldReports.has(row.id) && !same(oldReports.get(row.id), row)) return fail("personal_report_append_only");
        for (const row of reportsNow.filter(row => !oldReports.has(row.id)).sort((a, b) => a.reportNumber - b.reportNumber || a.version - b.version)) {
          owned(row);
          if (row.workspaceId !== workspaceId) return fail("personal_owner_mismatch");
          await insert("personal_reports", row);
        }
        const checksNow = state.reportChecks ?? [], oldChecks = new Map(before.reportChecks.map(row => [row.id, row]));
        const keptChecks = new Set(checksNow.map(row => row.id));
        if (keptChecks.size !== checksNow.length || [...oldChecks.keys()].some(id => !keptChecks.has(id))) return fail("personal_deletion_not_supported");
        for (const row of checksNow) {
          if (oldChecks.has(row.id)) {
            if (!same(oldChecks.get(row.id), row)) return fail("personal_report_check_append_only");
            continue;
          }
          owned(row);
          // A check is recorded for one of the caller's own report versions.
          if (!keptReports.has(row.reportId)) return fail("personal_owner_mismatch");
          await insert("personal_report_checks", row);
        }

        const oldSessions = new Map(before.sessions.map(row => [row.id, row]));
        const keptSessions = new Set(state.sessions.map(row => row.id));
        if (keptSessions.size !== state.sessions.length || [...oldSessions.keys()].some(id => !keptSessions.has(id))) return fail("personal_deletion_not_supported");
        for (const row of state.sessions) {
          const old = oldSessions.get(row.id);
          if (!old) {
            owned(row);
            await insert("personal_sessions", row);
          } else if (!same(old, row)) {
            // The one update of the personal scope: ending a session, once.
            if (!same({ ...old, revokedAt: null, revokedReason: null }, { ...row, revokedAt: null, revokedReason: null })) return fail("personal_session_immutable");
            if (old.revokedAt || !row.revokedAt || !row.revokedReason) return fail("personal_session_revocation_conflict");
            const updated = await sql`update personal_sessions set revoked_at = ${row.revokedAt}, revoked_reason = ${row.revokedReason}
              where id = ${row.id} and organization_id = ${tenant} and identity_subject = ${subject} and revoked_at is null returning id`;
            if (updated.length !== 1) return fail("personal_session_revocation_conflict");
          }
        }

        const oldEvents = new Map(before.auditEvents.map(row => [row.id, row]));
        const keptEvents = new Set(state.auditEvents.map(row => row.id));
        if ([...oldEvents.keys()].some(id => !keptEvents.has(id))) return fail("personal_deletion_not_supported");
        let link = before.auditEvents.at(-1);
        for (const row of state.auditEvents) {
          if (oldEvents.has(row.id)) {
            if (!same(oldEvents.get(row.id), row)) return fail("personal_audit_append_only");
            continue;
          }
          if (row.organizationId !== tenant) return fail("personal_owner_mismatch");
          // A personal request writes personal events only: nothing an organisation's audit readers are shown, and
          // nothing that names the person. Figures are the routes' rule; a digest or an id is all a payload should hold.
          if (!PERSONAL_EVENT.test(row.kind) || !PERSONAL_SUBJECT_TYPE.test(row.subjectType)) return fail("personal_audit_scope");
          const text = JSON.stringify([row.actorId, row.subjectId, row.payload]);
          if (text.includes(subject) || text.includes(JSON.stringify(subject).slice(1, -1)) || text.includes("@"))
            return fail("personal_audit_names_person");
          // `appendAuditEvent` is the one writer of audit events; this only stores what it made. A row that is not the next
          // link of the partition's chain, with the hash of exactly this event, was made or changed by something else.
          if (row.sequence !== (link?.sequence ?? 0) + 1 || row.previousHash !== (link?.hash ?? AUDIT_CHAIN_START) || row.hash !== auditEventHash(row))
            return fail("personal_audit_unchained");
          link = row;
          await insert("audit_events", row);
        }
        return value;
      }), admission) as Awaited<ReturnType<typeof work>>;
    } catch (error) {
      const { code, constraint_name: constraint } = error as { code?: string; constraint_name?: string };
      if (code === "23505" && constraint && UNIQUE[constraint]) throw new Error(UNIQUE[constraint], { cause: error });
      throw error;
    }
  };
}
