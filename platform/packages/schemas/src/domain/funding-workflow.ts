/** The rules of #1570, #1571 and #1572: sponsorship and bounty terms, an application package, and what people
 * recorded about it afterwards. Sponsored work is stored by apps/api/src/sponsored-work.ts. It never submits, pays, contacts anyone or changes a project's cash. */
import { z } from "zod";
import { Digest, Id, Timestamp, canonical, digest, immutable } from "./common";
import { TimeZone, gapProblems } from "./funding-lifecycle";

const Currency = z.string().regex(/^[A-Z]{3}$/);
const Positive = z.string().regex(/^[1-9][0-9]{0,29}$/);
const Amount = z.string().regex(/^(0|[1-9][0-9]{0,29})$/);
const Money = z.strictObject({ currency: Currency, minor: Positive });
const Text = z.string().min(1).max(4000);
const sum = (values: readonly string[]) => values.reduce((n, v) => n + BigInt(v), 0n).toString();

/* ---------- Sponsorships and bounties (#1570) ---------- */

const terms = { id: Id, projectId: Id, revision: z.number().int().positive(), origin: z.enum(["entered", "imported_draft", "fixture"]), sponsorId: Id, purpose: Text, deliverables: z.array(Text).min(1),
  rights: Text, amount: Money, minorDigits: z.number().int().min(0).max(6), evaluationRules: Text, milestones: z.array(z.strictObject({ id: Id, dueOn: z.iso.date() })).min(1), reviewerId: Id, maintenanceOwnerId: Id, withdrawalTerms: Text, disputeTerms: Text, invitedContributorIds: z.array(Id).min(1) };
const distinctRoles = (t: { sponsorId: string; reviewerId: string; invitedContributorIds: string[] }) => t.reviewerId !== t.sponsorId && !t.invitedContributorIds.includes(t.reviewerId) && !t.invitedContributorIds.includes(t.sponsorId);
export const FundingOffer = z.discriminatedUnion("type", [
  z.strictObject({ ...terms, type: z.literal("research_sponsorship") }),
  z.strictObject({ ...terms, type: z.literal("task_bounty"), claimRule: z.enum(["exclusive", "competition"]) }),
]).refine(distinctRoles, "sponsor, reviewer and contributors must be different people");
export type FundingOffer = z.infer<typeof FundingOffer>;
export type OfferDraft = { offer: FundingOffer; history: FundingOffer[] };
const canEdit = (projectIds: readonly string[], projectId: string) => { if (!projectIds.includes(projectId)) throw new Error("not_found"); };

/** What an import would create. Saving needs this exact digest and a project the person chose by id. */
export async function previewImport(input: unknown) {
  const offer = FundingOffer.parse(input);
  if (offer.origin === "fixture") throw new Error("fixture_not_importable");
  return { offer, previewDigest: await digest("funding-offer-preview", offer) };
}
export async function saveOffer(current: OfferDraft | null, input: unknown, request: { previewDigest: string; projectId: string; expectedRevision: number; editableProjectIds: readonly string[] }): Promise<OfferDraft> {
  const { offer, previewDigest } = await previewImport(input);
  canEdit(request.editableProjectIds, request.projectId);
  if (offer.projectId !== request.projectId) throw new Error("project_mismatch");
  if (previewDigest !== request.previewDigest) throw new Error("preview_changed");
  if (request.expectedRevision !== (current?.offer.revision ?? 0) || offer.revision !== request.expectedRevision + 1) throw new Error("revision_conflict");
  if (current && (current.offer.id !== offer.id || current.offer.type !== offer.type || current.offer.projectId !== offer.projectId)) throw new Error("offer_mismatch");
  return immutable({ offer, history: [...(current?.history ?? []), offer] }) as OfferDraft;
}

/** The stored version that a deliverable belongs to. The names of datasets and their versions can contain colons. */
export const BoundName = z.string().min(1).max(256).regex(/^[\x21-\x7e]+$/);
export const BoundVersion = z.strictObject({ kind: z.enum(["model_version", "dataset_version"]), id: BoundName, version: BoundName, digest: Digest });
const WorkEvent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("claim"), id: Id, actorId: Id }),
  z.strictObject({ kind: z.literal("release"), id: Id, actorId: Id }),
  z.strictObject({ kind: z.literal("submit"), id: Id, actorId: Id, artifactDigest: Digest, testEvidenceDigest: Digest, ownershipTerms: Text, bound: BoundVersion }),
  z.strictObject({ kind: z.literal("decide"), id: Id, actorId: Id, submissionId: Id, decision: z.enum(["accept", "reject", "request_changes"]), rationale: Text, conflict: z.string().min(1).nullable() }),
  z.strictObject({ kind: z.literal("dispute"), id: Id, actorId: Id, submissionId: Id, ground: z.enum(["decision", "rights"]), rationale: Text }),
  z.strictObject({ kind: z.literal("hand_over"), id: Id, actorId: Id, successorId: Id, reason: Text }),
  z.strictObject({ kind: z.literal("declare_conflict"), id: Id, actorId: Id, reason: Text }),
  z.strictObject({ kind: z.literal("name_reviewer"), id: Id, actorId: Id, reviewerId: Id, reason: Text }),
  z.strictObject({ kind: z.literal("free_claim"), id: Id, actorId: Id, holderId: Id, reason: Text }),
  z.strictObject({ kind: z.literal("withdraw"), id: Id, actorId: Id, reason: Text }),
]);
export type WorkEvent = z.infer<typeof WorkEvent>;
export type WorkLog = { offer: FundingOffer; maintenanceOwnerId: string; events: WorkEvent[] };
export const startWork = (offer: unknown): WorkLog => { const o = FundingOffer.parse(offer); return { offer: o, maintenanceOwnerId: o.maintenanceOwnerId, events: [] }; };

export const claimants = (log: WorkLog) => log.events.reduce((set, e) => { if (e.kind === "claim") set.add(e.actorId); if (e.kind === "release") set.delete(e.actorId); if (e.kind === "free_claim") set.delete(e.holderId); return set; }, new Set<string>());
export const withdrawn = (log: WorkLog) => log.events.some(e => e.kind === "withdraw");
const conflicted = (log: WorkLog, personId: string) => log.events.some(e => e.kind === "declare_conflict" && e.actorId === personId);
/** Who decides now. The terms name the first reviewer, and a later event can name another one. */
export const reviewerNow = (log: WorkLog) => log.events.reduce((who, e) => e.kind === "name_reviewer" ? e.reviewerId : who, log.offer.reviewerId);
/** Accepted work is a reviewed deliverable. It is not model qualification, a live service or a payment. */
export function submissionState(log: WorkLog, submissionId: string): "submitted" | "accepted" | "rejected" | "changes_requested" | "disputed" {
  const last = log.events.filter(e => (e.kind === "decide" || e.kind === "dispute") && e.submissionId === submissionId).at(-1);
  if (!last) return "submitted";
  return last.kind === "dispute" ? "disputed" : last.kind === "decide" && last.decision === "accept" ? "accepted" : last.kind === "decide" && last.decision === "reject" ? "rejected" : "changes_requested";
}
/** `lost` holds the people who may no longer work in the project. Only then may the sponsor free a claim, name a successor, or replace a reviewer without another reason. */
export function recordWork(log: WorkLog, input: unknown, lost: ReadonlySet<string> = new Set()): { log: WorkLog; result: string } {
  const e = WorkEvent.parse(input), no = (result: string) => ({ log, result });
  const before = log.events.find(x => x.id === e.id);
  if (before) return no(canonical(before) === canonical(e) ? "duplicate" : "event_id_conflict");
  const yes = () => ({ log: immutable({ ...log, maintenanceOwnerId: e.kind === "hand_over" ? e.successorId : log.maintenanceOwnerId, events: [...log.events, e] }) as WorkLog, result: "recorded" });
  const exclusive = log.offer.type === "research_sponsorship" || log.offer.claimRule === "exclusive";
  const submissions = log.events.filter(x => x.kind === "submit"), anyAccepted = submissions.some(s => submissionState(log, s.id) === "accepted");
  const holds = claimants(log);
  if (e.kind === "hand_over") return e.successorId !== log.maintenanceOwnerId && (e.actorId === log.maintenanceOwnerId || e.actorId === log.offer.sponsorId && lost.has(log.maintenanceOwnerId)) ? yes() : no("not_permitted");
  const reviewer = reviewerNow(log), states = submissions.map(s => submissionState(log, s.id));
  if (e.kind === "declare_conflict") return e.actorId !== reviewer ? no("not_permitted") : conflicted(log, e.actorId) ? no("reviewer_conflicted") : yes();
  if (e.kind === "name_reviewer" || e.kind === "free_claim" || e.kind === "withdraw") {
    if (e.actorId !== log.offer.sponsorId) return no("not_permitted");
    if (e.kind === "free_claim") return !holds.has(e.holderId) ? no("not_claimed") : lost.has(e.holderId) ? yes() : no("holder_still_works");
    if (e.kind === "withdraw") return withdrawn(log) ? no("offer_withdrawn") : holds.size || states.some(state => state === "submitted" || state === "disputed" || state === "accepted") ? no("work_in_progress") : yes();
    if (e.reviewerId === reviewer || !distinctRoles({ ...log.offer, reviewerId: e.reviewerId })) return no("reviewer_not_independent");
    if (conflicted(log, e.reviewerId)) return no("reviewer_conflicted");
    // A sponsor cannot look for a kinder reviewer: there has to be a reason that everyone can check.
    return conflicted(log, reviewer) || lost.has(reviewer) || states.includes("disputed") ? yes() : no("reviewer_stays");
  }
  if (e.kind === "decide" || e.kind === "dispute") {
    const submission = submissions.find(s => s.id === e.submissionId);
    if (!submission) return no("submission_unknown");
    const state = submissionState(log, submission.id);
    if (e.kind === "dispute") return ![submission.actorId, log.offer.sponsorId].includes(e.actorId) && e.ground === "decision" ? no("not_permitted") : state === "submitted" && e.ground === "decision" ? no("nothing_to_dispute") : yes();
    if (e.actorId !== reviewer || e.actorId === submission.actorId) return no("not_permitted");
    if (e.conflict !== null || conflicted(log, e.actorId)) return no("reviewer_conflicted");
    if (state !== "submitted" && state !== "disputed") return no("already_decided");
    // Nobody decides again on a dispute about their own decision.
    if (state === "disputed" && log.events.some(x => x.kind === "decide" && x.submissionId === submission.id && x.actorId === e.actorId)) return no("other_reviewer_required");
    return e.decision === "accept" && submissions.some(s => s.id !== submission.id && submissionState(log, s.id) === "accepted") ? no("already_accepted") : yes();
  }
  if (!log.offer.invitedContributorIds.includes(e.actorId)) return no("not_invited");
  if (e.kind === "release") return holds.has(e.actorId) ? yes() : no("not_claimed");
  if (withdrawn(log)) return no("offer_withdrawn");
  if (anyAccepted) return no("already_accepted");
  if (e.kind === "claim") return holds.has(e.actorId) ? no("already_claimed") : exclusive && holds.size ? no("claimed_by_another") : yes();
  return holds.has(e.actorId) ? yes() : no("not_claimed");
}

const AmountRecord = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("requested"), id: Id, ...Money.shape }),
  z.strictObject({ kind: z.literal("commitment"), id: Id, ...Money.shape, documentDigest: Digest }),
  z.strictObject({ kind: z.literal("receipt"), id: Id, ...Money.shape, bankEvidenceDigest: Digest }),
]);
/** Three separate totals for each currency. None is derived from another, and accepted work adds to none of them. */
export function fundingTotals(input: unknown) {
  const records = z.array(AmountRecord).parse(input);
  if (new Set(records.map(r => r.id)).size !== records.length) throw new Error("record_duplicate");
  return [...new Set(records.map(r => r.currency))].sort().map(currency => {
    const total = (kind: string) => sum(records.filter(r => r.currency === currency && r.kind === kind).map(r => r.minor));
    return { currency, requestedMinor: total("requested"), documentedCommitmentMinor: total("commitment"), evidencedReceiptMinor: total("receipt") };
  });
}

/* ---------- Application package (#1571) ---------- */

export const Application = z.strictObject({
  id: Id, projectId: Id, applicantId: Id, preparedBy: Id, audienceId: Id, notice: z.strictObject({ id: Id, revision: Id }), fundingGapRunDigest: Digest,
  requested: Money, matchMinor: Amount,
  budget: z.array(z.strictObject({ id: Id, label: Text, minor: Positive, funding: z.enum(["requested", "match"]), confidential: z.boolean() })).min(1),
  milestones: z.array(z.strictObject({ id: Id, dueOn: z.iso.date() })).min(1),
  claims: z.array(z.strictObject({ id: Id, text: Text, sourceDigest: Digest.nullable(), ownerId: Id, disclosure: z.enum(["permitted", "confidential", "unlicensed"]), generated: z.boolean(), reviewed: z.boolean() })),
  attachments: z.array(z.strictObject({ id: Id, sha256: Digest, disclosure: z.enum(["permitted", "confidential", "unlicensed"]) })), requiredAttachmentIds: z.array(Id),
}).refine(a => new Set(a.budget.map(b => b.id)).size === a.budget.length && new Set(a.claims.map(c => c.id)).size === a.claims.length && new Set(a.attachments.map(x => x.id)).size === a.attachments.length && new Set(a.milestones.map(m => m.id)).size === a.milestones.length, "ids must be unique");
export type Application = z.infer<typeof Application>;

export type RecipientPreview = { applicationId: string; audienceId: string; notice: { id: string; revision: string }; fundingGapRunDigest: string; requested: z.infer<typeof Money>; matchMinor: string;
  budget: { label: string; minor: string; funding: string }[]; milestones: { id: string; dueOn: string }[]; claims: { text: string; sourceDigest: string }[]; attachments: { id: string; sha256: string }[] };
/** The only content a recipient gets. Confidential lines are merged into one amount, so the totals still reconcile. */
export async function previewApplication(input: unknown): Promise<{ preview: RecipientPreview; packageDigest: string; problems: string[] }> {
  const a = Application.parse(input), problems: string[] = [];
  const part = (funding: string) => a.budget.filter(b => b.funding === funding);
  if (sum(part("requested").map(b => b.minor)) !== a.requested.minor) problems.push("budget_does_not_match_request");
  if (sum(part("match").map(b => b.minor)) !== a.matchMinor) problems.push("budget_does_not_match_contribution");
  for (const c of a.claims) { if (c.disclosure !== "permitted") continue; if (c.sourceDigest === null) problems.push(`claim_unsupported:${c.id}`); if (c.generated && !c.reviewed) problems.push(`claim_unreviewed_draft:${c.id}`); }
  const shared = a.attachments.filter(x => x.disclosure === "permitted");
  for (const id of a.requiredAttachmentIds) if (!shared.some(x => x.id === id)) problems.push(`attachment_missing:${id}`);
  const budget = ["requested", "match"].flatMap(funding => {
    const open = part(funding).filter(b => !b.confidential).map(b => ({ label: b.label, minor: b.minor, funding })), closed = part(funding).filter(b => b.confidential);
    // One merged line would show that line's exact amount, so a single confidential line cannot be redacted this way.
    if (closed.length === 1) problems.push(`confidential_line_exposed:${closed[0]!.id}`);
    return closed.length ? [...open, { label: "Other project costs", minor: sum(closed.map(b => b.minor)), funding }] : open;
  });
  const preview: RecipientPreview = { applicationId: a.id, audienceId: a.audienceId, notice: a.notice, fundingGapRunDigest: a.fundingGapRunDigest, requested: a.requested, matchMinor: a.matchMinor, budget, milestones: a.milestones,
    claims: a.claims.filter(c => c.disclosure === "permitted" && c.sourceDigest !== null).map(c => ({ text: c.text, sourceDigest: c.sourceDigest! })), attachments: shared.map(({ id, sha256 }) => ({ id, sha256 })) };
  return immutable({ preview, packageDigest: await digest("grant-application", preview), problems: problems.sort() }) as { preview: RecipientPreview; packageDigest: string; problems: string[] };
}

const Approval = z.strictObject({ packageDigest: Digest, reviewerId: Id, grantFrom: Timestamp, grantUntil: Timestamp, decision: z.enum(["approve", "reject"]), conditions: z.array(z.strictObject({ id: Id, dueAt: Timestamp, met: z.boolean() })), dissent: z.array(Text), at: Timestamp });
const NoticeNow = z.strictObject({ id: Id, revision: Id, state: z.enum(["open", "closed", "withdrawn"]), deadline: Timestamp, currency: Currency, ceilingMinor: Positive });
export type ExportResult = { exported: true; packageDigest: string; bytes: string; dissent: string[] } | { exported: false; reasons: string[] };
/** Check everything again when the file is made. The result is a file for a person to submit; it records no submission. */
export async function exportApplication(input: unknown, approvalInput: unknown, noticeInput: unknown, context: { now: string; readableProjectIds: readonly string[];
  /** The stored funding-gap output, and the digests of the runs that are approved now. */
  fundingGap: unknown; currentRunDigests: readonly string[] }): Promise<ExportResult> {
  const a = Application.parse(input), approval = Approval.parse(approvalInput), notice = NoticeNow.parse(noticeInput);
  const now = Date.parse(Timestamp.parse(context.now)), { preview, packageDigest, problems } = await previewApplication(a), reasons = [...problems];
  if (!context.readableProjectIds.includes(a.projectId)) return { exported: false, reasons: ["not_found"] };
  reasons.push(...await gapProblems(a, context.fundingGap, context.currentRunDigests));
  if (approval.packageDigest !== packageDigest) reasons.push("approval_for_another_package");
  if (approval.decision !== "approve") reasons.push("not_approved");
  if (approval.reviewerId === a.preparedBy) reasons.push("approval_not_independent");
  if (Date.parse(approval.at) > now || Date.parse(approval.at) < Date.parse(approval.grantFrom) || now >= Date.parse(approval.grantUntil)) reasons.push("reviewer_grant_inactive");
  if (approval.conditions.some(c => !c.met)) reasons.push("condition_outstanding");
  if (notice.id !== a.notice.id || notice.revision !== a.notice.revision) reasons.push("notice_changed");
  if (notice.state !== "open") reasons.push("notice_not_open");
  if (now >= Date.parse(notice.deadline)) reasons.push("deadline_passed");
  if (notice.currency !== a.requested.currency) reasons.push("notice_currency_mismatch");
  else if (BigInt(a.requested.minor) > BigInt(notice.ceilingMinor)) reasons.push("above_notice_ceiling");
  return reasons.length ? { exported: false, reasons: reasons.sort() } : { exported: true, packageDigest, bytes: canonical(preview), dissent: approval.dissent };
}
export const verifyApplicationFile = async (bytes: string, packageDigest: string) => {
  try { return await digest("grant-application", JSON.parse(bytes)) === packageDigest && canonical(JSON.parse(bytes)) === bytes; } catch { return false; }
};

/* ---------- Submissions and decisions (#1572) ---------- */

const external = { externalReference: z.string().min(1).max(200), evidenceDigest: Digest, occurredAt: Timestamp, sourceTimeZone: TimeZone };
const step = { id: Id, actorId: Id, recordedAt: Timestamp, submissionId: Id };
export const SubmissionEvent = z.discriminatedUnion("kind", [
  z.strictObject({ ...step, kind: z.literal("portal_visited"), portalUrl: z.url() }),
  z.strictObject({ ...step, kind: z.literal("submission_stated"), packageDigest: Digest, noticeRevision: Id, ...external, replaces: Id.nullable() }),
  z.strictObject({ ...step, kind: z.literal("acknowledgment_checked"), ...external, packageDigest: Digest, matches: z.boolean(), discrepancy: Text.nullable() }),
  z.strictObject({ ...step, kind: z.literal("returned_for_changes"), ...external }),
  z.strictObject({ ...step, kind: z.literal("withdrawn"), ...external }),
  z.strictObject({ ...step, kind: z.literal("declined"), ...external }),
  z.strictObject({ ...step, kind: z.literal("award_recorded"), ...external, amount: Money, restrictions: z.array(Text), outstandingConditions: z.array(Text), acceptedTermsDigest: Digest.nullable() }),
  z.strictObject({ ...step, kind: z.literal("award_amended"), ...external, amount: Money, outstandingConditions: z.array(Text), acceptedTermsDigest: Digest.nullable() }),
]);
export type SubmissionEvent = z.infer<typeof SubmissionEvent>;
export type SubmissionState = "none" | "submission_stated" | "discrepancy" | "acknowledged" | "returned_for_changes" | "withdrawn" | "declined" | "conditional_award" | "confirmed_award" | "award_disputed";
export type SubmissionView = { submissionId: string; state: SubmissionState; portalVisited: boolean; lateReceipt: boolean; award: { currency: string; minor: string; restrictions: string[]; outstandingConditions: string[] } | null; next: "preparer" | "reviewer" | "finance_owner" | "none";
  /** Always zero. Cash changes only with bank evidence, in the cash ledger. */
  cashAvailableChangeMinor: "0" };

export function submissionView(events: readonly SubmissionEvent[], submissionId: string): SubmissionView {
  const own = events.filter(e => e.submissionId === submissionId);
  let state: SubmissionState = "none", award: SubmissionView["award"] = null, lateReceipt = false;
  for (const e of own) {
    if (e.kind === "submission_stated") state = "submission_stated";
    if (e.kind === "acknowledgment_checked") { if (state === "submission_stated" || state === "discrepancy" || state === "acknowledged") state = e.matches ? "acknowledged" : "discrepancy"; else lateReceipt = true; }
    if (e.kind === "returned_for_changes" || e.kind === "withdrawn" || e.kind === "declined") state = e.kind;
    if (e.kind === "award_recorded") award = { ...e.amount, restrictions: e.restrictions, outstandingConditions: e.outstandingConditions };
    // A different amount is a contradiction for a person to settle. The first documented award stays on record.
    if (e.kind === "award_amended" && award) { if (canonical(e.amount) !== canonical({ currency: award.currency, minor: award.minor })) { state = "award_disputed"; continue; } award = { ...award, outstandingConditions: e.outstandingConditions }; }
    if ((e.kind === "award_recorded" || e.kind === "award_amended") && state !== "award_disputed") state = e.outstandingConditions.length || e.acceptedTermsDigest === null ? "conditional_award" : "confirmed_award";
  }
  const next = { none: "preparer", submission_stated: "reviewer", discrepancy: "preparer", acknowledged: "none", returned_for_changes: "preparer", withdrawn: "none", declined: "none", conditional_award: "finance_owner", confirmed_award: "finance_owner", award_disputed: "reviewer" }[state] as SubmissionView["next"];
  return { submissionId, state, portalVisited: own.some(e => e.kind === "portal_visited"), lateReceipt, award, next, cashAvailableChangeMinor: "0" };
}

/** Add one manual record. `exports` lists the packages that were reviewed and exported, and when. */
export function recordSubmission(events: readonly SubmissionEvent[], input: unknown, exports: readonly { packageDigest: string; noticeRevision: string; exportedAt: string }[], approvedPortals: readonly string[]): { events: readonly SubmissionEvent[]; result: string } {
  const e = SubmissionEvent.parse(input), no = (result: string) => ({ events, result });
  const before = events.find(x => x.id === e.id);
  if (before) return no(canonical(before) === canonical(e) ? "duplicate" : "event_id_conflict");
  const yes = () => ({ events: immutable([...events, e]) as readonly SubmissionEvent[], result: "recorded" });
  if (e.kind === "portal_visited") { const url = new URL(e.portalUrl); return url.search || url.hash || url.username || url.password || !approvedPortals.includes(e.portalUrl) ? no("portal_not_approved") : yes(); }
  if (Date.parse(e.occurredAt) > Date.parse(e.recordedAt)) return no("event_in_future");
  const { state } = submissionView(events, e.submissionId), stated = events.find(x => x.kind === "submission_stated" && x.submissionId === e.submissionId) as Extract<SubmissionEvent, { kind: "submission_stated" }> | undefined;
  if (e.kind === "submission_stated") {
    if (stated) return no("already_submitted");
    const exported = exports.filter(x => x.packageDigest === e.packageDigest && x.noticeRevision === e.noticeRevision);
    if (!exported.length) return no("package_not_exported");
    if (!exported.some(x => Date.parse(x.exportedAt) <= Date.parse(e.occurredAt))) return no("submitted_before_export");
    const earlier = events.filter(x => x.kind === "submission_stated");
    if (e.replaces === null) return earlier.some(x => x.packageDigest === e.packageDigest) ? no("package_already_submitted") : earlier.length ? no("earlier_submission_not_named") : yes();
    const old = earlier.find(x => x.submissionId === e.replaces);
    if (!old || submissionView(events, e.replaces).state !== "returned_for_changes") return no("resubmission_not_open");
    return old.packageDigest === e.packageDigest ? no("resubmission_unchanged") : earlier.some(x => x.replaces === e.replaces) ? no("already_resubmitted") : yes();
  }
  if (!stated) return no("submission_unknown");
  if (e.kind === "acknowledgment_checked") {
    if (e.actorId === stated.actorId) return no("check_not_independent");
    const same = e.externalReference === stated.externalReference && e.packageDigest === stated.packageDigest;
    if (e.matches !== same || e.matches !== (e.discrepancy === null)) return no("check_inconsistent");
    return events.some(x => x.kind === "acknowledgment_checked" && x.submissionId === e.submissionId && x.evidenceDigest === e.evidenceDigest) ? no("receipt_already_recorded") : yes();
  }
  if (e.externalReference !== stated.externalReference) return no("reference_mismatch");
  if (e.kind === "award_amended") return state === "conditional_award" || state === "confirmed_award" ? yes() : no(`not_allowed_from_${state}`);
  if (e.kind === "withdrawn") return ["submission_stated", "discrepancy", "acknowledged", "returned_for_changes"].includes(state) ? yes() : no(`not_allowed_from_${state}`);
  return state === "acknowledged" ? yes() : no(`not_allowed_from_${state}`);
}
