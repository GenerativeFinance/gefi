import catalogue from '../../schemas/src/domain/catalogue.v1.json';
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {cashRunService,cashRuntimeFromCheckout,type CashRuntime,type CashRunOptions} from '../../../apps/api/src/cash-runs';
import {createRuntime} from '../../../apps/api/src/runtime';
import type {Principal} from '../../../apps/api/src/authorization';
import fixtures from '../../calc/fixtures/cash-flow-v1.json';
const url=process.env.TEST_CASH_DATABASE_URL,restore=process.env.RESTORE_CASH_DATABASE_URL;
const org=randomUUID(),other=randomUUID(),user=randomUUID();let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,runtime:CashRuntime;
const principal:Principal={userId:user,organizationId:org,subject:'github|601',email:'cash@example.test',role:'admin'};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
async function fixture(){const model=randomUUID(),scenario=randomUUID(),content=JSON.stringify({modelId:model,version:1,explicitSyntheticFixture:true}),snapshotDigest=sha(content);
 await db`insert into models(id,organization_id,name,version,content_hash) values(${model},${org},'Cash integration fixture',1,${snapshotDigest})`;await db`insert into scenarios(id,model_id,name) values(${scenario},${model},'Explicit cash input')`;await db`insert into model_versions(model_id,version,content_hash) values(${model},1,${snapshotDigest})`;await db`insert into artifacts(organization_id,model_id,kind,model_version,content,sha256,media_type,created_by) values(${org},${model},'version_snapshot',1,${content},${snapshotDigest},'application/json',${user})`;
 const options:CashRunOptions={runtime,currencyMinorDigits:{USD:2,CHF:2,JPY:0},resolveAdmission:(_s,p)=>({subjectId:p.userId,tenantId:p.organizationId,projectIds:['project-a'],permissions:p.role==='viewer'?['runs:read']:['runs:read','runs:write']})};
 const input={modelId:model,modelVersion:1,scenarioId:scenario,projectId:'project-a',input:fixtures.cases[0].input,proofRequired:false};return {model,scenario,options,input,service:cashRunService(repo,org,options)};}
describe.skipIf(!url||!!restore)('actual exact cash API and durable receipts',()=>{
 beforeAll(async()=>{if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test DB required');if(!process.env.TEST_CASH_SOURCE_REVISION)throw new Error('actual pinned numerical source revision required');runtime=await cashRuntimeFromCheckout(process.env.TEST_CASH_SOURCE_REVISION);db=postgres(url!);repo=postgresRepository(url!);await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');await migrate(drizzle(db),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});await db`insert into organizations(id,name,slug) values(${org},'Cash fixtures','cash-fixtures'),(${other},'Other cash','other-cash')`;await db`insert into users(id,email,display_name,identity_subject) values(${user},'cash@example.test','Cash','github|601')`;await db`insert into memberships(organization_id,user_id,role) values(${org},${user},'admin')`;});
 afterAll(async()=>{await repo?.close();await db?.end();});
 it.each(fixtures.cases)('executes actual numerical fixture $id and persists exact retrievable typed bytes',async sample=>{const f=await fixture(),r=await f.service.execute(principal,'fixture-'+sample.id,{...f.input,input:sample.input}),wire=r.wire as {status:string};expect(wire.status).toBe('passed');expect((r.manifest as {body:{modelDefinitionId:string}}).body.modelDefinitionId).toBe(catalogue.find(d=>d.experimentId==='GF-M38')!.id);const a=await f.service.readArtifact(principal,r.runId),payload=JSON.parse(a.content);expect(payload.result.periods.map((p:{closingMinor:string})=>p.closingMinor)).toEqual(sample.expected.periodClosingMinor);expect(payload.result.thresholdCrossing.date).toBe(sample.expected.thresholdDate);expect(payload.result.zeroCashCrossing.date).toBe(sample.expected.zeroDate);expect(payload.result.staticRunway.status).toBe(sample.expected.staticStatus);expect(payload.result.pendingReceiptsMinor).toBe(sample.expected.pendingReceiptsMinor);expect(sha(a.content)).toBe((r.receipt as {artifact:{sha256:string}}).artifact.sha256);expect(payload.input).toEqual(sample.input);expect(payload.sourceRevision).toBe(runtime.sourceRevision);});
 it('uses current membership/project authority and rejects foreign tenant, scenarios and forged authority',async()=>{const f=await fixture();await expect(f.service.execute({...principal,organizationId:other},'foreign',f.input)).rejects.toThrow();await expect(f.service.execute(principal,'wrong-project',{...f.input,projectId:'project-foreign'})).rejects.toThrow('project_permission_required');await expect(f.service.execute(principal,'wrong-scenario',{...f.input,scenarioId:randomUUID()})).rejects.toThrow('owned_scenario_required');await db`delete from memberships where user_id=${user}`;try{await expect(f.service.execute(principal,'revoked',f.input)).rejects.toThrow('membership_required');}finally{await db`insert into memberships(organization_id,user_id,role) values(${org},${user},'admin')`;}});
 it('requires all exact context and supported currency/exponent metadata',async()=>{const f=await fixture();await expect(f.service.execute(principal,'missing',{...f.input,input:{currency:'USD'}})).rejects.toThrow();await expect(f.service.execute(principal,'wrong-exponent',{...f.input,input:{...f.input.input,minorDigits:0}})).rejects.toThrow('unsupported_currency_exponent');await expect(f.service.execute(principal,'unapproved',{...f.input,input:{...f.input.input,currency:'ZZZ'}})).rejects.toThrow('unsupported_currency_exponent');});
 it('deduplicates identical concurrent requests across independent repositories and rejects changed inputs',async()=>{const f=await fixture(),second=postgresRepository(url!);try{const [a,b]=await Promise.all([f.service.execute(principal,'same-key',f.input),cashRunService(second,org,f.options).execute(principal,'same-key',f.input)]);expect(a.runId).toBe(b.runId);await expect(f.service.execute(principal,'same-key',{...f.input,input:{...f.input.input,growthPpm:1}})).rejects.toThrow('idempotency_conflict');await repo.close();repo=postgresRepository(url!);const again=await cashRunService(repo,org,f.options).execute(principal,'same-key',f.input);expect(again.runId).toBe(a.runId);}finally{await second.close();}});
 it('retains numerical overflow failure and unsupported proof requests without output artifacts',async()=>{const f=await fixture(),failed=await f.service.execute(principal,'overflow',{...f.input,input:{...f.input.input,openingCashMinor:'9223372036854775807',monthlyReceiptsMinor:'9223372036854775807'}});expect(failed.wire).toMatchObject({status:'failed'});expect(failed.artifact).toBeNull();const blocked=await f.service.execute(principal,'proof-required',{...f.input,proofRequired:true});expect(blocked.wire).toMatchObject({status:'blocked',reason:'UNSUPPORTED_CAPABILITY'});expect(blocked.artifact).toBeNull();expect((await f.service.read(principal,failed.runId)).wire).toMatchObject({status:'failed'});});
 it('refuses missing/current model snapshots and unapproved numerical source revisions',async()=>{const f=await fixture();await expect(f.service.execute(principal,'old-version',{...f.input,modelVersion:2})).rejects.toThrow('current_model_snapshot_required');await expect(cashRuntimeFromCheckout('0'.repeat(40))).rejects.toThrow('cash_source_unavailable');});
 it('enforces artifact immutability and project scope on retrieval',async()=>{const f=await fixture(),r=await f.service.execute(principal,'integrity',f.input);await expect(db`update artifacts set content='{}' where id=${(r.artifact as {id:string}).id}`).rejects.toMatchObject({code:'23514'});const restricted=cashRunService(repo,org,{...f.options,resolveAdmission:(_s,p)=>({subjectId:p.userId,tenantId:org,projectIds:[],permissions:['runs:read']})});await expect(restricted.readArtifact(principal,r.runId)).rejects.toThrow('project_permission_required');});
 it('composes exact financial routes through the authenticated runtime and closes legacy defaults', async () => {
  const f = await fixture();
  const { app, repository } = createRuntime(
    { DATABASE_URL: url, GEFI_ORGANIZATION_ID: org, NODE_ENV: 'production' },
    {
      mode: 'authenticated',
      audience: 'cash-fixture',
      verifyIdentity: async () => ({
        active: true,
        credential_type: 'user',
        claims: {
          iss: 'https://github.com',
          sub: principal.subject,
          aud: 'cash-fixture',
          iat: Math.floor(Date.now() / 1000) - 1,
          exp: Math.floor(Date.now() / 1000) + 60,
        },
      }),
    },
    undefined,
    undefined,
    undefined,
    { cash: f.options },
  );
  const headers = { Authorization: 'Bearer gho_fixture', 'Content-Type': 'application/json' };
  function post(path: string, body: unknown, key: string) {
    return app.request(path, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });
  }
  try {
    const large = fixtures.cases.find(sample => sample.id === 'large-exact-money')!;
    const tool = await post('/v1/ai/tools/project_cash', { ...f.input, input: large.input }, 'tool-actual');
    expect(tool.status).toBe(200);
    const toolRun = await tool.json();
    const artifact = await app.request(toolRun.artifact.uri, { headers });
    expect(artifact.status).toBe(200);
    const toolArtifact = await artifact.json();
    expect(toolArtifact.input.openingCashMinor).toBe('9007199254740993');
    expect(toolArtifact.result.periods.map((period: { closingMinor: string }) => period.closingMinor))
      .toEqual(large.expected.periodClosingMinor);
    expect((await app.request('/v1/artifacts/' + toolRun.artifact.id, { headers })).status).toBe(403);

    const positiveCash = fixtures.cases.find(sample => sample.id === 'cash-generating')!;
    const ordinary = await post('/v1/financial/cash-runs', { ...f.input, input: positiveCash.input }, 'ordinary-actual');
    expect(ordinary.status).toBe(200);
    const ordinaryRun = await ordinary.json();
    const ordinaryArtifact = await app.request(ordinaryRun.artifact.uri, { headers });
    expect(ordinaryArtifact.status).toBe(200);
    expect((await ordinaryArtifact.json()).result).toMatchObject({
      staticRunway: { status: 'unbounded', numerator: null, denominator: null },
      thresholdCrossing: { status: 'not_reached', date: null, pointIndex: null },
      zeroCashCrossing: { status: 'not_reached', date: null, pointIndex: null },
    });

    const missing = await post('/v1/financial/cash-runs', { ...f.input, input: { currency: 'USD' } }, 'missing-context');
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: 'invalid_exact_cash_input' });
    const legacy = await post('/v1/models/' + f.model + '/calculations',
      { scenarioId: f.scenario, assumptions: [] }, 'legacy-context');
    expect(legacy.status).toBe(409);
    expect(await legacy.json()).toMatchObject({ error: 'exact_cash_context_required' });
  } finally {
    await repository.close();
  }
 });

});
describe.skipIf(!url||!restore)('restored exact cash receipts',()=>{it('retains passed, failed and blocked runs and immutable exact artifact bytes after restart/restore',async()=>{const a=postgresRepository(url!),b=postgresRepository(restore!),sql=postgres(restore!);try{const [tenant]=await sql`select id from organizations where slug='cash-fixtures'`;const source=await a.transaction(tenant.id,async s=>s.groundedRecords),target=await b.transaction(tenant.id,async s=>s.groundedRecords);expect(target).toEqual(source);expect(new Set(target.filter(r=>r.kind==='cash_run').map(r=>(r.body.wire as {status:string}).status))).toEqual(new Set(['passed','failed','blocked']));}finally{await a.close();await b.close();await sql.end();}});});
