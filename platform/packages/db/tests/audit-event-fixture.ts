// Audit events for tests that need rows no route writes. PostgreSQL refuses an event outside its organisation's chain (0038).
import { appendAuditEvent, type NewAuditEvent, type StoredAuditEvent } from "@gefi/audit-events";
import type { Sql } from "postgres";

type FixtureEvent = Omit<NewAuditEvent, "organizationId" | "actorId" | "payload"> & { organizationId: string; actorId?: string | null; payload?: Record<string, unknown> };

export async function insertAuditEvents(sql: Sql, events: FixtureEvent[]) {
  const state = { auditEvents: [] as StoredAuditEvent[] };
  for (const organizationId of new Set(events.map(event => event.organizationId)))
    state.auditEvents.push(...await sql<StoredAuditEvent[]>`select sequence, hash, organization_id as "organizationId" from audit_events
      where organization_id = ${organizationId} and sequence is not null order by sequence desc limit 1`);
  for (const event of events) {
    const row = appendAuditEvent(state, { actorId: null, payload: {}, ...event });
    await sql`insert into audit_events(id, organization_id, actor_id, kind, subject_type, subject_id, payload, created_at, sequence, previous_hash, hash)
      values (${row.id}, ${row.organizationId}, ${row.actorId}, ${row.kind}, ${row.subjectType}, ${row.subjectId}, ${JSON.stringify(row.payload)}::text::jsonb,
        ${row.createdAt.toISOString()}, ${row.sequence}, ${row.previousHash}, ${row.hash})`;
  }
}
