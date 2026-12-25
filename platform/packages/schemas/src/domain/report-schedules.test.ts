import { describe, expect, it } from "vitest";
import { approveIssue, correctIssue, deliver, emptyLedger, generate, occurrenceFor, openCopy, withdrawApproval, type GenerationFacts, type ReportSchedule, type ScheduleLedger } from "./report-schedules";

const hash = (c: string) => c.repeat(64);
const schedule: ReportSchedule = { id: "cash-monthly", revision: 1, definitionDigest: hash("d"), cadence: "month_end_business_day", timeZone: "America/Toronto", localTime: "09:00",
  calendarId: "fictional-ca", holidays: [], skippedTime: "shift_forward", repeatedTime: "first", maximumSnapshotAgeHours: 48, maximumAttempts: 3, usageCap: 3, approvalRequired: false, recipientIds: ["cfo", "auditor"], paused: false };
// 26 February 2027 is a Friday; 28 February is a Sunday.
const facts = (change: Partial<GenerationFacts> = {}): GenerationFacts => ({ attemptId: "a1", now: "2027-02-26T14:05:00Z", snapshotDigest: hash("a"), snapshotAt: "2027-02-26T06:00:00Z", rowCount: 10,
  outputDigest: hash("e"), sourcePermittedAtStart: true, sourcePermittedAtEnd: true, ...change });
const both = [{ recipientId: "cfo", permitted: true, queued: true }, { recipientId: "auditor", permitted: true, queued: true }];
const make = (ledger: ScheduleLedger = emptyLedger, change: Partial<GenerationFacts> = {}, s: Partial<ReportSchedule> = {}, period = "2027-02", backfill = false) => generate(ledger, { ...schedule, ...s }, period, facts(change), backfill);

describe("due time", () => {
  it("rolls back over weekends and holidays", async () => {
    expect(await occurrenceFor(schedule, "2027-02")).toMatchObject({ localDate: "2027-02-26", dueAt: "2027-02-26T14:00:00.000Z", clock: "ordinary" });
    expect((await occurrenceFor({ ...schedule, holidays: ["2027-02-26", "2027-02-25"] }, "2027-02")).localDate).toBe("2027-02-24");
    expect((await occurrenceFor(schedule, "2028-02")).localDate).toBe("2028-02-29");
    expect((await occurrenceFor(schedule, "2027-06")).dueAt).toBe("2027-06-30T13:00:00.000Z");
  });

  it("resolves a skipped local time as declared", async () => {
    // Cairo skipped 00:00 to 01:00 on Friday 25 April 2025.
    const holidays = ["2025-04-28", "2025-04-29", "2025-04-30"];
    const cairo = { ...schedule, timeZone: "Africa/Cairo", localTime: "00:30", holidays };
    expect(await occurrenceFor(cairo, "2025-04")).toMatchObject({ localDate: "2025-04-25", clock: "skipped", dueAt: "2025-04-24T22:30:00.000Z" });
    expect(await occurrenceFor({ ...cairo, skippedTime: "do_not_run" }, "2025-04")).toMatchObject({ clock: "skipped", dueAt: null });
  });

  it("uses the declared one of two repeated local times", async () => {
    // Cairo returned from 00:00 to 23:00 at the end of Thursday 30 October 2025, so 23:30 happened twice.
    const cairo = { ...schedule, timeZone: "Africa/Cairo", localTime: "23:30", holidays: ["2025-10-31"] };
    expect(await occurrenceFor(cairo, "2025-10")).toMatchObject({ clock: "repeated", dueAt: "2025-10-30T20:30:00.000Z" });
    expect((await occurrenceFor({ ...cairo, repeatedTime: "second" }, "2025-10")).dueAt).toBe("2025-10-30T21:30:00.000Z");
  });

  it("changes the key with the revision and refuses unknown zones", async () => {
    const [a, b, c] = await Promise.all([occurrenceFor(schedule, "2027-02"), occurrenceFor(schedule, "2027-02"), occurrenceFor({ ...schedule, revision: 2 }, "2027-02")]);
    expect(a.key).toBe(b.key); expect(a.key).not.toBe(c.key);
    await expect(occurrenceFor({ ...schedule, timeZone: "Mars/Base" }, "2027-02")).rejects.toThrow();
    await expect(occurrenceFor({ ...schedule, recipientIds: ["cfo", "cfo"] }, "2027-02")).rejects.toThrow("a recipient is repeated");
  });
});

describe("one issue for each occurrence", () => {
  it("absorbs overlapping triggers and lost acknowledgments", async () => {
    const first = await make();
    expect(first.result).toBe("generated");
    for (const attemptId of ["a1", "a2"]) expect(await make(first.ledger, { attemptId, outputDigest: hash("f") })).toEqual({ ledger: first.ledger, result: "already_issued" });
    expect(first.ledger.issues).toMatchObject([{ number: 1, usageEntries: 1, outputDigest: hash("e"), notes: [] }]);
  });

  it("bounds retries and charges only the issued copy", async () => {
    let ledger = emptyLedger;
    for (const attemptId of ["a1", "a2", "a3"]) ledger = (await make(ledger, { attemptId, outputDigest: null })).ledger;
    expect(await make(ledger, { attemptId: "a3" })).toMatchObject({ result: "duplicate_attempt" });
    expect(await make(ledger, { attemptId: "a4" })).toMatchObject({ result: "attempts_exhausted" });
    expect(ledger.issues[0]).toMatchObject({ usageEntries: 0, outputDigest: null });
  });

  it.each([
    [{ now: "2027-02-26T13:59:59Z" }, {}, "not_due"], [{}, { paused: true }, "paused"], [{ snapshotAt: "2027-02-24T14:04:59Z" }, {}, "snapshot_stale"],
    [{ snapshotAt: "2027-02-26T14:05:01Z" }, {}, "snapshot_in_future"], [{ sourcePermittedAtStart: false }, {}, "source_not_permitted"], [{ sourcePermittedAtEnd: false }, {}, "suppressed"],
  ] as [Partial<GenerationFacts>, Partial<ReportSchedule>, string][])("stops on %o %o", async (change, s, result) => {
    const step = await make(emptyLedger, change, s);
    expect(step.result).toBe(result);
    expect(step.ledger.issues.every(i => i.outputDigest === null && i.usageEntries === 0)).toBe(true);
  });

  it("labels late and empty periods and needs a request to backfill", async () => {
    expect((await make(emptyLedger, { now: "2027-02-26T16:00:00Z", rowCount: 0 })).ledger.issues[0]!.notes).toEqual(["late", "empty_period"]);
    const later = { now: "2027-04-01T00:00:00Z", snapshotAt: "2027-03-31T12:00:00Z" };
    expect((await make(emptyLedger, later)).result).toBe("backfill_required");
    expect((await make(emptyLedger, later, {}, "2027-02", true)).ledger.issues[0]!.notes).toEqual(["late", "backfill"]);
  });
});

describe("months without a due time", () => {
  const march = Array.from({ length: 31 }, (_, i) => `2027-03-${String(i + 1).padStart(2, "0")}`);
  it("does not let one stop or reopen the month before it", async () => {
    expect((await make(emptyLedger, {}, { holidays: march })).result).toBe("generated");
    await expect(occurrenceFor({ ...schedule, holidays: march }, "2027-03")).rejects.toThrow("no_business_day");
    const later = { now: "2027-05-03T00:00:00Z", snapshotAt: "2027-05-02T12:00:00Z" };
    expect((await make(emptyLedger, later, { holidays: march })).result).toBe("backfill_required");
    expect((await make(emptyLedger, { ...later, now: "2027-04-15T00:00:00Z", snapshotAt: "2027-04-14T12:00:00Z" }, { holidays: march })).result).toBe("generated");
    // Cairo's skipped time leaves April 2025 without a run.
    const cairo = { timeZone: "Africa/Cairo", localTime: "00:30", skippedTime: "do_not_run" as const, holidays: ["2025-04-28", "2025-04-29", "2025-04-30"] };
    expect((await make(emptyLedger, later, cairo, "2025-04")).result).toBe("clock_time_skipped");
    expect((await make(emptyLedger, later, cairo, "2025-03")).result).toBe("backfill_required");
  });
});

describe("delivery", () => {
  it("keeps availability, failure and retrieval separate", async () => {
    const { ledger } = await make(); const key = ledger.issues[0]!.key;
    const sent = deliver(ledger, schedule, key, 1, "2027-02-26T15:00:00Z", [both[0]!, { ...both[1]!, queued: false }], true);
    expect(sent.ledger.issues[0]!.deliveries).toMatchObject([{ recipientId: "cfo", state: "available" }, { recipientId: "auditor", state: "failed", reason: "inbox_unreachable" }]);
    const retried = deliver(sent.ledger, schedule, key, 1, "2027-02-26T16:00:00Z", both, true).ledger;
    expect(retried.issues[0]!.deliveries.map(d => [d.state, d.at])).toEqual([["available", "2027-02-26T15:00:00Z"], ["available", "2027-02-26T16:00:00Z"]]);
    expect(openCopy(retried, key, 1, "cfo", "2027-02-26T17:00:00Z", false).result).toBe("permission_withdrawn");
    const opened = openCopy(retried, key, 1, "cfo", "2027-02-26T17:00:00Z", true);
    expect(opened.ledger.issues[0]!.deliveries.map(d => d.state)).toEqual(["retrieved", "available"]);
    expect(openCopy(opened.ledger, key, 1, "stranger", "2027-02-26T17:00:00Z", true).result).toBe("not_available");
  });

  it("suppresses a revoked recipient without naming them to another", async () => {
    const { ledger } = await make(); const key = ledger.issues[0]!.key;
    const out = deliver(ledger, schedule, key, 1, "2027-02-26T15:00:00Z", [both[0]!, { ...both[1]!, permitted: false }], true).ledger.issues[0]!.deliveries;
    expect(out).toMatchObject([{ state: "available" }, { state: "suppressed", reason: "recipient_not_permitted" }]);
    expect(JSON.stringify(out[0])).not.toContain("auditor");
    expect(deliver(ledger, schedule, key, 1, "2027-02-26T15:00:00Z", both, false).ledger.issues[0]!.deliveries.every(d => d.state === "suppressed")).toBe(true);
  });

  it("requires approval when the snapshot changed between attempts", async () => {
    const failed = await make(emptyLedger, { outputDigest: null });
    const { ledger } = await make(failed.ledger, { attemptId: "a2", snapshotDigest: hash("b") }); const key = ledger.issues[0]!.key;
    expect(deliver(ledger, schedule, key, 1, "2027-02-26T15:00:00Z", both, true).result).toBe("approval_required");
    expect(approveIssue(ledger, key, 1, hash("f")).result).toBe("output_mismatch");
    expect(deliver(approveIssue(ledger, key, 1, hash("e")).ledger, schedule, key, 1, "2027-02-26T15:00:00Z", both, true).result).toBe("reconciled");
  });

  it("waits for approval when the schedule asks for it", async () => {
    const { ledger } = await make(); const key = ledger.issues[0]!.key, strict = { ...schedule, approvalRequired: true };
    expect(deliver(ledger, strict, key, 1, "2027-02-26T15:00:00Z", both, true).result).toBe("approval_required");
    expect(deliver(approveIssue(ledger, key, 1, hash("e")).ledger, strict, key, 1, "2027-02-26T15:00:00Z", both, true).result).toBe("reconciled");
  });

  it("keeps the record of someone taken off the schedule, and stops their access", async () => {
    const { ledger } = await make(); const key = ledger.issues[0]!.key, at = "2027-02-26T16:00:00Z", fewer = { ...schedule, recipientIds: ["cfo"] };
    const sent = deliver(ledger, schedule, key, 1, "2027-02-26T15:00:00Z", both, true).ledger, read = openCopy(sent, key, 1, "auditor", at, true).ledger;
    const states = (l: ScheduleLedger) => l.issues[0]!.deliveries.map(d => [d.recipientId, d.state, d.reason]);
    const afterReading = deliver(read, fewer, key, 1, at, both, true).ledger, unread = deliver(sent, fewer, key, 1, at, both, true).ledger;
    expect(states(afterReading)).toEqual([["cfo", "available", null], ["auditor", "retrieved", "recipient_removed"]]);
    expect(states(unread)).toEqual([["cfo", "available", null], ["auditor", "suppressed", "recipient_removed"]]);
    for (const l of [afterReading, unread]) expect(openCopy(l, key, 1, "auditor", at, true).result).toBe("not_available");
    expect(openCopy(deliver(afterReading, schedule, key, 1, at, both, true).ledger, key, 1, "auditor", at, true).result).toBe("opened");
  });

  it("does not let a new schedule revision replace a withdrawn copy without approval", async () => {
    const { ledger } = await make(); const at = "2027-02-26T16:00:00Z", next = { ...schedule, revision: 2 };
    const stopped = withdrawApproval(ledger, ledger.issues[0]!.key, 1, at, "Reviewer changed the decision").ledger;
    const again = (await make(stopped, { attemptId: "b1" }, next)).ledger, key = again.issues[1]!.key;
    expect(again.issues[1]!.notes).toEqual(["replaces_withdrawn"]);
    expect(deliver(again, next, key, 1, at, both, true).result).toBe("approval_required");
    expect(deliver(approveIssue(again, key, 1, hash("e")).ledger, next, key, 1, at, both, true).result).toBe("reconciled");
  });

  it("issues a correction beside the original", async () => {
    const { ledger } = await make(); const key = ledger.issues[0]!.key;
    const sent = deliver(ledger, schedule, key, 1, "2027-02-26T15:00:00Z", both, true).ledger;
    expect(correctIssue(sent, key, " ").result).toBe("reason_required");
    const opened = correctIssue(sent, key, "Scale error").ledger;
    expect(openCopy(opened, key, 1, "cfo", "2027-02-26T17:00:00Z", true).result).toBe("superseded");
    // The first attempt's acknowledgment arrives late, or a new attempt gives the same output.
    expect(await make(opened)).toEqual({ ledger: opened, result: "duplicate_attempt" });
    expect(await make(opened, { attemptId: "a2" })).toEqual({ ledger: opened, result: "correction_unchanged" });
    const fixed = (await make(opened, { attemptId: "a2", outputDigest: hash("f") })).ledger;
    expect(deliver(fixed, schedule, key, 1, "2027-02-26T18:00:00Z", both, true).result).toBe("superseded");
    // A correction to a past period needs no separate backfill request.
    expect((await make(opened, { attemptId: "a2", outputDigest: hash("f"), now: "2027-04-01T00:00:00Z", snapshotAt: "2027-03-31T12:00:00Z" })).result).toBe("generated");
    expect(fixed.issues).toMatchObject([{ number: 1, outputDigest: hash("e") }, { number: 2, corrects: 1, reason: "Scale error", outputDigest: hash("f") }]);
    expect(fixed.issues[0]!.deliveries).toHaveLength(2);
    expect(deliver(fixed, schedule, key, 2, "2027-02-26T18:00:00Z", both, true).result).toBe("approval_required");
    expect((await make(correctIssue(fixed, key, "Again").ledger, { attemptId: "a3" }, { usageCap: 2 })).result).toBe("usage_cap_reached");
  });

  it("stops delivery and opening when the approval is withdrawn, until a correction is approved", async () => {
    const { ledger } = await make(); const key = ledger.issues[0]!.key, later = "2027-02-26T16:00:00Z";
    // One recipient was offline, so a retry is still outstanding when the decision changes.
    const partial = deliver(ledger, schedule, key, 1, "2027-02-26T15:00:00Z", both.map((r, i) => ({ ...r, queued: i === 0 })), true).ledger;
    const first = both[0]!.recipientId, opened = openCopy(partial, key, 1, first, later, true).ledger;
    expect([withdrawApproval(opened, key, 1, later, " ").result, withdrawApproval(opened, key, 1, later, "Reviewer changed the decision").result]).toEqual(["reason_required", "withdrawn"]);
    const stopped = withdrawApproval(opened, key, 1, later, "Reviewer changed the decision").ledger;
    expect([deliver(stopped, schedule, key, 1, later, both, true).result, openCopy(stopped, key, 1, first, later, true).result, approveIssue(stopped, key, 1, hash("e")).result, withdrawApproval(stopped, key, 1, later, "Again").result])
      .toEqual(["approval_withdrawn", "approval_withdrawn", "approval_withdrawn", "approval_withdrawn"]);
    expect(stopped.issues[0]!.deliveries.map(d => d.state)).toEqual(["retrieved", "failed"]);
    const fixed = (await make(correctIssue(stopped, key, "Decision changed").ledger, { attemptId: "a2", outputDigest: hash("f") })).ledger;
    expect(deliver(approveIssue(fixed, key, 2, hash("f")).ledger, schedule, key, 2, later, both, true).result).toBe("reconciled");
  });
});
