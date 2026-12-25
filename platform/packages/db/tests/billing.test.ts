import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID, createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { postgresRepository } from '../src/repository';
import { createApp } from '../../../apps/api/src/index';
import type { ApiSecurity } from '../../../apps/api/src/authorization';
import type { BillingProvider, BillingOptions, BillingReceipt, ObservationRequest, VerifiedBillingEvent } from '../../../apps/api/src/billing';
import { createStripeCheckoutAdapter } from '../../../apps/api/src/stripe-checkout.js';
import { verifyBillingSignature } from '../../../apps/api/src/billing-signature';
const url = process.env.TEST_BILLING_DATABASE_URL, restore = process.env.RESTORE_BILLING_DATABASE_URL;
const org = randomUUID(), other = randomUUID(), adminId = randomUUID(), viewerId = randomUUID();
const secret = 'fixture-only-webhook-secret-not-live';
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>;
const security: ApiSecurity = { mode: 'authenticated', identityEnvironment: 'dev', audience: 'billing-fixture', verifyIdentity: async (request) => { const viewer = request.headers.get('authorization')?.endsWith('viewer'), now = Math.floor(Date.now() / 1000); return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: `github|${viewer ? 202 : 201}`, aud: 'billing-fixture', iat: now - 1, exp: now + 120 } }; } };
class ProviderFixture implements BillingProvider {
    sessions = new Map<string, {
        sessionId: string;
        checkoutUrl: string;
    }>();
    snapshots = new Map<string, Record<string, unknown>>();
    receipts = new Map<string, BillingReceipt>();
    calls = new Map<string, number>();
    unknown = false;
    loseAck = false;
    onCreate?: () => Promise<void>;
    async createCheckout(snapshot: Record<string, unknown>, key: string) { this.calls.set(key, (this.calls.get(key) ?? 0) + 1); this.snapshots.set(key, snapshot); const result = { sessionId: `cs_${key.split(':')[1]}`, checkoutUrl: `https://checkout.stripe.com/c/pay/${key.split(':')[1]}` }; this.sessions.set(key, result); await this.onCreate?.(); if (this.loseAck)
        throw new Error('created checkout, acknowledgement lost'); return result; }
    async reconcileCheckout(key: string) { return this.unknown ? undefined : this.sessions.get(key); }
    observed: ObservationRequest[] = [];
    /** Fixture receipts keep the adapter-attested `sequence`; it reaches the server only as `providerRevision` evidence. */
    async observe(request: ObservationRequest) { this.observed.push(request); const receipt = this.receipts.get(request.eventId); if (!receipt)
        throw new Error('provider unavailable'); const { sequence, ...read } = structuredClone(receipt); return { ...read, providerRevision: sequence }; }
}
async function fixture() {
    const model = randomUUID(), product = randomUUID();
    await db `insert into models(id,organization_id,name,version) values(${model},${org},'Billing fixture',1)`;
    await db `insert into billing_products(id,organization_id,model_id,kind,tier,price_id,provider_product_id,currency,unit_amount,active) values(${product},${org},${model},'model','model-pro','price_pro','prod_model','USD',2900,true)`;
    const provider = new ProviderFixture();
    let clock = Date.now();
    const options = (): BillingOptions => ({ provider, webhookSecret: secret, accountId: 'acct_fixture', mode: 'test', now: () => clock });
    const instance = (r = repo, extra: BillingOptions = {}) => createApp(r, org, security, undefined, undefined, { ...options(), ...extra });
    return { model, product, provider, instance, clock: () => clock, advance: (ms: number) => { clock += ms; } };
}
const request = (instance: ReturnType<typeof createApp>, path: string, method = 'GET', body?: unknown, key = 'fixture', viewer = false) => instance.request('/v1' + path, { method, headers: { authorization: `Bearer gho_${viewer ? 'viewer' : 'admin'}`, 'content-type': 'application/json', 'Idempotency-Key': key }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function checkout(f: Awaited<ReturnType<typeof fixture>>, key = `checkout:${f.product}`) {
    const response = await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, key);
    expect(response.status).toBe(200);
    return response.json();
}
function receipt(f: Awaited<ReturnType<typeof fixture>>, operationId: string): BillingReceipt {
    const key = `billing:${operationId}`, snapshot = f.provider.snapshots.get(key)!;
    return { accountId: 'acct_fixture', mode: 'test', operationKey: key, sessionId: f.provider.sessions.get(key)!.sessionId, subscriptionId: `sub_${operationId}`, sequence: 1, status: 'active', paid: true, periodEnd: Math.floor(f.clock() / 1000) + 86400, currentInvoiceReference: `in_${operationId}`, priceId: String(snapshot.priceId), providerProductId: String(snapshot.providerProductId), currency: 'USD', unitAmount: 2900, quantity: 1, money: [{ kind: 'invoice', providerReference: `in_${operationId}`, invoiceReference: null, amount: 2900, currency: 'USD', units: 0 }] };
}
function eventBody(f: Awaited<ReturnType<typeof fixture>>, eventId: string, operationId: string) { return JSON.stringify({ id: eventId, type: 'customer.subscription.updated', created: Math.floor(f.clock() / 1000), livemode: false, data: { object: { id: `sub_${operationId}`, metadata: { gefi_operation_id: operationId } } } }); }
function signed(instance: ReturnType<typeof createApp>, body: string, time: number, signature?: string) { const header = signature ?? `t=${time},v1=${createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')}`; return instance.request('/v1/billing/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'Stripe-Signature': header }, body }); }
function send(f: Awaited<ReturnType<typeof fixture>>, operationId: string, value: BillingReceipt, eventId = `evt_${randomUUID()}`) { f.provider.receipts.set(eventId, value); return signed(f.instance(), eventBody(f, eventId, operationId), Math.floor(f.clock() / 1000)); }
async function licenses(f: Awaited<ReturnType<typeof fixture>>) { return (await (await request(f.instance(), '/entitlements')).json()).licenses.filter((license: {
    productId: string;
}) => license.productId === f.product); }
describe.skipIf(!url || !!restore)('durable billing and entitlement reconciliation', () => {
    beforeAll(async () => {
        if (!new URL(url!).pathname.endsWith('_test'))
            throw new Error('dedicated *_test database required');
        db = postgres(url!);
        repo = postgresRepository(url!);
        await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
        await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
        await db `insert into organizations(id,name,slug) values(${org},'Billing fixtures','billing-fixtures'),(${other},'Other billing fixtures','other-billing-fixtures')`;
        for (const [user, email, subject, role] of [[adminId, 'admin@example.test', 'github|201', 'admin'], [viewerId, 'viewer@example.test', 'github|202', 'viewer']]) {
            await db `insert into users(id,email,display_name,identity_subject) values(${user},${email},'Fixture user',${subject})`;
            await db `insert into memberships(organization_id,user_id,role) values(${org},${user},${role})`;
        }
    });
    afterAll(async () => { await repo?.close(); await db?.end(); });
    it('interoperates with the existing Cloudflare Stripe signature primitive', async () => {
        const path = fileURLToPath(new URL('../../../../infrastructure/cloudflare/packages/billing/src/stripe.ts', import.meta.url));
        const legacy = await import(/* @vite-ignore */ path);
        const payload = '{"fixture":true}', now = Math.floor(Date.now() / 1000), header = await legacy.signStripePayload(payload, secret, now);
        expect(verifyBillingSignature(payload, header, secret, now)).toBe(true);
        expect(await legacy.verifyStripeSignature({ payload, header, secret, nowSec: now })).toBe(true);
        expect(verifyBillingSignature(payload + ' ', header, secret, now)).toBe(false);
        expect(verifyBillingSignature(payload, header, secret, now + 301)).toBe(false);
    });
    it('selects only server-owned mappings and rejects price, tier, amount and unrelated product substitution', async () => {
        const f = await fixture();
        for (const extra of [{ priceId: 'price_cheap' }, { tier: 'enterprise' }, { unitAmount: 1 }, { modelId: randomUUID() }])
            expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product, ...extra })).status).toBe(400);
        expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: randomUUID() })).status).toBe(403);
        expect(f.provider.calls.size).toBe(0);
        const catalog = await (await request(f.instance(), '/billing/products')).json();
        const selected = catalog.products.find((p: {
            id: string;
        }) => p.id === f.product);
        expect(selected.unitAmount).toBe(2900);
        expect(selected.priceId).toBeUndefined();
        const op = await checkout(f);
        expect(f.provider.snapshots.get(`billing:${op.operationId}`)?.priceId).toBe('price_pro');
        expect((await request(f.instance(),'/billing/checkout','POST',{productId:f.product},'new-key-same-product')).status).toBe(409);
        expect((await request(f.instance(),'/billing/checkout','POST',{productId:randomUUID()},`checkout:${f.product}`)).status).toBe(409);
        expect(await licenses(f)).toEqual([]);
    });
    it('creates once across two repositories and returns the original checkout on retry', async () => {
        const f = await fixture(), second = postgresRepository(url!);
        try {
            const responses = await Promise.all([request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, 'concurrent'), request(f.instance(second), '/billing/checkout', 'POST', { productId: f.product }, 'concurrent')]);
            expect(responses.every(r => [200, 202].includes(r.status))).toBe(true);
            const op = await checkout(f, 'concurrent'), repeat = await checkout(f, 'concurrent');
            expect(repeat).toEqual(op);
            expect([...f.provider.calls.values()]).toEqual([1]);
            expect((await db `select id from billing_operations where product_id=${f.product}`).length).toBe(1);
        }
        finally {
            await second.close();
        }
    });
    it('reconciles a lost checkout acknowledgement without creating another session', async () => {
        const f = await fixture();
        f.provider.loseAck = true;
        f.provider.unknown = true;
        const first = await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, 'lost-ack');
        expect(first.status).toBe(202);
        await repo.close();
        repo = postgresRepository(url!);
        expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, 'lost-ack')).status).toBe(202);
        expect([...f.provider.calls.values()]).toEqual([1]);
        f.provider.unknown = false;
        expect((await checkout(f, 'lost-ack')).sessionId).toBeTruthy();
        expect([...f.provider.calls.values()]).toEqual([1]);
    });
    for (const point of ['after_checkout_intent', 'after_checkout_external', 'before_checkout_complete'])
        it(`recovers worker loss at ${point} with the original provider key`, async () => {
            const f = await fixture();
            let lost = false;
            const instance = f.instance(repo, { fault: p => { if (p === point && !lost) {
                    lost = true;
                    throw new Error('injected checkout worker loss');
                } } });
            expect((await request(instance, '/billing/checkout', 'POST', { productId: f.product }, point)).status).toBe(500);
            await repo.close();
            repo = postgresRepository(url!);
            f.advance(60001);
            expect((await checkout(f, point)).sessionId).toBeTruthy();
            expect([...f.provider.calls.values()]).toEqual([1]);
        });
    it('reconciles a lost Stripe HTTP acknowledgement through the canonical PostgreSQL operation', async () => {
        const f = await fixture();
        // Deterministic HTTP-shaped Stripe test-mode fixture: one session exists provider-side once POST is accepted.
        const price = { id: 'price_pro', product: 'prod_model', currency: 'usd', unit_amount: 2900, livemode: false,
            type: 'recurring', billing_scheme: 'per_unit', active: true };
        let external: Record<string, unknown> | undefined;
        const calls: { process: string; method: string; path: string; account: string | null; version: string | null; idempotencyKey: string | null; query: Record<string, string>; body: Record<string, string> | null }[] = [];
        const http = (apiProcess: string): typeof fetch => async (input, options) => {
            const url = new URL(String(input)), headers = new Headers(options?.headers);
            const body = options?.body instanceof URLSearchParams ? Object.fromEntries(options.body) : null;
            calls.push({ process: apiProcess, method: options?.method ?? 'GET', path: url.pathname, account: headers.get('Stripe-Account'), version: headers.get('Stripe-Version'),
                idempotencyKey: headers.get('Idempotency-Key'), query: Object.fromEntries(url.searchParams), body });
            expect(url.origin).toBe('https://api.stripe.com');
            expect(headers.get('Authorization')).toBe('Bearer sk_test_fixture');
            if (url.pathname === '/v1/prices/price_pro') return Response.json(price);
            if (options?.method === 'POST') {
                const operationId = body!['metadata[gefi_operation_id]'];
                external = { id: 'cs_test_durable', customer: body!.customer, livemode: false, mode: 'subscription',
                    url: 'https://checkout.stripe.com/c/pay/cs_test_durable', client_reference_id: body!.client_reference_id,
                    metadata: { gefi_operation_id: operationId, gefi_organization_id: body!['metadata[gefi_organization_id]'] } };
                throw new Error('fixture: acknowledgement lost after provider accepted the session');
            }
            if (url.pathname === '/v1/checkout/sessions')
                return Response.json({ has_more: false, data: external ? [{ ...external, id: 'cs_test_foreign', customer: 'cus_other_tenant' }, external] : [] });
            expect(url.pathname).toBe('/v1/checkout/sessions/cs_test_durable/line_items');
            return Response.json({ has_more: false, data: [{ quantity: 1, price }] });
        };
        // Each simulated API process has its own adapter and its own PostgreSQL pool; only the database is shared.
        const over = (repository: typeof repo, apiProcess: string) => {
            const checkout = createStripeCheckoutAdapter({
                testKey: 'sk_test_fixture', successUrl: 'https://example.test/done', cancelUrl: 'https://example.test/cancel', fetch: http(apiProcess),
                resolveBinding: key => repository.transaction(org, async state => {
                    const op = state.billingOperations.find(row => key === `billing:${row.id}`);
                    if (!op || op.snapshot.mode !== 'test') return;
                    return { operationId: op.id, organizationId: op.organizationId, customerId: 'cus_tenant',
                        accountId: String(op.snapshot.accountId), priceId: String(op.snapshot.priceId),
                        providerProductId: String(op.snapshot.providerProductId), currency: String(op.snapshot.currency),
                        unitAmount: Number(op.snapshot.unitAmount), createdAt: Math.floor(op.createdAt.getTime() / 1000) };
                }),
            });
            return f.instance(repository, { provider: { ...checkout, observe: event => f.provider.observe(event) } });
        };
        const key = 'stripe-lost-fixture';
        const firstRepository = postgresRepository(url!);
        let pending: { operationId: string; state: string };
        try {
            // The client cannot choose a price: the request carries only the product id.
            const first = await request(over(firstRepository, 'api-1'), '/billing/checkout', 'POST', { productId: f.product }, key);
            expect(first.status).toBe(202);
            pending = await first.json();
            expect(pending.state).toBe('uncertain');
        } finally {
            await firstRepository.close();
        }
        const secondRepository = postgresRepository(url!);
        try {
            const second = await request(over(secondRepository, 'api-2'), '/billing/checkout', 'POST', { productId: f.product }, key);
            expect(second.status).toBe(200);
            expect(await second.json()).toEqual({ operationId: pending.operationId, sessionId: 'cs_test_durable', checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_durable' });
        } finally {
            await secondRepository.close();
        }
        const operationKey = `billing:${pending.operationId}`;
        const [row] = await db `select state, session_id, idempotency_key, snapshot from billing_operations where id=${pending.operationId}`;
        expect(row).toMatchObject({ state: 'completed', session_id: 'cs_test_durable', idempotency_key: key });
        expect(row.snapshot).toMatchObject({ productId: f.product, priceId: 'price_pro', providerProductId: 'prod_model', currency: 'USD', unitAmount: 2900, accountId: 'acct_fixture', mode: 'test', organizationId: org });
        const posts = calls.filter(c => c.method === 'POST');
        expect(posts).toHaveLength(1);
        expect(posts[0]).toMatchObject({ process: 'api-1', path: '/v1/checkout/sessions', account: 'acct_fixture', idempotencyKey: operationKey });
        expect(posts[0].body).toEqual({
            mode: 'subscription', customer: 'cus_tenant', client_reference_id: operationKey,
            'line_items[0][price]': 'price_pro', 'line_items[0][quantity]': '1',
            'metadata[gefi_operation_id]': pending.operationId, 'metadata[gefi_organization_id]': org,
            'subscription_data[metadata][gefi_operation_id]': pending.operationId, 'subscription_data[metadata][gefi_organization_id]': org,
            allow_promotion_codes: 'false', success_url: 'https://example.test/done', cancel_url: 'https://example.test/cancel',
        });
        expect(calls.map(c => `${c.process} ${c.method} ${c.path}`)).toEqual([
            'api-1 GET /v1/prices/price_pro',
            'api-1 POST /v1/checkout/sessions',
            'api-2 GET /v1/checkout/sessions',
            'api-2 GET /v1/checkout/sessions/cs_test_durable/line_items',
        ]);
        expect(calls[2].query).toMatchObject({ customer: 'cus_tenant', limit: '25' });
        expect(calls.every(c => c.account === 'acct_fixture' && c.version === '2026-09-30.endive')).toBe(true);
        if (process.env.BILLING_EVIDENCE_LOG) writeFileSync(process.env.BILLING_EVIDENCE_LOG, JSON.stringify({ operationId: pending.operationId, operation: row, calls }, null, 1));
        expect(await licenses(f)).toEqual([]);
    });
    it('traces a verified notification through the Stripe adapter read, a provider outage and the scheduled retry', async () => {
        const f = await fixture();
        // HTTP-shaped Stripe test-mode fixture (not the provider): GET-only reads of one subscription's current objects.
        const world = { down: false, session: undefined as Record<string, unknown> | undefined, subscription: undefined as Record<string, unknown> | undefined,
            invoices: [] as Record<string, unknown>[], payments: [] as Record<string, unknown>[], refunds: [] as Record<string, unknown>[] };
        const price = { id: 'price_pro', product: 'prod_model', currency: 'usd', unit_amount: 2900, livemode: false, type: 'recurring', billing_scheme: 'per_unit', active: true };
        const calls: string[] = [];
        const http: typeof fetch = async (input, options) => {
            const url = new URL(String(input)), method = options?.method ?? 'GET', headers = new Headers(options?.headers);
            calls.push(`${method} ${url.pathname}${url.search}`);
            expect(headers.get('Authorization')).toBe('Bearer sk_test_fixture');
            expect(headers.get('Stripe-Account')).toBe('acct_fixture');
            if (url.pathname === '/v1/prices/price_pro') return Response.json(price);
            if (method === 'POST') {
                const body = Object.fromEntries(options!.body as URLSearchParams);
                world.session = { id: 'cs_test_trace', customer: body.customer, livemode: false, mode: 'subscription', url: 'https://checkout.stripe.com/c/pay/cs_test_trace',
                    client_reference_id: body.client_reference_id, subscription: null,
                    metadata: { gefi_operation_id: body['metadata[gefi_operation_id]'], gefi_organization_id: body['metadata[gefi_organization_id]'] } };
                return Response.json(world.session);
            }
            if (url.pathname === '/v1/checkout/sessions/cs_test_trace/line_items') return Response.json({ has_more: false, data: [{ quantity: 1, price }] });
            if (world.down) return new Response('{"error":{"type":"api_error"}}', { status: 503 });
            if (url.pathname === '/v1/checkout/sessions/cs_test_trace') return Response.json(world.session);
            if (url.pathname === '/v1/subscriptions/sub_test_trace') return Response.json(world.subscription);
            if (url.pathname === '/v1/invoices') return Response.json({ has_more: false, data: world.invoices.filter(() => url.searchParams.get('subscription') === 'sub_test_trace') });
            if (url.pathname === '/v1/invoice_payments') return Response.json({ has_more: false, data: world.payments.filter(p => p.invoice === url.searchParams.get('invoice')) });
            if (url.pathname === '/v1/refunds') return Response.json({ has_more: false, data: world.refunds.filter(r => r.payment_intent === url.searchParams.get('payment_intent')) });
            return new Response('{}', { status: 404 });
        };
        const adapter = createStripeCheckoutAdapter({ testKey: 'sk_test_fixture', successUrl: 'https://example.test/done', cancelUrl: 'https://example.test/cancel', fetch: http,
            resolveBinding: key => repo.transaction(org, async state => {
                const op = state.billingOperations.find(row => key === `billing:${row.id}`);
                if (!op || op.snapshot.mode !== 'test') return;
                return { operationId: op.id, organizationId: op.organizationId, customerId: 'cus_tenant', accountId: String(op.snapshot.accountId),
                    priceId: String(op.snapshot.priceId), providerProductId: String(op.snapshot.providerProductId), currency: String(op.snapshot.currency),
                    unitAmount: Number(op.snapshot.unitAmount), createdAt: Math.floor(op.createdAt.getTime() / 1000) };
            }) });
        const api = f.instance(repo, { provider: adapter });
        const started = await request(api, '/billing/checkout', 'POST', { productId: f.product }, 'stripe-trace');
        expect(started.status).toBe(200);
        const { operationId } = await started.json();
        // Provider-side state after the customer pays: subscription, one paid invoice and its payment.
        const periodEnd = Math.floor(f.clock() / 1000) + 30 * 86400;
        world.session = { ...world.session, subscription: 'sub_test_trace' };
        world.subscription = { id: 'sub_test_trace', customer: 'cus_tenant', livemode: false, status: 'active', latest_invoice: 'in_test_trace_1',
            metadata: { gefi_operation_id: operationId, gefi_organization_id: org },
            items: { has_more: false, data: [{ quantity: 1, current_period_end: periodEnd, price }] } };
        world.invoices = [{ id: 'in_test_trace_1', customer: 'cus_tenant', livemode: false, created: periodEnd - 30 * 86400, status: 'paid', amount_paid: 2900, currency: 'usd' }];
        world.payments = [{ id: 'inpay_test_trace_1', invoice: 'in_test_trace_1', status: 'paid', payment: { type: 'payment_intent', payment_intent: 'pi_test_trace_1' } }];
        // 1. A verified notification arrives while the provider read fails: nothing is granted, the event waits for retry.
        world.down = true;
        const paidBody = JSON.stringify({ id: 'evt_test_trace_paid', type: 'invoice.paid', created: Math.floor(f.clock() / 1000), livemode: false,
            data: { object: { id: 'in_test_trace_1', amount_paid: 999999, metadata: { gefi_operation_id: operationId } } } });
        const first = await signed(api, paidBody, Math.floor(f.clock() / 1000));
        expect(first.status).toBe(503);
        expect(await first.json()).toMatchObject({ error: 'provider_receipt_unavailable' });
        expect(await licenses(f)).toEqual([]);
        const [waiting] = await db `select state, reason, attempts from billing_events where provider_event_id='evt_test_trace_paid'`;
        expect(waiting).toMatchObject({ reason: 'provider_receipt_unavailable', attempts: 1 });
        // 2. The provider recovers; the scheduled sweep (no route call) retries after the backoff and reads again.
        world.down = false;
        const stop = new AbortController(), swept: unknown[] = [];
        createApp(repo, org, security, undefined, undefined, { provider: adapter, webhookSecret: secret, accountId: 'acct_fixture', mode: 'test', now: f.clock,
            reconcileEveryMs: 250, signal: stop.signal, onReconcile: outcome => swept.push(outcome) });
        try {
            await new Promise(resolve => setTimeout(resolve, 600));
            expect((await db `select state from billing_events where provider_event_id='evt_test_trace_paid'`)[0].state).not.toBe('accepted');
            f.advance(30_001);
            for (let i = 0; i < 40 && !swept.some(o => (o as { processed?: number }).processed); i++) await new Promise(resolve => setTimeout(resolve, 100));
        } finally {
            stop.abort();
        }
        expect(swept.find(o => (o as { processed?: number }).processed)).toMatchObject({ processed: 1, results: [{ status: 200 }] });
        const [accepted] = await db `select state, attempts from billing_events where provider_event_id='evt_test_trace_paid'`;
        expect(accepted).toMatchObject({ state: 'accepted', attempts: 2 });
        expect(await licenses(f)).toHaveLength(1);
        // 3. A refund reaches the subscription through the invoice's payment; the next notification's read holds the license.
        world.refunds = [{ id: 're_test_trace_1', amount: 2900, currency: 'usd', status: 'succeeded', payment_intent: 'pi_test_trace_1' }];
        const refundBody = JSON.stringify({ id: 'evt_test_trace_refund', type: 'charge.refunded', created: Math.floor(f.clock() / 1000), livemode: false,
            data: { object: { id: 'ch_test_trace_1', metadata: { gefi_operation_id: operationId } } } });
        expect((await signed(api, refundBody, Math.floor(f.clock() / 1000))).status).toBe(200);
        const trail = await (await request(api, `/billing/operations/${operationId}/receipts`)).json();
        expect(trail.receipts.map((r: { revision: number; decision: string; reason: string }) => [r.revision, r.decision, r.reason]))
            .toEqual([[1, 'granted', expect.any(String)], [2, 'held', 'invoice_fully_refunded']]);
        expect([...trail.ledger].sort((x: { kind: string }, y: { kind: string }) => x.kind.localeCompare(y.kind))).toEqual([
            { kind: 'invoice', providerReference: 'in_test_trace_1', invoiceReference: null, amount: 2900, currency: 'USD', units: 1 },
            { kind: 'refund', providerReference: 're_test_trace_1', invoiceReference: 'in_test_trace_1', amount: 2900, currency: 'USD', units: 1 }]);
        expect(trail.entitlement).toMatchObject({ licensed: false, held: true });
        // The notification bodies granted nothing: amount_paid 999999 never reached the ledger. Reads after checkout are GET only.
        const checkoutDone = calls.findIndex(call => call.startsWith('GET /v1/checkout/sessions/cs_test_trace/line_items'));
        expect(checkoutDone).toBeGreaterThan(0);
        const reads = calls.slice(checkoutDone + 1);
        expect(reads.every(call => call.startsWith('GET '))).toBe(true);
        expect(reads).toContain('GET /v1/invoice_payments?invoice=in_test_trace_1&limit=10');
        expect(reads).toContain('GET /v1/refunds?payment_intent=pi_test_trace_1&limit=100');
        if (process.env.BILLING_EVIDENCE_LOG) writeFileSync(process.env.BILLING_EVIDENCE_LOG.replace(/\.json$/, '') + '-observe.json',
            JSON.stringify({ evidence: 'HTTP-shaped Stripe test-mode fixture; no provider call', operationId, calls, swept, trail }, null, 1));
    });
    it('rejects invalid, expired and mutated webhook signatures before any accepted state', async () => {
        const f = await fixture(), op = await checkout(f), body = eventBody(f, 'evt_invalid', op.operationId), now = Math.floor(f.clock() / 1000);
        expect((await signed(f.instance(), body, now, 't=1,v1=bad')).status).toBe(403);
        expect((await signed(f.instance(), body, now - 301)).status).toBe(403);
        expect((await db `select id from billing_events where operation_id=${op.operationId}`).length).toBe(0);
        const unsupported = JSON.parse(body);
        unsupported.data.object.status = 'active';
        unsupported.data.object.paid = true;
        expect((await signed(f.instance(), JSON.stringify(unsupported), now)).status).toBe(503);
        expect(await licenses(f)).toEqual([]);
    });
    it('accepts signed current provider receipts once and never trusts webhook success fields alone', async () => {
        const f = await fixture(), op = await checkout(f), observed = receipt(f, op.operationId), eventId = `evt_${randomUUID()}`, body = eventBody(f, eventId, op.operationId);
        f.provider.receipts.set(eventId, observed);
        const results = await Promise.all([signed(f.instance(), body, Math.floor(f.clock() / 1000)), signed(f.instance(), body, Math.floor(f.clock() / 1000))]);
        expect(results.map(r => r.status)).toEqual([200, 200]);
        expect(await licenses(f)).toHaveLength(1);
        expect((await db `select id from billing_ledger where operation_id=${op.operationId}`).length).toBe(1);
        expect((await signed(f.instance(), body + ' ', Math.floor(f.clock() / 1000))).status).toBe(403);
    });
    it('blocks cheaper/unrelated provider prices and holds an existing license until reconciled', async () => {
        const f = await fixture(), op = await checkout(f), valid = receipt(f, op.operationId);
        expect((await send(f, op.operationId, valid)).status).toBe(200);
        const wrong = { ...valid, sequence: 2, priceId: 'price_cheap', unitAmount: 1 };
        expect((await send(f, op.operationId, wrong)).status).toBe(503);
        expect(await licenses(f)).toEqual([]);
    });
    it('rejects an underpaid invoice even when its price identifiers match the server catalog',async()=>{
        const f=await fixture(),op=await checkout(f),observed=receipt(f,op.operationId);
        observed.money[0].amount=1;
        expect((await send(f,op.operationId,observed)).status).toBe(503);
        expect(await licenses(f)).toEqual([]);
        expect((await db`select id from billing_subscriptions where operation_id=${op.operationId}`).length).toBe(0);
    });
    it('does not revive licenses from out-of-order or canceled subscription events', async () => {
        const f = await fixture(), op = await checkout(f), active = receipt(f, op.operationId);
        await send(f, op.operationId, active);
        expect((await send(f, op.operationId, { ...active, sequence: 2, status: 'past_due', paid: false })).status).toBe(200);
        expect(await licenses(f)).toEqual([]);
        expect((await send(f, op.operationId, { ...active })).status).toBe(200);
        expect(await licenses(f)).toEqual([]);
        expect((await send(f, op.operationId, { ...active, sequence: 3, status: 'canceled', paid: false })).status).toBe(200);
        expect((await send(f, op.operationId, { ...active, sequence: 4 })).status).toBe(503);
        expect(await licenses(f)).toEqual([]);
    });
    it('holds contradictory same-revision state and expires paid licenses at their provider period end', async () => {
        const f = await fixture(), op = await checkout(f), active = receipt(f, op.operationId);
        await send(f, op.operationId, active);
        expect(await licenses(f)).toHaveLength(1);
        expect((await send(f, op.operationId, { ...active, status: 'past_due', paid: false })).status).toBe(503);
        expect(await licenses(f)).toEqual([]);
        const next = { ...active, sequence: 2, currentInvoiceReference: `in_new_${op.operationId}`, money: [...active.money, { kind: 'invoice' as const, providerReference: `in_new_${op.operationId}`, invoiceReference: null, amount: 2900, currency: 'USD', units: 0 }] };
        expect((await send(f, op.operationId, next)).status).toBe(200);
        expect(await licenses(f)).toHaveLength(1);
        f.advance(86401000);
        expect(await licenses(f)).toEqual([]);
    });
    it('reconciles invoices, refunds, usage and payout totals from immutable accepted receipts', async () => {
        const f = await fixture(), op = await checkout(f), active = receipt(f, op.operationId);
        await send(f, op.operationId, active);
        const refund = { ...active, sequence: 2, money: [...active.money, { kind: 'refund' as const, providerReference: `re_${op.operationId}`, invoiceReference: active.currentInvoiceReference, amount: 2900, currency: 'USD', units: 0 }, { kind: 'usage' as const, providerReference: `usage_${op.operationId}`, invoiceReference: null, amount: 0, currency: 'USD', units: 12 }, { kind: 'payout' as const, providerReference: `po_${op.operationId}`, invoiceReference: null, amount: 1900, currency: 'USD', units: 0 }] };
        expect((await send(f, op.operationId, refund)).status).toBe(200);
        expect(await licenses(f)).toEqual([]);
        const summary = await (await request(f.instance(), '/billing/summary')).json();
        const rows = summary.receipts.filter((r: {
            operationId: string;
        }) => r.operationId === op.operationId);
        expect(rows).toHaveLength(4);
        const own = rows.reduce((a: {
            invoice: number;
            refund: number;
            payout: number;
            usage: number;
        }, r: {
            kind: 'invoice' | 'refund' | 'payout' | 'usage';
            amount: number;
            units: number;
        }) => { a[r.kind] += r.kind === 'usage' ? r.units : r.amount; return a; }, { invoice: 0, refund: 0, payout: 0, usage: 0 });
        expect(own).toEqual({ invoice: 2900, refund: 2900, payout: 1900, usage: 12 });
        expect((await send(f, op.operationId, { ...refund, sequence: 3, money: [...refund.money, { ...refund.money[1], providerReference: `re_over_${op.operationId}`, amount: 1 }] })).status).toBe(503);
    });
    it('blocks refund-before-invoice and safely retries it after invoice reconciliation', async () => {
        const f = await fixture(), op = await checkout(f), active = receipt(f, op.operationId), refund = { ...active, paid: false, money: [{ kind: 'refund' as const, providerReference: `re_early_${op.operationId}`, invoiceReference: active.currentInvoiceReference, amount: 500, currency: 'USD', units: 0 }] }, eventId = `evt_${randomUUID()}`;
        expect((await send(f, op.operationId, refund, eventId)).status).toBe(503);
        expect((await db `select id from billing_subscriptions where operation_id=${op.operationId}`).length).toBe(0);
        expect((await send(f, op.operationId, active)).status).toBe(200);
        expect((await send(f, op.operationId, { ...refund, paid: true, money: [...active.money, ...refund.money] }, eventId)).status).toBe(200);
        expect((await db `select id from billing_ledger where operation_id=${op.operationId} and kind='refund'`).length).toBe(1);
    });
    it('cannot accept another tenant\'s product or webhook operation, or let viewers create charges', async () => {
        const f = await fixture(), foreignModel = randomUUID(), foreignProduct = randomUUID();
        await db `insert into models(id,organization_id,name,version) values(${foreignModel},${other},'Foreign billing fixture',1)`;
        await db `insert into billing_products(id,organization_id,model_id,kind,tier,price_id,provider_product_id,currency,unit_amount,active) values(${foreignProduct},${other},${foreignModel},'model','foreign','price_foreign','prod_foreign','USD',1,true)`;
        expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: foreignProduct }, 'foreign-product')).status).toBe(403);
        expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, 'viewer-checkout', true)).status).toBe(403);
        expect((await request(f.instance(), '/billing/summary', 'GET', undefined, 'unused', true)).status).toBe(403);
        const body = eventBody(f, `evt_${randomUUID()}`, randomUUID());
        expect((await signed(f.instance(), body, Math.floor(f.clock() / 1000))).status).toBe(403);
    });
    it('retains unknown checkout state through reconnect and blocks fallback without a configured provider', async () => {
        const f = await fixture();
        f.provider.loseAck = true;
        f.provider.unknown = true;
        expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, 'still-unknown')).status).toBe(202);
        await repo.close();
        repo = postgresRepository(url!);
        expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, 'still-unknown')).status).toBe(202);
        expect([...f.provider.calls.values()]).toEqual([1]);
        const absent = createApp(repo, org, security);
        expect((await request(absent, '/billing/checkout', 'POST', { productId: f.product }, 'no-provider')).status).toBe(503);
        expect((await signed(absent, eventBody(f, `evt_${randomUUID()}`, randomUUID()), Math.floor(f.clock() / 1000))).status).toBe(503);
    });
    it('rechecks membership after an external create and retains intent if completion is forbidden', async () => {
        const f = await fixture();
        f.provider.onCreate = async () => { await db `delete from memberships where user_id=${adminId} and organization_id=${org}`; };
        try {
            expect((await request(f.instance(), '/billing/checkout', 'POST', { productId: f.product }, 'revoked-during-create')).status).toBe(403);
            expect((await db `select state from billing_operations where product_id=${f.product}`)[0].state).toBe('inflight');
            expect((await db `select s.id from billing_subscriptions s join billing_operations o on o.id=s.operation_id where o.product_id=${f.product}`).length).toBe(0);
        }
        finally {
            await db `insert into memberships(organization_id,user_id,role) values(${org},${adminId},'admin')`;
        }
    });
    it('protects catalog, original checkout receipts, accepted events and money history', async () => {
        const f = await fixture(), op = await checkout(f);
        await expect(db`insert into billing_subscriptions(organization_id,operation_id,provider_id,state,sequence,paid,held,valid_until) values(${org},${op.operationId},'sub_without_receipt','active',1,true,false,${new Date(f.clock()+86400000).toISOString()})`).rejects.toMatchObject({code:'23514'});
        await expect(repo.transaction(org, async (s) => { s.billingProducts[0].unitAmount = 1; })).rejects.toThrow('billing_catalog_requires_dedicated_repository');
        await expect(db `update billing_operations set revision=revision+1 where state='completed'`).rejects.toMatchObject({ code: '23514' });
        await expect(db `delete from billing_ledger`).rejects.toMatchObject({ code: '23514' });
        await expect(db `update billing_events set reason='rewrite' where state='accepted'`).rejects.toMatchObject({ code: '23514' });
    });
});
describe.skipIf(!url || !restore)('restored billing ledger', () => {
    it('retains original operations, unknown outcomes, accepted events, money and entitlement state', async () => {
        const source = postgresRepository(url!), target = postgresRepository(restore!), db = postgres(restore!);
        try {
            const [tenant] = await db `select id from organizations where slug='billing-fixtures'`;
            const normalize = (s: import('../src/index').MemoryStore) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...v].sort((a, b) => String((a as {
                    id: string;
                }).id).localeCompare(String((b as {
                    id: string;
                }).id)))]));
            const expected = await source.transaction(tenant.id, async (s) => normalize(s)), actual = await target.transaction(tenant.id, async (s) => { expect(s.billingOperations.some(o => o.state === 'uncertain')).toBe(true); expect(s.billingEvents.some(e => e.state === 'accepted')).toBe(true); expect(s.billingEvents.some(e => e.state === 'blocked')).toBe(true); expect(s.billingLedger.some(e => e.kind === 'refund')).toBe(true); return normalize(s); });
            expect(actual).toEqual(expected);
        }
        finally {
            await source.close();
            await target.close();
            await db.end();
        }
    });
});
