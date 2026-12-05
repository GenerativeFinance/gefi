/**
 * #79/#76 at distinct addresses: the actual Python mTLS coordinator and recipients each in their own Linux network
 * namespace (isolated-transport/topology.py), verifying the coordinator by hostname, with the durable grant route
 * (#419) served over HTTPS under a separate private CA. Disposable PostgreSQL and the pinned accountant, as in
 * transport-coordinator.integration.ts. Also the recipient-deadline cases: what the sender recorded, what the
 * recipient observed, and the durable exposure, kept apart, then the durable history again after a restart.
 *
 * Network namespaces are not independent hosts: kernel, clock, filesystem and process table are shared.
 */
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync,execSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer,type Server} from 'node:https';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {canonical} from '../../schemas/src/domain/common';
import {postgresRepository} from '../src/repository';
import {privacyExposureLedger,pythonReferenceAccountant,ACCOUNTANT_VERSION,type PureAccountant} from '../../../apps/api/src/privacy-ledger';
import type {Principal} from '../../../apps/api/src/authorization';
import {createTransportDispatch,createTransportGrantIssuer} from '../../../apps/api/src/transport-dispatch';
import {transportDispatchApp} from '../../../apps/api/src/fixtures/transport-dispatch-app';

const url=process.env.TEST_TRANSPORT_COORDINATOR_DATABASE_URL,python=process.env.TEST_TRANSPORT_PYTHON;
const topologyPath=process.env.TEST_TRANSPORT_TOPOLOGY,restartPostgres=process.env.TEST_TRANSPORT_POSTGRES_RESTART_COMMAND;
const transportDir=fileURLToPath(new URL('../../../services/secure-aggregation/isolated-transport/',import.meta.url));
const artifactPath=process.env.TEST_TRANSPORT_PUBLIC_ARTIFACT??join(transportDir,'evidence/canonical-recovery/public-proof.bin');
const evidenceOut=process.env.TEST_TRANSPORT_EVIDENCE_DIR;
// Lease long enough that a delayed open_attempt still leaves minLeaseMs (2000) on it; the recipient deadline is shorter
// than both injected delays.
const LEASE_MS=6000,DEADLINE_MS=1000,OPEN_DELAY_MS=2000;
const org=randomUUID(),admin=randomUUID(),workerUser=randomUUID();
const principal:Principal={userId:admin,organizationId:org,subject:'github|501',email:'owner@example.test',role:'admin'};
const policy={clip_norm:1,noise_multiplier:2,dimensions:2,roster_size:3,query:'mean' as const,profile:'gefi.central-gaussian.zero-out.v1' as const,adjacency:'zero_out_one_participant_slot' as const,sampling_rate:1 as const};
const sha=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex');
const publicArtifact=readFileSync(artifactPath),artifactDigest=sha(publicArtifact);
type Topology={grantService:{address:string;hostname:string};roles:Record<string,{namespace:string;address:string;hostname:string}>};
type Prepared={bindings:Record<string,Record<string,string>>;topology:Topology;grantService:{ca:string;cert:string;key:string;hostname:string;address:string}};
let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,account:PureAccountant,oneCost:number;
let root:string,prepared:Prepared,apiUrl:string,api:Server|undefined,tokenFile:string,token:string;
const delayOpen=new Map<string,number>(),results:Record<string,unknown>[]=[],tracked:{scope:string;releaseId:string;grantIds:string[]}[]=[];

const ledger=()=>privacyExposureLedger(repo,org,{account,verifyStagedArtifact:(_s,_model,digest)=>digest===artifactDigest});
const issuer=()=>createTransportGrantIssuer(repo,org,ledger());

/** The #419 route over real HTTPS at the grant service's bridge address. Test-only: delays the first open_attempt
 * reply for a chosen grant, to model a slow grant service while a recipient's deadline runs out. */
async function serveHttps(){
 const app=transportDispatchApp(repo,org,{credentials:[{subject:'github|502',token}],leaseMs:LEASE_MS});
 const server=createServer({key:readFileSync(prepared.grantService.key),cert:readFileSync(prepared.grantService.cert),minVersion:'TLSv1.2'},async(req,res)=>{
  const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
  const body=Buffer.concat(chunks),headers=new Headers();
  for(const [name,value] of Object.entries(req.headers))if(typeof value==='string')headers.set(name,value);
  const response=await app.fetch(new Request(`https://${prepared.grantService.hostname}${req.url}`,{method:req.method,headers,body:chunks.length?body:undefined}));
  const grantId=req.url!.split('/').pop()!,delay=delayOpen.get(grantId);
  if(delay&&JSON.parse(body.toString()||'{}').command==='open_attempt'){delayOpen.delete(grantId);await new Promise(r=>setTimeout(r,delay));}
  res.writeHead(response.status,Object.fromEntries(response.headers.entries()));res.end(Buffer.from(await response.arrayBuffer()));
 });
 await new Promise<void>(resolve=>server.listen(0,prepared.grantService.address,resolve));
 const address=server.address();if(!address||typeof address==='string')throw new Error('grant_service_listen_failed');
 api=server;apiUrl=`https://${prepared.grantService.hostname}:${address.port}`;
}
const closeApi=()=>new Promise<void>(resolve=>{if(!api)return resolve();api.closeAllConnections();api.close(()=>resolve());api=undefined;});
async function connect(){
 db=postgres(url!,{onnotice:()=>undefined});repo=postgresRepository(url!);
}

async function freshRelease(key:string){
 const scope=randomUUID(),model=randomUUID(),round=randomUUID(),policyId=randomUUID();
 await db`insert into protected_privacy_scopes(id,organization_id,unit_identity_hash,delta,max_epsilon,accountant_version,revision) values(${scope},${org},${sha(randomUUID())},1e-5,100,${ACCOUNTANT_VERSION},1)`;
 await db`insert into models(id,organization_id,name,version) values(${model},${org},'Transport fixture',1)`;
 await db`insert into model_versions(model_id,version,content_hash) values(${model},1,${'a'.repeat(64)})`;
 await db`insert into training_rounds(id,model_id,model_version_hash,protocol_version,status,privacy) values(${round},${model},${'a'.repeat(64)},'fixture','enrolling','{}')`;
 await db`insert into model_privacy_policies(id,organization_id,scope_id,model_id,version,policy,policy_hash) values(${policyId},${org},${scope},${model},1,${JSON.stringify(policy)}::jsonb,${sha(canonical(policy))})`;
 const release=await ledger().reserve(principal,{roundId:round,operationKey:key,artifactDigest});
 return {scope,release};
}
const grantFor=(role:string,key:string,maxAttempts:number)=>({grantKey:key,binding:prepared.bindings[role],workerSubject:'github|502',maxAttempts,ttlSeconds:900});

type Observation={op:string;identity:string;response:Record<string,unknown>|null;clientExitCode:number;clientError:string|null;
 receipt?:string;processing?:{artifactSha256:string;bytes:number;digestMatches:boolean};localAddress?:string;peerAddress?:string;endpoint?:Record<string,unknown>};
type Report={deliveryCount:number;physicalDeliveries:{artifactSha256:string;bytes:number;dispatchAttempt:{grantId:string;attemptNumber:number}|null;coordinatorPid:number}[];
 runs:{pid:number;telemetry:{events:Record<string,unknown>[]}|null;recipientObservations:Observation[];termination:string}[];topology:Record<string,unknown>};
async function harness(name:string,releaseId:string,grants:Record<string,string>){
 const out=join(root,`${name}-${releaseId}.json`);
 const child=spawn(python!,[join(transportDir,'dispatch_harness.py'),'scenario','--root',root,'--name',name,'--api-url',apiUrl,'--api-ca',prepared.grantService.ca,
  '--token-file',tokenFile,'--release-id',releaseId,'--grants',JSON.stringify(grants),'--lease-seconds',String(LEASE_MS/1000),'--deadline-ms',String(DEADLINE_MS),'--out',out],{stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',c=>{stderr+=c;});
 const [code]=await once(child,'close');
 expect(code,stderr).toBe(0);
 return JSON.parse(readFileSync(out,'utf8')) as Report;
}
const releases=(r:Report)=>r.runs.flatMap(run=>run.recipientObservations.filter(o=>o.op==='release'));
const dispatchEvents=(r:Report)=>r.runs.flatMap(run=>(run.telemetry?.events??[]).filter(e=>e.dispatchAttempt&&!e.stage));

async function ledgerState(scope:string,releaseId:string,grantIds:string[]){
 const view=await Promise.all(grantIds.map(id=>createTransportDispatch(repo,org).read('github|502',id)));
 const history=await ledger().readCompleteProtectedScope(principal,scope);
 const spent=(await ledger().accountCurrent(principal,scope)).actual.epsilon;
 const attempts=await db`select g.id grant_id,a.attempt_number,o.outcome,o.detail_code,o.recorded_by from transport_dispatch_attempts a join transport_dispatch_grants g on g.id=a.grant_id left join transport_dispatch_outcomes o on o.attempt_id=a.id where g.release_id=${releaseId} order by g.id,a.attempt_number`;
 const events=(await db`select kind from privacy_release_events where release_id=${releaseId} order by created_at`).map(r=>r.kind);
 const [row]=await db`select state from privacy_releases where id=${releaseId}`;
 return {view:view.map(v=>({grantId:v.grant.grantId,maxAttempts:v.grant.maxAttempts,releaseState:v.releaseState,nextAttemptNumber:v.nextAttemptNumber,
  attempts:v.attempts.map(a=>({attemptNumber:a.attemptNumber,outcome:a.outcome?.outcome??null,detailCode:a.outcome?.detailCode??null}))})),
  exposures:history.actual.map(e=>e.exposure_id),reservations:history.reservations.length,epsilon:spent,
  attempts:attempts.map(a=>[a.attempt_number,a.outcome,a.detail_code,a.recorded_by]),events,releaseState:row.state};
}

/** One row per physical attempt: the sender's durable outcome next to what the recipient itself observed. */
function deliveryTable(report:Report,state:Awaited<ReturnType<typeof ledgerState>>){
 const observed=releases(report);
 return state.attempts.map(([attempt,outcome,detail])=>{
  const seen=observed.find(o=>(o.response?.dispatchAttempt as {attemptNumber?:number}|undefined)?.attemptNumber===attempt);
  return {attemptNumber:attempt,senderOutcome:outcome,senderDetail:detail,
   localSendCompleted:outcome==='handed_off'?true:outcome==='not_sent'?false:'unknown',
   recipientReceivedBytes:seen?seen.receipt==='artifact_bytes_received':false,
   recipientProcessed:seen?.processing?.digestMatches??false,
   // What the durable record can say about processing: nothing. The protocol has no recipient confirmation.
   processingAsKnownToSender:'unknown'};
 });
}

describe.skipIf(!url||!python||!topologyPath)('actual mTLS coordinator and recipients at distinct addresses (network namespaces)',()=>{
 beforeAll(async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test database required');
  const accountantPython=process.env.TEST_ACCOUNTANT_PYTHON,accountantRoot=process.env.TEST_ACCOUNTANT_ROOT,expectedSourceRevision=process.env.TEST_ACCOUNTANT_SOURCE_REVISION;
  if(!accountantPython||!accountantRoot||!expectedSourceRevision)throw new Error('actual pinned accountant runtime/source is required');
  account=pythonReferenceAccountant({python:accountantPython,accountantRoot,expectedSourceRevision});
  oneCost=(await account('public-reference',[{exposure_id:'reference-one',protected_scope_id:'public-reference',model_id:'model-a',artifact_digest:artifactDigest,policy}],1e-5)).epsilon;
  await connect();
  await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
  await migrate(drizzle(db),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
  await db`insert into organizations(id,name,slug) values(${org},'Transport fixtures','transport-fixtures')`;
  await db`insert into users(id,email,display_name,identity_subject) values(${admin},'owner@example.test','Owner','github|501'),(${workerUser},'transport@example.test','Transport','github|502')`;
  await db`insert into memberships(organization_id,user_id,role) values(${org},${admin},'admin'),(${org},${workerUser},'viewer')`;
  root=join(mkdtempSync(join(tmpdir(),'gefi-transport-netns-')),'run');
  execFileSync(python!,[join(transportDir,'dispatch_harness.py'),'prepare','--root',root,'--artifact',artifactPath,'--topology',topologyPath!],{encoding:'utf8'});
  prepared=JSON.parse(readFileSync(join(root,'prepared.json'),'utf8'));
  token=randomBytes(32).toString('hex');tokenFile=join(root,'worker.token');writeFileSync(tokenFile,token,{mode:0o600});
  await serveHttps();
 },60_000);
 afterAll(async()=>{
  if(evidenceOut){
   mkdirSync(evidenceOut,{recursive:true});
   writeFileSync(join(evidenceOut,'netns-cases.json'),JSON.stringify({artifactDigest,leaseMs:LEASE_MS,recipientDeadlineMs:DEADLINE_MS,
    openDelayMs:OPEN_DELAY_MS,oneCost,grantService:{url:apiUrl,hostname:prepared?.grantService.hostname,address:prepared?.grantService.address},cases:results},null,2)+'\n');
  }
  await closeApi();await repo?.close();await db?.end();
  if(root&&!process.env.TEST_TRANSPORT_KEEP_ROOT)rmSync(join(root,'..'),{recursive:true,force:true});
 });

 it('delivers across namespaces with hostname verification, and refuses a wrong verified name or untrusted grant service',async()=>{
  const {scope,release}=await freshRelease('endpoint');
  const g1=await issuer().issue(principal,release.id,grantFor('recipient-1','endpoint-1',2));
  const g2=await issuer().issue(principal,release.id,grantFor('recipient-2','endpoint-2',2));
  const report=await harness('endpoint-checks',release.id,{'recipient-1':g1.grantId,'recipient-2':g2.grantId});
  const [wrongName,delivered,untrusted]=releases(report);
  const roles=prepared.topology.roles;
  // Verifying grants.gefi.test against the coordinator's certificate fails in the handshake: no request is sent.
  expect(wrongName.response).toBeNull();expect(wrongName.clientError).toMatch(/certificate verify failed|Hostname mismatch|IP address mismatch/);
  expect(delivered.response).toMatchObject({status:'passed',dispatchAttempt:{grantId:g1.grantId,attemptNumber:1}});
  expect(delivered).toMatchObject({localAddress:roles['recipient-1'].address,peerAddress:roles.coordinator.address,receipt:'artifact_bytes_received',
   processing:{artifactSha256:artifactDigest,bytes:128,digestMatches:true},endpoint:{host:roles.coordinator.hostname,serverName:roles.coordinator.hostname}});
  expect(dispatchEvents(report)[0]).toMatchObject({peerAddress:roles['recipient-1'].address,dispatchOutcome:{recorded:'handed_off'}});
  // The grant service presented a certificate the role CA does not sign: unavailable, so nothing is sent.
  expect(untrusted.response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'dispatch_unavailable'});
  const rejected=report.runs[0].telemetry!.events.filter(e=>e.code==='transport_or_message_rejected');
  expect(rejected.length).toBeGreaterThanOrEqual(1);
  const state=await ledgerState(scope,release.id,[g1.grantId,g2.grantId]);
  expect(state.attempts).toEqual([[1,'handed_off','sendall_returned','github|502']]);
  expect(state).toMatchObject({exposures:[release.id],releaseState:'possible'});
  tracked.push({scope,releaseId:release.id,grantIds:[g1.grantId,g2.grantId]});
  results.push({case:'endpoint_checks',report,ledger:state,delivery:deliveryTable(report,state)});
 },90_000);

 it.each([1,2])('recipient deadline expires while the grant service delays open_attempt (maxAttempts=%i)',async maxAttempts=>{
  const {scope,release}=await freshRelease(`delayed-open-${maxAttempts}`);
  const grant=await issuer().issue(principal,release.id,grantFor('recipient-1',`delayed-open-${maxAttempts}`,maxAttempts));
  delayOpen.set(grant.grantId,OPEN_DELAY_MS);
  const report=await harness('deadline-delayed-open',release.id,{'recipient-1':grant.grantId});
  const [late,again]=releases(report);
  expect(late).toMatchObject({response:null,receipt:'none_before_deadline'});
  // The coordinator saw the recipient gone after the attempt opened and sent nothing.
  expect(dispatchEvents(report)[0]).toMatchObject({dispatchAttempt:{attemptNumber:1},dispatchOutcome:{recorded:'not_sent'}});
  const state=await ledgerState(scope,release.id,[grant.grantId]);
  if(maxAttempts===1){
   expect(again).toMatchObject({receipt:'reply_without_artifact',response:{status:'failed',dispatchError:'grant_attempts_exhausted'}});
   expect(state.attempts).toEqual([[1,'not_sent','recipient_departed_before_send','github|502']]);
   expect(report.deliveryCount).toBe(0);
  }else{
   expect(again).toMatchObject({receipt:'artifact_bytes_received',processing:{digestMatches:true},response:{dispatchAttempt:{attemptNumber:2}}});
   expect(state.attempts).toEqual([[1,'not_sent','recipient_departed_before_send','github|502'],[2,'handed_off','sendall_returned','github|502']]);
   expect(report.deliveryCount).toBe(1);
  }
  expect(state).toMatchObject({exposures:[release.id],reservations:0,releaseState:'possible'});
  expect(state.epsilon).toBeCloseTo(oneCost,10);
  tracked.push({scope,releaseId:release.id,grantIds:[grant.grantId]});
  results.push({case:`deadline_delayed_open_max${maxAttempts}`,maxAttempts,report,ledger:state,delivery:deliveryTable(report,state)});
 },90_000);

 it.each([1,2])('coordinator sends after the recipient deadline (injected stall after the departure check; maxAttempts=%i)',async maxAttempts=>{
  const {scope,release}=await freshRelease(`late-send-${maxAttempts}`);
  const grant=await issuer().issue(principal,release.id,grantFor('recipient-1',`late-send-${maxAttempts}`,maxAttempts));
  const report=await harness('deadline-late-send',release.id,{'recipient-1':grant.grantId});
  const [late,again]=releases(report);
  expect(late).toMatchObject({response:null,receipt:'none_before_deadline'});
  const state=await ledgerState(scope,release.id,[grant.grantId]);
  // The ambiguity that matters: the sender durably recorded handed_off, the recipient received nothing.
  expect(state.attempts[0]).toEqual([1,'handed_off','sendall_returned','github|502']);
  const table=deliveryTable(report,state);
  expect(table[0]).toMatchObject({senderOutcome:'handed_off',localSendCompleted:true,recipientReceivedBytes:false,recipientProcessed:false,processingAsKnownToSender:'unknown'});
  if(maxAttempts===1){
   expect(again.response).toMatchObject({status:'failed',dispatchError:'grant_attempts_exhausted'});
   expect(state.attempts).toHaveLength(1);
  }else{
   expect(again).toMatchObject({receipt:'artifact_bytes_received',response:{dispatchAttempt:{attemptNumber:2}}});
   expect(state.attempts[1]).toEqual([2,'handed_off','sendall_returned','github|502']);
  }
  expect(report.deliveryCount).toBe(maxAttempts===1?0:1);
  expect(state).toMatchObject({exposures:[release.id],releaseState:'possible'});
  tracked.push({scope,releaseId:release.id,grantIds:[grant.grantId]});
  results.push({case:`deadline_late_send_max${maxAttempts}`,maxAttempts,report,ledger:state,delivery:table});
 },90_000);

 it.each([['after-open',1],['after-open',2],['after-send',1],['after-send',2]] as const)(
  'coordinator SIGKILLed %s with maxAttempts=%i: recipient observations by attempt and the durable exposure',async(stage,maxAttempts)=>{
   const {scope,release}=await freshRelease(`${stage}-${maxAttempts}`);
   const grant=await issuer().issue(principal,release.id,grantFor('recipient-1',`${stage}-${maxAttempts}`,maxAttempts));
   const report=await harness(stage,release.id,{'recipient-1':grant.grantId});
   const [killed,inLease,afterLease]=releases(report);
   // after-open: the coordinator is killed before sendall; the recipient sees its connection end (or its deadline) with no bytes.
   if(stage==='after-open'){expect(killed.response).toBeNull();expect(['none_connection_closed','none_before_deadline']).toContain(killed.receipt);}
   else expect(killed).toMatchObject({receipt:'artifact_bytes_received',processing:{digestMatches:true},response:{dispatchAttempt:{attemptNumber:1}}});
   expect(inLease.response).toMatchObject({status:'failed',dispatchError:'attempt_in_flight'});
   if(maxAttempts===2)expect(afterLease).toMatchObject({receipt:'artifact_bytes_received',response:{dispatchAttempt:{attemptNumber:2}}});
   else expect(afterLease.response).toMatchObject({status:'failed',dispatchError:'grant_attempts_exhausted'});
   const state=await ledgerState(scope,release.id,[grant.grantId]);
   expect(state.attempts).toEqual([[1,'lease_expired_unknown','lease_expired_without_outcome','system:lease_expiry'],...(maxAttempts===2?[[2,'handed_off','sendall_returned','github|502']]:[])]);
   // Duplicate delivery: after-send with a retrying grant puts the same bytes at the recipient twice, by attempt.
   expect(report.physicalDeliveries.map(d=>d.dispatchAttempt!.attemptNumber)).toEqual([...(stage==='after-send'?[1]:[]),...(maxAttempts===2?[2]:[])]);
   expect(state).toMatchObject({exposures:[release.id],reservations:0,releaseState:'possible'});
   expect(state.epsilon).toBeCloseTo(oneCost,10);
   tracked.push({scope,releaseId:release.id,grantIds:[grant.grantId]});
   results.push({case:`killed_${stage.replace('-','_')}_max${maxAttempts}`,maxAttempts,report,ledger:state,delivery:deliveryTable(report,state),
    duplicateDelivery:report.physicalDeliveries.length>1?report.physicalDeliveries.map(d=>d.dispatchAttempt):null});
  },90_000);

 it('keeps the durable exposure and attempt history through a grant service and PostgreSQL restart',async()=>{
  expect(tracked.length).toBe(9);
  const before=await Promise.all(tracked.map(t=>ledgerState(t.scope,t.releaseId,t.grantIds)));
  await closeApi();await repo.close();await db.end();
  const restarted={grantService:true,postgres:false};
  if(restartPostgres){execSync(restartPostgres,{stdio:'inherit',timeout:60_000});restarted.postgres=true;}
  await connect();await serveHttps();
  const after=await Promise.all(tracked.map(t=>ledgerState(t.scope,t.releaseId,t.grantIds)));
  expect(after).toEqual(before);
  // Through the restarted HTTPS service, an exhausted one-attempt grant stays exhausted for a fresh coordinator.
  const exhausted=tracked[1];
  const report=await harness('normal',exhausted.releaseId,{'recipient-1':exhausted.grantIds[0]});
  expect(releases(report)[0].response).toMatchObject({status:'failed',dispatchError:'grant_attempts_exhausted'});
  expect(report.deliveryCount).toBe(0);
  results.push({case:'restart',restarted,releases:tracked.length,
   exposures:after.map(s=>({exposures:s.exposures,releaseState:s.releaseState,attempts:s.attempts})),identicalAfterRestart:true});
 },120_000);
});
