import { describe, expect, it } from "vitest";
import { admitData, applyRetention, classAllows, dataClasses, dataOrigins, openVault, ownerRetentionPolicy, planDigest, planRetention, readRecord, restoreBackup, type Hold, type StoredRecord } from "./retention-deletion";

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

describe("the owner's #1257 answers", () => {
  const now = "2027-06-01T00:00:00Z", go = { state: "go", recordRef: "issue-1287", decidedAt: now };
  const admit = (origin: string | null, gate: object = { state: "not_decided" }, review: string | null = null, classId: string | null = "public") => admitData({ classId, origin }, gate, review, now);

  it("holds only synthetic, fictional or public data before the gate, whatever the class says", () => {
    for (const classId of dataClasses) expect(dataOrigins.map(origin => admit(origin, undefined, "review-1", classId))).toEqual(["admitted", "admitted", "admitted", "gate_not_passed", "gate_not_passed"]);
    expect([admit("partner", { ...go, state: "no_go" }, "review-1"), admit("customer", { ...go, decidedAt: "2027-06-01T00:00:01Z" }, "review-1")]).toEqual(["gate_not_passed", "gate_not_passed"]);
    expect([admit("synthetic", go, null, null), admit("synthetic", go, null, "internal"), admit(null, go), admit("scraped", go)]).toEqual(["record_class_missing", "record_class_unknown", "record_origin_missing", "record_origin_unknown"]);
  });

  it("still needs counsel after the gate", () => {
    expect([admit("customer", go), admit("customer", go, "review-1"), admit("partner", go, "review-1")]).toEqual(["legal_review_missing", "admitted", "admitted"]);
  });

  const owned = ownerRetentionPolicy({ confidential_financial: ["compute"] });
  const kept = (id: string, projectId?: string, change: Partial<StoredRecord> = {}) => record(id, { classId: "confidential_financial", createdAt: "2027-01-01T00:00:00Z", ...(projectId ? { projectId } : {}), ...change });
  const held = openVault([kept("ledger", "p1"), kept("forecast", "p1", { derivedFrom: ["ledger"] }), kept("other", "p2"), kept("ledger", "p1", { tenantId: "t2" })]);
  const projects = [{ tenantId: "t1", id: "p1", endedAt: "2027-03-01T00:00:00Z" }, { tenantId: "t1", id: "p2", endedAt: null }, { tenantId: "t2", id: "p1", endedAt: null }];
  const due = (at: string, requests: object[] = []) => planRetention(held, owned, [], requests, at, projects).steps.map(s => `${s.tenantId}/${s.recordId}:${s.action}:${s.cause}`);

  it("keeps a record for the project's life and 90 days, then deletes it and what came from it", () => {
    expect(due("2027-05-29T23:59:59.999Z")).toEqual([]);
    expect(due("2027-05-30T00:00:00Z")).toEqual(["t1/forecast:delete:retention", "t1/ledger:delete:retention"]);
    // An active project keeps its records for as long as it runs.
    expect(due("2037-01-01T00:00:00Z")).toEqual(["t1/forecast:delete:retention", "t1/ledger:delete:retention"]);
  });

  it("lets a deletion request act earlier, and keeps the digest and audit event", () => {
    const early = [{ id: "q1", tenantId: "t1", recordId: "ledger", requestedBy: "owner", at: "2027-02-01T00:00:00Z" }];
    expect(due("2027-02-01T00:00:00Z", early)).toEqual(["t1/forecast:delete:request", "t1/ledger:delete:request"]);
    const after = applyRetention(held, planRetention(held, owned, [], early, "2027-02-01T00:00:00Z", projects));
    expect([readRecord(after, "t1", "forecast"), readRecord(after, "t2", "ledger").status, after.audit.length]).toEqual([{ status: "record_deleted", contentDigest: hash("a") }, "available", 2]);
    expect(JSON.stringify(after)).not.toContain("PRIVATE-forecast");
  });

  it("refuses a record whose project is not known, and a class allows only listed uses", () => {
    expect(() => planRetention(openVault([kept("loose")]), owned, [], [], now, projects)).toThrow("project_unknown:loose");
    expect(() => planRetention(held, owned, [], [], now, [...projects, projects[0]])).toThrow("project_duplicate");
    expect(["compute", "ai_training"].map(use => classAllows(kept("x"), owned, use))).toEqual(["allowed", "class_forbids_use"]);
    expect(owned.legalReviewRef).toBeNull();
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
