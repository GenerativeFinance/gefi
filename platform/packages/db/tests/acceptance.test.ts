import {readFile} from 'node:fs/promises';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { postgresRepository } from '../src/repository';
import { createApp } from '../../../apps/api/src/index';
import { acceptanceCoordinator, type AcceptanceDriver, type AcceptanceOptions, type EffectKind } from '../../../apps/api/src/acceptance';
const url = process.env.TEST_ACCEPTANCE_DATABASE_URL, restore = process.env.RESTORE_ACCEPTANCE_DATABASE_URL;
const org = randomUUID();
let admin: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
class BackendFixture implements AcceptanceDriver {
    outputs = new Map<string, Record<string, unknown>>();
    calls = new Map<string, number>();
    proofs = new Map<string, Buffer>();
    valid = true;
    evaluation = true;
    wrongContext = false;
    publishThrows = false;
    prepareThrows = false;
    unknown = false;
    epoch = 1;
    revokeAfterPublish = false;
    context(input: Record<string, unknown>) { return { approved: false, policyId: `simulation-${this.epoch}`, backend: 'simulation', keyId: `simulation-key-${this.epoch}`, expectedStatementHash: sha(String(input.aggregateCommitment)), accountantVersion: String(input.accountantVersion), privacyMode: 'simulation' as const }; }
    async perform(kind: EffectKind, input: Record<string, unknown>, key: string) {
        this.calls.set(key, (this.calls.get(key) ?? 0) + 1);
        let output: Record<string, unknown>;
        if (kind === 'prepare') {
            const bytes = Buffer.from(`simulation fixture ${input.contextHash}`);
            this.proofs.set(key, bytes);
            output = { ok: true, contextHash: input.contextHash, proofUri: `r2://fixture/${input.roundId}/proof`, artifactDigest: sha(bytes.toString()), simulated: true };
        }
        else if (kind === 'verify')
            output = { verified: this.valid, contextHash: this.wrongContext ? 'f'.repeat(64) : input.contextHash, statementHash: (input.context as Record<string, unknown>).expectedStatementHash, keyId: (input.context as Record<string, unknown>).keyId, prover: 'deterministic_stub', proofUri: input.proofUri, detail: 'explicit_simulation_fixture' };
        else if (kind === 'evaluate')
            output = { passed: this.evaluation, contextHash: input.contextHash, evidenceDigest: sha(`evaluation ${input.contextHash}`) };
        else
            output = { published: true, contextHash: input.contextHash, receiptId: `fixture:${key}`, artifactUri: input.proofUri };
        this.outputs.set(key, output);
        if (kind === 'publish' && this.revokeAfterPublish)
            this.epoch++;
        if (kind === 'publish' && this.publishThrows)
            throw new Error('provider applied effect, acknowledgement lost');
        if (kind === 'prepare' && this.prepareThrows)
            throw new Error('proof uploaded, acknowledgement lost');
        return output;
    }
    async reconcile(_kind: EffectKind, key: string) { return this.unknown ? undefined : this.outputs.get(key); }
}
async function seedRound() {
    const app = createApp(repo, org, { mode: 'demo' }), post = async (path: string, body: unknown) => { const r = await app.request('/v1' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); expect(r.status).toBe(201); return r.json(); };
    const model = await post('/models', { organizationId: org, name: 'Acceptance fixture' }), round = await post('/federation/rounds', { modelId: model.id, modelVersionHash: 'a'.repeat(64), epsilonPerRound: 0.5 });
    for (let i = 0; i < 3; i++) {
        const participant = randomUUID();
        await admin `insert into participants(id,organization_id,display_name,public_key) values(${participant},${org},'fixture','simulation-key')`;
        await post(`/federation/rounds/${round.id}/updates`, { participantId: participant, updateCommitment: `commit-${i}-${'b'.repeat(64)}`, datasetSnapshotCommitment: 'c'.repeat(64), signature: 'simulation', dpApplied: true });
    }
    return { modelId: model.id, roundId: round.id };
}
const coordinator = (driver: BackendFixture, options: AcceptanceOptions = {}) => acceptanceCoordinator(repo, org, true, null, { driver, ...options });
describe.skipIf(!url || !!restore)('durable round acceptance and exposure', () => {
    beforeAll(async () => { if (!new URL(url!).pathname.endsWith('_test'))
        throw new Error('dedicated *_test database required'); admin = postgres(url!); repo = postgresRepository(url!); await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE'); await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) }); await admin `insert into organizations(id,name,slug) values(${org},'Acceptance fixtures','acceptance-fixtures')`; });
    afterAll(async () => { await repo?.close(); await admin?.end(); });
    it('accepts once across concurrent coordinators and returns the same accepted receipt without recharging', async () => {
        const { roundId, modelId } = await seedRound(), driver = new BackendFixture(), second = postgresRepository(url!);
        try {
            const results = await Promise.all([coordinator(driver).accept(roundId, 'concurrent'), acceptanceCoordinator(second, org, true, null, { driver }).accept(roundId, 'concurrent')]);
            expect(results.every(r => [200, 202].includes(r.status))).toBe(true);
            const accepted = await coordinator(driver).accept(roundId, 'concurrent');
            expect(accepted.status).toBe(200);
            expect((await coordinator(driver).accept(roundId, 'different-key-after-acceptance')).body).toEqual(accepted.body);
            expect((await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
            expect((await admin `select id from proof_artifacts where round_id=${roundId}`).length).toBe(1);
            expect((await admin `select id from exposure_events where round_id=${roundId}`).length).toBe(1);
            expect([...driver.calls.values()].every(n => n === 1)).toBe(true);
        }
        finally {
            await second.close();
        }
    });
    it('quarantines failed/wrong-context verification and failed evaluation, retaining prior possible exposure', async () => {
        for (const failure of ['verification', 'context', 'evaluation']) {
            const { roundId, modelId } = await seedRound(), driver = new BackendFixture();
            driver.valid = failure !== 'verification';
            driver.wrongContext = failure === 'context';
            driver.evaluation = failure !== 'evaluation';
            const result = await coordinator(driver).accept(roundId, `reject-${failure}`);
            expect(result.status).toBe(422);
            expect(result.body.stage).toBe('failed');
            expect((await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
            expect((await admin `select id from exposure_events where round_id=${roundId}`).length).toBe(1);
            expect((await admin `select id from proof_artifacts where round_id=${roundId}`).length).toBe(0);
            expect((await admin `select id from round_events where round_id=${roundId} and kind='evidence.quarantined'`).length).toBe(1);
        }
    });
    for (const point of ['after_intent_commit', 'after_prepare_external', 'after_verify_external', 'after_evaluate_external', 'after_exposure_commit', 'after_publish_external', 'before_accept_commit'])
        it(`recovers a worker loss at ${point} without repeating acknowledged effects`, async () => {
            const { roundId, modelId } = await seedRound(), driver = new BackendFixture();
            let clock = Date.now(), crashed = false;
            await expect(coordinator(driver, { now: () => clock, fault: p => { if (p === point && !crashed) {
                    crashed = true;
                    throw new Error('injected worker loss');
                } } }).accept(roundId, point)).rejects.toThrow('injected worker loss');
            await repo.close();
            repo = postgresRepository(url!);
            clock += 60001;
            const result = await coordinator(driver, { now: () => clock }).accept(roundId, point);
            expect(result.status).toBe(200);
            expect([...driver.calls.values()].every(n => n === 1)).toBe(true);
            expect((await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
            expect((await admin `select id from exposure_events where round_id=${roundId}`).length).toBe(1);
        });
    it('retains possible disclosure and spend when publication acknowledgement is lost; unknown outcomes do not replay', async () => {
        const { roundId, modelId } = await seedRound(), driver = new BackendFixture();
        driver.publishThrows = true;
        driver.unknown = true;
        const first = await coordinator(driver).accept(roundId, 'lost-ack');
        expect(first.status).toBe(202);
        expect(first.body.stage).toBe('recovering');
        expect((await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
        const count = [...driver.calls.values()].reduce((a, b) => a + b, 0);
        expect((await coordinator(driver).accept(roundId, 'lost-ack')).status).toBe(202);
        expect([...driver.calls.values()].reduce((a, b) => a + b, 0)).toBe(count);
        driver.unknown = false;
        const recovered = await coordinator(driver).accept(roundId, 'lost-ack');
        expect(recovered.status).toBe(200);
        expect([...driver.calls.values()].every(n => n === 1)).toBe(true);
    });
    it('does not accept after policy revocation, and never refunds prior possible exposure', async () => {
        const { roundId, modelId } = await seedRound(), driver = new BackendFixture();
        driver.revokeAfterPublish = true;
        const result = await coordinator(driver).accept(roundId, 'revoked-policy');
        expect(result.status).toBe(409);
        expect(result.body.stage).toBe('failed');
        expect((await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
        expect((await admin `select id from exposure_events where round_id=${roundId}`).length).toBe(1);
        expect((await admin `select id from proof_artifacts where round_id=${roundId}`).length).toBe(0);
    });
    it('retains an unresolved upload and its charge across repository restart without replaying it', async () => {
        const { roundId, modelId } = await seedRound(), driver = new BackendFixture();
        driver.prepareThrows = true;
        driver.unknown = true;
        expect((await coordinator(driver).accept(roundId, 'unknown-upload')).status).toBe(202);
        await repo.close();
        repo = postgresRepository(url!);
        expect((await coordinator(driver).accept(roundId, 'unknown-upload')).status).toBe(202);
        expect((await coordinator(driver).accept(roundId, 'conflicting-upload-key')).status).toBe(409);
        expect([...driver.calls.values()]).toEqual([1]);
        expect((await admin`select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
        expect((await admin`select state from round_effects where round_id=${roundId}`)[0].state).toBe('uncertain');
        expect((await admin`select id from proof_artifacts where round_id=${roundId}`).length).toBe(0);
    });
    it('never loads another tenant\'s operation, effects, events or disclosure journal', async () => {
        const other = randomUUID();
        await admin`insert into organizations(id,name,slug) values(${other},'Other acceptance tenant',${other})`;
        const [foreign] = await admin`select round_id from round_operations where organization_id=${org} limit 1`;
        expect((await acceptanceCoordinator(repo, other, true, null).accept(foreign.round_id, 'foreign')).status).toBe(404);
        await repo.transaction(other, async state => {
            expect(state.roundOperations).toEqual([]);
            expect(state.roundEffects).toEqual([]);
            expect(state.roundEvents).toEqual([]);
            expect(state.exposureEvents).toEqual([]);
        });
    });
    it('cannot promote a verifier-v2 numeric pass into private application acceptance',async()=>{
        const {roundId,modelId}=await seedRound(),driver=new BackendFixture();
        const fixtures=JSON.parse(await readFile(fileURLToPath(new URL('../../../contracts/v2/fixtures.json',import.meta.url)),'utf8'));
        const numeric=fixtures.find((f:{schema:string;value:{status?:string}})=>f.schema==='Result'&&f.value.status==='passed').value;
        const perform=driver.perform.bind(driver);
        driver.perform=async(kind,input,key)=>kind==='verify'?numeric:perform(kind,input,key);
        const result=await coordinator(driver).accept(roundId,'numeric-not-private');
        expect(result.status).toBe(503);expect(result.body.error).toBe('numeric_statement_does_not_prove_application_round');
        expect((await admin`select id from proof_artifacts where round_id=${roundId}`).length).toBe(0);
        expect((await admin`select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
    });
    it('enforces immutable disclosure history and completed operation receipts in PostgreSQL', async () => {
        await expect(admin `update exposure_events set epsilon=0`).rejects.toMatchObject({ code: '23514' });
        await expect(admin `delete from round_events`).rejects.toMatchObject({ code: '23514' });
        await expect(admin `update round_operations set stage='proving',revision=revision+1 where stage='accepted'`).rejects.toMatchObject({ code: '23514' });
    });
});
describe.skipIf(!restore || !url)('restored acceptance and exposure journal', () => {
    it('retains operation state, receipts, uncertain/failed evidence and already charged exposures', async () => {
        const source = postgresRepository(url!), target = postgresRepository(restore!), db = postgres(restore!);
        try {
            const [tenant] = await db `select id from organizations where slug='acceptance-fixtures'`;
            const normalize = (s: import('../src/index').MemoryStore) => Object.fromEntries(Object.entries(s).map(([key, rows]) => [key, [...rows].sort((a, b) => String((a as {
                    id: string;
                }).id).localeCompare(String((b as {
                    id: string;
                }).id)))]));
            const expected = await source.transaction(tenant.id, async (s) => normalize(s));
            const actual = await target.transaction(tenant.id, async (s) => { expect(s.roundOperations.some(o => o.stage === 'accepted')).toBe(true); expect(s.roundOperations.some(o => o.stage === 'failed')).toBe(true); expect(s.roundOperations.some(o => o.stage === 'recovering')).toBe(true); expect(s.roundEffects.some(e => e.state === 'uncertain')).toBe(true); expect(s.exposureEvents.length).toBeGreaterThan(0); for (const exposure of s.exposureEvents)
                expect(s.budgetReservations.find(r => r.roundId === exposure.roundId)?.status).toBe('spent'); return normalize(s); });
            expect(actual).toEqual(expected);
        }
        finally {
            await source.close();
            await target.close();
            await db.end();
        }
    });
});
