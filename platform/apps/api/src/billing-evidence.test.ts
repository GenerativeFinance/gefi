import { describe, expect, it } from "vitest";
import { compareEvidence, dominatesAll, evidenceOf, type MoneyFact, type ObservedState } from "./billing-evidence.js";

const invoice = (id: string, amount = 2900): MoneyFact => ({ kind: "invoice", providerReference: id, invoiceReference: null, amount, currency: "USD", units: 0 });
const refund = (id: string, of: string, amount: number): MoneyFact => ({ kind: "refund", providerReference: id, invoiceReference: of, amount, currency: "USD", units: 0 });
const base: ObservedState = { status: "active", paid: true, periodEnd: 1_800_000_000, currentInvoiceReference: "in_1", money: [invoice("in_1")], latestInvoiceCreated: 1_797_000_000 };
const cmp = (a: ObservedState, b: ObservedState) => compareEvidence(evidenceOf(a), evidenceOf(b)).comparison;

describe("provider read ordering", () => {
  it("treats a renewal with a new paid invoice and later period as newer, and the reverse as stale", () => {
    const renewed = { ...base, periodEnd: base.periodEnd + 2_592_000, currentInvoiceReference: "in_2", money: [invoice("in_1"), invoice("in_2")], latestInvoiceCreated: base.latestInvoiceCreated! + 2_592_000 };
    expect(cmp(base, renewed)).toBe("newer");
    expect(cmp(renewed, base)).toBe("older");
  });
  it("orders cancellation after payment, and never lets an active read reopen a canceled subscription", () => {
    const canceled = { ...base, status: "canceled", paid: false };
    expect(cmp(base, canceled)).toBe("newer");
    expect(cmp(canceled, base)).toBe("older");
  });
  it("accepts a late payment fact on a canceled subscription as newer without reopening it", () => {
    const canceled = { ...base, status: "canceled", paid: false };
    const lateInvoice = { ...canceled, money: [invoice("in_1"), invoice("in_late")] };
    expect(cmp(canceled, lateInvoice)).toBe("newer");
  });
  it("is idempotent for an identical read and for refunds seen twice", () => {
    const refunded = { ...base, money: [invoice("in_1"), refund("re_1", "in_1", 2900)] };
    expect(cmp(base, base)).toBe("same");
    expect(cmp(base, refunded)).toBe("newer");
    expect(cmp(refunded, { ...refunded, money: [...refunded.money].reverse() })).toBe("same");
  });
  it("reports disagreement when reads move in opposite directions or rebind an amount", () => {
    expect(cmp(base, { ...base, status: "past_due", paid: false })).toBe("conflict");
    expect(cmp(base, { ...base, periodEnd: base.periodEnd + 1, money: [] })).toBe("conflict");
    expect(cmp(base, { ...base, money: [invoice("in_1", 100)] })).toBe("conflict");
    expect(cmp({ ...base, providerRevision: 3 }, { ...base, providerRevision: 4, status: "canceled", money: [] })).toBe("conflict");
  });
  it("uses an adapter revision only as one more dimension", () => {
    expect(cmp({ ...base, providerRevision: 1 }, { ...base, providerRevision: 2, status: "past_due", paid: false })).toBe("newer");
    expect(cmp({ ...base, providerRevision: 2 }, { ...base, providerRevision: 1 })).toBe("older");
  });
  it("clears a disagreement only with a read at least as new as every read since the effective one", () => {
    const a = evidenceOf({ ...base, status: "past_due", paid: false, latestInvoiceCreated: base.latestInvoiceCreated! + 10, currentInvoiceReference: "in_2" });
    const b = evidenceOf({ ...base, periodEnd: base.periodEnd + 5 });
    const later = evidenceOf({ ...base, periodEnd: base.periodEnd + 2_592_000, latestInvoiceCreated: base.latestInvoiceCreated! + 20, currentInvoiceReference: "in_3", money: [invoice("in_1"), invoice("in_3")] });
    expect(dominatesAll(later, [a, b])).toBe(true);
    expect(dominatesAll(b, [a])).toBe(false);
  });
});
