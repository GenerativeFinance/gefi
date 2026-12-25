// Recurring institutional reports (#1554), on the stored report records. A schedule says when a period's report is due, who reviews it
// and who gets which figures. Nothing is emailed. A person issues a period from an approved run that covers it, or a sweep issues every
// due period that exactly one approved run covers. Nothing calls the sweep on a timer yet. Every report and copy still needs its own review.
import { randomUUID } from "node:crypto";
import type { MemoryStore, ReportRecordRow } from "@gefi/db";
import { canonical, digest, Id } from "@gefi/schemas/domain/common";
import { emptyLedger, generate, nextDue, occurrenceFor, ReportSchedule, type GenerationFacts, type ScheduleLedger } from "@gefi/schemas/domain/report-schedules";
import { z } from "zod";
import { AccessError, type Principal } from "./authorization.js";
import type { CopyRequest, ReportRequest } from "./institutional-reports.js";

const Period = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);
const Reason = z.string().trim().min(1).max(4000);
export const ScheduleTerms = z.strictObject({
  audience: z.enum(["board", "investment_committee", "risk"]), reviewerIds: z.array(z.uuid()).min(2).max(5), approvalsRequired: z.number().int().min(2).max(5), dissent: z.enum(["blocks", "recorded"]),
  firstPeriod: Period, ...ReportSchedule.pick({ timeZone: true, localTime: true, calendarId: true, holidays: true, skippedTime: true, repeatedTime: true, maximumSnapshotAgeHours: true, paused: true }).shape,
  recipients: z.array(z.strictObject({ recipientId: z.uuid(), purpose: Id, allowedFigureIds: z.array(Id).min(1).max(200), minimumContributors: z.number().int().min(2).max(1000), validDays: z.number().int().min(1).max(366) })).min(1).max(20),
}).refine(t => new Set(t.reviewerIds).size === t.reviewerIds.length && t.approvalsRequired <= t.reviewerIds.length, "the panel cannot reach its own approval count")
  .refine(t => new Set(t.recipients.map(r => r.recipientId)).size === t.recipients.length, "each reader is listed once");
export const ScheduleChange = z.strictObject({ terms: ScheduleTerms, reason: Reason });
/** `backfill` is the explicit request for one past period. */
export const PeriodIssue = z.strictObject({ period: Period, runId: z.uuid(), cashReviewId: z.uuid(), backfill: z.boolean() });

type Terms = z.infer<typeof ScheduleTerms>;
type VersionRecord = { terms: Terms; reason: string | null };
type OccurrenceRecord = { period: string; version: number; backfill: boolean; reportId: string; facts: GenerationFacts };
type Tx = { state: MemoryStore; actor: Principal; now: Date };
type Entry = { kind: ReportRecordRow["kind"]; record: unknown; subjectDigest?: string; outcome?: string; copyId?: string };
type ReportView = { revision: number; status: string; blocked: string[]; subjectDigest: string; copies: { copyId: string; recipientId: string; state: string; openings: number; revision: number }[] };
/** What this service uses of the report service, inside the same transaction. */
export type ScheduleCore<T extends Tx> = {
  tenant: string;
  inProject<R>(principal: Principal, projectId: string, access: "read" | "write", work: (tx: T) => Promise<R>): Promise<R>;
  verified(state: MemoryStore, projectId: string, id: string, first: "schedule"): Promise<ReportRecordRow[]>;
  append(tx: Tx, projectId: string, id: string, key: string, inputHash: string, entry: Entry): Promise<void>;
  prior(state: MemoryStore, actor: Principal, key: string, inputHash: string): ReportRecordRow | undefined;
  mayReview(state: MemoryStore, userId: string, projectId: string): boolean;
  isMember(state: MemoryStore, userId: string): boolean;
  /** False once any of its content was deleted. */
  kept(state: MemoryStore, id: string): boolean;
  view(tx: T, projectId: string, reportId: string): Promise<ReportView>;
  issue(tx: T, projectId: string, key: string, inputHash: string, request: z.infer<typeof ReportRequest>): Promise<{ reportId: string; subjectDigest: string; manifestDigest: string; sourceDigest: string; dataAsOf: string; periodFrom: string; periodTo: string }>;
  copy(tx: T, projectId: string, reportId: string, key: string, inputHash: string, request: z.infer<typeof CopyRequest>): Promise<void>;
  /** Approved, unheld runs in the project that cover the whole month. */
  covering(tx: T, projectId: string, period: string): Promise<{ runId: string; cashReviewId: string }[]>;
};
/** What one sweep did with one due period. Only `issued` wrote anything. */
export type SweepOutcome = { period: string; outcome: "issued" | "already_issued" | "no_approved_run" | "several_approved_runs" | "refused"; reportId?: string; reason?: string; candidates?: { runId: string; cashReviewId: string }[] };

const shift = (period: string, months: number) => { const [year, month] = period.split("-").map(Number) as [number, number]; return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 7); };
/** At most this many periods are listed. Older ones stay in the history. */
const LISTED = 24;

export function reportScheduleMethods<T extends Tx>(core: ScheduleCore<T>) {
  const versionsOf = (rows: readonly ReportRecordRow[]) => rows.filter(row => row.kind === "schedule").map(row => ({ row, record: row.record as VersionRecord }));
  const issuesOf = (rows: readonly ReportRecordRow[]) => rows.filter(row => row.kind === "occurrence").map(row => ({ row, record: row.record as OccurrenceRecord }));

  /** The rules of the reference module for one version. One report per period, whatever the version. */
  const rules = async (scheduleId: string, version: number, terms: Terms) => ReportSchedule.parse({ id: scheduleId, revision: version, cadence: "month_end_business_day", maximumAttempts: 1, usageCap: 1, approvalRequired: true,
    definitionDigest: await digest("report-schedule-definition", { audience: terms.audience, reviewerIds: terms.reviewerIds, approvalsRequired: terms.approvalsRequired, dissent: terms.dissent, recipients: terms.recipients }),
    recipientIds: terms.recipients.map(r => r.recipientId), timeZone: terms.timeZone, localTime: terms.localTime, calendarId: terms.calendarId, holidays: terms.holidays, skippedTime: terms.skippedTime, repeatedTime: terms.repeatedTime,
    maximumSnapshotAgeHours: terms.maximumSnapshotAgeHours, paused: terms.paused });
  /** Replay what was issued, so each new period is judged by the same rules and the same history. */
  async function ledgerOf(scheduleId: string, rows: readonly ReportRecordRow[]): Promise<ScheduleLedger> {
    const versions = versionsOf(rows);
    let ledger = emptyLedger;
    for (const { record } of issuesOf(rows)) {
      const next = await generate(ledger, await rules(scheduleId, record.version, versions[record.version - 1]!.record.terms), record.period, record.facts, record.backfill);
      if (next.result !== "generated") throw new Error("report_history_changed");
      ledger = next.ledger;
    }
    return ledger;
  }

  /** Holidays can fill a month. Refuse that when the schedule is saved, not when somebody later opens the list. */
  async function requireBusinessDays(scheduleId: string, version: number, terms: Terms) {
    const rule = await rules(scheduleId, version, terms);
    for (const month of new Set([terms.firstPeriod, ...terms.holidays.map(day => day.slice(0, 7))])) await occurrenceFor(rule, month).catch((error: Error) => { throw error.message === "no_business_day" ? new Error("report_schedule_no_business_day") : error; });
  }
  function requirePeople(tx: Tx, projectId: string, terms: Terms) {
    if (terms.reviewerIds.some(id => id === tx.actor.userId || !core.mayReview(tx.state, id, projectId))) throw new AccessError(403, "independent_current_reviewers_required");
    if (terms.recipients.some(r => !core.isMember(tx.state, r.recipientId))) throw new AccessError(403, "report_recipient_not_a_member");
  }

  async function view(tx: T, projectId: string, scheduleId: string) {
    const rows = await core.verified(tx.state, projectId, scheduleId, "schedule"), versions = versionsOf(rows), issues = issuesOf(rows), { terms } = versions.at(-1)!.record;
    const current = await rules(scheduleId, versions.length, terms), ledger = await ledgerOf(scheduleId, rows), thisMonth = tx.now.toISOString().slice(0, 7), periods = [];
    for (let period = terms.firstPeriod; period <= thisMonth; period = shift(period, 1)) {
      const issued = issues.find(i => i.record.period === period);
      if (issued) {
        const report = core.kept(tx.state, issued.record.reportId) ? await core.view(tx, projectId, issued.record.reportId) : null, { terms: used } = versions[issued.record.version - 1]!.record;
        const due = await occurrenceFor(await rules(scheduleId, issued.record.version, used), period);
        periods.push({ period, dueAt: due.dueAt, clock: due.clock, state: "issued" as const, scheduleVersion: issued.record.version, reportId: issued.record.reportId, issuedAt: issued.row.createdAt.toISOString(), notes: ledger.issues.find(i => i.period === period)!.notes,
          report: report && { revision: report.revision, status: report.status, blocked: report.blocked },
          /** "Retrieved" needs a recorded opening. A prepared or available copy is never read as received. */
          deliveries: !report ? [] : used.recipients.map(r => { const copy = report.copies.filter(c => c.recipientId === r.recipientId).at(-1); return { recipientId: r.recipientId, copyId: copy?.copyId ?? null, state: !copy ? terms.recipients.some(now => now.recipientId === r.recipientId) ? "not_prepared" : "recipient_removed" : copy.state === "available" && copy.openings ? "retrieved" : copy.state }; }) });
        continue;
      }
      const due = await occurrenceFor(current, period), next = await nextDue(current, period), now = tx.now.getTime();
      const state = terms.paused ? "paused" as const : due.dueAt === null ? "clock_time_skipped" as const : now < Date.parse(due.dueAt) ? "not_due" as const : next !== null && now >= next ? "missed" as const : "due" as const;
      periods.push({ period, dueAt: due.dueAt, clock: due.clock, state, scheduleVersion: versions.length, reportId: null, issuedAt: null, notes: [], report: null, deliveries: [] });
    }
    return { scheduleId, projectId, version: versions.length, terms, periods: periods.slice(-LISTED).reverse(),
      versions: versions.map(({ row, record }, i) => ({ version: i + 1, reason: record.reason, paused: record.terms.paused, changedBy: row.actorId, at: row.createdAt.toISOString() })),
      limitations: ["Nothing is emailed, and nothing calls the due-period sweep on a timer yet. A person issues a period, or asks for the sweep."] };
  }

  /** One keyed change to a schedule. The same key and input returns the current view and writes nothing. */
  function change(principal: Principal, projectId: string, scheduleId: string, key: string, input: unknown, work: (tx: T, rows: ReportRecordRow[], inputHash: string) => Promise<void>) {
    return core.inProject(principal, projectId, "write", async tx => {
      const rows = await core.verified(tx.state, projectId, scheduleId, "schedule"), inputHash = await digest("report-request-v1", { projectId, scheduleId, input });
      if (!core.prior(tx.state, tx.actor, key, inputHash)) await work(tx, rows, inputHash);
      return view(tx, projectId, scheduleId);
    });
  }

  const methods = {
    createSchedule(principal: Principal, projectId: string, key: string, raw: unknown) {
      const terms = ScheduleTerms.parse(raw);
      return core.inProject(principal, projectId, "write", async tx => {
        const inputHash = await digest("report-request-v1", { projectId, schedule: terms }), prior = core.prior(tx.state, tx.actor, key, inputHash), scheduleId = prior?.reportId ?? `schedule-${randomUUID()}`;
        if (!prior) {
          requirePeople(tx, projectId, terms);
          await requireBusinessDays(scheduleId, 1, terms);
          await core.append(tx, projectId, scheduleId, key, inputHash, { kind: "schedule", record: { terms, reason: null } satisfies VersionRecord });
        }
        return view(tx, projectId, scheduleId);
      });
    },
    listSchedules: (principal: Principal, projectId: string) => core.inProject(principal, projectId, "read", async tx => {
      const ids = [...new Set(tx.state.reportRecords.filter(row => row.organizationId === core.tenant && row.projectId === projectId && row.kind === "schedule" && core.kept(tx.state, row.reportId)).map(row => row.reportId))].sort(), schedules = [];
      for (const id of ids) schedules.push(await view(tx, projectId, id));
      return { projectId, schedules };
    }),
    /** Change or pause it. Every change is a new version, and issued periods keep the version they were issued under. */
    changeSchedule(principal: Principal, projectId: string, scheduleId: string, key: string, raw: unknown) {
      const input = ScheduleChange.parse(raw);
      return change(principal, projectId, scheduleId, key, input, async (tx, rows, inputHash) => {
        const { terms: before } = versionsOf(rows).at(-1)!.record;
        if (canonical(before) === canonical(input.terms)) throw new Error("report_schedule_unchanged");
        if (before.audience !== input.terms.audience) throw new Error("report_audience_changed");
        requirePeople(tx, projectId, input.terms);
        await requireBusinessDays(scheduleId, versionsOf(rows).length + 1, input.terms);
        // Somebody taken off the schedule can no longer open the copies they got through it. What they opened stays on record.
        const removed = before.recipients.map(r => r.recipientId).filter(id => !input.terms.recipients.some(r => r.recipientId === id));
        for (const { record: { reportId } } of removed.length ? issuesOf(rows) : []) {
          if (!core.kept(tx.state, reportId)) continue;
          for (const { copyId } of (await core.view(tx, projectId, reportId)).copies.filter(c => removed.includes(c.recipientId) && !["revoked", "superseded", "expired"].includes(c.state)))
            await core.append(tx, projectId, reportId, await digest("report-schedule-removal", { key, copyId }), inputHash, { kind: "revocation", copyId, record: { reason: "Removed from the schedule" } });
        }
        await core.append(tx, projectId, scheduleId, key, inputHash, { kind: "schedule", record: { terms: input.terms, reason: input.reason } satisfies VersionRecord });
      });
    },
    /** Issue one period from an approved run that covers it. A second request for the same period returns the report already issued. */
    issuePeriod(principal: Principal, projectId: string, scheduleId: string, key: string, raw: unknown) {
      const input = PeriodIssue.parse(raw);
      return change(principal, projectId, scheduleId, key, input, async (tx, rows, inputHash) => {
        const versions = versionsOf(rows), { terms } = versions.at(-1)!.record, ledger = await ledgerOf(scheduleId, rows);
        if (input.period < terms.firstPeriod) throw new Error("report_schedule_not_started");
        if (issuesOf(rows).some(i => i.record.period === input.period)) return;
        const made = await core.issue(tx, projectId, `${scheduleId}:${input.period}`, inputHash, { audience: terms.audience, runId: input.runId, cashReviewId: input.cashReviewId, reviewerIds: terms.reviewerIds, approvalsRequired: terms.approvalsRequired, dissent: terms.dissent });
        if (made.periodFrom.slice(0, 7) > input.period || made.periodTo.slice(0, 7) < input.period) throw new Error("report_run_outside_period");
        const at = tx.now.toISOString(), facts: GenerationFacts = { attemptId: `attempt-${rows.length + 1}`, now: at, snapshotDigest: made.sourceDigest, snapshotAt: made.dataAsOf, rowCount: 1, outputDigest: made.manifestDigest,
          // The report service has just checked the data rights in this transaction, and checks them again at every opening.
          sourcePermittedAtStart: true, sourcePermittedAtEnd: true };
        const { result } = await generate(ledger, await rules(scheduleId, versions.length, terms), input.period, facts, input.backfill);
        // Refusing here undoes the whole transaction, the report included.
        if (result !== "generated") throw new Error(`report_schedule_${result}`);
        await core.append(tx, projectId, scheduleId, key, inputHash, { kind: "occurrence", outcome: input.period, subjectDigest: made.subjectDigest, record: { period: input.period, version: versions.length, backfill: input.backfill, reportId: made.reportId, facts } satisfies OccurrenceRecord });
      });
    },
    /** The automatic part of a schedule. Each due period gets its own transaction. A period is issued only when exactly one approved,
     * unheld run covers it: choosing between scenarios is a person's call, and so is a missed period, which needs a backfill. A retry with
     * the same key, or a second sweeper, writes nothing more, because each period is issued under its own derived key and at most once. */
    async issueDuePeriods(principal: Principal, projectId: string, scheduleId: string, key: string) {
      if (!/^[A-Za-z0-9:_-]{1,120}$/.test(key)) throw new Error("idempotency_key_required");
      const listed = await core.inProject(principal, projectId, "write", tx => view(tx, projectId, scheduleId)), sweep: SweepOutcome[] = [];
      for (const { period } of [...listed.periods].reverse().filter(p => p.state === "due")) {
        const chosen = await core.inProject(principal, projectId, "write", async tx => {
          const issued = issuesOf(await core.verified(tx.state, projectId, scheduleId, "schedule")).find(i => i.record.period === period);
          if (issued) return { period, outcome: "already_issued", reportId: issued.record.reportId } satisfies SweepOutcome;
          const candidates = await core.covering(tx, projectId, period);
          return candidates.length === 1 ? candidates[0]! : { period, outcome: candidates.length ? "several_approved_runs" : "no_approved_run", candidates } satisfies SweepOutcome;
        });
        if ("outcome" in chosen) { sweep.push(chosen); continue; }
        try {
          const after = await methods.issuePeriod(principal, projectId, scheduleId, `${key}:${period}`, { period, ...chosen, backfill: false });
          sweep.push({ period, outcome: "issued", reportId: after.periods.find(p => p.period === period)!.reportId! });
        } catch (error) {
          const reason = (error as Error).message;
          if (!/^(report_[a-z_]+|independent_current_reviewers_required|idempotency_conflict)$/.test(reason)) throw error;
          sweep.push({ period, outcome: "refused", reason });
        }
      }
      return { ...await core.inProject(principal, projectId, "read", tx => view(tx, projectId, scheduleId)), sweep };
    },
    /** Prepare each reader's copy of a released period. Each still needs a reviewer's approval. One refused reader stops nobody else. */
    preparePeriodCopies(principal: Principal, projectId: string, scheduleId: string, period: string, key: string) {
      return core.inProject(principal, projectId, "write", async tx => {
        const rows = await core.verified(tx.state, projectId, scheduleId, "schedule"), issued = issuesOf(rows).find(i => i.record.period === period);
        if (!issued) throw new AccessError(404, "report_period_not_issued");
        const { reportId, version } = issued.record, report = await core.view(tx, projectId, reportId), current = versionsOf(rows).at(-1)!.record.terms.recipients, refused: { recipientId: string; reason: string; figureIds: string[] }[] = [];
        if (report.blocked.length) throw new Error(report.blocked[0]!.startsWith("report_") ? report.blocked[0]! : `report_${report.blocked[0]!}`);
        for (const { validDays, ...reader } of versionsOf(rows)[version - 1]!.record.terms.recipients) {
          if (!current.some(r => r.recipientId === reader.recipientId)) continue;
          if (report.copies.some(c => c.recipientId === reader.recipientId && c.revision === report.revision)) continue;
          const request = { ...reader, expiresAt: new Date(tx.now.getTime() + validDays * 86_400_000).toISOString() };
          try { await core.copy(tx, projectId, reportId, `${key}:${reader.recipientId}`, await digest("report-request-v1", { reportId, revision: report.revision, reader }), request); }
          catch (error) { const reason = (error as Error).message; if (!/^report_[a-z_]+$/.test(reason)) throw error; refused.push({ recipientId: reader.recipientId, reason, figureIds: (error as { figureIds?: string[] }).figureIds ?? [] }); }
        }
        return { ...await view(tx, projectId, scheduleId), refused };
      });
    },
  };
  return methods;
}
