/** What the page reads and says about ways to close a funding gap (#1568), and how a form becomes the terms the service compares. */
import { Day, Minor } from "@gefi/schemas/domain/project-funding-gap";
import { Digest } from "@gefi/schemas/domain/common";
import { FinancingOption, type Blocked, type Open } from "@gefi/schemas/domain/financing-comparison";
import { z } from "zod";
import { cashAmountText } from "./authorized-cash";
import { toUnits } from "./funding-records";

const Signed = z.string().regex(/^-?\d+$/), Point = { date: Day, order: z.number().int(), eventId: z.string().nullable() };
export const BLOCKED: Record<Blocked, string> = { currency_mismatch: "It is in another currency.", entity_mismatch: "It is for another company.", after_window: "The money arrives after the 91 days.", restricted_use: "It may pay only for something else.", debt_limit_exceeded: "The company would owe more than its limit.", repaid_before_received: "A repayment is due before the money arrives.", repaid_too_much: "The repayments are more than the amount.", dilution_limit_exceeded: "It gives away more of the company than the limit." };
export const OPEN: Record<Open, string> = { not_awarded: "Nobody has awarded this grant.", no_debt_limit: "No debt limit was entered.", repayment_incomplete: "The repayments do not cover the whole amount.", no_dilution_limit: "No limit for giving away shares was entered.", costs_after_window: "Some payments fall after the 91 days." };
const keys = <T extends string>(texts: Record<T, string>) => z.enum(Object.keys(texts) as [T, ...T[]]);
const Option = z.object({ id: z.string(), instrument: z.enum(["grant", "credit", "equity"]), arrivesOn: Day, netMinor: Minor, closes: z.boolean(), blocked: z.array(keys(BLOCKED)), open: z.array(keys(OPEN)),
  figures: z.object({ firstReserveBreach: z.object({ ...Point, shortfallMinor: Minor }).nullable(), stillNeededMinor: Minor, minimum: z.object({ ...Point, balanceMinor: Signed }), closingMinor: Signed, keptBackMinor: Minor, costsInWindowMinor: Minor, costsLaterMinor: Minor, repaidInWindowMinor: Minor, owedAtEndMinor: Signed.nullable(),
    movements: z.array(z.object({ id: z.string(), date: Day, cashDeltaMinor: Signed, closingMinor: Signed })) }).nullable(),
  dilution: z.object({ sharesIssued: z.string().regex(/^\d+$/), sharesAfter: z.string().regex(/^[1-9]\d*$/), bpsRoundedDown: z.number().int() }).nullable() });
export const comparisonResponse = z.object({ id: z.uuid(), madeBy: z.uuid(), madeAt: z.iso.datetime(), options: z.array(FinancingOption),
  comparison: z.object({ gapSha256: Digest, comparisonSha256: Digest, entityId: z.string(), currency: z.string(), minorDigits: z.number().int().min(0).max(6), neededMinor: Minor, firstBreachOn: Day.nullable(), lastUsefulDay: Day.nullable(), options: z.array(Option) }) });
export const comparisonsResponse = z.object({ comparisons: z.array(comparisonResponse) });
export type StoredComparison = z.infer<typeof comparisonResponse>;

export const KIND = { grant: "Grant", credit: "Credit", equity: "New shares" } as const;
export const FEE = { kept_back: "Kept back from the amount", day: "Paid on a day" } as const;
export const YES = { yes: "Yes", no: "No" } as const;
/** The part of the company that goes to the new shares. Rounding never hides that it is above a limit. */
export const givenAway = ({ sharesIssued, sharesAfter, bpsRoundedDown }: { sharesIssued: string; sharesAfter: string; bpsRoundedDown: number }) => `${BigInt(sharesIssued) * 10_000n % BigInt(sharesAfter) === 0n ? "" : "Over "}${percent(bpsRoundedDown)}`;
/** Hundredths of a percent as a percentage. */
export const percent = (bps: number) => `${Math.floor(bps / 100)}.${String(bps % 100).padStart(2, "0")}%`;

export type OptionForm = { id: string; instrument: "" | keyof typeof KIND; entityId: string; currency: string; source: string; amount: string; expectedOn: string; settlementDays: string; fees: { amount: string; when: keyof typeof FEE; paidOn: string }[];
  awarded: string; restricted: string; limit: string; owed: string; repayments: { paidOn: string; principal: string; cost: string }[]; sharesBefore: string; sharesIssued: string; maxDilution: string };
export const blankOption = (entityId: string, currency: string): OptionForm => ({ id: "", instrument: "", entityId, currency, source: "", amount: "", expectedOn: "", settlementDays: "0", fees: [], awarded: "", restricted: "", limit: "", owed: "0", repayments: [], sharesBefore: "", sharesIssued: "", maxDilution: "" });
export function formOfOption(option: FinancingOption, digits: number): OptionForm {
  const text = (minor: string) => cashAmountText(minor, digits), yes = (value: boolean) => value ? "yes" : "no";
  return { ...blankOption(option.entityId, option.currency), id: option.id, instrument: option.instrument, source: option.source, amount: text(option.amountMinor), expectedOn: option.expectedOn, settlementDays: String(option.settlementDays), fees: option.fees.map(fee => ({ amount: text(fee.amountMinor), when: fee.paidOn === null ? "kept_back" : "day", paidOn: fee.paidOn ?? "" })),
    ...(option.instrument === "grant" ? { awarded: yes(option.awarded), restricted: yes(option.restricted) } : option.instrument === "credit" ? { limit: option.limitMinor === null ? "" : text(option.limitMinor), owed: text(option.owedMinor), repayments: option.repayments.map(row => ({ paidOn: row.paidOn, principal: text(row.principalMinor), cost: text(row.costMinor) })) }
      : { sharesBefore: option.sharesBefore, sharesIssued: option.sharesIssued, maxDilution: option.maxDilutionBps === null ? "" : percent(option.maxDilutionBps).slice(0, -1) }) };
}
/** The terms as the service reads them, or what is wrong with the entries. */
export function optionOf(form: OptionForm, digits: number): { option: FinancingOption } | { problem: string } {
  const minor = (text: string) => toUnits(text, digits), shares = (text: string) => text.replaceAll(",", ""), at = form.id || "One way";
  const amounts = [form.amount, ...form.fees.map(fee => fee.amount), ...(form.instrument === "credit" ? [form.owed, ...(form.limit ? [form.limit] : []), ...form.repayments.flatMap(row => [row.principal, row.cost])] : [])];
  if (amounts.some(text => minor(text) === null)) return { problem: `${at}: enter each amount as a number with at most ${digits} decimals.` };
  const limit = form.maxDilution ? toUnits(form.maxDilution, 2) : null;
  if (form.instrument === "equity" && form.maxDilution && (limit === null || limit === "0" || BigInt(limit) > 10_000n)) return { problem: `${at}: enter the limit as a percentage up to 100, with at most 2 decimals.` };
  const own = form.instrument === "grant" ? { awarded: form.awarded === "yes", restricted: form.restricted === "yes" } : form.instrument === "credit" ? { limitMinor: form.limit ? minor(form.limit) : null, owedMinor: minor(form.owed), repayments: form.repayments.map(row => ({ paidOn: row.paidOn, principalMinor: minor(row.principal), costMinor: minor(row.cost) })) }
    : { sharesBefore: shares(form.sharesBefore), sharesIssued: shares(form.sharesIssued), maxDilutionBps: limit === null ? null : Number(limit) };
  const parsed = FinancingOption.safeParse({ id: form.id, instrument: form.instrument, entityId: form.entityId, currency: form.currency.toUpperCase(), source: form.source, amountMinor: minor(form.amount), expectedOn: form.expectedOn, settlementDays: Number(form.settlementDays), fees: form.fees.map(fee => ({ amountMinor: minor(fee.amount), paidOn: fee.when === "day" ? fee.paidOn : null })), ...own });
  return parsed.success ? { option: parsed.data } : { problem: `${at}: something is missing or not valid. Amounts and share numbers have to be above zero.` };
}
