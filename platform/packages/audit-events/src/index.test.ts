import { describe, expect, it } from "vitest";
import {
  appendAuditEvent, AUDIT_CHAIN_SEALED, AUDIT_CHAIN_START, auditEventHash, recordDigest, verifyAuditChain, type StoredAuditEvent,
} from "./index";

const A = "12750000-0000-4000-8000-00000000000a", B = "12750000-0000-4000-8000-00000000000b";
const id = (n: number) => `12750000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const event = (n: number, organizationId: string | null = A, payload: Record<string, unknown> = { n }) => ({
  id: id(n), organizationId, actorId: "synthetic-actor", kind: "fixture.event", subjectType: "fixture", subjectId: String(n),
  payload, createdAt: new Date(Date.UTC(2026, 11, 23, 12, 0, n)) });
function chain(count: number) {
  const state = { auditEvents: [] as StoredAuditEvent[] };
  for (let n = 1; n <= count; n++) appendAuditEvent(state, event(n));
  return state.auditEvents;
}
/** Recomputes a hash the way someone with write access to the table could. */
const rehash = (row: StoredAuditEvent) => { row.hash = auditEventHash(row); };

describe("appendAuditEvent", () => {
  it("numbers each organisation's events from 1 and links each to the one before", () => {
    const state = { auditEvents: [] as StoredAuditEvent[] };
    for (const [n, organization] of [[1, A], [2, B], [3, A], [4, B], [5, A]] as const) appendAuditEvent(state, event(n, organization));
    for (const [organization, length] of [[A, 3], [B, 2]] as const) {
      const rows = state.auditEvents.filter(row => row.organizationId === organization);
      expect(rows.map(row => row.sequence)).toEqual(Array.from({ length }, (_, i) => i + 1));
      expect(rows.map(row => row.previousHash)).toEqual([AUDIT_CHAIN_START, ...rows.slice(0, -1).map(row => row.hash)]);
      expect(verifyAuditChain(rows)).toMatchObject({ ok: true, intactThrough: length, unchained: 0 });
    }
  });

  it("keeps a fixed hash for a fixed event, so a change to the format is noticed", () => {
    // Computed in Python from the format in docs/security/audit-chain.md, not with this package.
    expect(chain(1)[0]!.hash).toBe("4d9bf65e1b7d681fc9316d7747d405ce4cc08c509ba3eb162b09285fbc029885");
  });

  it("hashes what the database returns: no undefined members, dates as text, key order ignored", () => {
    const at = new Date("2026-12-23T00:00:00.123Z");
    const state = { auditEvents: [] as StoredAuditEvent[] };
    const row = appendAuditEvent(state, event(1, A, { b: undefined, at, a: { z: 1, y: -0 } }));
    expect(row.payload).toEqual({ at: at.toISOString(), a: { z: 1, y: 0 } });
    expect(auditEventHash({ ...row, payload: { a: { y: 0, z: 1 }, at: at.toISOString() } })).toBe(row.hash);
  });

  it("continues after unchained history and reads an uppercase organisation id as the same organisation", () => {
    const state = { auditEvents: [event(1) as StoredAuditEvent, ...chain(2)] };
    expect(appendAuditEvent(state, event(9, A.toUpperCase()))).toMatchObject({ organizationId: A, sequence: 3 });
  });

  it.each([
    ["no organisation", { ...event(1), organizationId: null }, "audit_event_organization_required"],
    ["a payload that uses the reserved record member", event(1, A, { record: {} }), "audit_event_record_is_reserved"],
    ["an organisation id that is not a UUID", event(1, "acme"), "organizationId"],
    ["an invalid time", { ...event(1), createdAt: new Date(Number.NaN) }, "Invalid time value"],
  ])("refuses %s and appends nothing", (_name, input, reason) => {
    const state = { auditEvents: [] as StoredAuditEvent[] };
    expect(() => appendAuditEvent(state, input)).toThrow(reason);
    expect(state.auditEvents).toEqual([]);
  });
});

describe("verifyAuditChain", () => {
  it("reports an empty chain as intact with no head", () => {
    expect(verifyAuditChain([])).toEqual({ ok: true, intactThrough: 0, head: null, unchained: 0, broken: null });
  });

  it.each<[string, (rows: StoredAuditEvent[]) => void, number, string]>([
    ["an edited payload", rows => { rows[2]!.payload = { n: "edited" }; }, 3, "event_changed"],
    ["an edited actor", rows => { rows[2]!.actorId = "someone-else"; }, 3, "event_changed"],
    ["an edited time", rows => { rows[2]!.createdAt = "2026-12-23T12:00:03.000001Z"; }, 3, "event_changed"],
    ["an edit whose own hash was recomputed", rows => { rows[2]!.payload = {}; rehash(rows[2]!); }, 4, "previous_hash_mismatch"],
    ["a removed event", rows => { rows.splice(2, 1); }, 3, "event_missing"],
    ["a removed first event", rows => { rows.splice(0, 1); }, 1, "event_missing"],
    ["two events that swapped places", rows => { [rows[1]!.sequence, rows[2]!.sequence] = [3, 2]; }, 2, "event_changed"],
    ["swapped events with recomputed hashes", rows => {
      [rows[1]!.sequence, rows[2]!.sequence] = [3, 2]; rehash(rows[1]!); rehash(rows[2]!); }, 2, "previous_hash_mismatch"],
    ["an event moved in from another organisation", rows => { rows[2]!.organizationId = B; }, 3, "event_changed"],
    ["an event outside the chain", rows => { rows.push(event(9)); }, 0, "unchained_event"],
  ])("finds %s", (_name, tamper, sequence, reason) => {
    const rows = chain(5);
    tamper(rows);
    expect(verifyAuditChain(rows)).toMatchObject({ ok: false, intactThrough: Math.max(0, sequence - 1), broken: { sequence, reason } });
  });

  it("finds events removed from the end, or a rewritten chain, only with an earlier head", () => {
    const rows = chain(5), { head } = verifyAuditChain(rows);
    expect(verifyAuditChain(rows.slice(0, 3)).ok).toBe(true);
    expect(verifyAuditChain(rows.slice(0, 3), { head }).broken).toEqual({ sequence: 4, eventId: null, reason: "head_missing" });
    const rewritten = { auditEvents: [] as StoredAuditEvent[] };
    for (let n = 1; n <= 6; n++) appendAuditEvent(rewritten, event(n, A, { n: n === 2 ? "edited" : n }));
    expect(verifyAuditChain(rewritten.auditEvents).ok).toBe(true);
    expect(verifyAuditChain(rewritten.auditEvents, { head }).broken).toMatchObject({ sequence: 5, reason: "head_changed" });
    appendAuditEvent({ auditEvents: rows }, event(6));
    expect(verifyAuditChain(rows, { head })).toMatchObject({ ok: true, intactThrough: 6 });
  });

  it("compares sealed history with the seal", () => {
    const state = { auditEvents: [] as StoredAuditEvent[] };
    appendAuditEvent(state, { ...event(1, A, { sealedEvents: 2, sealedDigest: "d" }), kind: AUDIT_CHAIN_SEALED });
    expect(verifyAuditChain(state.auditEvents, { unchained: { count: 2, digest: "d" } }).ok).toBe(true);
    for (const unchained of [{ count: 1, digest: "d" }, { count: 2, digest: "e" }]) {
      expect(verifyAuditChain(state.auditEvents, { unchained }).broken).toMatchObject({ sequence: 0, reason: "sealed_history_changed" });
    }
  });

  it("finds a decision row that was edited or removed", () => {
    const row = { id: id(50), organizationId: A, reviewId: id(51), actorId: "reviewer", kind: "approved", reason: "synthetic", payload: {},
      createdAt: new Date("2026-12-23T00:00:00.000Z") };
    const state = { auditEvents: [] as StoredAuditEvent[] };
    appendAuditEvent(state, { ...event(1), record: { table: "governance_events", row } });
    const verify = (current?: Record<string, unknown>) => verifyAuditChain(state.auditEvents, { records: () => current });
    expect(verify({ ...row, createdAt: row.createdAt.toISOString() }).ok).toBe(true);
    expect(verify({ ...row, reason: "edited" }).broken).toMatchObject({ sequence: 1, reason: "record_changed" });
    expect(verify(undefined).broken).toMatchObject({ sequence: 1, reason: "record_missing" });
    expect(recordDigest("governance_events", { ...row, unlisted: 1 })).toBe(recordDigest("governance_events", row));
  });
});
