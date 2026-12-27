// Reads the recorded restricted grant reconciliation (#1573) for the funding page. Nothing is calculated here beyond
// checking that recorded figures agree with each other. The records come from platform/evaluation/grant_award_view.py,
// which runs the reference code on invented records. It is not a stored award and not a reviewed report.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./grant-award-observed.json" with { type: "json" };
import { formatMinor } from "./report-format.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const whole = z.string().regex(/^(0|[1-9]\d*)$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const digits = z.number().int().min(0).max(6);
const blob = z.object({ json: z.string(), sha256: digest }).strict();

/** Why the reference refuses a set of records whole. A code not listed here fails the build. */
export const AWARD_REFUSALS = {
  EXPENSE_OVERALLOCATED: "The charges against one invoice add up to more than its eligible amount.",
  DUPLICATE_SETTLEMENT: "Two receipts carry the same bank reference, so the money would be counted twice.",
  RECEIPT_NOT_SETTLED: "A receipt is promised, not settled. Only settled money counts as received.",
  AFTER_REPORT_CUTOFF: "A record is dated after the report date.",
  RECEIPTS_EXCEED_AWARD: "Receipts add up to more than the documented award.",
  CHARGES_EXCEED_TERMS: "Charges add up to more than the award or its approved budget.",
  EXPENSE_REVISION_MISMATCH: "A charge points at an earlier version of the invoice. It has to be allocated again.",
  AWARD_REVISION_MISMATCH: "A record points at an earlier version of the award terms.",
  EVIDENCE_UNAVAILABLE: "Permission to use a supporting record was withdrawn, so it cannot be relied on.",
  REPORT_SCOPE_MISMATCH: "A record belongs to another project or entity.",
  EXPENSE_INELIGIBLE: "The expense is outside the permitted period or not in a permitted category.",
  CURRENCY_MISMATCH: "A record is in a different currency from its award. Nothing is converted.",
} as const;
type Refusal = keyof typeof AWARD_REFUSALS;

const GROUPS = {
  worked: "One award",
  split: "One invoice shared by two awards",
  receipts: "Receipts",
  correction: "Corrections",
  evidence: "Supporting records",
  eligibility: "What the award may pay for",
  currencies: "Two currencies",
} as const;
type Group = keyof typeof GROUPS;
const record = z.object({ id: z.string().min(1), group: z.enum(Object.keys(GROUPS) as [Group, ...Group[]]), label: z.string().min(1), input: blob, outcome: blob }).strict();

const AMOUNTS = ["approvedBudgetMinor", "documentedAwardMinor", "settledReceiptsMinor", "eligibleSpendMinor", "outstandingMinor", "unspentReceiptsMinor",
  "eligibleSpendAheadOfReceiptsMinor", "availableForUnrelatedPayrollMinor"] as const;
const amounts = { approvedBudgetMinor: whole, documentedAwardMinor: whole, settledReceiptsMinor: whole, eligibleSpendMinor: whole, outstandingMinor: whole,
  unspentReceiptsMinor: whole, eligibleSpendAheadOfReceiptsMinor: whole, availableForUnrelatedPayrollMinor: z.literal("0") };
const result = z.object({
  version: z.literal("restricted-grant-reconciliation-reference-1.0.0"), projectId: z.string(), entityId: z.string(), through: day, reportRevision: z.string(),
  // The only review state the reference gives. It assigns no reviewer and nobody has reviewed these records.
  reportState: z.literal("independent_review_required"),
  awards: z.array(z.object({
    awardId: z.string(), awardRevision: z.string(), termsRef: z.string(), currency, minorDigits: digits, restriction: z.literal("restricted_grant"),
    eligibleFrom: day, eligibleUntilExclusive: day, eligibleCategories: z.array(z.string()).min(1), ...amounts,
  }).strict()).min(1),
  currencyTotals: z.array(z.object({ currency, minorDigits: digits, ...amounts }).strict()).min(1),
  charges: z.array(z.object({ chargeId: z.string(), awardId: z.string(), awardRevision: z.string(), expenseId: z.string(), expenseRevision: z.string(), amountMinor: whole }).strict()),
  allocatedExpenses: z.array(z.object({
    expenseId: z.string(), revision: z.string(), evidenceRef: z.string(), date: day, category: z.string(), currency, minorDigits: digits,
    eligibleMinor: whole, allocatedMinor: whole, unallocatedEligibleMinor: whole,
  }).strict()),
  settlements: z.array(z.object({ receiptId: z.string(), awardId: z.string(), awardRevision: z.string(), settlementRef: z.string(), evidenceRef: z.string(), amountMinor: whole, date: day }).strict()),
  reconciliationSha256: digest,
}).strict();
const outcome = z.discriminatedUnion("status", [
  z.object({ status: z.literal("computed"), result }).strict(),
  z.object({ status: z.literal("refused"), code: z.enum(Object.keys(AWARD_REFUSALS) as [Refusal, ...Refusal[]]), field: z.string() }).strict(),
]);
/** Only what the agreement checks need from the input; the exact input stays in the record under its digest. */
const given = z.object({
  through: day, reportRevision: z.string(),
  awards: z.array(z.object({ id: z.string(), documentedAwardMinor: z.string(), approvedBudgetMinor: z.string() }).passthrough()).min(1),
  receipts: z.array(z.object({ awardId: z.string(), amountMinor: z.string() }).passthrough()),
  expenses: z.array(z.object({ id: z.string(), revision: z.string(), eligibleMinor: z.string() }).passthrough()),
  charges: z.array(z.object({ id: z.string(), awardId: z.string(), expenseId: z.string(), amountMinor: z.string() }).passthrough()),
}).passthrough();
const pinnedFile = z.object({ path: z.string(), sha256: digest }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.grant-award-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(pinnedFile.extend({ sourceRevision: z.string().regex(/^[a-f0-9]{40}$/) }).strict()).min(1), plan: pinnedFile, cases: z.array(record).min(1),
}).strict();

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function unpack(value: { json: string; sha256: string }): unknown {
  if (sha(value.json) !== value.sha256) throw new Error("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}
const disagree = (): never => { throw new Error("The recorded grant figures do not agree with each other."); };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2027-02-28" → "28 Feb 2027". */
export const awardDay = (value: string) => { const [y, m, d] = value.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const sum = (values: string[]) => values.reduce((total, value) => total + BigInt(value), 0n);
const positive = (value: bigint) => (value > 0n ? value : 0n);

function computedView(input: z.infer<typeof given>, r: z.infer<typeof result>) {
  if (r.through !== input.through || r.reportRevision !== input.reportRevision || r.awards.length !== input.awards.length) disagree();
  const awards = r.awards.map((row) => {
    const terms = input.awards.find((award) => award.id === row.awardId) ?? disagree();
    const received = sum(input.receipts.filter((receipt) => receipt.awardId === row.awardId).map((receipt) => receipt.amountMinor));
    const spent = sum(input.charges.filter((charge) => charge.awardId === row.awardId).map((charge) => charge.amountMinor));
    const award = BigInt(row.documentedAwardMinor);
    // Each recorded figure must follow from the recorded input: awarded, received and spent are the input's own sums;
    // outstanding = awarded − received; unspent = received − spent, never below zero; spend ahead is the other side.
    if (row.documentedAwardMinor !== terms.documentedAwardMinor || row.approvedBudgetMinor !== terms.approvedBudgetMinor) disagree();
    if (BigInt(row.settledReceiptsMinor) !== received || BigInt(row.eligibleSpendMinor) !== spent || received > award) disagree();
    if (BigInt(row.outstandingMinor) !== award - received || BigInt(row.unspentReceiptsMinor) !== positive(received - spent)) disagree();
    if (BigInt(row.eligibleSpendAheadOfReceiptsMinor) !== positive(spent - received)) disagree();
    const money = (minor: string) => formatMinor(minor, row.minorDigits, row.currency);
    return {
      awardId: row.awardId, terms: `${row.termsRef}, ${row.awardRevision}`, currency: row.currency,
      period: `${awardDay(row.eligibleFrom)} up to, not including, ${awardDay(row.eligibleUntilExclusive)}`, categories: row.eligibleCategories.join(", "),
      budget: money(row.approvedBudgetMinor), awarded: money(row.documentedAwardMinor), received: money(row.settledReceiptsMinor), spent: money(row.eligibleSpendMinor),
      outstanding: money(row.outstandingMinor), unspent: money(row.unspentReceiptsMinor), ahead: money(row.eligibleSpendAheadOfReceiptsMinor),
      aheadIsZero: row.eligibleSpendAheadOfReceiptsMinor === "0", payroll: money(row.availableForUnrelatedPayrollMinor),
    };
  });
  const currencies = [...new Set(r.awards.map((row) => row.currency))].sort();
  if (r.currencyTotals.length !== currencies.length) disagree();
  const totals = r.currencyTotals.map((total, index) => {
    if (total.currency !== currencies[index]) disagree();
    const rows = r.awards.filter((row) => row.currency === total.currency);
    for (const name of AMOUNTS) if (BigInt(total[name]) !== sum(rows.map((row) => row[name]))) disagree();
    if (rows.some((row) => row.minorDigits !== total.minorDigits)) disagree();
    const money = (minor: string) => formatMinor(minor, total.minorDigits, total.currency);
    return { currency: total.currency, awards: rows.length, awarded: money(total.documentedAwardMinor), received: money(total.settledReceiptsMinor),
      outstanding: money(total.outstandingMinor), spent: money(total.eligibleSpendMinor), unspent: money(total.unspentReceiptsMinor), payroll: money(total.availableForUnrelatedPayrollMinor) };
  });
  // The charges and invoices the result lists must be the input's own: same charge, award, invoice, revision and amount.
  if (r.charges.length !== input.charges.length) disagree();
  for (const charge of r.charges) {
    const source = input.charges.find((row) => row.id === charge.chargeId) ?? disagree();
    if (source.awardId !== charge.awardId || source.expenseId !== charge.expenseId || source.amountMinor !== charge.amountMinor) disagree();
  }
  for (const expense of r.allocatedExpenses) {
    const source = input.expenses.find((row) => row.id === expense.expenseId) ?? disagree();
    if (source.revision !== expense.revision || source.eligibleMinor !== expense.eligibleMinor) disagree();
    const charged = sum(r.charges.filter((charge) => charge.expenseId === expense.expenseId).map((charge) => charge.amountMinor));
    if (BigInt(expense.allocatedMinor) !== charged || BigInt(expense.unallocatedEligibleMinor) !== BigInt(expense.eligibleMinor) - charged || charged > BigInt(expense.eligibleMinor)) disagree();
  }
  const invoices = r.allocatedExpenses.map((expense) => {
    const money = (minor: string) => formatMinor(minor, expense.minorDigits, expense.currency);
    return { key: `${expense.expenseId}-${expense.revision}`, name: `${expense.expenseId}, ${expense.revision}`, evidence: expense.evidenceRef, date: awardDay(expense.date), category: expense.category,
      eligible: money(expense.eligibleMinor), allocated: money(expense.allocatedMinor), left: money(expense.unallocatedEligibleMinor),
      split: new Set(r.charges.filter((charge) => charge.expenseId === expense.expenseId).map((charge) => charge.awardId)).size > 1,
      shares: r.charges.filter((charge) => charge.expenseId === expense.expenseId).map((charge) => `${money(charge.amountMinor)} to ${charge.awardId}`).join(" and ") };
  });
  return { awards, totals, invoices, through: awardDay(r.through), reportRevision: r.reportRevision,
    // Shown as recorded. This page cannot recompute it without copying the reference's own serialisation.
    reconciliationSha256: r.reconciliationSha256 };
}

export function decodeGrantAward(raw: unknown) {
  const report = reportSchema.parse(raw);
  const ids = new Set<string>();
  const cases = report.cases.map((item) => {
    if (ids.has(item.id)) disagree();
    ids.add(item.id);
    const input = given.parse(unpack(item.input));
    const out = outcome.parse(unpack(item.outcome));
    const base = { id: item.id, group: item.group, groupLabel: GROUPS[item.group], label: item.label, inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256 };
    return out.status === "computed" ? { ...base, status: "computed" as const, ...computedView(input, out.result) }
      : { ...base, status: "refused" as const, code: out.code, reason: AWARD_REFUSALS[out.code] };
  });
  const computed = cases.filter((item) => item.status === "computed");
  const refused = cases.filter((item) => item.status === "refused");
  const worked = computed.find((item) => item.id === "worked");
  if (!worked || worked.awards.length !== 1) throw new Error("The worked grant case is not recorded.");
  // The page's sentence says the eligible spend came out of money received. That holds only when nothing was spent ahead.
  if (!worked.awards[0].aheadIsZero) disagree();
  const corrected = computed.find((item) => item.id === "invoice-corrected-reallocated") ?? null;
  // The page says a corrected invoice gives a different reconciliation. That must be what the record shows.
  if (corrected && corrected.reconciliationSha256 === worked.reconciliationSha256) disagree();
  return { worked: { ...worked, award: worked.awards[0] }, corrected, computed, refused, producers: report.producers, plan: report.plan };
}
export type GrantAwardView = ReturnType<typeof decodeGrantAward>;

export function readGrantAward(raw: unknown = observed) {
  try { return { kind: "ready" as const, value: decodeGrantAward(raw) }; }
  catch (error) {
    // Schema and digest failures get one plain sentence; the page never shows part of a record.
    const message = error instanceof z.ZodError || !(error instanceof Error) ? "The recorded grant reconciliation could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}

/** Shown as plain text with a reason, never as a control. */
export const AWARD_UNAVAILABLE = [
  { name: "Record an award, a receipt or an expense", reason: "Unavailable. Nothing stores an award, and no route accepts one." },
  { name: "Duties and due dates", reason: "Not calculated. The rules exist only in unmerged work." },
  { name: "A period report, a copy for the funder or a closeout archive", reason: "Not available. Reviewed reports and recipient copies exist only in unmerged work." },
  { name: "Send, submit, draw down or pay anything", reason: "Unavailable. No money moves here and no funder is contacted." },
] as const;
