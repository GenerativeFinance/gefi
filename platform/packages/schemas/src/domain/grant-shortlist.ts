/** #1569: what one project states about itself, what a call for grants asks for, and which of its conditions the project meets. The four
 * conditions it shares with `platform/evaluation/grant_eligibility_reference.py` give the same answers. It ranks nothing, converts no
 * currency and says nothing about the chance of an award. */
import { z } from "zod";
import { canonical, Id, Timestamp } from "./common";
import { gapCoverage } from "./funding-lifecycle";

const Name = z.string().trim().min(1).max(200), Day = z.iso.date(), Text = z.string().trim().min(1).max(2000);
const Minor = z.string().regex(/^(0|[1-9][0-9]{0,17})$/), Currency = z.string().regex(/^[A-Z]{3}$/), Digits = z.number().int().min(0).max(4);

/** Only what the conditions below read. `null` means the project has not said, which is never read as a yes. */
export const GrantProfile = z.strictObject({
  place: Name.nullable(), legalForm: Name.nullable(), sector: Name.nullable(), role: z.enum(["lead", "partner"]).nullable(), startsOn: Day.nullable(),
  currency: Currency, minorDigits: Digits, budgetMinor: Minor.nullable(), matchingMinor: Minor.nullable(),
});
export type GrantProfile = z.infer<typeof GrantProfile>;

/** What a call says about one thing: a list, no limit, or nothing (`null`). */
const Scope = z.union([z.literal("any"), z.array(Name).min(1).max(100).refine(list => new Set(list).size === list.length, "listed once")]).nullable();
export const CONDITIONS = ["place", "legalForm", "sector", "role", "start", "currency", "matching"] as const;
export type ConditionId = typeof CONDITIONS[number];
export const GrantCall = z.strictObject({
  id: Id, revision: Id, title: Name, programme: Name, instrument: Name, funderId: Id,
  status: z.enum(["forecast", "open", "closed", "withdrawn"]), opensAt: Timestamp.nullable(), deadline: Timestamp.nullable(),
  places: Scope, legalForms: Scope, sectors: Scope, roles: Scope, /** The days on which a project may start. */ start: z.union([z.literal("any"), z.strictObject({ from: Day.nullable(), until: Day.nullable() }).refine(s => s.from !== null || s.until !== null, "one day at least")]).nullable(),
  currency: Currency.nullable(), minorDigits: Digits.nullable(), minimumMinor: Minor.nullable(), maximumMinor: Minor.nullable(),
  /** The part of the budget the applicant has to pay, in hundredths of a per cent. */ matchingBps: z.number().int().min(0).max(10_000).nullable(),
  /** The first day the call says money can arrive. */ paidOn: Day.nullable(),
  /** The words of the notice behind each condition. */ clauses: z.partialRecord(z.enum(CONDITIONS), Text), sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
}).refine(c => c.minimumMinor === null || c.maximumMinor === null || BigInt(c.minimumMinor) <= BigInt(c.maximumMinor), "the award range is reversed")
  .refine(c => (c.minimumMinor === null && c.maximumMinor === null) || (c.currency !== null && c.minorDigits !== null), "an amount needs its currency")
  .refine(c => c.start === null || c.start === "any" || c.start.from === null || c.start.until === null || c.start.from <= c.start.until, "the start days are reversed");
export type GrantCall = z.infer<typeof GrantCall>;

export type Outcome = "met" | "unmet" | "unknown";
export type Condition = { id: ConditionId; outcome: Outcome; reason: string; clause: string | null };
export type CallState = "withdrawn" | "closed" | "forecast" | "check_too_old" | "dates_unknown" | "dates_invalid" | "before_open" | "deadline_passed" | "open";
export type Assessment = { state: CallState; outcome: Outcome; conditions: Condition[] };

/** After this time somebody has to look at the notice again. A default, not an approved policy. */
export const CHECK_LASTS_DAYS = 7;
export function callState(call: GrantCall, checkedAt: Date, now: Date): CallState {
  if (call.status !== "open") return call.status;
  if (now.getTime() - checkedAt.getTime() > CHECK_LASTS_DAYS * 86_400_000) return "check_too_old";
  if (call.opensAt === null || call.deadline === null) return "dates_unknown";
  const opens = Date.parse(call.opensAt), closes = Date.parse(call.deadline), at = now.getTime();
  return opens >= closes ? "dates_invalid" : at < opens ? "before_open" : at >= closes ? "deadline_passed" : "open";
}

const listed = (scope: GrantCall["places"], fact: string | null): [Outcome, string] => scope === "any" ? ["met", "no_limit"] : scope === null ? ["unknown", "call_silent"]
  : fact === null ? ["unknown", "project_silent"] : scope.includes(fact) ? ["met", "listed"] : ["unmet", "not_listed"];
function start(call: GrantCall, on: string | null): [Outcome, string] {
  if (call.start === null) return ["unknown", "call_silent"];
  if (call.start === "any") return ["met", "no_limit"];
  if (on === null) return ["unknown", "project_silent"];
  return call.start.from !== null && on < call.start.from || call.start.until !== null && on > call.start.until ? ["unmet", "outside_days"] : ["met", "inside_days"];
}
function currency(call: GrantCall, profile: GrantProfile): [Outcome, string] {
  if (call.currency === null || call.minorDigits === null) return ["unknown", "call_silent"];
  // No exchange rate is approved, so another currency stays open.
  return call.currency === profile.currency && call.minorDigits === profile.minorDigits ? ["met", "same_currency"] : ["unknown", "other_currency"];
}
function matching(call: GrantCall, profile: GrantProfile, sameCurrency: boolean): [Outcome, string] {
  if (call.matchingBps === null) return ["unknown", "call_silent"];
  if (call.matchingBps === 0) return ["met", "none_required"];
  if (profile.budgetMinor === null || profile.budgetMinor === "0" || profile.matchingMinor === null) return ["unknown", "project_silent"];
  if (!sameCurrency) return ["unknown", "other_currency"];
  const budget = BigInt(profile.budgetMinor), own = BigInt(profile.matchingMinor);
  if (own > budget) return ["unknown", "more_than_budget"];
  return own * 10_000n < budget * BigInt(call.matchingBps) ? ["unmet", "too_little"] : ["met", "enough"];
}

/** Each condition on its own. Nothing is assessed unless the call is open now and was looked at recently. */
export function assessCall(call: GrantCall, checkedAt: Date, profile: GrantProfile, now: Date): Assessment {
  const state = callState(call, checkedAt, now);
  if (state !== "open") return { state, outcome: "unknown", conditions: [] };
  const money = currency(call, profile);
  const found: Record<ConditionId, [Outcome, string]> = { place: listed(call.places, profile.place), legalForm: listed(call.legalForms, profile.legalForm), sector: listed(call.sectors, profile.sector),
    role: listed(call.roles, profile.role), start: start(call, profile.startsOn), currency: money, matching: matching(call, profile, money[0] === "met") };
  const conditions = CONDITIONS.map(id => ({ id, outcome: found[id][0], reason: found[id][1], clause: call.clauses[id] ?? null })), outcomes = conditions.map(row => row.outcome);
  return { state, outcome: outcomes.includes("unmet") ? "unmet" : outcomes.includes("unknown") ? "unknown" : "met", conditions };
}

export type GapFit = { fit: "unknown"; reason: "other_currency" | "no_amount" } | { fit: "known"; needMinor: string; firstBreachOn: string | null; timing: "no_gap" | "unknown" | "before_breach" | "after_breach";
  /** What is still missing with the smallest and with the largest award. `null` when the call does not give that amount. */ leftWithSmallestMinor: string | null; leftWithLargestMinor: string | null };
/** What an award of this size and day would do for a stored funding gap. Money that arrives too late leaves the whole gap. */
export function gapFit(call: GrantCall, gap: { sources: { dated: { currency: string; minorDigits: number } } }): GapFit {
  const { currency: own, minorDigits } = gap.sources.dated;
  if (call.minimumMinor === null && call.maximumMinor === null) return { fit: "unknown", reason: "no_amount" };
  if (call.currency !== own || call.minorDigits !== minorDigits) return { fit: "unknown", reason: "other_currency" };
  const of = (minor: string | null) => minor === null || minor === "0" ? null : gapCoverage(gap, minor, call.paidOn), any = of(call.maximumMinor) ?? of(call.minimumMinor);
  if (!any) return { fit: "unknown", reason: "no_amount" };
  return { fit: "known", needMinor: any.needMinor, firstBreachOn: any.firstBreachOn, timing: any.timing, leftWithSmallestMinor: of(call.minimumMinor)?.remainingMinor ?? null, leftWithLargestMinor: of(call.maximumMinor)?.remainingMinor ?? null };
}

export const GrantSearch = z.strictObject({ name: Name, place: Name.nullable(), programme: Name.nullable(), instrument: Name.nullable(), closesBefore: Day.nullable() });
export type GrantSearch = z.infer<typeof GrantSearch>;
/** The calls a search finds. It reads the calls only, so changing the project's facts never changes what is found. */
export function findCalls<T extends { call: GrantCall }>(calls: readonly T[], search: Omit<GrantSearch, "name">): T[] {
  return calls.filter(({ call }) => (search.place === null || call.places === "any" || (call.places ?? []).includes(search.place)) && (search.programme === null || call.programme === search.programme)
    && (search.instrument === null || call.instrument === search.instrument) && (search.closesBefore === null || (call.deadline !== null && call.deadline.slice(0, 10) < search.closesBefore)));
}
/** By deadline, then funder, then name. Nobody can pay for a better place. */
export const callOrder = (a: GrantCall, b: GrantCall) => { const key = (c: GrantCall) => [c.deadline === null ? "9" : new Date(c.deadline).toISOString(), c.funderId, c.id], [x, y] = [key(a), key(b)]; const at = x.findIndex((part, i) => part !== y[i]); return at < 0 ? 0 : x[at]! < y[at]! ? -1 : 1; };

/** One person's decision on one call. `considering` and `dropped` are always open to them; `prepare` has conditions. */
export const ShortlistInput = z.strictObject({ callId: Id, /** The last entry the person saw, 0 for none. */ after: z.number().int().min(0), /** The versions of the call and of the project's facts the person saw. */ callVersion: z.number().int().positive(), profileVersion: z.number().int().positive(), ownerId: z.uuid(), decision: z.enum(["considering", "prepare", "dropped"]),
  note: Text, question: Text.nullable(), dueOn: Day.nullable(), gapId: z.uuid().nullable() });
export type ShortlistInput = z.infer<typeof ShortlistInput>;
/** Why this call cannot be prepared for now. An open condition needs a written question for the person who will answer it. */
export function prepareProblem(assessment: Assessment, question: string | null): string | null {
  return assessment.state !== "open" ? "grant_call_not_open" : assessment.outcome === "unmet" ? "grant_condition_unmet" : assessment.outcome === "unknown" && question === null ? "grant_question_required" : null;
}
/** The names of the entries that differ between two versions. */
export const changedFields = <T extends object>(before: T, after: T) => (Object.keys(after) as (keyof T & string)[]).filter(key => canonical(before[key]) !== canonical(after[key])).sort();
