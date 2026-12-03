import { seedSupervisedLedger } from "./fixtures/supervised-ledger.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { createDurableJobs } from "../../../apps/api/src/durable-jobs.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { createJobExposureResolver, manifestJobExposureIds } from "../../../apps/api/src/job-privacy-exposures.js";
import { JobSpec } from "../../schemas/src/domain/jobs.js";
import {canonical} from '../../schemas/src/domain/common';
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {privacyExposureLedger,pythonReferenceAccountant,ACCOUNTANT_VERSION,type PureAccountant} from '../../../apps/api/src/privacy-ledger';
import type {Principal} from '../../../apps/api/src/authorization';
const url=process.env.TEST_PRIVACY_LEDGER_DATABASE_URL,restore=process.env.RESTORE_PRIVACY_LEDGER_DATABASE_URL;
const org=randomUUID(),other=randomUUID(),user=randomUUID();let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,account:PureAccountant,oneCost:number,twoCost:number;
const principal:Principal={userId:user,organizationId:org,subject:'github|401',email:'privacy@example.test',role:'admin'};
const policy={clip_norm:1,noise_multiplier:2,dimensions:2,roster_size:3,query:'mean' as const,profile:'gefi.central-gaussian.zero-out.v1' as const,adjacency:'zero_out_one_participant_slot' as const,sampling_rate:1 as const};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const ledger=(repository=repo,override:Partial<Parameters<typeof privacyExposureLedger>[2]>={})=>privacyExposureLedger(repository,org,{account,verifyStagedArtifact:(s,model,digest)=>s.artifacts.some(a=>a.modelId===model&&a.sha256===digest),...override});
async function fixture(maxEpsilon=100){
 const scope=randomUUID(),unit=hash(randomUUID());await db`insert into protected_privacy_scopes(id,organization_id,unit_identity_hash,delta,max_epsilon,accountant_version,revision) values(${scope},${org},${unit},1e-5,${maxEpsilon},${ACCOUNTANT_VERSION},1)`;
 const models=[];for(let i=0;i<2;i++){const model=randomUUID(),round=randomUUID(),policyId=randomUUID(),content=JSON.stringify({publicSyntheticVector:[i,.5],noSamplerExecuted:true}),digest=hash(content);
  await db`insert into models(id,organization_id,name,version) values(${model},${org},'Privacy fixture',1)`;await db`insert into model_versions(model_id,version,content_hash) values(${model},1,${'a'.repeat(64)})`;await db`insert into training_rounds(id,model_id,model_version_hash,protocol_version,status,privacy) values(${round},${model},${'a'.repeat(64)},'fixture','enrolling','{}')`;
  await db`insert into artifacts(organization_id,model_id,kind,model_version,content,sha256,media_type,created_by) values(${org},${model},'version_snapshot',1,${content},${digest},'application/json',${user})`;
  await db`insert into model_privacy_policies(id,organization_id,scope_id,model_id,version,policy,policy_hash) values(${policyId},${org},${scope},${model},1,${JSON.stringify(policy)}::jsonb,${hash(canonical(policy))})`;
  models.push({model,round,policyId,digest});
 }return {scope,unit,models};
}
const reserve=(f:Awaited<ReturnType<typeof fixture>>,index:number,key:string,instance=ledger())=>instance.reserve(principal,{roundId:f.models[index].round,operationKey:key,artifactDigest:f.models[index].digest});
function dispatchProcess(releaseId: string, receiverUrl: string) {
  const api = new URL('../../../apps/api/', import.meta.url);
  const args = JSON.stringify({ principal, releaseId, receiverUrl });
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/fixtures/privacy-dispatch-process.ts', args], {
    cwd: fileURLToPath(api),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exited = once(child, 'close').then(([code, signal]) => ({ code, signal, stdout, stderr }));
  return { child, exited };
}
describe.skipIf(!url||!!restore)('durable conditional Gaussian scope ledger',()=>{
 beforeAll(async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test database required');const python=process.env.TEST_ACCOUNTANT_PYTHON,accountantRoot=process.env.TEST_ACCOUNTANT_ROOT,expectedSourceRevision=process.env.TEST_ACCOUNTANT_SOURCE_REVISION;if(!python||!accountantRoot||!expectedSourceRevision)throw new Error('actual pinned accountant runtime/source is required');
  account=pythonReferenceAccountant({python,accountantRoot,expectedSourceRevision});
  const exposure={exposure_id:'reference-one',protected_scope_id:'public-reference',model_id:'model-a',artifact_digest:hash('public reference'),policy};oneCost=(await account('public-reference',[exposure],1e-5)).epsilon;twoCost=(await account('public-reference',[exposure,{...exposure,exposure_id:'reference-two',model_id:'model-b'}],1e-5)).epsilon;expect(twoCost).toBeGreaterThan(oneCost);
  db=postgres(url!);repo=postgresRepository(url!);await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');await migrate(drizzle(db),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});await db`insert into organizations(id,name,slug) values(${org},'Scope fixtures','scope-fixtures'),(${other},'Other scope fixtures','other-scope-fixtures')`;await db`insert into users(id,email,display_name,identity_subject) values(${user},'privacy@example.test','Privacy','github|401')`;await db`insert into memberships(organization_id,user_id,role) values(${org},${user},'admin')`;
 });
 afterAll(async()=>{await repo?.close();await db?.end();});
 it('composes one complete protected scope across distinct models using the actual pinned accountant',async()=>{
  const f=await fixture(),first=await reserve(f,0,'model-a'),second=await reserve(f,1,'model-b');expect(first.reservedBound).toBeCloseTo(oneCost,10);expect(second.reservedBound).toBeCloseTo(twoCost,10);await ledger().markPossible(principal,first.id);await ledger().markDisclosed(principal,first.id);await ledger().markPossible(principal,second.id);const h=await ledger().readCompleteProtectedScope(principal,f.scope);expect(h.actual).toHaveLength(2);expect(new Set(h.actual.map(e=>e.model_id)).size).toBe(2);const result=await ledger().accountCurrent(principal,f.scope);expect(result.actual.epsilon).toBeCloseTo(twoCost,10);expect(result.actual.assurance).toBe('conditional_accounting_only');expect(result.productionRelease).toBe('blocked_sampler_unavailable');
 });

 it("resolves only possible or disclosed receipts for the trusted job operation", async () => {
   const f = await fixture();
   const metadata = f.models[0];
   const selected = await reserve(f, 0, "job-operation");
   const unrelated = await reserve(f, 1, "job-unrelated");
   const spec = JobSpec.parse({
     schemaVersion: "gefi.domain.v1", id: "job", idempotencyKey: "job-key",
     scope: { tenantId: org, projectId: "research" }, runId: "run", manifestId: hash("manifest"),
     ceilings: { cpuSeconds: 1, memoryBytes: 2, wallSeconds: 3, artifactBytes: 4, gpuCount: 0, spendingMicros: "0" },
     inputBytes: 1, maxInputBytes: 100, cpuSlots: 1, maxAttempts: 1, leaseSeconds: 1,
   });
   const resolve = createJobExposureResolver((_state, job) => job.manifestId === spec.manifestId && job.scope.projectId === "research" ? {
     scopeId: f.scope, modelId: metadata.model, roundId: metadata.round, artifactDigest: metadata.digest, operationKey: "job-operation",
   } : undefined);
   const read = (job = spec) => repo.transaction(org, async state => resolve(state, job));
   expect(await read()).toEqual([]);
   await ledger().markPossible(principal, unrelated.id);
   expect(await read()).toEqual([]);
   await ledger().markPossible(principal, selected.id);
   expect(await read()).toEqual([selected.id]);
   await ledger().markDisclosed(principal, selected.id);
   expect(await read()).toEqual([selected.id]);
   expect(await read({ ...spec, scope: { ...spec.scope, projectId: "other" } })).toEqual([]);
 }, 30_000);

 it("retains a manifest-bound accountant exposure across job cancellation and stale fences", async () => {
   const scope = { tenantId: org, projectId: "research" };
   const jobId = "supervised-ledger-job", runId = "supervised-ledger-run";
   const fixture = await seedSupervisedLedger(db, repo, principal, account, jobId, runId);
   const sourceDigest = hash("public fixture source");
   const binding = await buildManifest({
     schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "ledger-fixture", modelVersionId: "fixture-v1",
     sourceRevision: "a".repeat(40), sourceDigest, environmentDigest: hash("public fixture environment"),
     engine: { id: "research-test", sha256: sourceDigest, bytes: 1, mediaType: "text/plain" },
     datasets: [], transforms: [], numericalSemanticsId: "fzknum-1-0-0", parameters: fixture.parameters, policies: [sourceDigest],
     ceilings: { cpuSeconds: 1, memoryBytes: 1048576, wallSeconds: 20, artifactBytes: 4096, gpuCount: 0, spendingMicros: "0" },
     requestedAssurance: "none",
   });
   const resolveGrants = () => ({ projectIds: [scope.projectId], permissions: ["runs:read", "runs:write", "jobs:write", "jobs:work"] });
   const runs = createRunManifestRepository(repo, principal, {
     resolveGrants, checkBindings: (_state, _actor, manifest) => manifest.manifestId === binding.manifestId,
     readPermittedArtifact: async () => { throw new Error("fixture_produces_no_artifact"); },
   });
   await runs.admit(binding);
   const attemptId = "supervised-ledger-attempt";
   await runs.attempt({ id: attemptId, runId, manifestId: binding.manifestId, parentAttemptId: null, createdAt: new Date().toISOString() });
   let stopConfirmed = false;
   const jobs = createDurableJobs(repo, principal, {
     resolveGrants, capacity: { cpuSlots: 1, memoryBytes: 1048576, gpuCount: 0 },
     approveRun: (_state, spec) => spec.manifestId === binding.manifestId,
     executionStopped: (_state, spec, attempt) => stopConfirmed && spec.id === jobId && attempt === attemptId,
     exposureReceiptIds: manifestJobExposureIds,
   });
   await jobs.admit(JobSpec.parse({ schemaVersion: "gefi.domain.v1", id: jobId, idempotencyKey: jobId, scope,
     runId, manifestId: binding.manifestId, ceilings: binding.body.ceilings, inputBytes: 1, maxInputBytes: 1, cpuSlots: 1,
     maxAttempts: 1, leaseSeconds: 15 }));
   const reserved = await jobs.reserve(scope, jobId, attemptId);
   expect(reserved.exposureReceiptIds).toEqual([]);
   expect((await fixture.markPossible()).newlyMarked).toBe(true);
   const wait = await jobs.cancel(scope, jobId);
   expect(wait.exposureReceiptIds).toEqual([fixture.releaseId]);
   await expect(jobs.acknowledgeCancel(scope, jobId, reserved.fence)).rejects.toThrow("worker_stop_unconfirmed");
   stopConfirmed = true;
   const canceled = await jobs.acknowledgeCancel(scope, jobId, reserved.fence);
   expect(canceled.exposureReceiptIds).toEqual([fixture.releaseId]);
   await expect(jobs.heartbeat(scope, jobId, reserved.fence)).rejects.toThrow("stale_worker_lease");
   expect((await fixture.history()).actual.map(entry => entry.exposure_id)).toEqual([fixture.releaseId]);
 }, 30_000);
 it('returns original identical reservation and does not spend again on disclosure redelivery',async()=>{
  const f=await fixture(),second=postgresRepository(url!);let pair;try{pair=await Promise.all([reserve(f,0,'retry'),reserve(f,0,'retry',ledger(second))]);}finally{await second.close();}const [first,same]=pair;expect(same.id).toBe(first.id);expect((await ledger().markPossible(principal,first.id)).newlyMarked).toBe(true);expect((await ledger().markPossible(principal,first.id)).newlyMarked).toBe(false);await ledger().markDisclosed(principal,first.id);await ledger().markDisclosed(principal,first.id);expect((await ledger().accountCurrent(principal,f.scope)).actual.epsilon).toBeCloseTo(oneCost,10);
 });
 it('serializes two-model concurrent quota admission across independent repositories',async()=>{
  const f=await fixture((oneCost+twoCost)/2),second=postgresRepository(url!);
  try{const results=await Promise.allSettled([reserve(f,0,'race-a'),reserve(f,1,'race-b',ledger(second))]);expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);expect((await ledger().readCompleteProtectedScope(principal,f.scope)).reservations).toHaveLength(1);}
  finally{await second.close();}
 });
 it('retains possible exposure after an aborted job, acknowledgement loss and repository restart',async()=>{
  const f=await fixture(),first=await reserve(f,0,'lost-ack');await ledger().markPossible(principal,first.id);await db`update training_rounds set status='aborted' where id=${f.models[0].round}`;await expect(ledger().cancelBeforeDispatch(principal,first.id)).rejects.toThrow('possible_exposure_cannot_be_refunded');await repo.close();repo=postgresRepository(url!);const h=await ledger().readCompleteProtectedScope(principal,f.scope);expect(h.actual[0].exposure_id).toBe(first.id);expect((await ledger().accountCurrent(principal,f.scope)).actual.epsilon).toBeCloseTo(oneCost,10);await ledger().markDisclosed(principal,first.id);
 });
 it.each(['process-crash', 'failed-response'] as const)(
  'retains one charge and prevents a second send after an actual %s',
  async failure => {
    const f = await fixture((oneCost + twoCost) / 2);
    const release = await reserve(f, 0, failure);
    const deliveries: Buffer[] = [];
    let resolveFirst!: () => void;
    const received = new Promise<void>(resolve => { resolveFirst = resolve; });
    const receiver = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      deliveries.push(Buffer.concat(chunks));
      resolveFirst();
      if (failure === 'failed-response') {
        res.writeHead(502).end();
      }
      // Hold the other response open so the dispatch process can be killed before acknowledgment.
    });
    receiver.listen(0, '127.0.0.1');
    await once(receiver, 'listening');
    const receiverUrl = 'http://127.0.0.1:' + (receiver.address() as AddressInfo).port + '/disclosure';
    const first = dispatchProcess(release.id, receiverUrl);
    let retry: ReturnType<typeof dispatchProcess> | undefined;
    try {
      await Promise.race([
        received,
        first.exited.then(result => { throw new Error('Dispatch exited before delivery: ' + result.stderr); }),
      ]);
      expect(deliveries).toHaveLength(1);
      expect(hash(deliveries[0].toString())).toBe(release.artifactDigest);
      expect((await ledger().readCompleteProtectedScope(principal, f.scope)).actual[0].exposure_id).toBe(release.id);
      if (failure === 'process-crash') {
        expect(first.child.kill('SIGKILL')).toBe(true);
        expect(await first.exited).toMatchObject({ signal: 'SIGKILL' });
      } else {
        const result = await first.exited;
        expect(result.code).toBe(1);
        expect(result.stderr).toContain('Dispatch response failed: 502');
      }

      retry = dispatchProcess(release.id, receiverUrl);
      const retried = await retry.exited;
      expect(retried, retried.stderr).toMatchObject({ code: 0, stdout: 'reconcile_existing_dispatch\n' });
      expect(deliveries).toHaveLength(1);
      const history = await ledger().readCompleteProtectedScope(principal, f.scope);
      expect(history.actual.map(exposure => exposure.exposure_id)).toEqual([release.id]);
      expect(history.reservations).toEqual([]);
      await expect(ledger().cancelBeforeDispatch(principal, release.id)).rejects.toThrow('possible_exposure_cannot_be_refunded');
      await expect(reserve(f, 1, failure + '-second-model')).rejects.toThrow('protected_scope_budget_exhausted');
      expect((await ledger().accountCurrent(principal, f.scope)).productionRelease).toBe('blocked_sampler_unavailable');
    } finally {
      first.child.kill('SIGKILL');
      retry?.child.kill('SIGKILL');
      receiver.closeAllConnections();
      await Promise.allSettled([first.exited, retry?.exited, new Promise<void>(resolve => receiver.close(() => resolve()))]);
    }
  },
  20_000,
 );
 it('cancels only before dispatch, retains history and never allows dispatch of that cancelled reservation',async()=>{
  const f=await fixture(),first=await reserve(f,0,'cancel');await ledger().cancelBeforeDispatch(principal,first.id);await expect(ledger().markPossible(principal,first.id)).rejects.toThrow('release_cancelled');const h=await ledger().readCompleteProtectedScope(principal,f.scope);expect(h.cancelledReleaseIds).toContain(first.id);expect(h.actual).toEqual([]);expect(h.reservations).toEqual([]);
 });
 it('rejects changed artifact identity and missing/unapproved accountant backends without new reservations',async()=>{
  const f=await fixture();await reserve(f,0,'immutable-key');await expect(ledger().reserve(principal,{roundId:f.models[0].round,operationKey:'immutable-key',artifactDigest:hash('other')})).rejects.toThrow('release_idempotency_conflict');await expect(ledger(repo,{account:undefined}).reserve(principal,{roundId:f.models[1].round,operationKey:'unavailable',artifactDigest:f.models[1].digest})).rejects.toThrow('accountant_unavailable');const unavailable=pythonReferenceAccountant({python:process.env.TEST_ACCOUNTANT_PYTHON!,accountantRoot:process.env.TEST_ACCOUNTANT_ROOT!,expectedSourceRevision:'0'.repeat(40)});await expect(unavailable(f.scope,[],1e-5)).rejects.toThrow('accountant_source_unapproved');expect((await ledger().readCompleteProtectedScope(principal,f.scope)).reservations).toHaveLength(1);
 });
 it('requires actual staged bytes, current membership and tenant-owned scope',async()=>{
  const f=await fixture();await expect(ledger().reserve(principal,{roundId:f.models[0].round,operationKey:'fabricated',artifactDigest:hash('unretrievable')})).rejects.toThrow('verified_staged_artifact_required');const foreign=privacyExposureLedger(repo,other,{account});await expect(foreign.readCompleteProtectedScope({...principal,organizationId:other},f.scope)).rejects.toThrow('membership_required');await db`delete from memberships where user_id=${user}`;try{await expect(ledger().readCompleteProtectedScope(principal,f.scope)).rejects.toThrow('membership_required');}finally{await db`insert into memberships(organization_id,user_id,role) values(${org},${user},'admin')`;}
 });
 it('blocks stale mechanism policy before dispatch and preserves the original frozen policy',async()=>{
  const f=await fixture(),first=await reserve(f,0,'policy-change'),changed={...policy,noise_multiplier:3};await db`insert into model_privacy_policies(organization_id,scope_id,model_id,version,policy,policy_hash) values(${org},${f.scope},${f.models[0].model},2,${JSON.stringify(changed)}::jsonb,${hash(canonical(changed))})`;await expect(ledger().markPossible(principal,first.id)).rejects.toThrow('release_context_requires_review');const h=await ledger().readCompleteProtectedScope(principal,f.scope);expect(h.reservations[0].policy.noise_multiplier).toBe(2);
 });
 it('enforces immutable scope/delta/mechanism/history and prevents a fresh scope from resetting the same protected unit',async()=>{
  const f=await fixture();await reserve(f,0,'constraints');await expect(db`update protected_privacy_scopes set delta=.001,revision=revision+1 where id=${f.scope}`).rejects.toMatchObject({code:'23514'});await expect(db`update model_privacy_policies set policy='{}' where scope_id=${f.scope}`).rejects.toMatchObject({code:'23514'});await expect(db`delete from privacy_release_events`).rejects.toMatchObject({code:'23514'});await expect(db`insert into protected_privacy_scopes(organization_id,unit_identity_hash,delta,max_epsilon,accountant_version,revision) values(${other},${f.unit},1e-5,100,${ACCOUNTANT_VERSION},1)`).rejects.toMatchObject({code:'23505'});
 });
});
describe.skipIf(!url||!restore)('restored protected scope ledger',()=>{
 it('retains reservations, cancellations, possible disclosures and frozen multi-model scope identity',async()=>{
  const source=postgresRepository(url!),target=postgresRepository(restore!),db=postgres(restore!);
  try{const [tenant]=await db`select id from organizations where slug='scope-fixtures'`;const normalize=(s:import('../src/index').MemoryStore)=>Object.fromEntries(Object.entries(s).map(([k,v])=>[k,[...v].sort((a,b)=>String((a as {id:string}).id).localeCompare(String((b as {id:string}).id)))]));const expected=await source.transaction(tenant.id,async s=>normalize(s)),actual=await target.transaction(tenant.id,async s=>{expect(s.privacyReleases.some(r=>r.state==='possible'||r.state==='disclosed')).toBe(true);expect(s.privacyReleases.some(r=>r.state==='cancelled')).toBe(true);expect(s.privacyReleaseEvents.length).toBeGreaterThan(0);return normalize(s);});expect(actual).toEqual(expected);}
  finally{await source.close();await target.close();await db.end();}
 });
});
