import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Hono, Context } from 'hono';
import type { Repository, MemoryStore, BillingOperation } from '@gefi/db';
import type { AppEnv } from './index.js';
import { AccessError, currentPrincipal, authorizeRoute, type Principal } from './authorization.js';
import { canonical } from './contributions.js';
import { verifyBillingSignature } from './billing-signature.js';
const hash = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
const id = z.string().min(1).max(128), amount = z.number().int().min(0).max(2147483647);
const checkoutInput = z.object({ productId: z.string().uuid() }).strict();
const checkoutOutput = z.object({ sessionId: id, checkoutUrl: z.string().url().max(2048).refine(s => { const u = new URL(s); return u.origin === 'https://checkout.stripe.com' && !u.username && !u.password; }) }).strict();
const eventSchema = z.object({ id, type: z.enum(['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed', 'charge.refunded', 'payout.paid']), created: z.number().int().nonnegative(), livemode: z.boolean(), data: z.object({ object: z.object({ id, metadata: z.object({ gefi_operation_id: z.string().uuid() }).passthrough() }).passthrough() }).passthrough() }).passthrough();
export type VerifiedBillingEvent = z.infer<typeof eventSchema>;
const moneySchema = z.object({ kind: z.enum(['invoice', 'refund', 'usage', 'payout']), providerReference: id, invoiceReference: id.nullable(), amount, currency: z.string().regex(/^[A-Z]{3}$/), units: amount }).strict().refine(m => m.kind === 'refund' ? m.invoiceReference !== null : m.invoiceReference === null);
const receiptSchema = z.object({ accountId: id, operationKey: id, sessionId: id, subscriptionId: id, sequence: z.number().int().min(1).max(2147483647), currentInvoiceReference: id.nullable(), status: z.enum(['active', 'past_due', 'canceled', 'incomplete', 'unpaid']), paid: z.boolean(), periodEnd: z.number().int().min(0).max(2147483647), priceId: id, providerProductId: id, currency: z.string().regex(/^[A-Z]{3}$/), unitAmount: amount, quantity: z.literal(1), money: z.array(moneySchema).max(100) }).strict();
export type BillingReceipt = z.infer<typeof receiptSchema>;
/** Trusted private adapter: create once, reconcile uncertain creates, and fetch actual current provider receipts. */
export interface BillingProvider {
    createCheckout(snapshot: Record<string, unknown>, operationKey: string): Promise<z.infer<typeof checkoutOutput>>;
    reconcileCheckout(operationKey: string): Promise<z.infer<typeof checkoutOutput> | undefined>;
    /** Must supply actual provider observations and a durable monotonic revision; never just echo webhook fields. */
    observe(event: VerifiedBillingEvent): Promise<BillingReceipt>;
}
export type BillingOptions = {
    provider?: BillingProvider;
    webhookSecret?: string;
    accountId?: string;
    mode?: 'test' | 'live';
    now?: () => number;
    leaseMs?: number;
    fault?: (point: string) => void;
};
type Reply = {
    status: 200 | 201 | 202 | 400 | 403 | 409 | 503;
    body: Record<string, unknown>;
};
class BillingConflict extends Error {}
export function registerBillingRoutes(app: Hono<AppEnv>, repository: Repository, tenantId: string | null, options: BillingOptions = {}) {
    const now = options.now ?? Date.now, leaseMs = options.leaseMs ?? 30000;
    if (!Number.isFinite(leaseMs) || leaseMs < 100 || leaseMs > 60000)
        throw new Error('invalid_billing_lease');
    const available = () => !!options.provider && !!options.accountId && !!options.mode && (options.webhookSecret?.length ?? 0) >= 16;
    const tx = <T>(work: (state: MemoryStore) => Promise<T>) => repository.transaction(tenantId, work);
    const owned = <T>(c: Context<AppEnv>, work: (state: MemoryStore, actor: Principal) => Promise<T>) => tx(async (state) => {
        const prior = c.get('principal');
        if (!prior || !tenantId)
            throw new AccessError(403, 'billing_membership_required');
        const actor = currentPrincipal(state, prior.subject, tenantId);
        authorizeRoute(actor, c.req.method, c.req.path);
        return work(state, actor);
    });
    const audit = (s: MemoryStore, actorId: string, kind: string, subjectId: string, payload: Record<string, unknown> = {}) => s.auditEvents.push({ id: randomUUID(), organizationId: tenantId!, actorId, kind: `billing.${kind}`, subjectType: 'billing_operation', subjectId, payload, createdAt: new Date(now()) });
    const response = (op: BillingOperation): Reply => op.state === 'completed' ? { status: 200, body: { operationId: op.id, ...op.result } } : { status: 202, body: { operationId: op.id, state: op.state, recoverable: true } };
    const errorResponse = (c: Context<AppEnv>, error: unknown) => { if (error instanceof BillingConflict)
        return c.json({error:error.message},409); if (error instanceof AccessError)
        return c.json({ error: error.message }, error.status); if (error instanceof z.ZodError || error instanceof SyntaxError)
        return c.json({ error: 'invalid_billing_input' }, 400); throw error; };
    app.get('/v1/billing/products', async (c) => {
        try {
            return await owned(c, async (s) => c.json({ products: s.billingProducts.filter(p => p.active).map(p => ({ id: p.id, modelId: p.modelId, kind: p.kind, tier: p.tier, currency: p.currency, unitAmount: p.unitAmount })), checkoutAvailable: available() }));
        }
        catch (error) {
            return errorResponse(c, error);
        }
    });
    app.post('/v1/billing/checkout', async (c) => {
        try {
            const input = checkoutInput.parse(await c.req.json()), key = c.req.header('Idempotency-Key');
            if (!key || !/^[A-Za-z0-9:_-]{1,128}$/.test(key))
                return c.json({ error: 'idempotency_key_required' }, 400);
            if (!available())
                return c.json({ error: 'billing_provider_unavailable' }, 503);
            const admitted = await owned(c, async (s, actor) => {
                const previous = s.billingOperations.find(o => o.idempotencyKey === key);
                if (previous) {
                    if (previous.inputHash !== hash(input))
                        throw new BillingConflict('idempotency_conflict');
                    return previous;
                }
                const product = s.billingProducts.find(p => p.id === input.productId && p.active);
                if (!product)
                    throw new AccessError(403, 'owned_active_product_required');
                if (product.modelId && !s.models.some(m => m.id === product.modelId))
                    throw new AccessError(403, 'owned_model_required');
                const existing = s.billingOperations.find(o => (o.productId === product.id || o.snapshot.kind === product.kind && o.snapshot.modelId === product.modelId) && !s.billingSubscriptions.some(sub => sub.operationId === o.id && sub.state === 'canceled'));
                if (existing) {
                    throw new BillingConflict(existing.productId !== product.id ? 'plan_change_requires_reconciliation' : 'checkout_exists_use_original_key');
                }
                const snapshot = { productId: product.id, modelId: product.modelId, kind: product.kind, tier: product.tier, priceId: product.priceId, providerProductId: product.providerProductId, currency: product.currency, unitAmount: product.unitAmount, organizationId: tenantId, accountId: options.accountId, mode: options.mode, actorId: actor.userId };
                const op: BillingOperation = { id: randomUUID(), organizationId: tenantId!, productId: product.id, idempotencyKey: key, inputHash: hash(input), snapshot, state: 'pending', revision: 1, leaseToken: null, leaseUntil: null, sessionId: null, result: null, createdAt: new Date(now()), updatedAt: new Date(now()) };
                s.billingOperations.push(op);
                audit(s, actor.userId, 'checkout.intent', op.id, { inputHash: op.inputHash });
                return op;
            });
            if (admitted.state === 'completed') {
                const result = response(admitted);
                return c.json(result.body, result.status);
            }
            options.fault?.('after_checkout_intent');
            const claim = await owned(c, async (s, actor) => {
                const op = s.billingOperations.find(o => o.id === admitted.id)!;
                if (op.snapshot.accountId !== options.accountId || op.snapshot.mode !== options.mode)
                    throw new AccessError(503, 'provider_context_changed');
                if (op.state === 'completed' || op.state === 'inflight' && op.leaseUntil!.getTime() > now())
                    return { op };
                const reconcile = op.state !== 'pending';
                if (!reconcile && !s.billingProducts.some(p => p.id === op.productId && p.active))
                    throw new AccessError(503, 'product_disabled');
                const token = randomUUID();
                op.state = 'inflight';
                op.leaseToken = token;
                op.leaseUntil = new Date(now() + leaseMs);
                op.revision++;
                op.updatedAt = new Date(now());
                audit(s, actor.userId, 'checkout.claimed', op.id, { reconcile });
                return { op, token, reconcile };
            });
            if (!claim.token) {
                const result = response(claim.op);
                return c.json(result.body, result.status);
            }
            let output: unknown;
            try {
                output = claim.reconcile ? await options.provider!.reconcileCheckout(`billing:${admitted.id}`) : await options.provider!.createCheckout(claim.op.snapshot, `billing:${admitted.id}`);
            }
            catch {
                output = undefined;
            }
            options.fault?.('after_checkout_external');
            const parsed = checkoutOutput.safeParse(output);
            options.fault?.('before_checkout_complete');
            const result = await owned(c, async (s, actor) => {
                const op = s.billingOperations.find(o => o.id === admitted.id)!;
                if (op.leaseToken !== claim.token)
                    return { status: 409 as const, body: { error: 'checkout_lease_lost' } };
                op.leaseToken = null;
                op.leaseUntil = null;
                op.revision++;
                op.updatedAt = new Date(now());
                if (parsed.success) {
                    op.state = 'completed';
                    op.sessionId = parsed.data.sessionId;
                    op.result = parsed.data;
                    audit(s, actor.userId, 'checkout.created', op.id, { sessionId: op.sessionId });
                }
                else {
                    op.state = 'uncertain';
                    audit(s, actor.userId, 'checkout.uncertain', op.id);
                }
                return response(op);
            });
            return c.json(result.body, result.status);
        }
        catch (error) {
            return errorResponse(c, error);
        }
    });
    app.post('/v1/billing/webhook', async (c) => {
        try {
            if (!available() || !tenantId)
                return c.json({ error: 'billing_provider_unavailable' }, 503);
            const raw = await c.req.text();
            if (!verifyBillingSignature(raw, c.req.header('Stripe-Signature') ?? '', options.webhookSecret!, Math.floor(now() / 1000)))
                return c.json({ error: 'invalid_provider_signature' }, 403);
            const event = eventSchema.parse(JSON.parse(raw));
            if (event.livemode !== (options.mode === 'live'))
                return c.json({ error: 'provider_mode_mismatch' }, 403);
            const bodyHash = createHash('sha256').update(raw).digest('hex');
            const inbox = await tx(async (s) => {
                const prior = s.billingEvents.find(e => e.providerEventId === event.id);
                if (prior) {
                    if (prior.bodyHash !== bodyHash)
                        throw new AccessError(403, 'provider_event_rebinding');
                    return prior;
                }
                const op = s.billingOperations.find(o => o.id === event.data.object.metadata.gefi_operation_id);
                if (!op)
                    throw new AccessError(403, 'provider_operation_scope_required');
                const row = { id: randomUUID(), organizationId: tenantId, operationId: op.id, providerEventId: event.id, bodyHash, state: 'received', reason: 'provider_receipt_required', receipt: null, createdAt: new Date(now()), updatedAt: new Date(now()) };
                s.billingEvents.push(row);
                return row;
            });
            if (inbox.state === 'accepted')
                return c.json({ eventId: inbox.id, state: 'accepted', duplicate: true });
            let receipt: BillingReceipt;
            try {
                receipt = receiptSchema.parse(await options.provider!.observe(event));
            }
            catch {
                await tx(async (s) => { const row = s.billingEvents.find(e => e.id === inbox.id)!; if (row.state !== 'accepted') {
                    row.state = 'blocked';
                    row.reason = 'provider_receipt_unavailable';
                    row.updatedAt = new Date(now());
                } });
                return c.json({ eventId: inbox.id, error: 'provider_receipt_unavailable' }, 503);
            }
            const result = await tx(async (s) => {
                const row = s.billingEvents.find(e => e.id === inbox.id)!;
                if (row.state === 'accepted')
                    return { status: 200 as const, body: { eventId: row.id, state: 'accepted', duplicate: true } };
                const op = s.billingOperations.find(o => o.id === row.operationId)!, snapshot = op.snapshot;
                const blocked = (reason: string): Reply => { row.state = 'blocked'; row.reason = reason; row.updatedAt = new Date(now()); return { status: 503, body: { eventId: row.id, error: reason } }; };
                if (op.state !== 'completed' || !op.sessionId)
                    return blocked('checkout_not_reconciled');
                if (receipt.accountId !== options.accountId || receipt.accountId !== snapshot.accountId || receipt.operationKey !== `billing:${op.id}` || receipt.sessionId !== op.sessionId)
                    return blocked('provider_context_mismatch');
                let subscription = s.billingSubscriptions.find(sub => sub.operationId === op.id);
                if (receipt.priceId !== snapshot.priceId || receipt.providerProductId !== snapshot.providerProductId || receipt.currency !== snapshot.currency || receipt.unitAmount !== snapshot.unitAmount) {
                    if (subscription && subscription.providerId === receipt.subscriptionId && receipt.sequence >= subscription.sequence) {
                        subscription.held = true;
                        subscription.updatedAt = new Date(now());
                    }
                    return blocked('provider_price_mismatch');
                }
                if (subscription && subscription.providerId !== receipt.subscriptionId)
                    return blocked('provider_subscription_mismatch');
                if (receipt.periodEnd > Math.floor(now() / 1000) + 366 * 86400)
                    return blocked('unsupported_billing_period');
                if (subscription && receipt.sequence === subscription.sequence && (receipt.status !== subscription.state || receipt.paid !== subscription.paid || receipt.periodEnd * 1000 !== subscription.validUntil.getTime())) {
                    subscription.held = true;
                    subscription.updatedAt = new Date(now());
                    return blocked('provider_order_ambiguous');
                }
                if (subscription?.state === 'canceled' && receipt.sequence > subscription.sequence && receipt.status !== 'canceled')
                    return blocked('canceled_subscription_cannot_reopen');
                // Validate the entire prospective money ledger before changing entitlement state.
                const money = [...s.billingLedger];
                for (const item of receipt.money) {
                    if (item.currency !== snapshot.currency)
                        return blocked('receipt_currency_mismatch');
                    const prior = money.find(m => m.kind === item.kind && m.providerReference === item.providerReference);
                    if (prior) {
                        if (prior.operationId !== op.id || prior.amount !== item.amount || prior.currency !== item.currency || prior.invoiceReference !== item.invoiceReference || prior.units !== item.units)
                            return blocked('money_receipt_rebinding');
                        continue;
                    }
                    if (item.kind === 'refund') {
                        const invoice = money.find(m => m.operationId === op.id && m.kind === 'invoice' && m.providerReference === item.invoiceReference);
                        const refunded = money.filter(m => m.kind === 'refund' && m.invoiceReference === item.invoiceReference).reduce((n, r) => n + r.amount, 0);
                        if (!invoice || refunded + item.amount > invoice.amount)
                            return blocked('refund_requires_invoice_reconciliation');
                    }
                    money.push({ id: randomUUID(), organizationId: tenantId, operationId: op.id, subscriptionId: subscription?.id ?? '', kind: item.kind, providerReference: item.providerReference, invoiceReference: item.invoiceReference, amount: item.amount, currency: item.currency, units: item.units, createdAt: new Date(now()) });
                }
                if (receipt.paid && !money.some(m => m.operationId === op.id && m.kind === 'invoice' && m.providerReference === receipt.currentInvoiceReference && m.amount === snapshot.unitAmount)) {
                    if (subscription && receipt.sequence >= subscription.sequence) {
                        subscription.held = true;
                        subscription.updatedAt = new Date(now());
                    }
                    return blocked('paid_invoice_missing_or_amount_mismatch');
                }
                const previousSequence = subscription?.sequence ?? 0;
                if (!subscription) {
                    subscription = { id: randomUUID(), organizationId: tenantId, operationId: op.id, providerId: receipt.subscriptionId, state: receipt.status, sequence: receipt.sequence, paid: receipt.paid, held: false, validUntil: new Date(receipt.periodEnd * 1000), createdAt: new Date(now()), updatedAt: new Date(now()) };
                    s.billingSubscriptions.push(subscription);
                }
                else if (receipt.sequence > subscription.sequence) {
                    subscription.state = receipt.status;
                    subscription.sequence = receipt.sequence;
                    subscription.paid = receipt.paid;
                    subscription.validUntil = new Date(receipt.periodEnd * 1000);
                    subscription.updatedAt = new Date(now());
                }
                const additions = money.slice(s.billingLedger.length);
                if (subscription.held && receipt.sequence > previousSequence && additions.some(m => m.kind === 'invoice' && m.providerReference === receipt.currentInvoiceReference) && receipt.status === 'active' && receipt.paid)
                    subscription.held = false;
                if (money.some(invoice => invoice.operationId === op.id && invoice.kind === 'invoice' && invoice.providerReference === receipt.currentInvoiceReference && invoice.amount > 0 && money.filter(m => m.kind === 'refund' && m.invoiceReference === invoice.providerReference).reduce((n, m) => n + m.amount, 0) >= invoice.amount))
                    subscription.held = true;
                for (const item of additions)
                    s.billingLedger.push({ ...item, subscriptionId: subscription.id });
                row.state = 'accepted';
                row.reason = receipt.sequence < subscription.sequence ? 'older_state_ignored' : 'provider_receipt_accepted';
                row.receipt = receipt;
                row.updatedAt = new Date(now());
                audit(s, 'provider', 'event.accepted', op.id, { eventId: row.id, sequence: receipt.sequence });
                return { status: 200 as const, body: { eventId: row.id, state: 'accepted' } };
            });
            return c.json(result.body, result.status);
        }
        catch (error) {
            return errorResponse(c, error);
        }
    });
    app.get('/v1/entitlements', async (c) => {
        try {
            return await owned(c, async (s) => c.json({ licenses: s.billingSubscriptions.filter(sub => sub.state === 'active' && sub.paid && !sub.held && sub.validUntil.getTime() > now()).map(sub => { const op = s.billingOperations.find(o => o.id === sub.operationId)!; return { id: sub.id, productId: op.productId, modelId: op.snapshot.modelId, kind: op.snapshot.kind, tier: op.snapshot.tier, providerRevision: sub.sequence }; }) }));
        }
        catch (error) {
            return errorResponse(c, error);
        }
    });
    app.get('/v1/billing/summary', async (c) => {
        try {
            return await owned(c, async (s) => {
                const currencies = [...new Set(s.billingLedger.map(m => m.currency))];
                return c.json({ currencies: currencies.map(currency => { const rows = s.billingLedger.filter(m => m.currency === currency), sum = (kind: string) => rows.filter(m => m.kind === kind).reduce((n, r) => n + r.amount, 0); return { currency, invoiced: sum('invoice'), refunded: sum('refund'), netCollected: sum('invoice') - sum('refund'), payouts: sum('payout'), usageUnits: rows.filter(m => m.kind === 'usage').reduce((n, r) => n + r.units, 0) }; }), subscriptions: s.billingSubscriptions, operations: s.billingOperations.map(o => ({ id: o.id, state: o.state, productId: o.productId, idempotencyKey:o.idempotencyKey })), receipts: s.billingLedger });
            });
        }
        catch (error) {
            return errorResponse(c, error);
        }
    });
}
