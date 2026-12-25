/** Offline reference for #1554: when a recurring report is due, and what is known about each issued copy. It starts no
 * job and sends nothing. The caller supplies the current permission, review and recipient facts at every step. */
import { z } from "zod";
import { Digest, Id, Timestamp, digest, immutable } from "./common";

const zoneValid = (zone: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true; } catch { return false; } };
export const ReportSchedule = z.strictObject({
  id: Id, revision: z.number().int().positive(), definitionDigest: Digest,
  cadence: z.literal("month_end_business_day"), timeZone: z.string().refine(zoneValid, "unknown time zone"),
  localTime: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  calendarId: Id, holidays: z.array(z.iso.date()),
  /** A local time skipped by a clock change moves forward by the gap, or that occurrence does not run. */
  skippedTime: z.enum(["shift_forward", "do_not_run"]),
  /** A local time that happens twice uses the named one. */
  repeatedTime: z.enum(["first", "second"]),
  maximumSnapshotAgeHours: z.number().int().positive(), maximumAttempts: z.number().int().min(1).max(10),
  usageCap: z.number().int().positive(), approvalRequired: z.boolean(), recipientIds: z.array(Id).min(1).refine(ids => new Set(ids).size === ids.length, "a recipient is repeated"), paused: z.boolean(),
});
export type ReportSchedule = z.infer<typeof ReportSchedule>;
const Period = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);

function wallClock(instant: number, zone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(instant).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** UTC instants at which a zone's clock shows this time: none in a gap, two in an overlap. */
function instantsAt(local: string, zone: string): { instants: number[]; shifted: number } {
  const naive = Date.parse(`${local}:00Z`);
  const offset = (at: number) => Date.parse(`${wallClock(at, zone)}:00Z`) - at;
  const before = offset(naive - 86_400_000), after = offset(naive + 86_400_000);
  const instants = [...new Set([naive - before, naive - after])].filter(at => wallClock(at, zone) === local).sort((a, b) => a - b);
  return { instants, shifted: naive - before };
}

export type Occurrence = { key: string; period: string; localDate: string; dueAt: string | null; clock: "ordinary" | "skipped" | "repeated" };

/** The occurrence for one month. The key changes with the schedule revision, never with how often it is triggered. */
export async function occurrenceFor(input: unknown, period: string): Promise<Occurrence> {
  const schedule = ReportSchedule.parse(input);
  const [year, month] = Period.parse(period).split("-").map(Number) as [number, number];
  let day = Date.UTC(year, month, 0);
  const text = () => new Date(day).toISOString().slice(0, 10);
  while ([0, 6].includes(new Date(day).getUTCDay()) || schedule.holidays.includes(text())) {
    day -= 86_400_000;
    if (text().slice(0, 7) !== period) throw new Error("no_business_day");
  }
  const { instants, shifted } = instantsAt(`${text()}T${schedule.localTime}`, schedule.timeZone);
  const clock = instants.length === 0 ? "skipped" : instants.length === 2 ? "repeated" : "ordinary";
  const due = clock === "skipped" ? (schedule.skippedTime === "shift_forward" ? shifted : null) : schedule.repeatedTime === "second" ? instants.at(-1)! : instants[0]!;
  return { key: await digest("report-occurrence", { scheduleId: schedule.id, revision: schedule.revision, period }), period, localDate: text(),
    dueAt: due === null ? null : new Date(due).toISOString(), clock };
}

export type Delivery = { recipientId: string; state: "available" | "suppressed" | "failed" | "retrieved"; at: string; reason: string | null };
export type Issue = {
  key: string; period: string; number: number; corrects: number | null; reason: string | null;
  attempts: { id: string; at: string; outcome: "generated" | "failed" | "suppressed" }[];
  outputDigest: string | null; snapshotDigest: string | null; notes: ("late" | "empty_period" | "snapshot_changed" | "backfill" | "replaces_withdrawn")[];
  approvedDigest: string | null; withdrawn: { at: string; reason: string } | null; deliveries: Delivery[]; usageEntries: number;
};
export type ScheduleLedger = { issues: Issue[] };
export const emptyLedger: ScheduleLedger = { issues: [] };

const Facts = z.strictObject({ attemptId: Id, now: Timestamp, snapshotDigest: Digest, snapshotAt: Timestamp, rowCount: z.number().int().nonnegative(),
  /** Null when generation failed. */
  outputDigest: Digest.nullable(), sourcePermittedAtStart: z.boolean(), sourcePermittedAtEnd: z.boolean() });
export type GenerationFacts = z.infer<typeof Facts>;
export type StepResult = { ledger: ScheduleLedger; result: string };

const update = (ledger: ScheduleLedger, issue: Issue): ScheduleLedger => {
  const same = (i: Issue) => i.key === issue.key && i.number === issue.number;
  return immutable({ issues: ledger.issues.some(same) ? ledger.issues.map(i => same(i) ? issue : i) : [...ledger.issues, issue] }) as ScheduleLedger;
};
const latest = (ledger: ScheduleLedger, key: string) => ledger.issues.filter(i => i.key === key).at(-1);
const newIssue = (occurrence: Occurrence, number: number, corrects: number | null, reason: string | null): Issue =>
  ({ key: occurrence.key, period: occurrence.period, number, corrects, reason, attempts: [], outputDigest: null, snapshotDigest: null, notes: [], approvedDigest: null, withdrawn: null, deliveries: [], usageEntries: 0 });

/** When the first month after this one that has a due time is due. A month can have none: no business day, or a skipped time. */
export async function nextDue(schedule: ReportSchedule, period: string): Promise<number | null> {
  const [year, month] = period.split("-").map(Number) as [number, number];
  for (let ahead = 0; ahead < 12; ahead++) {
    const next = await occurrenceFor(schedule, new Date(Date.UTC(year, month + ahead, 1)).toISOString().slice(0, 7)).catch((error: Error) => { if (error.message !== "no_business_day") throw error; return null; });
    if (next?.dueAt) return Date.parse(next.dueAt);
  }
  return null;
}

/** Record one generation attempt. A second trigger, or a retry after a lost acknowledgment, returns the issued copy. */
export async function generate(ledger: ScheduleLedger, scheduleInput: unknown, period: string, factInput: unknown, backfill = false): Promise<StepResult> {
  const schedule = ReportSchedule.parse(scheduleInput);
  const facts = Facts.parse(factInput);
  const occurrence = await occurrenceFor(schedule, period);
  const now = Date.parse(facts.now);
  const issue = latest(ledger, occurrence.key) ?? newIssue(occurrence, 1, null, null);
  if (issue.outputDigest !== null) return { ledger, result: "already_issued" };
  // A late retry of an earlier issue's attempt must not become the output of its correction.
  if (ledger.issues.some(i => i.key === occurrence.key && i.attempts.some(a => a.id === facts.attemptId))) return { ledger, result: "duplicate_attempt" };
  if (schedule.paused) return { ledger, result: "paused" };
  if (occurrence.dueAt === null) return { ledger, result: "clock_time_skipped" };
  if (now < Date.parse(occurrence.dueAt)) return { ledger, result: "not_due" };
  // The next occurrence is due, so this period is history and needs an explicit one-period request.
  const next = await nextDue(schedule, period), past = next !== null && now >= next;
  if (past && !backfill && issue.corrects === null) return { ledger, result: "backfill_required" };
  if (issue.attempts.length >= schedule.maximumAttempts) return { ledger, result: "attempts_exhausted" };
  if (ledger.issues.filter(i => i.period === period).reduce((n, i) => n + i.usageEntries, 0) >= schedule.usageCap) return { ledger, result: "usage_cap_reached" };
  const age = now - Date.parse(facts.snapshotAt);
  if (age < 0) return { ledger, result: "snapshot_in_future" };
  if (age > schedule.maximumSnapshotAgeHours * 3_600_000) return { ledger, result: "snapshot_stale" };
  if (!facts.sourcePermittedAtStart) return { ledger, result: "source_not_permitted" };
  const corrected = ledger.issues.find(i => i.key === occurrence.key && i.number === issue.corrects);
  if (corrected && facts.outputDigest === corrected.outputDigest) return { ledger, result: "correction_unchanged" };
  // The key changes with the schedule revision, so a withdrawn copy of this period can sit under another key.
  const replaces = ledger.issues.some(i => i.period === period && i.key !== occurrence.key && i.withdrawn !== null);
  const outcome = facts.outputDigest === null ? "failed" as const : facts.sourcePermittedAtEnd ? "generated" as const : "suppressed" as const;
  const done = outcome === "generated";
  const notes: Issue["notes"] = [...(now - Date.parse(occurrence.dueAt) > 3_600_000 ? ["late" as const] : []), ...(facts.rowCount === 0 ? ["empty_period" as const] : []),
    ...(issue.snapshotDigest !== null && issue.snapshotDigest !== facts.snapshotDigest ? ["snapshot_changed" as const] : []), ...(past && backfill ? ["backfill" as const] : []), ...(replaces ? ["replaces_withdrawn" as const] : [])];
  return { result: outcome, ledger: update(ledger, { ...issue, attempts: [...issue.attempts, { id: facts.attemptId, at: facts.now, outcome }],
    outputDigest: done ? facts.outputDigest : null, snapshotDigest: facts.snapshotDigest, notes: [...new Set([...issue.notes, ...notes])], usageEntries: issue.usageEntries + (done ? 1 : 0) }) };
}

const find = (ledger: ScheduleLedger, key: string, number: number) => { const issue = ledger.issues.find(i => i.key === key && i.number === number); if (!issue) throw new Error("issue_unknown"); return issue; };

export function approveIssue(ledger: ScheduleLedger, key: string, number: number, outputDigest: string): StepResult {
  const issue = find(ledger, key, number);
  if (issue.outputDigest === null || issue.outputDigest !== outputDigest) return { ledger, result: "output_mismatch" };
  if (issue.withdrawn) return { ledger, result: "approval_withdrawn" };
  return { ledger: update(ledger, { ...issue, approvedDigest: outputDigest }), result: "approved" };
}

/** A changed decision stops further delivery and opening. The issue is not approved again; a corrected one replaces it. */
export function withdrawApproval(ledger: ScheduleLedger, key: string, number: number, at: string, reason: string): StepResult {
  const issue = find(ledger, key, number);
  if (!reason.trim()) return { ledger, result: "reason_required" };
  if (issue.outputDigest === null) return { ledger, result: "not_generated" };
  if (issue.withdrawn) return { ledger, result: "approval_withdrawn" };
  return { ledger: update(ledger, { ...issue, withdrawn: { at: Timestamp.parse(at), reason } }), result: "withdrawn" };
}

/** Make the issue available in the private inbox. A changed snapshot, a correction and a
 * replacement for a withdrawn copy always need approval. Each recipient's result
 * names only that recipient, and a queue acknowledgment is availability, never receipt. */
export function deliver(ledger: ScheduleLedger, scheduleInput: unknown, key: string, number: number, now: string,
  recipients: readonly { recipientId: string; permitted: boolean; queued: boolean }[], sourcePermitted: boolean): StepResult {
  const schedule = ReportSchedule.parse(scheduleInput);
  const issue = find(ledger, key, number);
  Timestamp.parse(now);
  if (issue.outputDigest === null) return { ledger, result: "not_generated" };
  if (latest(ledger, key)!.number !== number) return { ledger, result: "superseded" };
  if (issue.withdrawn) return { ledger, result: "approval_withdrawn" };
  if ((schedule.approvalRequired || issue.notes.includes("snapshot_changed") || issue.notes.includes("replaces_withdrawn") || issue.corrects !== null) && issue.approvedDigest !== issue.outputDigest) return { ledger, result: "approval_required" };
  const deliveries = schedule.recipientIds.map((recipientId): Delivery => {
    const previous = issue.deliveries.find(d => d.recipientId === recipientId);
    if (previous && (previous.state === "available" || previous.state === "retrieved")) return { ...previous, reason: null };
    const fact = recipients.find(r => r.recipientId === recipientId);
    if (!sourcePermitted) return { recipientId, state: "suppressed", at: now, reason: "source_not_permitted" };
    if (!fact?.permitted) return { recipientId, state: "suppressed", at: now, reason: "recipient_not_permitted" };
    return fact.queued ? { recipientId, state: "available", at: now, reason: null } : { recipientId, state: "failed", at: now, reason: "inbox_unreachable" };
  });
  // Someone taken off the schedule can no longer open the copy, but the record of what they received stays.
  const removed = issue.deliveries.filter(d => !schedule.recipientIds.includes(d.recipientId))
    .map((d): Delivery => d.state === "available" ? { ...d, state: "suppressed", at: now, reason: "recipient_removed" } : { ...d, reason: "recipient_removed" });
  return { ledger: update(ledger, { ...issue, deliveries: [...deliveries, ...removed] }), result: "reconciled" };
}

/** Only opening the copy, with permission and approval still in force, counts as retrieval. */
export function openCopy(ledger: ScheduleLedger, key: string, number: number, recipientId: string, now: string, permitted: boolean): StepResult {
  const issue = find(ledger, key, number);
  const delivery = issue.deliveries.find(d => d.recipientId === recipientId);
  if (!delivery || delivery.reason === "recipient_removed" || (delivery.state !== "available" && delivery.state !== "retrieved")) return { ledger, result: "not_available" };
  if (!permitted) return { ledger, result: "permission_withdrawn" };
  if (latest(ledger, key)!.number !== number) return { ledger, result: "superseded" };
  if (issue.withdrawn) return { ledger, result: "approval_withdrawn" };
  if (delivery.state === "retrieved") return { ledger, result: "opened" };
  return { ledger: update(ledger, { ...issue, deliveries: issue.deliveries.map(d => d === delivery ? { ...d, state: "retrieved", at: Timestamp.parse(now) } : d) }), result: "opened" };
}

/** Start a corrected issue. The earlier one stays, with its own deliveries. */
export function correctIssue(ledger: ScheduleLedger, key: string, reason: string): StepResult {
  const issue = latest(ledger, key);
  if (!issue || issue.outputDigest === null) return { ledger, result: "nothing_to_correct" };
  if (!reason.trim()) return { ledger, result: "reason_required" };
  return { ledger: update(ledger, { ...newIssue({ key, period: issue.period } as Occurrence, issue.number + 1, issue.number, reason) }), result: "correction_opened" };
}
