// Actual PostgreSQL/HTTP/native composition with controlled public host services.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,existsSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';
const [ownerArg,driverArg,normalArg,fixtureArg,outArg,source]=process.argv.slice(2);
const owner=resolve(ownerArg),driver=resolve(driverArg),normal=resolve(normalArg),fixture=resolve(fixtureArg),out=resolve(outArg);
const ownerSource=execFileSync('git',['rev-parse','HEAD'],{cwd:owner,encoding:'utf8'}).trim();
// The frozen 3 Dec owner is the compatibility check; the candidate itself is the current-owner variant (#1222).
if(ownerSource!=='45a1bc39396675f400ac6063d3a1e5701a42f55c'&&ownerSource!==source)throw new Error('owner bridge source mismatch');
if(execFileSync('git',['status','--porcelain','--','platform/apps/api/src','platform/packages/db','platform/packages/schemas/src'],{cwd:owner,encoding:'utf8'}).trim())throw new Error('owner source modified');
const load=(p:string)=>import(pathToFileURL(join(owner,p)).href);
const {default:postgres}=await load('platform/packages/db/node_modules/postgres/src/index.js');
const {drizzle}=await load('platform/packages/db/node_modules/drizzle-orm/postgres-js/index.js');
const {migrate}=await load('platform/packages/db/node_modules/drizzle-orm/postgres-js/migrator.js');
const {Hono}=await load('platform/apps/api/node_modules/hono/dist/index.js');
const {postgresRepository}=await load('platform/packages/db/src/repository.ts');
const {createRunManifestRepository}=await load('platform/apps/api/src/run-manifests.ts');
const {createDurableJobs}=await load('platform/apps/api/src/durable-jobs.ts');
const {registerJobWorkerRoutes}=await load('platform/apps/api/src/job-worker-routes.ts');
const {seedSupervisedLedger}=await load('platform/packages/db/tests/fixtures/supervised-ledger.ts');
const exposures=await load('platform/apps/api/src/job-privacy-exposures.ts');
const {pythonReferenceAccountant}=await load('platform/apps/api/src/privacy-ledger.ts');
const {buildManifest}=await load('platform/packages/schemas/src/domain/manifests.ts');
const connection=process.env.GEFI_DURABLE_NATIVE_DATABASE;
if(!connection||new URL(connection).hostname!=='127.0.0.1'||new URL(connection).pathname!=='/gefi_durable_native_test')throw new Error('isolated loopback native-job database required');
const admin=postgres(connection),repo=postgresRepository(connection);
const org='11111111-1111-4111-8111-111111111111',user='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
const scope={tenantId:org,projectId:'public-native-jobs'},subject='github|1072',token='c'.repeat(64);
const hash=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const sleep=(ms:number)=>new Promise(done=>setTimeout(done,ms));
const artifacts=new Map<string,Buffer>(),stops=new Map<string,any>();
let ledger: Awaited<ReturnType<typeof seedSupervisedLedger>>;
const key=(job:string,attempt:string,worker:string,fence:number)=>JSON.stringify([job,attempt,worker,fence]);
const cases:any[]=[],executions:any[]=[];let allowLease=true,peak=0,server:any,activeChild:any;
const grants=()=>({projectIds:[scope.projectId],permissions:['runs:read','runs:write','jobs:write','jobs:work','jobs:recover']});
const artifactServices={resolveGrants:grants,checkBindings:()=>true,async readPermittedArtifact(allowed:any,identity:any,limit:number){
  const value=artifacts.get(identity.id);if(allowed.tenantId!==org||allowed.projectId!==scope.projectId||!value||value.length>limit||hash(value)!==identity.sha256)throw new Error('artifact_unavailable');return value;
}};
// The frozen owner reads a job's ledger operation from its manifest. The current owner takes it from a server-held
// binding, so the harness holds the one the fixture reserved, for the one job that has it (#1222).
const exposureReceiptIds=exposures.manifestJobExposureIds??exposures.createJobExposureResolver((_state:any,spec:any)=>{
  const binding=ledger?.parameters.jobExposure;return binding&&binding.jobId===spec.id&&binding.runId===spec.runId?binding:undefined;
});
const services={resolveGrants:grants,capacity:{cpuSlots:1,memoryBytes:536870912,gpuCount:0},
  approveRun:(_state:any,spec:any)=>spec.id!=='lease-job'||allowLease,
  executionStopped:(_state:any,spec:any,attempt:string,execution:any)=>{
    const report=stops.get(key(spec.id,attempt,execution.workerSubject,execution.fence));
    return !!report&&report.execution.attempt_id===execution.attemptId&&report.confirmedReaped===true;
  },exposureReceiptIds};
const jobs=createDurableJobs(repo,{subject,organizationId:org},services);
const runs=createRunManifestRepository(repo,{subject,organizationId:org},artifactServices);
const app=new Hono();registerJobWorkerRoutes(app,repo,org,{credentials:[{subject,token},{subject:'github|3072',token:'d'.repeat(64)}],jobs:services,artifacts:artifactServices});
const add=(name:string,observation:any)=>{cases.push({name,expectedOutcomeSatisfied:true,observation});writeFileSync(join(out,'progress.json'),JSON.stringify({sourceRevision:source,status:'partial',cases,executions},null,2)+'\n');};
async function api(job:string,command:any,credential=token){
  const response=await fetch(`http://127.0.0.1:${server.address().port}/internal/v1/jobs/${scope.projectId}/${job}`,{method:'POST',headers:{authorization:'Bearer '+credential,'content-type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(10000)});
  return{status:response.status,body:await response.json()};
}
async function expectedApi(job:string,command:any,status:number,error?:string,credential=token){const response=await api(job,command,credential);assert.equal(response.status,status,JSON.stringify(response));if(error)assert.equal(response.body.error,error);return response.body;}
async function launch(job:string,attempt:string,useGenuineWork:boolean,statement:any){
  const config={origin:`http://127.0.0.1:${server.address().port}/`,token,tenant:org,project:scope.projectId,job,attempt,subject,backend:useGenuineWork?fixture:normal,repeatWork:useGenuineWork,statement};
  const path=join(out,attempt+'.host-config.json');writeFileSync(path,JSON.stringify(config),{mode:0o600});
  const child=spawn(driver,[path],{stdio:['pipe','pipe','pipe']});activeChild=child;
  const exit=once(child,'exit');const events:any[]=[];let stderr='';let closed=false;child.on('close',()=>{closed=true;});
  child.stderr.on('data',b=>{stderr+=b.toString();if(stderr.length>65536)child.kill('SIGKILL');});
  createInterface({input:child.stdout}).on('line',line=>{if(line.length>2**20)throw new Error('oversized trusted host event');events.push(JSON.parse(line));});
  async function event(name:string){for(let i=0;i<10000;i++){const found=events.find(e=>e.event===name);if(found)return found;if(closed)throw new Error('native driver failed: '+stderr);await sleep(2);}throw new Error('native driver event timeout: '+name);}
  const prepared=await event('prepared');unlinkSync(path);const fence=prepared.execution.fence;
  assert.equal(prepared.execution.job_id,job);assert.equal(prepared.execution.attempt_id,attempt);assert.equal(prepared.execution.worker_subject,subject);
  return{child,exit,events,event,prepared,fence,nativeBinarySha256:hash(readFileSync(config.backend)),stderr:()=>stderr};
}
async function observe(job:string,handle:any){
  const pid=handle.prepared.observations.find((x:any)=>x.jobId)?.pid;assert.ok(pid);
  const status=readFileSync(`/proc/${pid}/status`,'utf8');const value=Number(status.match(/^VmHWM:\s+(\d+) kB$/m)?.[1])*1024;assert.ok(Number.isSafeInteger(value)&&value>0);
  peak=Math.max(peak,value);await expectedApi(job,{command:'observe',fence:handle.fence,measurements:{cpuSeconds:null,peakMemoryBytes:peak,artifactBytes:null,costMicros:null}},200);
  return{pid,observedResidentLifetimePeakRssBytes:value,cumulativeJobPeakRssBytes:peak,perProcessAddressSpaceLimitBytes:536870912,perJobCpuSeconds:null,costMicros:null};
}
async function finish(handle:any,confirm=true){
  const result=await handle.event('finished');const [code]=await handle.exit;assert.equal(code,0,handle.stderr());activeChild=undefined;
  assert.ok(result.outcome.observations.some((x:any)=>x.event==='supervisor_shutdown'));
  for(const observed of result.outcome.observations.filter((x:any)=>x.exit)){
    assert.equal(observed.exit.reaped,true);assert.equal(observed.exit.cleanupComplete,true);assert.equal(existsSync(`/proc/${observed.pid}`),false);
  }
  const record={execution:result.execution,sourceRevision:source,nativeBinarySha256:handle.nativeBinarySha256,driverSha256:hash(readFileSync(driver)),confirmedReaped:true,earlierObservationSnapshots:[handle.prepared.observations],outcome:result.outcome,events:handle.events,driverExitCode:code};executions.push(record);
  if(confirm)stops.set(key(result.execution.job_id,result.execution.attempt_id,result.execution.worker_subject,result.execution.fence),record);
  return record;
}
let manifest:any;const receipts=new Map<string,any>();let previousAttempt:string|null=null;
async function attempt(id:string,runId:string,parent:string|null){await runs.attempt({id,runId,manifestId:manifest.manifestId,parentAttemptId:parent,createdAt:new Date().toISOString()});}
async function admitProof(handle:any,job:string,runId:string,approvedKey?:any){
  const id='proof-'+handle.prepared.execution.attempt_id,bytes=Buffer.from(handle.prepared.proof.bytes,'base64');assert.equal(bytes.length,128);artifacts.set(id,bytes);
  const receipt={id:'receipt-'+handle.prepared.execution.attempt_id,scope,manifestId:manifest.manifestId,runId,attemptId:handle.prepared.execution.attempt_id,modelVersionId:manifest.body.modelVersionId,
    artifact:{id,sha256:hash(bytes),bytes:bytes.length,mediaType:'application/octet-stream'},createdAt:new Date().toISOString()};
  await runs.recordOutput(receipt);receipts.set(receipt.attemptId,receipt);
  await observe(job,handle);
  handle.child.stdin.write(JSON.stringify({receipt:receipt.id,digest:receipt.artifact.sha256,...(approvedKey?{approvedKey}:{})})+'\n');return receipt;
}
async function expireAndRecover(handle:any,record:any){
  const before=await jobs.get(scope,'lease-job');await sleep(Math.max(0,Date.parse(before.leaseUntil)-Date.now()+50));
  await assert.rejects(()=>jobs.recover(scope,'lease-job'),/worker_stop_unconfirmed/);
  stops.set(key('lease-job',record.execution.attempt_id,subject,record.execution.fence),record);
  allowLease=true;const recovered=await jobs.recover(scope,'lease-job');assert.equal(recovered.stage,'queued');assert.equal(recovered.leaseUntil,null);
  assert.equal(recovered.measurements.peakMemoryBytes,peak);assert.equal(recovered.measurements.cpuSeconds,null);assert.equal(recovered.measurements.costMicros,null);
  assert.ok(recovered.exposureReceiptIds.includes(ledger.releaseId));
  await expectedApi('lease-job',{command:'heartbeat',fence:handle.fence},409,'stale_worker_lease');
  await expectedApi('lease-job',{command:'advance',fence:handle.fence,stage:'completed',receiptId:receipts.get(record.execution.attempt_id).id},409,'stale_worker_lease');
  add('durable_recovery_'+record.execution.attempt_id,{snapshot:recovered,staleAcknowledgementsRejected:true,previousMeasurementsRetained:true,conditionalLedgerExposureRetained:true});
}
try{
  await migrate(drizzle(admin),{migrationsFolder:join(owner,'platform/packages/db/drizzle')});
  await admin`insert into organizations(id,name,slug) values(${org},'Native fixture','native-jobs')`;
  await admin`insert into users(id,email,display_name,identity_subject) values(${user},'worker@example.test','Worker',${subject}),(${other},'other@example.test','Other','github|3072')`;
  await admin`insert into memberships(organization_id,user_id,role) values(${org},${user},'owner'),(${org},${other},'viewer')`;
  server=createServer(async(req,res)=>{const chunks:Buffer[]=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>8192){res.writeHead(413).end();return;}chunks.push(chunk);}const response=await app.request('http://fixture'+req.url,{method:'POST',headers:req.headers as any,body:Buffer.concat(chunks)});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
  const statement=JSON.parse(readFileSync(process.env.GEFI_NATIVE_CONTRACT_FIXTURES!,'utf8')).find((x:any)=>x.name==='structural-request-no-proof-claim').value.statement;
  manifest=await buildManifest({schemaVersion:'gefi.domain.v1',scope,modelDefinitionId:'public-native',modelVersionId:'fzknum-1-0-0',sourceRevision:source,sourceDigest:hash(readFileSync(normal)),environmentDigest:'c'.repeat(64),
    engine:{id:'normal-worker',sha256:hash(readFileSync(normal)),bytes:readFileSync(normal).length,mediaType:'application/octet-stream'},datasets:[],transforms:[],numericalSemanticsId:'fzknum-1-0-0',parameters:{fixture:'public'},policies:['d'.repeat(64)],
    ceilings:{cpuSeconds:60,memoryBytes:536870912,wallSeconds:120,artifactBytes:16384,gpuCount:0,spendingMicros:'0'},requestedAssurance:'none'});await runs.admit(manifest);
  const spec=(id:string,runId:string)=>({schemaVersion:'gefi.domain.v1',id,idempotencyKey:id,scope,runId,manifestId:manifest.manifestId,ceilings:manifest.body.ceilings,inputBytes:128,maxInputBytes:16384,cpuSlots:1,maxAttempts:4,leaseSeconds:5});
  await attempt('cancel-attempt','cancel-run',null);await jobs.admit(spec('cancel-job','cancel-run'));
  await attempt('probe-attempt','probe-run',null);await jobs.admit(spec('capacity-probe','probe-run'));
  await expectedApi('cancel-job',{command:'claim',attemptId:'cancel-attempt'},401,'worker_unauthorized','wrong');add('worker_credential_rejected',{status:401});
  const cancel=await launch('cancel-job','cancel-attempt',true,statement);await admitProof(cancel,'cancel-job','cancel-run');
  const cancelActivity=(await cancel.event('native_observed')).activity;assert.equal(cancelActivity.nativeFinished,false);assert.equal(cancelActivity.nativeCallInProgress,true);assert.ok(cancelActivity.genuineProofsCompleted>=1);await expectedApi('cancel-job',{command:'heartbeat',fence:cancel.fence},409,'stale_worker_lease','d'.repeat(64));
  await jobs.cancel(scope,'cancel-job');await expectedApi('cancel-job',{command:'acknowledge_cancel',fence:cancel.fence,stopped:true},422,'invalid_worker_command');
  await expectedApi('cancel-job',{command:'acknowledge_cancel',fence:cancel.fence},409,'worker_stop_unconfirmed');
  await expectedApi('capacity-probe',{command:'claim',attemptId:'probe-attempt'},409,'capacity_reserved');
  const canceled=await finish(cancel);assert.equal(canceled.outcome.authorityFailure,'cancellation_requested');assert.equal(canceled.outcome.numericResult,null);
  const acceptedCancel=await expectedApi('cancel-job',{command:'acknowledge_cancel',fence:cancel.fence},200);assert.equal(acceptedCancel.stage,'canceled');
  add('genuine_cancellation_capacity_and_trusted_reap',{execution:canceled.execution,capacityRetainedUntilTrustedStop:true,nativeVerifiedBeforeCancellation:cancel.events.find((e:any)=>e.event==='native_observed').activity.nativeVerified});
  const accountant=pythonReferenceAccountant({python:process.env.TEST_ACCOUNTANT_PYTHON!,accountantRoot:resolve(process.env.TEST_ACCOUNTANT_ROOT!),expectedSourceRevision:process.env.TEST_ACCOUNTANT_SOURCE_REVISION!});
  ledger=await seedSupervisedLedger(admin,repo,{organizationId:org,userId:user,subject,role:'owner',email:'worker@example.test'},accountant,'lease-job','lease-run');
  manifest=await buildManifest({...manifest.body,parameters:{...manifest.body.parameters,...ledger.parameters}});await runs.admit(manifest);
  await attempt('lease-a','lease-run',null);await jobs.admit(spec('lease-job','lease-run'));
  assert.equal((await jobs.get(scope,'lease-job')).exposureReceiptIds.length,0);
  const marker=await ledger.markPossible();assert.equal(marker.newlyMarked,true);
  const a=await launch('lease-job','lease-a',true,statement);await admitProof(a,'lease-job','lease-run');const leaseActivity=(await a.event('native_observed')).activity;assert.equal(leaseActivity.nativeFinished,false);assert.ok(leaseActivity.genuineProofsCompleted>=1);allowLease=false;
  const lost=await finish(a,false);assert.equal(lost.outcome.numericResult,null);assert.ok(lost.outcome.authorityFailure);await expireAndRecover(a,lost);
  add('genuine_lease_authority_loss',{execution:lost.execution,authorityFailure:lost.outcome.authorityFailure});
  await attempt('lease-b','lease-run','lease-a');const b=await launch('lease-job','lease-b',true,statement);assert.notDeepEqual(b.prepared.key,a.prepared.key);await admitProof(b,'lease-job','lease-run');
  const active=await b.event('native_observed');assert.equal(active.activity.nativeFinished,false);assert.equal(active.activity.nativeCallInProgress,true);assert.ok(active.activity.genuineProofsCompleted>=1);process.kill(active.activity.pid,'SIGKILL');const dead=await finish(b,false);
  assert.equal(dead.outcome.numericResult,null);assert.ok(dead.outcome.observations.some((x:any)=>x.exit?.signal===9&&x.exit?.reaped));
  await expireAndRecover(b,dead);add('actual_native_child_sigkill',{execution:dead.execution,pid:active.activity.pid,reaped:true,freshReplacementKey:dead.outcome.observations.filter((x:any)=>x.event==='worker_ready').at(-1)?.key});
  await attempt('lease-c','lease-run','lease-b');const c=await launch('lease-job','lease-c',false,statement);assert.notDeepEqual(c.prepared.key,b.prepared.key);
  await expectedApi('lease-job',{command:'read_artifact',fence:c.fence,receiptId:receipts.get('lease-a').id},409,'output_not_committed');
  await admitProof(c,'lease-job','lease-run',b.prepared.key);const old=await finish(c,false);assert.equal(old.outcome.error,'old_key_context_rejected');
  assert.equal(old.outcome.observations.filter((x:any)=>x.jobId).length,1);await expireAndRecover(c,old);
  add('old_admission_proof_and_key_rejected_before_verification',{otherAttemptReceiptStatus:409,keyPolicyError:old.outcome.error,nativeVerificationBegan:false});
  await attempt('lease-d','lease-run','lease-c');const d=await launch('lease-job','lease-d',false,statement);assert.notDeepEqual(d.prepared.key,c.prepared.key);const receipt=await admitProof(d,'lease-job','lease-run');
  const success=await finish(d,false);assert.equal(success.outcome.numericResult.verified,true);assert.equal(success.outcome.executionStoppedObserved,true);
  for(const stage of ['evaluating','publishing'])await expectedApi('lease-job',{command:'advance',fence:d.fence,stage},200);
  await expectedApi('lease-job',{command:'advance',fence:d.fence,stage:'completed',receiptId:receipts.get('lease-a').id},409,'output_not_committed');
  await expectedApi('lease-job',{command:'advance',fence:d.fence,stage:'completed',receiptId:receipt.id},409,'worker_stop_unconfirmed');
  stops.set(key('lease-job','lease-d',subject,d.fence),success);
  const complete=await expectedApi('lease-job',{command:'advance',fence:d.fence,stage:'completed',receiptId:receipt.id},200);assert.equal(complete.stage,'completed');assert.equal(complete.leaseUntil,null);assert.ok(complete.exposureReceiptIds.includes(ledger.releaseId));
  const [storedCompletion]=await admin`select completed_receipt_id,current_attempt_id,worker_subject from domain_jobs where organization_id=${org} and id=${scope.projectId+':lease-job'}`;
  assert.equal(storedCompletion.completed_receipt_id,scope.projectId+':'+receipt.id);assert.equal(storedCompletion.current_attempt_id,scope.projectId+':lease-d');assert.equal(storedCompletion.worker_subject,null);
  add('newly_authorized_genuine_recovery_and_receipt_completion',{execution:success.execution,numericResult:success.outcome.numericResult,completedReceipt:receipt,persistedCompletion:storedCompletion,snapshot:complete});
  const history=await ledger.history();assert.equal(history.reservations.length,0);assert.deepEqual(history.actual.map((row:any)=>row.exposure_id),[ledger.releaseId]);
  const events=await admin`select kind from privacy_release_events where release_id=${ledger.releaseId} order by created_at`;assert.deepEqual(events.map((event:any)=>event.kind),['release.reserved','disclosure.possible']);
  const migrations=await admin`select id,hash from drizzle.__drizzle_migrations order by id`;
  const journalBytes=readFileSync(join(owner,'platform/packages/db/drizzle/meta/_journal.json'));
  const migrationJournal={entries:JSON.parse(journalBytes.toString('utf8')).entries.length,sha256:hash(journalBytes)};
  assert.equal(migrations.length,migrationJournal.entries);
  const report={status:'passed',sourceRevision:source,ownerSourceRevision:ownerSource,migrationJournal,skipped:0,cases,executions,migrations,conditionalLedger:{releaseId:ledger.releaseId,possibleExposures:history.actual.length,events},normalBinarySha256:hash(readFileSync(normal)),genuineWorkFixtureBinarySha256:hash(readFileSync(fixture)),driverSha256:hash(readFileSync(driver)),runtime:{node:process.versions.node,postgres:(await admin`show server_version`)[0].server_version},
    measurementScopes:{addressSpace:'Per-process virtual limit, not observed RSS',rss:'Actual resident-key process VmHWM, carried conservatively across attempts',cpu:'wait4 lifetime user/system observations include resident setup and prior operations; per-job CPU remains null',costMicros:null},
    limitations:['Controlled localhost deployment and configured public worker credentials/storage/grants; not production provisioning or remote attestation.',
      'Failure schedules repeat bounded genuine native prove/verify calls; progress requires a completed extra real proof and another native call in progress. This is a test workload, not a claim about natural single-proof latency.',
      'The real privacy ledger and pinned accountant retain one possible exposure across native retries. The fixture input is public and no private data is dispatched.',
      'Private Packet transport, validated privacy sampler, financial application approval and payment remain unavailable.'],verificationScope:'numeric_statement_only',applicationBinding:'not_proven'};
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({sourceRevision:source,status:'passed',cases:cases.length,attemptExecutions:executions.length,skipped:0}));
}finally{
  if(activeChild&&activeChild.exitCode===null){activeChild.kill('SIGKILL');await once(activeChild,'exit');}
  if(server)await new Promise<void>(done=>server.close(()=>done()));await repo.close();await admin.end();
}
