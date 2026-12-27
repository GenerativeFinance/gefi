import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { appendAuditEvent } from '@gefi/audit-events';
import type { Repository, MemoryStore, BillingObservation, BillingSubscription } from '@gefi/db';
import { canonical } from './contributions.js';
import { compareEvidence, dominatesAll, evidenceOf, type Evidence } from './billing-evidence.js';

const id = z.string().min(1).max(128), amount = z.number().int().min(0).max(2147483647);
const moneySchema = z.object({ kind: z.enum(['invoice', 'refund', 'usage', 'payout']), providerReference: id, invoiceReference: id.nullable(), amount, currency: z.string().regex(/^[A-Z]{3}$/), units: amount }).strict().refine(m => m.kind === 'refund' ? m.invoiceReference !== null : m.invoiceReference === null);
/**
 * One complete, independently retrieved read of the provider objects behind an operation.
 * `money` lists every invoice/refund/usage/payout object of the subscription at read time, not just the
 * ones the triggering event mentioned: that completeness is what lets two reads be ordered.
 */
export const observationSchema = z.object({
    accountId: id, mode: z.enum(['test', 'live']), operationKey: id, sessionId: id, subscriptionId: id, customerId: id.optional(),
    providerRevision: z.number().int().min(0).max(2147483647).nullable().optional(),
    latestInvoiceCreated: z.number().int().min(0).max(2147483647).nullable().optional(),
    currentInvoiceReference: id.nullable(), status: z.enum(['active', 'past_due', 'canceled', 'incomplete', 'unpaid']), paid: z.boolean(),
    periodEnd: z.number().int().min(0).max(2147483647), priceId: id, providerProductId: id, currency: z.string().regex(/^[A-Z]{3}$/), unitAmount: amount, quantity: z.literal(1),
    money: z.array(moneySchema).max(100),
    /** Provider object identities read, for the receipt (e.g. invoice, refund and charge ids). */
    objects: z.record(z.string(), z.union([id, z.array(id).max(100)])).optional(),
}).strict();
export type ProviderObservation = z.infer<typeof observationSchema>;
/** An accepted observation with its server-assigned durable revision. */
export type BillingReceipt = ProviderObservation & { sequence: number };
export type ObservationRequest = { eventId: string; eventType: string | null; operationId: string; operationKey: string; sessionId: string; subscriptionId: string | null; accountId: string; mode: 'test' | 'live' };

export type ReconcileOptions = {
    observe(request: ObservationRequest): Promise<unknown>;
    accountId: string;
    mode: 'test' | 'live';
    now: () => number;
    leaseMs: number;
    fault?: (point: string) => void;
};
export type Reply = { status: 200 | 202 | 503; body: Record<string, unknown> };
export type Entitlement = { licensed: boolean; state: string; paid: boolean; held: boolean; validUntil: string | null; sequence: number | null };

const hash = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
const maxBackoffMs = 3_600_000;
export const retryableReasons = new Set(['provider_receipt_required', 'provider_receipt_unavailable', 'checkout_not_reconciled', 'provider_reads_disagree', 'refund_requires_invoice_reconciliation', 'paid_invoice_missing_or_amount_mismatch']);

export function entitlementOf(subscription: BillingSubscription | undefined, nowMs: number): Entitlement {
    if (!subscription)
        return { licensed: false, state: 'none', paid: false, held: false, validUntil: null, sequence: null };
    return { licensed: subscription.state === 'active' && subscription.paid && !subscription.held && subscription.validUntil.getTime() > nowMs,
        state: subscription.state, paid: subscription.paid, held: subscription.held, validUntil: subscription.validUntil.toISOString(), sequence: subscription.sequence };
}

/**
 * Turns verified notifications into provider reads and entitlement decisions.
 * Every database step runs under the repository's tenant lock, so concurrent API processes serialize;
 * the provider read happens between transactions and is re-validated after.
 */
export function createBillingReconciler(repository: Repository, tenantId: string, options: ReconcileOptions) {
    const { now } = options;
    const tx = <T>(work: (state: MemoryStore) => Promise<T>) => repository.transaction(tenantId, work);
    const audit = (s: MemoryStore, kind: string, subjectId: string, payload: Record<string, unknown>) => appendAuditEvent(s, { organizationId: tenantId, actorId: 'provider', kind: `billing.${kind}`, subjectType: 'billing_operation', subjectId, payload, createdAt: new Date(now()) });
    const backoff = (attempts: number) => new Date(now() + Math.min(options.leaseMs * 2 ** Math.max(0, attempts - 1), maxBackoffMs));

    async function processEvent(eventRowId: string, eventType: string | null = null): Promise<Reply> {
        const claim = await tx(async (s) => {
            const row = s.billingEvents.find(e => e.id === eventRowId);
            if (!row)
                throw new Error('billing_event_missing');
            if (row.state === 'accepted')
                return { reply: { status: 200 as const, body: { eventId: row.id, state: 'accepted', duplicate: true } } };
            const op = s.billingOperations.find(o => o.id === row.operationId)!;
            row.attempts += 1;
            // Until this attempt finishes (or dies), the sweep leaves the row alone.
            row.nextAttemptAt = backoff(row.attempts);
            row.updatedAt = new Date(now());
            if (op.state !== 'completed' || !op.sessionId) {
                row.state = 'blocked';
                row.reason = 'checkout_not_reconciled';
                return { reply: { status: 503 as const, body: { eventId: row.id, error: row.reason } } };
            }
            const subscription = s.billingSubscriptions.find(sub => sub.operationId === op.id);
            const request: ObservationRequest = { eventId: row.providerEventId, eventType, operationId: op.id, operationKey: `billing:${op.id}`, sessionId: op.sessionId,
                subscriptionId: subscription?.providerId ?? null, accountId: String(op.snapshot.accountId), mode: op.snapshot.mode === 'live' ? 'live' : 'test' };
            return { request };
        });
        if (claim.reply)
            return claim.reply;
        options.fault?.('before_provider_observation');
        let observed: ProviderObservation;
        try {
            observed = observationSchema.parse(await options.observe(claim.request!));
        }
        catch {
            return tx(async (s) => {
                const row = s.billingEvents.find(e => e.id === eventRowId)!;
                if (row.state === 'accepted')
                    return { status: 200 as const, body: { eventId: row.id, state: 'accepted', duplicate: true } };
                row.state = 'blocked';
                row.reason = 'provider_receipt_unavailable';
                row.updatedAt = new Date(now());
                return { status: 503 as const, body: { eventId: row.id, error: row.reason, retryAt: row.nextAttemptAt } };
            });
        }
        const observedAt = new Date(now());
        options.fault?.('after_provider_observation');
        return tx(s => decide(s, eventRowId, observed, observedAt));
    }

    async function decide(s: MemoryStore, eventRowId: string, observed: ProviderObservation, observedAt: Date): Promise<Reply> {
        const row = s.billingEvents.find(e => e.id === eventRowId)!;
        const observationHash = hash(observed);
        const sameRead = s.billingObservations.find(o => o.eventId === row.id && o.observationHash === observationHash);
        // A concurrent or repeated attempt that read exactly the same provider state adds nothing.
        if (row.state === 'accepted')
            return { status: 200, body: { eventId: row.id, state: 'accepted', duplicate: true, observationId: sameRead?.id ?? null } };
        if (sameRead)
            return { status: 503, body: { eventId: row.id, error: row.reason, observationId: sameRead.id } };
        const op = s.billingOperations.find(o => o.id === row.operationId)!, snapshot = op.snapshot;
        let subscription = s.billingSubscriptions.find(sub => sub.operationId === op.id);
        const history = s.billingObservations.filter(o => o.operationId === op.id).sort((a, b) => a.revision - b.revision);
        const effective = [...history].reverse().find(o => o.effective);
        const before = entitlementOf(subscription, now());
        const evidence = evidenceOf(observed);

        const record = (fields: { comparison: string; comparedTo: string | null; decision: string; reason: string; effective: boolean; dimensions?: Record<string, unknown> }): BillingObservation => {
            const observation: BillingObservation = {
                id: randomUUID(), organizationId: tenantId, operationId: op.id, eventId: row.id, revision: (history.at(-1)?.revision ?? 0) + 1,
                accountId: observed.accountId, mode: observed.mode, sessionId: observed.sessionId, subscriptionId: observed.subscriptionId,
                objects: { customerId: observed.customerId ?? null, currentInvoice: observed.currentInvoiceReference, money: observed.money.map(m => `${m.kind}:${m.providerReference}`), ...(observed.objects ?? {}) },
                observation: observed as unknown as Record<string, unknown>, observationHash,
                evidence: { ...evidence, dimensions: fields.dimensions ?? null } as unknown as Record<string, unknown>,
                comparedTo: fields.comparedTo, comparison: fields.comparison, decision: fields.decision, reason: fields.reason, effective: fields.effective,
                entitlement: entitlementOf(subscription, now()) as unknown as Record<string, unknown>, observedAt, createdAt: new Date(now()),
            };
            s.billingObservations.push(observation);
            audit(s, `observation.${fields.decision}`, op.id, { eventId: row.id, observationId: observation.id, revision: observation.revision, reason: fields.reason });
            return observation;
        };
        const blocked = (reason: string, comparison = 'not_compared', comparedTo: string | null = null, dimensions?: Record<string, unknown>): Reply => {
            row.state = 'blocked';
            row.reason = reason;
            row.updatedAt = new Date(now());
            if (!retryableReasons.has(reason))
                row.nextAttemptAt = null;
            const o = record({ comparison, comparedTo, decision: subscription?.held && !before.held ? 'held' : 'blocked', reason, effective: false, dimensions });
            return { status: 503, body: { eventId: row.id, error: reason, observationId: o.id, decision: o.decision } };
        };
        const accept = (receipt: Record<string, unknown>, reason: string, o: BillingObservation): Reply => {
            row.state = 'accepted';
            row.reason = reason;
            row.receipt = { ...receipt, observationId: o.id };
            row.nextAttemptAt = null;
            row.updatedAt = new Date(now());
            audit(s, 'event.accepted', op.id, { eventId: row.id, sequence: receipt.sequence ?? null, observationId: o.id });
            return { status: 200, body: { eventId: row.id, state: 'accepted', observationId: o.id, decision: o.decision, reason: o.reason } };
        };

        // Identity: the read must be of this tenant's account, mode, checkout, operation and subscription.
        if (observed.accountId !== options.accountId || observed.accountId !== snapshot.accountId || observed.mode !== options.mode || observed.mode !== snapshot.mode || observed.operationKey !== `billing:${op.id}` || observed.sessionId !== op.sessionId)
            return blocked('provider_context_mismatch');
        if (subscription && subscription.providerId !== observed.subscriptionId)
            return blocked('provider_subscription_mismatch');

        // Ordering: compare with the read behind the current subscription state.
        let comparison: 'first' | 'newer' | 'same' | 'older' | 'conflict' = 'first', dimensions: Record<string, unknown> | undefined;
        if (effective) {
            const result = compareEvidence(effective.evidence as unknown as Evidence, evidence);
            comparison = result.comparison;
            dimensions = result.dimensions;
        }
        const comparedTo = effective?.id ?? null;
        if (comparison === 'older') {
            const o = record({ comparison, comparedTo, decision: 'stale_ignored', reason: 'older_state_ignored', effective: false, dimensions });
            return accept({ ...observed, sequence: null }, 'older_state_ignored', o);
        }
        if (comparison === 'same') {
            const o = record({ comparison, comparedTo, decision: 'unchanged', reason: 'provider_state_unchanged', effective: false, dimensions });
            return accept({ ...observed, sequence: subscription!.sequence }, 'provider_state_unchanged', o);
        }
        if (comparison === 'conflict') {
            if (subscription && !subscription.held) {
                subscription.held = true;
                subscription.updatedAt = new Date(now());
            }
            const reason = dimensions?.canceled === -1 ? 'canceled_subscription_cannot_reopen' : 'provider_reads_disagree';
            row.state = 'blocked';
            row.reason = reason;
            row.updatedAt = new Date(now());
            if (reason !== 'provider_reads_disagree')
                row.nextAttemptAt = null;
            const o = record({ comparison, comparedTo, decision: 'held', reason, effective: false, dimensions });
            return { status: 503, body: { eventId: row.id, error: reason, observationId: o.id, decision: 'held' } };
        }

        // First or newer: assign the next durable revision and apply the existing receipt checks unchanged.
        const receipt: BillingReceipt = { ...observed, sequence: (subscription?.sequence ?? 0) + 1 };
        const unresolved = history.filter(o => o.revision > (effective?.revision ?? 0) && o.comparison === 'conflict');
        const disagreementResolved = unresolved.length > 0 && dominatesAll(evidence, unresolved.map(o => o.evidence as unknown as Evidence));
        if (receipt.priceId !== snapshot.priceId || receipt.providerProductId !== snapshot.providerProductId || receipt.currency !== snapshot.currency || receipt.unitAmount !== snapshot.unitAmount) {
            if (subscription && subscription.providerId === receipt.subscriptionId) {
                subscription.held = true;
                subscription.updatedAt = new Date(now());
            }
            return blocked('provider_price_mismatch', comparison, comparedTo, dimensions);
        }
        if (receipt.periodEnd > Math.floor(now() / 1000) + 366 * 86400)
            return blocked('unsupported_billing_period', comparison, comparedTo, dimensions);
        if (subscription?.state === 'canceled' && receipt.status !== 'canceled')
            return blocked('canceled_subscription_cannot_reopen', comparison, comparedTo, dimensions);
        // Validate the entire prospective money ledger before changing entitlement state.
        const money = [...s.billingLedger];
        for (const item of receipt.money) {
            if (item.currency !== snapshot.currency)
                return blocked('receipt_currency_mismatch', comparison, comparedTo, dimensions);
            const prior = money.find(m => m.kind === item.kind && m.providerReference === item.providerReference);
            if (prior) {
                if (prior.operationId !== op.id || prior.amount !== item.amount || prior.currency !== item.currency || prior.invoiceReference !== item.invoiceReference || prior.units !== item.units)
                    return blocked('money_receipt_rebinding', comparison, comparedTo, dimensions);
                continue;
            }
            if (item.kind === 'refund') {
                const invoice = money.find(m => m.operationId === op.id && m.kind === 'invoice' && m.providerReference === item.invoiceReference);
                const refunded = money.filter(m => m.kind === 'refund' && m.invoiceReference === item.invoiceReference).reduce((n, r) => n + r.amount, 0);
                if (!invoice || refunded + item.amount > invoice.amount)
                    return blocked('refund_requires_invoice_reconciliation', comparison, comparedTo, dimensions);
            }
            money.push({ id: randomUUID(), organizationId: tenantId, operationId: op.id, subscriptionId: subscription?.id ?? '', kind: item.kind, providerReference: item.providerReference, invoiceReference: item.invoiceReference, amount: item.amount, currency: item.currency, units: item.units, createdAt: new Date(now()) });
        }
        if (receipt.paid && !money.some(m => m.operationId === op.id && m.kind === 'invoice' && m.providerReference === receipt.currentInvoiceReference && m.amount === snapshot.unitAmount)) {
            if (subscription) {
                subscription.held = true;
                subscription.updatedAt = new Date(now());
            }
            return blocked('paid_invoice_missing_or_amount_mismatch', comparison, comparedTo, dimensions);
        }
        const previousSequence = subscription?.sequence ?? 0;
        if (!subscription) {
            subscription = { id: randomUUID(), organizationId: tenantId, operationId: op.id, providerId: receipt.subscriptionId, state: receipt.status, sequence: receipt.sequence, paid: receipt.paid, held: false, validUntil: new Date(receipt.periodEnd * 1000), createdAt: new Date(now()), updatedAt: new Date(now()) };
            s.billingSubscriptions.push(subscription);
        }
        else {
            subscription.state = receipt.status;
            subscription.sequence = receipt.sequence;
            subscription.paid = receipt.paid;
            subscription.validUntil = new Date(receipt.periodEnd * 1000);
            subscription.updatedAt = new Date(now());
        }
        const additions = money.slice(s.billingLedger.length);
        if (subscription.held && disagreementResolved)
            subscription.held = false;
        if (subscription.held && receipt.sequence > previousSequence && additions.some(m => m.kind === 'invoice' && m.providerReference === receipt.currentInvoiceReference) && receipt.status === 'active' && receipt.paid)
            subscription.held = false;
        // A newer read that does not dominate every disagreeing read since the effective one leaves the hold in place.
        if (unresolved.length > 0 && !disagreementResolved)
            subscription.held = true;
        const fullyRefunded = money.some(invoice => invoice.operationId === op.id && invoice.kind === 'invoice' && invoice.providerReference === receipt.currentInvoiceReference && invoice.amount > 0 && money.filter(m => m.kind === 'refund' && m.invoiceReference === invoice.providerReference).reduce((n, m) => n + m.amount, 0) >= invoice.amount);
        if (fullyRefunded)
            subscription.held = true;
        for (const item of additions)
            s.billingLedger.push({ ...item, subscriptionId: subscription.id });
        const after = entitlementOf(subscription, now());
        const decision = after.licensed && !before.licensed ? 'granted' : !after.licensed && before.licensed ? (after.held ? 'held' : 'revoked') : after.held && !before.held ? 'held' : 'unchanged';
        const reason = after.licensed ? 'paid_and_active'
            : after.state === 'canceled' ? 'subscription_canceled'
            : fullyRefunded ? 'invoice_fully_refunded'
            : after.held ? (unresolved.length > 0 ? 'provider_reads_disagree' : 'held_pending_reconciliation')
            : !after.paid || after.state !== 'active' ? 'payment_not_current'
            : 'provider_period_ended';
        const o = record({ comparison, comparedTo, decision, reason, effective: true, dimensions });
        return accept(receipt as unknown as Record<string, unknown>, 'provider_receipt_accepted', o);
    }

    /** Retry every unaccepted notification whose backoff has passed, e.g. after a process restart. */
    async function reconcileDue(limit = 25) {
        const due = await tx(async (s) => s.billingEvents
            .filter(e => e.state !== 'accepted' && retryableReasons.has(e.reason) && (e.nextAttemptAt === null || e.nextAttemptAt.getTime() <= now()))
            .sort((a, b) => (a.nextAttemptAt?.getTime() ?? 0) - (b.nextAttemptAt?.getTime() ?? 0))
            .slice(0, limit).map(e => e.id));
        const results: { eventId: string; status: number; body: Record<string, unknown> }[] = [];
        for (const eventId of due)
            results.push({ eventId, ...(await processEvent(eventId)) });
        return { processed: results.length, results };
    }

    return { processEvent, reconcileDue };
}
