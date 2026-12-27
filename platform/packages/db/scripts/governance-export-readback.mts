// Reads the synthetic review retained by the durable scoped governance suite.
// Run in separate processes before and after restarting the disposable database.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { createApp } from '../../../apps/api/src/index.js';
import type { ApiSecurity } from '../../../apps/api/src/authorization.js';
import type { GovernanceObservation } from '../../../apps/api/src/governance.js';
import { postgresRepository } from '../src/repository.js';

const url = process.env.TEST_GOVERNANCE_DATABASE_URL;
assert.ok(url && new URL(url).pathname.endsWith('_test'), 'dedicated *_test database required');

const sql = postgres(url);
const repository = postgresRepository(url);
try {
    const [seed] = await sql<{
        organization_id: string;
        review_id: string;
        artifact_id: string;
        scope: { observation: GovernanceObservation };
    }[]>`
        select r.organization_id, r.id as review_id, r.artifact_id, r.scope
        from governance_reviews r
        join organizations o on o.id = r.organization_id
        join release_authorizations a on a.review_id = r.id and a.organization_id = r.organization_id
        where o.slug = 'governance-fixtures' and a.idempotency_key = 'research-positive'
    `;
    assert.ok(seed, 'run the primary governance fixture suite first');

    const tokens = { reviewer: 'gho_1', support: 'gho_4' } as const;
    const security: ApiSecurity = {
        mode: 'authenticated', identityEnvironment: 'dev',
        audience: 'gefi-fixture',
        verifyIdentity: async (request) => {
            const subjects = new Map([[`Bearer ${tokens.reviewer}`, 'github|102'], [`Bearer ${tokens.support}`, 'github|105']]);
            const sub = subjects.get(request.headers.get('authorization') ?? '');
            assert.ok(sub);
            const now = Math.floor(Date.now() / 1000);
            return {
                active: true, credential_type: 'user',
                claims: { iss: 'https://github.com', sub, aud: 'gefi-fixture', iat: now - 1, exp: now + 120 },
            };
        },
    };
    // Reuse the frozen synthetic fixture observation. No external evidence or release executor is configured.
    const app = createApp(repository, seed.organization_id, security, undefined, {
        inspect: () => structuredClone(seed.scope.observation),
    });
    const read = (path: string, role: keyof typeof tokens = 'reviewer') =>
        app.request(path, { headers: { authorization: `Bearer ${tokens[role]}` } });
    const reviewPath = `/v1/governance/reviews/${seed.review_id}`;
    const detail = await read(reviewPath);
    assert.equal(detail.status, 200);
    const { review, effectiveStatus, events } = await detail.json();
    assert.equal(effectiveStatus, 'approved');
    const decision = events.find((item: { kind: string }) => item.kind === 'decision.recorded');
    assert.equal(decision.payload.decision, 'approve');
    assert.equal(decision.payload.scopeHash, review.scopeHash);
    assert.equal(review.artifactId, seed.artifact_id);
    assert.equal(review.scope.artifactModelVersion, 1);
    assert.equal(review.scope.intendedUse, 'Synthetic fixture paper research');

    const downloadPath = `${reviewPath}/artifacts/${seed.artifact_id}`;
    const download = await read(downloadPath);
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('cache-control'), 'private, no-store');
    const bytes = Buffer.from(await download.arrayBuffer());
    const digest = createHash('sha256').update(bytes).digest('hex');
    assert.equal(download.headers.get('X-Content-SHA256'), digest);
    assert.equal(review.scope.artifactDigest, digest);
    assert.deepEqual(bytes, Buffer.from(JSON.stringify({ synthetic: 'fixture artifact bytes' })));

    const [audit] = await sql`
        select a.id, a.actor_id, a.created_at, a.subject_id, a.payload, m.role
        from audit_events a
        join memberships m on m.organization_id = a.organization_id and m.user_id::text = a.actor_id
        where a.organization_id = ${seed.organization_id} and a.kind = 'governance.decision.recorded'
          and a.payload ->> 'eventId' = ${decision.id}
    `;
    assert.equal(audit.actor_id, decision.actorId);
    assert.equal(audit.subject_id, review.id);
    assert.equal(audit.created_at.toISOString(), decision.createdAt);
    assert.equal(audit.role, 'reviewer');
    assert.equal(audit.payload.eventId, decision.id);

    const reviewerAudit = await read('/v1/audit');
    const supportDownload = await read(downloadPath, 'support');
    assert.equal(reviewerAudit.status, 403);
    assert.equal(supportDownload.status, 403);

    console.log(JSON.stringify({
        reviewId: review.id,
        decision: {
            id: decision.id, actorId: decision.actorId, createdAt: decision.createdAt,
            scopeHash: decision.payload.scopeHash, result: decision.payload.decision,
        },
        currentFixtureMembershipRole: audit.role,
        auditId: audit.id,
        artifact: { id: seed.artifact_id, modelVersion: review.scope.artifactModelVersion, byteCount: bytes.length, digest },
        intendedUse: review.scope.intendedUse,
        effectiveStatus,
        status: { detail: detail.status, artifact: download.status, reviewerAudit: reviewerAudit.status, supportDownload: supportDownload.status },
    }, null, 2));
} finally {
    await repository.close();
    await sql.end();
}
