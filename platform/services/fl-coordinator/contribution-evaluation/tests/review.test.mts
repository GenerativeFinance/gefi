import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {DOMAIN_VERSION, bytesDigest, digest} from '../../../../packages/schemas/src/domain/common.ts';
import {buildManifest, ManifestRepository} from '../../../../packages/schemas/src/domain/manifests.ts';
import {EvidenceRepository} from '../../../../packages/schemas/src/domain/evidence.ts';
import {CONTRACT_VERSION} from '../../../../packages/schemas/src/service-contracts.ts';
import {METHOD, REVIEW_POLICY, SCENARIOS, reviewContribution} from '../review.mts';

const context = {subjectId:'research-evaluator', tenantId:'synthetic', projectIds:['contribution-research'],
    permissions:['runs:read','runs:write','evidence:read','evidence:write','evidence:publish']};
const scope = {tenantId:context.tenantId, projectId:context.projectIds[0]!};
const at = '2026-12-01T00:00:00Z';
const hash = 'a'.repeat(64);

async function fixture(editReport = (_report: any) => {}, editBody = (_body: any) => {}) {
    // Previously permitted public artifact; these tests never score private data.
    const report = JSON.parse(readFileSync(new URL('../evidence/v2/research-report.json', import.meta.url), 'utf8'));
    report.source_revision = 'b'.repeat(40);
    editReport(report);
    const policy = await digest('policy', REVIEW_POLICY);
    const body = {schemaVersion:DOMAIN_VERSION,scope,modelDefinitionId:'bounded-contribution-research',
        modelVersionId:'fixed-predictors-v1',sourceRevision:'b'.repeat(40),sourceDigest:hash,environmentDigest:hash,
        engine:{id:'python-fixed-predictor-game',sha256:hash,bytes:1,mediaType:'text/x-python'},
        datasets:[{datasetId:'public-synthetic',snapshotId:'public-synthetic-v1',snapshotDigest:report.snapshot_digest,schemaDigest:hash,policyDigest:policy}],
        transforms:[],numericalSemanticsId:'python-binary64-fsum-mse',
        parameters:{...report.configuration,protocolDigest:report.protocol_digest,scenarios:[...SCENARIOS],reviewPolicy:REVIEW_POLICY.version,method:METHOD},
        policies:[policy],ceilings:{cpuSeconds:120,memoryBytes:2**30,wallSeconds:120,artifactBytes:2**20,gpuCount:0,spendingMicros:'0'},requestedAssurance:'none'};
    editBody(body);
    const runs = new ManifestRepository();
    const manifest = await runs.admit(context, await buildManifest(body));
    const repository = new EvidenceRepository(runs);
    const plan = {schemaVersion:DOMAIN_VERSION,id:'contribution-sensitivity',version:'v2',scope,manifestId:manifest.manifestId,
        criteria:[{id:'efficiency',metricId:'efficiency',unit:'synthetic_target^2',operator:'lte',threshold:1e-10,description:'Mechanical efficiency'}],requiredArtifactRoles:['research-report'],requiredSuite:true};
    const criteriaDigest = await repository.registerPlan(context, plan);
    runs.attempt(context,{id:'attempt-public-v2',runId:'public-contribution-run-v2',manifestId:manifest.manifestId,parentAttemptId:null,createdAt:at});
    const bytes = new TextEncoder().encode(JSON.stringify(report));
    const receipt = await runs.recordOutput(context,{id:'receipt-research-report',scope,runId:'public-contribution-run-v2',attemptId:'attempt-public-v2',manifestId:manifest.manifestId,modelVersionId:manifest.body.modelVersionId,
        artifact:{id:'artifact-research-report',sha256:await bytesDigest(bytes),bytes:bytes.length,mediaType:'application/json'},createdAt:at},bytes);
    const input = {schemaVersion:DOMAIN_VERSION,id:'contribution-result-v2',experimentId:plan.id,experimentVersion:plan.version,scope,
        wire:{schemaVersion:CONTRACT_VERSION,runId:'public-contribution-run-v2',sourceRevision:manifest.body.sourceRevision,status:'passed'},
        attemptId:'attempt-public-v2',parentAttemptId:null,manifestId:manifest.manifestId,environmentDigest:hash,dataVersions:['public-synthetic-v1'],
        configurationDigest:await digest('configuration',manifest.body.parameters),criteriaDigest,
        metrics:[{id:'efficiency',value:0,unit:'synthetic_target^2',denominator:5,interval:null}],artifacts:[{role:'research-report',receiptId:receipt.id}],
        suite:{collected:1,passed:1,failed:0,skipped:0},processExitCode:0,startedAt:at,completedAt:at,
        states:{computation:'passed',proof:'not_run',privacy:'not_run',review:'unreviewed'},limitations:['Public synthetic mechanical fixture only.']};
    await repository.ingest(context,input);
    const review = (auth = context, value = bytes) => reviewContribution(auth,runs,repository,input.id,value);
    return {review,report,bytes,runs,repository,manifest,input,receipt};
}

test('readback binds actual admitted bytes, payoff, proxy and non-payment policy', async () => {
    const f = await fixture(); const {review,domainEvidence} = await f.review();
    assert.equal(review.researchReport.sha256,await bytesDigest(f.bytes));
    assert.equal(review.evaluationEvidence.sha256,await bytesDigest(domainEvidence));
    assert.equal(review.manifestId,f.manifest.manifestId);
    assert.equal(review.policyDigest,await digest('policy',REVIEW_POLICY));
    assert.equal(review.evaluation.measures,'declared_public_synthetic_evaluation_payoff');
    assert.equal(review.allocationReference.measures,'allocation_proxy');
    assert.equal(review.allocationReference.payoutEligible,false);
    assert.equal(review.payoutApproval.status,'not_authorized');
    assert.equal(review.privateEvaluation.epsilon,null);
});

test('substituted or truncated bytes fail at receipt consumption', async () => {
    const f = await fixture(); const changed = f.bytes.slice(); changed[20] ^= 1;
    for (const bytes of [changed,f.bytes.slice(0,-1)]) await assert.rejects(f.review(context,bytes),/contribution_report_receipt_mismatch/);
    await f.review();
});

test('a receipt from another attempt fails in owner evidence admission', async () => {
    const f = await fixture();
    f.runs.attempt(context,{id:'another-attempt',runId:'another-run',manifestId:f.manifest.manifestId,parentAttemptId:null,createdAt:at});
    await f.runs.recordOutput(context,{...f.receipt,id:'another-receipt',attemptId:'another-attempt',runId:'another-run'},f.bytes);
    await assert.rejects(f.repository.ingest(context,{...f.input,id:'another-result',artifacts:[{role:'research-report',receiptId:'another-receipt'}]}),/artifact_lineage_mismatch/);
});

test('same bytes and digest under a foreign tenant/project or missing permission are denied', async () => {
    const f = await fixture();
    for (const auth of [{...context,tenantId:'foreign'},{...context,projectIds:['foreign']},
        {...context,permissions:context.permissions.filter(p => p !== 'evidence:read')},
        {...context,permissions:context.permissions.filter(p => p !== 'runs:read')},
        {...context,permissions:context.permissions.filter(p => p !== 'evidence:publish')}]) {
        await assert.rejects(f.review(auth),/not_found/);
    }
    await f.review();
});

test('versioned policy and selected method must match before reviewing', async () => {
    for (const mutate of [(b:any)=>b.parameters.reviewPolicy='unapproved-v2',(b:any)=>b.parameters.method='tmc-proxy-v1',
        (b:any)=>b.policies=[hash],(b:any)=>b.datasets[0].policyDigest=hash,
        (b:any)=>b.parameters.scenarios=['baseline'],(b:any)=>b.modelVersionId='another-model']) {
        const f = await fixture(undefined,mutate);
        await assert.rejects(f.review(),/contribution_review_policy_mismatch/);
    }
});

test('even admitted producer bytes cannot substitute method or undeclared cohort', async () => {
    for (const mutate of [(r:any)=>r.method='causal-model-value-v1',(r:any)=>r.scenarios.baseline.method='proxy-v1',
        (r:any)=>delete r.scenarios.cohort_without_c,(r:any)=>r.scenarios.unregistered=r.scenarios.baseline]) {
        const f = await fixture(mutate); await assert.rejects(f.review(),/contribution_report_method_mismatch/);
    }
});

test('source, protocol, snapshot or configuration substitutions are rejected', async () => {
    // Bind the manifest first, then stage a deliberately forged producer artifact.
    for (const key of ['source_revision','snapshot_id','snapshot_digest','protocol_digest','configuration']) {
        const f = await fixture();
        const changed = {...f.report,[key]:key==='configuration'?{bootstrap:4}:'c'.repeat(key==='source_revision'?40:64)};
        const other = await fixture(r=>Object.assign(r,changed),b=>{
            b.sourceRevision=f.manifest.body.sourceRevision;
            b.datasets[0].snapshotDigest=f.manifest.body.datasets[0]!.snapshotDigest;
            b.parameters=f.manifest.body.parameters;
        });
        await assert.rejects(other.review(),/contribution_report_identity_mismatch/);
    }
});

test('private evaluation or zero-epsilon claims never become approved review output', async () => {
    for (const mutate of [(r:any)=>r.access_cost.private_data_read=true,(r:any)=>r.access_cost.private_epsilon=0,
        (r:any)=>r.access_cost.production_disclosure_authorization='approved',
        (r:any)=>r.disclosure_inventory.private_epsilon=0,
        (r:any)=>r.scenarios.baseline.cost.private_release='approved']) {
        const f = await fixture(mutate); await assert.rejects(f.review(),/contribution_private_evaluation_unavailable/);
    }
});
