import {readFile} from 'node:fs/promises';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomInt, randomUUID, createHash, generateKeyPairSync, sign } from 'node:crypto';
import { signingBytes } from '../../../apps/api/src/contributions';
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
    /** Verifier response substitution: replace fields, or 'missing' for an empty response. */
    verifyPatch: Record<string, unknown> | 'missing' | null = null;
    /** An operator-approved (non-simulation) context, for non-demo coordinators. */
    approved = false;
    context(input: Record<string, unknown>) { return { approved: this.approved, policyId: `simulation-${this.epoch}`, backend: 'simulation', keyId: `simulation-key-${this.epoch}`, expectedStatementHash: sha(String(input.aggregateCommitment)), accountantVersion: String(input.accountantVersion), privacyMode: this.approved ? 'approved' as const : 'simulation' as const }; }
    async perform(kind: EffectKind, input: Record<string, unknown>, key: string) {
        this.calls.set(key, (this.calls.get(key) ?? 0) + 1);
        let output: Record<string, unknown>;
        if (kind === 'prepare') {
            const bytes = Buffer.from(`simulation fixture ${input.contextHash}`);
            this.proofs.set(key, bytes);
            output = { ok: true, contextHash: input.contextHash, proofUri: `r2://fixture/${input.roundId}/proof`, artifactDigest: sha(bytes.toString()), simulated: !this.approved };
        }
        else if (kind === 'verify')
            output = this.verifyPatch === 'missing' ? {} : { verified: this.valid, contextHash: this.wrongContext ? 'f'.repeat(64) : input.contextHash, statementHash: (input.context as Record<string, unknown>).expectedStatementHash, keyId: (input.context as Record<string, unknown>).keyId, prover: 'deterministic_stub', proofUri: input.proofUri, detail: 'explicit_simulation_fixture', ...(this.verifyPatch ?? {}) };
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
/** A non-simulation round: enrolled Ed25519 participants, a roster frozen at creation and three signed contributions. */
async function seedSignedRound(subject: string) {
    const security = { mode: 'authenticated' as const, identityEnvironment: 'dev', audience: 'canonical:test', verifyIdentity: async () => ({ active: true, credential_type: 'user',
        claims: { iss: 'https://github.com', sub: subject, aud: 'canonical:test', iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }) };
    const app = createApp(repo, org, security);
    const post = async (path: string, body: unknown, authorization = 'Bearer gho_operator') => app.request('/v1' + path, { method: 'POST',
        headers: { 'content-type': 'application/json', authorization, 'Idempotency-Key': randomUUID() }, body: JSON.stringify(body) });
    const created = await post('/models', { organizationId: org, name: 'Signed acceptance fixture' }); expect(created.status).toBe(201);
    const modelId = (await created.json()).id;
    const enrolled = [];
    for (let i = 0; i < 3; i++) {
        const key = generateKeyPairSync('ed25519'), id = randomUUID(), publicKey = key.publicKey.export({ format: 'pem', type: 'spki' }).toString();
        await admin `insert into participants(id,organization_id,display_name,public_key) values(${id},${org},'Signed fixture',${publicKey})`;
        enrolled.push({ id, privateKey: key.privateKey });
    }
    const opened = await post('/federation/rounds', { modelId, modelVersionHash: 'a'.repeat(64), approvedParticipantIds: enrolled.map(p => p.id), epsilonPerRound: 0.5 });
    expect(opened.status).toBe(201);
    const round = await opened.json();
    for (const [i, participant] of enrolled.entries()) {
        const body = { organizationId: org, modelId, roundId: round.id, policyHash: round.policyHash, participantId: participant.id, modelVersionHash: 'a'.repeat(64),
            updateCommitment: `${i}`.repeat(64), datasetSnapshotCommitment: 'c'.repeat(64), contributionDigest: 'd'.repeat(64), maskedUpdateUri: `r2://fixture/${participant.id}`,
            dpApplied: true as const, signedAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 120000).toISOString() };
        const submitted = await post(`/federation/rounds/${round.id}/updates`, { ...body, signature: sign(null, signingBytes(body), participant.privateKey).toString('base64') }, `Participant ${participant.id}`);
        expect(submitted.status).toBe(201);
    }
    return { modelId, roundId: round.id as string };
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
    it('rejects missing, unsupported and incorrectly contextualized verification evidence, retaining prior possible exposure', async () => {
        const cases: Array<[string, BackendFixture['verifyPatch'], boolean]> = [
            ['missing verifier response', 'missing', true],
            ['statement of another computation', { statementHash: 'e'.repeat(64) }, true],
            ['another verification key', { keyId: 'substituted-key' }, true],
            ['substituted proof artifact', { proofUri: 'r2://fixture/substituted/proof' }, true],
            ['unknown prover', { prover: 'unknown_backend' }, true],
            // Outside explicit simulation, a deterministic stub "pass" is unsupported evidence.
            ['deterministic stub in an approved context', null, false],
        ];
        // Non-demo acceptance requires a current operator membership; seed one developer for that case.
        const operator = { userId: randomUUID(), organizationId: org, subject: `github|${7000 + Math.floor(Math.random() * 1000)}`, email: 'operator@example.test', role: 'developer' };
        await admin `insert into users(id,email,display_name,identity_subject) values(${operator.userId},${operator.email},'Operator',${operator.subject})`;
        await admin `insert into memberships(organization_id,user_id,role) values(${org},${operator.userId},'developer')`;
        for (const [label, patch, demo] of cases) {
            const { roundId, modelId } = demo ? await seedRound() : await seedSignedRound(operator.subject), driver = new BackendFixture();
            driver.verifyPatch = patch;
            driver.approved = !demo;
            const result = await acceptanceCoordinator(repo, org, demo, demo ? null : operator, { driver }).accept(roundId, `reject-${label.replace(/\W+/g, '-')}`);
            expect(result.status, label).toBe(422);
            expect(result.body.stage, label).toBe('failed');
            expect(result.body.error, label).toBe('verification_rejected');
            expect(result.body.reviewRequired, label).toBe(true);
            expect((await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent, label).toBe(0.5);
            expect((await admin `select id from exposure_events where round_id=${roundId}`).length, label).toBe(1);
            expect((await admin `select id from proof_artifacts where round_id=${roundId}`).length, label).toBe(0);
            expect((await admin `select status from training_rounds where id=${roundId}`)[0].status, label).not.toBe('completed');
            // A retry returns the same failed operation; it neither accepts nor charges again.
            const retry = await acceptanceCoordinator(repo, org, demo, demo ? null : operator, { driver }).accept(roundId, `reject-${label.replace(/\W+/g, '-')}`);
            expect(retry.body.stage, label).toBe('failed');
            expect((await admin `select id from exposure_events where round_id=${roundId}`).length, label).toBe(1);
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
    // #1578: a participant withdraws while the round is being accepted. What was possibly disclosed stays charged; nothing later happens.
    for (const [point, expected] of Object.entries({
        'before the request': { error: 'frozen_roster_requires_review', epsilon: 0, effects: [], exposures: 0 },
        'before the budget is charged': { error: 'context_or_roster_changed', epsilon: 0, effects: [], exposures: 0 },
        'during preparation': { error: 'context_or_roster_changed', epsilon: 0.5, effects: ['prepare', 'verify', 'evaluate'], exposures: 1 },
        'during evaluation': { error: 'context_or_roster_changed', epsilon: 0.5, effects: ['prepare', 'verify', 'evaluate'], exposures: 1 },
        'during publication': { error: 'context_or_roster_changed_exposure_retained', epsilon: 0.5, effects: ['prepare', 'verify', 'evaluate', 'publish'], exposures: 1 },
        'after acceptance': { error: undefined, epsilon: 0.5, effects: ['prepare', 'verify', 'evaluate', 'publish'], exposures: 1 },
    }))
        it(`a participant that withdraws ${point} is not used again and its exposure is not refunded`, async () => {
            const operator = { userId: randomUUID(), organizationId: org, subject: `github|${randomInt(10_000, 2_000_000_000)}`, email: `${randomUUID()}@example.test`, role: 'developer' };
            await admin `insert into users(id,email,display_name,identity_subject) values(${operator.userId},${operator.email},'Operator',${operator.subject})`;
            await admin `insert into memberships(organization_id,user_id,role) values(${org},${operator.userId},'developer')`;
            const { roundId, modelId } = await seedSignedRound(operator.subject), performed: string[] = [];
            const withdraw = () => admin `update participants set status='suspended' where id=(select participant_id from round_roster where round_id=${roundId} order by participant_id limit 1)`;
            const driver = new class extends BackendFixture {
                async perform(kind: EffectKind, input: Record<string, unknown>, key: string) {
                    performed.push(kind);
                    if (point === { prepare: 'during preparation', verify: '', evaluate: 'during evaluation', publish: 'during publication' }[kind]) await withdraw();
                    return super.perform(kind, input, key);
                }
            }();
            driver.approved = true;
            driver.verifyPatch = { prover: 'ezkl' }; // A made-up pass: no proof is produced or checked here.
            let clock = Date.now(), stop = point === 'before the budget is charged';
            const accept = () => acceptanceCoordinator(repo, org, false, operator, { driver, now: () => clock, fault: at => { if (stop && at === 'after_intent_commit') { stop = false; throw new Error('worker lost'); } } }).accept(roundId, `withdraw-${roundId}`);
            if (point === 'before the request') await withdraw();
            if (stop) {
                await expect(accept()).rejects.toThrow('worker lost');
                await withdraw();
                clock += 60001;
            }
            const first = await accept();
            if (point === 'after acceptance') await withdraw();
            const again = await accept(), completed = point === 'after acceptance';
            expect([first.status, first.body.error]).toEqual([completed ? 200 : 409, expected.error]);
            expect(again).toEqual(first); // The same receipt or refusal, with nothing repeated.
            expect(performed).toEqual(expected.effects);
            const [budget] = await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`;
            const count = async (table: string) => (await admin `select id from ${admin(table)} where round_id=${roundId}`).length;
            expect([budget?.epsilon_spent, await count('exposure_events'), await count('proof_artifacts'), await count('aggregation_commitments')]).toEqual([expected.epsilon, expected.exposures, completed ? 1 : 0, completed ? 1 : 0]);
            // The contributions and the frozen cohort stay on record.
            expect([await count('client_updates'), (await admin `select participant_id from round_roster where round_id=${roundId}`).length]).toEqual([3, 3]);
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
    // #78: the canonical round's aggregate commitment is a SHA-256 over commitment strings, not secure aggregation.
    // Outside explicit simulation, a backend that returns a simulated (placeholder) preparation for it is refused
    // before any verifier is asked, and nothing is accepted, published or refunded.
    it('refuses a simulated placeholder preparation in an approved context before verification', async () => {
        const operator = { userId: randomUUID(), organizationId: org, subject: `github|${8000 + Math.floor(Math.random() * 1000)}`, email: 'placeholder-operator@example.test', role: 'developer' };
        await admin `insert into users(id,email,display_name,identity_subject) values(${operator.userId},${operator.email},'Operator',${operator.subject})`;
        await admin `insert into memberships(organization_id,user_id,role) values(${org},${operator.userId},'developer')`;
        const { roundId, modelId } = await seedSignedRound(operator.subject), driver = new BackendFixture(), kinds: EffectKind[] = [];
        driver.approved = true;
        const perform = driver.perform.bind(driver);
        driver.perform = async (kind, input, key) => { kinds.push(kind); const output = await perform(kind, input, key); return kind === 'prepare' ? { ...output, simulated: true } : output; };
        const accept = () => acceptanceCoordinator(repo, org, false, operator, { driver }).accept(roundId, 'placeholder-preparation');
        const result = await accept();
        expect(result.status).toBe(503);
        expect(result.body).toMatchObject({ stage: 'failed', error: 'preparation_rejected', reviewRequired: true });
        expect(kinds).toEqual(['prepare']);
        expect((await admin `select id from proof_artifacts where round_id=${roundId}`).length).toBe(0);
        expect((await admin `select id from aggregation_commitments where round_id=${roundId}`).length).toBe(0);
        expect((await admin `select status from training_rounds where id=${roundId}`)[0].status).not.toBe('completed');
        // The preparation may already have disclosed inputs, so its conservative charge is retained, once.
        expect((await admin `select id from exposure_events where round_id=${roundId}`).length).toBe(1);
        expect((await admin `select epsilon_spent from privacy_budgets where model_id=${modelId}`)[0].epsilon_spent).toBe(0.5);
        const retry = await accept();
        expect(retry.body).toMatchObject({ stage: 'failed', error: 'preparation_rejected' });
        expect(kinds).toEqual(['prepare']);
        expect((await admin `select id from exposure_events where round_id=${roundId}`).length).toBe(1);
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
