import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { postgresRepository } from '../src/repository';
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { digest } from "../../schemas/src/domain/common.js";
import { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { createDurableGovernanceAdapter } from "../../../apps/api/src/governance-evidence.js";
import { createRuntime } from "../../../apps/api/src/runtime.js";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { createApp } from '../../../apps/api/src/index';
import type { GovernanceObservation, GovernanceAdapter, DeploymentRequest, DeploymentReport } from '../../../apps/api/src/governance';
import { verifyAuditChains } from '../src/audit-chain';
import type { ApiSecurity } from '../../../apps/api/src/authorization';
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";
const url = process.env.TEST_GOVERNANCE_DATABASE_URL, restore = process.env.RESTORE_GOVERNANCE_DATABASE_URL;
const org = randomUUID(), other = randomUUID(), model = randomUUID(), artifact = randomUUID(), foreignModel = randomUUID(), foreignArtifact = randomUUID();
const users = Array.from({ length: 5 }, () => randomUUID()), roles = ['developer', 'reviewer', 'admin', 'viewer', 'support'];
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, observation: GovernanceObservation;
const baseObservation = (): GovernanceObservation => ({ supported: true, manifestDigest: sha('synthetic manifest fixture'), datasetDigests: [sha('public synthetic dataset')], policyDigest: sha('fixture research policy'), proof: { status: 'passed', artifactDigest: sha('synthetic proof fixture, not a native proof') }, evaluation: { status: 'passed', artifactDigest: sha('synthetic evaluation fixture') }, monitoringPolicyDigest: sha('fixture monitoring policy'), allowedEnvironments: ['research', 'paper'] });
const adapter: GovernanceAdapter = { inspect: () => structuredClone(observation) };
const security: ApiSecurity = { mode: 'authenticated', identityEnvironment: 'dev', audience: 'gefi-fixture', verifyIdentity: async (request) => { const i = Number(request.headers.get('authorization')?.split('_').at(-1)); const now = Math.floor(Date.now() / 1000); return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: `github|${101 + i}`, aud: 'gefi-fixture', iat: now - 1, exp: now + 120 } }; } };
const app = () => createApp(repo, org, security, undefined, adapter);
async function request(i: number, path: string, method = 'GET', body?: unknown, key = 'fixture', instance = app()) {
    return instance.request('/v1' + path, { method, headers: { authorization: `Bearer gho_${i}`, 'content-type': 'application/json', 'Idempotency-Key': key }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function review() { const result = await request(0, '/governance/reviews', 'POST', { modelId: model, artifactId: artifact, intendedUse: 'Synthetic fixture paper research', reviewerIds: [users[1]], reason: 'Request independent fixture review' }); expect(result.status).toBe(201); return (await result.json()).review; }
async function approved() { const r = await review(); expect((await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'Fixture evidence examined' })).status).toBe(200); return r; }
const release = (id: string, environment = 'research', targetId: string | null = null, action = 'promote') => ({ reviewId: id, environment, targetId, action, reason: 'Fixture controlled authorization, no deployment' });
describe.skipIf(!url || !!restore)('durable scoped governance', () => {
    beforeAll(async () => {
        if (!new URL(url!).pathname.endsWith('_test'))
            throw new Error('dedicated *_test database required');
        db = postgres(url!);
        repo = postgresRepository(url!);
        await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
        await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
        await db `insert into organizations(id,name,slug) values(${org},'Governance fixtures','governance-fixtures'),(${other},'Other governance fixtures','other-governance-fixtures')`;
        for (let i = 0; i < users.length; i++) {
            await db `insert into users(id,email,display_name,identity_subject) values(${users[i]},${`fixture-${i}@example.test`},'Fixture identity',${`github|${101 + i}`})`;
            await db `insert into memberships(organization_id,user_id,role) values(${org},${users[i]},${roles[i]})`;
        }
        await db `insert into models(id,organization_id,name,version) values(${model},${org},'Governance fixture',1),(${foreignModel},${other},'Foreign fixture',1)`;
        const content = JSON.stringify({ synthetic: 'fixture artifact bytes' });
        for (const [id, tenant, owner] of [[artifact, org, model], [foreignArtifact, other, foreignModel]])
            await db `insert into artifacts(id,organization_id,model_id,kind,model_version,content,sha256,media_type,created_by) values(${id},${tenant},${owner},'export',1,${content},${sha(content)},'application/json',${users[0]})`;
    });
    beforeEach(() => { observation = baseObservation(); });
    afterAll(async () => { await repo?.close(); await db?.end(); });
    it('records independent review and research/paper/rollback/retirement authorization without claiming deployment', async () => {
        const r = await approved(), research = await request(2, '/governance/releases', 'POST', release(r.id), 'research-positive');
        expect(research.status).toBe(202);
        const first = await research.json();
        expect(first.executionState).toBe('not_executed');
        const paper = await request(2, '/governance/releases', 'POST', release(r.id, 'paper', first.authorization.id), 'paper-positive');
        expect(paper.status).toBe(202);
        const target = (await paper.json()).authorization.id;
        for (const action of ['rollback', 'retire']) {
            const response = await request(2, '/governance/releases', 'POST', release(r.id, 'paper', target, action), `${action}-positive`);
            expect(response.status).toBe(202);
            expect((await response.json()).authorization.artifactDigest).toBe(sha(JSON.stringify({ synthetic: 'fixture artifact bytes' })));
        }
        const detail = await (await request(1, `/governance/reviews/${r.id}`)).json();
        expect(detail.effectiveStatus).toBe('approved');
        expect(detail.releases).toHaveLength(4);
        expect(detail.releases.every((r: {
            executionState: string;
        }) => r.executionState === 'not_executed')).toBe(true);
    });
    // #1275: the decision made through the route is sealed in the audit chain, so editing its row afterwards is found.
    it('names a decision that was edited after it was recorded', async () => {
        const r = await approved();
        const [decision] = await db `select id, reason from governance_events where review_id=${r.id} and kind='decision.recorded'`;
        const [event] = await db `select id, payload from audit_events where payload->>'eventId'=${decision!.id}`;
        expect(event!.payload.record).toMatchObject({ table: 'governance_events', id: decision!.id });
        const chain = async () => (await verifyAuditChains(url!)).organizations.find(row => row.organizationId === org)!;
        const edit = (reason: string) => db.begin(async tx => {
            await tx `select set_config('session_replication_role', 'replica', true)`;
            await tx `update governance_events set reason=${reason} where id=${decision!.id}`;
        });
        expect((await chain()).ok).toBe(true);
        await edit('Another reason');
        try { expect((await chain()).broken).toMatchObject({ reason: 'record_changed', eventId: event!.id }); }
        finally { await edit(decision!.reason); }
        expect((await chain()).ok).toBe(true);
    });
    it('rejects self-review and caller-provided approval/evidence fields', async () => {
        const input = { modelId: model, artifactId: artifact, intendedUse: 'fixture', reviewerIds: [users[1]], reason: 'fixture' };
        expect((await request(0, '/governance/reviews', 'POST', { ...input, reviewerIds: [users[0]] })).status).toBe(403);
        for (const extra of [{ approved: true }, { proof: { status: 'passed' } }])
            expect((await request(0, '/governance/reviews', 'POST', { ...input, ...extra })).status).toBe(400);
    });
    it('denies submitter, unassigned reviewer and support decisions', async () => {
        const r = await review();
        for (const actor of [0, 2, 3, 4])
            expect((await request(actor, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'Forbidden' })).status).toBe(403);
    });
    it('requires an artifact owned by the referenced model and tenant', async () => {
        expect((await request(0, '/governance/reviews', 'POST', { modelId: model, artifactId: foreignArtifact, intendedUse: 'fixture', reviewerIds: [users[1]], reason: 'Foreign artifact' })).status).toBe(403);
    });
    it('restricts external reviewers to assigned review evidence and denies unrelated product resources', async () => {
        const r = await review();
        expect((await request(1, `/governance/reviews/${r.id}`)).status).toBe(200);
        for (const path of ['/models', '/audit', `/artifacts/${artifact}`, `/governance/reviews/${randomUUID()}`])
            expect((await request(1, path)).status).toBe(403);
        const permitted = await request(1, `/governance/reviews/${r.id}/artifacts/${artifact}`);
        expect(permitted.status).toBe(200);
        expect(sha(await permitted.text())).toBe(permitted.headers.get('X-Content-SHA256'));
        expect((await request(1, `/governance/reviews/${r.id}/artifacts/${foreignArtifact}`)).status).toBe(403);
        expect((await request(4, `/governance/reviews/${r.id}`)).status).toBe(403);
    });
    it('requires proof and evaluation independently and retains blocked decision/release outcomes', async () => {
        for (const property of ['proof', 'evaluation'] as const) {
            observation = baseObservation();
            observation[property].status = 'failed';
            const r = await review();
            expect((await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'Insufficient evidence' })).status).toBe(503);
            expect((await request(2, '/governance/releases', 'POST', release(r.id), `failed-${property}`)).status).toBe(503);
            expect((await db `select id from governance_events where review_id=${r.id} and kind='decision.blocked'`).length).toBe(1);
            expect((await db `select status from release_authorizations where review_id=${r.id}`)[0].status).toBe('blocked');
        }
    });
    it('leaves approval blocked without an installed manifest/evidence adapter', async () => {
        const isolated = createApp(repo, org, security), input = { modelId: model, artifactId: artifact, intendedUse: 'Unsupported evidence', reviewerIds: [users[1]], reason: 'Fixture' };
        const r = await (await request(0, '/governance/reviews', 'POST', input, 'unused', isolated)).json();
        expect((await request(1, `/governance/reviews/${r.review.id}/decisions`, 'POST', { decision: 'approve', reason: 'Missing adapter' }, 'unused', isolated)).status).toBe(503);
    });
    it('records remediation without allowing the submitter to resolve another actor\'s finding', async () => {
        const r = await review(), opened = await request(1, `/governance/reviews/${r.id}/findings`, 'POST', { severity: 'blocking', reason: 'Review finding' });
        expect(opened.status).toBe(201);
        const finding = (await opened.json()).finding;
        expect((await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'Still open' })).status).toBe(409);
        expect((await request(0, `/governance/reviews/${r.id}/remediation`, 'POST', { findingId: finding.id, action: 'remediate', reason: 'Response' })).status).toBe(201);
        expect((await request(0, `/governance/reviews/${r.id}/remediation`, 'POST', { findingId: finding.id, action: 'resolve', reason: 'Self resolution' })).status).toBe(403);
        expect((await request(1, `/governance/reviews/${r.id}/remediation`, 'POST', { findingId: finding.id, action: 'resolve', reason: 'Reviewer resolution' })).status).toBe(201);
        expect((await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'Resolved' })).status).toBe(200);
    });
    it('keeps each reviewer decision immutable and returns its original duplicate receipt', async () => {
        const r = await approved(), same = await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'New reason must not overwrite' });
        expect(same.status).toBe(200);
        expect((await same.json()).decision.reason).toBe('Fixture evidence examined');
        expect((await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'reject', reason: 'Attempt overwrite' })).status).toBe(409);
    });
    it.each(['model', 'dataset', 'policy', 'evidence'])('keeps the original review and invalidates promotion after %s changes', async change => {
        const r = await approved(), path = `/governance/reviews/${r.id}`, key = `authorized-before-${change}`;
        const before = await (await request(1, path)).json();
        expect(before.effectiveStatus).toBe('approved');
        const approvedEvent = before.events.find((e: { kind: string }) => e.kind === 'decision.recorded');
        expect(approvedEvent.payload).toEqual({ decision: 'approve', scopeHash: r.scopeHash });
        const initial = await request(2, '/governance/releases', 'POST', release(r.id), key);
        expect(initial.status).toBe(202);
        const { authorization } = await initial.json();
        if (change === 'model')
            await db `update models set version=version+1 where id=${model}`;
        if (change === 'dataset')
            observation.datasetDigests = [sha('changed dataset')];
        if (change === 'policy')
            observation.policyDigest = sha('changed policy');
        if (change === 'evidence')
            observation.evaluation.artifactDigest = sha('different evaluation');
        const second = postgresRepository(url!);
        try {
            const reopened = createApp(second, org, security, undefined, adapter);
            const detail = await (await request(1, path, 'GET', undefined, 'fixture', reopened)).json();
            expect(detail).toMatchObject({
                effectiveStatus: 'stale', review: before.review, events: expect.arrayContaining([approvedEvent]),
                releases: [{ id: authorization.id, status: 'authorized', artifactDigest: r.scope.artifactDigest,
                    currentlyEffective: false, executionState: 'not_executed' }],
            });
            const exact = await request(1, `${path}/artifacts/${r.artifactId}`, 'GET', undefined, 'fixture', reopened);
            expect(exact.status).toBe(200);
            expect(exact.headers.get('X-Content-SHA256')).toBe(r.scope.artifactDigest);
            expect(sha(await exact.text())).toBe(r.scope.artifactDigest);

            const retry = await request(2, '/governance/releases', 'POST', release(r.id), key, reopened);
            expect(retry.status).toBe(409);
            expect(await retry.json()).toMatchObject({ authorization, currentlyEffective: false, executionState: 'not_executed' });
            const rejected = await request(2, '/governance/releases', 'POST', release(r.id), `stale-${change}`, reopened);
            expect(rejected.status).toBe(503);
            expect(await rejected.json()).toMatchObject({ currentlyEffective: false,
                authorization: { status: 'blocked', reason: 'release_gate:stale:research:target_valid' } });
            expect(await db `select status from release_authorizations where review_id=${r.id} order by status`)
                .toEqual([{ status: 'authorized' }, { status: 'blocked' }]);
            expect(await db `select id,payload from governance_events where review_id=${r.id} and kind='decision.recorded'`)
                .toEqual([{ id: approvedEvent.id, payload: approvedEvent.payload }]);
            expect(await db `select id from release_executions where authorization_id=${authorization.id}`).toHaveLength(0);
        }
        finally {
            await second.close();
            if (change === 'model')
                await db `update models set version=1 where id=${model}`;
        }
    });
    it('rechecks reviewer membership after approval before release authorization', async () => {
        const r = await approved();
        await db `delete from memberships where organization_id=${org} and user_id=${users[1]}`;
        try {
            expect((await request(1, `/governance/reviews/${r.id}`)).status).toBe(403);
            expect((await request(2, '/governance/releases', 'POST', release(r.id), 'removed-reviewer')).status).toBe(503);
        }
        finally {
            await db `insert into memberships(organization_id,user_id,role) values(${org},${users[1]},'reviewer')`;
        }
    });
    it('serializes duplicate release requests across independent repository instances', async () => {
        const r = await approved(), second = postgresRepository(url!);
        try {
            const responses = await Promise.all([request(2, '/governance/releases', 'POST', release(r.id), 'concurrent-release'), request(2, '/governance/releases', 'POST', release(r.id), 'concurrent-release', createApp(second, org, security, undefined, adapter))]);
            expect(responses.map(r => r.status)).toEqual([202, 202]);
            expect((await responses[0].json()).authorization.id).toBe((await responses[1].json()).authorization.id);
            expect((await db `select id from release_authorizations where idempotency_key='concurrent-release'`).length).toBe(1);
        }
        finally {
            await second.close();
        }
    });
    it('blocks live release, missing rollback target, changed key input and unauthorized operators', async () => {
        const r = await approved();
        expect((await request(2, '/governance/releases', 'POST', release(r.id, 'live'), 'live-blocked')).status).toBe(503);
        expect((await request(2, '/governance/releases', 'POST', release(r.id, 'paper', null, 'rollback'), 'rollback-blocked')).status).toBe(503);
        expect((await request(0, '/governance/releases', 'POST', release(r.id), 'operator-blocked')).status).toBe(403);
        expect((await request(2, '/governance/releases', 'POST', release(r.id), 'live-blocked')).status).toBe(409);
    });
    it('rejects a release inserted without required independent decisions in PostgreSQL', async () => {
        const r = await review();
        await expect(db`insert into release_authorizations(organization_id,review_id,idempotency_key,input_hash,action,environment,status,reason,artifact_digest,monitoring_policy_digest,authorized_by) values(${org},${r.id},'unreviewed-sql',${sha('unreviewed')},'promote','research','authorized','Bypass attempt',${sha(JSON.stringify({synthetic:'fixture artifact bytes'}))},${observation.monitoringPolicyDigest},${users[2]})`).rejects.toMatchObject({code:'23514'});
    });
    it('rejects a decision insert for another scope or by an unassigned actor in PostgreSQL', async () => {
        const r = await review();
        for (const [actor, scopeHash, decision] of [
            [users[1], sha('different scope'), 'approve'],
            [users[0], r.scopeHash, 'approve'],
            [users[1], r.scopeHash, 'unknown'],
        ]) {
            await expect(db`insert into governance_events(organization_id,review_id,actor_id,kind,reason,payload)
                values(${org},${r.id},${actor},'decision.recorded','Invalid decision fixture',${JSON.stringify({ decision, scopeHash })}::jsonb)`)
                .rejects.toMatchObject({ code: '23514' });
        }
        expect((await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'Matched scope' })).status).toBe(200);
    });
    it('disregards a retained legacy decision for another scope without overwriting its history', async () => {
        const r = await review();
        const wrongScope = { decision: 'approve', scopeHash: sha('different scope') };
        // Simulate a retained row created before the decision-binding trigger existed.
        const [legacy] = await db.begin(async tx => {
            await tx`set local session_replication_role = replica`;
            return tx`insert into governance_events(organization_id,review_id,actor_id,kind,reason,payload)
                values(${org},${r.id},${users[1]},'decision.recorded','Legacy mismatched scope',${JSON.stringify(wrongScope)}::jsonb)
                returning id,payload`;
        });
        const detail = await (await request(1, `/governance/reviews/${r.id}`)).json();
        expect(detail).toMatchObject({ effectiveStatus: 'pending', review: { scopeHash: r.scopeHash },
            events: expect.arrayContaining([expect.objectContaining(legacy)]) });
        const repeat = await request(1, `/governance/reviews/${r.id}/decisions`, 'POST', { decision: 'approve', reason: 'Current review' });
        expect(repeat.status).toBe(409);
        expect(await repeat.json()).toMatchObject({ error: 'review_decision_binding_invalid' });
        expect((await request(2, '/governance/releases', 'POST', release(r.id), 'legacy-scope')).status).toBe(503);
        await expect(db`insert into release_authorizations(organization_id,review_id,idempotency_key,input_hash,action,environment,status,reason,artifact_digest,monitoring_policy_digest,authorized_by)
            values(${org},${r.id},'legacy-scope-sql',${sha('legacy-scope-sql')},'promote','research','authorized','Invalid authorizing scope fixture',${r.scope.artifactDigest},${r.scope.observation.monitoringPolicyDigest},${users[2]})`)
            .rejects.toMatchObject({ code: '23514' });
        expect(await db`select id,payload from governance_events where id=${legacy.id}`).toEqual([legacy]);
    });
    it('rejects a new promotion insert for a superseded model version in PostgreSQL', async () => {
        const r = await approved();
        await db`update models set version=2 where id=${model}`;
        try {
            await expect(db`insert into release_authorizations(organization_id,review_id,idempotency_key,input_hash,action,environment,status,reason,artifact_digest,monitoring_policy_digest,authorized_by)
                values(${org},${r.id},'stale-model-sql',${sha('stale-model-sql')},'promote','research','authorized','Superseded model fixture',${r.scope.artifactDigest},${r.scope.observation.monitoringPolicyDigest},${users[2]})`)
                .rejects.toMatchObject({ code: '23514' });
        } finally {
            await db`update models set version=1 where id=${model}`;
        }
    });

    it('binds reviews to current authorized durable receipts, dataset rights and independent assurance', async () => {
        const scope = { tenantId: org, projectId: 'research' };
        const artifactContent = JSON.stringify({ synthetic: 'fixture artifact bytes' });
        const proofId = randomUUID();
        const proofContent = '{"fixture":"independent proof receipt"}';
        const engine = { id: 'engine', sha256: sha('engine'), mediaType: 'application/octet-stream', bytes: 6 };
        const environment = { id: 'environment', sha256: sha('environment'), mediaType: 'application/json', bytes: 11 };
        await db`insert into domain_projects(organization_id,id) values (${org},${scope.projectId})`;
        await db`update models set project_id=${scope.projectId} where id=${model}`;
        for (const id of users.slice(0, 3)) {
            await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
                values (${org},${scope.projectId},${id},ARRAY['models:read','evidence:read','datasets:read','datasets:write'])`;
        }
        await db`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
            values (${org},${scope.projectId},${users[0]},'review-provider')`;
        const data = createProvisionedDatasetRepository(repo, { organizationId: org, subject: 'github|101' }, undefined, TEST_SOURCES);
        const fields = [{ name: 'provenance', type: 'string', unit: 'commitment' }];
        const schemaDigest = await digest('data-schema', fields);
        await data.register({ schemaVersion: 'gefi.domain.v1', id: 'dataset', scope, providerId: 'review-provider',
            name: 'Governance fixture metadata', storageBoundary: 'participant_local', fields });
        const dataPolicy = { schemaVersion: 'gefi.domain.v1', id: 'review-rights', datasetId: 'dataset', scope, providerId: 'review-provider',
            version: 1, validFrom: '2000-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z', retentionUntil: '2099-01-01T00:00:00Z',
            revoked: false, permittedUses: ['evaluation'], permittedOutputs: ['aggregate_metrics'], existingArtifactAction: 'quarantine' };
        const policyDigest = await data.policy(dataPolicy);
        const snapshot = await data.snapshot({ schemaVersion: 'gefi.domain.v1', id: 'snapshot', datasetId: 'dataset', scope,
            providerId: 'review-provider', contentDigest: sha('fixture content'), schemaDigest, policyDigest, asOf: '2026-01-04T00:00:00Z',
            interval: { start: '2026-01-01T00:00:00Z', end: '2026-01-03T00:00:00Z' },
            records: [{ id: 'metadata', eventTime: '2026-01-01T00:00:00Z', availableAt: '2026-01-02T00:00:00Z', vintageId: 'v1' }],
            parentSnapshotId: null, correctionReason: null,
            quality: [{ checkId: 'timestamps', status: 'passed', limitation: 'Synthetic metadata only' }] }, testSource());
        const datasets = [{ datasetId: 'dataset', snapshotId: 'snapshot', snapshotDigest: snapshot.snapshotDigest,
            schemaDigest, policyDigest }];
        const parameters = { modelId: model, modelVersion: 1 };
        const source = 'a'.repeat(40);
        const manifest = await buildManifest({ schemaVersion: 'gefi.domain.v1', scope, modelDefinitionId: 'runway',
            modelVersionId: 'admitted-v1', sourceRevision: source, sourceDigest: engine.sha256,
            engine, environmentDigest: environment.sha256, parameters, datasets, transforms: [], numericalSemanticsId: 'fixture',
            policies: [sha('rules')], requestedAssurance: 'genuine_proof', ceilings: {
                cpuSeconds: 1, memoryBytes: 1024, wallSeconds: 2, artifactBytes: 4096, gpuCount: 0, spendingMicros: '0',
            },
        });
        const now = new Date(), stamp = now.toISOString();
        const common = { organizationId: org, projectId: scope.projectId, manifestId: manifest.manifestId, createdAt: now };
        const plan = { schemaVersion: 'gefi.domain.v1', id: 'evaluation', version: 'v1', scope, manifestId: manifest.manifestId,
            criteria: [{ id: 'criterion', metricId: 'reconciled', unit: 'boolean', operator: 'eq', threshold: 1, description: 'Reconciliation' }],
            requiredArtifactRoles: ['evaluation'], requiredSuite: false };
        const qualification = await digest('criteria', plan.criteria);
        const configuration = await digest('configuration', parameters);
        await repo.transaction(org, async state => {
            state.artifacts.push({ id: proofId, organizationId: org, modelId: model, modelVersion: 1, kind: 'export',
                content: proofContent, sha256: sha(proofContent), createdBy: users[0], mediaType: 'application/json', createdAt: now });
            state.runManifests.push({ organizationId: org, projectId: scope.projectId, createdAt: now, id: manifest.manifestId, manifest });
            const resultAttempt = { id: 'attempt', runId: 'review-run', manifestId: manifest.manifestId, parentAttemptId: null, createdAt: stamp };
            state.runAttempts.push({ ...common, id: 'research:attempt', parentAttemptId: null, runId: 'review-run', attempt: resultAttempt });
            for (const [id, artifactKey, content] of [['evaluation-receipt', artifact, artifactContent], ['proof-receipt', proofId, proofContent]]) {
                const receipt = { id, scope, runId: 'review-run', attemptId: 'attempt', manifestId: manifest.manifestId, modelVersionId: 'admitted-v1',
                    artifact: { id: artifactKey, sha256: sha(content), mediaType: 'application/json', bytes: Buffer.byteLength(content) }, createdAt: stamp };
                state.runOutputs.push({ ...common, id: 'research:' + id, runId: 'review-run', attemptId: 'research:attempt', receipt });
            }
            state.experimentPlans.push({ ...common, id: 'research:evaluation:v1', plan });
            state.experimentResults.push({ ...common, id: 'research:result', planId: 'research:evaluation:v1',
                attemptId: 'research:attempt', runId: 'review-run',
                result: { schemaVersion: 'gefi.domain.v1', id: 'result', experimentId: plan.id, experimentVersion: plan.version, scope,
                    wire: { schemaVersion: 'gefi.contracts.v1', runId: 'review-run', status: 'passed', sourceRevision: source },
                    manifestId: manifest.manifestId, attemptId: 'attempt', parentAttemptId: null, environmentDigest: environment.sha256,
                    configurationDigest: configuration, criteriaDigest: qualification, dataVersions: ['snapshot'],
                    metrics: [{ id: 'reconciled', value: 1, unit: 'boolean', interval: null, denominator: null }],
                    artifacts: [{ role: 'evaluation', receiptId: 'evaluation-receipt' }], suite: null,
                    processExitCode: 0, startedAt: stamp, completedAt: stamp, limitations: ['Test evidence only'],
                    states: { computation: 'passed', proof: 'not_run', privacy: 'not_run', review: 'unreviewed' },
                },
            });
            state.registryModelVersions.push({ organizationId: org, projectId: scope.projectId, createdAt: now, id: 'research:admitted-v1', definitionId: 'runway', versionTag: 'v1',
                body: { schemaVersion: 'gefi.domain.v1', id: 'admitted-v1', definitionId: 'runway', version: 'v1', engine,
                    environment, configuration: { id: 'config', sha256: configuration, mediaType: 'application/json', bytes: 3 },
                    capabilities: ['deterministic'], acceptedEvidenceIds: ['result'] },
            });
        });
        let datasetAccess = true;
        let proof: 'full_workload' | 'numeric_statement_only' = 'numeric_statement_only';
        let experimentId = 'evaluation';
        let proofStatus: 'passed' | 'failed' = 'passed';
        const connected = createDurableGovernanceAdapter({
            currentPolicy: (_state, actor) => datasetAccess && users.slice(0, 3).some(id => id === actor.userId) ?
                { scope, manifestId: manifest.manifestId, datasets, experimentId, experimentVersion: 'v1',
                    policyDigest: sha('policy'), monitoringPolicyDigest: sha('monitor'), environments: ['research'] } : undefined,
            acceptedProof: () => ({ workload: proof, receiptId: 'proof-receipt', status: proofStatus }),
        });
        const instance = createApp(repo, org, security, undefined, connected);
        async function submit() {
            const response = await request(0, '/governance/reviews', 'POST', { modelId: model, artifactId: artifact,
                intendedUse: 'Policy-bound research', reviewerIds: [users[1]], reason: 'Review evidence' }, 'fixture', instance);
            expect(response.status).toBe(201);
            return (await response.json()).review;
        }
        async function detail(id: string) {
            return (await request(1, `/governance/reviews/${id}`, 'GET', undefined, 'fixture', instance)).json();
        }
        const approve = (id: string) => request(1, `/governance/reviews/${id}/decisions`, 'POST',
            { decision: 'approve', reason: 'Read scoped bytes' }, 'fixture', instance);

        const numeric = await submit();
        expect((await detail(numeric.id)).observation).toMatchObject({ proof: { status: 'blocked' }, evaluation: { status: 'passed' } });
        expect((await approve(numeric.id)).status).toBe(503);
        proof = 'full_workload';
        proofStatus = 'failed';
        const failed = await submit();
        expect((await detail(failed.id)).observation).toMatchObject({
            proof: { status: 'failed' }, evaluation: { status: 'passed' },
        });
        expect((await approve(failed.id)).status).toBe(503);
        proofStatus = 'passed';
        experimentId = 'other-experiment';
        const noEvaluation = await submit();
        expect((await detail(noEvaluation.id)).observation).toMatchObject({ proof: { status: 'passed' }, evaluation: { status: 'not_run' } });
        expect((await approve(noEvaluation.id)).status).toBe(503);
        experimentId = 'evaluation';
        const good = await submit();
        expect((await approve(good.id)).status).toBe(200);
        const authorized = await request(2, '/governance/releases', 'POST', release(good.id), 'durable-evidence-release', instance);
        expect(authorized.status).toBe(202);
        const promotion = await authorized.json();
        expect(promotion.executionState).toBe('not_executed');
        proofStatus = 'failed';
        expect(await detail(good.id)).toMatchObject({
            effectiveStatus: 'stale', review: good,
            observation: { proof: { status: 'failed' }, evaluation: { status: 'passed' } },
            releases: [{ id: promotion.authorization.id, currentlyEffective: false, executionState: 'not_executed' }],
        });
        const repeated = await request(2, '/governance/releases', 'POST', release(good.id), 'durable-evidence-release', instance);
        expect(repeated.status).toBe(409);
        expect(await repeated.json()).toMatchObject({ authorization: promotion.authorization, currentlyEffective: false });
        proofStatus = 'passed';
        experimentId = 'other-experiment';
        expect((await detail(good.id)).effectiveStatus).toBe('stale');
        datasetAccess = false;
        for (const suffix of ['', `/artifacts/${artifact}`]) {
            expect((await request(1, `/governance/reviews/${good.id}${suffix}`, 'GET', undefined, 'fixture', instance)).status).toBe(403);
        }
        const configured = createRuntime({ GEFI_MODE: 'demo', DATABASE_URL: url, GEFI_ORGANIZATION_ID: org,
            GEFI_GOVERNANCE_POLICIES: JSON.stringify([{ scope, modelId: model, artifactId: artifact,
                intendedUse: 'Policy-bound research', manifestId: manifest.manifestId, experimentId: 'evaluation',
                experimentVersion: 'v1', monitoringPolicyDigest: sha('monitor'), environments: ['research'] }]) }, security);
        try {
            const response = await request(0, '/governance/reviews', 'POST', { modelId: model, artifactId: artifact,
                intendedUse: 'Policy-bound research', reviewerIds: [users[1]], reason: 'Read real operator and dataset policy' }, 'fixture', configured.app);
            expect(response.status).toBe(201);
            const { review: durable } = await response.json();
            const path = `/governance/reviews/${durable.id}`;
            const view = await request(1, path, 'GET', undefined, 'fixture', configured.app);
            expect(await view.json()).toMatchObject({ observation: { supported: true, proof: { status: 'blocked' }, evaluation: { status: 'passed' } } });
            expect((await request(4, path, 'GET', undefined, 'fixture', configured.app)).status).toBe(403);
            await db`update domain_project_grants set expires_at=now() where project_id=${scope.projectId} and user_id=${users[1]}`;
            try {
                expect((await request(1, path, 'GET', undefined, 'fixture', configured.app)).status).toBe(403);
                expect((await request(1, path + '/findings', 'POST', { severity: 'blocking', reason: 'Expired project grant' }, 'fixture', configured.app)).status).toBe(403);
            } finally {
                await db`update domain_project_grants set expires_at=null where project_id=${scope.projectId} and user_id=${users[1]}`;
            }
            const retryTime = new Date(now.getTime() + 1_000);
            const retryStamp = retryTime.toISOString();
            await repo.transaction(org, async state => {
                const first = state.experimentResults.find(row => row.id === 'research:result')!;
                const firstResult = ExperimentResult.parse(first.result);
                const retry = ExperimentResult.parse({
                    ...firstResult, id: 'result-2', attemptId: 'attempt-2', parentAttemptId: 'attempt',
                    wire: { schemaVersion: 'gefi.contracts.v1', runId: 'review-run', status: 'failed', sourceRevision: source },
                    startedAt: retryStamp, completedAt: retryStamp, processExitCode: 1, artifacts: [],
                    metrics: [{ id: 'reconciled', value: 0, unit: 'boolean', interval: null, denominator: null }],
                    states: { computation: 'failed', proof: 'not_run', privacy: 'not_run', review: 'unreviewed' },
                });
                state.runAttempts.push({ ...common, createdAt: retryTime, id: 'research:attempt-2', parentAttemptId: 'research:attempt',
                    runId: 'review-run', attempt: { id: 'attempt-2', runId: 'review-run', manifestId: manifest.manifestId,
                        parentAttemptId: 'attempt', createdAt: retryStamp } });
                state.experimentResults.push({ ...first, id: 'research:result-2', attemptId: 'research:attempt-2',
                    createdAt: retryTime, result: retry });
            });
            experimentId = 'evaluation';
            datasetAccess = true;
            expect(await detail(good.id)).toMatchObject({
                effectiveStatus: 'stale', review: good,
                observation: { proof: { status: 'passed' }, evaluation: { status: 'failed' } },
                releases: [{ id: promotion.authorization.id, currentlyEffective: false, executionState: 'not_executed' }],
            });
            const historical = await request(1, `/governance/reviews/${good.id}/artifacts/${artifact}`, 'GET', undefined, 'fixture', instance);
            expect(historical.status).toBe(200);
            expect(sha(await historical.text())).toBe(good.scope.artifactDigest);
            await data.policy({ ...dataPolicy, id: 'review-revoked', version: 2, revoked: true });
            expect((await request(1, path, 'GET', undefined, 'fixture', configured.app)).status).toBe(403);
        } finally {
            await Promise.all([configured.repository.close(), configured.readiness.close()]);
        }
        const recorded = await db`select kind from governance_events where review_id=${good.id} and kind='decision.recorded'`;
        expect(recorded).toHaveLength(1);
    });
    describe('release execution outcomes (#83)', () => {
        const fixtureDigest = sha(JSON.stringify({ synthetic: 'fixture artifact bytes' }));
        const calls: DeploymentRequest[] = [];
        let behaviour: (request: DeploymentRequest) => Promise<DeploymentReport> = async () => { throw new Error('unset'); };
        const report = (request: DeploymentRequest, patch: Partial<DeploymentReport> = {}): DeploymentReport => ({
            ...request, state: 'completed', deploymentRef: `fixture-runtime/${request.environment}/${request.executionId}`,
            monitoring: { state: request.action === 'retire' ? 'retired' : 'active', evidenceRef: `fixture-monitor/${request.executionId}` },
            detailCode: 'fixture_runtime_applied', ...patch,
        });
        const deployer: GovernanceAdapter = { inspect: () => structuredClone(observation), deploy: async (request) => { calls.push(structuredClone(request)); return behaviour(request); } };
        const deploying = () => createApp(repo, org, security, undefined, deployer);
        const execute = (id: string, actor = 2, instance = deploying()) => request(actor, `/governance/releases/${id}/executions`, 'POST', undefined, 'fixture', instance);
        async function authorized(key: string, environment = 'research', targetId: string | null = null, action = 'promote', reviewId?: string) {
            const id = reviewId ?? (await approved()).id;
            const response = await request(2, '/governance/releases', 'POST', release(id, environment, targetId, action), key);
            expect(response.status).toBe(202);
            return { reviewId: id, authorization: (await response.json()).authorization };
        }
        const rows = (id: string) => db`select kind,action,environment,artifact_digest,reported_artifact_digest,deployment_ref,detail_code,recorded_by from release_executions where authorization_id=${id} order by kind`;
        beforeEach(() => { calls.length = 0; behaviour = async (request) => report(request); });
        it('keeps an authorization unexecuted when no deployment adapter is configured', async () => {
            const { reviewId, authorization } = await authorized('exec-no-adapter');
            const response = await execute(authorization.id, 2, app());
            expect(response.status).toBe(503);
            expect(await response.json()).toMatchObject({ error: 'deployment_adapter_unavailable', executionState: 'not_executed', execution: null });
            expect(await rows(authorization.id)).toHaveLength(0);
            const detail = await (await request(1, `/governance/reviews/${reviewId}`)).json();
            expect(detail.releases.find((r: { id: string }) => r.id === authorization.id).executionState).toBe('not_executed');
        });
        it('records a completed promotion bound to the authorized artifact and replays it without redeploying', async () => {
            const { reviewId, authorization } = await authorized('exec-complete');
            const response = await execute(authorization.id);
            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.executionState).toBe('completed');
            expect(body.execution).toMatchObject({ kind: 'completed', action: 'promote', environment: 'research', artifactDigest: fixtureDigest, reportedArtifactDigest: fixtureDigest, recordedBy: users[2] });
            expect(calls).toHaveLength(1);
            expect(calls[0]).toMatchObject({ authorizationId: authorization.id, organizationId: org, action: 'promote', environment: 'research', artifactDigest: fixtureDigest, monitoringPolicyDigest: authorization.monitoringPolicyDigest, targetId: null });
            expect(body.execution.deploymentRef).toBe(`fixture-runtime/research/${calls[0].executionId}`);
            const again = await execute(authorization.id, 2, deploying());
            expect(again.status).toBe(200);
            expect((await again.json()).execution.id).toBe(body.execution.id);
            expect(calls).toHaveLength(1);
            expect((await rows(authorization.id)).map(r => r.kind)).toEqual(['completed', 'dispatched']);
            const detail = await (await request(1, `/governance/reviews/${reviewId}`)).json();
            expect(detail.releases.find((r: { id: string }) => r.id === authorization.id)).toMatchObject({ executionState: 'completed', execution: { id: body.execution.id } });
            const kinds = (await db`select kind from governance_events where review_id=${reviewId} order by created_at`).map(e => e.kind);
            expect(kinds).toEqual(expect.arrayContaining(['release.authorized', 'release.dispatched', 'release.completed']));
            const repeatedAuthorization = await request(2, '/governance/releases', 'POST', release(reviewId), 'exec-complete');
            expect((await repeatedAuthorization.json()).executionState).toBe('completed');
        });
        // #83 after #844: drift withdraws an executed promotion's effectiveness. Restarting means a new review of the
        // current scope, decided and authorized through the ordinary routes; both reviews stay readable afterwards.
        it.each(['model', 'dataset', 'policy', 'evidence'])('restarts review after %s drift through the ordinary promotion path and keeps both histories', async change => {
            const first = await authorized(`restart-${change}-initial`);
            expect((await execute(first.authorization.id)).status).toBe(201);
            const original = await (await request(1, `/governance/reviews/${first.reviewId}`)).json();
            const originalDecision = original.events.find((e: { kind: string }) => e.kind === 'decision.recorded');
            const artifactV2 = randomUUID(), contentV2 = JSON.stringify({ synthetic: 'fixture artifact bytes, model version 2' });
            try {
                if (change === 'model') await db`update models set version=2 where id=${model}`;
                if (change === 'dataset') observation.datasetDigests = [sha('restarted dataset')];
                if (change === 'policy') observation.policyDigest = sha('restarted policy');
                if (change === 'evidence') observation.evaluation.artifactDigest = sha('restarted evaluation');

                // Withdrawal: the executed promotion is retained but no longer effective, and nothing on the old review
                // can bring it back.
                const withdrawn = await (await request(1, `/governance/reviews/${first.reviewId}`)).json();
                expect(withdrawn).toMatchObject({ effectiveStatus: 'stale', review: original.review,
                    releases: [{ id: first.authorization.id, status: 'authorized', currentlyEffective: false, executionState: 'completed' }] });
                expect((await request(1, `/governance/reviews/${first.reviewId}/decisions`, 'POST', { decision: 'approve', reason: 'Re-approve after drift' })).status).toBe(200);
                expect((await request(1, `/governance/reviews/${first.reviewId}/decisions`, 'POST', { decision: 'reject', reason: 'Rewrite after drift' })).status).toBe(409);
                expect((await (await request(1, `/governance/reviews/${first.reviewId}`)).json()).effectiveStatus).toBe('stale');
                const reused = await request(2, '/governance/releases', 'POST', release(first.reviewId), `restart-${change}-old-review`);
                expect(reused.status).toBe(503);
                expect((await reused.json()).authorization).toMatchObject({ status: 'blocked', reason: 'release_gate:stale:research:target_valid' });

                // Restart: a new request for the current scope. A changed model version also needs an artifact of that
                // version; the earlier artifact is refused rather than re-reviewed.
                let artifactId = artifact, digest = fixtureDigest;
                if (change === 'model') {
                    const refused = await request(0, '/governance/reviews', 'POST', { modelId: model, artifactId: artifact, intendedUse: 'Synthetic fixture paper research', reviewerIds: [users[1]], reason: 'Restart with the earlier artifact' });
                    expect(refused.status).toBe(409);
                    expect(await refused.json()).toEqual({ error: 'stale_artifact' });
                    await db`insert into artifacts(id,organization_id,model_id,kind,model_version,content,sha256,media_type,created_by) values(${artifactV2},${org},${model},'export',2,${contentV2},${sha(contentV2)},'application/json',${users[0]})`;
                    [artifactId, digest] = [artifactV2, sha(contentV2)];
                }
                const restarted = await request(0, '/governance/reviews', 'POST', { modelId: model, artifactId, intendedUse: 'Synthetic fixture paper research', reviewerIds: [users[1]], reason: `Restart review after ${change} drift` });
                expect(restarted.status).toBe(201);
                const { review: next, effectiveStatus } = await restarted.json();
                expect(effectiveStatus).toBe('pending');
                expect(next.scopeHash).not.toBe(original.review.scopeHash);
                expect(next.scope.artifactDigest).toBe(digest);
                // The new request is not approved by the earlier decision, and its submitter cannot decide it.
                const undecided = await request(2, '/governance/releases', 'POST', release(next.id), `restart-${change}-undecided`);
                expect(undecided.status).toBe(503);
                expect((await undecided.json()).authorization).toMatchObject({ status: 'blocked', reason: 'release_gate:pending:research:target_valid' });
                expect((await request(0, `/governance/reviews/${next.id}/decisions`, 'POST', { decision: 'approve', reason: 'Self approval' })).status).toBe(403);
                expect((await request(1, `/governance/reviews/${next.id}/decisions`, 'POST', { decision: 'approve', reason: `Restarted scope examined after ${change} drift` })).status).toBe(200);
                const second = await authorized(`restart-${change}-promote`, 'research', null, 'promote', next.id);
                expect(second.authorization).toMatchObject({ status: 'authorized', artifactDigest: digest });
                const executed = await execute(second.authorization.id);
                expect(executed.status).toBe(201);
                expect((await executed.json()).execution).toMatchObject({ kind: 'completed', action: 'promote', environment: 'research', artifactDigest: digest, reportedArtifactDigest: digest });
                expect(calls.at(-1)).toMatchObject({ authorizationId: second.authorization.id, artifactDigest: digest });

                // Readback through a separate repository: the restarted review is effective, the original keeps its
                // decision, its executed promotion and its artifact bytes, and stays withdrawn.
                const reader = postgresRepository(url!);
                try {
                    const reopened = createApp(reader, org, security, undefined, deployer);
                    const after = await (await request(1, `/governance/reviews/${next.id}`, 'GET', undefined, 'fixture', reopened)).json();
                    // The blocked attempt made before the decision is retained beside the effective promotion.
                    expect(after).toMatchObject({ effectiveStatus: 'approved', releases: [
                        { status: 'blocked', reason: 'release_gate:pending:research:target_valid', currentlyEffective: false, executionState: 'not_executed' },
                        { id: second.authorization.id, status: 'authorized', currentlyEffective: true, executionState: 'completed' }] });
                    const before = await (await request(1, `/governance/reviews/${first.reviewId}`, 'GET', undefined, 'fixture', reopened)).json();
                    expect(before.effectiveStatus).toBe('stale');
                    expect(before.events).toEqual(expect.arrayContaining([originalDecision]));
                    expect(before.releases.find((r: { id: string }) => r.id === first.authorization.id)).toMatchObject({ currentlyEffective: false, executionState: 'completed' });
                    const bytes = await request(1, `/governance/reviews/${first.reviewId}/artifacts/${artifact}`, 'GET', undefined, 'fixture', reopened);
                    expect(bytes.status).toBe(200);
                    expect(sha(await bytes.text())).toBe(fixtureDigest);
                }
                finally { await reader.close(); }
                expect(await db`select id,payload from governance_events where review_id=${first.reviewId} and kind='decision.recorded'`)
                    .toEqual([{ id: originalDecision.id, payload: originalDecision.payload }]);
                expect((await rows(first.authorization.id)).map(r => r.kind)).toEqual(['completed', 'dispatched']);
            }
            finally {
                if (change === 'model') await db`update models set version=1 where id=${model}`;
            }
        });
        it('records completion only with the monitoring confirmation that matches the action, and replays a refusal', async () => {
            const research = await authorized('exec-monitoring-research');
            const retire = await authorized('exec-monitoring-retire', 'research', research.authorization.id, 'retire', research.reviewId);
            const cases = [
                ['exec-no-monitoring-confirmation', research.authorization, null],
                ['exec-monitoring-retired-for-promote', (await authorized('exec-monitoring-retired-for-promote', 'research', null, 'promote', research.reviewId)).authorization,
                    { state: 'retired', evidenceRef: 'fixture-monitor/wrong-state' }],
                ['exec-monitoring-active-for-retire', retire.authorization, { state: 'active', evidenceRef: 'fixture-monitor/wrong-state' }],
            ] as const;
            for (const [, authorization, monitoring] of cases) {
                behaviour = async (request) => report(request, { monitoring });
                const response = await execute(authorization.id);
                expect(response.status).toBe(201);
                expect(await response.json()).toMatchObject({
                    executionState: 'failed', execution: { kind: 'failed', action: authorization.action, detailCode: 'monitoring_confirmation_unavailable' },
                });
                // A later report with the right confirmation cannot overwrite the recorded refusal: it replays without a call.
                const before = calls.length;
                behaviour = async (request) => report(request);
                const replay = await execute(authorization.id, 2, deploying());
                expect(replay.status).toBe(200);
                expect(await replay.json()).toMatchObject({ executionState: 'failed', execution: { detailCode: 'monitoring_confirmation_unavailable' } });
                expect(calls).toHaveLength(before);
                expect((await rows(authorization.id)).map(row => row.kind).sort()).toEqual(['dispatched', 'failed']);
            }
            const events = await db`select kind, payload from governance_events where review_id=${research.reviewId} and kind like 'release.%'`;
            const forCase = (id: string) => events.filter(e => (e.payload as { authorizationId?: string }).authorizationId === id);
            for (const [, authorization] of cases) {
                expect(forCase(authorization.id).map(e => e.kind).sort()).toEqual(['release.authorized', 'release.dispatched', 'release.failed']);
                expect(JSON.stringify(forCase(authorization.id))).not.toContain('fixture-monitor/wrong-state');
            }
        });
        it('keeps an unscoped executor report out of the tenant history', async () => {
            const { authorization, reviewId } = await authorized('exec-unscoped-report');
            for (const patch of [{ organizationId: other }, { authorizationId: randomUUID() }]) {
                behaviour = async (request) => report(request, { ...patch, deploymentRef: 'foreign-deployment' });
                const response = await execute(authorization.id);
                expect(response.status).toBe(503);
                expect(await response.json()).toMatchObject({ executionState: 'outcome_unknown', execution: { deploymentRef: null } });
            }
            expect((await rows(authorization.id)).map(row => row.kind)).toEqual(['dispatched']);
            const detail = await (await request(1, `/governance/reviews/${reviewId}`)).json();
            expect(JSON.stringify(detail)).not.toContain('foreign-deployment');
            behaviour = async (request) => report(request);
            expect((await execute(authorization.id)).status).toBe(201);
            expect(new Set(calls.map(row => row.executionId)).size).toBe(1);
        });
        it('uses the private socket for this authorization and retains monitoring evidence on retry', async () => {
            const { authorization, reviewId } = await authorized('exec-configured-socket');
            const directory = await mkdtemp(join(tmpdir(), 'gefi-release-'));
            const socket = join(directory, 'release.sock');
            const received: { method?: string; path?: string; key?: string | string[]; bearer?: string; body: DeploymentRequest }[] = [];
            const executor = createServer(async (incoming, outgoing) => {
                const chunks: Buffer[] = [];
                for await (const chunk of incoming) chunks.push(chunk);
                const body: DeploymentRequest = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                received.push({ method: incoming.method, path: incoming.url, key: incoming.headers['idempotency-key'], bearer: incoming.headers.authorization, body });
                outgoing.setHeader('Content-Type', 'application/json');
                outgoing.end(received.length === 1 ? JSON.stringify({ invalid: 'oversize'.repeat(3000) }) : JSON.stringify(report(body)));
            });
            const runtime = createRuntime({ GEFI_MODE: 'demo', DATABASE_URL: url, GEFI_ORGANIZATION_ID: org,
                GEFI_RELEASE_EXECUTOR_SOCKET: socket }, security, undefined, adapter);
            try {
                await new Promise<void>((resolve, reject) => {
                    executor.once('error', reject);
                    executor.listen(socket, resolve);
                });
                const lost = await execute(authorization.id, 2, runtime.app);
                expect(lost.status).toBe(503);
                expect(await lost.json()).toMatchObject({ executionState: 'outcome_unknown' });
                expect((await execute(authorization.id, 2, runtime.app)).status).toBe(201);
                expect((await execute(authorization.id, 2, runtime.app)).status).toBe(200);
                expect(received).toHaveLength(2);
                expect(received[1]).toEqual(received[0]);
                const { body } = received[0];
                expect(received[0]).toMatchObject({ method: 'POST', path: '/v1/releases/execute', key: body.executionId,
                    body: { organizationId: org, authorizationId: authorization.id, artifactDigest: fixtureDigest,
                        monitoringPolicyDigest: authorization.monitoringPolicyDigest, targetId: null } });
                expect(received[0].bearer).toBeUndefined();
                const details = await (await request(1, `/governance/reviews/${reviewId}`, 'GET', undefined, 'fixture', runtime.app)).json();
                expect(details.events).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'release.completed', payload: expect.objectContaining({
                    executionId: body.executionId, monitoringPolicyDigest: authorization.monitoringPolicyDigest,
                    monitoring: { state: 'active', evidenceRef: `fixture-monitor/${body.executionId}` },
                }) })]));
            } finally {
                await Promise.all([runtime.readiness.close(), runtime.repository.close(), new Promise<void>(resolve => executor.close(() => resolve()))]);
                await rm(directory, { recursive: true, force: true });
            }
        });
        it('keeps an unreported outcome unknown and asks the adapter again with the same execution id', async () => {
            const { authorization } = await authorized('exec-lost');
            behaviour = async () => { throw new Error('runtime unreachable'); };
            const lost = await execute(authorization.id);
            expect(lost.status).toBe(503);
            expect(await lost.json()).toMatchObject({ error: 'deployment_outcome_unknown', executionState: 'outcome_unknown', execution: { kind: 'dispatched' } });
            behaviour = async (request) => ({ ...report(request), unexpected: true } as DeploymentReport);
            expect((await execute(authorization.id)).status).toBe(503);
            behaviour = async (request) => report(request);
            const recovered = await execute(authorization.id);
            expect(recovered.status).toBe(201);
            expect(new Set(calls.map(c => c.executionId)).size).toBe(1);
            expect(calls).toHaveLength(3);
            expect((await rows(authorization.id)).map(r => r.kind)).toEqual(['completed', 'dispatched']);
        });
        it('records failures and identity mismatches without accepting them as executed', async () => {
            const failed = await authorized('exec-failed');
            behaviour = async (request) => report(request, { state: 'failed', deploymentRef: null, detailCode: 'runtime_health_check_failed' });
            const f = await execute(failed.authorization.id);
            expect(f.status).toBe(201);
            expect(await f.json()).toMatchObject({ executionState: 'failed', execution: { detailCode: 'runtime_health_check_failed', deploymentRef: null } });
            const silent = await authorized('exec-no-ref');
            behaviour = async (request) => report(request, { deploymentRef: null });
            expect(await (await execute(silent.authorization.id)).json()).toMatchObject({ executionState: 'failed', execution: { detailCode: 'completed_without_deployment_ref' } });
            for (const [key, patch] of [
                ['exec-other-artifact', { artifactDigest: sha('a different artifact') }], ['exec-other-env', { environment: 'paper' }],
                ['exec-other-action', { action: 'retire' }], ['exec-other-id', { executionId: randomUUID() }],
                ['exec-other-policy', { monitoringPolicyDigest: sha('another policy') }], ['exec-other-target', { targetId: randomUUID() }],
            ] as const) {
                const { authorization } = await authorized(key);
                behaviour = async (request) => report(request, patch as Partial<DeploymentReport>);
                const response = await execute(authorization.id);
                expect(response.status).toBe(502);
                const body = await response.json();
                expect(body).toMatchObject({ executionState: 'identity_mismatch', execution: { kind: 'identity_mismatch', detailCode: 'adapter_identity_mismatch', artifactDigest: fixtureDigest } });
                behaviour = async (request) => report(request);
                const replay = await execute(authorization.id);
                expect(replay.status).toBe(200);
                expect((await replay.json()).executionState).toBe('identity_mismatch');
            }
            // Eight releases, each reviewed and authorised first: the slowest test here, and too slow for the default 5 s on a slow runner.
        }, 30_000);
        it('executes paper promotion, rollback and retirement with their own action and target', async () => {
            const research = await authorized('exec-lineage-research');
            const paper = await authorized('exec-lineage-paper', 'paper', research.authorization.id, 'promote', research.reviewId);
            const rollback = await authorized('exec-lineage-rollback', 'paper', paper.authorization.id, 'rollback', research.reviewId);
            const retire = await authorized('exec-lineage-retire', 'paper', paper.authorization.id, 'retire', research.reviewId);
            for (const { authorization } of [paper, rollback, retire]) {
                const response = await execute(authorization.id);
                expect(response.status).toBe(201);
                expect((await response.json()).execution).toMatchObject({ kind: 'completed', action: authorization.action, environment: 'paper', artifactDigest: fixtureDigest });
            }
            expect(calls.map(c => [c.action, c.targetId])).toEqual([['promote', research.authorization.id], ['rollback', paper.authorization.id], ['retire', paper.authorization.id]]);
        });
        it('executes historical rollback only for a confirmed promotion with current approval and bytes', async () => {
            const promotion = await authorized('exec-historical-promotion');
            expect((await execute(promotion.authorization.id)).status).toBe(201);
            const unconfirmed = await authorized('exec-historical-unconfirmed', 'research', null, 'promote', promotion.reviewId);
            const retired = await authorized('exec-historical-retired', 'research', null, 'promote', promotion.reviewId);
            await authorized('exec-historical-retirement', 'research', retired.authorization.id, 'retire', promotion.reviewId);
            await db`update models set version=2 where id=${model}`;
            try {
                const requested = release(promotion.reviewId, 'research', promotion.authorization.id, 'rollback');
                const authorizeRollback = (key: string, targetId = promotion.authorization.id) =>
                    request(2, '/governance/releases', 'POST', { ...requested, targetId }, key);
                const rejected = await authorizeRollback('exec-historical-unknown', randomUUID());
                expect(rejected.status).toBe(503);
                expect(await rejected.json()).toMatchObject({ authorization: { status: 'blocked', targetId: null } });
                expect((await request(2, '/governance/releases', 'POST', release(promotion.reviewId), 'exec-historical-promote-stale')).status).toBe(503);
                expect((await authorizeRollback('exec-historical-retired-target', retired.authorization.id)).status).toBe(503);

                const pending = await authorizeRollback('exec-historical-rollback-pending', unconfirmed.authorization.id);
                expect(pending.status).toBe(202);
                const pendingId = (await pending.json()).authorization.id;
                const refused = await execute(pendingId);
                expect(refused.status).toBe(409);
                expect(await refused.json()).toMatchObject({ error: 'rollback_target_not_deployed', executionState: 'not_executed' });
                expect(await rows(pendingId)).toHaveLength(0);

                const response = await authorizeRollback('exec-historical-rollback');
                expect(response.status).toBe(202);
                const { authorization } = await response.json();
                expect(authorization).toMatchObject({ targetId: promotion.authorization.id, artifactDigest: fixtureDigest });
                const detail = await (await request(1, `/governance/reviews/${promotion.reviewId}`)).json();
                expect(detail.effectiveStatus).toBe('stale');
                expect(detail.releases.find((row: { id: string }) => row.id === authorization.id)).toMatchObject({
                    currentlyEffective: true, executionState: 'not_executed',
                });
                expect((await authorizeRollback('exec-historical-other-target', authorization.id)).status).toBe(503);

                observation.policyDigest = sha('historical policy changed');
                expect((await authorizeRollback('exec-historical-rollback')).status).toBe(409);
                expect((await execute(authorization.id)).status).toBe(409);
                expect(await rows(authorization.id)).toHaveLength(0);
                observation = baseObservation();
                await db`delete from memberships where organization_id=${org} and user_id=${users[1]}`;
                try {
                    expect((await execute(authorization.id)).status).toBe(409);
                    expect(await rows(authorization.id)).toHaveLength(0);
                } finally {
                    await db`insert into memberships (organization_id,user_id,role) values (${org},${users[1]},'reviewer')`;
                }
                const completed = await execute(authorization.id);
                expect(completed.status).toBe(201);
                expect(await completed.json()).toMatchObject({
                    executionState: 'completed', execution: { action: 'rollback', artifactDigest: fixtureDigest },
                });
                expect((await execute(authorization.id)).status).toBe(200);
                expect(calls.map(({ action, targetId }) => ({ action, targetId }))).toEqual([
                    { action: 'promote', targetId: null },
                    { action: 'rollback', targetId: promotion.authorization.id },
                ]);
            } finally {
                await db`update models set version=1 where id=${model}`;
            }
        });
        it('refuses blocked, stale, unknown and unauthorized executions without dispatching', async () => {
            const r = await approved();
            const blocked = await request(2, '/governance/releases', 'POST', release(r.id, 'live'), 'exec-live-blocked');
            const live = (await blocked.json()).authorization;
            const refused = await execute(live.id);
            expect(refused.status).toBe(409);
            expect((await refused.json()).error).toBe('release_not_authorized');
            const { reviewId, authorization } = await authorized('exec-stale', 'research', null, 'promote', r.id);
            for (const actor of [0, 1, 3, 4])
                expect((await execute(authorization.id, actor)).status).toBe(403);
            expect((await execute(randomUUID())).status).toBe(404);
            observation.evaluation.artifactDigest = sha('changed after authorization');
            const stale = await execute(authorization.id);
            expect(stale.status).toBe(409);
            expect(await stale.json()).toMatchObject({ error: 'release_authorization_not_current', effectiveStatus: 'stale', executionState: 'not_executed' });
            observation = baseObservation();
            observation.monitoringPolicyDigest = sha('changed monitoring policy');
            expect((await execute(authorization.id)).status).toBe(409);
            expect(calls).toHaveLength(0);
            expect(await rows(authorization.id)).toHaveLength(0);
            expect(await rows(live.id)).toHaveLength(0);
            expect((await db`select id from governance_events where review_id=${reviewId} and kind='release.execution_blocked'`).length).toBe(2);
        });
        it('rejects execution rows that differ from the authorization, lack a dispatch or are rewritten in PostgreSQL', async () => {
            const { authorization } = await authorized('exec-sql');
            const insert = (kind: string, patch: { action?: string; environment?: string; digest?: string; reported?: string | null; ref?: string | null } = {}) => db`insert into release_executions(id,organization_id,authorization_id,kind,action,environment,artifact_digest,reported_artifact_digest,deployment_ref,detail_code,recorded_by,created_at) values(${randomUUID()},${org},${authorization.id},${kind},${patch.action ?? 'promote'},${patch.environment ?? 'research'},${patch.digest ?? fixtureDigest},${patch.reported === undefined ? (kind === 'dispatched' ? null : fixtureDigest) : patch.reported},${patch.ref === undefined ? (kind === 'dispatched' ? null : 'fixture-runtime/sql') : patch.ref},'sql_fixture',${users[2]},now())`;
            await expect(insert('completed')).rejects.toMatchObject({ code: '23514' });
            await expect(insert('dispatched', { digest: sha('other artifact') })).rejects.toMatchObject({ code: '23514' });
            await expect(insert('dispatched', { environment: 'paper' })).rejects.toMatchObject({ code: '23514' });
            await expect(insert('dispatched', { action: 'retire' })).rejects.toMatchObject({ code: '23514' });
            await insert('dispatched');
            await expect(insert('dispatched')).rejects.toMatchObject({ code: '23505' });
            await expect(insert('completed', { reported: sha('other artifact') })).rejects.toMatchObject({ code: '23514' });
            await expect(insert('completed', { ref: null })).rejects.toMatchObject({ code: '23514' });
            await insert('completed');
            await expect(insert('failed', { reported: null, ref: null })).rejects.toMatchObject({ code: '23505' });
            await expect(db`update release_executions set deployment_ref='rewritten' where authorization_id=${authorization.id}`).rejects.toMatchObject({ code: '23514' });
            await expect(db`delete from release_executions where authorization_id=${authorization.id}`).rejects.toMatchObject({ code: '23514' });
            const [blocked] = await db`select id from release_authorizations where status='blocked' limit 1`;
            await expect(db`insert into release_executions(id,organization_id,authorization_id,kind,action,environment,artifact_digest,detail_code,recorded_by,created_at) select ${randomUUID()},organization_id,id,'dispatched',action,environment,artifact_digest,'sql_fixture',${users[2]},now() from release_authorizations where id=${blocked.id}`).rejects.toMatchObject({ code: '23514' });
        });
    });
    it('enforces immutable decision/release history in PostgreSQL', async () => {
        await expect(db `update governance_events set reason='rewrite'`).rejects.toMatchObject({ code: '23514' });
        await expect(db `delete from governance_reviews`).rejects.toMatchObject({ code: '23514' });
        await expect(db `update release_authorizations set status='authorized' where status='blocked'`).rejects.toMatchObject({ code: '23514' });
    });
});
describe.skipIf(!url || !restore)('restored governance history', () => {
    it('retains exact review bindings, immutable decisions, blocked outcomes and release lineage', async () => {
        const source = postgresRepository(url!), target = postgresRepository(restore!), db = postgres(restore!);
        try {
            const [tenant] = await db `select id from organizations where slug='governance-fixtures'`;
            const normalized = (s: import('../src/index').MemoryStore) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...v].sort((a, b) => String((a as {
                    id: string;
                }).id).localeCompare(String((b as {
                    id: string;
                }).id)))]));
            const expected = await source.transaction(tenant.id, async (s) => normalized(s)), actual = await target.transaction(tenant.id, async (s) => { expect(s.governanceReviews.length).toBeGreaterThan(0); expect(s.governanceEvents.some(e => e.kind === 'decision.recorded')).toBe(true); expect(s.releaseAuthorizations.some(r => r.status === 'blocked')).toBe(true); expect(s.releaseAuthorizations.some(r => r.action === 'rollback' && r.status === 'authorized')).toBe(true); expect(s.releaseExecutions.some(e => e.kind === 'completed' && e.action === 'rollback')).toBe(true); expect(s.releaseExecutions.some(e => e.kind === 'identity_mismatch')).toBe(true); return normalized(s); });
            expect(actual).toEqual(expected);
            for (const database of [url!, restore!]) {
                const chains = await verifyAuditChains(database);
                expect(chains.ok, JSON.stringify(chains)).toBe(true);
                expect(chains.organizations.find(row => row.organizationId === tenant.id)!.intactThrough).toBeGreaterThan(0);
            }
        }
        finally {
            await source.close();
            await target.close();
            await db.end();
        }
    });
});
