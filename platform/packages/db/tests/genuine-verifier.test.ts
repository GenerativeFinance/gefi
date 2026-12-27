import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID, generateKeyPairSync, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { postgresRepository } from '../src/repository';
import { createApp } from '../../../apps/api/src/index';
import { createGenuineVerifier, registerVerifierAdmissionBroker, type NumericVerifierOptions } from '../../../apps/api/src/genuine-verifier';
import type { Principal } from '../../../apps/api/src/authorization';
import { expectedContextDigestV2, type GenuineVerifyRequestV2 } from '../../schemas/src/verifier-contracts-v2';
const url = process.env.TEST_GENUINE_DATABASE_URL, restore = process.env.RESTORE_GENUINE_DATABASE_URL;
const org = randomUUID(), other = randomUUID(), user = randomUUID(), foreignUser = randomUUID();
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, statement: unknown;
const principal: Principal = { userId: user, organizationId: org, subject: 'github|301', email: 'numeric@example.test', role: 'admin' };
const security = { mode: 'authenticated' as const, identityEnvironment: 'dev', audience: 'numeric-fixture', verifyIdentity: async () => ({ active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: principal.subject, aud: 'numeric-fixture', iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 120 } }) };
async function fixture() {
    let clock = Date.now(), key = { keyContextId: randomUUID(), verifyingKeyDigest: 'b'.repeat(64), provingParametersDigest: 'c'.repeat(64) }, project = 'project-fixture', loseKey = false, rotateDuringProve = false, rotateDuringVerify = false, wrongResponse = false, wrongErrorRequest = false, proofRejected = false, oversized = false;
    let changeProjectAfterVerification = false;
    const app = createApp(repo, org, security), post = async (path: string, body: unknown) => { const response = await app.request('/v1' + path, { method: 'POST', headers: { Authorization: 'Bearer gho_fixture', 'content-type': 'application/json' }, body: JSON.stringify(body) }); expect(response.status).toBe(201); return response.json(); };
    const model = await post('/models', { organizationId: org, name: 'Public numeric fixture' }), participants = [];
    for (let i = 0; i < 3; i++) {
        const id = randomUUID(), pub = generateKeyPairSync('ed25519').publicKey.export({ format: 'pem', type: 'spki' }).toString();
        await db `insert into participants(id,organization_id,display_name,public_key) values(${id},${org},'fixture',${pub})`;
        participants.push(id);
    }
    const round = await post('/federation/rounds', { modelId: model.id, modelVersionHash: 'a'.repeat(64), approvedParticipantIds: participants });
    let service: ReturnType<typeof createGenuineVerifier>;
    const options: NumericVerifierOptions = { origin: 'http://127.0.0.1:18993', researchLocal: true, serviceToken: 'a'.repeat(64), admissionToken: 'b'.repeat(64), now: () => clock, resolveModelContext: () => ({ projectId: project, modelVersionId: round.modelVersionHash, parent: { kind: 'root' } }), fetch: async (input, init) => {
            expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + 'a'.repeat(64));
            const path = new URL(String(input)).pathname;
            if (loseKey)
                return Response.json({ schemaVersion: 'gefi.verifier.v2', requestId: null, status: 'blocked', verified: false, code: 'key_context_unavailable' }, { status: 503 });
            if (path === '/v2/key-context')
                return Response.json(key);
            if (path === '/v2/prove/numeric-statement') {
                expect(JSON.parse(String(init?.body))).toEqual(statement);
                if (rotateDuringProve)
                    key = { ...key, keyContextId: randomUUID() };
                return Response.json({ encoding: 'base64', bytes: Buffer.alloc(128).toString('base64') });
            }
            expect(path).toBe('/v2/verify/numeric-statement');
            const request = JSON.parse(String(init?.body)) as GenuineVerifyRequestV2;
            const trusted = await service.resolve(request.expected.admissionContextId, 'Bearer ' + 'b'.repeat(64));
            expect(request.expected).toEqual(trusted.expected);
            if (wrongErrorRequest) {
                return Response.json({
                    schemaVersion: 'gefi.verifier.v2', requestId: 'foreign-request',
                    status: 'blocked', verified: false, code: 'backend_unavailable',
                }, { status: 503 });
            }
            if (oversized)
                return new Response(' '.repeat(16385));
            const result = { schemaVersion: 'gefi.verifier.v2', requestId: wrongResponse ? 'foreign-request' : request.requestId, backend: 'fzkml_groth16', proofDigest: request.expected.proofArtifact.sha256, proofByteLength: 128, statementDigest: request.expected.statementDigest, expectedContextDigest: await expectedContextDigestV2(request.expected), key, verificationScope: 'numeric_statement_only', applicationBinding: 'not_proven', verifierSourceRevision: 'd'.repeat(40), verifierEnvironmentDigest: 'e'.repeat(64), status: 'passed', verified: true, reason: 'verified_numeric_statement' };
            if (rotateDuringVerify)
                key = { ...key, keyContextId: randomUUID() };
            if (changeProjectAfterVerification)
                project = 'changed-project';
            return Response.json(proofRejected
                ? { ...result, status: 'failed', verified: false, reason: 'proof_rejected' }
                : result);
        } };
    service = createGenuineVerifier(repo, org, options);
    const brokerApp = createApp(repo, org, security);
    registerVerifierAdmissionBroker(brokerApp, service);
    const issue = () => service.issue({ principal, roundId: round.id, statement, authorizationExpiresAt: new Date(clock + 60000).toISOString() });
    return { service, app: brokerApp, issue, model, round, participants, options, advance: (n: number) => { clock += n; }, set: (name: string) => { if (name === 'loseKey')
            loseKey = true; if (name === 'rotateProve')
            rotateDuringProve = true; if (name === 'rotateVerify')
            rotateDuringVerify = true; if (name === 'wrongResponse')
            wrongResponse = true; if (name === 'wrongErrorRequest')
            wrongErrorRequest = true; if (name === 'proofRejected')
            proofRejected = true; if (name === 'oversized')
            oversized = true; if (name === 'changeProjectAfterVerification')
            changeProjectAfterVerification = true; if (name === 'project')
            project = 'changed-project'; } };
}
describe.skipIf(!url || !!restore)('durable verifier-v2 admission and numeric scope', () => {
    beforeAll(async () => { if (!new URL(url!).pathname.endsWith('_test'))
        throw new Error('dedicated *_test database required'); db = postgres(url!); repo = postgresRepository(url!); await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE'); await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) }); await db `insert into organizations(id,name,slug) values(${org},'Numeric fixtures','numeric-fixtures'),(${other},'Foreign numeric fixtures','foreign-numeric-fixtures')`; await db `insert into users(id,email,display_name,identity_subject) values(${user},'numeric@example.test','Numeric','github|301'),(${foreignUser},'foreign-numeric@example.test','Foreign','github|302')`; await db `insert into memberships(organization_id,user_id,role) values(${org},${user},'admin'),(${other},${foreignUser},'admin')`; const fixtures = JSON.parse(await readFile(fileURLToPath(new URL('../../../contracts/v2/fixtures.json', import.meta.url)), 'utf8')); statement = fixtures.find((f: {
        schema: string;
    }) => f.schema === 'Request').value.statement; });
    afterAll(async () => { await repo?.close(); await db?.end(); });
    it('authenticates the private broker independently from user/participant credentials', async () => {
        const f = await fixture(), admission = await f.issue();
        for (const header of [undefined, 'Bearer gho_fixture', 'Bearer service-secret', 'Bearer ' + 'a'.repeat(64)]) {
            const r = await f.app.request('/internal/verifier/admissions/' + admission.admissionContextId, { headers: header ? { Authorization: header } : {} });
            expect(r.status).toBe(401);
            expect(JSON.stringify(await r.json())).not.toContain('expected');
        }
        const valid = await f.app.request('/internal/verifier/admissions/' + admission.admissionContextId, { headers: { Authorization: 'Bearer ' + 'b'.repeat(64) } });
        expect(valid.status).toBe(200);
        const record = await valid.json();
        expect(record.expected.application.tenantId).toBe(org);
        expect(record.expected.application.roundId).toBe(f.round.id);
    });
    it('persists exact public bytes and a numeric-only receipt without completing an application round', async () => {
        const f = await fixture(), admission = await f.issue(), result = await f.service.verify(admission.admissionContextId, principal);
        expect(result.status).toBe('passed');
        expect('verificationScope' in result && result.verificationScope).toBe('numeric_statement_only');
        expect('applicationBinding' in result && result.applicationBinding).toBe('not_proven');
        const [row] = await db `select request from verifier_admissions where id=${admission.admissionContextId}`;
        expect(createHash('sha256').update(Buffer.from(row.request.proof.bytes, 'base64')).digest('hex')).toBe(admission.proofDigest);
        expect((await db `select status from training_rounds where id=${f.round.id}`)[0].status).toBe('enrolling');
        expect((await db `select id from proof_artifacts where round_id=${f.round.id}`).length).toBe(0);
    });
    it('rejects a rebound verifier response rather than trusting a success flag', async () => { const f = await fixture(), admission = await f.issue(); f.set('wrongResponse'); const result = await f.service.verify(admission.admissionContextId, principal); expect(result.status).toBe('failed'); expect('code' in result && result.code).toBe('context_mismatch'); });
    it('keeps a fresh proof rejection distinct from an earlier passing receipt', async () => {
        const f = await fixture();
        const admission = await f.issue();
        const id = admission.admissionContextId;
        expect((await f.service.verify(id, principal)).status).toBe('passed');
        f.set('proofRejected');
        const rejection = await f.service.verify(id, principal);
        expect(rejection).toMatchObject({ status: 'failed', verified: false, reason: 'proof_rejected' });
        const records = await db`select status, result from numeric_verifications where admission_id = ${id}`;
        expect(records.map(record => record.status).sort()).toEqual(['failed', 'passed']);
        expect(records.find(record => record.status === 'failed')?.result).toEqual(rejection);
    });
    it('classifies a non-2xx verifier error for a different request as a context mismatch', async () => {
        const f = await fixture();
        const admission = await f.issue();
        f.set('wrongErrorRequest');
        expect(await f.service.verify(admission.admissionContextId, principal)).toMatchObject({
            requestId: admission.requestId, status: 'failed', verified: false, code: 'context_mismatch',
        });
    });
    it('does not issue an admission when the resident key changes during proof preparation', async () => { const f = await fixture(); f.set('rotateProve'); await expect(f.issue()).rejects.toThrow('key_context_unavailable'); expect((await db `select id from verifier_admissions where round_id=${f.round.id}`).length).toBe(0); });
    it('blocks previous evidence after active key context loss, including a retained prior numeric receipt', async () => { const f = await fixture(), admission = await f.issue(); expect((await f.service.verify(admission.admissionContextId, principal)).status).toBe('passed'); f.set('loseKey'); const result = await f.service.verify(admission.admissionContextId, principal); expect(result.status).toBe('blocked'); expect('code' in result && result.code).toBe('key_context_unavailable'); });
    it('rechecks active native key after verification and preserves the distinct observed outcome', async () => { const f = await fixture(), admission = await f.issue(); f.set('rotateVerify'); expect((await f.service.verify(admission.admissionContextId, principal)).status).toBe('blocked'); const [record] = await db `select result,observation from numeric_verifications where admission_id=${admission.admissionContextId}`; expect(record.result.status).toBe('blocked'); expect(record.observation.status).toBe('passed'); });
    it('retains the numeric observation when the application context changes before commit', async () => {
        const f = await fixture();
        const admission = await f.issue();
        f.set('changeProjectAfterVerification');
        const result = await f.service.verify(admission.admissionContextId, principal);
        expect(result).toMatchObject({ status: 'failed', code: 'context_mismatch' });
        const rows = await db`select status, result, observation from numeric_verifications where admission_id=${admission.admissionContextId}`;
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ status: 'failed', result, observation: { status: 'passed' } });
        expect((await db`select id from proof_artifacts where round_id=${f.round.id}`).length).toBe(0);
    });
    it('invalidates broker context after project/policy or enrolled-key change', async () => {
        for (const change of ['project', 'roster']) {
            const f = await fixture(), admission = await f.issue();
            if (change === 'project')
                f.set('project');
            else
                await db `update participants set status='suspended' where id=${f.participants[0]}`;
            await expect(f.service.resolve(admission.admissionContextId, 'Bearer ' + 'b'.repeat(64))).rejects.toThrow('context_mismatch');
            expect((await f.service.verify(admission.admissionContextId, principal)).status).toBe('failed');
        }
    });
    it('retains revocation and expiry across repository reconnect', async () => {
        const f = await fixture(), admission = await f.issue();
        await f.service.revoke(admission.admissionContextId, principal);
        await repo.close();
        repo = postgresRepository(url!);
        const resumed = createGenuineVerifier(repo, org, f.options);
        await expect(resumed.resolve(admission.admissionContextId, 'Bearer ' + 'b'.repeat(64))).rejects.toThrow('context_mismatch');
        const g = await fixture(), second = await g.issue();
        g.advance(60001);
        expect((await g.service.verify(second.admissionContextId, principal)).status).toBe('blocked');
    });
    it('denies cross-tenant users and unconfigured/missing private transport', async () => {
        const f = await fixture(), admission = await f.issue(), foreign = { ...principal, userId: foreignUser, organizationId: other, subject: 'github|302' };
        expect((await f.service.verify(admission.admissionContextId, foreign)).status).toBe('failed');
        const absent = createGenuineVerifier(repo, org, { ...f.options, serviceToken: '' });
        await expect(absent.issue({ principal, roundId: f.round.id, statement, authorizationExpiresAt: new Date(Date.now() + 60000).toISOString() })).rejects.toThrow('backend_unavailable');
    });
    it('rejects oversized response bodies and protects immutable admission/result records', async () => {
        const f = await fixture(), admission = await f.issue();
        f.set('oversized');
        expect((await f.service.verify(admission.admissionContextId, principal)).status).toBe('blocked');
        await expect(db `update verifier_admissions set application_hash=${'f'.repeat(64)}`).rejects.toMatchObject({ code: '23514' });
        await expect(db `delete from numeric_verifications`).rejects.toMatchObject({ code: '23514' });
    });
});
describe.skipIf(!url || !restore)('restored numeric verification metadata', () => {
    it('retains public proof bytes, immutable admissions, revocations and distinct blocked/observed outcomes', async () => {
        const source = postgresRepository(url!), target = postgresRepository(restore!), db = postgres(restore!);
        try {
            const [tenant] = await db `select id from organizations where slug='numeric-fixtures'`;
            const normalize = (s: import('../src/index').MemoryStore) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...v].sort((a, b) => String((a as {
                    id: string;
                }).id).localeCompare(String((b as {
                    id: string;
                }).id)))]));
            const expected = await source.transaction(tenant.id, async (s) => normalize(s)), actual = await target.transaction(tenant.id, async (s) => { expect(s.verifierAdmissions.length).toBeGreaterThan(0); expect(s.numericVerifications.some(v => v.status === 'passed')).toBe(true); expect(s.numericVerifications.some(v => v.status === 'blocked')).toBe(true); expect(s.verifierRevocations.length).toBeGreaterThan(0); return normalize(s); });
            expect(actual).toEqual(expected);
        }
        finally {
            await source.close();
            await target.close();
            await db.end();
        }
    });
});
