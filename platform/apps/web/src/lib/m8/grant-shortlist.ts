/** The grant shortlist's contract with the owner API (#1569): a project's own facts, the calls people read, their decisions and saved searches. */
import { Digest, Id } from "@gefi/schemas/domain/common";
import { CONDITIONS, findCalls, GrantCall, GrantProfile, GrantSearch, type ConditionId, type GapFit } from "@gefi/schemas/domain/grant-shortlist";
import { z } from "zod";

export { findCalls, type ConditionId, type GrantCall, type GrantProfile, type GrantSearch };
const When = z.iso.datetime(), Day = z.iso.date(), Minor = z.string().regex(/^\d+$/), Outcome = z.enum(["met", "unmet", "unknown"]), Condition = z.enum(CONDITIONS), Version = z.number().int().positive();
const State = z.enum(["withdrawn", "closed", "forecast", "check_too_old", "dates_unknown", "dates_invalid", "before_open", "deadline_passed", "open"]);
const Assessment = z.object({ state: State, outcome: Outcome, conditions: z.array(z.object({ id: Condition, outcome: Outcome, reason: z.string(), clause: z.string().nullable() })) });
const Listed = z.object({ call: GrantCall, version: Version, checkedAt: When, checkedBy: z.uuid(), assessment: Assessment.nullable() });
const Entry = z.object({ callId: Id, version: Version, ownerId: z.uuid(), ownerActive: z.boolean(), decision: z.enum(["considering", "prepare", "dropped"]), note: z.string(), question: z.string().nullable(), dueOn: Day.nullable(), gapId: z.uuid().nullable(), by: z.uuid(), at: When,
  assessedThen: z.object({ state: State, outcome: Outcome, revision: z.string() }), changed: z.object({ call: z.array(z.string()), project: z.array(z.string()) }), outdated: z.boolean(), conditionsChanged: z.array(z.object({ id: Condition, then: Outcome.nullable(), now: Outcome.nullable() })) });
export const grantsResponse = z.object({ readerId: z.uuid(), projectId: Id, readAt: When, profile: z.object({ version: Version, facts: GrantProfile, by: z.uuid(), at: When }).nullable(), calls: z.array(Listed), entries: z.array(Entry),
  searches: z.array(z.object({ id: Id, search: GrantSearch, found: z.array(Id) })), may: z.object({ write: z.boolean() }), people: z.array(z.object({ userId: z.uuid(), name: z.string() })).nullable() });
export type Grants = z.infer<typeof grantsResponse>;
export type ListedCall = z.infer<typeof Listed>;
export type ShortlistEntry = z.infer<typeof Entry>;
const Fit: z.ZodType<GapFit> = z.discriminatedUnion("fit", [z.object({ fit: z.literal("unknown"), reason: z.enum(["other_currency", "no_amount"]) }),
  z.object({ fit: z.literal("known"), needMinor: Minor, firstBreachOn: Day.nullable(), timing: z.enum(["no_gap", "unknown", "before_breach", "after_breach"]), leftWithSmallestMinor: Minor.nullable(), leftWithLargestMinor: Minor.nullable() })]);
export const comparisonResponse = z.object({ gapId: z.uuid(), currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6), calls: z.array(z.object({ callId: Id, version: Version, fit: Fit })) });
export type Comparison = z.infer<typeof comparisonResponse>;
export type { GapFit, Digest };

export const CONDITION: Record<ConditionId, string> = { place: "Place", legalForm: "Legal form", sector: "Sector", role: "Role of the applicant", start: "First day of the project", currency: "Currency", matching: "Own contribution" };
export const OUTCOME: Record<z.infer<typeof Outcome>, string> = { met: "Met", unmet: "Not met", unknown: "Not known" };
export const OVERALL: Record<z.infer<typeof Outcome>, string> = { met: "Every condition listed here is met", unmet: "At least one condition is not met", unknown: "Something is not known yet" };
export const STATE: Record<z.infer<typeof State>, string> = { withdrawn: "Withdrawn by the funder", closed: "Closed", forecast: "Announced, not open yet", check_too_old: "Read the notice again: the last look is more than 7 days old", dates_unknown: "The notice gives no opening day or deadline",
  dates_invalid: "The dates in the notice contradict each other", before_open: "Not open yet", deadline_passed: "The deadline has passed", open: "Open" };
export const REASON: Record<string, string> = { no_limit: "The call sets no limit.", call_silent: "The notice does not say.", project_silent: "The project's facts do not say.", listed: "It is on the list in the notice.", not_listed: "It is not on the list in the notice.", inside_days: "It is within the days of the notice.",
  outside_days: "It is outside the days of the notice.", same_currency: "Both use the same currency.", other_currency: "The currencies differ and nobody approved an exchange rate.", none_required: "The call asks for none.", more_than_budget: "The own contribution is larger than the budget. Check the project's facts.",
  too_little: "It is less than the call asks for.", enough: "It is at least what the call asks for." };
export const DECISION: Record<ShortlistEntry["decision"], string> = { considering: "Thinking about it", prepare: "Prepare an application", dropped: "Not for us" };
export const FIELD: Record<string, string> = { ...CONDITION, places: "places", legalForms: "legal forms", sectors: "sectors", roles: "roles", startsOn: "first day", matchingBps: "own contribution", matchingMinor: "own contribution", budgetMinor: "budget", minorDigits: "decimals", title: "title", programme: "programme", instrument: "kind of money",
  funderId: "funder", status: "state", opensAt: "opening", deadline: "deadline", minimumMinor: "smallest award", maximumMinor: "largest award", paidOn: "day of payment", clauses: "wording", sourceSha256: "document", revision: "version of the notice", id: "name" };
/** What an award would leave open. It never says how likely an award is. */
export function fitText(fit: GapFit, money: (minor: string) => string): string {
  if (fit.fit === "unknown") return fit.reason === "no_amount" ? "The call gives no amount." : "Another currency than the calculation.";
  if (fit.timing === "no_gap") return "The calculation shows no shortfall.";
  const { leftWithSmallestMinor: small, leftWithLargestMinor: large } = fit, left = (minor: string) => minor === "0" ? "nothing" : money(minor);
  if (fit.timing === "unknown") return `The call does not say when money arrives, so all ${money(fit.needMinor)} stay open.`;
  if (fit.timing === "after_breach") return `Money would arrive too late: cash runs short on ${fit.firstBreachOn}. All ${money(fit.needMinor)} stay open.`;
  return `Of ${money(fit.needMinor)}, ${[small === null ? "" : `the smallest award leaves ${left(small)} open`, large === null ? "" : `the largest leaves ${left(large)} open`].filter(Boolean).join(" and ")}.`;
}
/** Hundredths of a per cent from text such as "12.5", or null. */
export function toBps(text: string) {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim()), value = match && Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return value !== null && value <= 10_000 ? value : null;
}
export const fromBps = (bps: number) => (bps / 100).toFixed(2).replace(/\.?0+$/, "");
