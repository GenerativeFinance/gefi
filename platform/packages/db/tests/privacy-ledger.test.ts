import { createJobExposureResolver } from "../../../apps/api/src/job-privacy-exposures.js";
import { createDurableJobs, type JobExecution, type JobServices } from "../../../apps/api/src/durable-jobs.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { JobSpec } from "../../schemas/src/domain/jobs.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import {canonical} from '../../schemas/src/domain/common';
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {randomUUID,createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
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
import {createTransportDispatch,createTransportGrantIssuer} from '../../../apps/api/src/transport-dispatch';
import {serveTransportDispatch,transportDispatchApp} from '../../../apps/api/src/fixtures/transport-dispatch-app';
const url=process.env.TEST_PRIVACY_LEDGER_DATABASE_URL,restore=process.env.RESTORE_PRIVACY_LEDGER_DATABASE_URL;
const restartReadback = process.env.TEST_PRIVACY_LEDGER_RESTART_READBACK === '1';
const terminalRecord = process.env.TEST_PRIVACY_LEDGER_TERMINAL_RECORD_FILE;
const org=randomUUID(),other=randomUUID(),user=randomUUID();let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,account:PureAccountant,oneCost:number,twoCost:number;
const principal:Principal={userId:user,organizationId:org,subject:'github|401',email:'privacy@example.test',role:'admin'};
// The transport worker is an ordinary current member; only grants issued to its subject are reachable.
const workerUser=randomUUID(),worker:Principal={userId:workerUser,organizationId:org,subject:'github|402',email:'transport@example.test',role:'viewer'};
const meteredJobCost = { cpuSeconds: null, peakMemoryBytes: null, artifactBytes: null, costMicros: "17" };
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
function configuredAccountant() {
  const python = process.env.TEST_ACCOUNTANT_PYTHON;
  const accountantRoot = process.env.TEST_ACCOUNTANT_ROOT;
  const expectedSourceRevision = process.env.TEST_ACCOUNTANT_SOURCE_REVISION;
  if (!python || !accountantRoot || !expectedSourceRevision) throw new Error("actual pinned accountant runtime/source is required");
  return pythonReferenceAccountant({ python, accountantRoot, expectedSourceRevision });
}

async function inspectTerminalReleases(repository: ReturnType<typeof postgresRepository>, actor: Principal) {
  const terminal = await repository.transaction(actor.organizationId, async state => {
    const disclosed = state.privacyReleases.find(row => row.operationKey === "terminal-readback-disclosed")!;
    const cancelled = state.privacyReleases.find(row => row.operationKey === "terminal-readback-cancelled")!;
    expect(disclosed.state).toBe("disclosed");
    expect(cancelled.state).toBe("cancelled");
    expect(disclosed.scopeId).toBe(cancelled.scopeId);
    expect(disclosed.modelId).not.toBe(cancelled.modelId);

    const identity = (release: typeof disclosed, expectedEvents: string[]) => {
      const round = state.trainingRounds.find(row => row.id === release.roundId)!;
      const frozen = state.modelPrivacyPolicies.find(row => row.id === release.policyId)!;
      expect(round.modelId).toBe(release.modelId);
      expect(round.modelVersionHash).toBe("a".repeat(64));
      expect(release.contextHash).toBe(hash(canonical({
        roundId: round.id, modelId: round.modelId, modelVersionHash: round.modelVersionHash, manifest: null,
      })));
      expect(frozen).toMatchObject({
        modelId: release.modelId, scopeId: release.scopeId, version: 1, policyHash: hash(canonical(policy)), policy,
      });
      const events = state.privacyReleaseEvents.filter(event => event.releaseId === release.id).map(event => event.kind).sort();
      expect(events).toEqual(expectedEvents.sort());
      return {
        releaseId: release.id, state: release.state, roundId: round.id, modelId: release.modelId,
        modelVersionHash: round.modelVersionHash, contextHash: release.contextHash, policyId: frozen.id,
        policyVersion: frozen.version, policyHash: frozen.policyHash, artifactDigest: release.artifactDigest, events,
      };
    };
    const latest = state.modelPrivacyPolicies.find(row => row.modelId === disclosed.modelId && row.version === 2);
    expect(latest?.policy.noise_multiplier).toBe(3);
    return {
      scopeId: disclosed.scopeId,
      disclosed: identity(disclosed, ["release.reserved", "disclosure.possible", "disclosure.confirmed"]),
      cancelled: identity(cancelled, ["release.reserved", "reservation.cancelled_before_dispatch"]),
    };
  });
  const owner = privacyExposureLedger(repository, actor.organizationId, { account: configuredAccountant() });
  const history = await owner.readCompleteProtectedScope(actor, terminal.scopeId);
  expect(history.actual.map(exposure => exposure.exposure_id)).toEqual([terminal.disclosed.releaseId]);
  expect(history.actual[0].policy.noise_multiplier).toBe(2);
  expect(history.reservations).toEqual([]);
  expect(history.cancelledReleaseIds).toEqual([terminal.cancelled.releaseId]);
  await expect(owner.cancelBeforeDispatch(actor, terminal.disclosed.releaseId)).rejects.toThrow("possible_exposure_cannot_be_refunded");
  await expect(owner.markPossible(actor, terminal.cancelled.releaseId)).rejects.toThrow("release_cancelled");
  const accounting = await owner.accountCurrent(actor, terminal.scopeId);
  expect(accounting.actual).toMatchObject({ exposure_count: 1, assurance: "conditional_accounting_only", delta: 1e-5 });
  expect(accounting.includingReservations).toEqual(accounting.actual);
  expect(accounting.productionRelease).toBe("blocked_sampler_unavailable");
  // #64: the bound is labelled with its unit and period; the restart read-back compares this record whole.
  expect(accounting.basis).toEqual({ unit: "protected_scope", period: "protected_scope_lifetime" });
  return { ...terminal, accounting };
}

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
function transportProcess(fixture: Record<string, unknown>) {
  const api = new URL('../../../apps/api/', import.meta.url);
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/fixtures/transport-dispatch-process.ts', JSON.stringify(fixture)], {
    cwd: fileURLToPath(api), stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const exited = once(child, 'close').then(([code, signal]) => ({ code, signal, stdout, stderr }));
  return { child, exited, output: () => stdout };
}
describe.skipIf(!url||!!restore||restartReadback)('durable conditional Gaussian scope ledger',()=>{
 beforeAll(async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test database required');
  account=configuredAccountant();
  const exposure={exposure_id:'reference-one',protected_scope_id:'public-reference',model_id:'model-a',artifact_digest:hash('public reference'),policy};oneCost=(await account('public-reference',[exposure],1e-5)).epsilon;twoCost=(await account('public-reference',[exposure,{...exposure,exposure_id:'reference-two',model_id:'model-b'}],1e-5)).epsilon;expect(twoCost).toBeGreaterThan(oneCost);
  db=postgres(url!);repo=postgresRepository(url!);await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');await migrate(drizzle(db),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});await db`insert into organizations(id,name,slug) values(${org},'Scope fixtures','scope-fixtures'),(${other},'Other scope fixtures','other-scope-fixtures')`;await db`insert into users(id,email,display_name,identity_subject) values(${user},'privacy@example.test','Privacy','github|401')`;await db`insert into memberships(organization_id,user_id,role) values(${org},${user},'admin')`;await db`insert into users(id,email,display_name,identity_subject) values(${workerUser},'transport@example.test','Transport','github|402')`;await db`insert into memberships(organization_id,user_id,role) values(${org},${workerUser},'viewer')`;
 });
 afterAll(async()=>{await repo?.close();await db?.end();});
 it('composes one complete protected scope across distinct models using the actual pinned accountant',async()=>{
  const f=await fixture(),first=await reserve(f,0,'model-a'),second=await reserve(f,1,'model-b');expect(first.reservedBound).toBeCloseTo(oneCost,10);expect(second.reservedBound).toBeCloseTo(twoCost,10);await ledger().markPossible(principal,first.id);await ledger().markDisclosed(principal,first.id);await ledger().markPossible(principal,second.id);const h=await ledger().readCompleteProtectedScope(principal,f.scope);expect(h.actual).toHaveLength(2);expect(new Set(h.actual.map(e=>e.model_id)).size).toBe(2);const result=await ledger().accountCurrent(principal,f.scope);expect(result.actual.epsilon).toBeCloseTo(twoCost,10);expect(result.actual.assurance).toBe('conditional_accounting_only');expect(result.productionRelease).toBe('blocked_sampler_unavailable');
 });

 it("retains a disclosed synthetic release and an aborted reservation with their frozen identities", async () => {
   const f = await fixture();
   const delivered = await reserve(f, 0, "terminal-readback-disclosed");
   const aborted = await reserve(f, 1, "terminal-readback-cancelled");
   expect((await ledger().readCompleteProtectedScope(principal, f.scope)).reservations).toHaveLength(2);
   await ledger().markPossible(principal, delivered.id);
   await ledger().markDisclosed(principal, delivered.id);
   await ledger().cancelBeforeDispatch(principal, aborted.id);
   const updated = { ...policy, noise_multiplier: 3 };
   await db`insert into model_privacy_policies (organization_id,scope_id,model_id,version,policy,policy_hash)
     values (${org},${f.scope},${f.models[0].model},2,${JSON.stringify(updated)}::jsonb,${hash(canonical(updated))})`;
   const observation = await inspectTerminalReleases(repo, principal);
   expect(observation.disclosed).toMatchObject({ releaseId: delivered.id, policyId: f.models[0].policyId, artifactDigest: f.models[0].digest });
   expect(observation.cancelled).toMatchObject({ releaseId: aborted.id, policyId: f.models[1].policyId, artifactDigest: f.models[1].digest });
   if (terminalRecord) writeFileSync(terminalRecord, JSON.stringify(observation));
   console.log("terminal-ledger " + JSON.stringify(observation));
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
 it("retains incurred cost and the actual ledger receipt across SIGKILL, fenced recovery and retry", async () => {
   const fixtureState = await fixture();
   const selected = await reserve(fixtureState, 0, "job-after-crash");
   const unrelated = await reserve(fixtureState, 1, "other-job");
   const source = fixtureState.models[0];
   const scope = { tenantId: org, projectId: "ledger-job" };
   await db`insert into domain_projects (organization_id, id) values (${org}, ${scope.projectId})`;
   const ceilings = { cpuSeconds: 1, memoryBytes: 1048576, wallSeconds: 15, artifactBytes: 1024, gpuCount: 0, spendingMicros: "20" };
   const manifest = await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "fixture-model",
     modelVersionId: "fixture-version", sourceRevision: "a".repeat(40), sourceDigest: hash("source"),
     environmentDigest: hash("environment"), engine: { id: "fixture", sha256: hash("engine"), bytes: 6, mediaType: "text/plain" },
     datasets: [], transforms: [], numericalSemanticsId: "ledger-fixture", parameters: {}, policies: [hash(canonical(policy))],
     ceilings, requestedAssurance: "none" });
   const services = {
     resolveGrants: (_state, actor) => ({ projectIds: [scope.projectId], permissions: actor.subject === principal.subject
       ? ["runs:write", "jobs:write", "jobs:recover"] : ["jobs:work"] }),
     approveRun: (_state, spec) => spec.manifestId === manifest.manifestId && spec.runId === "ledger-test-run",
     capacity: { cpuSlots: 1, memoryBytes: ceilings.memoryBytes, gpuCount: 0 },
   } satisfies Pick<JobServices, "resolveGrants" | "capacity" | "approveRun">;
   const runs = createRunManifestRepository(repo, principal, { resolveGrants: services.resolveGrants,
     checkBindings: (_state, _actor, value) => value.manifestId === manifest.manifestId,
     readPermittedArtifact: async () => { throw new Error("fixture_has_no_output"); } });
   await runs.admit(manifest);
   let now = Date.now();
   const initial = { id: "initial", runId: "ledger-test-run", manifestId: manifest.manifestId, parentAttemptId: null,
     createdAt: new Date(now).toISOString() };
   await runs.attempt(initial);
   const spec = JobSpec.parse({ schemaVersion: "gefi.domain.v1", id: "ledger-job", idempotencyKey: "ledger-crash",
     scope, runId: initial.runId, manifestId: manifest.manifestId, ceilings, inputBytes: 1, maxInputBytes: 2,
     cpuSlots: 1, maxAttempts: 2, leaseSeconds: 1 });
   let stopped: JobExecution | undefined;
   const ownerServices: JobServices = { ...services, now: () => now,
     exposureReceiptIds: createJobExposureResolver((_state, job) => job.scope.tenantId === org &&
       job.scope.projectId === scope.projectId && job.id === spec.id && job.manifestId === manifest.manifestId && job.runId === spec.runId
       ? { scopeId: fixtureState.scope, modelId: source.model, roundId: source.round,
         operationKey: "job-after-crash", artifactDigest: source.digest } : undefined),
     executionStopped: (_state, job, attemptId, execution) => job.id === spec.id && attemptId === stopped?.attemptId &&
       execution.workerSubject === stopped.workerSubject && execution.fence === stopped.fence };
   const owner = createDurableJobs(repo, principal, ownerServices);
   expect((await owner.admit(spec)).exposureReceiptIds).toEqual([]);
   const child = spawn(process.execPath, ["--import", "tsx", "src/fixtures/durable-job-worker.ts", JSON.stringify({
     scope, subject: worker.subject, id: spec.id, attemptId: initial.id, time: now, measurements: meteredJobCost,
   })], { cwd: fileURLToPath(new URL("../../../apps/api/", import.meta.url)),
     env: { ...process.env, TEST_RUN_MANIFEST_URL: url }, stdio: ["ignore", "ignore", "inherit", "ipc"] });
   const exited = once(child, "exit");
   let execution: JobExecution;
   try {
     const [{ fence }] = await once(child, "message", { signal: AbortSignal.timeout(10_000) });
     execution = { attemptId: initial.id, workerSubject: worker.subject, fence };
     await expect(owner.get(scope, spec.id)).resolves.toMatchObject({ measurements: meteredJobCost });
     await ledger().markPossible(principal, unrelated.id);
     expect((await owner.get(scope, spec.id)).exposureReceiptIds).toEqual([]);
     await ledger().markPossible(principal, selected.id);
     now += 1001;
     await expect(owner.recover(scope, spec.id)).rejects.toThrow("worker_stop_unconfirmed");
   } finally {
     child.kill("SIGKILL");
     const [, signal] = await exited;
     expect(signal).toBe("SIGKILL");
   }
   stopped = execution;
   const second = postgresRepository(url!);
   try {
     const recovered = createDurableJobs(second, principal, ownerServices);
     const before = await ledger(second).readCompleteProtectedScope(principal, fixtureState.scope);
     await expect(recovered.recover(scope, spec.id)).resolves.toMatchObject({
       stage: "queued", exposureReceiptIds: [selected.id], measurements: meteredJobCost,
     });
     const retry = await runs.attempt({ ...initial, id: "retry", parentAttemptId: initial.id, createdAt: new Date(now).toISOString() });
     const restarted = createDurableJobs(second, worker, ownerServices);
     const claim = await restarted.reserve(scope, spec.id, retry.id);
     expect(claim.fence).toBeGreaterThan(execution.fence);
     expect(claim.exposureReceiptIds).toEqual([selected.id]);
     expect(claim.measurements).toEqual(meteredJobCost);
     await expect(restarted.heartbeat(scope, spec.id, execution.fence)).rejects.toThrow("stale_worker_lease");
     await expect(restarted.measure(scope, spec.id, claim.fence, { ...meteredJobCost, costMicros: "0" })).rejects.toThrow("cost_cannot_decrease");
     await expect(ledger(second).cancelBeforeDispatch(principal, selected.id)).rejects.toThrow("possible_exposure_cannot_be_refunded");
     expect((await ledger(second).readCompleteProtectedScope(principal, fixtureState.scope)).actual).toEqual(before.actual);
   } finally { await second.close(); }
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
 it('rechecks staged-artifact eligibility at the possible-disclosure transition',async()=>{
  const f=await fixture(),first=await reserve(f,0,'staged-eligibility-changed');
  let eligible=true;
  const owner=ledger(repo,{verifyStagedArtifact:()=>eligible,account:async(scopeId,exposures,delta)=>{
   const result=await account(scopeId,exposures,delta);
   eligible=false;
   return result;
  }});
  await expect(owner.markPossible(principal,first.id)).rejects.toThrow('verified_staged_artifact_required');
  const before=await owner.readCompleteProtectedScope(principal,f.scope);
  expect(before.actual).toEqual([]);
  expect(before.reservations.map(r=>r.exposure_id)).toEqual([first.id]);
  expect((await ledger().markPossible(principal,first.id)).newlyMarked).toBe(true);
  expect((await owner.markPossible(principal,first.id)).newlyMarked).toBe(false);
 });
 it('blocks stale mechanism policy before dispatch and preserves the original frozen policy',async()=>{
  const f=await fixture(),first=await reserve(f,0,'policy-change'),changed={...policy,noise_multiplier:3};await db`insert into model_privacy_policies(organization_id,scope_id,model_id,version,policy,policy_hash) values(${org},${f.scope},${f.models[0].model},2,${JSON.stringify(changed)}::jsonb,${hash(canonical(changed))})`;await expect(ledger().markPossible(principal,first.id)).rejects.toThrow('release_context_requires_review');const h=await ledger().readCompleteProtectedScope(principal,f.scope);expect(h.reservations[0].policy.noise_multiplier).toBe(2);
 });
 it('enforces immutable scope/delta/mechanism/history and prevents a fresh scope from resetting the same protected unit',async()=>{
  const f=await fixture();await reserve(f,0,'constraints');await expect(db`update protected_privacy_scopes set delta=.001,revision=revision+1 where id=${f.scope}`).rejects.toMatchObject({code:'23514'});await expect(db`update model_privacy_policies set policy='{}' where scope_id=${f.scope}`).rejects.toMatchObject({code:'23514'});await expect(db`delete from privacy_release_events`).rejects.toMatchObject({code:'23514'});await expect(db`insert into protected_privacy_scopes(organization_id,unit_identity_hash,delta,max_epsilon,accountant_version,revision) values(${other},${f.unit},1e-5,100,${ACCOUNTANT_VERSION},1)`).rejects.toMatchObject({code:'23505'});
 });
 // #64 durability: the database itself, not only the ledger code, refuses every write that would refund, rewind or
 // erase an incurred exposure. Each statement bypasses the ledger API and must fail with the append-only check.
 it('refuses direct writes that would refund, rewind or erase incurred exposure history',async()=>{
  const f=await fixture(),spent=await reserve(f,0,'append-only-spent'),cancelled=await reserve(f,1,'append-only-cancelled');
  await ledger().cancelBeforeDispatch(principal,cancelled.id);
  expect((await ledger().markPossible(principal,spent.id)).newlyMarked).toBe(true);
  const refused=async(write:Promise<unknown>)=>{await expect(write).rejects.toMatchObject({code:'23514'});};
  // A possible exposure cannot be refunded or put back into a cancellable reservation.
  await refused(db`update privacy_releases set state='cancelled' where id=${spent.id}`);
  await refused(db`update privacy_releases set state='reserved' where id=${spent.id}`);
  await ledger().markDisclosed(principal,spent.id);
  for(const state of ['possible','reserved','cancelled'])await refused(db`update privacy_releases set state=${state} where id=${spent.id}`);
  await refused(db`update privacy_releases set state='reserved' where id=${cancelled.id}`);
  await refused(db`update privacy_releases set reserved_bound=0 where id=${spent.id}`);
  await refused(db`update privacy_releases set artifact_digest=${hash('substituted')} where id=${spent.id}`);
  await refused(db`update privacy_releases set operation_key='append-only-renamed' where id=${spent.id}`);
  await refused(db`delete from privacy_releases where id=${spent.id}`);
  await refused(db`update privacy_release_events set kind='release.reserved' where release_id=${spent.id}`);
  await refused(db`delete from model_privacy_policies where scope_id=${f.scope}`);
  await refused(db`update protected_privacy_scopes set max_epsilon=max_epsilon*2,revision=revision+1 where id=${f.scope}`);
  await refused(db`update protected_privacy_scopes set revision=revision-1 where id=${f.scope}`);
  const [row]=await db`select state,reserved_bound,artifact_digest from privacy_releases where id=${spent.id}`;
  expect(row).toMatchObject({state:'disclosed',reserved_bound:spent.reservedBound,artifact_digest:f.models[0].digest});
  const events=await db`select kind from privacy_release_events where release_id=${spent.id} order by kind`;
  expect(events.map(e=>e.kind)).toEqual(['disclosure.confirmed','disclosure.possible','release.reserved']);
  const h=await ledger().readCompleteProtectedScope(principal,f.scope);
  expect(h.actual.map(e=>e.exposure_id)).toEqual([spent.id]);expect(h.reservations).toEqual([]);expect(h.cancelledReleaseIds).toEqual([cancelled.id]);
 });
 const transportBinding={profile:'public-artifact-transport-component-v1' as const,transportRoundId:'public-round-1',contextDigest:hash('context'),rosterDigest:hash('roster'),policyDigest:hash('policy'),coordinatorFingerprint:hash('coordinator'),recipientRole:'recipient-1' as const,recipientFingerprint:hash('recipient-1'),relation:'transported_bytes_only_unverified_relation' as const,transportReleaseId:'public-transport-delivery-v1' as const};
 const grantRequest=(grantKey:string,maxAttempts=3,ttlSeconds=600)=>({grantKey,binding:transportBinding,workerSubject:'github|402',maxAttempts,ttlSeconds});
 const issuer=()=>createTransportGrantIssuer(repo,org,ledger());
 const opening=(grant:{bindingHash:string},nonce:string,override:Record<string,string>={})=>({command:'open_attempt' as const,bindingHash:grant.bindingHash,contextDigest:transportBinding.contextDigest,recipientFingerprint:transportBinding.recipientFingerprint,transportEpoch:'e'.repeat(32),attemptNonce:nonce,...override});
 const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
 it('issues a transport grant only on a charged release and fences leased attempts without changing the charge',async()=>{
  const f=await fixture(),release=await reserve(f,0,'transport-grant'),dispatch=createTransportDispatch(repo,org,{leaseMs:1000});
  await expect(issuer().issue(worker,release.id,grantRequest('denied'))).rejects.toThrow('transport_grant_permission_required');
  // A refused issuance charges nothing: the release stays reserved.
  await expect(issuer().issue(principal,release.id,{...grantRequest('non-member'),workerSubject:'github|999'})).rejects.toThrow('transport_worker_not_member');
  expect((await db`select state from privacy_releases where id=${release.id}`)[0].state).toBe('reserved');
  expect((await ledger().readCompleteProtectedScope(principal,f.scope)).actual).toEqual([]);
  const grant=await issuer().issue(principal,release.id,grantRequest('first'));
  expect(grant).toMatchObject({releaseId:release.id,artifactDigest:release.artifactDigest,recipientFingerprint:transportBinding.recipientFingerprint,maxAttempts:3,workerSubject:'github|402',accountingEffect:'none_exposure_already_charged',binding:{...transportBinding,ledgerReleaseId:release.id,artifactDigest:release.artifactDigest}});
  expect((await ledger().readCompleteProtectedScope(principal,f.scope)).actual.map(e=>e.exposure_id)).toEqual([release.id]);
  expect((await issuer().issue(principal,release.id,grantRequest('first'))).grantId).toBe(grant.grantId);
  await expect(issuer().issue(principal,release.id,grantRequest('first',2))).rejects.toThrow('transport_grant_idempotency_conflict');
  await expect(issuer().issue(principal,release.id,{...grantRequest('other-worker'),workerSubject:'github|999'})).rejects.toThrow('transport_worker_not_member');
  const cancelled=await reserve(f,1,'transport-cancelled');await ledger().cancelBeforeDispatch(principal,cancelled.id);
  await expect(issuer().issue(principal,cancelled.id,grantRequest('cancelled'))).rejects.toThrow('release_cancelled');
  const reserved=await reserve(f,1,'transport-reserved');
  // PostgreSQL itself refuses a grant whose release is not yet charged.
  await expect(db`insert into transport_dispatch_grants(id,organization_id,scope_id,release_id,grant_key,input_hash,binding,binding_hash,artifact_digest,recipient_fingerprint,worker_subject,max_attempts,issued_by,expires_at,created_at)
   select ${randomUUID()},organization_id,scope_id,${reserved.id},'forged',input_hash,jsonb_set(jsonb_set(binding,'{ledgerReleaseId}',to_jsonb(${reserved.id}::text)),'{artifactDigest}',to_jsonb(${reserved.artifactDigest}::text)),binding_hash,${reserved.artifactDigest},recipient_fingerprint,worker_subject,max_attempts,issued_by,now()+interval '1 hour',now()
   from transport_dispatch_grants where id=${grant.grantId}`).rejects.toThrow(/requires a charged release/);
  const forgeGrant=(key:string,binding:string,worker='worker_subject',issuer='issued_by')=>db.unsafe(`insert into transport_dispatch_grants(id,organization_id,scope_id,release_id,grant_key,input_hash,binding,binding_hash,artifact_digest,recipient_fingerprint,worker_subject,max_attempts,issued_by,expires_at,created_at)
   select '${randomUUID()}',organization_id,scope_id,release_id,'${key}',input_hash,${binding},binding_hash,artifact_digest,recipient_fingerprint,${worker},max_attempts,${issuer},expires_at,now()
   from transport_dispatch_grants where id='${grant.grantId}'`);
  await expect(forgeGrant('missing-key',"binding-'relation'")).rejects.toThrow(/valid_transport_dispatch_grant/);
  await expect(forgeGrant('numeric-round',"jsonb_set(binding,'{transportRoundId}','123')")).rejects.toThrow(/valid_transport_dispatch_grant/);
  await expect(forgeGrant('non-member-worker','binding',"'github|999'")).rejects.toThrow(/not a current member/);
  await expect(forgeGrant('viewer-issuer','binding','worker_subject',`'${workerUser}'::uuid`)).rejects.toThrow(/not a current member/);

  await expect(dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n0'),{bindingHash:hash('other')}))).rejects.toThrow('grant_binding_mismatch');
  await expect(dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n0'),{recipientFingerprint:hash('recipient-2')}))).rejects.toThrow('grant_binding_mismatch');
  await expect(dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n0'),{contextDigest:hash('changed')}))).rejects.toThrow('grant_binding_mismatch');
  await expect(dispatch.read('github|401',grant.grantId)).rejects.toThrow('grant_unavailable');
  const one=await dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n1')));
  expect(one).toMatchObject({status:201,body:{attemptNumber:1,replay:false,artifactDigest:release.artifactDigest,accountingEffect:'none_exposure_already_charged'}});
  expect(await dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n1')))).toMatchObject({status:200,body:{attemptNumber:1,replay:true}});
  await expect(dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n2')))).rejects.toMatchObject({code:'attempt_in_flight',retryAfterSeconds:expect.any(Number)});
  const outcome=(n:number,nonce:string,value='send_error',detailCode='receiver_unavailable')=>dispatch.recordOutcome('github|402',grant.grantId,{command:'record_outcome',attemptNumber:n,attemptNonce:nonce,outcome:value,detailCode});
  await expect(outcome(1,hash('wrong'))).rejects.toThrow('attempt_nonce_mismatch');
  expect(await outcome(1,hash('n1'))).toMatchObject({status:201,body:{outcome:'send_error',replay:false}});
  expect(await outcome(1,hash('n1'))).toMatchObject({status:200,body:{replay:true}});
  await expect(outcome(1,hash('n1'),'handed_off','receiver_accepted')).rejects.toThrow('attempt_outcome_conflict');
  await expect(dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n1')))).rejects.toThrow('attempt_superseded');
  expect(await dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n2')))).toMatchObject({status:201,body:{attemptNumber:2}});
  // Attempt 2 crashes without an outcome; after its lease it is settled as possibly sent, never as not sent.
  await pause(2100);
  expect((await dispatch.read('github|402',grant.grantId)).nextAttemptNumber).toBe(3);
  expect(await dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n3'),{transportEpoch:'f'.repeat(32)}))).toMatchObject({status:201,body:{attemptNumber:3}});
  await expect(outcome(2,hash('n2'),'not_sent','late_report')).rejects.toThrow('attempt_outcome_conflict');
  expect(await outcome(3,hash('n3'),'handed_off','receiver_accepted')).toMatchObject({status:201});
  expect(await dispatch.openAttempt('github|402',grant.grantId,opening(grant,hash('n4')))).toEqual({status:409,body:{error:'grant_attempts_exhausted'}});
  const view=await dispatch.read('github|402',grant.grantId);
  expect(view).toMatchObject({releaseState:'possible',nextAttemptNumber:null,accountingEffect:'none_exposure_already_charged'});
  expect(view.attempts.map(a=>[a.attemptNumber,a.outcome?.outcome,a.outcome?.recordedBy])).toEqual([[1,'send_error','github|402'],[2,'lease_expired_unknown','system:lease_expiry'],[3,'handed_off','github|402']]);

  // No outcome refunds, cancels or confirms the release.
  const h=await ledger().readCompleteProtectedScope(principal,f.scope);
  expect(h.actual.map(e=>e.exposure_id)).toEqual([release.id]);
  expect((await ledger().accountCurrent(principal,f.scope)).actual.epsilon).toBeCloseTo(oneCost,10);
  await expect(ledger().cancelBeforeDispatch(principal,release.id)).rejects.toThrow('possible_exposure_cannot_be_refunded');
  expect((await db`select state from privacy_releases where id=${release.id}`)[0].state).toBe('possible');
  expect((await db`select kind from privacy_release_events where release_id=${release.id} order by created_at`).map(r=>r.kind)).toEqual(['release.reserved','disclosure.possible','transport.grant_issued']);

  // Append-only rows and a dense, settled fence, enforced by PostgreSQL.
  await expect(db`update transport_dispatch_outcomes set detail_code='edited' where grant_id=${grant.grantId} and recorded_by='github|402'`).rejects.toThrow(/append-only/);
  await expect(db`delete from transport_dispatch_attempts where grant_id=${grant.grantId}`).rejects.toThrow(/append-only/);
  await expect(db`update transport_dispatch_grants set max_attempts=5 where id=${grant.grantId}`).rejects.toThrow(/append-only/);
  const forgeAttempt=(grantId:string,n:number,nonce:string,openedBy='github|402',created="now()",lease="now()+interval '5 seconds'")=>db.unsafe(`insert into transport_dispatch_attempts(id,organization_id,grant_id,release_id,attempt_number,nonce_hash,transport_epoch,opened_by,lease_until,created_at)
   values ('${randomUUID()}','${org}','${grantId}','${release.id}',${n},'${hash(nonce)}','${'e'.repeat(32)}','${openedBy}',${lease},${created})`);
  await expect(forgeAttempt(grant.grantId,4,'past-max')).rejects.toThrow(/outside its grant/);
  const second=await issuer().issue(principal,release.id,grantRequest('second',5)),longLease=createTransportDispatch(repo,org,{leaseMs:30000});
  await expect(forgeAttempt(second.grantId,1,'beyond-db-lease','github|402',"now()+interval '40 seconds'","now()+interval '60 seconds'")).rejects.toThrow(/lease is not current/);
  await expect(db`insert into transport_dispatch_attempts(id,organization_id,grant_id,release_id,attempt_number,nonce_hash,transport_epoch,opened_by,lease_until,created_at)
   values (${randomUUID()},${org},${second.grantId},${release.id},2,${hash('skip')},${'e'.repeat(32)},'github|402',now()+interval '5 seconds',now())`).rejects.toThrow(/fence is not current/);
  await expect(db`insert into transport_dispatch_attempts(id,organization_id,grant_id,release_id,attempt_number,nonce_hash,transport_epoch,opened_by,lease_until,created_at)
   values (${randomUUID()},${org},${second.grantId},${release.id},1,${hash('impostor')},${'e'.repeat(32)},'github|401',now()+interval '5 seconds',now())`).rejects.toThrow(/outside its grant/);
  await longLease.openAttempt('github|402',second.grantId,opening(second,hash('s1')));
  const forgeOutcome=(outcome:string,recordedBy:string)=>db`insert into transport_dispatch_outcomes(id,organization_id,grant_id,attempt_id,outcome,detail_code,recorded_by,created_at)
   select ${randomUUID()},organization_id,grant_id,id,${outcome},'forged',${recordedBy},now() from transport_dispatch_attempts where grant_id=${second.grantId}`;
  await expect(forgeOutcome('lease_expired_unknown','system:lease_expiry')).rejects.toThrow(/not admissible/);
  await expect(forgeOutcome('handed_off','github|401')).rejects.toThrow(/not admissible/);
  await expect(db`insert into transport_dispatch_attempts(id,organization_id,grant_id,release_id,attempt_number,nonce_hash,transport_epoch,opened_by,lease_until,created_at)
   values (${randomUUID()},${org},${second.grantId},${release.id},2,${hash('unsettled')},${'e'.repeat(32)},'github|402',now()+interval '5 seconds',now())`).rejects.toThrow(/fence is not current/);

  // Removing the worker's membership removes its access; an expired grant opens nothing.
  await db`delete from memberships where user_id=${workerUser}`;
  try{await expect(dispatch.read('github|402',grant.grantId)).rejects.toThrow('transport_worker_revoked');}
  finally{await db`insert into memberships(organization_id,user_id,role) values(${org},${workerUser},'viewer')`;}
  const brief=await issuer().issue(principal,release.id,grantRequest('brief',3,1));
  await pause(1100);
  expect(await dispatch.openAttempt('github|402',brief.grantId,opening(brief,hash('late')))).toEqual({status:409,body:{error:'grant_expired'}});
  await expect(forgeAttempt(brief.grantId,1,'expired')).rejects.toThrow(/outside its grant/);
  expect((await db`select id from transport_dispatch_attempts where grant_id=${brief.grantId}`).length).toBe(0);
 },30_000);
 it.each([['after-open',2],['after-send',2],['after-send',1]] as const)(
  'keeps one charge when the transport process is killed %s with %i attempt(s) allowed',
  async(crash,maxAttempts)=>{
   const f=await fixture(),model=f.models[0],release=await reserve(f,0,`transport-${crash}-${maxAttempts}`);
   const [{content}]=await db`select content from artifacts where model_id=${model.model} and sha256=${model.digest}`;
   const grant=await issuer().issue(principal,release.id,grantRequest(`kill-${crash}`,maxAttempts));
   const token=randomBytes(32).toString('hex');
   const {url:apiUrl,server:api}=await serveTransportDispatch(transportDispatchApp(repo,org,{credentials:[{subject:'github|402',token}],leaseMs:3000}));
   const deliveries:Buffer[]=[];let delivered!:()=>void;const first=new Promise<void>(resolve=>{delivered=resolve;});
   const receiver=createServer(async(req,res)=>{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));deliveries.push(Buffer.concat(chunks));delivered();res.writeHead(200).end();});
   receiver.listen(0,'127.0.0.1');await once(receiver,'listening');
   const args={apiUrl,token,grantId:grant.grantId,receiverUrl:`http://127.0.0.1:${(receiver.address() as AddressInfo).port}/release`,content,
    transportEpoch:'a'.repeat(32),bindingHash:grant.bindingHash,contextDigest:transportBinding.contextDigest,recipientFingerprint:transportBinding.recipientFingerprint};
   const killed=transportProcess({...args,crash});let retry:ReturnType<typeof transportProcess>|undefined,third:ReturnType<typeof transportProcess>|undefined;
   try{
    const marker=crash==='after-open'?'opened:1':'sent:1';
    await Promise.race([new Promise<void>(resolve=>{const check=()=>killed.output().includes(marker)?resolve():setTimeout(check,20);check();}),
     killed.exited.then(r=>{throw new Error('transport exited early: '+r.stderr+r.stdout);})]);
    if(crash==='after-send')await first;
    expect(killed.child.kill('SIGKILL')).toBe(true);expect(await killed.exited).toMatchObject({signal:'SIGKILL'});
    expect(deliveries).toHaveLength(crash==='after-open'?0:1);
    // Within the lease a restarted coordinator cannot open a second attempt.
    await expect(createTransportDispatch(repo,org).openAttempt('github|402',grant.grantId,opening(grant,hash(`early-${crash}-${maxAttempts}`),{transportEpoch:'b'.repeat(32)})))
     .rejects.toMatchObject({code:'attempt_in_flight'});
    await pause(4100);
    retry=transportProcess({...args,crash:null,transportEpoch:'b'.repeat(32)});const retried=await retry.exited;
    if(maxAttempts===1){
     expect(retried.stdout).toBe('refused:grant_attempts_exhausted\n');
     expect(deliveries).toHaveLength(1);
    }else{
     expect(retried,retried.stderr).toMatchObject({code:0,stdout:'opened:2\nsent:2\nrecorded:2:handed_off:201\n'});
     expect(deliveries).toHaveLength(crash==='after-open'?1:2);
     third=transportProcess({...args,crash:null,transportEpoch:'c'.repeat(32)});
     expect((await third.exited).stdout).toBe('refused:grant_attempts_exhausted\n');
    }
    for(const bytes of deliveries)expect(hash(bytes.toString())).toBe(release.artifactDigest);
    const view=await createTransportDispatch(repo,org).read('github|402',grant.grantId);
    expect(view.attempts.map(a=>a.outcome?.outcome)).toEqual(maxAttempts===1?['lease_expired_unknown']:['lease_expired_unknown','handed_off']);
    expect(view.releaseState).toBe('possible');
    const h=await ledger().readCompleteProtectedScope(principal,f.scope);
    expect(h.actual.map(e=>e.exposure_id)).toEqual([release.id]);expect(h.reservations).toEqual([]);
    expect((await ledger().accountCurrent(principal,f.scope)).actual.epsilon).toBeCloseTo(oneCost,10);
    await expect(ledger().cancelBeforeDispatch(principal,release.id)).rejects.toThrow('possible_exposure_cannot_be_refunded');
   }finally{
    for(const process of [killed,retry,third])process?.child.kill('SIGKILL');
    receiver.closeAllConnections();api.closeAllConnections();
    await Promise.allSettled([killed.exited,retry?.exited,third?.exited,new Promise<void>(r=>receiver.close(()=>r())),new Promise<void>(r=>api.close(()=>r()))]);
   }
  },30_000);
});
// #64: defined in every phase so CI counts it: it runs only in the restart phase and is skipped by the seed and restore
// phases. A restart phase that skips it leaves it unpassed, and the postgres-privacy check fails.
describe.skipIf(!url || !restartReadback)("restarted terminal privacy ledger", () => {
  it("reads the same synthetic disclosure and cancellation in a new process", async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    const sql = postgres(url!);
    const repository = postgresRepository(url!);
    try {
      const [organization] = await sql`select id from organizations where slug = 'scope-fixtures'`;
      const [identity] = await sql`select id, email from users where identity_subject = 'github|401'`;
      const actor: Principal = { userId: identity.id, organizationId: organization.id, subject: "github|401", email: identity.email, role: "admin" };
      const observation = await inspectTerminalReleases(repository, actor);
      if (!terminalRecord) throw new Error("pre-restart terminal record is required");
      expect(observation).toEqual(JSON.parse(readFileSync(terminalRecord, "utf8")));
      console.log("terminal-ledger " + JSON.stringify(observation));
    } finally {
      await repository.close();
      await sql.end();
    }
  });
});
describe.skipIf(!url||!restore)('restored protected scope ledger',()=>{
 it('retains reservations, cancellations, possible disclosures and frozen multi-model scope identity',async()=>{
  const source=postgresRepository(url!),target=postgresRepository(restore!),db=postgres(restore!);
  try{const [tenant]=await db`select id from organizations where slug='scope-fixtures'`;const normalize=(s:import('../src/index').MemoryStore)=>Object.fromEntries(Object.entries(s).map(([k,v])=>[k,[...v].sort((a,b)=>String((a as {id:string}).id).localeCompare(String((b as {id:string}).id)))]));const expected=await source.transaction(tenant.id,async s=>normalize(s)),actual=await target.transaction(tenant.id,async s=>{expect(s.privacyReleases.some(r=>r.state==='possible'||r.state==='disclosed')).toBe(true);expect(s.privacyReleases.some(r=>r.state==='cancelled')).toBe(true);expect(s.privacyReleaseEvents.length).toBeGreaterThan(0);expect(s.transportDispatchGrants.length).toBeGreaterThan(0);expect(s.transportDispatchOutcomes.some(o=>o.outcome==='lease_expired_unknown'&&o.recordedBy==='system:lease_expiry')).toBe(true);expect(s.transportDispatchAttempts.length).toBeGreaterThan(0);return normalize(s);});expect(actual).toEqual(expected);}
  finally{await source.close();await target.close();await db.end();}
 });
});
