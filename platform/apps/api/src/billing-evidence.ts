/**
 * Ordering evidence for independent provider reads (#71).
 *
 * Stripe supplies no revision counter for a subscription, and event `created`
 * times and delivery order do not order the underlying objects. A read is
 * therefore ordered against the currently effective read only by facts that can
 * move in one direction:
 *
 * - `providerRevision`: an adapter-attested counter, when the adapter has one.
 * - `periodEnd`: the paid-through boundary only moves forward.
 * - `latestInvoiceCreated`: a newer latest invoice was created later.
 * - `canceled`: cancellation is terminal for a provider subscription.
 * - `invoices` / `refunds`: provider money objects are append-only. A complete
 *   read of the subscription lists every earlier one with the same amount.
 *
 * A read supersedes only if it advances at least one dimension and regresses
 * none. If it regresses some dimension and advances none, it is stale. If it
 * does both, or if every dimension is equal but status or payment differs, the
 * reads disagree and the entitlement is held until a later read dominates.
 */

export type MoneyFact = { kind: "invoice" | "refund" | "usage" | "payout"; providerReference: string; invoiceReference: string | null; amount: number; currency: string; units: number };
export type ObservedState = {
  status: string;
  paid: boolean;
  periodEnd: number;
  currentInvoiceReference: string | null;
  money: readonly MoneyFact[];
  /** Adapter-attested provider revision, if the provider has one. Never derived from event timestamps. */
  providerRevision?: number | null;
  latestInvoiceCreated?: number | null;
};
export type Evidence = {
  providerRevision: number | null;
  periodEnd: number;
  latestInvoiceCreated: number | null;
  canceled: boolean;
  status: string;
  paid: boolean;
  currentInvoiceReference: string | null;
  invoices: Record<string, string>;
  refunds: Record<string, string>;
};
export type Direction = -1 | 0 | 1 | "incomparable";
export type Comparison = "newer" | "same" | "older" | "conflict";

const fact = (m: MoneyFact) => `${m.amount} ${m.currency}${m.invoiceReference ? ` for ${m.invoiceReference}` : ""}`;

export function evidenceOf(state: ObservedState): Evidence {
  const pick = (kind: MoneyFact["kind"]) => Object.fromEntries(state.money.filter(m => m.kind === kind).map(m => [m.providerReference, fact(m)]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  return {
    providerRevision: state.providerRevision ?? null,
    periodEnd: state.periodEnd,
    latestInvoiceCreated: state.latestInvoiceCreated ?? null,
    canceled: state.status === "canceled",
    status: state.status,
    paid: state.paid,
    currentInvoiceReference: state.currentInvoiceReference,
    invoices: pick("invoice"),
    refunds: pick("refund"),
  };
}

const sign = (a: number, b: number): Direction => (b > a ? 1 : b < a ? -1 : 0);

/** Set inclusion for append-only provider objects; the same id with a different amount is incomparable. */
function inclusion(before: Record<string, string>, after: Record<string, string>): Direction {
  for (const [id, value] of Object.entries(before)) if (id in after && after[id] !== value) return "incomparable";
  const lost = Object.keys(before).some(id => !(id in after));
  const gained = Object.keys(after).some(id => !(id in before));
  return lost && gained ? "incomparable" : gained ? 1 : lost ? -1 : 0;
}

export function compareEvidence(before: Evidence, after: Evidence): { comparison: Comparison; dimensions: Record<string, Direction> } {
  const dimensions: Record<string, Direction> = {};
  if (before.providerRevision !== null && after.providerRevision !== null) dimensions.providerRevision = sign(before.providerRevision, after.providerRevision);
  dimensions.periodEnd = sign(before.periodEnd, after.periodEnd);
  if (before.latestInvoiceCreated !== null && after.latestInvoiceCreated !== null) dimensions.latestInvoiceCreated = sign(before.latestInvoiceCreated, after.latestInvoiceCreated);
  dimensions.canceled = before.canceled === after.canceled ? 0 : after.canceled ? 1 : -1;
  dimensions.invoices = inclusion(before.invoices, after.invoices);
  dimensions.refunds = inclusion(before.refunds, after.refunds);
  const values = Object.values(dimensions);
  const up = values.includes(1), down = values.includes(-1);
  if (values.includes("incomparable") || (up && down)) return { comparison: "conflict", dimensions };
  if (up) return { comparison: "newer", dimensions };
  if (down) return { comparison: "older", dimensions };
  const agrees = before.status === after.status && before.paid === after.paid && before.currentInvoiceReference === after.currentInvoiceReference;
  return { comparison: agrees ? "same" : "conflict", dimensions };
}

/** A later read clears a read-disagreement hold only if it is at least as new as every read seen since the effective one. */
export function dominatesAll(candidate: Evidence, others: readonly Evidence[]): boolean {
  return others.every(other => {
    const { comparison } = compareEvidence(other, candidate);
    return comparison === "newer" || comparison === "same";
  });
}
