/** The sponsorship and bounty page's contract with the owner API (#1570), and how a brief from this tab becomes an offer. */
import { Digest, Id } from "@gefi/schemas/domain/common";
import { BoundName, BoundVersion, FundingOffer } from "@gefi/schemas/domain/funding-workflow";
import { z } from "zod";
import { cashAmountText, formatMinor } from "./authorized-cash";
import { SUBJECT_LABELS } from "./funding-brief";

const When = z.iso.datetime(), Person = z.uuid(), Version = z.number().int().positive(), Minor = z.string().regex(/^\d+$/), Text = z.string(), Kind = z.enum(["model_version", "dataset_version"]);
const By = { id: Id, actorId: Person };
const Event = z.discriminatedUnion("kind", [
  z.object({ ...By, kind: z.literal("claim") }), z.object({ ...By, kind: z.literal("release") }),
  z.object({ ...By, kind: z.literal("submit"), artifactDigest: Digest, testEvidenceDigest: Digest, ownershipTerms: Text, bound: BoundVersion }),
  z.object({ ...By, kind: z.literal("decide"), submissionId: Id, decision: z.enum(["accept", "reject", "request_changes"]), rationale: Text }),
  z.object({ ...By, kind: z.literal("dispute"), submissionId: Id, ground: z.enum(["decision", "rights"]), rationale: Text }),
  z.object({ ...By, kind: z.literal("hand_over"), successorId: Person, reason: Text }), z.object({ ...By, kind: z.literal("declare_conflict"), reason: Text }),
  z.object({ ...By, kind: z.literal("name_reviewer"), reviewerId: Person, reason: Text }), z.object({ ...By, kind: z.literal("free_claim"), holderId: Person, reason: Text }), z.object({ ...By, kind: z.literal("withdraw"), reason: Text }),
]);
const Submission = z.object({ id: Id, by: Person, at: When, state: z.enum(["submitted", "accepted", "rejected", "changes_requested", "disputed"]), artifactDigest: Digest, testEvidenceDigest: Digest, ownershipTerms: Text, bound: BoundVersion, boundStands: z.boolean(), mayDecide: z.boolean(), mayDispute: z.object({ decision: z.boolean(), rights: z.boolean() }) });
const Amount = z.object({ id: Id, version: Version, kind: z.enum(["commitment", "receipt"]), currency: Text, minor: Minor, minorDigits: z.number().int().min(0).max(6), evidenceSha256: Digest, voided: z.boolean(), by: Person, at: When });
const Offer = z.object({ offer: FundingOffer, terms: z.array(z.object({ version: Version, at: When, offer: FundingOffer })), reviewerId: Person, reviewerCannot: z.boolean(), maintenanceOwnerId: Person, maintainerCannot: z.boolean(), sponsorCannot: z.boolean(), withdrawn: z.boolean(),
  holders: z.array(z.object({ userId: Person, lostAccess: z.boolean() })), holderCount: z.number().int(), hiddenSubmissions: z.number().int(), submissions: z.array(Submission), steps: z.array(z.object({ termsVersion: Version, at: When, event: Event })), amounts: z.array(Amount),
  totals: z.array(z.object({ currency: Text, requestedMinor: Minor, documentedCommitmentMinor: Minor, evidencedReceiptMinor: Minor })),
  may: z.object({ changeTerms: z.boolean(), claim: z.boolean(), release: z.boolean(), submit: z.boolean(), declareConflict: z.boolean(), handOver: z.boolean(), nameReviewer: z.boolean(), withdraw: z.boolean(), commitment: z.boolean(), receipt: z.boolean() }) });
export const sponsoredResponse = z.object({ readerId: Person, projectId: Id, offers: z.array(Offer), people: z.array(z.object({ userId: Person, name: Text, works: z.boolean(), reviews: z.boolean() })), versions: z.array(z.object({ kind: Kind, id: BoundName, version: BoundName, name: Text })), may: z.object({ write: z.boolean() }), paidByGefiMinor: z.literal("0"), qualifiesModel: z.literal(false) });
export type Sponsored = z.infer<typeof sponsoredResponse>; export type OfferView = Sponsored["offers"][number]; export type SubmissionView = OfferView["submissions"][number]; export type StepView = OfferView["steps"][number];

export const TYPE = { research_sponsorship: "Research sponsorship", task_bounty: "Task bounty" } as const;
export const CLAIM_RULE = { exclusive: "One person at a time", competition: "Several people compete" } as const;
export const SUBMISSION: Record<SubmissionView["state"], string> = { submitted: "Waiting for the reviewer", accepted: "Accepted", rejected: "Rejected", changes_requested: "Sent back for changes", disputed: "Disputed: nothing counts as accepted until another reviewer decides" };
export const DECISION = { accept: "Accept", request_changes: "Send back for changes", reject: "Reject" } as const;
export const GROUND = { decision: "The decision is wrong", rights: "Part of it belongs to somebody else" } as const;

/** One step as a sentence. */
export function stepText({ event }: StepView, name: (id: string) => string): string {
  const who = name(event.actorId);
  switch (event.kind) {
    case "claim": return `${who} took on the work.`;
    case "release": return `${who} gave the work back.`;
    case "submit": return `${who} handed in ${event.id}.`;
    case "decide": return `${who} decided on ${event.submissionId}: ${DECISION[event.decision].toLowerCase()}. ${event.rationale}`;
    case "dispute": return `${who} disputed ${event.submissionId}: ${GROUND[event.ground].toLowerCase()}. ${event.rationale}`;
    case "hand_over": return `${who} handed the maintenance to ${name(event.successorId)}. ${event.reason}`;
    case "declare_conflict": return `${who} declared a conflict of interest. ${event.reason}`;
    case "name_reviewer": return `${who} named ${name(event.reviewerId)} as reviewer. ${event.reason}`;
    case "free_claim": return `${who} freed the work that ${name(event.holderId)} held. ${event.reason}`;
    case "withdraw": return `${who} withdrew the offer. ${event.reason}`;
  }
}

/** The terms in the order people check them, for the preview and to compare two versions. */
export function termRows(offer: FundingOffer, name: (id: string) => string): [string, string][] {
  return [["Type", TYPE[offer.type]], ...(offer.type === "task_bounty" ? [["Who may work on it", CLAIM_RULE[offer.claimRule]] as [string, string]] : []), ["Purpose", offer.purpose], ["To deliver", offer.deliverables.join("\n")], ["Amount asked for", formatMinor(offer.amount.minor, offer.minorDigits, offer.amount.currency)], ["Rights", offer.rights], ["How it is judged", offer.evaluationRules],
    ["Milestones", offer.milestones.map(row => `${row.id}, due ${row.dueOn}`).join("\n")], ["Invited", offer.invitedContributorIds.map(name).join(", ")], ["Reviewer", name(offer.reviewerId)], ["Maintains it afterwards", name(offer.maintenanceOwnerId)], ["Withdrawal", offer.withdrawalTerms], ["Disputes", offer.disputeTerms]];
}
export const changedTerms = (before: FundingOffer, after: FundingOffer, name: (id: string) => string) => { const old = new Map(termRows(before, name)); return termRows(after, name).flatMap(([label, value]) => old.get(label) === value ? [] : [{ label, before: old.get(label) ?? "", after: value }]); };

export type OfferForm = { id: string; type: keyof typeof TYPE; claimRule: keyof typeof CLAIM_RULE; origin: "entered" | "imported_draft"; purpose: string; deliverables: string; rights: string; amount: string; currency: string; digits: string; evaluationRules: string; milestones: { id: string; dueOn: string }[]; reviewerId: string; maintenanceOwnerId: string; invited: string[]; withdrawalTerms: string; disputeTerms: string };
export const blankOffer = (): OfferForm => ({ id: "", type: "task_bounty", claimRule: "exclusive", origin: "entered", purpose: "", deliverables: "", rights: "", amount: "", currency: "USD", digits: "2", evaluationRules: "", milestones: [{ id: "", dueOn: "" }], reviewerId: "", maintenanceOwnerId: "", invited: [], withdrawalTerms: "", disputeTerms: "" });
export const formOf = (offer: FundingOffer): OfferForm => ({ id: offer.id, type: offer.type, claimRule: offer.type === "task_bounty" ? offer.claimRule : "exclusive", origin: offer.origin === "imported_draft" ? "imported_draft" : "entered", purpose: offer.purpose, deliverables: offer.deliverables.join("\n"), rights: offer.rights, amount: cashAmountText(offer.amount.minor, offer.minorDigits), currency: offer.amount.currency, digits: String(offer.minorDigits),
  evaluationRules: offer.evaluationRules, milestones: offer.milestones.map(row => ({ ...row })), reviewerId: offer.reviewerId, maintenanceOwnerId: offer.maintenanceOwnerId, invited: [...offer.invitedContributorIds], withdrawalTerms: offer.withdrawalTerms, disputeTerms: offer.disputeTerms });
/** A brief from this tab fills in what it can. It names no real person, project or date, so those are left for the person to choose. */
export const formOfBrief = (payload: Readonly<Record<string, string>>): OfferForm => ({ ...blankOffer(), origin: "imported_draft", type: payload.instrument === "rd_sponsorship" ? "research_sponsorship" : "task_bounty", purpose: SUBJECT_LABELS[payload.subject as keyof typeof SUBJECT_LABELS] ?? "", deliverables: payload.deliverable ?? "", rights: payload.rights ?? "",
  amount: /^[1-9]\d*$/.test(payload.amount ?? "") ? cashAmountText(payload.amount!, 2) : "", evaluationRules: payload.evidence ?? "", disputeTerms: payload.dispute ?? "" });

/** The offer that would be stored, or the first thing that is missing. */
export function offerOf(form: OfferForm, place: { projectId: string; sponsorId: string; revision: number }, minor: string | null): { offer: FundingOffer } | { problem: string } {
  if (minor === null || minor === "0") return { problem: `Enter the amount as a number above zero with at most ${form.digits} decimals.` };
  if (!form.invited.length) return { problem: "Invite at least one person." };
  if (form.reviewerId === place.sponsorId || form.invited.includes(form.reviewerId) || form.invited.includes(place.sponsorId)) return { problem: "You, the reviewer and the invited people have to be different people." };
  const { claimRule, digits, amount: _amount, currency, invited, deliverables, ...rest } = form;
  const parsed = FundingOffer.safeParse({ ...rest, ...place, ...(form.type === "task_bounty" ? { claimRule } : {}), amount: { currency: currency.toUpperCase(), minor }, minorDigits: Number(digits), deliverables: deliverables.split("\n").map(line => line.trim()).filter(Boolean), invitedContributorIds: invited });
  return parsed.success ? { offer: parsed.data } : { problem: "Something is missing or too long. Check each field." };
}
