import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contextBlock, firstInvalid, invitationErrors, keepRefusal, parseEditorState, reviewInvitation, taskErrors, zonedToUtc,
  EMPTY_INVITATION, INVITATION_ORDER, TASK_ORDER,
} from "./collaboration-drafts.ts";

const runs = ["RUN-2291", "RUN-2292"];

test("reported defect: Discussion filled, Remediation empty → the error is on Remediation only", () => {
  const errors = taskErrors({ sourceRun: "RUN-2292", comment: "Source date needs review.", remediation: "" }, runs);
  assert.deepEqual(Object.keys(errors), ["remediation"]);
  assert.equal(firstInvalid(TASK_ORDER, errors), "remediation");
});

test("inverse: Remediation filled, Discussion empty → the error is on Discussion only and names the run", () => {
  const errors = taskErrors({ sourceRun: "RUN-2291", comment: "  ", remediation: "Re-check the source date." }, runs);
  assert.deepEqual(Object.keys(errors), ["comment"]);
  assert.match(errors.comment, /RUN-2291/);
});

test("a run from another project is not accepted as the source", () => {
  assert.deepEqual(Object.keys(taskErrors({ sourceRun: "RUN-2291", comment: "a", remediation: "b" }, [])), ["sourceRun"]);
});

test("invitation errors are per field and in on-screen order", () => {
  const errors = invitationErrors({ ...EMPTY_INVITATION, email: "not-an-email", date: "2026-11-30" });
  assert.deepEqual(Object.keys(errors).sort(), ["date", "email"]);
  assert.equal(firstInvalid(INVITATION_ORDER, errors), "email");
  assert.deepEqual(invitationErrors({ ...EMPTY_INVITATION, email: "demo@example.com" }), {});
  assert.match(invitationErrors({ ...EMPTY_INVITATION, email: "a@b.co", date: "2027-06-01" }).date, /at most 90 days/);
  assert.match(invitationErrors({ ...EMPTY_INVITATION, email: "a@b.co", date: "2027-03-14", time: "02:30", timezone: "America/New_York" }).time, /does not exist/);
});

test("expiry converts the chosen timezone to an exact UTC instant", () => {
  assert.equal(zonedToUtc("2026-12-08", "17:00", "UTC"), "2026-12-08T17:00:00Z");
  assert.equal(zonedToUtc("2026-12-08", "17:00", "America/New_York"), "2026-12-08T22:00:00Z");
  assert.equal(zonedToUtc("2026-12-08", "17:00", "Asia/Singapore"), "2026-12-08T09:00:00Z");
  assert.equal(zonedToUtc("2026-02-30", "10:00", "UTC"), null);
  const review = reviewInvitation("PRJ-014", { ...EMPTY_INVITATION, email: " demo@example.com ", timezone: "Europe/London" });
  assert.deepEqual(review, { kind: "invitation", project: "PRJ-014", email: "demo@example.com", role: "report_observer",
    timezone: "Europe/London", local: "2026-12-08 17:00", utc: "2026-12-08T17:00:00Z" });
});

test("revoked, expired, no access and offline each block, naming the project", () => {
  assert.equal(contextBlock({ project: "PRJ-014", access: "active", online: true }), null);
  for (const [access, online, pattern] of [["revoked", true, /revoked/], ["expired", true, /expired/], ["no_access", true, /do not have access/], ["active", false, /offline/]])
    assert.match(contextBlock({ project: "PRJ-014", access, online }), pattern);
});

test("a reviewed draft is never kept in a different project, for a different recipient or against a different run", () => {
  const ctx = { project: "PRJ-014", access: "active", online: true, runs };
  const inv = { ...EMPTY_INVITATION, email: "demo@example.com" };
  const review = reviewInvitation("PRJ-014", inv);
  assert.equal(keepRefusal(review, ctx, inv), null);
  assert.match(keepRefusal(review, { ...ctx, project: "PRJ-011" }, inv), /not attached to PRJ-011/);
  assert.match(keepRefusal(review, ctx, { ...inv, email: "other@example.com" }), /recipient changed/);
  assert.match(keepRefusal(review, { ...ctx, access: "revoked" }, inv), /revoked/);
  assert.match(keepRefusal(review, { ...ctx, online: false }, inv), /offline/);
  const task = { sourceRun: "RUN-2292", comment: "c", remediation: "r" };
  const taskReview = { kind: "task", project: "PRJ-014", ...task };
  assert.equal(keepRefusal(taskReview, ctx, task), null);
  assert.match(keepRefusal(taskReview, ctx, { ...task, sourceRun: "RUN-2291" }), /source run changed/);
  assert.match(keepRefusal(taskReview, { ...ctx, runs: ["RUN-2291"] }, task), /not reattached/);
});

test("editor state parsing tolerates missing or corrupt storage", () => {
  assert.deepEqual(parseEditorState(null), { invitations: {}, tasks: {} });
  assert.deepEqual(parseEditorState("{oops"), { invitations: {}, tasks: {} });
  const saved = { invitations: { "PRJ-014": EMPTY_INVITATION }, tasks: {} };
  assert.deepEqual(parseEditorState(JSON.stringify(saved)), saved);
});
