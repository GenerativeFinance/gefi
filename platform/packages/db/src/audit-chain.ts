// Verifies every organisation's audit hash chain in one database (#1275). It reads only.
import { verifyAuditChain, type ChainHead, type ChainResult, type RecordedTable, type StoredAuditEvent } from "@gefi/audit-events";
import postgres from "postgres";

export const AUDIT_CHAIN_VERIFIER = "gefi.audit-chain/v1";
export type AuditChainReport = {
  verifier: typeof AUDIT_CHAIN_VERIFIER;
  ok: boolean;
  organizations: ({ organizationId: string } & ChainResult)[];
  /** Events without an organisation belong to no chain. They are counted and compared with their own seal. */
  withoutOrganization: ChainResult;
};

/** Heads from an earlier report, by organisation. With them, events removed from the end of a chain are found too. */
export const chainHeads = (report: AuditChainReport): Record<string, ChainHead> => Object.fromEntries(report.organizations
  .flatMap(row => row.head ? [[row.organizationId, row.head] as const] : []));

export async function verifyAuditChains(url: string, heads: Readonly<Record<string, ChainHead>> = {}): Promise<AuditChainReport> {
  const client = postgres(url, { max: 1, onnotice: () => undefined, transform: { column: postgres.camel.column } });
  try {
    return await client.begin("isolation level repeatable read read only", async sql => {
      // Without this, a role bound by row-level security sees no events and every chain looks intact.
      const [{ hidden }] = await sql`select row_security_active('audit_events') or row_security_active('organizations')
        or row_security_active('governance_events') or row_security_active('domain_cash_review_decisions') as hidden`;
      if (hidden) throw new Error("audit_chain_role_must_bypass_row_security");
      // The writer stores whole milliseconds. Anything finer was not written by it, so it is kept and fails the hash.
      const time = sql`to_char(created_at at time zone 'UTC', case when extract(microseconds from created_at)::bigint % 1000 = 0
        then 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"' else 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"' end)`;
      const verify = async (organizationId: string | null): Promise<ChainResult> => {
        const events = await sql<StoredAuditEvent[]>`select id, organization_id, actor_id, kind, subject_type, subject_id, payload,
            sequence, previous_hash, hash, ${time} as created_at
          from audit_events where organization_id is not distinct from ${organizationId} and sequence is not null order by sequence`;
        // The same expression as the audit_chain migration.
        const [unchained] = await sql<{ count: number; digest: string }[]>`select count(*)::int as count,
            encode(sha256(convert_to(string_agg(encode(sha256(convert_to(jsonb_build_array(id, organization_id, actor_id, kind, subject_type,
              subject_id, payload, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text, 'UTF8')), 'hex'),
              '' order by created_at, id), 'UTF8')), 'hex') as digest
          from audit_events where organization_id is not distinct from ${organizationId} and sequence is null`;
        const records = new Map<string, Record<string, unknown>>();
        if (organizationId) {
          const load = async (table: RecordedTable) => {
            for (const row of await sql`select *, ${time} as created_at from ${sql(table)} where organization_id = ${organizationId}`) records.set(`${table}:${row.id}`, row);
          };
          await load("governance_events");
          await load("domain_cash_review_decisions");
          await load("domain_evidence_review_decisions");
        }
        return verifyAuditChain(events, { unchained, head: organizationId ? heads[organizationId] : null,
          records: (table, id) => records.get(`${table}:${id}`) });
      };
      // An organisation whose events are all gone still appears, with length 0; an earlier head then fails it.
      const ids = new Set([...(await sql<{ id: string }[]>`select id::text as id from organizations order by id`).map(row => row.id), ...Object.keys(heads)]);
      const organizations = [];
      for (const organizationId of ids) organizations.push({ organizationId, ...(await verify(organizationId)) });
      const withoutOrganization = await verify(null);
      return { verifier: AUDIT_CHAIN_VERIFIER, ok: withoutOrganization.ok && organizations.every(row => row.ok), organizations, withoutOrganization };
    }) as AuditChainReport;
  } finally { await client.end({ timeout: 1 }); }
}

export function describeAuditChains(report: AuditChainReport) {
  const line = (name: string, row: ChainResult) => row.broken
    ? `${name}: broken at ${row.broken.sequence} (${row.broken.reason}${row.broken.eventId ? `, event ${row.broken.eventId}` : ""})`
    : `${name}: intact through ${row.intactThrough}`;
  return [...report.organizations.map(row => line(row.organizationId, row)),
    ...(report.withoutOrganization.ok ? [] : [line("events without an organisation", report.withoutOrganization)])];
}

/** The `AuditChainVerifier` of the scheduled restore check (#1285). */
export async function verifyRestoredAuditChains(url: string) {
  const report = await verifyAuditChains(url);
  const broken = describeAuditChains(report).filter(line => line.includes(": broken at "));
  return { verifier: report.verifier, ok: report.ok, detail: broken.length ? broken.join("; ") : `${report.organizations.length} organisation chains intact` };
}
