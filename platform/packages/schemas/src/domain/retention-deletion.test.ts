import { describe, expect, it } from "vitest";
import { applyRetention, classAllows, openVault, planDigest, planRetention, readRecord, restoreBackup, type Hold, type StoredRecord } from "./retention-deletion";

const hash = (c: string) => c.repeat(64);
const record = (id: string, change: Partial<StoredRecord> = {}): StoredRecord => ({ id, tenantId: "t1", classId: "customer", createdAt: "2027-01-01T00:00:00Z", contentDigest: hash("a"), content: `PRIVATE-${id}`, derivedFrom: [], ...change });
const policy = { revision: "p1", legalReviewRef: null, rules: [{ classId: "customer", retentionDays: 30, atEnd: "redact", allowedUses: ["compute"] }, { classId: "derived", retentionDays: 365, atEnd: "delete", allowedUses: [] }] };
/** A source, a report made from it, a summary of the report, an unrelated record, and the same id in another tenant. */
const records = [record("source"), record("report", { classId: "derived", derivedFrom: ["source"] }), record("summary", { classId: "derived", derivedFrom: ["report"] }), record("other", { createdAt: "2027-02-01T00:00:00Z" }), record("source", { tenantId: "t2", createdAt: "2027-02-01T00:00:00Z" })];
const vault = openVault(records), early = "2027-01-10T00:00:00Z", end = "2027-01-31T00:00:00Z";
const request = { id: "q1", tenantId: "t1", recordId: "source", requestedBy: "owner", at: "2027-01-05T00:00:00Z" };
const hold = (change: Partial<Hold> = {}): Hold => ({ id: "h1", tenantId: "t1", recordId: "summary", authorityId: "counsel", reason: "Fictional dispute", placedAt: "2027-01-02T00:00:00Z", releasedAt: null, ...change });
const steps = (now: string, holds: Hold[] = [], requests: object[] = [], v = vault) => planRetention(v, policy, holds, requests, now).steps.map(s => `${s.tenantId}/${s.recordId}:${s.action}`);

describe("classes", () => {
  it("refuses a record without a class and a use its class forbids", () => {
    expect(() => openVault([record("x", { classId: null })])).toThrow("record_class_missing:x");
    expect(() => openVault([record("x", { derivedFrom: ["absent"] })])).toThrow("lineage_missing:x");
    expect(() => openVault([record("x"), record("y", { tenantId: "t2", derivedFrom: ["x"] })])).toThrow("lineage_missing:y");
    expect([classAllows(record("x"), policy, "compute"), classAllows(record("x"), policy, "training"), classAllows(record("x", { classId: "new" }), policy, "compute"), classAllows(record("x", { classId: null }), policy, "compute")]).toEqual(["allowed", "class_forbids_use", "class_rule_missing", "record_class_missing"]);
  });
});

describe("plan", () => {
  it("starts exactly at the retention date and follows derived records", () => {
    expect(steps("2027-01-30T23:59:59.999Z")).toEqual([]);
    expect(steps(end)).toEqual(["t1/report:redact", "t1/source:redact", "t1/summary:redact"]);
  });

  it("deletes a requested record with everything made from it, in one tenant", () => {
    expect(steps(early, [], [request])).toEqual(["t1/report:delete", "t1/source:delete", "t1/summary:delete"]);
    expect(steps("2027-01-04T00:00:00Z", [], [request])).toEqual([]);
    expect(steps(end, [], [request])).toEqual(["t1/report:delete", "t1/source:delete", "t1/summary:delete"]);
    expect(() => steps(early, [], [{ ...request, tenantId: "t3" }])).toThrow("not_found:q1");
  });

  it("deletes a derived record whose own period ended, though its source is only redacted", () => {
    expect(steps("2028-01-02T00:00:00Z")).toEqual(["t1/other:redact", "t1/report:delete", "t1/source:redact", "t1/summary:delete", "t2/source:redact"]);
  });

  it("never follows lineage into another tenant with the same ids", () => {
    const two = openVault([...records, record("other", { tenantId: "t2", createdAt: "2027-02-01T00:00:00Z", derivedFrom: ["source"] })]);
    expect(steps(early, [], [request], two)).toEqual(["t1/report:delete", "t1/source:delete", "t1/summary:delete"]);
  });

  it("waits for a hold anywhere in the group and resumes on release", () => {
    expect(steps(early, [hold()], [request])).toEqual(["t1/report:blocked", "t1/source:blocked", "t1/summary:blocked"]);
    expect(steps(early, [hold({ releasedAt: early })], [request])).toEqual(["t1/report:delete", "t1/source:delete", "t1/summary:delete"]);
    expect(steps(early, [hold({ tenantId: "t2", recordId: "source" })], [request])[0]).toBe("t1/report:delete");
    const blocked = applyRetention(vault, planRetention(vault, policy, [hold()], [request], early));
    expect(blocked).toMatchObject({ records, tombstones: [], audit: [] });
  });

  it("spreads a hold across groups that share a derived record", () => {
    const shared = openVault([record("a", { createdAt: "2027-02-01T00:00:00Z" }), record("b"), record("joint", { classId: "derived", derivedFrom: ["a", "b"] }), record("apart")]);
    const ask = [{ ...request, recordId: "a" }];
    expect(steps(end, [hold({ recordId: "b" })], ask, shared)).toEqual(["t1/a:blocked", "t1/apart:redact", "t1/b:blocked", "t1/joint:blocked"]);
    expect(steps(end, [], ask, shared)).toEqual(["t1/a:delete", "t1/apart:redact", "t1/b:redact", "t1/joint:delete"]);
  });

  it("gives one digest per plan and refuses an unknown class", async () => {
    const plan = planRetention(vault, policy, [], [request], early);
    expect(await planDigest(plan)).toBe(await planDigest(planRetention(vault, policy, [], [request], early)));
    expect(await planDigest(plan)).not.toBe(await planDigest(planRetention(vault, policy, [hold()], [request], early)));
    expect(() => planRetention(vault, { ...policy, rules: [policy.rules[0]] }, [], [], early)).toThrow("class_rule_missing:report");
  });
});

describe("apply and restore", () => {
  const plan = planRetention(vault, policy, [], [request], early), after = applyRetention(vault, plan);
  it("keeps the digest and audit event and no content", () => {
    expect(readRecord(after, "t1", "source")).toEqual({ status: "record_deleted", contentDigest: hash("a") });
    expect(after.audit.map(a => [a.kind, a.recordId])).toEqual([["dataset.record_deleted", "report"], ["dataset.record_deleted", "source"], ["dataset.record_deleted", "summary"]]);
    expect(JSON.stringify([after.tombstones, after.audit])).not.toContain("PRIVATE");
    expect(readRecord(after, "t2", "source")).toEqual({ status: "available", content: "PRIVATE-source" });
    expect(readRecord(after, "t1", "absent")).toEqual({ status: "not_found" });
  });

  it("changes nothing when repeated", () => {
    expect(applyRetention(after, plan)).toEqual(after);
    expect(planRetention(after, policy, [], [request], early).steps).toEqual([]);
    const redacted = applyRetention(vault, planRetention(vault, policy, [], [], end));
    expect(readRecord(redacted, "t1", "source").status).toBe("record_redacted");
    expect(steps(end, [], [], redacted)).toEqual([]);
    expect(readRecord(applyRetention(redacted, planRetention(redacted, policy, [], [request], end)), "t1", "source").status).toBe("record_deleted");
  });

  it("still refuses a deleted record after an older backup is restored", () => {
    const restored = restoreBackup(records, after.tombstones, after.audit);
    expect(readRecord(restored, "t1", "source").status).toBe("record_deleted");
    expect(restored.records.map(r => `${r.tenantId}/${r.id}`)).toEqual(["t1/other", "t2/source"]);
    expect(readRecord(restored, "t1", "other").status).toBe("available");
    const redacted = applyRetention(vault, planRetention(vault, policy, [], [], end));
    expect(JSON.stringify(restoreBackup(records, redacted.tombstones, redacted.audit).records.filter(r => r.tenantId === "t1" && r.id !== "other"))).not.toContain("PRIVATE");
  });
});
