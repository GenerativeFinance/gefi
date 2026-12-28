-- #1275: a per-organisation hash chain over audit_events. @gefi/audit-events is the only writer and defines the hash.
-- Earlier rows are append-only and are not updated. They keep NULL chain columns, and each organisation that has any gets
-- one audit.chain.sealed event, sequence 1, holding their count and digest. Rows without an organisation are sealed the
-- same way in one event without an organisation, outside every chain. packages/db/src/audit-chain.ts recomputes both.
ALTER TABLE "audit_events" ADD COLUMN "sequence" integer;--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "previous_hash" text;--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "hash" text;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_chain" CHECK (
  num_nonnulls("sequence", "previous_hash", "hash") = 0 OR (num_nonnulls("sequence", "previous_hash", "hash") = 3
    AND "sequence" > 0 AND "previous_hash" ~ '^[a-f0-9]{64}$' AND "hash" ~ '^[a-f0-9]{64}$'));--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_sequence_once" UNIQUE("organization_id", "sequence");--> statement-breakpoint
-- Every new event must be in a chain. NOT VALID: the rows from before the chain stay as they are. An API from before this
-- migration writes unchained events, so after a rollback its writes are refused instead of breaking the chain for good.
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_chained" CHECK ("sequence" IS NOT NULL) NOT VALID;--> statement-breakpoint
DO $$
DECLARE
  tenant record; event_id uuid; at timestamptz; previous text := repeat('0', 64); body text;
BEGIN
  -- Under row-level security this role would see no rows and silently seal nothing.
  IF row_security_active('audit_events') THEN
    RAISE EXCEPTION 'migration role must bypass row-level security to seal audit history';
  END IF;
  -- After every sealed row of the table, in the (created_at, id) order that readers and the recovery driver use.
  SELECT date_trunc('milliseconds', greatest(now(), max(created_at) + interval '1 millisecond')) INTO at FROM audit_events;
  FOR tenant IN
    SELECT organization_id, count(*) AS events,
      encode(sha256(convert_to(string_agg(encode(sha256(convert_to(jsonb_build_array(id, organization_id, actor_id, kind, subject_type,
        subject_id, payload, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text, 'UTF8')), 'hex'),
        '' ORDER BY created_at, id), 'UTF8')), 'hex') AS digest
    FROM audit_events GROUP BY organization_id
  LOOP
    event_id := gen_random_uuid();
    body := format('{"actorId":"migration:audit_chain","createdAt":"%s","id":"%s","kind":"audit.chain.sealed","organizationId":%s,"payload":{"sealedDigest":"%s","sealedEvents":%s},"previousHash":"%s","schema":"gefi.audit-event/v1","sequence":1,"subjectId":"%s","subjectType":"audit_chain"}',
      to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), event_id,
      coalesce('"' || tenant.organization_id || '"', 'null'), tenant.digest, tenant.events, previous,
      coalesce(tenant.organization_id::text, 'none'));
    INSERT INTO audit_events(id, organization_id, actor_id, kind, subject_type, subject_id, payload, created_at, sequence, previous_hash, hash)
    VALUES (event_id, tenant.organization_id, 'migration:audit_chain', 'audit.chain.sealed', 'audit_chain', coalesce(tenant.organization_id::text, 'none'),
      jsonb_build_object('sealedEvents', tenant.events, 'sealedDigest', tenant.digest), at, 1, previous,
      encode(sha256(convert_to(previous || body, 'UTF8')), 'hex'));
  END LOOP;
END $$;
