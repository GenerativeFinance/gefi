/**
 * Customer-visible billing outcomes through the durable provider-receipt path (#71).
 *
 * The provider fixture is deterministic and Stripe-shaped: it holds the *current* provider state of each
 * subscription, and a read for a notification returns that state (or, to model provider read lag, an
 * explicitly scheduled stale snapshot). Notifications only wake the reconciler; their bodies are never trusted.
 *
 * Phase 1 (TEST_BILLING_SCENARIO_DATABASE_URL) runs the scenarios and writes BILLING_SCENARIO_STATE.
 * Phase 2 (also RESTORE_BILLING_SCENARIO_DATABASE_URL) repeats the critical cases against a pg_restore copy.
 */
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID, createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { postgresRepository } from '../src/repository';
import { createApp } from '../../../apps/api/src/index';
import type { ApiSecurity } from '../../../apps/api/src/authorization';
import type { BillingProvider, BillingOptions, ObservationRequest, ProviderObservation } from '../../../apps/api/src/billing';

const url = process.env.TEST_BILLING_SCENARIO_DATABASE_URL, restore = process.env.RESTORE_BILLING_SCENARIO_DATABASE_URL;
const statePath = process.env.BILLING_SCENARIO_STATE, evidencePath = process.env.BILLING_SCENARIO_EVIDENCE;
const secret = 'fixture-only-webhook-secret-not-live';
const day = 86_400;
const security: ApiSecurity = { mode: 'authenticated', identityEnvironment: 'dev', audience: 'billing-fixture', verifyIdentity: async () => { const now = Math.floor(Date.now() / 1000); return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: 'github|301', aud: 'billing-fixture', iat: now - 1, exp: now + 120 } }; } };
type Repo = ReturnType<typeof postgresRepository>;
type Outcome = { entitlement: { licensed: boolean; state: string; held: boolean; paid: boolean }; money: { currency: string; invoiced: number; refunded: number; netCollected: number }[];
    receipts: { revision: number; providerEventId: string; comparison: string; dimensions: Record<string, unknown> | null; decision: string; reason: string; effective: boolean; entitlement: { licensed: boolean; state: string } }[];
    pending: { providerEventId: string; state: string; reason: string; attempts: number }[] };

/** Stripe-shaped deterministic provider. `current` is the provider's truth; `lagged` schedules stale reads. */
class Provider implements BillingProvider {
    sessions = new Map<string, { sessionId: string; checkoutUrl: string }>();
    current = new Map<string, ProviderObservation>();
    lagged = new Map<string, ProviderObservation>();
    reads: ObservationRequest[] = [];
    down = false;
    async createCheckout(_snapshot: Record<string, unknown>, key: string) { const op = key.split(':')[1]; const result = { sessionId: `cs_test_${op.replaceAll('-', '')}`, checkoutUrl: `https://checkout.stripe.com/c/pay/cs_test_${op.replaceAll('-', '')}` }; this.sessions.set(key, result); return result; }
    async reconcileCheckout(key: string) { return this.sessions.get(key); }
    async observe(request: ObservationRequest) {
        this.reads.push(request);
        if (this.down)
            throw new Error('fixture: provider API unavailable');
        const stale = this.lagged.get(request.eventId);
        this.lagged.delete(request.eventId);
        const read = stale ?? this.current.get(request.operationId);
        if (!read)
            throw new Error('fixture: no provider objects');
        return structuredClone(read);
    }
}

function harness(databaseUrl: string, org: string, startMs: number) {
    const provider = new Provider();
    let clock = startMs, crashAt: string | null = null;
    const options = (): BillingOptions => ({ provider, webhookSecret: secret, accountId: 'acct_fixture', mode: 'test', now: () => clock,
        fault: point => { if (point === crashAt) { crashAt = null; throw new Error(`fixture: API process killed at ${point}`); } } });
    const repositories: Repo[] = [];
    /** A separate API process: its own app instance and its own PostgreSQL pool. */
    const process = () => { const r = postgresRepository(databaseUrl); repositories.push(r); return createApp(r, org, security, undefined, undefined, options()); };
    const main = process();
    const call = (app: ReturnType<typeof createApp>, path: string, method = 'GET', body?: unknown, key: string = randomUUID()) => app.request('/v1' + path, { method, headers: { authorization: 'Bearer gho_admin', 'content-type': 'application/json', 'Idempotency-Key': key }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const bodies = new Map<string, string>();
    const notify = async (operationId: string, type: string, eventId = `evt_test_${randomUUID().replaceAll('-', '').slice(0, 24)}`, app = main) => {
        const body = bodies.get(eventId) ?? JSON.stringify({ id: eventId, type, created: Math.floor(clock / 1000), livemode: false, data: { object: { id: `obj_${eventId}`, metadata: { gefi_operation_id: operationId } } } });
        bodies.set(eventId, body);
        const t = Math.floor(clock / 1000), signature = `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
        const response = await app.request('/v1/billing/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'Stripe-Signature': signature }, body });
        return { eventId, status: response.status, body: await response.json().catch(() => null) as Record<string, unknown> | null };
    };
    const outcome = async (operationId: string, app = main): Promise<Outcome> => { const r = await call(app, `/billing/operations/${operationId}/receipts`); expect(r.status).toBe(200); return r.json(); };
    return { provider, options, process, main, call, notify, outcome, bodies, advance: (ms: number) => { clock += ms; }, now: () => clock, crashAt: (point: string) => { crashAt = point; },
        close: () => Promise.all(repositories.map(r => r.close())) };
}
type Harness = ReturnType<typeof harness>;

/** A complete provider read: the subscription plus every invoice and refund it has. */
function read(h: Harness, operationId: string, sessionId: string, currency: string, amount: number, over: Partial<ProviderObservation> = {}): ProviderObservation {
    const invoice = `in_test_${operationId.slice(0, 8)}_1`;
    return { accountId: 'acct_fixture', mode: 'test', operationKey: `billing:${operationId}`, sessionId, subscriptionId: `sub_test_${operationId.slice(0, 8)}`, customerId: 'cus_test_tenant',
        currentInvoiceReference: invoice, latestInvoiceCreated: Math.floor(h.now() / 1000), status: 'active', paid: true, periodEnd: Math.floor(h.now() / 1000) + 30 * day,
        priceId: `price_test_${currency.toLowerCase()}`, providerProductId: 'prod_test_model', currency, unitAmount: amount, quantity: 1,
        money: [{ kind: 'invoice', providerReference: invoice, invoiceReference: null, amount, currency, units: 0 }], ...over };
}
const invoice = (ref: string, amount: number, currency: string) => ({ kind: 'invoice' as const, providerReference: ref, invoiceReference: null, amount, currency, units: 0 });
const refund = (ref: string, of: string, amount: number, currency: string) => ({ kind: 'refund' as const, providerReference: ref, invoiceReference: of, amount, currency, units: 0 });
const brief = (o: Outcome) => ({ entitlement: o.entitlement, money: o.money, receipts: o.receipts.map(r => `${r.revision} ${r.providerEventId} ${r.comparison} → ${r.decision} (${r.reason})${r.effective ? ' [effective]' : ''} licensed=${r.entitlement.licensed}`), pending: o.pending });

let db: ReturnType<typeof postgres>;
describe.skipIf(!url || !!restore)('customer-visible billing outcomes', () => {
    const org = randomUUID(), admin = randomUUID();
    const evidence: Record<string, unknown> = {}, state: { org: string; scenarios: Record<string, { operationId: string; sessionId: string; currency: string; amount: number; events: Record<string, string>; pendingRead?: ProviderObservation }> ; bodies: Record<string, string> } = { org, scenarios: {}, bodies: {} };
    let h: Harness;
    beforeAll(async () => {
        if (!new URL(url!).pathname.endsWith('_test'))
            throw new Error('dedicated *_test database required');
        db = postgres(url!);
        await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
        await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
        await db`insert into organizations(id,name,slug) values(${org},'Billing scenarios','billing-scenarios')`;
        await db`insert into users(id,email,display_name,identity_subject) values(${admin},'owner@example.test','Fixture owner','github|301')`;
        await db`insert into memberships(organization_id,user_id,role) values(${org},${admin},'owner')`;
        h = harness(url!, org, Date.UTC(2026, 11, 5, 12));
    });
    afterAll(async () => {
        if (evidencePath)
            writeFileSync(evidencePath, JSON.stringify(evidence, null, 1));
        if (statePath)
            writeFileSync(statePath, JSON.stringify({ ...state, bodies: Object.fromEntries(h.bodies) }, null, 1));
        await h?.close();
        await db?.end();
    });
    async function open(name: string, currency = 'USD', amount = 2900) {
        const model = randomUUID(), product = randomUUID();
        await db`insert into models(id,organization_id,name,version) values(${model},${org},${`Scenario ${name}`},1)`;
        await db`insert into billing_products(id,organization_id,model_id,kind,tier,price_id,provider_product_id,currency,unit_amount,active) values(${product},${org},${model},'model',${name},${`price_test_${currency.toLowerCase()}`},'prod_test_model',${currency},${amount},true)`;
        const response = await h.call(h.main, '/billing/checkout', 'POST', { productId: product }, `checkout:${name}`);
        expect(response.status).toBe(200);
        const { operationId, sessionId } = await response.json();
        state.scenarios[name] = { operationId, sessionId, currency, amount, events: {} };
        // The provider objects as created at checkout; later states are explicit changes to this read.
        const initial = read(h, operationId, sessionId, currency, amount);
        return { operationId, sessionId, base: (over: Partial<ProviderObservation> = {}): ProviderObservation => ({ ...structuredClone(initial), ...over }), event: (label: string, id: string) => { state.scenarios[name].events[label] = id; } };
    }

    it('payment followed by cancellation: granted, then revoked; money stays collected', async () => {
        const s = await open('payment-then-cancel');
        h.provider.current.set(s.operationId, s.base());
        const paid = await h.notify(s.operationId, 'invoice.paid');
        expect(paid.body).toMatchObject({ state: 'accepted', decision: 'granted', reason: 'paid_and_active' });
        h.advance(3 * day * 1000);
        h.provider.current.set(s.operationId, s.base({ status: 'canceled', paid: false }));
        const canceled = await h.notify(s.operationId, 'customer.subscription.deleted');
        expect(canceled.body).toMatchObject({ state: 'accepted', decision: 'revoked', reason: 'subscription_canceled' });
        s.event('paid', paid.eventId); s.event('canceled', canceled.eventId);
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: false, state: 'canceled' });
        expect(o.money).toEqual([{ currency: 'USD', invoiced: 2900, refunded: 0, netCollected: 2900, payouts: 0, usageUnits: 0 }]);
        expect(o.receipts.map(r => [r.comparison, r.decision, r.effective])).toEqual([['first', 'granted', true], ['newer', 'revoked', true]]);
        expect(o.receipts[1].dimensions).toMatchObject({ canceled: 1 });
        evidence['payment-then-cancel'] = brief(o);
    });

    it('late payment notification after cancellation never reopens access', async () => {
        const s = await open('late-payment-after-cancel');
        const active = s.base();
        h.provider.current.set(s.operationId, active);
        const paid = await h.notify(s.operationId, 'invoice.paid');
        h.advance(day * 1000);
        const canceled = s.base({ status: 'canceled', paid: false });
        h.provider.current.set(s.operationId, canceled);
        await h.notify(s.operationId, 'customer.subscription.deleted');
        // 1. The original payment notification is delivered late: a fresh read returns the current, canceled state.
        const late = await h.notify(s.operationId, 'invoice.paid');
        expect(late.body).toMatchObject({ decision: 'unchanged', reason: 'provider_state_unchanged' });
        // 2. A lagging provider read returns the pre-cancellation snapshot: older evidence, ignored.
        const lagEvent = `evt_test_lag_${s.operationId.slice(0, 8)}`;
        h.provider.lagged.set(lagEvent, active);
        const stale = await h.notify(s.operationId, 'invoice.paid', lagEvent);
        expect(stale.body).toMatchObject({ decision: 'stale_ignored', reason: 'older_state_ignored' });
        // 3. A final invoice really is paid after cancellation: the money is recorded, access stays off.
        const finalInvoice = `in_test_${s.operationId.slice(0, 8)}_final`;
        h.provider.current.set(s.operationId, { ...canceled, latestInvoiceCreated: canceled.latestInvoiceCreated! + day, money: [...canceled.money, invoice(finalInvoice, 2900, 'USD')] });
        const lateMoney = await h.notify(s.operationId, 'invoice.paid');
        expect(lateMoney.body).toMatchObject({ decision: 'unchanged', reason: 'subscription_canceled' });
        s.event('paid', paid.eventId); s.event('late', late.eventId);
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: false, state: 'canceled' });
        expect(o.money).toEqual([{ currency: 'USD', invoiced: 5800, refunded: 0, netCollected: 5800, payouts: 0, usageUnits: 0 }]);
        expect(o.receipts.map(r => r.decision)).toEqual(['granted', 'revoked', 'unchanged', 'stale_ignored', 'unchanged']);
        expect(o.receipts[3].dimensions).toMatchObject({ canceled: -1 });
        expect(o.receipts.every(r => !r.entitlement.licensed || r.revision === 1)).toBe(true);
        evidence['late-payment-after-cancel'] = brief(o);
    });

    it('duplicate notifications: one read effect, one ledger row, however often or concurrently delivered', async () => {
        const s = await open('duplicate-notifications');
        h.provider.current.set(s.operationId, s.base());
        const id = `evt_test_dup_${s.operationId.slice(0, 8)}`;
        const second = h.process();
        const [a, b] = await Promise.all([h.notify(s.operationId, 'invoice.paid', id), h.notify(s.operationId, 'invoice.paid', id, second)]);
        expect([a.status, b.status]).toEqual([200, 200]);
        const readsBefore = h.provider.reads.length;
        const redelivered = await h.notify(s.operationId, 'invoice.paid', id);
        expect(redelivered.body).toMatchObject({ state: 'accepted', duplicate: true });
        expect(h.provider.reads.length).toBe(readsBefore);
        // Stripe also sends a differently named event for the same payment: a new read, same evidence.
        const sibling = await h.notify(s.operationId, 'customer.subscription.updated');
        expect(sibling.body).toMatchObject({ decision: 'unchanged' });
        s.event('paid', id);
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: true, state: 'active' });
        expect(o.money).toEqual([{ currency: 'USD', invoiced: 2900, refunded: 0, netCollected: 2900, payouts: 0, usageUnits: 0 }]);
        expect(o.receipts.filter(r => r.providerEventId === id)).toHaveLength(1);
        expect((await db`select count(*)::int as n from billing_ledger where operation_id=${s.operationId}`)[0].n).toBe(1);
        evidence['duplicate-notifications'] = { ...brief(o), providerReadsForDuplicateEvent: h.provider.reads.filter(r => r.eventId === id).length };
    });

    it('a refund received twice is counted once and removes access (EUR ledger)', async () => {
        const s = await open('refund-twice', 'EUR', 2500);
        const paid = s.base();
        h.provider.current.set(s.operationId, paid);
        await h.notify(s.operationId, 'invoice.paid');
        h.advance(day * 1000);
        const refunded = { ...paid, money: [...paid.money, refund(`re_test_${s.operationId.slice(0, 8)}`, paid.currentInvoiceReference!, 2500, 'EUR')] };
        h.provider.current.set(s.operationId, refunded);
        const first = await h.notify(s.operationId, 'charge.refunded');
        expect(first.body).toMatchObject({ decision: 'held', reason: 'invoice_fully_refunded' });
        const exact = await h.notify(s.operationId, 'charge.refunded', first.eventId);
        expect(exact.body).toMatchObject({ duplicate: true });
        const again = await h.notify(s.operationId, 'charge.refunded');
        expect(again.body).toMatchObject({ decision: 'unchanged' });
        s.event('refund', first.eventId);
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: false, held: true });
        expect(o.money).toEqual([{ currency: 'EUR', invoiced: 2500, refunded: 2500, netCollected: 0, payouts: 0, usageUnits: 0 }]);
        evidence['refund-twice'] = brief(o);
    });

    it('retry after the API process dies mid-reconciliation, and after the provider was unavailable', async () => {
        const s = await open('retry-after-restart');
        h.provider.current.set(s.operationId, s.base());
        h.crashAt('after_provider_observation');
        const crashed = await h.notify(s.operationId, 'invoice.paid');
        expect(crashed.status).toBe(500);
        const [row] = await db`select state, attempts from billing_events where provider_event_id=${crashed.eventId}`;
        expect(row).toEqual({ state: 'received', attempts: 1 });
        expect((await h.outcome(s.operationId)).receipts).toEqual([]);
        // A new API process starts. Before the lease passes it leaves the row alone; afterwards it finishes the work.
        const restarted = h.process();
        expect(await (await h.call(restarted, '/billing/reconcile', 'POST')).json()).toMatchObject({ processed: 0 });
        h.advance(31_000);
        const swept = await (await h.call(restarted, '/billing/reconcile', 'POST')).json();
        expect(swept).toMatchObject({ processed: 1, results: [{ status: 200, body: { decision: 'granted' } }] });
        // Provider outage: the notification is kept, backed off and retried.
        h.advance(day * 1000);
        h.provider.down = true;
        const renewal = `in_test_${s.operationId.slice(0, 8)}_2`;
        const renewed = s.base({ currentInvoiceReference: renewal, latestInvoiceCreated: Math.floor(h.now() / 1000), periodEnd: Math.floor(h.now() / 1000) + 30 * day, money: [...s.base().money, invoice(renewal, 2900, 'USD')] });
        h.provider.current.set(s.operationId, renewed);
        const outage = await h.notify(s.operationId, 'invoice.paid');
        expect(outage.body).toMatchObject({ error: 'provider_receipt_unavailable' });
        h.provider.down = false;
        h.advance(31_000);
        const retried = await (await h.call(h.process(), '/billing/reconcile', 'POST')).json();
        expect(retried.results).toMatchObject([{ status: 200, body: { decision: 'unchanged', reason: 'paid_and_active' } }]);
        s.event('crashed', crashed.eventId); s.event('outage', outage.eventId);
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: true });
        expect(o.money[0]).toMatchObject({ invoiced: 5800, refunded: 0 });
        expect(o.pending).toEqual([]);
        const attempts = await db`select provider_event_id, attempts, state from billing_events where operation_id=${s.operationId} order by created_at`;
        expect(attempts.map(a => [a.attempts, a.state])).toEqual([[2, 'accepted'], [2, 'accepted']]);
        evidence['retry-after-restart'] = { ...brief(o), attempts: attempts.map(a => ({ event: a.providerEventId, attempts: a.attempts, state: a.state })) };
    });

    it('concurrent processing in two API processes serializes on one fence', async () => {
        const s = await open('concurrent-processes');
        h.provider.current.set(s.operationId, s.base());
        const [one, two] = await Promise.all([h.notify(s.operationId, 'invoice.paid', undefined, h.process()), h.notify(s.operationId, 'checkout.session.completed', undefined, h.process())]);
        expect([one.status, two.status]).toEqual([200, 200]);
        const o = await h.outcome(s.operationId);
        expect(o.receipts.map(r => r.revision)).toEqual([1, 2]);
        expect(o.receipts.map(r => r.decision).sort()).toEqual(['granted', 'unchanged']);
        expect(o.money[0]).toMatchObject({ invoiced: 2900 });
        evidence['concurrent-processes'] = brief(o);
    });

    it('provider reads that disagree hold access until a read dominates both', async () => {
        const s = await open('reads-disagree');
        const first = s.base();
        h.provider.current.set(s.operationId, first);
        await h.notify(s.operationId, 'invoice.paid');
        // A read with a later period but missing the paid invoice: neither newer nor older.
        const partial = `evt_test_partial_${s.operationId.slice(0, 8)}`;
        h.provider.lagged.set(partial, { ...first, periodEnd: first.periodEnd + 30 * day, money: [] });
        const disagree = await h.notify(s.operationId, 'customer.subscription.updated', partial);
        expect(disagree.body).toMatchObject({ error: 'provider_reads_disagree', decision: 'held' });
        expect((await h.outcome(s.operationId)).entitlement).toMatchObject({ licensed: false, held: true });
        // The retry re-reads the provider: a complete renewal dominates both earlier reads and clears the hold.
        const renewal = `in_test_${s.operationId.slice(0, 8)}_2`;
        h.provider.current.set(s.operationId, { ...first, currentInvoiceReference: renewal, latestInvoiceCreated: first.latestInvoiceCreated! + 30 * day, periodEnd: first.periodEnd + 30 * day, money: [...first.money, invoice(renewal, 2900, 'USD')] });
        h.advance(31_000);
        const resolved = await (await h.call(h.main, '/billing/reconcile', 'POST')).json();
        expect(resolved.results).toMatchObject([{ status: 200, body: { decision: 'granted', reason: 'paid_and_active' } }]);
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: true, held: false });
        expect(o.receipts.map(r => [r.comparison, r.decision])).toEqual([['first', 'granted'], ['conflict', 'held'], ['newer', 'granted']]);
        expect(o.receipts[1].dimensions).toMatchObject({ periodEnd: 1, invoices: -1 });
        evidence['reads-disagree'] = brief(o);
    });

    it('leaves one notification pending for the restore phase (provider down at dump time)', async () => {
        const s = await open('pending-at-dump');
        h.provider.down = true;
        const pending = await h.notify(s.operationId, 'invoice.paid');
        h.provider.down = false;
        expect(pending.body).toMatchObject({ error: 'provider_receipt_unavailable' });
        state.scenarios['pending-at-dump'].pendingRead = s.base();
        s.event('pending', pending.eventId);
        const summary = await (await h.call(h.main, '/billing/summary')).json();
        evidence['tenant-ledger-by-currency'] = summary.currencies;
        expect(summary.currencies.map((c: { currency: string }) => c.currency).sort()).toEqual(['EUR', 'USD']);
    });
});

describe.skipIf(!url || !restore)('restored customer-visible billing outcomes', () => {
    type Saved = { org: string; scenarios: Record<string, { operationId: string; sessionId: string; currency: string; amount: number; events: Record<string, string>; pendingRead?: ProviderObservation }>; bodies: Record<string, string> };
    let saved: Saved | undefined;
    let h: Harness, target: ReturnType<typeof postgres>;
    const evidence: Record<string, unknown> = {};
    beforeAll(async () => {
        if (!statePath)
            throw new Error('BILLING_SCENARIO_STATE from the first phase is required');
        saved = JSON.parse(readFileSync(statePath, 'utf8')) as Saved;
        target = postgres(restore!);
        // The restored process starts after phase 1's last clock advance (about six days): every backoff has passed.
        h = harness(restore!, saved.org, Date.UTC(2026, 11, 5, 12) + 7 * day * 1000);
        for (const [eventId, body] of Object.entries(saved.bodies))
            h.bodies.set(eventId, body);
        // Provider truth at dump time is the last effective read recorded in the restored database.
        for (const row of await target`select distinct on (operation_id) operation_id, observation from billing_observations where effective order by operation_id, revision desc`)
            h.provider.current.set(row.operationId ?? row.operation_id, row.observation);
    });
    afterAll(async () => {
        if (evidencePath)
            writeFileSync(evidencePath, JSON.stringify(evidence, null, 1));
        await h?.close();
        await target?.end();
    });
    it('restores every observation, decision, pending notification, ledger row and entitlement exactly', async () => {
        const source = postgres(url!);
        try {
            const tables = ['billing_operations', 'billing_subscriptions', 'billing_events', 'billing_observations', 'billing_ledger'];
            for (const table of tables) {
                const [a, b] = await Promise.all([source.unsafe(`select * from ${table} order by id`), target.unsafe(`select * from ${table} order by id`)]);
                expect(b).toEqual(a);
            }
            const fence = await target`select operation_id, array_agg(revision order by revision) as revisions from billing_observations group by operation_id`;
            for (const row of fence)
                expect(row.revisions).toEqual(row.revisions.map((_: number, i: number) => i + 1));
        }
        finally {
            await source.end();
        }
    });
    it('after restore: exact redelivery is a duplicate with no provider read', async () => {
        const s = saved!.scenarios['duplicate-notifications'];
        const reads = h.provider.reads.length;
        const again = await h.notify(s.operationId, 'invoice.paid', s.events.paid);
        expect(again.body).toMatchObject({ state: 'accepted', duplicate: true });
        expect(h.provider.reads.length).toBe(reads);
        const o = await h.outcome(s.operationId);
        expect(o.money[0]).toMatchObject({ invoiced: 2900 });
        evidence['duplicate-notifications'] = brief(o);
    });
    it('after restore: a late, lagging payment read cannot reopen a canceled subscription', async () => {
        const s = saved!.scenarios['late-payment-after-cancel'];
        const first = (await target`select observation from billing_observations where operation_id=${s.operationId} and revision=1`)[0].observation as ProviderObservation;
        h.provider.lagged.set('evt_test_restored_lag', first);
        const stale = await h.notify(s.operationId, 'invoice.paid', 'evt_test_restored_lag');
        expect(stale.body).toMatchObject({ decision: 'stale_ignored' });
        const replay = await h.notify(s.operationId, 'invoice.paid', s.events.paid);
        expect(replay.body).toMatchObject({ duplicate: true });
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: false, state: 'canceled' });
        expect(o.money[0]).toMatchObject({ invoiced: 5800 });
        evidence['late-payment-after-cancel'] = brief(o);
    });
    it('after restore: payment-then-cancel stays revoked on a fresh notification', async () => {
        const s = saved!.scenarios['payment-then-cancel'];
        const fresh = await h.notify(s.operationId, 'invoice.paid');
        expect(fresh.body).toMatchObject({ decision: 'unchanged' });
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: false, state: 'canceled' });
        evidence['payment-then-cancel'] = brief(o);
    });
    it('after restore: the refund notified again is still counted once', async () => {
        const s = saved!.scenarios['refund-twice'];
        expect((await h.notify(s.operationId, 'charge.refunded', s.events.refund)).body).toMatchObject({ duplicate: true });
        expect((await h.notify(s.operationId, 'charge.refunded')).body).toMatchObject({ decision: 'unchanged' });
        const o = await h.outcome(s.operationId);
        expect(o.money).toEqual([{ currency: 'EUR', invoiced: 2500, refunded: 2500, netCollected: 0, payouts: 0, usageUnits: 0 }]);
        expect(o.entitlement).toMatchObject({ licensed: false });
        evidence['refund-twice'] = brief(o);
    });
    it('after restore: the notification pending at dump time is retried and grants access', async () => {
        const s = saved!.scenarios['pending-at-dump'];
        h.provider.current.set(s.operationId, s.pendingRead!);
        const swept = await (await h.call(h.process(), '/billing/reconcile', 'POST')).json();
        expect(swept).toMatchObject({ processed: 1, results: [{ status: 200, body: { decision: 'granted' } }] });
        const o = await h.outcome(s.operationId);
        expect(o.entitlement).toMatchObject({ licensed: true });
        expect(o.pending).toEqual([]);
        evidence['pending-at-dump'] = brief(o);
    });
});
