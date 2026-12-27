import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../../apps/api/src/index.js';
import type { Principal } from '../../../apps/api/src/authorization.js';
import { checkContribution, signingBytes, type Contribution } from '../../../apps/api/src/contributions.js';
import { listenForVerifierFixture } from '../../../apps/api/src/fixtures/verifier-broker-listener.js';
import {
    createGenuineVerifier,
    type NumericVerifierOptions,
} from '../../../apps/api/src/genuine-verifier.js';
import { createRuntime } from '../../../apps/api/src/runtime.js';
import { canonicalStatementDigest } from '../../schemas/src/service-contracts.js';
import {
    expectedContextDigestV2,
    GenuineVerifierErrorV2,
    GenuineVerifyRequestV2,
    VerifierKeyContextV2,
} from '../../schemas/src/verifier-contracts-v2.js';
import { postgresRepository } from '../src/repository.js';

const databaseUrl = process.env.TEST_NATIVE_VERIFIER_DATABASE_URL;
const binary = process.env.TEST_NATIVE_VERIFIER_BIN;
const sourceRevision = process.env.TEST_NATIVE_VERIFIER_SOURCE_REVISION;
const serviceToken = randomBytes(32).toString('hex');
const brokerToken = randomBytes(32).toString('hex');
const organizationId = randomUUID();
const principal: Principal = {
    organizationId,
    userId: randomUUID(),
    subject: 'github|401',
    email: 'native-verifier@example.test',
    role: 'admin',
};
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const authorization = (token: string) => ({ Authorization: `Bearer ${token}` });
const verifyPath = '/v2/verify/numeric-statement';
const keyPath = '/v2/key-context';

function closeListener(server: ReturnType<typeof listenForVerifierFixture>) {
    return new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
    });
}

async function ephemeralPort() {
    const listener = createServer();
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const { port } = listener.address() as AddressInfo;
    listener.close();
    await once(listener, 'close');
    return port;
}

describe.skipIf(process.env.TEST_NATIVE_VERIFIER_REQUIRED !== '1')('native verifier v2 with PostgreSQL broker', () => {
    let db: ReturnType<typeof postgres>;
    let repository: ReturnType<typeof postgresRepository>;
    let broker: ReturnType<typeof listenForVerifierFixture> | undefined;
    let brokerApp: ReturnType<typeof createApp>;
    let brokerPort: number;
    let nativePort: number;
    let native: ChildProcess | undefined;
    let options: NumericVerifierOptions;
    let service: ReturnType<typeof createGenuineVerifier>;
    let providerCalls = 0;
    let roundId: string;
    let roundPolicyHash: string;
    let contributionSigner: { id: string; privateKey: KeyObject };
    let statement: GenuineVerifyRequestV2['statement'];
    let clockOffset = 0;

    const brokerUrl = (id: string) => `http://127.0.0.1:${brokerPort}/internal/verifier/admissions/${id}`;
    const request = (path: string, token = serviceToken, body?: unknown) =>
        fetch(options.origin + path, {
            headers: {
                ...authorization(token),
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            },
            method: body === undefined ? 'GET' : 'POST',
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(32_000),
        });

    async function startNative() {
        let logs = '';
        native = spawn(binary!, [], {
            env: {
                ...process.env,
                GEFI_GENUINE_VERIFIER_MODE: 'research_loopback',
                ZK_VERIFIER_BIND: `127.0.0.1:${nativePort}`,
                GEFI_VERIFIER_SERVICE_TOKEN: serviceToken,
                GEFI_VERIFIER_BROKER_TOKEN: brokerToken,
                GEFI_VERIFIER_BROKER_URL: `http://127.0.0.1:${brokerPort}/`,
                GEFI_VERIFIER_SOURCE_REVISION: sourceRevision,
            },
            stdio: ['ignore', 'ignore', 'pipe'],
        });
        let spawnError: Error | undefined;
        native.on('error', error => { spawnError = error; });
        native.stderr!.on('data', chunk => { logs = (logs + chunk).slice(-4096); });
        const until = Date.now() + 45_000;
        while (Date.now() < until) {
            if (spawnError) throw spawnError;
            if (native.exitCode !== null || native.signalCode !== null) break;
            const response = await fetch(options.origin + '/health', {
                signal: AbortSignal.timeout(500),
            }).catch(() => undefined);
            if (response?.ok && logs.includes('gefi-zk-verifier listening on')) {
                const key = await request(keyPath);
                expect(key.status).toBe(200);
                return VerifierKeyContextV2.parse(await key.json());
            }
            await delay(50);
        }
        throw new Error(`Native verifier startup failed: ${logs}`);
    }

    async function stopNative() {
        if (!native?.pid || native.exitCode !== null || native.signalCode !== null) return;
        const child = native;
        const stopped = once(child, 'exit');
        const force = setTimeout(() => child.kill('SIGKILL'), 3_000);
        child.kill('SIGTERM');
        try {
            await stopped;
        } finally {
            clearTimeout(force);
        }
    }

    async function issue() {
        const admission = await service.issue({
            principal,
            roundId,
            statement,
            authorizationExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        });
        const [row] = await db`select request from verifier_admissions where id = ${admission.admissionContextId}`;
        return { admission, wire: GenuineVerifyRequestV2.parse(row.request) };
    }

    async function expectNativeError(http: Response, status: number, code: string) {
        const envelope = GenuineVerifierErrorV2.parse(await http.json());
        expect(http.status, envelope.code).toBe(status);
        expect(envelope).toMatchObject({ verified: false, code });
    }

    beforeAll(async () => {
        if (!databaseUrl || !binary || !sourceRevision?.match(/^[0-9a-f]{40}$/)) {
            throw new Error('Live verifier requires an isolated PostgreSQL database, native binary, and source revision');
        }
        const target = new URL(databaseUrl);
        if (target.hostname !== '127.0.0.1' || target.pathname !== '/gefi_native_verifier_test') {
            throw new Error('Refusing to migrate outside the dedicated loopback fixture database');
        }
        db = postgres(databaseUrl);
        await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
        await db`insert into organizations(id,name,slug) values (${organizationId},'Native fixtures','native-fixtures')`;
        await db`insert into users(id,email,display_name,identity_subject)
            values (${principal.userId},${principal.email},'Native fixture',${principal.subject})`;
        await db`insert into memberships(organization_id,user_id,role)
            values (${organizationId},${principal.userId},'admin')`;

        const security = {
            mode: 'authenticated', identityEnvironment: 'dev',
            audience: 'native-fixture',
            verifyIdentity: async () => ({
                active: true,
                credential_type: 'user',
                claims: {
                    iss: 'https://github.com',
                    sub: principal.subject,
                    aud: 'native-fixture',
                    iat: Math.floor(Date.now() / 1000) - 1,
                    exp: Math.floor(Date.now() / 1000) + 120,
                },
            }),
        } satisfies Parameters<typeof createApp>[2];
        nativePort = await ephemeralPort();
        options = {
            origin: `http://127.0.0.1:${nativePort}`,
            researchLocal: true,
            serviceToken,
            admissionToken: brokerToken,
            now: () => Date.now() + clockOffset,
            fetch: (input, init) => {
                providerCalls++;
                return fetch(input, init);
            },
            resolveModelContext: () => ({
                projectId: 'native-fixture-project',
                modelVersionId: 'a'.repeat(64),
                parent: { kind: 'root' },
            }),
        };
        const runtime = createRuntime({
            ...process.env,
            GEFI_MODE: 'demo',
            DATABASE_URL: databaseUrl,
            GEFI_ORGANIZATION_ID: organizationId,
        }, security, undefined, undefined, undefined, options);
        if (!runtime.verifier) throw new Error('canonical numeric verifier composition is unavailable');
        repository = runtime.repository;
        brokerApp = runtime.app;
        service = runtime.verifier;
        broker = listenForVerifierFixture(brokerApp);
        await once(broker, 'listening');
        brokerPort = (broker.address() as AddressInfo).port;
        await startNative();

        const post = async (path: string, body: unknown) => {
            const response = await brokerApp.request('/v1' + path, {
                method: 'POST',
                headers: { ...authorization('gho_nativefixture'), 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            expect(response.status).toBe(201);
            return response.json();
        };
        const model = await post('/models', { organizationId, name: 'Public native fixture' });
        const approvedParticipantIds = [];
        for (let i = 0; i < 3; i++) {
            const id = randomUUID();
            const { privateKey, publicKey } = generateKeyPairSync('ed25519');
            const key = publicKey.export({ format: 'pem', type: 'spki' }).toString();
            if (i === 0) contributionSigner = { id, privateKey };
            await db`insert into participants(id,organization_id,display_name,public_key)
                values (${id},${organizationId},'Public native fixture',${key})`;
            approvedParticipantIds.push(id);
        }
        const round = await post('/federation/rounds', {
            modelId: model.id,
            modelVersionHash: 'a'.repeat(64),
            approvedParticipantIds,
        });
        roundId = round.id;
        roundPolicyHash = round.policyHash;
        const fixtures = JSON.parse(await readFile(
            new URL('../../../contracts/v2/fixtures.json', import.meta.url), 'utf8',
        )) as Array<{ name: string; value: unknown }>;
        const fixture = fixtures.find(item => item.name === 'structural-request-no-proof-claim');
        statement = GenuineVerifyRequestV2.parse(fixture?.value).statement;
        console.info('PostgreSQL', (await db`show server_version`)[0].server_version, 'native revision', sourceRevision);
    });

    afterAll(async () => {
        await stopNative();
        if (broker?.listening) await closeListener(broker);
        await Promise.all([repository?.close(), db?.end()]);
    });

    it('rechecks revoked membership before requesting native key or proof work', async () => {
        const before = providerCalls;
        await db`delete from memberships where organization_id = ${organizationId} and user_id = ${principal.userId}`;
        try {
            await expect(issue()).rejects.toThrow('membership_required');
            expect(providerCalls).toBe(before);
        } finally {
            await db`insert into memberships (organization_id, user_id, role)
                values (${organizationId}, ${principal.userId}, 'admin')`;
        }
    });

    it('proves and binds a real receipt, retains one pass across client reconnect, and leaves the round unaccepted', async () => {
        const { admission, wire } = await issue();
        const id = admission.admissionContextId;
        const result = await service.verify(id, principal);
        const proof = Buffer.from(wire.proof.bytes, 'base64');
        expect(proof).toHaveLength(128);
        expect(proof.some(byte => byte !== 0)).toBe(true);
        expect(result).toMatchObject({
            status: 'passed',
            verified: true,
            reason: 'verified_numeric_statement',
            requestId: wire.requestId,
            proofDigest: sha256(proof),
            proofByteLength: 128,
            statementDigest: await canonicalStatementDigest(statement),
            expectedContextDigest: await expectedContextDigestV2(wire.expected),
            key: wire.expected.key,
            verifierSourceRevision: sourceRevision,
            verificationScope: 'numeric_statement_only',
            applicationBinding: 'not_proven',
        });
        expect(admission.proofDigest).toBe(sha256(proof));
        const reopened = postgresRepository(databaseUrl!);
        try {
            expect(await createGenuineVerifier(reopened, organizationId, options).verify(id, principal)).toEqual(result);
        } finally {
            await reopened.close();
        }
        const receipts = await db`select status, result from numeric_verifications where admission_id = ${id}`;
        expect([...receipts]).toEqual([{ status: 'passed', result }]);
        expect((await db`select status from training_rounds where id = ${roundId}`)[0].status).toBe('enrolling');
        expect(await db`select id from proof_artifacts where round_id = ${roundId}`).toHaveLength(0);
    });

    it('rejects a bad contribution signature even when the same round has a valid native numeric proof', async () => {
        const { admission, wire } = await issue();
        const result = await service.verify(admission.admissionContextId, principal);
        expect(result).toMatchObject({
            status: 'passed',
            verified: true,
            proofDigest: sha256(Buffer.from(wire.proof.bytes, 'base64')),
            verificationScope: 'numeric_statement_only',
            applicationBinding: 'not_proven',
        });

        const { application } = wire.expected;
        const payload: Omit<Contribution, 'signature'> = {
            organizationId,
            participantId: contributionSigner.id,
            roundId: application.roundId,
            modelId: application.modelId,
            modelVersionHash: application.modelVersionId,
            policyHash: roundPolicyHash,
            updateCommitment: sha256(Buffer.from('public fixture update')),
            datasetSnapshotCommitment: sha256(Buffer.from('public fixture snapshot')),
            contributionDigest: admission.proofDigest,
            maskedUpdateUri: 'r2://fixture/signed-contribution',
            dpApplied: true,
            signedAt: new Date(Date.now() - 1000).toISOString(),
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
        };
        const participantAuthorization = 'Participant ' + contributionSigner.id;
        const signature = sign(null, signingBytes(payload), contributionSigner.privateKey);
        // A read-only control confirms the same metadata passes the real validator with the enrolled key.
        const control = await repository.transaction(organizationId, async state =>
            checkContribution(state, organizationId, roundId, participantAuthorization, {
                ...payload, signature: signature.toString('base64'),
            }));
        expect(control.input.contributionDigest).toBe(admission.proofDigest);
        expect(control.existing).toBeUndefined();

        signature[0] ^= 1;
        const rejected = await fetch(
            'http://127.0.0.1:' + brokerPort + '/v1/federation/rounds/' + roundId + '/updates',
            {
                method: 'POST',
                headers: { Authorization: participantAuthorization, 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, signature: signature.toString('base64') }),
                signal: AbortSignal.timeout(5000),
            },
        );
        expect(rejected.status).toBe(403);
        expect(await rejected.json()).toEqual({ error: 'invalid_contribution' });

        expect(await service.verify(admission.admissionContextId, principal)).toEqual(result);
        const numeric = await db`select status, result from numeric_verifications
            where admission_id = ${admission.admissionContextId}`;
        expect([...numeric]).toEqual([{ status: 'passed', result }]);
        expect((await db`select status from training_rounds where id = ${roundId}`)[0].status).toBe('enrolling');
        expect(await db`select id from client_updates where round_id = ${roundId}`).toHaveLength(0);
        expect(await db`select id from update_commitments where round_id = ${roundId}`).toHaveLength(0);
        expect(await db`select id from round_operations where round_id = ${roundId}`).toHaveLength(0);
        expect(await db`select id from proof_artifacts where round_id = ${roundId}`).toHaveLength(0);
    });

    it('separates service and broker credentials and detects altered proof bytes and claimed context', async () => {
        const { admission, wire } = await issue();
        await expectNativeError(await request(keyPath, brokerToken), 401, 'unauthorized');
        await expectNativeError(await request(verifyPath, brokerToken, wire), 401, 'unauthorized');
        await expectNativeError(await fetch(brokerUrl(admission.admissionContextId), {
            headers: authorization(serviceToken),
        }), 401, 'unauthorized');
        const proof = Buffer.from(wire.proof.bytes, 'base64');
        proof[0] ^= 1;
        await expectNativeError(await request(verifyPath, serviceToken, {
            ...wire, proof: { encoding: 'base64', bytes: proof.toString('base64') },
        }), 422, 'artifact_mismatch');
        const changed = structuredClone(wire);
        changed.expected.application.projectId = 'different-project';
        await expectNativeError(await request(verifyPath, serviceToken, changed), 422, 'context_mismatch');
    });

    const statementChanges: Record<string, (value: GenuineVerifyRequestV2['statement']) => void> = {
        output: value => { value.output = (BigInt(value.output) + 1n).toString(); },
        count: value => { value.clients[0].count += 1; },
        weight: value => { value.weight = (BigInt(value.weight) + 1n).toString(); },
    };
    it.each(Object.entries(statementChanges))(
        'persists statement_mismatch and native proof_rejected separately for altered %s',
        async (_field, change) => {
            const { admission, wire } = await issue();
            const originalId = admission.admissionContextId;

            async function admitNegativeFixture(rebindStatement: boolean) {
                // Use a new immutable fixture row for each controlled failure.
                const expected = structuredClone(wire);
                const id = randomUUID();
                expected.requestId = randomUUID();
                expected.expected.admissionContextId = id;
                change(expected.statement);
                if (rebindStatement) {
                    expected.expected.statementDigest = await canonicalStatementDigest(expected.statement);
                }
                await repository.transaction(organizationId, async state => {
                    const original = state.verifierAdmissions.find(row => row.id === originalId)!;
                    state.verifierAdmissions.push({ ...original, id, request: expected });
                });
                return { id, expected };
            }

            const mismatched = await admitNegativeFixture(false);
            const mismatch = await service.verify(mismatched.id, principal);
            expect(mismatch).toMatchObject({
                status: 'failed', verified: false, code: 'statement_mismatch',
            });

            const rebound = await admitNegativeFixture(true);
            const rejected = await service.verify(rebound.id, principal);
            expect(rejected).toMatchObject({
                status: 'failed',
                verified: false,
                reason: 'proof_rejected',
                statementDigest: rebound.expected.expected.statementDigest,
                proofDigest: admission.proofDigest,
                applicationBinding: 'not_proven',
            });
            for (const [id, result] of [[mismatched.id, mismatch], [rebound.id, rejected]] as const) {
                const rows = await db`select status, result from numeric_verifications where admission_id = ${id}`;
                expect([...rows]).toEqual([{ status: 'failed', result }]);
            }
        },
    );

    it('rejects revoked admissions at the real broker and native verifier', async () => {
        const { admission, wire } = await issue();
        await service.revoke(admission.admissionContextId, principal);
        await expectNativeError(await fetch(brokerUrl(admission.admissionContextId), {
            headers: authorization(brokerToken),
        }), 409, 'context_mismatch');
        await expectNativeError(await request(verifyPath, serviceToken, wire), 422, 'context_mismatch');
    });

    it('propagates broker deadline expiry through the native HTTP verifier', async () => {
        const { admission, wire } = await issue();
        clockOffset = 61_000;
        try {
            await expectNativeError(await fetch(brokerUrl(admission.admissionContextId), {
                headers: authorization(brokerToken),
            }), 503, 'deadline_exceeded');
            await expectNativeError(await request(verifyPath, serviceToken, wire), 503, 'deadline_exceeded');
        } finally {
            clockOffset = 0;
        }
    });

    it('persists blocked status during a real broker outage and verifies after recovery', async () => {
        const { admission } = await issue();
        await closeListener(broker!);
        try {
            const result = await service.verify(admission.admissionContextId, principal);
            expect(result).toMatchObject({ status: 'blocked', verified: false, code: 'backend_unavailable' });
        } finally {
            broker = listenForVerifierFixture(brokerApp, brokerPort);
            await once(broker, 'listening');
        }
        expect(await service.verify(admission.admissionContextId, principal)).toMatchObject({
            status: 'passed', verified: true,
        });
        const rows = await db`select status from numeric_verifications where admission_id = ${admission.admissionContextId}`;
        expect(rows.map(row => row.status).sort()).toEqual(['blocked', 'passed']);
    });

    it('blocks old receipts after a native process restart and verifies only fresh admissions on the new key', async () => {
        const { admission, wire } = await issue();
        expect(await service.verify(admission.admissionContextId, principal)).toMatchObject({ status: 'passed' });
        await stopNative();
        const freshKey = await startNative();
        expect(freshKey.keyContextId).not.toBe(wire.expected.key.keyContextId);
        await expectNativeError(await request(verifyPath, serviceToken, wire), 503, 'key_context_unavailable');
        expect(await service.verify(admission.admissionContextId, principal)).toMatchObject({
            status: 'blocked', verified: false, code: 'key_context_unavailable',
        });
        const historical = await db`select status from numeric_verifications where admission_id = ${admission.admissionContextId}`;
        expect(historical.map(row => row.status).sort()).toEqual(['blocked', 'passed']);
        const fresh = await issue();
        expect(fresh.wire.expected.key).toEqual(freshKey);
        expect(await service.verify(fresh.admission.admissionContextId, principal)).toMatchObject({
            status: 'passed', verified: true,
        });
    });
    // #80 one-at-a-time negatives through the actual native HTTP route. Each case names the boundary that rejects it:
    // native admission (the broker-authorized expected context, request id and key), native artifact/statement checks,
    // request validation, or the TypeScript service recheck before any native work. None publishes an accepted state.
    type Wire = GenuineVerifyRequestV2;
    const claimedContext: Record<string, (wire: Wire) => void> = {
        tenantId: wire => { wire.expected.application.tenantId = 'other-tenant'; },
        modelId: wire => { wire.expected.application.modelId = 'other-model'; },
        modelVersionId: wire => { wire.expected.application.modelVersionId = 'b'.repeat(64); },
        roundId: wire => { wire.expected.application.roundId = 'other-round'; },
        parent: wire => { wire.expected.application.parent = { kind: 'continuation', attemptId: 'forged-parent', artifactDigest: 'c'.repeat(64) }; },
        rosterDigest: wire => { wire.expected.application.rosterDigest = 'd'.repeat(64); },
        policyDigest: wire => { wire.expected.application.policyDigest = 'e'.repeat(64); },
        admissionContextId: wire => { wire.expected.admissionContextId = randomUUID(); },
    };
    it.each(Object.entries(claimedContext))(
        'native admission rejects a claimed %s that differs from the broker-authorized context',
        async (_field, change) => {
            const { wire } = await issue();
            const forged = structuredClone(wire);
            change(forged);
            // An admission id the broker does not hold, or any field it did not authorize, is a context mismatch.
            await expectNativeError(await request(verifyPath, serviceToken, forged), 422, 'context_mismatch');
            // The untouched request still verifies, so the rejection is the claimed field alone.
            expect((await request(verifyPath, serviceToken, wire)).status).toBe(200);
        },
    );

    it('rejects a replayed request id and a substituted artifact even when its digest is rewritten', async () => {
        const first = await issue();
        const second = await issue();
        // The other admission's request id under this admission's context.
        await expectNativeError(await request(verifyPath, serviceToken, { ...first.wire, requestId: second.wire.requestId }), 422, 'context_mismatch');
        // Proof bytes from another genuine admission: the expected artifact digest no longer matches.
        const substituted = { ...first.wire, proof: second.wire.proof };
        const sameBytes = second.wire.proof.bytes === first.wire.proof.bytes;
        if (!sameBytes) await expectNativeError(await request(verifyPath, serviceToken, substituted), 422, 'artifact_mismatch');
        // Rewriting the claimed artifact digest to match is a change to the broker-authorized context.
        const rewritten = structuredClone(substituted);
        rewritten.expected.proofArtifact.sha256 = sha256(Buffer.from(second.wire.proof.bytes, 'base64'));
        await expectNativeError(await request(verifyPath, serviceToken, rewritten), 422, 'context_mismatch');
    });

    it('rejects a rogue verifying key and forged key identity metadata', async () => {
        const { wire } = await issue();
        const rogue = structuredClone(wire);
        rogue.expected.key = { ...rogue.expected.key, verifyingKeyDigest: 'f'.repeat(64) };
        await expectNativeError(await request(verifyPath, serviceToken, rogue), 422, 'context_mismatch');
        const forgedId = structuredClone(wire);
        forgedId.expected.key = { ...forgedId.expected.key, keyContextId: 'forged-key-context' };
        await expectNativeError(await request(verifyPath, serviceToken, forgedId), 422, 'context_mismatch');
        // A caller cannot present a verified flag or extra claims: the strict request schema refuses them.
        await expectNativeError(await request(verifyPath, serviceToken, { ...wire, verified: true }), 422, 'validation_failed');
    });

    it('rejects malformed, truncated, oversized and unsupported-relation requests before native verification', async () => {
        const { wire } = await issue();
        const proof = wire.proof.bytes;
        const cases: Array<[string, unknown, number, string]> = [
            ['truncated proof', { ...wire, proof: { ...wire.proof, bytes: proof.slice(0, 168) + '====' } }, 422, 'validation_failed'],
            ['non-base64 proof', { ...wire, proof: { ...wire.proof, bytes: '*' + proof.slice(1) } }, 422, 'validation_failed'],
            ['missing statement', { ...wire, statement: undefined }, 422, 'validation_failed'],
            ['unsupported relation', { ...wire, relation: 'fzknum-2.0.0' }, 503, 'unsupported_relation'],
        ];
        for (const [name, body, status, code] of cases) {
            const http = await request(verifyPath, serviceToken, body);
            const envelope = GenuineVerifierErrorV2.parse(await http.json());
            expect([http.status, envelope.code], name).toEqual([status, code]);
            expect(envelope.verified).toBe(false);
        }
        const notJson = await fetch(options.origin + verifyPath, {
            method: 'POST', headers: { ...authorization(serviceToken), 'Content-Type': 'application/json' }, body: '{"schemaVersion":',
        });
        expect(notJson.status).toBe(422);
        expect(GenuineVerifierErrorV2.parse(await notJson.json())).toMatchObject({ verified: false, code: 'validation_failed' });
        const oversized = await fetch(options.origin + verifyPath, {
            method: 'POST', headers: { ...authorization(serviceToken), 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...wire, padding: 'x'.repeat(32 * 1024) }),
        });
        // The 16 KiB body limit refuses the request before parsing; nothing is verified.
        expect([413, 422]).toContain(oversized.status);
        expect(await oversized.text()).not.toContain('"verified":true');
    });

    it('rejects a changed roster at the service recheck without starting native verification', async () => {
        const { admission } = await issue();
        const [member] = await db`select participant_id from round_roster where round_id = ${roundId} limit 1`;
        await db`update participants set status = 'suspended' where id = ${member.participant_id}`;
        try {
            const calls = providerCalls;
            const result = await service.verify(admission.admissionContextId, principal);
            expect(result).toMatchObject({ status: 'failed', verified: false, code: 'context_mismatch' });
            expect(providerCalls).toBe(calls);
            const rows = await db`select status from numeric_verifications where admission_id = ${admission.admissionContextId}`;
            expect([...rows].every(row => row.status !== 'passed')).toBe(true);
        } finally {
            await db`update participants set status = 'active' where id = ${member.participant_id}`;
        }
    });
});
