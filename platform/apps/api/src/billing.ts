import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Hono, Context } from 'hono';
import { appendAuditEvent } from '@gefi/audit-events';
import type { Repository, MemoryStore, BillingOperation } from '@gefi/db';
import type { AppEnv } from './index.js';
import { AccessError, currentPrincipal, authorizeRoute, type Principal } from './authorization.js';
import { canonical } from './contributions.js';
import { verifyBillingSignature } from './billing-signature.js';
import { createBillingReconciler, entitlementOf, type ObservationRequest, type ProviderObservation } from './billing-reconcile.js';
export type { BillingReceipt, ObservationRequest, ProviderObservation } from './billing-reconcile.js';
const hash = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
const id = z.string().min(1).max(128);
const checkoutInput = z.object({ productId: z.string().uuid() }).strict();
const checkoutOutput = z.object({ sessionId: id, checkoutUrl: z.string().url().max(2048).refine(s => { const u = new URL(s); return u.origin === 'https://checkout.stripe.com' && !u.username && !u.password; }) }).strict();
const eventSchema = z.object({ id, type: z.enum(['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed', 'charge.refunded', 'payout.paid']), created: z.number().int().nonnegative(), livemode: z.boolean(), data: z.object({ object: z.object({ id, metadata: z.object({ gefi_operation_id: z.string().uuid() }).passthrough() }).passthrough() }).passthrough() }).passthrough();
export type VerifiedBillingEvent = z.infer<typeof eventSchema>;
/** Trusted private adapter: create once, reconcile uncertain creates, and fetch actual current provider receipts. */
export interface BillingProvider {
    createCheckout(snapshot: Record<string, unknown>, operationKey: string): Promise<z.infer<typeof checkoutOutput>>;
    reconcileCheckout(operationKey: string): Promise<z.infer<typeof checkoutOutput> | undefined>;
    /**
     * Read the provider's current objects for the operation independently of the notification body.
     * Return the complete subscription state (every invoice and refund), never webhook fields. The server
     * assigns the durable revision; `providerRevision` is optional extra evidence when the provider has one.
     */
    observe(request: ObservationRequest): Promise<ProviderObservation>;
}
export type BillingOptions = {
    provider?: BillingProvider;
    webhookSecret?: string;
    accountId?: string;
    mode?: 'test' | 'live';
    now?: () => number;
    leaseMs?: number;
    fault?: (point: string) => void;
    /**
     * Retry due notifications on a timer (#71): every `reconcileEveryMs` the process runs the same sweep as
     * `POST /v1/billing/reconcile`, one sweep at a time. Unset, retries happen only through that route.
     */
    reconcileEveryMs?: number;
    /** Observes each scheduled sweep's result or error (for logs and tests). */
    onReconcile?: (outcome: { processed: number; results: unknown[] } | { error: string }) => void;
    /** Stops the scheduled sweep when aborted. */
    signal?: AbortSignal;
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
    const reconciler = createBillingReconciler(repository, tenantId ?? '', { observe: request => options.provider!.observe(request), accountId: options.accountId ?? '', mode: options.mode ?? 'test', now, leaseMs, fault: options.fault });
    if (options.reconcileEveryMs !== undefined) {
        if (!Number.isInteger(options.reconcileEveryMs) || options.reconcileEveryMs < 250 || options.reconcileEveryMs > 3_600_000)
            throw new Error('invalid_billing_reconcile_interval');
        if (!available() || !tenantId)
            throw new Error('billing_reconcile_requires_provider');
        let running = false;
        const timer = setInterval(() => {
            if (running)
                return;
            running = true;
            reconciler.reconcileDue().then(result => options.onReconcile?.(result), error => options.onReconcile?.({ error: error instanceof Error ? error.message : 'billing_reconcile_failed' }))
                .finally(() => { running = false; });
        }, options.reconcileEveryMs);
        timer.unref?.();
        options.signal?.addEventListener('abort', () => clearInterval(timer), { once: true });
    }
    const owned = <T>(c: Context<AppEnv>, work: (state: MemoryStore, actor: Principal) => Promise<T>) => tx(async (state) => {
        const prior = c.get('principal');
        if (!prior || !tenantId)
            throw new AccessError(403, 'billing_membership_required');
        const actor = currentPrincipal(state, prior.subject, tenantId);
        authorizeRoute(actor, c.req.method, c.req.path);
        return work(state, actor);
    });
    const audit = (s: MemoryStore, actorId: string, kind: string, subjectId: string, payload: Record<string, unknown> = {}) => appendAuditEvent(s, { organizationId: tenantId!, actorId, kind: `billing.${kind}`, subjectType: 'billing_operation', subjectId, payload, createdAt: new Date(now()) });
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
                // Durable before any provider read: a crash from here on leaves a row the retry sweep will pick up.
                const row = { id: randomUUID(), organizationId: tenantId, operationId: op.id, providerEventId: event.id, bodyHash, state: 'received', reason: 'provider_receipt_required', receipt: null, attempts: 0, nextAttemptAt: new Date(now() + leaseMs), createdAt: new Date(now()), updatedAt: new Date(now()) };
                s.billingEvents.push(row);
                return row;
            });
            // A verified notification is only a wake-up signal: it triggers an independent provider read.
            const result = await reconciler.processEvent(inbox.id, event.type);
            return c.json(result.body, result.status);
        }
        catch (error) {
            return errorResponse(c, error);
        }
    });
    app.post('/v1/billing/reconcile', async (c) => {
        try {
            if (!available())
                return c.json({ error: 'billing_provider_unavailable' }, 503);
            await owned(c, async () => undefined);
            return c.json(await reconciler.reconcileDue());
        }
        catch (error) {
            return errorResponse(c, error);
        }
    });
    app.get('/v1/billing/operations/:operationId/receipts', async (c) => {
        try {
            const operationId = z.string().uuid().parse(c.req.param('operationId'));
            return await owned(c, async (s) => {
                const op = s.billingOperations.find(o => o.id === operationId);
                if (!op)
                    throw new AccessError(404, 'billing_operation_not_found');
                const subscription = s.billingSubscriptions.find(sub => sub.operationId === op.id);
                const money = s.billingLedger.filter(m => m.operationId === op.id);
                const currencies = [...new Set(money.map(m => m.currency))].sort().map(currency => {
                    const rows = money.filter(m => m.currency === currency), sum = (kind: string) => rows.filter(m => m.kind === kind).reduce((n, r) => n + r.amount, 0);
                    return { currency, invoiced: sum('invoice'), refunded: sum('refund'), netCollected: sum('invoice') - sum('refund'), payouts: sum('payout'), usageUnits: rows.filter(m => m.kind === 'usage').reduce((n, r) => n + r.units, 0) };
                });
                const observations = s.billingObservations.filter(o => o.operationId === op.id).sort((a, b) => a.revision - b.revision);
                const events = new Map(s.billingEvents.filter(e => e.operationId === op.id).map(e => [e.id, e]));
                return c.json({
                    operationId: op.id, productId: op.productId, accountId: op.snapshot.accountId, mode: op.snapshot.mode,
                    entitlement: entitlementOf(subscription, now()),
                    money: currencies,
                    ledger: money.map(m => ({ kind: m.kind, providerReference: m.providerReference, invoiceReference: m.invoiceReference, amount: m.amount, currency: m.currency, units: m.units })),
                    receipts: observations.map(o => ({ observationId: o.id, revision: o.revision, providerEventId: events.get(o.eventId)?.providerEventId ?? null, eventState: events.get(o.eventId)?.state ?? null,
                        accountId: o.accountId, mode: o.mode, sessionId: o.sessionId, subscriptionId: o.subscriptionId, objects: o.objects, observedAt: o.observedAt,
                        comparedTo: o.comparedTo, comparison: o.comparison, dimensions: (o.evidence as { dimensions?: unknown }).dimensions ?? null,
                        decision: o.decision, reason: o.reason, effective: o.effective, entitlement: o.entitlement })),
                    pending: [...events.values()].filter(e => e.state !== 'accepted').map(e => ({ providerEventId: e.providerEventId, state: e.state, reason: e.reason, attempts: e.attempts, nextAttemptAt: e.nextAttemptAt })),
                });
            });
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
