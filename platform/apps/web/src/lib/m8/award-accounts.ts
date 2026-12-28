/** The award page's contract with the owner API (#1573): what was promised, what arrived, what was spent, and the reports about it. */
import { HIDE, type NotCounted } from "@gefi/schemas/domain/award-accounts";
import { Digest, Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { sha256Hex } from "./authorized-cash";
import { explainFunding } from "./funding-records";

export { HIDE };
const When = z.iso.datetime(), Day = z.iso.date(), Minor = z.string().regex(/^\d+$/), Currency = z.string().regex(/^[A-Z]{3}$/), Digits = z.number().int().min(0).max(6), Version = z.number().int().positive(), Count = z.string();
const Row = z.object({ documentedAwardMinor: Minor, approvedBudgetMinor: Minor, settledReceiptsMinor: Minor, eligibleSpendMinor: Minor, outstandingMinor: Minor, unspentReceiptsMinor: Minor, eligibleSpendAheadOfReceiptsMinor: Minor, availableForUnrelatedPayrollMinor: Minor, currency: Currency, minorDigits: Digits });
const Figures = z.object({ award: Row, termsVersion: Version, holdbackMinor: Minor, period: z.object({ receivedMinor: Minor, spentMinor: Minor }), budget: z.array(z.object({ category: Id, budgetMinor: Minor, spentMinor: Minor, leftMinor: z.string().regex(/^-?\d+$/) })),
  costs: z.array(z.object({ expenseId: Id, version: Version, date: Day, category: Id, description: z.string(), amountMinor: Minor, evidenceSha256: Digest })), receipts: z.array(z.object({ receiptId: Id, date: Day, amountMinor: Minor, settlementRef: Id, evidenceSha256: Digest })), open: z.array(z.object({ expenseId: Id, amountMinor: Minor, reason: Count })) });
const Duty = z.object({ obligationId: Id, state: z.enum(["open", "in_review", "returned", "met", "met_late", "waived", "overdue"]), dueOn: Day, missing: z.array(z.string()) });
const Terms = z.object({ version: Version, termsDigest: Digest, minorDigits: Digits, eligibleFrom: Day, eligibleUntil: Day, categories: z.array(z.object({ id: Id, budgetMinor: Minor })), holdbackMinor: Minor });
const Award = z.object({ applicationId: Id, currency: Currency, minor: Minor, disputed: z.boolean(), termsDigest: Digest.nullable(), obligations: z.array(Duty), terms: Terms.nullable(), problem: z.string().nullable(), figures: Figures.nullable() });
const Pack = z.object({ applicationId: Id, kind: z.enum(["period", "closeout"]), from: Day, through: Day, summary: z.string(), figures: Figures, requirements: z.array(Duty), actions: z.array(z.object({ text: z.string(), ownerId: z.uuid(), dueOn: Day })) });
const Report = z.object({ id: Id, version: Version, pack: Pack, packSha256: Digest, state: z.enum(["waiting", "approved", "returned", "outdated"]), outdated: z.boolean(), by: z.uuid(), at: When, mayReview: z.boolean(), reviews: z.array(z.object({ version: Version, decision: z.enum(["approve", "return"]), reason: z.string(), by: z.uuid(), at: When })),
  copies: z.array(z.object({ version: Version, recipientId: Id, leftOut: z.array(z.enum(HIDE)), sha256: Digest, by: z.uuid(), at: When, older: z.boolean() })) });
const Receipt = z.object({ id: Id, version: Version, applicationId: Id, date: Day, amountMinor: Minor, settlementRef: Id, evidenceSha256: Digest, voided: z.boolean() });
const Expense = z.object({ id: Id, version: Version, date: Day, category: Id, description: z.string(), currency: Currency, minorDigits: Digits, eligibleMinor: Minor, evidenceSha256: Digest, withdrawn: z.boolean(), chargedMinor: Minor, leftMinor: z.string().regex(/^-?\d+$/) });
const Charge = z.object({ version: Version, applicationId: Id, expenseId: Id, expenseVersion: Version, amountMinor: Minor, problem: z.string().nullable() });
export const accountsResponse = z.object({ readerId: z.uuid(), projectId: Id, on: Day, awards: z.array(Award), reconciliationSha256: Digest.nullable(), receipts: z.array(Receipt), expenses: z.array(Expense), charges: z.array(Charge), reports: z.array(Report), may: z.object({ write: z.boolean() }),
  people: z.array(z.object({ userId: z.uuid(), name: z.string() })).nullable(), cashAvailableChangeMinor: z.literal("0") });
export const copyResponse = z.object({ bytes: z.string(), sha256: Digest, accounts: accountsResponse });
/** What is left of each award before a day. It may not pay for anything else, so a funding need takes it off the opening balance. */
export const unspentResponse = z.object({ before: Day, through: Day, reconciliationSha256: Digest.nullable(), awards: z.array(z.object({ applicationId: Id, currency: Currency, minorDigits: Digits.nullable(), problem: z.string().nullable(), unspentMinor: Minor.nullable() })) });
export type Unspent = z.infer<typeof unspentResponse>;
/** The amount to keep apart in one currency, where it is recorded, and the awards that it cannot say anything about. */
export function keptApart({ awards, reconciliationSha256 }: Unspent, currency: string, digits: number) {
  const own = awards.filter(row => row.currency === currency), known = own.filter(row => row.unspentMinor !== null && row.minorDigits === digits), counted = known.filter(row => row.unspentMinor !== "0");
  return { minor: counted.reduce((sum, row) => sum + BigInt(row.unspentMinor!), 0n).toString(), source: counted.length && reconciliationSha256 ? `award-accounts:${reconciliationSha256}` : "", counted, unknown: own.filter(row => !known.includes(row)) };
}
export type Accounts = z.infer<typeof accountsResponse>;
export type AwardView = Accounts["awards"][number]; export type ExpenseView = Accounts["expenses"][number]; export type ReceiptView = Accounts["receipts"][number]; export type ReportView = Accounts["reports"][number];

export const NOT_COUNTED: Record<NotCounted, string> = { award_disputed: "The funder named another amount. Nothing under this award counts until that is settled.", terms_missing: "Enter the money terms of this award first.", terms_changed: "The funder's terms changed. Enter the money terms again.",
  cost_corrected: "The invoice was corrected. Enter the amount again.", cost_withdrawn: "The document may no longer be used.", outside_days: "The day is outside the days of the award.", outside_categories: "The award does not pay for this kind of cost.", other_currency: "The cost is in another currency." };
/** Why the figures of an award, or one cost under it, do not count. */
export const problemText = (code: string) => NOT_COUNTED[code as NotCounted] ?? explainFunding(code);
export const REPORT_STATE: Record<ReportView["state"], string> = { waiting: "Waiting for a second person", approved: "Approved", returned: "Sent back", outdated: "Out of date: the entries behind it changed after the approval" };
export const REPORT_KIND: Record<ReportView["pack"]["kind"], string> = { period: "For a period", closeout: "At the end of the award" };
export const HIDDEN: Record<typeof HIDE[number], string> = { costs: "Single costs", bank_references: "Bank references", actions: "Next steps", requirements: "What the award requires" };
/** The bytes are the ones the service recorded, or the file is not saved. */
export const verifyCopy = async (bytes: string, sha256: string) => await sha256Hex(new TextEncoder().encode(bytes).buffer as ArrayBuffer) === sha256;
