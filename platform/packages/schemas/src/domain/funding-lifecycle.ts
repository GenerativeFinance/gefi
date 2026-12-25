/** Offline reference for #1571 to #1573: ties an application to the cash calculation behind it, names its stage, and
 * tracks what an award requires afterwards. It submits, accepts and pays nothing. */
import { z } from "zod";
import { Digest, Id, Timestamp, bytesDigest, canonical, immutable } from "./common";
import type { Application, RecipientPreview, SubmissionView } from "./funding-workflow";

/* ---------- Source financial evidence ---------- */

const Minor = z.string().regex(/^(0|-?[1-9][0-9]*)$/);
const Source = z.object({ projectId: z.string(), currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int(), runId: z.string(), artifactSha256: Digest });
/** The output of `gefi_quant.project_funding_gap` (#1568). Fields that are not read here are still in its digest. */
const FundingGap = z.object({
  version: z.literal("project-funding-gap-reference-1.0.0"), sources: z.object({ dated: Source, monthly: Source }), calculationSha256: Digest,
  base: z.object({ minimumTimelyContributionMinor: Minor, firstReserveBreach: z.object({ date: z.iso.date(), shortfallMinor: Minor }).nullable() }),
});
export type FundingGap = z.infer<typeof FundingGap>;

/** Why this calculation cannot support the application. `currentRuns` holds the artifact digests approved now, so a
 * corrected or withdrawn run stops the application that used it. */
export async function gapProblems(application: Pick<Application, "projectId" | "fundingGapRunDigest" | "requested">, input: unknown, currentRuns: readonly string[]): Promise<string[]> {
  const parsed = FundingGap.safeParse(input);
  if (!parsed.success) return ["gap_missing"];
  const gap = parsed.data, { calculationSha256, ...body } = input as Record<string, unknown>, problems: string[] = [];
  // Python writes the same compact, key-sorted JSON, and its identifiers are ASCII.
  let own: string | null;
  try { own = await bytesDigest(new TextEncoder().encode(canonical(body))); } catch { own = null; }
  if (own !== calculationSha256) problems.push("gap_changed");
  if (gap.calculationSha256 !== application.fundingGapRunDigest) problems.push("gap_for_another_calculation");
  for (const source of [gap.sources.dated, gap.sources.monthly]) {
    if (source.projectId !== application.projectId) problems.push("gap_for_another_project");
    if (source.currency !== application.requested.currency) problems.push("gap_currency_mismatch");
    if (!currentRuns.includes(source.artifactSha256)) problems.push(`gap_source_not_current:${source.runId}`);
  }
  return [...new Set(problems)].sort();
}

/** What the request would do for the gap if it were paid on that day. It is arithmetic, not a forecast of an award. */
export function gapCoverage(gapInput: unknown, requestedMinor: string, expectedOn: string | null) {
  const { base } = FundingGap.parse(gapInput), need = BigInt(base.minimumTimelyContributionMinor), offered = BigInt(z.string().regex(/^[1-9][0-9]*$/).parse(requestedMinor)), breach = base.firstReserveBreach;
  if (expectedOn !== null) z.iso.date().parse(expectedOn);
  // Money that arrives on the breach date may still arrive after the payment, so only an earlier day counts.
  const timing = breach === null ? "no_gap" as const : expectedOn === null ? "unknown" as const : expectedOn < breach.date ? "before_breach" as const : "after_breach" as const;
  return { needMinor: need.toString(), firstBreachOn: breach?.date ?? null, timing, remainingMinor: (timing === "before_breach" ? (need > offered ? need - offered : 0n) : need).toString() };
}

/* ---------- Stage ---------- */

export type FundingStage = "draft" | "approved" | "submitted" | "awarded" | "rejected" | "withdrawn";
/** One stage for one application. `approvalReasons` is what the export check says now; an empty list means approved.
 * A reviewer's refusal keeps a draft. Only the funder's decision is a rejection. */
export function fundingStage(input: { approvalReasons: readonly string[]; withdrawnAt: string | null; submission: SubmissionView | null }): { stage: FundingStage; detail: string } {
  const state = input.submission?.state ?? "none";
  if (state === "conditional_award" || state === "confirmed_award" || state === "award_disputed") return { stage: "awarded", detail: state };
  if (state === "declined") return { stage: "rejected", detail: "declined_by_funder" };
  if (state === "withdrawn") return { stage: "withdrawn", detail: "withdrawn_after_submission" };
  if (state === "returned_for_changes") return { stage: "draft", detail: "returned_by_funder" };
  // A decision not to apply cannot undo a submission that a person has already stated.
  if (state !== "none") return { stage: "submitted", detail: state };
  if (input.withdrawnAt !== null) { Timestamp.parse(input.withdrawnAt); return { stage: "withdrawn", detail: "withdrawn_before_submission" }; }
  return input.approvalReasons.length ? { stage: "draft", detail: [...input.approvalReasons].sort()[0]! } : { stage: "approved", detail: "ready_for_a_person_to_submit" };
}

/* ---------- Obligations after an award ---------- */

const Day = z.iso.date();
export const TimeZone = z.string().min(1).refine(zone => { try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; } }, "unknown time zone");
/** The calendar day at this instant in the zone. */
export const dayIn = (timeZone: string, now: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Timestamp.parse(now)));
const Text = z.string().min(1).max(2000);
export const AwardObligation = z.strictObject({
  id: Id, submissionId: Id, termsDigest: Digest, clause: Text, kind: z.enum(["milestone", "report", "match", "spending", "record_keeping"]),
  milestoneId: Id.nullable(), dueOn: Day, /** Where the due day ends. */ timeZone: TimeZone, ownerId: Id, reviewerId: Id, requiredEvidence: z.array(Id).min(1),
}).refine(o => (o.kind === "milestone") === (o.milestoneId !== null), "only a milestone names one").refine(o => o.ownerId !== o.reviewerId, "the owner cannot review their own evidence")
  .refine(o => new Set(o.requiredEvidence).size === o.requiredEvidence.length, "evidence is listed once");
export type AwardObligation = z.infer<typeof AwardObligation>;
/** `on` is the day in the obligation's own time zone. */
const entry = { id: Id, obligationId: Id, actorId: Id, on: Day };
export const ObligationEvent = z.discriminatedUnion("kind", [
  z.strictObject({ ...entry, kind: z.literal("evidence"), evidenceId: Id, sha256: Digest, occurredOn: Day }),
  z.strictObject({ ...entry, kind: z.literal("evidence_withdrawn"), evidenceId: Id, reason: Text }),
  z.strictObject({ ...entry, kind: z.literal("review"), decision: z.enum(["accept", "return"]), reason: Text }),
  z.strictObject({ ...entry, kind: z.literal("extension"), dueOn: Day, funderEvidenceDigest: Digest }),
  z.strictObject({ ...entry, kind: z.literal("waiver"), funderEvidenceDigest: Digest }),
]);
export type ObligationEvent = z.infer<typeof ObligationEvent>;
export type ObligationState = { obligationId: string; state: "open" | "in_review" | "returned" | "met" | "met_late" | "waived" | "overdue"; dueOn: string; ownerId: string; missing: string[] };

/** The obligations must match the award on record: its accepted terms and the milestones in the submitted package. */
export function checkObligations(input: unknown, submissionId: string, award: SubmissionView, acceptedTermsDigest: string | null, preview: Pick<RecipientPreview, "milestones">): string[] {
  const rows = z.array(AwardObligation).parse(input), problems: string[] = [];
  if (award.submissionId !== submissionId || !["conditional_award", "confirmed_award"].includes(award.state)) return ["award_not_on_record"];
  if (acceptedTermsDigest === null) problems.push("terms_not_accepted");
  if (new Set(rows.map(o => o.id)).size !== rows.length) problems.push("obligation_duplicate");
  for (const o of rows) {
    const promised = preview.milestones.find(m => m.id === o.milestoneId);
    if (o.submissionId !== submissionId) problems.push(`obligation_for_another_award:${o.id}`);
    if (acceptedTermsDigest !== null && o.termsDigest !== acceptedTermsDigest) problems.push(`terms_changed:${o.id}`);
    if (o.milestoneId !== null && !promised) problems.push(`milestone_unknown:${o.id}`);
    // A later day needs an extension, which carries the funder's document.
    if (promised && o.dueOn > promised.dueOn) problems.push(`later_than_promised:${o.id}`);
  }
  for (const m of preview.milestones) if (!rows.some(o => o.milestoneId === m.id)) problems.push(`milestone_untracked:${m.id}`);
  return problems.sort();
}

function read(obligation: AwardObligation, events: readonly ObligationEvent[]) {
  const evidence = new Map<string, { sha256: string; occurredOn: string }>();
  let dueOn = obligation.dueOn, waived = false, decision: "accept" | "return" | null = null, acceptedOn = "";
  const finished = () => [...evidence.values()].map(v => v.occurredOn).sort().at(-1) ?? "";
  for (const e of events) {
    if (e.obligationId !== obligation.id) continue;
    // New or withdrawn evidence was not what the reviewer saw, so an earlier decision no longer counts.
    if (e.kind === "evidence") { evidence.set(e.evidenceId, { sha256: e.sha256, occurredOn: e.occurredOn }); decision = null; }
    if (e.kind === "evidence_withdrawn") { evidence.delete(e.evidenceId); decision = null; }
    // Accepted evidence that finished late cannot be recorded again with an earlier day.
    if (e.kind === "review") { decision = e.decision; if (decision === "accept" && finished() > acceptedOn) acceptedOn = finished(); }
    if (e.kind === "extension") dueOn = e.dueOn;
    if (e.kind === "waiver") waived = true;
  }
  return { evidence, dueOn, waived, decision, acceptedOn, missing: obligation.requiredEvidence.filter(id => !evidence.has(id)).sort() };
}

export function recordObligation(obligationInput: unknown, events: readonly ObligationEvent[], input: unknown): { events: readonly ObligationEvent[]; result: string } {
  const obligations = z.array(AwardObligation).parse(obligationInput), e = ObligationEvent.parse(input), no = (result: string) => ({ events, result });
  const before = events.find(x => x.id === e.id);
  if (before) return no(canonical(before) === canonical(e) ? "duplicate" : "event_id_conflict");
  const o = obligations.find(x => x.id === e.obligationId);
  if (!o) return no("obligation_unknown");
  if (events.some(x => x.obligationId === o.id && x.on > e.on)) return no("event_out_of_order");
  const now = read(o, events);
  if (now.waived) return no("obligation_waived");
  if (e.kind === "review") {
    if (e.actorId !== o.reviewerId || events.some(x => x.kind === "evidence" && x.obligationId === o.id && x.actorId === e.actorId)) return no("review_not_independent");
    if (now.missing.length) return no("evidence_missing");
    if (now.decision !== null) return no("already_reviewed");
  } else {
    if (e.actorId !== o.ownerId) return no("owner_required");
    if (e.kind === "evidence" && !o.requiredEvidence.includes(e.evidenceId)) return no("evidence_not_required");
    if (e.kind === "evidence" && e.occurredOn > e.on) return no("evidence_in_future");
    if (e.kind === "evidence_withdrawn" && !now.evidence.has(e.evidenceId)) return no("evidence_unknown");
    if (e.kind === "extension" && e.dueOn <= now.dueOn) return no("extension_not_later");
  }
  return { events: immutable([...events, e]) as readonly ObligationEvent[], result: "recorded" };
}

/** Where each obligation stands. A late one stays marked late, and none of this records money received. */
export function obligationStates(obligationInput: unknown, events: readonly ObligationEvent[], now: string): ObligationState[] {
  return z.array(AwardObligation).parse(obligationInput).map((o): ObligationState => {
    const r = read(o, events), today = dayIn(o.timeZone, now);
    const state = r.waived ? "waived" as const : r.decision === "accept" && !r.missing.length ? (r.acceptedOn > r.dueOn ? "met_late" as const : "met" as const)
      // Complete evidence is waiting for the reviewer, so the owner is not late for the time a review takes.
      : r.decision === null && !r.missing.length ? "in_review" as const : today > r.dueOn ? "overdue" as const : r.decision === "return" ? "returned" as const : "open" as const;
    return { obligationId: o.id, state, dueOn: r.dueOn, ownerId: o.ownerId, missing: r.missing };
  }).sort((a, b) => a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : a.obligationId < b.obligationId ? -1 : 1);
}
