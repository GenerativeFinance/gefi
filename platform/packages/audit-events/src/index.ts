// The single writer of audit events and the per-organisation hash chain over them (#1275).
// What the chain does and does not show: docs/security/audit-chain.md.
import { createHash, randomUUID } from "node:crypto";
import { AuditEventSchema } from "@gefi/schemas";

export { AuditEventSchema, type AuditEvent } from "@gefi/schemas";

export const AuditKinds = {
  OrganizationCreated: "organization.created",
  RoundAggregated: "federation.round.aggregated",
  AiTool: (tool: string) => `ai.tool.${tool}`,
} as const;

export const AUDIT_CHAIN_SCHEMA = "gefi.audit-event/v1";
/** The previous hash of every organisation's first event. The organisation id is inside each event's hash. */
export const AUDIT_CHAIN_START = "0".repeat(64);
/** Written by the audit_chain migration as sequence 1 where an organisation already had events. It holds their count and digest. */
export const AUDIT_CHAIN_SEALED = "audit.chain.sealed";

/** One stored audit event. Events written before the chain have no sequence, previous hash or hash. */
export type StoredAuditEvent = {
  id: string;
  organizationId: string | null;
  actorId: string | null;
  kind: string;
  subjectType: string;
  subjectId: string;
  payload: Record<string, unknown>;
  /** A string only when the verifier reads a stored time that the writer could not have produced. */
  createdAt: Date | string;
  sequence?: number | null;
  previousHash?: string | null;
  hash?: string | null;
};
export type NewAuditEvent = Omit<StoredAuditEvent, "id" | "createdAt" | "sequence" | "previousHash" | "hash"> & {
  id?: string;
  createdAt?: Date;
  /** The immutable decision row this event records. Its digest is stored, so a later edit of that row is found. */
  record?: { table: RecordedTable; row: Record<string, unknown> };
};

/** The decision rows an event can record, and the columns its digest covers. */
export const RECORDED_COLUMNS = {
  governance_events: ["id", "organizationId", "reviewId", "actorId", "kind", "reason", "payload", "createdAt"],
  domain_cash_review_decisions: ["id", "organizationId", "projectId", "reviewId", "actorId", "decision", "reason", "createdAt"],
  domain_evidence_review_decisions: ["id", "organizationId", "projectId", "reviewId", "actorId", "actorRole", "actorPermissions", "decision", "reason", "createdAt"],
} as const;
export type RecordedTable = keyof typeof RECORDED_COLUMNS;

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
/** What the database returns for this value: jsonb drops undefined members and turns dates into text. */
const stored = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** JSON with sorted keys. It takes any JSON value, so an unusual number in a payload cannot stop a write. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const row = value as Record<string, unknown>;
    return `{${Object.keys(row).sort().map(key => `${JSON.stringify(key)}:${canonical(row[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function recordDigest(table: RecordedTable, row: Record<string, unknown>) {
  return sha256(canonical(stored(Object.fromEntries(RECORDED_COLUMNS[table].map(column => [column, row[column] ?? null])))));
}

export function auditEventHash(event: StoredAuditEvent) {
  const { id, organizationId, actorId, kind, subjectType, subjectId, payload, createdAt, sequence, previousHash } = event;
  return sha256(previousHash + canonical(stored({ schema: AUDIT_CHAIN_SCHEMA, id, organizationId, actorId, kind, subjectType,
    subjectId, payload, createdAt, sequence, previousHash })));
}

/**
 * Appends one event to its organisation's chain. `state` holds all of that organisation's events, as
 * `Repository.transaction` loads them under the per-tenant lock, so the next sequence needs no further locking.
 */
export function appendAuditEvent(state: { auditEvents: StoredAuditEvent[] }, input: NewAuditEvent) {
  const { record, ...event } = input;
  if (!event.organizationId) throw new Error("audit_event_organization_required");
  if ("record" in event.payload) throw new Error("audit_event_record_is_reserved");
  const organizationId = event.organizationId.toLowerCase(); // as the database returns it
  let last: StoredAuditEvent | undefined;
  for (const row of state.auditEvents) {
    if (row.organizationId === organizationId && row.sequence && row.sequence > (last?.sequence ?? 0)) last = row;
  }
  const row = { ...event, organizationId, id: event.id ?? randomUUID(), createdAt: event.createdAt ?? new Date(),
    payload: stored({ ...event.payload, ...(record && { record: { table: record.table, id: record.row.id, sha256: recordDigest(record.table, record.row) } }) }),
    sequence: (last?.sequence ?? 0) + 1, previousHash: last?.hash ?? AUDIT_CHAIN_START, hash: "" };
  AuditEventSchema.parse({ ...row, actorId: row.actorId ?? undefined, createdAt: row.createdAt.toISOString() });
  row.hash = auditEventHash(row);
  state.auditEvents.push(row);
  return row;
}

export type ChainHead = { sequence: number; hash: string };
export type ChainBreak = {
  /** The first sequence that does not hold. 0 is the history from before the chain. */
  sequence: number;
  eventId: string | null;
  reason: "event_missing" | "event_changed" | "previous_hash_mismatch" | "sealed_history_changed" | "unchained_event"
    | "record_missing" | "record_changed" | "head_missing" | "head_changed";
};
export type ChainResult = { ok: boolean; intactThrough: number; head: ChainHead | null; unchained: number; broken: ChainBreak | null };

/**
 * Walks one organisation's chain and stops at the first break.
 * `unchained` is the count and digest of the events that have no sequence. `head` is an earlier result's head: without
 * one, removing events from the end cannot be seen. `records` returns the current decision row an event names.
 */
export function verifyAuditChain(events: readonly StoredAuditEvent[], options: {
  unchained?: { count: number; digest: string | null };
  head?: ChainHead | null;
  records?: (table: RecordedTable, id: string) => Record<string, unknown> | undefined;
} = {}): ChainResult {
  const chain = events.filter(event => event.sequence != null).sort((a, b) => a.sequence! - b.sequence!);
  const unchained = options.unchained ?? { count: events.length - chain.length, digest: null };
  let head: ChainHead | null = null;
  const broken = (sequence: number, reason: ChainBreak["reason"], eventId: string | null = null): ChainResult =>
    ({ ok: false, intactThrough: head?.sequence ?? 0, head, unchained: unchained.count, broken: { sequence, eventId, reason } });

  const seal = chain[0]?.sequence === 1 && chain[0].kind === AUDIT_CHAIN_SEALED ? chain[0] : undefined;
  if (!seal && unchained.count > 0) return broken(0, "unchained_event");
  for (const [index, event] of chain.entries()) {
    const sequence = index + 1;
    if (event.sequence !== sequence) return broken(sequence, "event_missing");
    if (event.hash !== auditEventHash(event)) return broken(sequence, "event_changed", event.id);
    if (event.previousHash !== (head?.hash ?? AUDIT_CHAIN_START)) return broken(sequence, "previous_hash_mismatch", event.id);
    if (event === seal && (event.payload.sealedEvents !== unchained.count || event.payload.sealedDigest !== unchained.digest)) {
      return broken(0, "sealed_history_changed", event.id);
    }
    const record = event.payload.record as { table: RecordedTable; id: string; sha256: string } | undefined;
    if (record && options.records) {
      const row = options.records(record.table, record.id);
      if (!row) return broken(sequence, "record_missing", event.id);
      if (recordDigest(record.table, row) !== record.sha256) return broken(sequence, "record_changed", event.id);
    }
    if (options.head?.sequence === sequence && options.head.hash !== event.hash) return broken(sequence, "head_changed", event.id);
    head = { sequence, hash: event.hash };
  }
  if (options.head && options.head.sequence > (head?.sequence ?? 0)) return broken((head?.sequence ?? 0) + 1, "head_missing");
  return { ok: true, intactThrough: head?.sequence ?? 0, head, unchained: unchained.count, broken: null };
}
