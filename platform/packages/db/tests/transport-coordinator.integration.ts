/**
 * #79/#76: the actual Python mTLS coordinator (`isolated-transport/role.py`) under Session01's durable transport
 * grants (#419). Real coordinator, participant and recipient processes; real TLS 1.3; the real grant route over
 * HTTP; disposable PostgreSQL; the actual pinned accountant. The ledger and grant rows are checked here,
 * independently of what the coordinator reports.
 */
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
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
import {serveTransportDispatch,transportDispatchApp} from '../../../apps/api/src/fixtures/transport-dispatch-app';

const url=process.env.TEST_TRANSPORT_COORDINATOR_DATABASE_URL,python=process.env.TEST_TRANSPORT_PYTHON;
const transportDir=fileURLToPath(new URL('../../../services/secure-aggregation/isolated-transport/',import.meta.url));
const artifactPath=process.env.TEST_TRANSPORT_PUBLIC_ARTIFACT??join(transportDir,'evidence/canonical-recovery/public-proof.bin');
const evidenceOut=process.env.TEST_TRANSPORT_EVIDENCE_DIR;
const LEASE_MS=3000;
const org=randomUUID(),admin=randomUUID(),workerUser=randomUUID(),revokedUser=randomUUID();
const principal:Principal={userId:admin,organizationId:org,subject:'github|501',email:'owner@example.test',role:'admin'};
const policy={clip_norm:1,noise_multiplier:2,dimensions:2,roster_size:3,query:'mean' as const,profile:'gefi.central-gaussian.zero-out.v1' as const,adjacency:'zero_out_one_participant_slot' as const,sampling_rate:1 as const};
const sha=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex');
const publicArtifact=readFileSync(artifactPath),artifactDigest=sha(publicArtifact);
let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,account:PureAccountant,oneCost:number;
let root:string,prepared:{bindings:Record<string,Record<string,string>>;contextDigest:string;fingerprints:Record<string,string>};
let apiUrl:string,closeApi:()=>Promise<void>,tokenFile:string,revokedTokenFile:string;
const results:Record<string,unknown>[]=[];

// The staged-artifact predicate admits only the documented 128-byte public research artifact by digest.
const ledger=()=>privacyExposureLedger(repo,org,{account,verifyStagedArtifact:(_s,_model,digest)=>digest===artifactDigest});
const issuer=()=>createTransportGrantIssuer(repo,org,ledger());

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

function grantFor(role:string,key:string,maxAttempts:number,override:Record<string,string>={},workerSubject='github|502'){
 return {grantKey:key,binding:{...prepared.bindings[role],...override},workerSubject,maxAttempts,ttlSeconds:600};
}

async function harness(name:string,releaseId:string,grants:Record<string,string>,extra:string[]=[],token=tokenFile){
 const out=join(root,`${name}-${releaseId}.json`);
 const child=spawn(python!,[join(transportDir,'dispatch_harness.py'),'scenario','--root',root,'--name',name,'--api-url',apiUrl,'--token-file',token,
  '--release-id',releaseId,'--grants',JSON.stringify(grants),'--lease-seconds',String(LEASE_MS/1000),'--out',out,...extra],{stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',c=>{stderr+=c;});
 const [code]=await once(child,'close');
 expect(code,stderr).toBe(0);
 return JSON.parse(readFileSync(out,'utf8')) as {deliveryCount:number;physicalDeliveries:{artifactSha256:string;bytes:number;dispatchAttempt:{grantId:string;attemptNumber:number}|null;coordinatorPid:number}[];
  runs:{pid:number;epoch:string;exitCode:number;termination:string;telemetry:{events:Record<string,unknown>[]}|null;recipientObservations:{op:string;identity:string;response:Record<string,unknown>|null;clientExitCode:number;clientError:string|null}[]}[];topology:Record<string,unknown>;runtime:Record<string,unknown>};
}

const releases=(r:Awaited<ReturnType<typeof harness>>)=>r.runs.flatMap(run=>run.recipientObservations.filter(o=>o.op==='release'));
async function ledgerState(scope:string,releaseId:string,grantIds:string[]){
 const view=await Promise.all(grantIds.map(id=>createTransportDispatch(repo,org).read('github|502',id).catch(e=>({error:String(e.message??e)}))));
 const history=await ledger().readCompleteProtectedScope(principal,scope);
 const spent=(await ledger().accountCurrent(principal,scope)).actual.epsilon;
 const attempts=await db`select g.id grant_id,a.attempt_number,a.transport_epoch,o.outcome,o.detail_code,o.recorded_by from transport_dispatch_attempts a join transport_dispatch_grants g on g.id=a.grant_id left join transport_dispatch_outcomes o on o.attempt_id=a.id where g.release_id=${releaseId} order by a.attempt_number`;
 const events=(await db`select kind from privacy_release_events where release_id=${releaseId} order by created_at`).map(r=>r.kind);
 const [row]=await db`select state from privacy_releases where id=${releaseId}`;
 return {view,exposures:history.actual.map(e=>e.exposure_id),reservations:history.reservations.length,epsilon:spent,attempts:[...attempts],events,releaseState:row.state};
}

describe.skipIf(!url||!python)('actual mTLS coordinator under durable transport grants',()=>{
 beforeAll(async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test database required');
  const accountantPython=process.env.TEST_ACCOUNTANT_PYTHON,accountantRoot=process.env.TEST_ACCOUNTANT_ROOT,expectedSourceRevision=process.env.TEST_ACCOUNTANT_SOURCE_REVISION;
  if(!accountantPython||!accountantRoot||!expectedSourceRevision)throw new Error('actual pinned accountant runtime/source is required');
  account=pythonReferenceAccountant({python:accountantPython,accountantRoot,expectedSourceRevision});
  oneCost=(await account('public-reference',[{exposure_id:'reference-one',protected_scope_id:'public-reference',model_id:'model-a',artifact_digest:artifactDigest,policy}],1e-5)).epsilon;
  db=postgres(url!,{onnotice:()=>undefined});repo=postgresRepository(url!);
  await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
  await migrate(drizzle(db),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
  await db`insert into organizations(id,name,slug) values(${org},'Transport fixtures','transport-fixtures')`;
  await db`insert into users(id,email,display_name,identity_subject) values(${admin},'owner@example.test','Owner','github|501'),(${workerUser},'transport@example.test','Transport','github|502'),(${revokedUser},'revoked@example.test','Revoked','github|503')`;
  await db`insert into memberships(organization_id,user_id,role) values(${org},${admin},'admin'),(${org},${workerUser},'viewer'),(${org},${revokedUser},'viewer')`;
  expect(publicArtifact.length).toBe(128);
  root=mkdtempSync(join(tmpdir(),'gefi-transport-coordinator-'));
  const first=JSON.parse(execFileSync(python!,[join(transportDir,'dispatch_harness.py'),'prepare','--root',join(root,'run'),'--artifact',artifactPath],{encoding:'utf8'}));
  root=join(root,'run');prepared=JSON.parse(readFileSync(join(root,'prepared.json'),'utf8'));
  expect(first).toEqual(prepared.bindings['recipient-1']);
  const token=randomBytes(32).toString('hex'),revokedToken=randomBytes(32).toString('hex');
  tokenFile=join(root,'worker.token');revokedTokenFile=join(root,'revoked.token');
  writeFileSync(tokenFile,token,{mode:0o600});writeFileSync(revokedTokenFile,revokedToken,{mode:0o600});
  const served=await serveTransportDispatch(transportDispatchApp(repo,org,{credentials:[{subject:'github|502',token},{subject:'github|503',token:revokedToken}],leaseMs:LEASE_MS}));
  apiUrl=served.url;closeApi=()=>new Promise<void>(resolve=>{served.server.closeAllConnections();served.server.close(()=>resolve());});
 },60_000);
 afterAll(async()=>{
  if(evidenceOut){
   mkdirSync(evidenceOut,{recursive:true});
   writeFileSync(join(evidenceOut,'coordinator-cases.json'),JSON.stringify({artifactDigest,leaseMs:LEASE_MS,oneCost,cases:results},null,2)+'\n');
  }
  await closeApi?.();await repo?.close();await db?.end();
  if(root&&!process.env.TEST_TRANSPORT_KEEP_ROOT)rmSync(join(root,'..'),{recursive:true,force:true});
 });

 it('delivers once under a one-attempt grant, records handed_off, then fails closed when exhausted',async()=>{
  const {scope,release}=await freshRelease('normal');
  const grant=await issuer().issue(principal,release.id,grantFor('recipient-1','normal',1));
  const report=await harness('normal',release.id,{'recipient-1':grant.grantId});
  const [delivered,again]=releases(report);
  expect(delivered.response).toMatchObject({status:'passed',code:'public_transport_delivery',artifactDigest,dispatchAttempt:{grantId:grant.grantId,attemptNumber:1}});
  expect(again.response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'grant_attempts_exhausted'});
  expect(report.physicalDeliveries).toEqual([expect.objectContaining({artifactSha256:artifactDigest,bytes:128,dispatchAttempt:{grantId:grant.grantId,attemptNumber:1}})]);
  const event=report.runs[0].telemetry!.events.find(e=>e.code==='public_transport_delivery'&&!e.stage)!;
  expect(event).toMatchObject({dispatchOutcome:{recorded:'handed_off',status:201},recipientProcessing:'unconfirmed'});
  const state=await ledgerState(scope,release.id,[grant.grantId]);
  expect(state.attempts.map(a=>[a.attempt_number,a.outcome,a.detail_code,a.recorded_by])).toEqual([[1,'handed_off','sendall_returned','github|502']]);
  expect(state.attempts[0].transport_epoch).toBe(report.runs[0].epoch);
  expect(state).toMatchObject({exposures:[release.id],reservations:0,releaseState:'possible',events:['release.reserved','disclosure.possible','transport.grant_issued']});
  expect(state.epsilon).toBeCloseTo(oneCost,10);
  results.push({case:'normal_delivery',maxAttempts:1,report,ledger:state});
 },60_000);

 it('records not_sent and sends nothing when the remaining lease is below the coordinator minimum',async()=>{
  const {scope,release}=await freshRelease('stale-lease');
  const grant=await issuer().issue(principal,release.id,grantFor('recipient-1','stale-lease',2));
  const report=await harness('stale-lease',release.id,{'recipient-1':grant.grantId},['--min-lease',String(LEASE_MS+2000)]);
  expect(releases(report)[0].response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'lease_insufficient'});
  expect(report.deliveryCount).toBe(0);
  const state=await ledgerState(scope,release.id,[grant.grantId]);
  expect(state.attempts.map(a=>[a.attempt_number,a.outcome,a.detail_code])).toEqual([[1,'not_sent','lease_insufficient']]);
  expect(state).toMatchObject({exposures:[release.id],releaseState:'possible'});
  results.push({case:'stale_lease',maxAttempts:2,report,ledger:state});
 },60_000);

 it('refuses a grant bound to a different round or recipient before opening any attempt',async()=>{
  const {scope,release}=await freshRelease('wrong-binding');
  const otherRound=await issuer().issue(principal,release.id,grantFor('recipient-1','wrong-round',2,{transportRoundId:'public-round-2'}));
  const otherRecipient=await issuer().issue(principal,release.id,grantFor('recipient-2','other-recipient',2));
  const report=await harness('wrong-binding',release.id,{'recipient-1':otherRound.grantId});
  expect(releases(report)[0].response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'grant_binding_mismatch'});
  // recipient-2's grant configured under recipient-1: the coordinator binds the actual peer, so it does not match.
  const swapped=await harness('wrong-binding',release.id,{'recipient-1':otherRecipient.grantId});
  expect(releases(swapped)[0].response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'grant_binding_mismatch'});
  expect(report.deliveryCount+swapped.deliveryCount).toBe(0);
  const state=await ledgerState(scope,release.id,[otherRound.grantId,otherRecipient.grantId]);
  expect(state.attempts).toEqual([]);
  expect(state).toMatchObject({exposures:[release.id],releaseState:'possible'});
  results.push({case:'wrong_binding',report:{round:report,recipient:swapped},ledger:state});
 },60_000);

 it('fails closed without sending when the transport worker loses membership',async()=>{
  const {scope,release}=await freshRelease('revoked');
  const grant=await issuer().issue(principal,release.id,grantFor('recipient-1','revoked',2,{},'github|503'));
  await db`delete from memberships where organization_id=${org} and user_id=${revokedUser}`;
  const report=await harness('revoked-worker',release.id,{'recipient-1':grant.grantId},[],revokedTokenFile);
  expect(releases(report)[0].response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'transport_worker_revoked'});
  expect(report.deliveryCount).toBe(0);
  expect((await db`select id from transport_dispatch_attempts where grant_id=${grant.grantId}`).length).toBe(0);
  const history=await ledger().readCompleteProtectedScope(principal,scope);
  expect(history.actual.map(e=>e.exposure_id)).toEqual([release.id]);
  results.push({case:'revoked_worker',report,ledger:{attempts:[],exposures:history.actual.map(e=>e.exposure_id)}});
 },60_000);

 it('records send_error when sendall raises (injected) and a grant allowing a retry delivers once',async()=>{
  const {scope,release}=await freshRelease('send-error');
  const grant=await issuer().issue(principal,release.id,grantFor('recipient-1','send-error',2));
  const report=await harness('send-error',release.id,{'recipient-1':grant.grantId});
  const [failed,retried]=releases(report);
  expect(failed.response).toBeNull();expect(failed.clientExitCode).not.toBe(0);
  expect(report.runs[0].telemetry!.events.find(e=>e.dispatchOutcome)).toMatchObject({dispatchOutcome:{recorded:'send_error',status:201}});
  expect(retried.response).toMatchObject({status:'passed',dispatchAttempt:{grantId:grant.grantId,attemptNumber:2}});
  expect(report.physicalDeliveries.map(d=>d.dispatchAttempt!.attemptNumber)).toEqual([2]);
  const state=await ledgerState(scope,release.id,[grant.grantId]);
  expect(state.attempts.map(a=>[a.attempt_number,a.outcome,a.detail_code])).toEqual([[1,'send_error','sendall_raised'],[2,'handed_off','sendall_returned']]);
  expect(state).toMatchObject({exposures:[release.id],releaseState:'possible'});
  expect(state.epsilon).toBeCloseTo(oneCost,10);
  results.push({case:'send_error_injected_then_retry',maxAttempts:2,report,ledger:state});
 },60_000);

 it.each([['after-open',2],['after-open',1],['after-send',1],['after-send',2]] as const)(
  'coordinator SIGKILLed %s with maxAttempts=%i keeps one charge and settles the attempt as possibly sent',
  async(stage,maxAttempts)=>{
   const {scope,release}=await freshRelease(`${stage}-${maxAttempts}`);
   const grant=await issuer().issue(principal,release.id,grantFor('recipient-1',`${stage}-${maxAttempts}`,maxAttempts));
   const report=await harness(stage,release.id,{'recipient-1':grant.grantId});
   const [killed,inLease,afterLease]=releases(report);
   expect(report.runs[0]).toMatchObject({termination:'SIGKILL',exitCode:-9});
   if(stage==='after-open'){
    // The recipient saw no response line: the coordinator died between open_attempt and sendall.
    expect(killed.response).toBeNull();expect(killed.clientExitCode).not.toBe(0);
   }else{
    expect(killed.response).toMatchObject({status:'passed',dispatchAttempt:{grantId:grant.grantId,attemptNumber:1}});
   }
   expect(inLease.response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'attempt_in_flight'});
   const retried=maxAttempts>1;
   if(retried)expect(afterLease.response).toMatchObject({status:'passed',dispatchAttempt:{grantId:grant.grantId,attemptNumber:2}});
   else expect(afterLease.response).toMatchObject({status:'failed',code:'dispatch_refused',dispatchError:'grant_attempts_exhausted'});
   const expected=(stage==='after-send'?[1]:[]).concat(retried?[2]:[]);
   expect(report.physicalDeliveries.map(d=>d.dispatchAttempt!.attemptNumber)).toEqual(expected);
   for(const d of report.physicalDeliveries)expect(d).toMatchObject({artifactSha256:artifactDigest,bytes:128});
   const state=await ledgerState(scope,release.id,[grant.grantId]);
   expect(state.attempts.map(a=>[a.attempt_number,a.outcome,a.recorded_by])).toEqual(
    retried?[[1,'lease_expired_unknown','system:lease_expiry'],[2,'handed_off','github|502']]:[[1,'lease_expired_unknown','system:lease_expiry']]);
   expect(state).toMatchObject({exposures:[release.id],reservations:0,releaseState:'possible'});
   expect(state.epsilon).toBeCloseTo(oneCost,10);
   await expect(ledger().cancelBeforeDispatch(principal,release.id)).rejects.toThrow('possible_exposure_cannot_be_refunded');
   results.push({case:`killed_${stage.replace('-','_')}`,maxAttempts,report,ledger:state,
    duplicatePhysicalDelivery:report.physicalDeliveries.length>1?report.physicalDeliveries.map(d=>d.dispatchAttempt):null});
  },90_000);
});
