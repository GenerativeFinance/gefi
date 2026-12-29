import { z } from "zod";

// Read projections of the owner's stored report routes (#1551-#1553, #1556). The owner decides everything; the browser displays it.
const minor = z.string().regex(/^-?(0|[1-9][0-9]*)$/);
const row = z.object({ figureId: z.string(), label: z.string(), minor: minor.nullable(), omission: z.string().nullable(), caveats: z.array(z.string()) });
const projection = z.object({
  definition: z.object({ periodFrom: z.string(), periodTo: z.string(), currency: z.string(), minorDigits: z.number().int() }),
  sections: z.array(z.object({ id: z.string(), title: z.string(), rows: z.array(row), withheld: z.number().int() })),
});
export const reportResponse = z.object({
  reportId: z.string(), projectId: z.string(), audience: z.string(), revision: z.number().int(), subjectDigest: z.string(), manifestDigest: z.string(),
  status: z.enum(["released", "not_released"]), blocked: z.array(z.string()), source: z.object({ runId: z.string(), cashReviewId: z.string(), artifactSha256: z.string() }),
  review: z.object({ reviewerIds: z.array(z.string()), approvalsRequired: z.number().int(), approvals: z.array(z.string()), dissentRule: z.string(),
    conditions: z.array(z.object({ id: z.string(), statement: z.string(), dueAt: z.string(), state: z.string() })),
    decisions: z.array(z.object({ reviewerId: z.string(), decision: z.string(), rationale: z.string(), at: z.string(), counted: z.boolean() })) }),
  questions: z.array(z.object({ threadId: z.string(), askedOfRevision: z.number().int(), figureId: z.string().nullable(), question: z.string(), material: z.boolean(), askedBy: z.string(), assigneeId: z.string(), role: z.string(), dueAt: z.string(),
    revision: z.number().int(), state: z.enum(["open", "resolved"]), blocks: z.string().nullable(), comments: z.array(z.object({ at: z.string(), actorId: z.string(), artifactRevision: z.number().int(), body: z.string() })) })),
  projection,
  revisions: z.array(z.object({ revision: z.number().int(), reason: z.string().nullable(), at: z.string(), changesWithheld: z.boolean(),
    changes: z.array(z.object({ figureId: z.string(), label: z.string(), currency: z.string(), originalMinor: minor.nullable(), revisedMinor: minor.nullable() })) })),
  copies: z.array(z.object({ copyId: z.string(), copyDigest: z.string(), recipientId: z.string(), purpose: z.string(), expiresAt: z.string(), state: z.string(), withheld: z.number().int(), openings: z.number().int(), refusedOpenings: z.number().int(),
    notice: z.object({ state: z.enum(["waiting", "acknowledged"]) }).nullable() })),
  limitations: z.array(z.string()),
});
export const reportsResponse = z.object({ reports: z.array(z.object({ reportId: z.string(), audience: z.string(), revision: z.number().int(), status: z.string(), blocked: z.array(z.string()), preparedAt: z.string() })) });
export const inboxResponse = z.object({ copies: z.array(z.object({ copyId: z.string(), audience: z.string(), periodFrom: z.string(), periodTo: z.string(), purpose: z.string(), expiresAt: z.string(), state: z.string(), opened: z.boolean(), noticeWaiting: z.boolean() })) });
export const questionsResponse = z.object({ unread: z.number().int(), items: z.array(z.object({ threadId: z.string(), reportId: z.string(), projectId: z.string(), dueAt: z.string(), evidence: z.string(), overdue: z.boolean() })) });
export const impactResponse = z.object({ held: z.boolean(), reports: z.array(z.object({ reportId: z.string(), status: z.string() })), fundingApplicationIds: z.array(z.string()) });
/** Sent back unchanged when a schedule is paused or resumed, so unknown terms must not be dropped. */
const scheduleTerms = z.looseObject({ audience: z.string(), timeZone: z.string(), localTime: z.string(), paused: z.boolean(), recipients: z.array(z.looseObject({ recipientId: z.string() })) });
export const scheduleResponse = z.object({ scheduleId: z.string(), version: z.number().int(), terms: scheduleTerms, limitations: z.array(z.string()),
  versions: z.array(z.object({ version: z.number().int(), reason: z.string().nullable(), paused: z.boolean(), changedBy: z.string(), at: z.string() })),
  periods: z.array(z.object({ period: z.string(), dueAt: z.string().nullable(), clock: z.enum(["ordinary", "skipped", "repeated"]), state: z.enum(["issued", "paused", "clock_time_skipped", "not_due", "missed", "due"]), reportId: z.string().nullable(), notes: z.array(z.string()),
    report: z.object({ revision: z.number().int(), status: z.string(), blocked: z.array(z.string()) }).nullable(), deliveries: z.array(z.object({ recipientId: z.string(), copyId: z.string().nullable(), state: z.string() })) })),
  refused: z.array(z.object({ recipientId: z.string(), reason: z.string(), figureIds: z.array(z.string()) })).optional(),
  /** What a due-month sweep did with each due month. */
  sweep: z.array(z.object({ period: z.string(), outcome: z.enum(["issued", "already_issued", "no_approved_run", "several_approved_runs", "refused"]), reportId: z.string().optional(), reason: z.string().optional(),
    candidates: z.array(z.object({ runId: z.string(), cashReviewId: z.string() })).optional() })).optional() });
/** One sentence for each month a sweep looked at. */
export function sweepSummary(sweep: readonly { period: string; outcome: string; reason?: string; candidates?: readonly unknown[] }[]) {
  if (!sweep.length) return "No month was due.";
  return sweep.map(s => `${s.period}: ${s.outcome === "issued" ? "report prepared" : s.outcome === "already_issued" ? "already prepared" : s.outcome === "no_approved_run" ? "no approved run covers this month"
    : s.outcome === "several_approved_runs" ? `${s.candidates?.length ?? "several"} approved runs cover this month, so a person has to choose` : explain(s.reason ?? "refused")}.`).join(" ");
}
export const schedulesResponse = z.object({ schedules: z.array(scheduleResponse) });
export type Schedule = z.infer<typeof scheduleResponse>;
/** The exact files that the reviewers decide on. */
export const filesResponse = z.object({ reportId: z.string(), manifestDigest: z.string(), files: z.array(z.object({ path: z.string(), text: z.string() })) });
export const openedResponse = z.object({ copyId: z.string(), outcome: z.literal("served"), files: z.array(z.object({ path: z.string(), text: z.string() })) });
export const copyResponse = z.object({ copyId: z.string(), copyDigest: z.string(), projection });
export const acknowledgedResponse = z.object({ copyId: z.string(), noticeWaiting: z.boolean() });
export type Report = z.infer<typeof reportResponse>;
export type Projection = Report["projection"];
export type InboxCopy = z.infer<typeof inboxResponse>["copies"][number];

export const AUDIENCE: Record<string, string> = { board: "Board report", investment_committee: "Investment committee report", risk: "Risk report" };

/** One sentence per reason the owner can give. An unknown code is shown as it is, never as success. */
const REASONS: Record<string, string> = {
  report_pending: "The reviewers have not all approved yet.", report_changes_requested: "A reviewer asked for changes.", report_rejected: "The review ended in a rejection.", report_dissent_blocks: "A reviewer disagrees, and this panel's rule is that one disagreement stops the report.",
  report_conditions_open: "An approval has a condition that is still open.", report_condition_expired: "A condition of the approval was missed.", report_reassessment_required: "The evidence does not meet a condition, so the reviewer has to look again.",
  report_question_open: "An important question about this report is still open.", report_question_not_found: "That question is not one you can act on.", report_question_not_yours: "Only the person asked, who did not ask it, can answer. Only the person who asked can reword it.",
  report_assignee_not_permitted: "That person cannot take this question in this project now.", report_mention_not_permitted: "One of the people named cannot see this project.", report_edit_conflict: "Someone changed this question after you opened it. Read it again first.",
  report_already_resolved: "This question is already answered.", report_artifact_not_newer: "The question already belongs to this version.", report_due_in_past: "The due date has passed.",
  report_source_not_held: "No error is recorded for this run.", independent_release_required: "Someone other than the person who recorded the error has to clear it.",
  report_schedule_not_due: "This month's report is not due yet.", report_schedule_not_started: "This schedule starts later than that month.", report_schedule_backfill_required: "This month was missed. Confirm that you want to issue it late.",
  report_schedule_paused: "This schedule is paused.", report_schedule_snapshot_stale: "The data behind that run is older than this schedule allows.", report_schedule_snapshot_in_future: "The data behind that run is dated in the future.",
  report_schedule_clock_time_skipped: "The due time does not exist on that day because the clocks change.", report_schedule_unchanged: "Nothing in the schedule would change.", report_run_outside_period: "That run does not cover this month.",
  report_period_not_issued: "This month has no report yet.", not_prepared: "No copy yet.", recipient_removed: "Taken off the schedule.", report_schedule_no_business_day: "The holidays leave a month without a business day.", retrieved: "Opened.",
  report_withdrawn: "This report was withdrawn.", source_rights_lapsed: "The data provider's permission for the data behind this report has ended.", source_approval_lapsed: "The cash result behind this report no longer has a current approval.",
  source_held: "An error was recorded in the calculation behind this report.", source_changed: "The stored calculation no longer matches this report.", source_unavailable: "The cash result behind this report cannot be read.",
  source_integrity_failed: "The stored calculation failed its integrity check.", source_rejected: "The cash result behind this report was rejected.", source_stale: "The cash result behind this report changed after it was approved.",
  report_source_held: "An error was recorded in that calculation. Use a corrected run.", report_source_unavailable: "That cash run and review do not belong together, or cannot be read.", report_source_unknown: "That cash run is not in this project.",
  report_source_approval_lapsed: "That cash result needs a current approval from every assigned reviewer first.", report_source_rights_lapsed: "The data provider's permission for that run's data has ended.",
  report_redistribution_not_permitted: "The data behind this report may be used inside the project but not passed on.", redistribution_not_permitted: "The data behind this report may no longer be passed on.",
  report_withheld_value_derivable: "The chosen figures, with any this reader has from earlier copies, would let them work out a withheld one. Share those too, or fewer.", report_too_many_groups_to_check: "There are too many small groups in these figures to check what they give away. Share fewer figures.", reviewer_role_required: "Your role in this organization does not include reviewing results.", report_copy_empty: "The chosen figures are not in this report.", report_figure_unknown: "One of the chosen figures is not in this report.",
  report_recipient_not_a_member: "The recipient is not a current member of this organization.", report_unchanged: "Nothing in the report would change.", report_audience_changed: "A revision keeps the report's audience.",
  independent_current_reviewers_required: "Choose reviewers who did not prepare this report or its run and who can review results in this project now.", assigned_independent_reviewer_required: "Only an assigned reviewer who did not prepare this can decide.",
  report_stale_revision: "The report was revised after you opened it. Read the new version first.", report_history_changed: "The stored history failed its integrity check. Nothing is shown.", report_content_deleted: "This report's content was deleted after its retention period.",
  report_not_found: "No report you can read has this address.", report_copy_not_found: "No copy addressed to you has this address.", report_copy_changed: "This copy is not the one you opened.", report_copy_revoked: "This copy was revoked.",
  report_no_notice_waiting: "There is no notice waiting for this copy.", idempotency_conflict: "This request was already sent with different content. Reload and try again.", invalid_report_request: "Some of the entries are not valid. Check the identifiers and dates.",
  revoked: "This copy was revoked.", superseded: "A corrected version replaced this copy.", expired: "This copy has expired.", report_unavailable: "The report behind this copy cannot be released now.", purpose_mismatch: "This copy was approved for another purpose.",
  recipient_not_a_member: "The recipient is no longer a member.", awaiting_copy_approval: "Waiting for a reviewer to approve this copy.", copy_rejected: "A reviewer rejected this copy.", available: "Ready to open.",
  permission_denied: "Your role does not allow this.", membership_required: "You are no longer a member of this organization.", unauthorized: "Sign in again.", control_api_unavailable: "The service could not be reached. Nothing was changed.", report_service_unavailable: "Stored reports are not configured on this server.",
};
export const explain = (code: string) => REASONS[code] ?? `The service answered “${code}”.`;
/** Refusals of one action. The person may still read what is on the page. */
const ACTION_REFUSED = new Set(["assigned_independent_reviewer_required", "independent_current_reviewers_required", "report_recipient_not_a_member", "report_question_not_yours", "independent_release_required", "reviewer_role_required", "permission_denied"]);
/** Whether a refusal may mean that the reader has lost access, so that nothing already shown stays on the page. */
export const endsReading = (status: number, code: string, reading: boolean) => [401, 404, 410, 503].includes(status) || (status === 403 && (reading || !ACTION_REFUSED.has(code)));
/** Identifiers typed as a list. The owner checks that each one exists and may act. */
export const idList = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean))];
