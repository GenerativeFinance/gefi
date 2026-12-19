import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_DRAFT, FIELD_CHOICES, GRANT_TODAY, MEMBERS_AFTER_CHANGE, OFFERED_FIELDS, TERMS_END, accessText, checkGrant,
  dropFormerMembers, grantSummary, isRealDate, longestGrantDays, storableDraft, utcDays,
} from "./sharing-grant.ts";
import { forgetSharingDrafts, keepGrantDraft, keepReview, keptGrantDraft, keptReview } from "./sharing-draft-memory.ts";

test("day counts are whole UTC days with the end excluded", () => {
  assert.equal(GRANT_TODAY, "2026-12-10");
  assert.equal(TERMS_END, "2027-06-30");
  assert.equal(utcDays("2026-12-10", "2027-03-31"), 111);
  assert.equal(utcDays("2026-12-10", "2027-06-30"), 202);
  assert.equal(utcDays("2026-12-10", "2027-02-28"), 80);
  assert.equal(longestGrantDays(), 202);
});

test("only real calendar dates written YYYY-MM-DD are accepted", () => {
  assert.equal(isRealDate("2027-02-28"), true);
  assert.equal(isRealDate("2027-02-29"), false);
  assert.equal(isRealDate("2027-3-31"), false);
  assert.equal(isRealDate("31/03/2027"), false);
});

test("offered fields are the schema minus the locally marked sensitive fields", () => {
  assert.equal(OFFERED_FIELDS.length, 8 - 2);
  assert.ok(!OFFERED_FIELDS.includes("customer_id") && !OFFERED_FIELDS.includes("billing_email"));
  assert.deepEqual(FIELD_CHOICES.subset, ["amount", "service_month", "currency", "status"]);
});

test("the default draft is valid and its summary is computed from the fields", () => {
  const check = checkGrant(DEFAULT_DRAFT);
  assert.deepEqual(check.errors, {});
  assert.equal(check.state, null);
  assert.equal(accessText(DEFAULT_DRAFT), "10 Dec 2026 to 31 Mar 2027, 111 days");
  assert.match(grantSummary(DEFAULT_DRAFT), /^Recipients: Ana Ribeiro and Tomás Vidal \(PRJ-014\)\. Purpose: evaluation, cash-flow runway planning with MDL-0007 v1\.3\./);
  assert.match(grantSummary({ ...DEFAULT_DRAFT, expiry: "2027-02-28" }), /10 Dec 2026 to 28 Feb 2027, 80 days/);
});

test("training is refused as not permitted by the recorded terms", () => {
  const check = checkGrant({ ...DEFAULT_DRAFT, purpose: "training" });
  assert.equal(check.state, "purposeno");
  assert.match(check.errors.purpose, /^Training is not permitted by the recorded terms\. POL-0131 v1 allows evaluation and derived artifacts\.$/);
});

test("an expiry after the terms is refused, quoting the typed date and the 202 days", () => {
  const check = checkGrant({ ...DEFAULT_DRAFT, expiry: "2027-07-15" });
  assert.equal(check.state, "toolong");
  assert.match(check.errors.expiry, /You entered 15 Jul 2027\. The terms end on 30 Jun 2027, which is 202 days from today\./);
  assert.deepEqual(checkGrant({ ...DEFAULT_DRAFT, expiry: "2027-06-30" }).errors, {}, "the terms end itself is allowed");
});

test("an end on or before the start is reported on Access ends", () => {
  const check = checkGrant({ ...DEFAULT_DRAFT, start: "2027-01-10", expiry: "2027-01-10" });
  assert.match(check.errors.expiry, /must end after it starts \(10 Jan 2027\)/);
  assert.equal(check.errors.start, undefined);
});

test("start dates outside today to the day before the terms end are refused", () => {
  assert.match(checkGrant({ ...DEFAULT_DRAFT, start: "2026-12-09" }).errors.start, /before today/);
  assert.match(checkGrant({ ...DEFAULT_DRAFT, start: "2027-06-30", expiry: "2027-06-30" }).errors.start, /by 29 Jun 2027/);
  assert.match(checkGrant({ ...DEFAULT_DRAFT, start: "2027-02-29" }).errors.start, /real date/);
});

test("a draft identical to active grant GRT-0044 is a conflict", () => {
  const check = checkGrant({ ...DEFAULT_DRAFT, fields: "subset" });
  assert.equal(check.state, "conflict");
  assert.equal(check.conflict.id, "GRT-0044");
  assert.equal(checkGrant({ ...DEFAULT_DRAFT, fields: "subset", recipients: ["Ana Ribeiro"] }).state, null, "other recipients");
});

test("a recipient who left PRJ-014 is removed and named", () => {
  const { draft, removed } = dropFormerMembers(DEFAULT_DRAFT, MEMBERS_AFTER_CHANGE);
  assert.deepEqual(removed, ["Tomás Vidal"]);
  assert.deepEqual(draft.recipients, ["Ana Ribeiro"]);
  assert.match(checkGrant(DEFAULT_DRAFT, { members: MEMBERS_AFTER_CHANGE }).errors.recipient, /Tomás Vidal is not a current member of PRJ-014/);
});

test("notes over 200 characters are refused", () => {
  assert.match(checkGrant({ ...DEFAULT_DRAFT, note: "x".repeat(201) }).errors.note, /at most 200/);
});

test("the draft and its review live in page memory only, as copies, and a reload starts empty", () => {
  forgetSharingDrafts();
  assert.equal(keptGrantDraft(), null);
  assert.equal(keptReview(), null);
  const recipients = [...DEFAULT_DRAFT.recipients];
  const stored = storableDraft({ ...DEFAULT_DRAFT, recipients }, false);
  keepGrantDraft(stored);
  stored.recipients.push("Someone else");
  assert.deepEqual(keptGrantDraft().recipients, DEFAULT_DRAFT.recipients, "a later edit does not reach the kept copy");
  assert.equal(keptGrantDraft().rechecked, false);
  keepReview({ fingerprint: "f", draft: keptGrantDraft(), confirmed: true });
  assert.equal(keptReview().confirmed, true);
  forgetSharingDrafts();
  assert.equal(keptGrantDraft(), null);
  assert.equal(keptReview(), null);
});

test("the stored draft leaves out the free-text note and keeps the fictional grant terms", () => {
  const stored = storableDraft({ ...DEFAULT_DRAFT, note: "Please read the cash fields only." }, true);
  assert.equal(stored.note, "");
  assert.deepEqual(stored.recipients, DEFAULT_DRAFT.recipients);
  keepGrantDraft(stored);
  assert.equal(keptGrantDraft().note, "");
  forgetSharingDrafts();
});
