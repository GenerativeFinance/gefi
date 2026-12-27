import { beforeEach, describe, expect, it } from "vitest";
import { downstreamUse, openReview, recordReview, type ReviewEvent, type ReviewRecord, type ReviewResult } from "./review-decisions";

const hash = (c: string) => c.repeat(64);
const grant = (n: number, change = {}) => ({ grantId: `grant-${n}`, reviewerId: `reviewer-${n}`, scope: "committee",
  from: "2027-01-01T00:00:00Z", until: "2027-12-31T00:00:00Z", conflict: null as string | null, ...change });
const subject = { runDigest: hash("a"), assumptionsDigest: hash("b"), evidenceDigest: hash("c"), scope: "committee",
  attachments: [{ id: "bridge", sha256: hash("d") }], requiredAttachments: ["bridge"], preparerIds: ["preparer"], revision: 1 };
const open = (change = {}, policy = {}, reviewers = [grant(1), grant(2), grant(3)]) => openReview({ subject: { ...subject, ...change },
  policy: { revision: "policy-1", approvalsRequired: 2, dissent: "blocks", ...policy }, reviewers, administrators: ["admin"] });
const bridge = { id: "bridge-close", statement: "Bridge closes for the approved amount", dueAt: "2027-03-31T23:59:59Z", amount: { currency: "USD", minor: "4500000" } };

let record: ReviewRecord;
let day: number;
beforeEach(async () => { record = await open(); day = 1; });
const at = () => `2027-02-${String(day++).padStart(2, "0")}T12:00:00Z`;
type Input = Record<string, unknown>;
const send = (event: Input): ReviewResult => { const next = recordReview(record, event); record = next.record; return next.result; };
const decide = (n: number, decision: string, change: Input = {}): Input => ({ id: `event-${n}-${day}`, kind: "decide", at: at(), actorId: `reviewer-${n}`,
  grantId: `grant-${n}`, subjectDigest: record.subjectDigest, decision, rationaleRef: `note-${n}`, conditions: [], ...change });
const conditional = (n: number) => decide(n, "approve_with_conditions", { conditions: [bridge] });
const evidence = (change: Input = {}): Input => ({ id: `evidence-${day}`, kind: "evidence_for_condition", at: "2027-04-02T00:00:00Z", actorId: "reviewer-2",
  grantId: "grant-2", conditionId: "bridge-close", occurredAt: "2027-03-31T23:59:59Z", amount: bridge.amount, evidenceDigest: hash("e"), ...change });
const use = (now = "2027-03-01T00:00:00Z", digest = record.subjectDigest) => downstreamUse(record, digest, now);

describe("quorum and independence", () => {
  it("needs the required number of separate approvals", () => {
    expect(send(decide(1, "approve"))).toBe("recorded");
    expect(use()).toMatchObject({ allowed: false, status: "pending", outstanding: ["reviewer-2", "reviewer-3"] });
    expect(send(decide(1, "approve"))).toBe("recorded");
    expect(use().status).toBe("pending");
    expect(send(decide(2, "approve"))).toBe("recorded");
    expect(use()).toMatchObject({ allowed: true, status: "approved", approvals: ["reviewer-1", "reviewer-2"], policyRevision: "policy-1" });
  });

  it("refuses a preparer, a conflicted reviewer, another scope and a borrowed grant", async () => {
    record = await open({}, {}, [grant(1, { reviewerId: "preparer" }), grant(2, { conflict: "holds the instrument" }), grant(3, { scope: "risk" })]);
    expect(send(decide(1, "approve", { actorId: "preparer" }))).toBe("self_review");
    expect(send(decide(2, "approve"))).toBe("reviewer_conflicted");
    expect(send(decide(3, "approve"))).toBe("grant_scope");
    expect(send(decide(3, "approve", { actorId: "reviewer-9" }))).toBe("actor_not_permitted");
    expect(send(decide(4, "approve"))).toBe("grant_unknown");
    expect(record.events).toEqual([]);
    expect(record.history).toHaveLength(5);
    expect(use().outstanding).toEqual(["reviewer-3"]);
  });

  it("refuses a missing attachment, a stale revision and a malformed event", async () => {
    const newer = await open({ revision: 2 });
    expect(send(decide(1, "approve", { subjectDigest: newer.subjectDigest }))).toBe("stale_revision");
    expect(send({ ...decide(1, "approve"), note: "extra" })).toBe("event_invalid");
    record = await open({ attachments: [] });
    expect(send(decide(1, "approve"))).toBe("attachment_missing");
    expect(send(decide(1, "request_changes"))).toBe("recorded");
  });
});

describe("dissent", () => {
  it("survives a concurrent approval and blocks use", () => {
    send(decide(1, "approve")); send(decide(3, "reject")); send(decide(2, "approve"));
    expect(use()).toMatchObject({ allowed: false, status: "rejected", approvals: ["reviewer-1", "reviewer-2"],
      dissent: [{ reviewerId: "reviewer-3", decision: "reject", rationaleRef: "note-3" }] });
  });

  it("travels with the result when policy lets use proceed", async () => {
    record = await open({}, { dissent: "recorded" });
    send(decide(1, "approve")); send(decide(3, "request_changes")); send(decide(2, "approve"));
    expect(use()).toMatchObject({ allowed: true, dissent: [{ reviewerId: "reviewer-3", decision: "request_changes" }] });
  });

  it("is removed only by the reviewer who raised it, and stays in the events", () => {
    send(decide(1, "approve")); send(decide(2, "approve")); send(decide(3, "request_changes"));
    expect(use().status).toBe("changes_requested");
    expect(send({ id: "r", kind: "retract", at: at(), actorId: "reviewer-1", grantId: "grant-3" })).toBe("actor_not_permitted");
    expect(send({ id: "r", kind: "retract", at: at(), actorId: "reviewer-3", grantId: "grant-3" })).toBe("recorded");
    expect(use().status).toBe("approved");
    expect(record.events.filter(e => e.kind === "decide")).toHaveLength(3);
  });
});

describe("conditions", () => {
  beforeEach(() => { send(decide(1, "approve")); send(conditional(2)); });

  it("blocks use until the exact amount closes by the date", () => {
    expect(use()).toMatchObject({ allowed: false, status: "conditions_open", conditions: [{ id: "bridge-close", state: "open", setBy: "reviewer-2" }] });
    expect(send(evidence())).toBe("recorded");
    expect(use("2027-04-03T00:00:00Z")).toMatchObject({ allowed: true, conditions: [{ state: "met" }] });
  });

  it.each([[{ amount: { currency: "USD", minor: "4499999" } }], [{ amount: { currency: "CAD", minor: "4500000" } }], [{ occurredAt: "2027-04-01T00:00:00Z" }]])(
    "asks for reassessment after %o", change => {
      expect(send(evidence(change))).toBe("recorded");
      expect(use("2027-04-03T00:00:00Z")).toMatchObject({ allowed: false, status: "reassessment_required", conditions: [{ state: "reassess" }] });
    });

  it("expires after the due instant", () => {
    expect(use("2027-03-31T23:59:59Z").conditions[0]!.state).toBe("open");
    expect(use("2027-04-01T00:00:00Z")).toMatchObject({ allowed: false, status: "reassessment_required", conditions: [{ state: "expired" }] });
  });

  it("does not reuse earlier evidence for a new conditional decision", () => {
    send(evidence());
    const again = { ...conditional(2), id: "again", at: "2027-04-05T00:00:00Z", conditions: [{ ...bridge, dueAt: "2027-05-01T00:00:00Z" }] };
    expect(send(again)).toBe("recorded");
    expect(use("2027-04-06T00:00:00Z").conditions).toMatchObject([{ state: "open" }]);
  });

  it("lets only the reviewer who set a condition clear a reassessment", () => {
    // Someone else then records evidence with an earlier date, as if the late event had never happened.
    send(evidence({ occurredAt: "2027-04-01T00:00:00Z" }));
    expect(send(evidence({ id: "second", at: "2027-04-03T00:00:00Z", actorId: "reviewer-1", grantId: "grant-1" }))).toBe("recorded");
    expect(use("2027-04-04T00:00:00Z")).toMatchObject({ allowed: false, status: "reassessment_required" });
    // A new decision in the same instant as the evidence still counts as later.
    expect(send({ ...conditional(2), id: "again", at: "2027-04-03T00:00:00Z", conditions: [{ ...bridge, dueAt: "2027-05-01T00:00:00Z" }] })).toBe("recorded");
    expect(use("2027-04-04T00:00:00Z").conditions).toMatchObject([{ state: "open" }]);
    expect(send(decide(2, "approve", { id: "plain", at: "2027-04-05T00:00:00Z" }))).toBe("recorded");
    expect(use("2027-04-06T00:00:00Z").status).toBe("approved");
  });

  it("refuses unknown conditions, future events and mismatched forms", () => {
    expect(send(evidence({ conditionId: "other" }))).toBe("condition_unknown");
    expect(send(evidence({ at: "2027-03-01T00:00:00Z" }))).toBe("condition_unknown");
    expect(send(decide(3, "approve_with_conditions"))).toBe("conditions_mismatch");
    expect(send(decide(3, "approve", { conditions: [bridge] }))).toBe("conditions_mismatch");
    expect(send(conditional(3))).toBe("conditions_mismatch");
    expect(send(decide(3, "approve_with_conditions", { conditions: [{ ...bridge, id: "late", dueAt: "2027-01-31T00:00:00Z" }] }))).toBe("conditions_mismatch");
  });
});

describe("lifecycle", () => {
  it("accepts a decision only while the grant runs", async () => {
    record = await open({}, {}, [grant(1, { from: "2027-02-01T12:00:01Z" }), grant(2, { until: "2027-02-02T12:00:00Z" }), grant(3)]);
    expect([send(decide(1, "approve")), send(decide(2, "approve")), send(decide(1, "approve"))]).toEqual(["grant_inactive", "grant_inactive", "recorded"]);
  });

  it("leaves grants and revisions to an administrator", async () => {
    const newer = await open({ revision: 2 });
    expect(send({ id: "m", kind: "reassign", at: at(), actorId: "reviewer-1", fromGrantId: "grant-2", to: grant(4) })).toBe("actor_not_permitted");
    expect(send({ id: "s", kind: "supersede", at: at(), actorId: "reviewer-1", bySubjectDigest: newer.subjectDigest })).toBe("actor_not_permitted");
    const revoke = (id: string) => ({ id, kind: "revoke_grant", at: at(), actorId: "admin", grantId: "grant-1" });
    expect([send(revoke("r1")), send(revoke("r2"))]).toEqual(["recorded", "grant_inactive"]);
  });

  it("keeps a revoked reviewer's past decision and refuses new ones", () => {
    send(decide(1, "approve")); send(decide(2, "approve"));
    expect(send({ id: "revoke", kind: "revoke_grant", at: at(), actorId: "reviewer-3", grantId: "grant-1" })).toBe("actor_not_permitted");
    expect(send({ id: "revoke", kind: "revoke_grant", at: at(), actorId: "admin", grantId: "grant-1" })).toBe("recorded");
    expect(use()).toMatchObject({ status: "approved", approvals: ["reviewer-1", "reviewer-2"] });
    expect(send(decide(1, "reject"))).toBe("grant_inactive");
  });

  it("reassigns only an undecided review and copies no signature", () => {
    send(decide(1, "approve"));
    const to = grant(4);
    const move = (from: number, change = {}) => ({ id: `move-${from}`, kind: "reassign", at: at(), actorId: "admin", fromGrantId: `grant-${from}`, to, ...change });
    expect(send(move(1))).toBe("already_decided");
    expect(send(move(2, { to: grant(3) }))).toBe("reviewer_already_assigned");
    expect(send(move(2))).toBe("recorded");
    expect(use()).toMatchObject({ approvals: ["reviewer-1"], outstanding: ["reviewer-3", "reviewer-4"] });
    expect(send(decide(2, "approve"))).toBe("grant_inactive");
    expect(send(decide(4, "approve"))).toBe("recorded");
    expect(use().allowed).toBe(true);
  });

  it("separates a replay from a reused identifier and an earlier time", () => {
    const first = decide(1, "approve") as ReviewEvent;
    expect([send(first), send(first), send({ ...first, rationaleRef: "changed" })]).toEqual(["recorded", "duplicate", "event_id_conflict"]);
    expect(send(decide(2, "approve", { at: "2027-01-15T00:00:00Z" }))).toBe("event_out_of_order");
    expect(record.history.map(h => h.result)).toEqual(["recorded", "duplicate", "event_id_conflict", "event_out_of_order"]);
  });

  it("closes on withdrawal or supersession and never serves another revision", async () => {
    send(decide(1, "approve")); send(decide(2, "approve"));
    const newer = await open({ revision: 2 });
    expect(use(undefined, newer.subjectDigest)).toMatchObject({ allowed: false, status: "stale_revision" });
    const approved = record;
    expect(send({ id: "w", kind: "withdraw_submission", at: at(), actorId: "reviewer-1" })).toBe("actor_not_permitted");
    expect(send({ id: "w", kind: "withdraw_submission", at: at(), actorId: "preparer" })).toBe("recorded");
    expect(use()).toMatchObject({ allowed: false, status: "withdrawn", approvals: ["reviewer-1", "reviewer-2"] });
    expect(send(decide(3, "approve"))).toBe("review_closed");
    record = approved;
    expect(send({ id: "s", kind: "supersede", at: at(), actorId: "admin", bySubjectDigest: record.subjectDigest })).toBe("stale_revision");
    expect(send({ id: "s", kind: "supersede", at: at(), actorId: "admin", bySubjectDigest: newer.subjectDigest })).toBe("recorded");
    expect(use().status).toBe("superseded");
  });

  it("binds every reviewed component and refuses duplicate reviewers", async () => {
    const digests = await Promise.all([{}, { runDigest: hash("f") }, { assumptionsDigest: hash("f") }, { evidenceDigest: hash("f") }, { attachments: [] }, { scope: "risk" }].map(async c => (await open(c)).subjectDigest));
    expect(new Set(digests).size).toBe(6);
    await expect(open({}, {}, [grant(1), grant(1)])).rejects.toThrow("reviewer_duplicate");
  });
});
