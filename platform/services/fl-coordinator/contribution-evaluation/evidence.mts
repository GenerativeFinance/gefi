// Adapter only: consume Session 02's existing manifest/evaluation/evidence APIs.
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {DOMAIN_VERSION,bytesDigest,digest} from '../../../packages/schemas/src/domain/common.ts';
import {buildManifest,ManifestRepository} from '../../../packages/schemas/src/domain/manifests.ts';
import {EvidenceRepository,evaluate,type ExperimentResult} from '../../../packages/schemas/src/domain/evidence.ts';
import {CONTRACT_VERSION} from '../../../packages/schemas/src/service-contracts.ts';

const root=fileURLToPath(new URL('../../..',import.meta.url));
const here=fileURLToPath(new URL('.',import.meta.url));
const python=process.env.CONTRIBUTION_PYTHON;
if(!python)throw new Error('CONTRIBUTION_PYTHON must name the actual CPython 3.11 interpreter');
const out=resolve(process.argv[2]??'/tmp/gefi-contribution-evidence');mkdirSync(out,{recursive:true});
const invoke=(args:string[])=>spawnSync(python,args,{cwd:root,encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'},timeout:120000,maxBuffer:2**20});
const description=invoke([join(here,'experiment.py'),'--describe']);
if(description.status!==0)throw new Error(description.stderr);
const metadata=JSON.parse(description.stdout);
if(!metadata.python.startsWith('3.11.'))throw new Error('declared CPython 3.11 profile required');
const sourceRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const sourceFiles=['experiment.py','evidence.mts','tests/test_experiment.py'];
const sourceDigest=await digest('source',await Promise.all([...sourceFiles.map(p=>({path:'contribution-evaluation/'+p,bytes:readFileSync(join(here,p))})),{path:'evaluation/harness.py',bytes:readFileSync(join(root,'evaluation/harness.py'))}].map(async v=>({path:v.path,sha256:await bytesDigest(v.bytes)}))));
const environmentDigest=await digest('environment',{python:metadata.python,platform:metadata.platform,node:process.versions.node});
const context={subjectId:'public-research-evaluator',tenantId:'synthetic',projectIds:['contribution-research'],permissions:['runs:read','runs:write','evidence:read','evidence:write','evidence:publish']};
const scope={tenantId:context.tenantId,projectId:context.projectIds[0]};
const method = 'exact-uniform-fixed-predictor-coalition-shapley-v1';
const policy=await digest('policy',{data:'public_synthetic_only',payments:false,privateEvaluation:false,method});
const engineBytes=readFileSync(join(here,'experiment.py'));
const parameters={...metadata.configuration,protocolDigest:metadata.protocol_digest,scenarios:['baseline','manipulated_count','duplicate_content_new_identity','sybil_split_same_total_count','cohort_without_c']};
const runs=new ManifestRepository();
const manifest=await runs.admit(context,await buildManifest({schemaVersion:DOMAIN_VERSION,scope,modelDefinitionId:'bounded-contribution-research',modelVersionId:'fixed-predictors-v1',sourceRevision,sourceDigest,environmentDigest,engine:{id:'python-fixed-predictor-game',sha256:await bytesDigest(engineBytes),bytes:engineBytes.length,mediaType:'text/x-python'},datasets:[{datasetId:'public-synthetic',snapshotId:metadata.snapshot_id,snapshotDigest:metadata.snapshot_digest,schemaDigest:await digest('data-schema',{features:1,target:'synthetic',rows:96}),policyDigest:policy}],transforms:[],numericalSemanticsId:'python-binary64-fsum-mse',parameters,policies:[policy],ceilings:{cpuSeconds:120,memoryBytes:2**30,wallSeconds:120,artifactBytes:2**20,gpuCount:0,spendingMicros:'0'},requestedAssurance:'none'}));
const repository=new EvidenceRepository(runs);
const plan={schemaVersion:DOMAIN_VERSION,id:'contribution-sensitivity',version:'v2',scope,manifestId:manifest.manifestId,criteria:[{id:'exact-game-efficiency',metricId:'max-efficiency-residual',unit:'synthetic_target^2',operator:'lte' as const,threshold:1e-10,description:'Exact Shapley allocations sum to fixed-predictor grand-coalition improvement within float tolerance'},{id:'count-independent-score',metricId:'count-manipulation-score-delta',unit:'synthetic_target^2',operator:'eq' as const,threshold:0,description:'This uniform fixed-predictor game does not use unverified sample counts'}],requiredArtifactRoles:['research-report','test-summary'],requiredSuite:true};
const criteriaDigest=await repository.registerPlan(context,plan);
const startedAt=new Date().toISOString();
runs.attempt(context,{id:'attempt-public-v2',runId:'public-contribution-run-v2',manifestId:manifest.manifestId,parentAttemptId:null,createdAt:startedAt});
// Register the immutable plan before executing scores; the description computes
// only deterministic public synthetic identity, never held-out performance.
const testCode=`import json,sys,unittest
suite=unittest.defaultTestLoader.discover(sys.argv[1])
r=unittest.TextTestRunner(verbosity=2).run(suite)
print(json.dumps(dict(collected=r.testsRun,passed=r.testsRun-len(r.failures)-len(r.errors)-len(r.skipped),failed=len(r.failures)+len(r.errors),skipped=len(r.skipped))))
sys.exit(0 if r.wasSuccessful() else 1)`;
const tests=invoke(['-c',testCode,join(here,'tests')]);
writeFileSync(join(out,'tests.txt'),tests.stderr);
if(tests.status!==0)throw new Error('actual contribution tests failed; transcript retained');
const suite=JSON.parse(tests.stdout.trim());
if(suite.collected<=0||suite.failed||suite.skipped)throw new Error('required tests missing or skipped');
const run=invoke([join(here,'experiment.py'),'--out',join(out,'research-report.json')]);
writeFileSync(join(out,'execution.txt'),run.stdout+run.stderr);
if(run.status!==0)throw new Error('actual Python experiment failed; transcript retained');
const reportBytes = readFileSync(join(out, 'research-report.json'));
const report = JSON.parse(reportBytes.toString('utf8'));
if(report.source_revision!==sourceRevision||report.snapshot_digest!==metadata.snapshot_digest||report.protocol_digest!==metadata.protocol_digest||JSON.stringify(report.configuration)!==JSON.stringify(metadata.configuration))throw new Error('experiment identity changed');
if (report.method !== method || parameters.scenarios.some(name => report.scenarios[name]?.method !== method)) {
    throw new Error('reported contribution method differs from the admitted method');
}
if (report.access_cost.private_data_read !== false || report.access_cost.private_epsilon !== null ||
    report.access_cost.production_disclosure_authorization !== 'unavailable') {
    throw new Error('private evaluation or disclosure is outside the admitted policy');
}
const completedAt=new Date().toISOString();
const metrics: ExperimentResult['metrics']=[{id:'max-efficiency-residual',value:report.observations.max_efficiency_residual,unit:'synthetic_target^2',denominator:5,interval:null},{id:'count-manipulation-score-delta',value:report.observations.count_manipulation_score_delta,unit:'synthetic_target^2',denominator:3,interval:null}];
for(const row of report.scenarios.baseline.contributions)metrics.push({id:'heldout-'+row.id,value:row.heldout_contribution,unit:'synthetic_target^2',denominator:96,interval:row.nominal_normal_95_interval});
for(const [name,row] of Object.entries(report.paired_owner_contrasts) as [string,any][])metrics.push({id:'owner-a-delta-'+name,value:row.score_delta,unit:'synthetic_target^2',denominator:96,interval:row.nominal_normal_95_interval});
writeFileSync(join(out,'export-disclosure.json'),JSON.stringify({scope:'Existing domain whitelist export only; raw report inventory is separate',metricPointValues:metrics.length,intervalEndpoints:metrics.reduce((n,m)=>n+(m.interval?2:0),0),privateEpsilon:null,privacy:'not_run'},null,2));
const refs=[];
for(const [role,name,bytes] of [['research-report','research-report.json',reportBytes],['test-summary','test-summary.json',Buffer.from(JSON.stringify(suite))]] as const){
    writeFileSync(join(out,name),bytes);
    const receiptId='receipt-'+role;
    await runs.recordOutput(context,{id:receiptId,scope,runId:'public-contribution-run-v2',attemptId:'attempt-public-v2',manifestId:manifest.manifestId,modelVersionId:'fixed-predictors-v1',artifact:{id:'artifact-'+role,sha256:await bytesDigest(bytes),bytes:bytes.length,mediaType:'application/json'},createdAt:completedAt},bytes);
    refs.push({role,receiptId});
}
const status=evaluate(plan,metrics);
await repository.ingest(context,{schemaVersion:DOMAIN_VERSION,id:'contribution-result-v2',experimentId:plan.id,experimentVersion:plan.version,scope,wire:{schemaVersion:CONTRACT_VERSION,runId:'public-contribution-run-v2',sourceRevision,status},attemptId:'attempt-public-v2',parentAttemptId:null,manifestId:manifest.manifestId,environmentDigest,dataVersions:[metadata.snapshot_id],configurationDigest:await digest('configuration',parameters),criteriaDigest,metrics,artifacts:refs,suite,processExitCode:run.status,startedAt,completedAt,states:{computation:status,proof:'not_run',privacy:'not_run',review:'unreviewed'},limitations:[...report.limitations,'Manifest/evidence repositories are the existing in-memory research implementations. Declared resource ceilings are not OS-enforced memory limits.']});
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2));
const domainEvidence = Buffer.from(JSON.stringify(repository.export(context, 'contribution-result-v2', () => true), null, 2));
writeFileSync(join(out, 'domain-evidence.json'), domainEvidence);
const review = {
    sourceRevision,
    manifestId: manifest.manifestId,
    resultId: 'contribution-result-v2',
    attemptId: 'attempt-public-v2',
    protocolDigest: metadata.protocol_digest,
    snapshotDigest: metadata.snapshot_digest,
    evaluationEvidence: { file: 'domain-evidence.json', sha256: await bytesDigest(domainEvidence) },
    researchReport: { receiptId: 'receipt-research-report', bytes: reportBytes.length, sha256: await bytesDigest(reportBytes) },
    evaluation: {
        status,
        method,
        measures: 'declared_public_synthetic_evaluation_payoff',
        payoff: 'zero-baseline MSE minus uniform coalition MSE',
        unit: 'synthetic_target^2',
    },
    allocationReference: {
        method: 'unverified_declared_sample_weight_share',
        measures: 'allocation_proxy',
        payoutEligible: false,
    },
    privateEvaluation: { status: 'not_run', epsilon: null },
    payoutApproval: { status: 'not_authorized', reason: 'independent_authorization_required' },
};
writeFileSync(join(out, 'reward-review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({sourceRevision,status,suite,out,observations:report.observations}));
