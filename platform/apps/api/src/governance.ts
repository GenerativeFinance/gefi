import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Hono, Context } from 'hono';
import type { MemoryStore, Repository, GovernanceReview, GovernanceEvent, ReleaseAuthorization } from '@gefi/db';
import type { AppEnv } from './index.js';
import { AccessError, currentPrincipal, authorizeRoute, type Principal } from './authorization.js';
import { canonical } from './contributions.js';
const hash = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
const digest = z.string().regex(/^[0-9a-f]{64}$/), reason = z.string().trim().min(1).max(2048);
const evidence = z.object({ status: z.enum(['passed', 'failed', 'blocked', 'not_run', 'inconclusive']), artifactDigest: digest.nullable() }).strict();
const observationSchema = z.object({ supported: z.boolean(), manifestDigest: digest.nullable(), datasetDigests: z.array(digest).max(64), policyDigest: digest, proof: evidence, evaluation: evidence, monitoringPolicyDigest: digest, allowedEnvironments: z.array(z.enum(['research', 'paper'])).max(2), evidenceIdentity: digest.optional() }).strict();
/** Internal adapter only. Session 02 remains authority for #72/#73 wire contracts. */
export type GovernanceObservation = z.infer<typeof observationSchema>;
export type GovernanceSubject = {
    modelId: string;
    artifactId: string;
    intendedUse: string;
};
export interface GovernanceAdapter {
    inspect(state: MemoryStore, subject: GovernanceSubject, actor: Principal): GovernanceObservation;
    reviewerAuthorized?(state: MemoryStore, subject: GovernanceSubject, actor: Principal): boolean;
}
const unavailable: GovernanceAdapter = { inspect: () => ({ supported: false, manifestDigest: null, datasetDigests: [], policyDigest: hash('unconfigured'), proof: { status: 'blocked', artifactDigest: null }, evaluation: { status: 'blocked', artifactDigest: null }, monitoringPolicyDigest: hash('unconfigured'), allowedEnvironments: [] }) };
const createSchema = z.object({ modelId: z.string().uuid(), artifactId: z.string().uuid(), intendedUse: z.string().trim().min(1).max(256), reviewerIds: z.array(z.string().uuid()).min(1).max(10), reason }).strict();
const decisionSchema = z.object({ decision: z.enum(['approve', 'reject']), reason }).strict();
const findingSchema = z.object({ severity: z.enum(['blocking', 'advisory']), reason }).strict();
const resolutionSchema = z.object({ findingId: z.string().uuid(), action: z.enum(['remediate', 'resolve']), reason }).strict();
const releaseSchema = z.object({ reviewId: z.string().uuid(), action: z.enum(['promote', 'retire', 'rollback']), environment: z.enum(['research', 'paper', 'live']), targetId: z.string().uuid().nullable(), reason }).strict();
const canSubmit = (p: Principal) => ['owner', 'admin', 'analyst', 'developer'].includes(p.role);
const canReview = (p: Principal) => ['owner', 'admin', 'analyst', 'developer', 'regulator', 'reviewer'].includes(p.role);
export function registerGovernanceRoutes(app: Hono<AppEnv>, repository: Repository, tenantId: string | null, adapter: GovernanceAdapter = unavailable) {
    const transaction = <T>(c: Context<AppEnv>, work: (state: MemoryStore, actor: Principal) => Promise<T>) => repository.transaction(tenantId, async (state) => {
        const prior = c.get('principal');
        if (!prior || !tenantId)
            throw new AccessError(403, 'authenticated_governance_required');
        const actor = currentPrincipal(state, prior.subject, tenantId);
        authorizeRoute(actor, c.req.method, c.req.path);
        return work(state, actor);
    });
    const find = (state: MemoryStore, id: string, actor: Principal) => {
        const review = state.governanceReviews.find(r => r.id === id);
        if (!review || !(review.requestedBy === actor.userId || review.reviewerIds.includes(actor.userId) || ['owner', 'admin'].includes(actor.role)))
            throw new AccessError(403, 'review_scope_required');
        return review;
    };
    const event = (state: MemoryStore, review: GovernanceReview, actor: Principal, kind: string, why: string, payload: Record<string, unknown> = {}) => {
        const row: GovernanceEvent = { id: randomUUID(), organizationId: review.organizationId, reviewId: review.id, actorId: actor.userId, kind, reason: why, payload, createdAt: new Date() };
        state.governanceEvents.push(row);
        state.auditEvents.push({ id: randomUUID(), organizationId: review.organizationId, actorId: actor.userId, kind: `governance.${kind}`, subjectType: 'governance_review', subjectId: review.id, payload: { eventId: row.id }, createdAt: row.createdAt });
        return row;
    };
    function scope(state: MemoryStore, subject: GovernanceSubject, actor: Principal) {
        const model = state.models.find(m => m.id === subject.modelId), artifact = state.artifacts.find(a => a.id === subject.artifactId && a.modelId === subject.modelId);
        if (!model || !artifact)
            throw new AccessError(403, 'owned_artifact_required');
        let observation: GovernanceObservation;
        try {
            observation = observationSchema.parse(adapter.inspect(state, subject, actor));
        }
        catch (error) {
            if (error instanceof AccessError) throw error;
            throw new AccessError(503, 'evidence_adapter_unavailable');
        }
        return { modelId: subject.modelId, artifactId: subject.artifactId, intendedUse: subject.intendedUse, modelVersion: model.version, artifactModelVersion: artifact.modelVersion, artifactDigest: artifact.sha256, observation };
    }
    function assess(state: MemoryStore, review: GovernanceReview, actor: Principal, historical = false) {
        const subject = { modelId: review.modelId, artifactId: review.artifactId, intendedUse: String(review.scope.intendedUse) };
        const current = scope(state, subject, actor);
        const events = state.governanceEvents.filter(e => e.reviewId === review.id);
        const reviewedVersion = historical ? current.artifactModelVersion : current.modelVersion;
        const stale = hash({ ...current, modelVersion: reviewedVersion }) !== review.scopeHash || current.artifactModelVersion !== reviewedVersion;
        const artifact = state.artifacts.find(row => row.id === review.artifactId);
        const blocked = !artifact || createHash('sha256').update(artifact.content).digest('hex') !== current.artifactDigest ||
            !current.observation.supported || !current.observation.manifestDigest || [current.observation.proof, current.observation.evaluation].some(e => e.status !== 'passed' || !e.artifactDigest);
        const unresolved = events.filter(e => e.kind === 'finding.opened' && e.payload.severity === 'blocking' && !events.some(r => r.kind === 'finding.resolved' && r.payload.findingId === e.id));
        const decisions = events.filter(e => e.kind === 'decision.recorded');
        const reviewerCurrent = (id: string) => {
            const user = state.users.find(candidate => candidate.id === id && !candidate.disabledAt);
            const member = state.memberships.find(candidate => candidate.userId === id && candidate.organizationId === review.organizationId);
            if (!user || !member || !canReview({ role: member.role } as Principal)) return false;
            if (!adapter.reviewerAuthorized) return true;
            return !!user.identitySubject && adapter.reviewerAuthorized(state, subject, {
                userId: id, organizationId: review.organizationId, subject: user.identitySubject, email: user.email, role: member.role,
            });
        };
        const approved = review.reviewerIds.every(id => reviewerCurrent(id) && decisions.some(e => e.actorId === id && e.payload.decision === 'approve'));
        const rejected = decisions.some(e => e.payload.decision === 'reject');
        return { current, events, status: stale ? 'stale' : blocked ? 'blocked' : rejected ? 'rejected' : unresolved.length ? 'findings_open' : approved ? 'approved' : 'pending', unresolved: unresolved.map(e => e.id) };
    }
    function validReleaseTarget(state: MemoryStore, review: GovernanceReview, input: Pick<ReleaseAuthorization, 'action' | 'environment' | 'targetId'>) {
        if (input.action === 'promote' && input.environment === 'research') return input.targetId === null;
        const target = state.releaseAuthorizations.find(row => row.id === input.targetId &&
            row.organizationId === review.organizationId && row.reviewId === review.id &&
            row.status === 'authorized' && row.artifactDigest === review.scope.artifactDigest);
        if (!target) return false;
        if (input.action === 'promote') return input.environment === 'paper' && target.environment === 'research' && target.action === 'promote';
        if (target.environment !== input.environment) return false;
        if (input.action === 'retire') return target.action === 'promote' || target.action === 'rollback';
        return target.action === 'promote' && !state.releaseAuthorizations.some(row => row.targetId === target.id &&
            row.action === 'retire' && row.status === 'authorized');
    }
    function effectiveRelease(state: MemoryStore, review: GovernanceReview, actor: Principal, row: ReleaseAuthorization) {
        if (row.status !== 'authorized' || row.environment === 'live' || !validReleaseTarget(state, review, row)) return false;
        const assessment = assess(state, review, actor, row.action === 'rollback');
        return assessment.status === 'approved' && assessment.current.observation.allowedEnvironments.some(environment => environment === row.environment);
    }
    const run = (c: Context<AppEnv>, work: (state: MemoryStore, actor: Principal) => Promise<{
        body: Record<string, unknown>;
        status: 200 | 201 | 202 | 400 | 403 | 409 | 503;
    }>) => transaction(c, work).then(r => c.json(r.body, r.status)).catch(error => {
        if (error instanceof AccessError)
            return c.json({ error: error.message }, error.status);
        if (error instanceof z.ZodError || error instanceof SyntaxError)
            return c.json({ error: 'invalid_governance_input' }, 400);
        throw error;
    });
    app.post('/v1/governance/reviews', c => run(c, async (state, actor) => {
        if (!canSubmit(actor))
            throw new AccessError(403, 'review_submitter_required');
        const input = createSchema.parse(await c.req.json());
        if (new Set(input.reviewerIds).size !== input.reviewerIds.length || input.reviewerIds.includes(actor.userId) || input.reviewerIds.some(id => !state.users.some(u => u.id === id && !u.disabledAt) || !state.memberships.some(m => m.userId === id && m.organizationId === actor.organizationId && canReview({ role: m.role } as Principal))))
            throw new AccessError(403, 'independent_current_reviewers_required');
        const binding = scope(state, input, actor);
        if (binding.modelVersion !== binding.artifactModelVersion)
            return { body: { error: 'stale_artifact' }, status: 409 };
        const row: GovernanceReview = { id: randomUUID(), organizationId: actor.organizationId, modelId: input.modelId, artifactId: input.artifactId, scopeHash: hash(binding), scope: binding, requestedBy: actor.userId, reviewerIds: input.reviewerIds, reason: input.reason, createdAt: new Date() };
        state.governanceReviews.push(row);
        event(state, row, actor, 'review.requested', input.reason);
        return { body: { review: row, effectiveStatus: assess(state, row, actor).status }, status: 201 };
    }));
    app.get('/v1/governance/reviews/:id', c => run(c, async (state, actor) => {
        const review = find(state, c.req.param('id')!, actor), assessment = assess(state, review, actor);
        return { body: { review, effectiveStatus: assessment.status, observation: assessment.current.observation, events: assessment.events, openFindings: assessment.unresolved, releases: state.releaseAuthorizations.filter(r => r.reviewId === review.id).map(r => ({ ...r, currentlyEffective: effectiveRelease(state, review, actor, r), executionState: 'not_executed' })) }, status: 200 };
    }));
    app.get('/v1/governance/reviews/:id/artifacts/:artifactId', async (c) => {
        try {
            return await transaction(c, async (state, actor) => {
                const review = find(state, c.req.param('id')!, actor);
                const artifact = state.artifacts.find(a => a.id === c.req.param('artifactId') && a.id === review.artifactId);
                if (!artifact || actor.role === 'support')
                    throw new AccessError(403, 'review_artifact_scope_required');
                const current = scope(state, { modelId: review.modelId, artifactId: review.artifactId, intendedUse: String(review.scope.intendedUse) }, actor);
                if (!current.observation.supported) throw new AccessError(403, 'review_artifact_scope_required');
                if (createHash('sha256').update(artifact.content).digest('hex') !== artifact.sha256) {
                    throw new AccessError(503, 'review_artifact_integrity_failed');
                }
                return c.body(artifact.content, 200, { 'Content-Type': artifact.mediaType, 'X-Content-SHA256': artifact.sha256, 'Cache-Control': 'private, no-store' });
            });
        }
        catch (error) {
            if (error instanceof AccessError)
                return c.json({ error: error.message }, error.status);
            throw error;
        }
    });
    app.post('/v1/governance/reviews/:id/decisions', c => run(c, async (state, actor) => {
        const review = find(state, c.req.param('id')!, actor), input = decisionSchema.parse(await c.req.json());
        if (actor.userId === review.requestedBy || !review.reviewerIds.includes(actor.userId) || !canReview(actor))
            throw new AccessError(403, 'assigned_independent_reviewer_required');
        const assessment = assess(state, review, actor), prior = assessment.events.find(e => e.kind === 'decision.recorded' && e.actorId === actor.userId);
        if (prior)
            return { body: prior.payload.decision === input.decision ? { decision: prior, effectiveStatus: assessment.status } : { error: 'immutable_decision' }, status: prior.payload.decision === input.decision ? 200 : 409 };
        if (input.decision === 'approve' && ['blocked', 'stale', 'findings_open', 'rejected'].includes(assessment.status)) {
            const blocked = event(state, review, actor, 'decision.blocked', input.reason, { cause: assessment.status });
            return { body: { error: `review_${assessment.status}`, eventId: blocked.id }, status: assessment.status === 'blocked' ? 503 : 409 };
        }
        const recorded = event(state, review, actor, 'decision.recorded', input.reason, { decision: input.decision, scopeHash: review.scopeHash });
        return { body: { decision: recorded, effectiveStatus: assess(state, review, actor).status }, status: 200 };
    }));
    app.post('/v1/governance/reviews/:id/findings', c => run(c, async (state, actor) => {
        const review = find(state, c.req.param('id')!, actor), input = findingSchema.parse(await c.req.json());
        if (!review.reviewerIds.includes(actor.userId) || !canReview(actor))
            throw new AccessError(403, 'assigned_reviewer_required');
        return { body: { finding: event(state, review, actor, 'finding.opened', input.reason, { severity: input.severity }) }, status: 201 };
    }));
    app.post('/v1/governance/reviews/:id/remediation', c => run(c, async (state, actor) => {
        const review = find(state, c.req.param('id')!, actor), input = resolutionSchema.parse(await c.req.json()), opened = state.governanceEvents.find(e => e.id === input.findingId && e.reviewId === review.id && e.kind === 'finding.opened');
        if (!opened)
            throw new AccessError(403, 'finding_scope_required');
        if (input.action === 'resolve' && (opened.actorId !== actor.userId || !canReview(actor)))
            throw new AccessError(403, 'finding_owner_required');
        if (input.action === 'remediate' && actor.userId !== review.requestedBy)
            throw new AccessError(403, 'review_submitter_required');
        return { body: { event: event(state, review, actor, input.action === 'resolve' ? 'finding.resolved' : 'finding.remediated', input.reason, { findingId: opened.id }) }, status: 201 };
    }));
    app.post('/v1/governance/releases', c => run(c, async (state, actor) => {
        if (!['owner', 'admin'].includes(actor.role))
            throw new AccessError(403, 'release_authorizer_required');
        const input = releaseSchema.parse(await c.req.json()), review = find(state, input.reviewId, actor), key = c.req.header('Idempotency-Key');
        if (!key || !/^[A-Za-z0-9:_-]{1,128}$/.test(key))
            return { body: { error: 'idempotency_key_required' }, status: 400 };
        if (actor.userId === review.requestedBy || review.reviewerIds.includes(actor.userId))
            throw new AccessError(403, 'independent_release_authorizer_required');
        const identity = hash(input), previous = state.releaseAuthorizations.find(r => r.idempotencyKey === key);
        if (previous) {
            if (previous.inputHash !== identity)
                return { body: { error: 'idempotency_conflict' }, status: 409 };
            const currentlyEffective = effectiveRelease(state, review, actor, previous);
            return { body: { authorization: previous, currentlyEffective, executionState: 'not_executed' }, status: previous.status === 'blocked' ? 503 : currentlyEffective ? 202 : 409 };
        }
        const assessment = assess(state, review, actor, input.action === 'rollback');
        const targetValid = validReleaseTarget(state, review, input);
        const allowed = assessment.status === 'approved' && input.environment !== 'live' && assessment.current.observation.allowedEnvironments.includes(input.environment) && targetValid;
        const row = { id: randomUUID(), organizationId: actor.organizationId, reviewId: review.id, idempotencyKey: key, inputHash: identity, action: input.action, environment: input.environment, status: allowed ? 'authorized' : 'blocked', reason: allowed ? input.reason : `release_gate:${assessment.status}:${input.environment}:${targetValid ? 'target_valid' : 'target_invalid'}`, artifactDigest: assessment.current.artifactDigest, monitoringPolicyDigest: assessment.current.observation.monitoringPolicyDigest, targetId: state.releaseAuthorizations.some(candidate => candidate.id === input.targetId && candidate.organizationId === actor.organizationId) ? input.targetId : null, authorizedBy: actor.userId, createdAt: new Date() };
        state.releaseAuthorizations.push(row);
        event(state, review, actor, allowed ? 'release.authorized' : 'release.blocked', row.reason, { authorizationId: row.id });
        return { body: { authorization: row, currentlyEffective: allowed, executionState: 'not_executed', deploymentGate: 'An authorized runtime deployment adapter and confirmed outcome are required.' }, status: allowed ? 202 : 503 };
    }));
}
