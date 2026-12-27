import { describe, expect, it } from "vitest";
import { bytesDigest } from "./common";
import { freezeExport, pushExport, readPage, TestSink, verifyExport, type AuditGrant, type ChainedEvent, type FrozenExport } from "./audit-export";

const now = "2027-02-10T00:00:00Z";
const all = { from: null, until: null, actorRoles: null, kinds: null, subjectTypes: null, results: null };
const grant: AuditGrant = { grantId: "g1", auditorId: "auditor", organizationId: "org-a", policyRevision: "p1", from: "2027-01-01T00:00:00Z", until: "2027-03-01T00:00:00Z", revokedAt: null, subjectTypes: ["run", "review"], pageLimit: 100 };
const hash = (text: string) => bytesDigest(new TextEncoder().encode(text));
async function chain(count: number, organizationId = "org-a"): Promise<ChainedEvent[]> {
  const events: ChainedEvent[] = [];
  let previousHash = "0".repeat(64);
  for (let n = 1; n <= count; n++) {
    const own = await hash(`${organizationId}:${n}`);
    events.push({ sequence: n, previousHash, hash: own, organizationId, actorId: `person-${n}`, actorRole: n % 5 ? "analyst" : "reviewer", kind: "run.created", subjectType: n % 2 ? "run" : "review", subjectId: `subject-${n}`,
      result: n % 10 ? "ok" : "denied", createdAt: new Date(Date.UTC(2027, 0, 1) + n * 60_000).toISOString(), payload: { secret: `RESTRICTED-${n}` } });
    previousHash = own;
  }
  return events;
}
const freeze = (events: ChainedEvent[], change: Record<string, unknown> = {}) => freezeExport(events, { exportId: "x1", organizationId: "org-a", auditorId: "auditor", now, filter: all, grant, protectedSubjectIds: [], ...change });
const ask = (after = 0, change = {}) => ({ auditorId: "auditor", organizationId: "org-a", now, after, limit: 100, ...change });
function readAll(frozen: FrozenExport, between = () => {}) {
  const rows = []; let after: number | null = 0;
  while (after !== null) { const { page } = readPage(frozen, ask(after), grant); rows.push(...page!.rows); after = page!.next; between(); }
  return rows;
}

describe("frozen pages", () => {
  it("returns 251 events once each while new ones arrive", async () => {
    const events = [...await chain(251), ...await chain(7, "org-b")];
    const frozen = await freeze(events);
    const rows = readAll(frozen, () => { events.push({ ...events[0]!, sequence: 252 }); });
    expect(rows.map(r => r.position)).toEqual(Array.from({ length: 251 }, (_, i) => i + 1));
    expect(frozen.manifest).toMatchObject({ coverage: "full_history", exclusions: [], rows: 251, source: { firstSequence: 1, lastSequence: 251, endHash: await hash("org-a:251") } });
    expect(await verifyExport(frozen.manifest, rows, frozen.manifestDigest)).toEqual({ ok: true, problems: [], coverage: "full_history" });
    expect((await freeze(await chain(251))).manifestDigest).toBe(frozen.manifestDigest);
  });

  it("filters by every field and never calls a subset full history", async () => {
    const events = await chain(40);
    const count = async (filter: object, change = {}) => (await freeze(events, { filter: { ...all, ...filter }, ...change })).manifest;
    expect(await count({ from: events[9]!.createdAt, until: events[19]!.createdAt })).toMatchObject({ rows: 10, coverage: "authorized_subset", exclusions: ["filtered"], source: null });
    expect((await count({ actorRoles: ["reviewer"] })).rows).toBe(8);
    expect((await count({ results: ["denied"] })).rows).toBe(4);
    expect((await count({ subjectTypes: ["run"] })).rows).toBe(20);
    expect((await count({ kinds: ["other"] })).rows).toBe(0);
    expect(await count({}, { grant: { ...grant, subjectTypes: ["run"] } })).toMatchObject({ rows: 20, exclusions: ["outside_grant"], source: null });
    expect(await count({}, { protectedSubjectIds: ["subject-3"] })).toMatchObject({ rows: 39, exclusions: ["protected_record"], source: null });
  });

  it("exports no payload, person or raw subject id", async () => {
    const text = JSON.stringify(await freeze(await chain(12)));
    for (const marker of ["RESTRICTED", "person-", "subject-1"]) expect(text).not.toContain(marker);
  });

  it("refuses a source with a gap or a broken link", async () => {
    const events = await chain(5);
    await expect(freeze(events.filter(e => e.sequence !== 3))).rejects.toThrow("source_gap_before:4");
    await expect(freeze(events.filter(e => e.sequence !== 1))).rejects.toThrow("source_gap_before:2");
    await expect(freeze(events.map(e => e.sequence === 4 ? { ...e, previousHash: "f".repeat(64) } : e))).rejects.toThrow("source_gap_before:4");
  });
});

describe("verification", () => {
  it("finds a removed, reordered, altered, truncated or relabelled record", async () => {
    const { manifest, rows, manifestDigest } = await freeze(await chain(6));
    const check = async (r: unknown, m: unknown = manifest) => (await verifyExport(m, r, manifestDigest)).problems;
    expect(await check(rows.filter(r => r.position !== 3))).toEqual(["position:3"]);
    expect(await check(rows.filter(r => r.position !== 3).map((r, i) => ({ ...r, position: i + 1 })))).toEqual(["sequence:3"]);
    expect(await check([rows[1], rows[0], ...rows.slice(2)])).toEqual(["position:1"]);
    expect(await check(rows.map(r => r.position === 4 ? { ...r, result: "denied" } : r))).toEqual(["row_changed:4"]);
    expect(await check(rows.slice(0, 5))).toEqual(["end_mismatch"]);
    expect(await check(rows, { ...manifest, coverage: "authorized_subset" })).toEqual(["manifest_changed"]);
    expect(await check([{ ...rows[0], note: "x" }])).toEqual(["format_invalid"]);
  });
});

describe("access", () => {
  it("rechecks the grant on each page and records every attempt", async () => {
    const frozen = await freeze(await chain(5));
    const outcome = (request = {}, change: Partial<AuditGrant> = {}) => readPage(frozen, ask(0, request), { ...grant, ...change });
    expect(outcome().access).toEqual({ exportId: "x1", auditorId: "auditor", at: now, outcome: "served" });
    const refused = [outcome({}, { revokedAt: now }), outcome({ now: "2027-03-01T00:00:00Z" }), outcome({ auditorId: "other" }), outcome({ organizationId: "org-b" }), outcome({}, { policyRevision: "p2" }), outcome({ limit: 101 }), outcome({ after: 6 })];
    expect(refused.map(r => r.access.outcome)).toEqual(["revoked", "expired", "not_found", "not_found", "policy_changed", "request_invalid", "request_invalid"]);
    expect(refused.every(r => r.page === null)).toBe(true);
    await expect(freeze(await chain(2), { grant: { ...grant, revokedAt: now } })).rejects.toThrow("grant_revoked");
  });
});

describe("test sink", () => {
  it("keeps one copy after a lost acknowledgment and resumes from a cursor", async () => {
    const frozen = await freeze(await chain(25)), sink = new TestSink();
    let calls = 0;
    const flaky = (batch: Parameters<TestSink["accept"]>[0]) => { const at = sink.accept(batch); if (++calls === 2) throw new Error("acknowledgment_lost"); return at; };
    expect(pushExport(frozen, flaky, { from: 0, batch: 10, attempts: 2 })).toEqual({ state: "complete", acknowledged: 25, failures: ["11:acknowledgment_lost"] });
    expect(sink.rows).toEqual(frozen.rows);
    expect(pushExport(frozen, b => sink.accept(b), { from: 20, batch: 10, attempts: 1 }).acknowledged).toBe(25);
    expect(sink.rows).toHaveLength(25);
  });

  it("stops visibly on an unavailable sink, a gap, a wrong checkpoint or a conflict", async () => {
    const frozen = await freeze(await chain(5)), options = { from: 0, batch: 2, attempts: 2 };
    expect(pushExport(frozen, () => { throw new Error("unavailable"); }, options)).toEqual({ state: "stopped", acknowledged: 0, failures: ["1:unavailable", "1:unavailable"] });
    expect(pushExport(frozen, () => 99, options)).toMatchObject({ state: "stopped", failures: ["1:checkpoint_invalid", "1:checkpoint_invalid"] });
    expect(pushExport(frozen, b => new TestSink().accept(b), { ...options, from: 2 }).failures).toEqual(["3:sink_gap", "3:sink_gap"]);
    const sink = new TestSink(); sink.accept(frozen.rows);
    expect(() => sink.accept([{ ...frozen.rows[1]!, result: "denied" }])).toThrow("sink_conflict");
  });
});
