import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { postgresRepository } from '../src/repository';
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { digest } from "../../schemas/src/domain/common.js";
import { createDurableGovernanceAdapter } from "../../../apps/api/src/governance-evidence.js";
import { createRuntime } from "../../../apps/api/src/runtime.js";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { createApp } from '../../../apps/api/src/index';
import type { GovernanceObservation, GovernanceAdapter } from '../../../apps/api/src/governance';
import type { ApiSecurity } from '../../../apps/api/src/authorization';
const url = process.env.TEST_GOVERNANCE_DATABASE_URL, restore = process.env.RESTORE_GOVERNANCE_DATABASE_URL;
const org = randomUUID(), other = randomUUID(), model = randomUUID(), artifact = randomUUID(), foreignModel = randomUUID(), foreignArtifact = randomUUID();
const users = Array.from({ length: 5 }, () => randomUUID()), roles = ['developer', 'reviewer', 'admin', 'viewer', 'support'];
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, observation: GovernanceObservation;
const baseObservation = (): GovernanceObservation => ({ supported: true, manifestDigest: sha('synthetic manifest fixture'), datasetDigests: [sha('public synthetic dataset')], policyDigest: sha('fixture research policy'), proof: { status: 'passed', artifactDigest: sha('synthetic proof fixture, not a native proof') }, evaluation: { status: 'passed', artifactDigest: sha('synthetic evaluation fixture') }, monitoringPolicyDigest: sha('fixture monitoring policy'), allowedEnvironments: ['research', 'paper'] });
const adapter: GovernanceAdapter = { inspect: () => structuredClone(observation) };
const security: ApiSecurity = { mode: 'authenticated', audience: 'gefi-fixture', verifyIdentity: async (request) => { const i = Number(request.headers.get('authorization')?.split('_').at(-1)); const now = Math.floor(Date.now() / 1000); return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: `github|${101 + i}`, aud: 'gefi-fixture', iat: now - 1, exp: now + 120 } }; } };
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
    it('rechecks the originally approved artifact when authorizing a rollback after model advancement', async () => {
        const original = await approved();
        const promotion = await request(2, '/governance/releases', 'POST', release(original.id), 'historical-promotion');
        expect(promotion.status).toBe(202);
        const targetId = (await promotion.json()).authorization.id;
        const rollback = release(original.id, 'research', targetId, 'rollback');
        await db `update models set version=2 where id=${model}`;
        try {
            const historicallyApproved = await request(2, '/governance/releases', 'POST', rollback, 'historical-rollback');
            expect(historicallyApproved.status).toBe(202);
            const result = await historicallyApproved.json();
            expect(result).toMatchObject({ executionState: 'not_executed', currentlyEffective: true,
              authorization: { targetId, artifactDigest: original.scope.artifactDigest } });
            const view = await (await request(1, `/governance/reviews/${original.id}`)).json();
            expect(view.effectiveStatus).toBe('stale');
            expect(view.releases.find((row: { id: string }) => row.id === result.authorization.id).currentlyEffective).toBe(true);
            expect((await request(2, '/governance/releases', 'POST', release(original.id), 'stale-promotion')).status).toBe(503);
            expect((await request(2, '/governance/releases', 'POST', { ...rollback, targetId: randomUUID() }, 'unknown-rollback')).status).toBe(503);
            expect((await request(2, '/governance/releases', 'POST', { ...rollback, targetId: result.authorization.id }, 'unapproved-target-type')).status).toBe(503);
            observation.policyDigest = sha('changed rollback policy');
            expect((await request(2, '/governance/releases', 'POST', rollback, 'historical-rollback')).status).toBe(409);
            expect((await request(2, '/governance/releases', 'POST', rollback, 'changed-policy-rollback')).status).toBe(503);
            observation = baseObservation();
            await db `delete from memberships where organization_id=${org} and user_id=${users[1]}`;
            try {
                expect((await request(2, '/governance/releases', 'POST', rollback, 'disabled-historical-approval')).status).toBe(503);
            } finally {
                await db `insert into memberships(organization_id,user_id,role) values(${org},${users[1]},'reviewer')`;
            }
        } finally {
            await db `update models set version=1 where id=${model}`;
        }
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
    it('invalidates previous approval after model, dataset, policy or required evidence changes', async () => {
        for (const change of ['model', 'dataset', 'policy', 'evidence']) {
            observation = baseObservation();
            const r = await approved();
            if (change === 'model')
                await db `update models set version=version+1 where id=${model}`;
            if (change === 'dataset')
                observation.datasetDigests = [sha('changed dataset')];
            if (change === 'policy')
                observation.policyDigest = sha('changed policy');
            if (change === 'evidence')
                observation.evaluation.artifactDigest = sha('different evaluation');
            try {
                const detail = await (await request(2, `/governance/reviews/${r.id}`)).json();
                expect(detail.effectiveStatus).toBe('stale');
                expect((await request(2, '/governance/releases', 'POST', release(r.id), `stale-${change}`)).status).toBe(503);
            }
            finally {
                if (change === 'model')
                    await db `update models set version=1 where id=${model}`;
            }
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

    it('binds reviews to current authorized durable receipts, dataset rights and independent assurance', async () => {
        const scope = { tenantId: org, projectId: 'research' };
        const artifactContent = JSON.stringify({ synthetic: 'fixture artifact bytes' });
        const proofId = randomUUID();
        const proofContent = '{"fixture":"independent proof receipt"}';
        const engine = { id: 'engine', sha256: sha('engine'), mediaType: 'application/octet-stream', bytes: 6 };
        const environment = { id: 'environment', sha256: sha('environment'), mediaType: 'application/json', bytes: 11 };
        await db`insert into domain_projects(organization_id,id) values (${org},${scope.projectId})`;
        for (const id of users.slice(0, 3)) {
            await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
                values (${org},${scope.projectId},${id},ARRAY['models:read','evidence:read','datasets:read','datasets:write'])`;
        }
        await db`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
            values (${org},${scope.projectId},${users[0]},'review-provider')`;
        const data = createProvisionedDatasetRepository(repo, { organizationId: org, subject: 'github|101' });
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
            quality: [{ checkId: 'timestamps', status: 'passed', limitation: 'Synthetic metadata only' }] });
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
        expect((await detail(failed.id)).observation.proof.status).toBe('failed');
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
        expect(await authorized.json()).toMatchObject({ executionState: 'not_executed' });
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
            await data.policy({ ...dataPolicy, id: 'review-revoked', version: 2, revoked: true });
            expect((await request(1, path, 'GET', undefined, 'fixture', configured.app)).status).toBe(403);
        } finally {
            await Promise.all([configured.repository.close(), configured.readiness.close()]);
        }
        const recorded = await db`select kind from governance_events where review_id=${good.id} and kind='decision.recorded'`;
        expect(recorded).toHaveLength(1);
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
            const expected = await source.transaction(tenant.id, async (s) => normalized(s)), actual = await target.transaction(tenant.id, async (s) => { expect(s.governanceReviews.length).toBeGreaterThan(0); expect(s.governanceEvents.some(e => e.kind === 'decision.recorded')).toBe(true); expect(s.releaseAuthorizations.some(r => r.status === 'blocked')).toBe(true); expect(s.releaseAuthorizations.some(r => r.action === 'rollback' && r.status === 'authorized')).toBe(true); return normalized(s); });
            expect(actual).toEqual(expected);
        }
        finally {
            await source.close();
            await target.close();
            await db.end();
        }
    });
});
