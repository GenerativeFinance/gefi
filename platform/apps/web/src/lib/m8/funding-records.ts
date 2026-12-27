/** The funding page's contract with the owner API (#1568-#1573): stored gaps, applications, what a funder answered, and duties after an award. */
import { Digest, Id } from "@gefi/schemas/domain/common";
import { AwardObligation, ObligationEvent } from "@gefi/schemas/domain/funding-lifecycle";
import { Application, verifyApplicationFile } from "@gefi/schemas/domain/funding-workflow";
import { GapRequest } from "@gefi/schemas/domain/project-funding-gap";
import { z } from "zod";

export { verifyApplicationFile, type Application, type AwardObligation, type ObligationEvent };
const When = z.iso.datetime(), Day = z.iso.date(), Minor = z.string().regex(/^-?\d+$/), Currency = z.string().regex(/^[A-Z]{3}$/), Money = z.object({ currency: Currency, minor: Minor });

/* ---------- Gaps ---------- */

const Breach = z.object({ date: Day, shortfallMinor: Minor }).nullable();
const Ladder = z.object({ closingMinor: Minor, minimum: z.object({ date: Day, balanceMinor: Minor }), firstReserveBreach: Breach, minimumTimelyContributionMinor: Minor,
  eventReconciliation: z.array(z.object({ id: z.string(), date: Day, order: z.number(), kind: z.enum(["payment", "receipt"]), state: z.string(), restriction: z.string(), instrument: z.string(), amountMinor: Minor, cashDeltaMinor: Minor, closingMinor: Minor })) });
const Source = z.object({ projectId: z.string(), entityId: z.string(), scenarioId: z.string(), cutoff: Day, currency: Currency, minorDigits: z.number().int().min(0).max(6), runId: z.string(), artifactSha256: Digest });
const Gap = z.object({ calculationSha256: Digest, start: Day, endExclusive: Day, openingSpendableMinor: Minor, reserveMinor: Minor, sources: z.object({ dated: Source, monthly: Source }), base: Ladder, hypotheticalScenarios: z.record(z.string(), Ladder),
  monthlyOverlap: z.array(z.object({ start: Day, endExclusive: Day, receiptsMinor: Minor, paymentsMinor: Minor, netMinor: Minor })) });
const Raw = z.record(z.string(), z.unknown());
/** The stored calculation is cited exactly as it came, with every field, so `raw` is kept beside the part this page shows. */
export const gapResponse = z.object({ id: z.uuid(), request: GapRequest, gap: Raw.refine(value => Gap.safeParse(value).success), calculatedBy: z.uuid(), calculatedAt: When, planIsIndependent: z.boolean() }).transform(row => ({ ...row, raw: row.gap, gap: Gap.parse(row.gap) }));
export const gapsResponse = z.object({ gaps: z.array(z.object({ id: z.uuid(), calculationSha256: Digest, datedRunId: z.uuid(), planRunId: z.uuid(), calculatedBy: z.uuid(), calculatedAt: When })) });
export type StoredGap = z.infer<typeof gapResponse>;
export type Ladder = z.infer<typeof Ladder>;
/** The one-off receipts of a cash result. Each needs a person to say what it is before a gap can count it. */
export const runReceipts = z.object({ input: z.object({ currency: Currency, minorDigits: z.number().int().min(0).max(6), startDate: Day, events: z.array(z.object({ id: Id, date: Day, amountMinor: Minor })) }) })
  .transform(({ input }) => ({ currency: input.currency, digits: input.minorDigits, startDate: input.startDate, receipts: input.events.filter(event => BigInt(event.amountMinor) > 0n) }));
export type RunReceipts = z.infer<typeof runReceipts>;
export const RECEIPT_STATE = { settled: "Already in the bank", scheduled: "Expected from normal business", conditional: "Promised, with conditions", hypothetical: "Only an idea", unawarded: "Applied for, not awarded" } as const;
export const INSTRUMENT = { operating: "Normal business", grant: "Grant", credit: "Credit", equity: "Equity", other: "Other" } as const;

/* ---------- Applications ---------- */

const Award = z.object({ currency: Currency, minor: Minor, restrictions: z.array(z.string()), outstandingConditions: z.array(z.string()) });
const Submission = z.object({ submissionId: z.string(), state: z.string(), portalVisited: z.boolean(), lateReceipt: z.boolean(), award: Award.nullable(), next: z.enum(["preparer", "reviewer", "finance_owner", "none"]) });
const Duty = z.object({ obligationId: z.string(), state: z.enum(["open", "in_review", "returned", "met", "met_late", "waived", "overdue"]), dueOn: Day, ownerId: z.string(), missing: z.array(z.string()) });
export const fundingResponse = z.object({ readerId: z.uuid(), projectId: Id, applicationId: Id, packageDigest: Digest, stage: z.enum(["draft", "approved", "submitted", "awarded", "rejected", "withdrawn"]), detail: z.string(), reasons: z.array(z.string()), submission: Submission.nullable(), obligations: z.array(Duty), obligationsCurrent: z.boolean(),
  history: z.array(z.object({ sequence: z.number().int(), kind: z.string(), actorId: z.uuid(), sha256: Digest, at: When })) });
export type Funding = z.infer<typeof fundingResponse>;
export const shortlistResponse = z.array(z.object({ applicationId: z.string(), stage: z.string(), detail: z.string(), packageDigest: Digest.nullable() }));
export type Listed = z.infer<typeof shortlistResponse>[number];
const Notice = z.object({ id: Id, revision: Id, state: z.enum(["open", "closed", "withdrawn"]), deadline: When, currency: Currency, ceilingMinor: Minor });
const Preview = z.object({ requested: Money, matchMinor: Minor, budget: z.array(z.object({ label: z.string(), minor: Minor, funding: z.string() })), milestones: z.array(z.object({ id: z.string(), dueOn: Day })), claims: z.array(z.object({ text: z.string(), sourceDigest: Digest })), attachments: z.array(z.object({ id: z.string(), sha256: Digest })) });
const Lasting = z.object({ packageDigest: Digest, currency: Currency, minorDigits: z.number().int(), noticeRevision: Id, milestones: z.array(z.object({ id: z.string(), dueOn: Day })), notice: z.object({ notice: Notice, sourceDigest: Digest }).nullable(),
  stated: z.object({ externalReference: z.string(), packageDigest: Digest, by: z.uuid(), at: When }).nullable(), acceptedTermsDigest: Digest.nullable(), obligations: z.array(AwardObligation), obligationEvents: z.array(ObligationEvent) });
/** `withheld`: the permission to use the data behind the amounts has ended. What was agreed with the funder stays. */
export const contentResponse = z.discriminatedUnion("withheld", [Lasting.extend({ withheld: z.literal(true) }), Lasting.extend({ withheld: z.literal(false), preview: Preview, problems: z.array(z.string()), application: Application, fundingGap: Raw })]);
export type Lasting = z.infer<typeof Lasting>;
export type Content = Extract<z.infer<typeof contentResponse>, { withheld: false }>;
export const exportResponse = z.union([z.object({ exported: z.literal(true), packageDigest: Digest, bytes: z.string(), dissent: z.array(z.string()) }), z.object({ exported: z.literal(false), reasons: z.array(z.string()) })]);

export const STAGE: Record<string, string> = { draft: "Draft", approved: "Approved. A person can submit it", submitted: "Submitted by a person", awarded: "Awarded", rejected: "Declined by the funder", withdrawn: "Withdrawn", unavailable: "Cannot be shown" };
export const DETAIL: Record<string, string> = { ready_for_a_person_to_submit: "Every check passes now.", declined_by_funder: "The funder said no.", withdrawn_after_submission: "Withdrawn after it was submitted.", withdrawn_before_submission: "Dropped before anything was submitted.", returned_by_funder: "The funder sent it back for changes.",
  submission_stated: "Someone says they submitted it. Another person has to check the receipt.", discrepancy: "The receipt does not match what was submitted.", acknowledged: "The funder's receipt was checked.", conditional_award: "The award still has conditions, or its terms are not accepted.", confirmed_award: "The award is confirmed.", award_disputed: "Two documents give different award amounts." };
export const DUTY: Record<Funding["obligations"][number]["state"], string> = { open: "Open", in_review: "Waiting for the reviewer", returned: "Sent back", met: "Met", met_late: "Met late", waived: "Waived by the funder", overdue: "Overdue" };
export const HISTORY: Record<string, string> = { package: "Application saved", notice: "Call checked", review: "Reviewed", export: "File made", withdrawal: "Withdrawn", submission: "Answer or submission recorded", obligations: "Duties set", obligation: "Duty updated" };
export const DUTY_KIND = { milestone: "Milestone", report: "Report", match: "Own contribution", spending: "Spending rule", record_keeping: "Records to keep" } as const;

/** What can be recorded next. The service decides again; this only leaves out forms it would always refuse. */
export function nextRecords({ submission, history }: Funding): string[] {
  const state = submission?.state ?? "none", exported = history.filter(row => row.kind === "export").at(-1)?.sequence ?? 0, saved = history.filter(row => row.kind === "package").at(-1)?.sequence ?? 0;
  const file = exported > saved ? ["submission_stated"] : [];
  return { none: file, submission_stated: ["acknowledgment_checked", "withdrawn"], discrepancy: ["acknowledgment_checked", "withdrawn"], acknowledged: ["award_recorded", "returned_for_changes", "declined", "acknowledgment_checked", "withdrawn"],
    returned_for_changes: [...file, "withdrawn"], conditional_award: ["award_amended"], confirmed_award: ["award_amended"] }[state] ?? [];
}
export const RECORD: Record<string, string> = { submission_stated: "I submitted it to the funder", acknowledgment_checked: "I checked the funder's receipt", returned_for_changes: "The funder asked for changes", withdrawn: "The funder confirmed a withdrawal", declined: "The funder said no", award_recorded: "The funder awarded it", award_amended: "The funder changed the award" };

/** Exact minor units from plain decimal text such as "1,250.50", or null. */
export function toUnits(text: string, digits: number) {
  const match = /^(\d{1,24}|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match || (match[2] ?? "").length > digits) return null;
  return BigInt(match[1]!.replaceAll(",", "") + (match[2] ?? "").padEnd(digits, "0")).toString();
}

const REASONS: Record<string, string> = {
  // The money side of an award
  award_record_changed: "Someone else changed this meanwhile. Read the page again.", award_too_many_records: "This project already has 2,000 entries for its awards.", award_terms_not_accepted: "The accepted terms are not on record yet.", award_holdback_too_large: "More is held back than the award is worth.",
  award_date_in_future: "That day is in the future.", award_duplicate_settlement: "A receipt with this bank reference is already recorded.", award_duplicate_expense: "A cost with this invoice is already recorded.", award_report_for_another_award: "That report belongs to another award.", award_owner_not_in_project: "The person for a next step cannot work on funding in this project.",
  award_report_changed: "The report has a newer version. Read the page again.", award_report_already_reviewed: "This version was already decided.", award_report_outdated: "The entries behind this report changed. Save a new version and have it approved.", award_report_not_approved: "This version has no approval.", award_history_changed: "The stored history does not match its own record. Tell your administrator.",
  award_disputed: "The funder named another amount. Settle that with the funder first.", award_terms_missing: "Enter the money terms of this award first.", award_terms_changed: "The funder's terms changed. Enter the money terms again.", award_cost_corrected: "The invoice was corrected meanwhile. Read the page again.", award_cost_withdrawn: "The document of this cost may no longer be used.",
  award_outside_days: "The day of this cost is outside the days of the award.", award_outside_categories: "The award does not pay for this kind of cost.", award_other_currency: "The cost is in another currency than the award.", award_expense_overallocated: "The awards together would pay more than this cost.", award_receipts_exceed_award: "More would have arrived than the award is worth.",
  award_charges_exceed_terms: "The award would pay more than its budget or its amount.", award_amount_range: "An amount is too large.", award_currency_mismatch: "The awards of this project use different decimals for one currency.",
  // Sponsorships and bounties
  sponsored_history_changed: "The stored history does not match its own record. Tell your administrator.", sponsored_revision_conflict: "Someone else changed this meanwhile. Your text is still here.", sponsored_preview_changed: "The terms changed after you checked them. Check them again.", sponsored_fixture_not_importable: "An example cannot be saved.", sponsored_offer_mismatch: "The type of an offer cannot change. Prepare a new one.", sponsored_project_mismatch: "These terms are for another project.",
  sponsored_roles_not_separate: "The sponsor, the reviewer and the invited people have to be different people.", sponsored_sponsor_only: "Only the sponsor can record this.", sponsored_name_taken: "This name is already used. Choose another one.", sponsored_listed_twice: "A person or a milestone is listed twice.", sponsored_person_cannot: "Someone you chose does not have the access this needs in the project.",
  sponsored_terms_in_use: "Someone works on it or handed something in, so the terms cannot change.", sponsored_terms_changed: "The sponsor changed the terms. Read them again first.", sponsored_currency_digits: "Use the same decimals for this currency as the offer.", sponsored_too_many_records: "This project already has 2,000 entries for sponsored work.", sponsored_duplicate_evidence: "This document is already recorded.",
  sponsored_submission_unknown: "That work is not on record.", sponsored_version_unknown: "That version is not in this project, or you cannot read it.", sponsored_sponsor_left: "The sponsor may no longer work in this project.", sponsored_not_permitted: "You cannot record this.", sponsored_reviewer_conflicted: "This reviewer declared a conflict of interest.", sponsored_holder_still_works: "This person can still work in the project. Ask them to give the work back.",
  sponsored_offer_withdrawn: "The offer was withdrawn.", sponsored_work_in_progress: "Someone works on it, or work was handed in, so it cannot be withdrawn.", sponsored_reviewer_not_independent: "Choose someone else who is neither the sponsor nor invited.", sponsored_reviewer_stays: "The reviewer can be replaced only after a conflict, a dispute or lost access.", sponsored_nothing_to_dispute: "Nothing has been decided yet.",
  sponsored_already_decided: "This was already decided.", sponsored_other_reviewer_required: "Another reviewer has to decide on a dispute.", sponsored_already_accepted: "Work was already accepted for this offer.", sponsored_not_invited: "You are not invited to this work.", sponsored_already_claimed: "You already work on it.", sponsored_claimed_by_another: "Someone else already works on it.", sponsored_not_claimed: "Nobody holds this work now. Take it on first.",
  // The grant shortlist
  grant_record_changed: "Someone else changed this meanwhile. Read the page again.", grant_facts_missing: "Say what this project is first.", grant_revision_needed: "The notice says something else now. Give it the new version the funder shows.", grant_revision_replaced: "That is an older version of the notice. A newer one is on record.",
  grant_too_many_calls: "This project already has 200 calls.", grant_too_many_searches: "This project already has 20 saved searches. Remove one first.", grant_owner_not_in_project: "The person responsible cannot work on funding in this project.", grant_gap_unknown: "That calculation is not one of this project.",
  grant_call_not_open: "This call is not open now, so an application cannot be prepared.", grant_condition_unmet: "The project does not meet a condition of this call.", grant_question_required: "Something is not known yet. Write the question that has to be answered.", grant_history_changed: "The stored history does not match its own record. Tell your administrator.",
  control_api_unavailable: "The service cannot be reached. Look at the current state before you try again.", unavailable: "The funding records are not available on this service.", verified_identity_required: "Sign in first.", unauthorized: "Sign in first.", not_found: "It does not exist, or you do not have the access this needs.", permission_denied: "You do not have permission for this.",
  invalid_funding_request: "Something in the form is missing or not valid. Nothing was recorded.", request_too_large: "That is too large to send.", idempotency_conflict: "This was already sent with other entries. Read the page again.", idempotency_key_required: "The page sent an incomplete request. Nothing was recorded.", project_mismatch: "This application belongs to another project.",
  history_changed: "The stored history does not match its own record. Tell your administrator.", content_deleted: "The content was deleted after its retention period.", funder_not_synthetic: "Only a fictional funder can be used for now. Its name must start with “fictional-” or “synthetic-”.",
  preparer_mismatch: "You can only save an application in your own name.", application_withdrawn: "This application was withdrawn.", already_submitted: "This was already submitted.", reviewer_role_required: "Your role does not include reviewing.", independent_reviewer_required: "You prepared this, so someone else has to decide.", package_changed: "The application changed after you read it. Read it again first.",
  // A gap
  gap_run_not_approved: "That cash result has no current approval.", gap_data_not_permitted: "The provider's permission does not cover this use of the data now.", gap_data_after_cutoff: "The result uses data from after the day you gave.", gap_source_changed: "The stored calculation no longer follows from its cash results. Tell your administrator.",
  gap_source_context_mismatch: "The two results are for different scenarios, days or currencies.", gap_look_ahead_cutoff: "The first day must be on or after the day the information is from.", gap_negative_amount: "More cash is marked as restricted than there is.", gap_run_does_not_cover_window: "The results must cover all 91 days from the first day.", gap_receipt_not_classified: "Say what each one-off receipt is.",
  gap_financing_before_window: "A day is before the 91 days. Money and payments from then belong in the cash result.", gap_financing_fees_too_high: "The fees kept back are as much as the amount.", gap_too_many_comparisons: "This calculation already has 50 comparisons.",
  gap_receipt_class_unknown: "A receipt you described is not in that result.", gap_run_point_mismatch: "The amounts of that result do not add up.", gap_monthly_overlap_mismatch: "The dated result and the plan do not agree for each month.", gap_monthly_overlap_coverage: "The plan does not cover the same months.", gap_duplicate_scenario_id: "Two what-if amounts have the same name.", gap_duplicate_event_id: "Two amounts have the same name.",
  gap_ambiguous_intraday_order: "Two amounts on one day have the same place in the order.", gap_event_outside_horizon: "A date is outside the 91 days.", gap_zero_event: "An amount is zero.", gap_invalid_event_classification: "A receipt is described in a way that does not fit.", gap_amount_range: "An amount is too large.",
  gap_missing: "The application names no calculation.", gap_changed: "The calculation in the application was altered.", gap_for_another_calculation: "The application cites another calculation.", gap_for_another_project: "The calculation belongs to another project.", gap_currency_mismatch: "The calculation is in another currency.", gap_source_not_current: "A cash result behind the calculation no longer has a current approval",
  gap_source_not_shareable: "The data behind a cash result may be used here but not passed to a funder", gap_not_calculated_here: "The calculation is not one that GeFi stored for this project.",
  // The application
  budget_does_not_match_request: "The budget lines do not add up to the amount requested.", budget_does_not_match_contribution: "The budget lines do not add up to your own contribution.", claim_unsupported: "A statement has no source", claim_unreviewed_draft: "A generated statement was not checked by a person", attachment_missing: "A required document is missing or may not be shared", confidential_line_exposed: "One confidential line alone would show its exact amount. Mark a second one",
  approval_for_another_package: "The approval was for an earlier version.", not_approved: "No current approval.", question_open: "An important question about this application is still open.", question_history_changed: "The stored questions do not match their own record. Tell your administrator.", question_content_deleted: "The questions were deleted after their retention period.", approval_not_independent: "The person who prepared it approved it.", reviewer_grant_inactive: "The reviewer no longer has access.", condition_outstanding: "A reviewer's condition is not met yet.", notice_changed: "The call has a newer version.", notice_not_open: "The call is not open.", deadline_passed: "The deadline has passed.",
  notice_currency_mismatch: "The call is in another currency.", above_notice_ceiling: "The request is above the most this call gives.", notice_not_checked: "Nobody has checked the call yet.", notice_not_reviewed: "The call changed after the review. The reviewer has to look again.",
  // What happened outside GeFi
  portal_not_approved: "No funder website is approved, so a visit cannot be recorded.", duplicate: "This is already recorded.", event_id_conflict: "Something else was recorded meanwhile. Read the page again.", event_in_future: "That time is in the future.", package_not_exported: "No approved file was made for this version.", submitted_before_export: "That is before the approved file was made.", package_already_submitted: "This version was already submitted.",
  earlier_submission_not_named: "An earlier submission exists. Read the page again.", resubmission_not_open: "The funder has not asked for changes.", resubmission_unchanged: "This is the version the funder sent back. Change it first.", already_resubmitted: "This was already submitted again.", submission_unknown: "No submission is on record.", check_not_independent: "You submitted it, so someone else has to check the receipt.",
  check_inconsistent: "Say whether the receipt matches, and what differs if it does not.", receipt_already_recorded: "This receipt is already recorded.", reference_mismatch: "The funder's reference is not the one on record.", not_allowed_from: "That does not fit what is on record now. Read the page again.",
  // Duties after an award
  award_not_on_record: "No award is on record.", terms_not_accepted: "The accepted terms are not on record yet.", terms_changed: "The funder's terms changed. Set the duties again from the new terms.", obligation_duplicate: "Two duties have the same name.", obligation_for_another_award: "A duty belongs to another award", milestone_unknown: "A milestone is not in the submitted application", later_than_promised: "A date is later than the application promised",
  milestone_untracked: "A promised milestone has no duty", obligations_in_use: "Work is already recorded under these duties.", obligation_unknown: "That duty is not on record.", event_out_of_order: "Something later is already recorded for this duty.", obligation_waived: "The funder waived this duty.", review_not_independent: "Only the named reviewer, who sent no evidence, can decide.", evidence_missing: "Evidence is still missing.", already_reviewed: "This was already decided.",
  owner_required: "Only the person responsible can record this.", evidence_not_required: "This duty does not ask for that document.", evidence_in_future: "That day is in the future.", evidence_unknown: "That document is not on record.", extension_not_later: "The new date must be later.",
};
/** A sentence for a refusal or for a reason why a file cannot be made. What follows a colon names the entry it is about. */
export function explainFunding(code: string): string {
  const [name = "", about] = code.replace(/^funding_/, "").split(":"), text = REASONS[code] ?? REASONS[name] ?? (name.startsWith("not_allowed_from_") ? REASONS.not_allowed_from : undefined);
  return text === undefined ? `The service answered “${code}”.` : about ? `${text.replace(/\.$/, "")}: ${about}.` : text.endsWith(".") ? text : `${text}.`;
}
