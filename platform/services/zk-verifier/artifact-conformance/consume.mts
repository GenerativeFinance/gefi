// Controlled owner-interface fixture, not a production worker authority/store.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [ownerArg,binaryArg,outArg,source]=process.argv.slice(2);
if(!ownerArg||!binaryArg||!outArg||!source)throw new Error('owner, normal binary, output and exact service source required');
const owner=resolve(ownerArg),binary=resolve(binaryArg),out=resolve(outArg);
const ownerSource=execFileSync('git',['rev-parse','HEAD'],{cwd:owner,encoding:'utf8'}).trim();
// The frozen 3 Dec owner is the compatibility check; the candidate itself is the current-owner variant (#1222).
if(ownerSource!=='6384fe24bcead7743e69bc7a9af88fa0be56ca39'&&ownerSource!==source)throw new Error('owner source mismatch');
if(execFileSync('git',['status','--porcelain','--','platform/apps/api/src','platform/packages/db','platform/packages/schemas/src'],{cwd:owner,encoding:'utf8'}).trim())throw new Error('owner source modified');
const load=(path:string)=>import(pathToFileURL(join(owner,path)).href);
const {default:postgres}=await load('platform/packages/db/node_modules/postgres/src/index.js');
const {drizzle}=await load('platform/packages/db/node_modules/drizzle-orm/postgres-js/index.js');
const {migrate}=await load('platform/packages/db/node_modules/drizzle-orm/postgres-js/migrator.js');
const {postgresRepository}=await load('platform/packages/db/src/repository.ts');
const {createRunManifestRepository}=await load('platform/apps/api/src/run-manifests.ts');
const {buildManifest}=await load('platform/packages/schemas/src/domain/manifests.ts');
const connection=process.env.GEFI_NATIVE_ARTIFACT_DATABASE;
if(!connection||new URL(connection).hostname!=='127.0.0.1'||new URL(connection).pathname!=='/gefi_native_artifacts_test')throw new Error('dedicated loopback artifact database required');
const admin=postgres(connection),repository=postgresRepository(connection);
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const org='11111111-1111-4111-8111-111111111111',foreign='22222222-2222-4222-8222-222222222222';
const user='33333333-3333-4333-8333-333333333333',otherUser='44444444-4444-4444-8444-444444444444';
const scope={tenantId:org,projectId:'numeric-public-fixture'};
const serviceToken='a'.repeat(64),brokerToken='b'.repeat(64),records=new Map<string,any>();
let resolverCalls=0,verificationDispatches=0,mode='original';
let artifactBytes=Buffer.alloc(0);
const cases:any[]=[];
const broker=createServer((req,res)=>{
  if(req.headers.authorization!=='Bearer '+brokerToken){res.writeHead(401).end();return;}
  const id=decodeURIComponent((req.url??'').split('/').at(-1)??'');const record=records.get(id);
  if(!record){res.writeHead(404).end();return;}
  res.setHeader('content-type','application/json');res.end(JSON.stringify(record));
});
await new Promise<void>(done=>broker.listen(0,'127.0.0.1',done));
const brokerPort=(broker.address() as any).port;
const temporary=createServer();await new Promise<void>(done=>temporary.listen(0,'127.0.0.1',done));
const port=(temporary.address() as any).port;await new Promise<void>(done=>temporary.close(()=>done()));
const child=spawn(binary,[],{env:{PATH:process.env.PATH??'',ZK_VERIFIER_BIND:'127.0.0.1:'+port,
  GEFI_GENUINE_VERIFIER_MODE:'research_linux_process',GEFI_VERIFIER_SERVICE_TOKEN:serviceToken,
  GEFI_VERIFIER_BROKER_TOKEN:brokerToken,GEFI_VERIFIER_BROKER_URL:'http://127.0.0.1:'+brokerPort+'/',
  GEFI_VERIFIER_SOURCE_REVISION:source},stdio:['ignore','ignore','pipe']});
let stderr='';child.stderr.on('data',b=>{stderr+=b.toString();if(stderr.length>65536)child.kill('SIGKILL');});
async function request(path:string,value?:unknown){
  const response=await fetch('http://127.0.0.1:'+port+path,{method:value===undefined?'GET':'POST',
    headers:{authorization:'Bearer '+serviceToken,'content-type':'application/json'},
    body:value===undefined?undefined:JSON.stringify(value),signal:AbortSignal.timeout(15000)});
  return {status:response.status,body:path==='/health'?await response.text():await response.json()};
}
const at=()=>new Date().toISOString(),until=()=>new Date(Date.now()+120000).toISOString();
try{
  for(let i=0;;i++){
    try{if((await request('/health')).status===200)break;}catch{}
    if(i>500||child.exitCode!==null)throw new Error('required normal Linux native service unavailable: '+stderr);
    await new Promise(done=>setTimeout(done,20));
  }
  await migrate(drizzle(admin),{migrationsFolder:join(owner,'platform/packages/db/drizzle')});
  await admin`insert into organizations (id,name,slug) values (${org},'Public fixture','native-owner'),(${foreign},'Foreign','native-foreign')`;
  await admin`insert into users (id,email,display_name,identity_subject) values (${user},'owner@example.test','Owner','github|native-owner'),(${otherUser},'foreign@example.test','Foreign','github|native-foreign')`;
  await admin`insert into memberships (organization_id,user_id,role) values (${org},${user},'owner'),(${foreign},${otherUser},'owner')`;
  const fixturePath=new URL('../../../contracts/v2/fixtures.json',import.meta.url);
  const fixture=structuredClone(JSON.parse(readFileSync(fixturePath,'utf8')).find((x:any)=>x.name==='structural-request-no-proof-claim').value);
  const key=await request('/v2/key-context');assert.equal(key.status,200);
  const proof=await request('/v2/prove/numeric-statement',fixture.statement);assert.equal(proof.status,200);
  artifactBytes=Buffer.from(proof.body.bytes,'base64');assert.equal(artifactBytes.length,128);
  const artifact={id:'public-native-proof',sha256:hash(artifactBytes),bytes:128,mediaType:'application/octet-stream'};
  const services={resolveGrants:()=>({projectIds:[scope.projectId],permissions:['runs:read','runs:write']}),checkBindings:()=>true,
    async readPermittedArtifact(allowed:any,identity:any,limit:number){
      resolverCalls++;
      if(allowed.tenantId!==org||allowed.projectId!==scope.projectId||identity.sha256!==artifact.sha256||limit!==128)throw new Error('artifact_unavailable');
      if(mode==='revoke-during-read')await admin`delete from memberships where organization_id=${org} and user_id=${user}`;
      const bytes=Buffer.from(artifactBytes);if(mode==='substituted')bytes[0]^=1;return bytes;
    }};
  const runs=createRunManifestRepository(repository,{organizationId:org,subject:'github|native-owner'},services);
  const body={schemaVersion:'gefi.domain.v1',scope,modelDefinitionId:'public-numeric',modelVersionId:'fzknum-1-0-0',
    sourceRevision:source,sourceDigest:hash(readFileSync(binary)),environmentDigest:'c'.repeat(64),engine:{...artifact,id:'native-engine',sha256:hash(readFileSync(binary)),bytes:statSync(binary).size},
    datasets:[],transforms:[],numericalSemanticsId:'fzknum-1-0-0',parameters:{fixture:'public'},policies:['d'.repeat(64)],
    ceilings:{cpuSeconds:10,memoryBytes:536870912,wallSeconds:60,artifactBytes:16384,gpuCount:0,spendingMicros:'0'},requestedAssurance:'none'};
  const manifest=await buildManifest(body);await runs.admit(manifest);
  const first={id:'attempt-one',runId:'native-consumption',manifestId:manifest.manifestId,parentAttemptId:null,createdAt:at()};await runs.attempt(first);
  const second={...first,id:'attempt-two',parentAttemptId:first.id,createdAt:at()};await runs.attempt(second);
  const receipt=(id:string,attemptId:string)=>({id,scope,manifestId:manifest.manifestId,runId:first.runId,attemptId,modelVersionId:body.modelVersionId,artifact,createdAt:at()});
  const prior=receipt('prior-receipt',first.id),active=receipt('active-receipt',second.id);
  await runs.recordOutput(prior);await runs.recordOutput(active);
  // Controlled trusted active-attempt context: not supplied by a proof caller.
  // Production job-to-context/worker authority remains Session01's activation interface.
  const authorized={scope,manifestId:manifest.manifestId,runId:first.runId,attemptId:second.id,modelVersionId:body.modelVersionId};
  async function consume(repository:any,id:string,expected=authorized){
    const resolved=await repository.retrieve(expected.scope,id);
    for(const field of ['manifestId','runId','attemptId','modelVersionId'])if(resolved.receipt[field]!==expected[field])throw new Error('service_receipt_context_mismatch');
    const input=structuredClone(fixture);input.requestId='consumption-'+verificationDispatches;
    input.expected.admissionContextId=input.requestId;input.expected.key=key.body;
    input.expected.proofArtifact.sha256=resolved.receipt.artifact.sha256;
    input.proof={...proof.body,bytes:Buffer.from(resolved.bytes).toString('base64')};input.deadlineAt=until();
    records.set(input.expected.admissionContextId,{requestId:input.requestId,expected:structuredClone(input.expected),activeKey:key.body,admissionExpiresAt:until()});
    verificationDispatches++;const result=await request('/v2/verify/numeric-statement',input);
    assert.equal(result.status,200);assert.equal(result.body.verified,true);assert.equal(result.body.verificationScope,'numeric_statement_only');assert.equal(result.body.applicationBinding,'not_proven');
    return result.body;
  }
  async function rejected(name:string,stage:string,action:()=>Promise<any>,error:RegExp){
    const before=verificationDispatches,reads=resolverCalls;await assert.rejects(action,error);assert.equal(verificationDispatches,before);
    cases.push({name,stage,verificationDispatched:false,nativeVerificationBegan:false,artifactReads:resolverCalls-reads,outcome:'rejected'});
  }
  const positive=await consume(runs,active.id);cases.push({name:'admitted_real_proof_positive',stage:'native_verification',nativeVerificationBegan:true,result:positive});
  mode='substituted';await rejected('substituted_proof_bytes','owner_artifact_digest_check',()=>consume(runs,active.id),/artifact_digest_or_size_mismatch/);mode='original';
  await rejected('receipt_from_another_attempt','service_active_receipt_binding',()=>consume(runs,prior.id),/service_receipt_context_mismatch/);
  const foreignRuns=createRunManifestRepository(repository,{organizationId:foreign,subject:'github|native-foreign'},services);
  await rejected('correct_digest_wrong_owner','owner_current_authorization',()=>consume(foreignRuns,active.id),/not_found/);
  await rejected('correct_digest_wrong_context','service_active_receipt_binding',()=>consume(runs,active.id,{...authorized,runId:'different-run'}),/service_receipt_context_mismatch/);
  await admin`delete from memberships where organization_id=${org} and user_id=${user}`;
  await rejected('revoked_before_consumption','owner_current_authorization',()=>consume(runs,active.id),/not_found/);
  await admin`insert into memberships (organization_id,user_id,role) values (${org},${user},'owner')`;
  mode='revoke-during-read';await rejected('revoked_after_external_read','owner_final_authorization',()=>consume(runs,active.id),/not_found/);mode='original';
  await admin`insert into memberships (organization_id,user_id,role) values (${org},${user},'owner')`;
  const recovered=await consume(runs,active.id);cases.push({name:'newly_authorized_genuine_consumption_recovery',stage:'native_verification',nativeVerificationBegan:true,result:recovered});
  writeFileSync(join(out,'public-proof.bin'),artifactBytes);
  const migrations=await admin`select id,hash from drizzle.__drizzle_migrations order by id`;
  const journalBytes=readFileSync(join(owner,'platform/packages/db/drizzle/meta/_journal.json'));
  const migrationJournal={entries:JSON.parse(journalBytes.toString('utf8')).entries.length,sha256:hash(journalBytes)};
  assert.equal(migrations.length,migrationJournal.entries);
  const report={sourceRevision:source,ownerSourceRevision:ownerSource,migrationJournal,status:'passed',skipped:0,cases,verificationDispatches,
    receipts:[prior,active],trustedFixtureConsumptionContext:authorized,independentAdmissions:[...records.values()],
    artifactSha256:artifact.sha256,measurements:{perJobCpuSeconds:null,observedPeakRssBytes:null,costMicros:null},normalBinarySha256:hash(readFileSync(binary)),runtime:{node:process.versions.node,postgres:(await admin`show server_version`)[0].server_version},migrations,
    scope:'Actual Linux normal Rust supervisor + PostgreSQL owner artifact retrieval with controlled public storage/grants. No production worker authority, durable job/native lifecycle or Cloudflare deployment is established.',
    activationGaps:['Trusted active-job/attempt/worker/fence resolver and executionStopped bridge are still owner interfaces, not supplied by this fixture.',
      'readPermittedArtifact uses controlled public storage; this is not a Cloudflare R2 deployment test.','Private Packet transport and validated privacy sampler remain unavailable.']};
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({sourceRevision:source,status:'passed',cases:cases.length,verificationDispatches,skipped:0}));
}finally{
  child.kill('SIGTERM');if(child.exitCode===null)await Promise.race([once(child,'exit'),new Promise<void>(done=>setTimeout(()=>{child.kill('SIGKILL');done();},3000))]);
  await new Promise<void>(done=>broker.close(()=>done()));await repository.close();await admin.end();writeFileSync(join(out,'service.stderr.txt'),stderr);
}
