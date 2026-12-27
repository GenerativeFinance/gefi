/** #1573: what an award promised, what arrived, what was spent under it and what is left. `reconcileAwards` gives the same bytes as
 * `gefi_quant.grant_award_reconciliation`. It moves no money, and money left from an award is never free for something else. */
import { z } from "zod";
import { bytesDigest, canonical, Digest, Id } from "./common";
import type { ObligationState } from "./funding-lifecycle";

const Day = z.iso.date(), Minor = z.string().regex(/^(0|[1-9][0-9]{0,17})$/), Positive = z.string().regex(/^[1-9][0-9]{0,17}$/), Currency = z.string().regex(/^[A-Z]{3}$/), Text = z.string().trim().min(1).max(2000), Name = z.string().trim().min(1).max(200);
const After = z.number().int().min(0);

/* ---------- What people record. `after` is the version they saw, 0 for none. ---------- */

/** The money side of the terms that were accepted. The award's amount comes from the funder's answer on record, never from here. */
export const AwardTerms = z.strictObject({ applicationId: Id, after: After, termsDigest: Digest, minorDigits: z.number().int().min(0).max(4), eligibleFrom: Day, /** The first day that no longer counts. */ eligibleUntil: Day,
  categories: z.array(z.strictObject({ id: Id, budgetMinor: Positive })).min(1).max(100), /** Paid only at the end. */ holdbackMinor: Minor })
  .refine(t => t.eligibleFrom < t.eligibleUntil, "the days are reversed").refine(t => new Set(t.categories.map(c => c.id)).size === t.categories.length, "a category is listed once");
/** Money that arrived, as a bank document shows it. */
export const AwardReceipt = z.strictObject({ id: Id, after: After, applicationId: Id, date: Day, amountMinor: Positive, /** The bank's own reference. */ settlementRef: Id, evidenceSha256: Digest, /** It was recorded by mistake. */ voided: z.boolean() });
/** One paid cost. A corrected invoice is a new version of the same cost. */
export const AwardExpense = z.strictObject({ id: Id, after: After, date: Day, category: Id, description: Name, currency: Currency, minorDigits: z.number().int().min(0).max(4), /** The part that any award may pay. */ eligibleMinor: Minor, evidenceSha256: Digest, /** The document may no longer be used. */ withdrawn: z.boolean() });
/** The part of one cost that one award pays. "0" takes it back. */
export const AwardCharge = z.strictObject({ applicationId: Id, expenseId: Id, after: After, expenseVersion: z.number().int().positive(), amountMinor: Minor });
export const AwardReport = z.strictObject({ id: Id, after: After, applicationId: Id, kind: z.enum(["period", "closeout"]), from: Day, through: Day, summary: Text, actions: z.array(z.strictObject({ text: Text, ownerId: z.uuid(), dueOn: Day })).max(50) }).refine(r => r.from <= r.through, "the days are reversed");
export const AwardReview = z.strictObject({ reportId: Id, version: z.number().int().positive(), packSha256: Digest, decision: z.enum(["approve", "return"]), reason: Text });
/** What one recipient does not get. */
export const HIDE = ["costs", "bank_references", "actions", "requirements"] as const;
export const AwardCopy = z.strictObject({ reportId: Id, version: z.number().int().positive(), packSha256: Digest, recipientId: Id, hide: z.array(z.enum(HIDE)).max(HIDE.length) });

type Versioned<T> = Omit<T, "after"> & { version: number };
export type Terms = Versioned<z.infer<typeof AwardTerms>>; export type Receipt = Versioned<z.infer<typeof AwardReceipt>>; export type Expense = Versioned<z.infer<typeof AwardExpense>>; export type Charge = Versioned<z.infer<typeof AwardCharge>>;
/** An award as the funding records hold it. */
export type AwardOnRecord = { applicationId: string; currency: string; minor: string; /** The funder named another amount later, and nobody has settled which one holds. */ disputed: boolean; termsDigest: string | null; obligations: ObligationState[] };

/* ---------- The reconciliation ---------- */

type Scope = { projectId: string; entityId: string };
export type ReconcileInput = { projectId: string; entityId: string; through: string; reportRevision: string;
  awards: (Scope & { id: string; revision: string; termsRef: string; currency: string; minorDigits: number; restriction: string; eligibleFrom: string; eligibleUntilExclusive: string; eligibleCategories: string[]; approvedBudgetMinor: string; documentedAwardMinor: string })[];
  receipts: (Scope & { id: string; awardId: string; awardRevision: string; currency: string; minorDigits: number; date: string; state: string; evidenceState: string; evidenceRef: string; settlementRef: string; amountMinor: string })[];
  expenses: (Scope & { id: string; revision: string; date: string; category: string; currency: string; minorDigits: number; evidenceState: string; evidenceRef: string; eligibleMinor: string })[];
  charges: (Scope & { id: string; awardId: string; awardRevision: string; currency: string; minorDigits: number; expenseId: string; expenseRevision: string; amountMinor: string })[] };
const refuse = (code: string): never => { throw new Error(`award_${code}`); };
const byId = <T extends { id: string }>(rows: T[]) => { const found = new Map(rows.map(row => [row.id, row])); if (found.size !== rows.length) refuse("duplicate_identity"); return found; };
const sorted = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id < b.id ? -1 : 1);
const LIMIT = 10n ** 18n;
const add = (a: bigint, b: bigint) => { const sum = a + b; if (sum >= LIMIT) refuse("amount_range"); return sum; };
export async function reconcileAwards(input: ReconcileInput) {
  const { projectId, entityId, through } = input, awards = byId(input.awards), expenses = byId(input.expenses); byId(input.receipts); byId(input.charges);
  if (!awards.size) refuse("none");
  for (const row of [...input.awards, ...input.receipts, ...input.expenses, ...input.charges]) if (row.projectId !== projectId || row.entityId !== entityId) refuse("scope_mismatch");
  const scales = new Map<string, number>();
  for (const award of input.awards) {
    if (award.restriction !== "restricted_grant") refuse("unsupported_terms");
    if ((scales.get(award.currency) ?? award.minorDigits) !== award.minorDigits) refuse("currency_mismatch"); scales.set(award.currency, award.minorDigits);
    if (award.eligibleFrom >= award.eligibleUntilExclusive) refuse("invalid_window");
    if (!award.eligibleCategories.length) refuse("categories_required");
  }
  const own = (row: { awardId: string; awardRevision: string; currency: string; minorDigits: number }) => { const award = awards.get(row.awardId); if (!award || award.revision !== row.awardRevision) return refuse("revision_mismatch"); if (award.currency !== row.currency || award.minorDigits !== row.minorDigits) refuse("currency_mismatch"); return award; };
  const posted = (row: { date: string; evidenceState: string }) => { if (row.date > through) refuse("after_cutoff"); if (row.evidenceState !== "permitted") refuse("evidence_unavailable"); };
  const received = new Map<string, bigint>(), references = new Set<string>(), spent = new Map<string, bigint>(), allocated = new Map<string, bigint>();
  for (const receipt of input.receipts) {
    const award = own(receipt); posted(receipt);
    if (receipt.state !== "settled") refuse("receipt_not_settled");
    if (references.has(receipt.settlementRef)) refuse("duplicate_settlement"); references.add(receipt.settlementRef);
    received.set(award.id, add(received.get(award.id) ?? 0n, BigInt(receipt.amountMinor)));
  }
  for (const charge of input.charges) {
    const award = own(charge), expense = expenses.get(charge.expenseId);
    if (!expense || expense.revision !== charge.expenseRevision) return refuse("expense_revision_mismatch");
    posted(expense);
    if (expense.currency !== award.currency || expense.minorDigits !== award.minorDigits) refuse("currency_mismatch");
    if (expense.date < award.eligibleFrom || expense.date >= award.eligibleUntilExclusive || !award.eligibleCategories.includes(expense.category)) refuse("expense_ineligible");
    const total = add(allocated.get(expense.id) ?? 0n, BigInt(charge.amountMinor)); allocated.set(expense.id, total);
    if (total > BigInt(expense.eligibleMinor)) refuse("expense_overallocated");
    spent.set(award.id, add(spent.get(award.id) ?? 0n, BigInt(charge.amountMinor)));
  }
  const over = (a: bigint, b: bigint) => (a > b ? a - b : 0n).toString();
  const rows = sorted(input.awards).map(award => {
    const paid = received.get(award.id) ?? 0n, charged = spent.get(award.id) ?? 0n, budget = BigInt(award.approvedBudgetMinor), promised = BigInt(award.documentedAwardMinor);
    if (paid > promised) refuse("receipts_exceed_award");
    if (charged > budget || charged > promised) refuse("charges_exceed_terms");
    return { awardId: award.id, awardRevision: award.revision, termsRef: award.termsRef, currency: award.currency, minorDigits: award.minorDigits, restriction: award.restriction, eligibleFrom: award.eligibleFrom, eligibleUntilExclusive: award.eligibleUntilExclusive, eligibleCategories: [...award.eligibleCategories].sort(),
      approvedBudgetMinor: budget.toString(), documentedAwardMinor: promised.toString(), settledReceiptsMinor: paid.toString(), eligibleSpendMinor: charged.toString(), outstandingMinor: (promised - paid).toString(), unspentReceiptsMinor: over(paid, charged), eligibleSpendAheadOfReceiptsMinor: over(charged, paid), availableForUnrelatedPayrollMinor: "0" };
  });
  const fields = ["approvedBudgetMinor", "documentedAwardMinor", "settledReceiptsMinor", "eligibleSpendMinor", "outstandingMinor", "unspentReceiptsMinor", "eligibleSpendAheadOfReceiptsMinor", "availableForUnrelatedPayrollMinor"] as const;
  const result = { version: "restricted-grant-reconciliation-reference-1.0.0", projectId, entityId, through, reportRevision: input.reportRevision, reportState: "independent_review_required", awards: rows,
    currencyTotals: [...scales].sort(([a], [b]) => a < b ? -1 : 1).map(([currency, minorDigits]) => ({ currency, minorDigits, ...Object.fromEntries(fields.map(field => [field, rows.filter(row => row.currency === currency).reduce((sum, row) => add(sum, BigInt(row[field])), 0n).toString()])) as Record<typeof fields[number], string> })),
    charges: sorted(input.charges).map(row => ({ chargeId: row.id, awardId: row.awardId, awardRevision: row.awardRevision, expenseId: row.expenseId, expenseRevision: row.expenseRevision, amountMinor: row.amountMinor })),
    allocatedExpenses: [...allocated].sort(([a], [b]) => a < b ? -1 : 1).map(([id, total]) => { const row = expenses.get(id)!; return { expenseId: id, revision: row.revision, evidenceRef: row.evidenceRef, date: row.date, category: row.category, currency: row.currency, minorDigits: row.minorDigits, eligibleMinor: row.eligibleMinor, allocatedMinor: total.toString(), unallocatedEligibleMinor: (BigInt(row.eligibleMinor) - total).toString() }; }),
    settlements: sorted(input.receipts).map(row => ({ receiptId: row.id, awardId: row.awardId, awardRevision: row.awardRevision, settlementRef: row.settlementRef, evidenceRef: row.evidenceRef, amountMinor: row.amountMinor, date: row.date })) };
  return { ...result, reconciliationSha256: await bytesDigest(new TextEncoder().encode(canonical(result))) };
}
export type Reconciliation = Awaited<ReturnType<typeof reconcileAwards>>;

/* ---------- From the records to the reconciliation ---------- */

export type Ledger = { projectId: string; awards: AwardOnRecord[]; terms: Terms[]; receipts: Receipt[]; expenses: Expense[]; charges: Charge[] };
export type NotCounted = "award_disputed" | "terms_missing" | "terms_changed" | "cost_corrected" | "cost_withdrawn" | "outside_days" | "outside_categories" | "other_currency";
export const chargeId = (charge: { applicationId: string; expenseId: string }) => `${charge.applicationId}:${charge.expenseId}`;
/** Whether the money terms follow the funder's latest accepted terms. */
export const termsState = (award: AwardOnRecord, terms: Terms | undefined) => award.disputed ? "award_disputed" as const : !terms ? "terms_missing" as const : award.termsDigest === null || terms.termsDigest !== award.termsDigest ? "terms_changed" as const : null;
/** Why this charge does not count now, or null. */
export function notCounted(ledger: Ledger, charge: Charge): NotCounted | null {
  const award = ledger.awards.find(row => row.applicationId === charge.applicationId), terms = ledger.terms.find(row => row.applicationId === charge.applicationId), expense = ledger.expenses.find(row => row.id === charge.expenseId);
  if (!award || !terms || !expense) return "terms_missing";
  return termsState(award, terms) ?? (expense.withdrawn ? "cost_withdrawn" : expense.version !== charge.expenseVersion ? "cost_corrected" : expense.currency !== award.currency || expense.minorDigits !== terms.minorDigits ? "other_currency"
    : expense.date < terms.eligibleFrom || expense.date >= terms.eligibleUntil ? "outside_days" : terms.categories.some(row => row.id === expense.category) ? null : "outside_categories");
}
/** The books on one day. Only what is supported now counts; everything else is named by `notCounted`. Null when no award has current terms. */
export async function accountsOn(ledger: Ledger, through: string): Promise<Reconciliation | null> {
  const scope = { projectId: ledger.projectId, entityId: ledger.projectId }, live = ledger.awards.flatMap(award => { const terms = ledger.terms.find(row => row.applicationId === award.applicationId); return terms && termsState(award, terms) === null ? [{ award, terms }] : []; });
  if (!live.length) return null;
  const of = (applicationId: string) => live.find(row => row.award.applicationId === applicationId), revision = (terms: Terms) => `v${terms.version}`;
  const counted = ledger.charges.filter(row => row.amountMinor !== "0" && notCounted(ledger, row) === null && ledger.expenses.find(cost => cost.id === row.expenseId)!.date <= through);
  return reconcileAwards({ ...scope, through, reportRevision: "accounts", awards: live.map(({ award, terms }) => ({ ...scope, id: award.applicationId, revision: revision(terms), termsRef: terms.termsDigest, currency: award.currency, minorDigits: terms.minorDigits, restriction: "restricted_grant", eligibleFrom: terms.eligibleFrom, eligibleUntilExclusive: terms.eligibleUntil,
    eligibleCategories: terms.categories.map(row => row.id), approvedBudgetMinor: budgetOf(terms), documentedAwardMinor: award.minor })),
    receipts: ledger.receipts.flatMap(row => { const own = of(row.applicationId); return own && !row.voided && row.date <= through ? [{ ...scope, id: row.id, awardId: row.applicationId, awardRevision: revision(own.terms), currency: own.award.currency, minorDigits: own.terms.minorDigits, date: row.date, state: "settled", evidenceState: "permitted", evidenceRef: row.evidenceSha256, settlementRef: row.settlementRef, amountMinor: row.amountMinor }] : []; }),
    expenses: ledger.expenses.filter(row => counted.some(charge => charge.expenseId === row.id)).map(row => ({ ...scope, id: row.id, revision: `v${row.version}`, date: row.date, category: row.category, currency: row.currency, minorDigits: row.minorDigits, evidenceState: "permitted", evidenceRef: row.evidenceSha256, eligibleMinor: row.eligibleMinor })),
    charges: counted.map(row => { const own = of(row.applicationId)!; return { ...scope, id: chargeId(row), awardId: row.applicationId, awardRevision: revision(own.terms), currency: own.award.currency, minorDigits: own.terms.minorDigits, expenseId: row.expenseId, expenseRevision: `v${row.expenseVersion}`, amountMinor: row.amountMinor }; }) });
}
export const budgetOf = (terms: Terms) => terms.categories.reduce((sum, row) => sum + BigInt(row.budgetMinor), 0n).toString();

/* ---------- A report for one award ---------- */

const sum = (rows: { amountMinor: string }[]) => rows.reduce((total, row) => total + BigInt(row.amountMinor), 0n);
/** Everything a report says about money, from the books on its last day. */
export async function reportFigures(ledger: Ledger, applicationId: string, from: string, through: string) {
  const books = await accountsOn(ledger, through), row = books?.awards.find(item => item.awardId === applicationId), terms = ledger.terms.find(item => item.applicationId === applicationId);
  if (!books || !row || !terms) return null;
  const costs = books.charges.filter(item => item.awardId === applicationId).map(item => { const cost = ledger.expenses.find(found => found.id === item.expenseId)!; return { expenseId: item.expenseId, version: cost.version, date: cost.date, category: cost.category, description: cost.description, amountMinor: item.amountMinor, evidenceSha256: cost.evidenceSha256 }; });
  const receipts = books.settlements.filter(item => item.awardId === applicationId).map(item => ({ receiptId: item.receiptId, date: item.date, amountMinor: item.amountMinor, settlementRef: item.settlementRef, evidenceSha256: item.evidenceRef })), inside = <T extends { date: string }>(rows: T[]) => rows.filter(item => item.date >= from);
  return { award: row, termsVersion: terms.version, holdbackMinor: terms.holdbackMinor, period: { receivedMinor: sum(inside(receipts)).toString(), spentMinor: sum(inside(costs)).toString() },
    budget: terms.categories.map(item => { const spent = sum(costs.filter(cost => cost.category === item.id)); return { category: item.id, budgetMinor: item.budgetMinor, spentMinor: spent.toString(), leftMinor: (BigInt(item.budgetMinor) - spent).toString() }; }), costs, receipts,
    /** Charged to this award, but not supported now. */ open: ledger.charges.filter(item => item.applicationId === applicationId && item.amountMinor !== "0").flatMap(item => { const reason = notCounted(ledger, item); return reason ? [{ expenseId: item.expenseId, amountMinor: item.amountMinor, reason }] : []; }) };
}
export type ReportFigures = NonNullable<Awaited<ReturnType<typeof reportFigures>>>;
export type ReportPack = { version: "award-report-1"; reportId: string; projectId: string; applicationId: string; kind: "period" | "closeout"; from: string; through: string; summary: string; figures: ReportFigures;
  requirements: { obligationId: string; state: string; dueOn: string; missing: string[] }[]; actions: { text: string; ownerId: string; dueOn: string }[] };
export const settledDuty = (state: string) => ["met", "met_late", "waived"].includes(state);
/** Whether a report still says what the books say. A duty that was met and no longer is counts as a change; one that only became late does not. */
export function reportOutdated(pack: ReportPack, now: ReportFigures | null, duties: readonly Pick<ObligationState, "obligationId" | "state">[]): boolean {
  return now === null || canonical(now) !== canonical(pack.figures) || pack.requirements.some(row => settledDuty(row.state) && !settledDuty(duties.find(duty => duty.obligationId === row.obligationId)?.state ?? "open"));
}
/** The report as one recipient gets it. What is left out is named, so that nobody takes a short report for a complete one. */
export function copyFor(pack: ReportPack, recipientId: string, hide: readonly typeof HIDE[number][]) {
  const left = new Set(hide), { figures, requirements, actions, ...rest } = pack, { costs, receipts, open, ...amounts } = figures;
  return { ...rest, recipientId, leftOut: [...left].sort(), figures: { ...amounts, ...(left.has("costs") ? {} : { costs, open }), receipts: receipts.map(({ settlementRef, evidenceSha256, ...row }) => left.has("bank_references") ? row : { ...row, settlementRef, evidenceSha256 }) }, ...(left.has("requirements") ? {} : { requirements }),
    // An internal person's identifier is not the recipient's business.
    ...(left.has("actions") ? {} : { actions: actions.map(({ text, dueOn }) => ({ text, dueOn })) }) };
}
