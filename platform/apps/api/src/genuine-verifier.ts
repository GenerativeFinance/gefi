import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Hono } from 'hono';
import type { MemoryStore, Repository, VerifierAdmission } from '@gefi/db';
import { PublicStatementSchema, canonicalStatementDigest } from '@gefi/schemas';
import { VERIFIER_V2, VerifierKeyContextV2, ApplicationContextV2, GenuineVerifyRequestV2, GenuineVerifyResultV2, GenuineVerifierErrorV2, admitGenuineVerifyRequestV2, bindGenuineVerifyResultV2, type TrustedVerifierAdmissionV2 } from '@gefi/schemas/verifier-v2';
import { canonical } from '@gefi/schemas/domain/common';
import { AccessError, currentPrincipal, type Principal } from './authorization.js';
import type { AppEnv } from './index.js';
const digest = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
const proofSchema = GenuineVerifyRequestV2.shape.proof;
type Key = z.infer<typeof VerifierKeyContextV2>;
type Application = z.infer<typeof ApplicationContextV2>;
type WireResult = z.infer<typeof GenuineVerifyResultV2> | z.infer<typeof GenuineVerifierErrorV2>;
export type NumericVerifierOptions = {
    origin: string;
    serviceToken: string;
    admissionToken: string;
    researchLocal?: boolean;
    now?: () => number;
    fetch?: typeof fetch;
    resolveModelContext: (state: MemoryStore, modelId: string, roundId: string, actor: Principal) => Pick<Application, 'projectId' | 'modelVersionId' | 'parent'>;
};
class Boundary extends Error {
    constructor(readonly code: 'context_mismatch' | 'artifact_mismatch' | 'statement_mismatch' | 'key_context_unavailable' | 'key_mismatch' | 'deadline_exceeded' | 'backend_unavailable' | 'unsupported_relation' | 'internal_error' | 'unauthorized' | 'validation_failed') { super(code); }
}
const blockedCodes = new Set(['unsupported_relation', 'key_context_unavailable', 'deadline_exceeded', 'backend_unavailable', 'internal_error']);
const failure = (code: Boundary['code'], requestId: string | null = null): z.infer<typeof GenuineVerifierErrorV2> => GenuineVerifierErrorV2.parse({ schemaVersion: VERIFIER_V2, requestId, status: blockedCodes.has(code) ? 'blocked' : 'failed', verified: false, code });
export function verifierServiceBearerMatches(header: string | undefined, secret: string | undefined) { if (!secret || !/^[a-f0-9]{64}$/.test(secret) || !header || header.length > 1024)
    return false; const a = Buffer.from(header), b = Buffer.from(`Bearer ${secret}`); return a.length === b.length && timingSafeEqual(a, b); }
/** Internal factory: expected metadata is never taken from an HTTP body. */
export function createGenuineVerifier(repository: Repository, tenantId: string, options: NumericVerifierOptions) {
    const now = options.now ?? Date.now, fetcher = options.fetch ?? fetch;
    const configured = () => { try {
        const u = new URL(options.origin);
        return !u.username && !u.password && !u.search && !u.hash && u.pathname === '/' && (u.protocol === 'https:' || options.researchLocal && u.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname)) && /^[a-f0-9]{64}$/.test(options.serviceToken) && /^[a-f0-9]{64}$/.test(options.admissionToken) && options.serviceToken !== options.admissionToken && typeof options.resolveModelContext === 'function';
    }
    catch {
        return false;
    } };
    const tx = <T>(work: (s: MemoryStore) => Promise<T>) => repository.transaction(tenantId, work);
    function actor(s: MemoryStore, subject: string) { const p = currentPrincipal(s, subject, tenantId); if (!['owner', 'admin', 'developer'].includes(p.role))
        throw new AccessError(403, 'verifier_admission_permission_required'); return p; }
    function application(s: MemoryStore, roundId: string, principal: Principal): Application {
        const round = s.trainingRounds.find(r => r.id === roundId), manifest = s.roundManifests.find(m => m.roundId === roundId);
        if (!round || !manifest || !['enrolling', 'proving'].includes(round.status))
            throw new Boundary('context_mismatch');
        const roster = s.roundRoster.filter(r => r.roundId === roundId).map(r => ({ participantId: r.participantId, publicKey: r.publicKey })).sort((a, b) => a.participantId.localeCompare(b.participantId));
        if (roster.length !== round.minCohortSize || roster.some(r => !s.participants.some(p => p.id === r.participantId && p.publicKey === r.publicKey && ['active', 'enrolled'].includes(p.status))))
            throw new Boundary('context_mismatch');
        return ApplicationContextV2.parse({ ...options.resolveModelContext(s, round.modelId, round.id, principal), tenantId, modelId: round.modelId, roundId, rosterDigest: digest(roster), policyDigest: digest(manifest.manifest) });
    }
    function recheck(s: MemoryStore, row: VerifierAdmission) { const principal = actor(s, row.subject); if (row.expiresAt.getTime() <= now())
        throw new Boundary('deadline_exceeded'); if (s.verifierRevocations.some(r => r.admissionId === row.id) || digest(application(s, row.roundId, principal)) !== row.applicationHash)
        throw new Boundary('context_mismatch'); }
    async function request(path: string, body?: unknown, expectedRequestId?: string): Promise<unknown> {
        if (!configured())
            throw new Boundary('backend_unavailable');
        let response: Response;
        try {
            response = await fetcher(new URL(path, options.origin), { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${options.serviceToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(30000) });
        }
        catch {
            throw new Boundary('backend_unavailable');
        }
        const reader = response.body?.getReader();
        if (!reader)
            throw new Boundary('internal_error');
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
            while (true) {
                const r = await reader.read();
                if (r.done)
                    break;
                size += r.value.byteLength;
                if (size > 16384) {
                    await reader.cancel();
                    throw new Boundary('internal_error');
                }
                chunks.push(r.value);
            }
        }
        finally {
            reader.releaseLock();
        }
        let value: unknown;
        try {
            value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        }
        catch {
            throw new Boundary('internal_error');
        }
        const error = GenuineVerifierErrorV2.safeParse(value);
        if (error.success && expectedRequestId !== undefined &&
            error.data.requestId !== null && error.data.requestId !== expectedRequestId)
            throw new Boundary('context_mismatch');
        if (!response.ok) {
            throw new Boundary(error.success ? error.data.code : 'backend_unavailable');
        }
        return value;
    }
    async function key(): Promise<Key> { try {
        return VerifierKeyContextV2.parse(await request('/v2/key-context'));
    }
    catch (e) {
        if (e instanceof Boundary)
            throw e;
        throw new Boundary('key_context_unavailable');
    } }
    return {
        async issue(input: {
            principal: Principal;
            roundId: string;
            statement: unknown;
            authorizationExpiresAt: string;
        }) {
            if (!configured())
                throw new Boundary('backend_unavailable');
            const expiry = Math.min(Date.parse(input.authorizationExpiresAt), now() + 60000);
            if (!Number.isFinite(expiry) || expiry <= now())
                throw new Boundary('deadline_exceeded');
            const statement = PublicStatementSchema.parse(input.statement);
            const expectedApplication = await tx(async (s) =>
                application(s, input.roundId, actor(s, input.principal.subject)));
            const before = await key();
            if (expiry <= now())
                throw new Boundary('deadline_exceeded');
            const proof = proofSchema.parse(await request('/v2/prove/numeric-statement', statement));
            const after = await key();
            if (canonical(before) !== canonical(after))
                throw new Boundary('key_context_unavailable');
            const bytes = Buffer.from(proof.bytes, 'base64');
            if (bytes.byteLength !== 128 || bytes.toString('base64') !== proof.bytes)
                throw new Boundary('artifact_mismatch');
            const sha256 = createHash('sha256').update(bytes).digest('hex'), statementDigest = await canonicalStatementDigest(statement), id = randomUUID();
            return tx(async (s) => {
                const principal = actor(s, input.principal.subject);
                if (expiry <= now())
                    throw new Boundary('deadline_exceeded');
                const app = application(s, input.roundId, principal);
                if (digest(app) !== digest(expectedApplication))
                    throw new Boundary('context_mismatch');
                const value = GenuineVerifyRequestV2.parse({ schemaVersion: VERIFIER_V2, requestId: randomUUID(), backend: 'fzkml_groth16', relation: 'fzknum-1.0.0', deadlineAt: new Date(expiry).toISOString(), statement, proof, expected: { admissionContextId: id, application: app, key: before, upstreamRevision: '1a8192fb1552ae4e124ef305841e81f540079d43', numericContractId: 'fzknum-1.0.0', numericContractDigest: '87d097bb7c7af37def94289290fb53e996fc63094144150bc4b1e7112a8b50c0', statementDigest, proofArtifact: { sha256, byteLength: 128 } } });
                await admitGenuineVerifyRequestV2(value, { requestId: value.requestId, expected: value.expected, activeKey: before, admissionExpiresAt: value.deadlineAt }, now());
                const row: VerifierAdmission = { id, organizationId: tenantId, roundId: app.roundId, modelId: app.modelId, subject: input.principal.subject, applicationHash: digest(app), request: value, expiresAt: new Date(expiry), createdAt: new Date(now()) };
                s.verifierAdmissions.push(row);
                return { admissionContextId: id, requestId: value.requestId, proofDigest: sha256, admissionExpiresAt: value.deadlineAt };
            });
        },
        async resolve(admissionContextId: string, authorization: string | undefined): Promise<TrustedVerifierAdmissionV2> {
            if (!configured())
                throw new Boundary('backend_unavailable');
            if (!verifierServiceBearerMatches(authorization, options.admissionToken))
                throw new Boundary('unauthorized');
            return tx(async (s) => { const row = s.verifierAdmissions.find(r => r.id === admissionContextId); if (!row)
                throw new Boundary('context_mismatch'); recheck(s, row); const value = GenuineVerifyRequestV2.parse(row.request); return { requestId: value.requestId, expected: value.expected, admissionExpiresAt: row.expiresAt.toISOString(), activeKey: value.expected.key }; });
        },
        async verify(admissionContextId: string, principal: Principal): Promise<WireResult> {
            let observed: WireResult | undefined, requestId: string | null = null;
            try {
                const row = await tx(async (s) => { actor(s, principal.subject); const row = s.verifierAdmissions.find(r => r.id === admissionContextId && r.subject === principal.subject); if (!row)
                    throw new Boundary('context_mismatch'); recheck(s, row); return row; });
                const value = GenuineVerifyRequestV2.parse(row.request);
                requestId = value.requestId;
                const active = await key();
                if (canonical(active) !== canonical(value.expected.key))
                    throw new Boundary('key_context_unavailable');
                const admitted = await admitGenuineVerifyRequestV2(value, { requestId: value.requestId, expected: value.expected, admissionExpiresAt: row.expiresAt.toISOString(), activeKey: active }, now());
                const raw = await request('/v2/verify/numeric-statement', value, value.requestId);
                const error = GenuineVerifierErrorV2.safeParse(raw);
                observed = error.success ? error.data : await bindGenuineVerifyResultV2(raw, admitted);
                if (canonical(await key()) !== canonical(value.expected.key))
                    throw new Boundary('key_context_unavailable');
                const result = observed;
                return await tx(async (s) => {
                    recheck(s, row);
                    if (result.status === 'passed') {
                        const previous = s.numericVerifications.find(v =>
                            v.admissionId === row.id && v.status === 'passed');
                        if (previous) return GenuineVerifyResultV2.parse(previous.result);
                    }
                    s.numericVerifications.push({
                        id: randomUUID(), organizationId: tenantId, admissionId: row.id,
                        status: result.status, result, observation: null, createdAt: new Date(now()),
                    });
                    return result;
                });
            }
            catch (e) {
                const code = e instanceof Boundary ? e.code : e instanceof AccessError ? 'unauthorized' : e && typeof e === 'object' && 'code' in e && ['context_mismatch', 'artifact_mismatch', 'statement_mismatch', 'key_mismatch', 'key_context_unavailable', 'deadline_exceeded'].includes(String(e.code)) ? e.code as Boundary['code'] : 'internal_error';
                const result = failure(code, requestId);
                await tx(async (s) => { const row = s.verifierAdmissions.find(r => r.id === admissionContextId && r.subject === principal.subject); if (row)
                    s.numericVerifications.push({ id: randomUUID(), organizationId: tenantId, admissionId: row.id, status: result.status, result, observation: observed ?? null, createdAt: new Date(now()) }); });
                return result;
            }
        },
        async revoke(admissionContextId: string, principal: Principal) { return tx(async (s) => { const p = actor(s, principal.subject); if (!['owner', 'admin'].includes(p.role))
            throw new AccessError(403, 'verifier_revocation_permission_required'); if (!s.verifierAdmissions.some(r => r.id === admissionContextId))
            throw new Boundary('context_mismatch'); if (!s.verifierRevocations.some(r => r.admissionId === admissionContextId))
            s.verifierRevocations.push({ id: randomUUID(), organizationId: tenantId, admissionId: admissionContextId, reason: 'operator_revoked', createdAt: new Date(now()) }); }); },
    };
}
export function registerVerifierAdmissionBroker(app: Hono<AppEnv>, service: ReturnType<typeof createGenuineVerifier> | undefined) {
    app.get('/internal/verifier/admissions/:id', async (c) => { try {
        if (!service)
            return c.json(failure('backend_unavailable'), 503);
        return c.json(await service.resolve(c.req.param('id'), c.req.header('Authorization')), 200, { 'Cache-Control': 'no-store' });
    }
    catch (e) {
        const error = failure(e instanceof Boundary ? e.code : e instanceof AccessError ? 'unauthorized' : 'internal_error');
        return c.json(error, error.status === 'blocked' ? 503 : error.code === 'unauthorized' ? 401 : 409, { 'Cache-Control': 'no-store' });
    } });
}
