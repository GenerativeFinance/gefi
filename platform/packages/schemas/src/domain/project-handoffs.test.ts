import { beforeEach, describe, expect, it } from "vitest";
import { approvalBlockers, emptyHandoffs, inbox, notificationPreview, recordHandoff, type HandoffLog, type Visibility } from "./project-handoffs";

const hash = (c: string) => c.repeat(64), now = "2027-02-10T00:00:00Z";
const artifact = { projectId: "project-1", artifactId: "cash-report", revision: 1, sha256: hash("a") };
const revised = { ...artifact, revision: 2, sha256: hash("b") };
const members: Visibility = [["analyst", "analyst"], ["reviewer", "reviewer"], ["deputy", "reviewer"]].map(([subjectId, role]) => ({ subjectId: subjectId!, projectId: "project-1", roles: [role!] }));
const open = { id: "e1", at: "2027-02-01T00:00:00Z", actorId: "analyst", kind: "open", threadId: "t1", artifact, target: { type: "assumption", id: "bridge" }, question: "Does the 4,500,000 bridge close?", material: true, assigneeId: "reviewer", role: "reviewer", dueAt: "2027-02-05T00:00:00Z" };
let log: HandoffLog;
const send = (event: object, visibility = members) => { const next = recordHandoff(log, event, visibility); log = next.log; return next.result; };
const step = (kind: string, revision: number, change = {}) => ({ id: `${kind}-${revision}`, at: now, actorId: "reviewer", kind, threadId: "t1", revision, ...change });
const resolve = (revision: number, change = {}) => step("resolve", revision, { rationale: "Signed terms seen", evidenceSha256: hash("e"), ...change });
beforeEach(() => { log = emptyHandoffs; expect(send(open)).toBe("recorded"); });

describe("threads", () => {
  it("absorbs a retry and refuses a reused identifier", () => {
    expect([send(open), send({ ...open, question: "Other" }), send({ ...open, id: "e2" })]).toEqual(["duplicate", "event_id_conflict", "thread_exists"]);
    expect(log.threads).toHaveLength(1);
  });

  it("checks assignment and mentions against current visibility", () => {
    const other = { ...open, id: "e2", threadId: "t2" };
    expect(send({ ...other, assigneeId: "outsider" })).toBe("assignee_not_permitted");
    expect(send({ ...other, assigneeId: "analyst" })).toBe("assignee_not_permitted");
    expect(send({ ...other, dueAt: open.at })).toBe("due_in_past");
    expect(send(step("comment", 1, { body: "See this", mentions: ["outsider"] }))).toBe("mention_not_permitted");
    expect(send(step("comment", 1, { body: "See this", mentions: ["deputy"] }))).toBe("recorded");
  });

  it("answers the same for a hidden thread and one that does not exist", () => {
    const comment = step("comment", 1, { actorId: "outsider", body: "x", mentions: [] });
    expect([send(comment), send({ ...comment, threadId: "absent" })]).toEqual(["not_found", "not_found"]);
  });

  it("surfaces a conflicting edit instead of overwriting", () => {
    const edit = step("edit", 1, { actorId: "analyst", question: "Which date?" });
    expect(send(edit)).toBe("recorded");
    expect(send({ ...edit, id: "late", question: "Which amount?" })).toBe("edit_conflict");
    expect(send(step("edit", 2, { question: "Mine" }))).toBe("resolver_not_permitted");
    expect(log.threads[0]!.question).toBe("Which date?");
  });
});

describe("approval blockers", () => {
  it("needs an independent resolution with evidence, not a comment", () => {
    expect(approvalBlockers(log, artifact, members)).toEqual([{ threadId: "t1", reason: "unresolved" }]);
    send(step("comment", 1, { body: "Looks approved to me", mentions: [] }));
    expect(approvalBlockers(log, artifact, members)).toHaveLength(1);
    expect(send(resolve(2, { actorId: "analyst" }))).toBe("resolver_not_permitted");
    expect(send(resolve(2, { actorId: "deputy" }))).toBe("resolver_not_permitted");
    expect(send(resolve(2))).toBe("recorded");
    expect(approvalBlockers(log, artifact, members)).toEqual([]);
    expect(send({ ...resolve(3), id: "again" })).toBe("already_resolved");
    expect(log.events.map(e => e.kind)).toEqual(["open", "comment", "resolve"]);
  });

  it("asks a resolved question again after a revision and keeps old comments", () => {
    send(step("comment", 1, { body: "First view", mentions: [] })); send(resolve(2));
    expect(approvalBlockers(log, revised, members)).toEqual([{ threadId: "t1", reason: "asked_of_older_revision" }]);
    expect(send(step("carry_forward", 3, { artifact }))).toBe("artifact_not_newer");
    expect(send(step("carry_forward", 3, { artifact: revised }))).toBe("recorded");
    expect(log.threads[0]).toMatchObject({ state: "open", artifact: { revision: 2 }, evidenceSha256: null, comments: [{ artifactRevision: 1, body: "First view" }] });
    expect(approvalBlockers(log, revised, members)).toEqual([{ threadId: "t1", reason: "unresolved" }]);
  });

  it("shows a departed assignee and records the reassignment", () => {
    const left = members.filter(m => m.subjectId !== "reviewer");
    expect(approvalBlockers(log, artifact, left)).toEqual([{ threadId: "t1", reason: "assignee_left" }]);
    expect(send(step("reassign", 1, { actorId: "analyst", assigneeId: "outsider", reason: "Left" }), left)).toBe("assignee_not_permitted");
    expect(send(step("reassign", 1, { actorId: "analyst", assigneeId: "deputy", reason: "Left" }), left)).toBe("recorded");
    expect(send(resolve(2, { actorId: "deputy" }), left)).toBe("recorded");
  });
});

describe("inbox", () => {
  it("orders by due date with owner and evidence status", () => {
    send({ ...open, id: "e2", threadId: "t2", dueAt: "2027-02-03T00:00:00Z" }); send({ ...open, id: "e3", threadId: "t3", dueAt: "2027-02-12T00:00:00Z" });
    expect(inbox(log, "reviewer", members, now)).toMatchObject({ unread: 3, items: [{ threadId: "t2", overdue: true }, { threadId: "t1", overdue: true, ownerId: "reviewer", evidence: "missing" }, { threadId: "t3", overdue: false }] });
  });

  it("drops items and counts when a role or project is lost, and shows no values", () => {
    expect(inbox(log, "reviewer", [{ subjectId: "reviewer", projectId: "project-1", roles: ["viewer"] }], now)).toEqual({ unread: 0, items: [] });
    expect(inbox(log, "reviewer", [], now)).toEqual({ unread: 0, items: [] });
    expect(JSON.stringify([inbox(log, "reviewer", members, now), notificationPreview(log.threads[0]!)])).not.toMatch(/4,500,000|project-1|cash-report/);
  });
});
