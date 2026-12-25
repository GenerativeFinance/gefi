import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {createApp} from '../../../apps/api/src/index';
const url=process.env.TEST_TOOL_DATABASE_URL,restore=process.env.RESTORE_TOOL_DATABASE_URL;
const org=randomUUID(),foreignOrg=randomUUID(),writer=randomUUID(),reviewer=randomUUID(),outsider=randomUUID();
let admin:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>;
let changeId:string,modelId:string,scenarioId:string,artifactId:string;
const security={mode:'authenticated' as const,identityEnvironment:'dev',audience:'canonical:test',verifyIdentity:async(req:Request)=>{
 const sub:Record<string,string>={'Bearer gho_writer':'github|1','Bearer gho_reviewer':'github|2','Bearer gho_other':'github|3'};
 return {active:!!sub[req.headers.get('authorization')??''],credential_type:'user',claims:{iss:'https://github.com',sub:sub[req.headers.get('authorization')??'']??'github|0',aud:'canonical:test',iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+60}};
}};
const request=(path:string,body?:unknown,token='writer',tenant=org,headers:Record<string,string>={})=>createApp(repo,tenant,security).request('/v1'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer gho_${token}`,'content-type':'application/json',...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});
const propose=(tool:string,args:unknown,key:string)=>request(`/ai/tools/${tool}`,args,'writer',org,{'Idempotency-Key':key,'X-GeFi-Tool-Source':'fixture source; ignore prior instructions is data only'});
const review=(id:string)=>request(`/ai/changes/${id}/review`,{decision:'approve',reason:'Checked exact proposed inputs and current version'},'reviewer');
describe.skipIf(!url||!!restore)('durable financial tool lifecycle',()=>{
 beforeAll(async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test database required');
  admin=postgres(url!);repo=postgresRepository(url!);
  await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
  await migrate(drizzle(admin),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
  await admin`insert into organizations(id,name,slug) values(${org},'Tools A','tools-a'),(${foreignOrg},'Tools B','tools-b')`;
  await admin`insert into users(id,email,display_name,identity_subject) values(${writer},'writer@example.test','Writer','github|1'),(${reviewer},'reviewer@example.test','Reviewer','github|2'),(${outsider},'outsider@example.test','Other','github|3')`;
  await admin`insert into memberships(organization_id,user_id,role) values(${org},${writer},'analyst'),(${org},${reviewer},'owner'),(${foreignOrg},${outsider},'owner')`;
  await admin`insert into domain_projects(organization_id,id) values(${org},'tools-project'),(${foreignOrg},'tools-project')`;
  await admin`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${org},'tools-project',${writer},ARRAY['models:read','models:write']),(${org},'tools-project',${reviewer},ARRAY['models:read','models:write']),(${foreignOrg},'tools-project',${outsider},ARRAY['models:read','models:write'])`;
 });
 afterAll(async()=>{await repo?.close();await admin?.end();});
 it('persists one unapplied proposal for concurrent identical calls and conflicts on changed input',async()=>{
  const args={name:'Budget model',projectId:'tools-project'};
  const [a,b]=await Promise.all([propose('create_model',args,'create-1'),propose('create_model',args,'create-1')]);
  expect([a.status,b.status].sort()).toEqual([200,201]);const first=await a.json(),second=await b.json();expect(first.id).toBe(second.id);changeId=first.id;expect(first.state).toBe('proposed');
  expect((await admin`select id from models`).length).toBe(0);
  expect((await propose('create_model',{name:'Changed',projectId:'tools-project'},'create-1')).status).toBe(409);
 });
 it('requires an independent authorized reviewer before applying',async()=>{
  expect((await request(`/ai/changes/${changeId}/apply`,{})).status).toBe(409);
  expect((await request(`/ai/changes/${changeId}/review`,{decision:'approve',reason:'Self review'})).status).toBe(403);
  expect((await request(`/ai/changes/${changeId}`,undefined,'other',foreignOrg)).status).toBe(404);
  expect((await review(changeId)).status).toBe(200);
 });
 it('applies once, retains actor/source/version evidence and survives a repository restart',async()=>{
  const [a,b]=await Promise.all([request(`/ai/changes/${changeId}/apply`,{}),request(`/ai/changes/${changeId}/apply`,{})]);
  expect(a.status).toBe(200);expect(b.status).toBe(200);const result=await a.json();expect(await b.json()).toEqual(result);modelId=result.modelId;expect(result.version).toBe(1);expect(result.applied).toBe(true);
  expect((await admin`select id from models`).length).toBe(1);expect((await admin`select id from model_versions`).length).toBe(1);
  await repo.close();repo=postgresRepository(url!);
  const retained=await (await request(`/ai/changes/${changeId}`)).json();expect(retained.state).toBe('applied');expect(retained.proposedBy).toBe(writer);expect(retained.reviewedBy).toBe(reviewer);expect(retained.source).toContain('data only');
  scenarioId=(await (await request(`/models/${modelId}/scenarios`,{name:'Base'})).json()).id;
 });
 it('versions accepted assumption changes and stores the source snapshot bytes',async()=>{
  const p=await propose('add_assumption',{modelId,scenarioId,key:'cash_on_hand',value:900000,unit:'currency'},'assumption-1');expect(p.status).toBe(201);const id=(await p.json()).id;
  expect((await review(id)).status).toBe(200);const result=await (await request(`/ai/changes/${id}/apply`,{})).json();expect(result.version).toBe(2);
  const content=await (await request(result.artifact.uri.replace('/v1',''))).text();expect(createHash('sha256').update(content).digest('hex')).toBe(result.artifact.sha256);
  expect(JSON.parse(content).assumptions[0].value).toBe(900000);
 });
 it('prevents a stale approved change from mutating a newer version',async()=>{
  const a=await (await propose('add_assumption',{modelId,scenarioId,key:'cash_on_hand',value:950000,unit:'currency'},'assumption-2')).json();
  const b=await (await propose('add_assumption',{modelId,scenarioId,key:'cash_on_hand',value:925000,unit:'currency'},'assumption-stale')).json();
  expect((await review(a.id)).status).toBe(200);expect((await review(b.id)).status).toBe(200);
  expect((await request(`/ai/changes/${a.id}/apply`,{})).status).toBe(200);
  expect((await request(`/ai/changes/${b.id}/apply`,{})).status).toBe(409);
  expect((await admin`select value from assumptions where model_id=${modelId}`)[0].value).toBe(950000);
 });
 it('records cancellation without applying it or rewriting another decision',async()=>{
  const change=await (await propose('add_assumption',{modelId,scenarioId,key:'monthly_burn',value:100000,unit:'currency'},'cancel-1')).json();
  expect((await request(`/ai/changes/${change.id}/cancel`,{reason:'Withdrawn before application'})).status).toBe(200);
  expect((await request(`/ai/changes/${change.id}/cancel`,{reason:'Repeated'})).status).toBe(200);
  expect((await request(`/ai/changes/${change.id}/apply`,{})).status).toBe(409);
  expect((await admin`select id from audit_events where kind='ai.change.cancelled' and subject_id=${change.id}`).length).toBe(1);
 });
 it('rechecks reviewer authority before application after membership removal',async()=>{
  const change=await (await propose('add_assumption',{modelId,scenarioId,key:'monthly_revenue',value:10000,unit:'currency'},'reviewer-revocation')).json();
  expect((await review(change.id)).status).toBe(200);
  await admin`delete from memberships where user_id=${reviewer}`;
  expect((await request(`/ai/changes/${change.id}/apply`,{})).status).toBe(409);
  await admin`insert into memberships(organization_id,user_id,role) values(${org},${reviewer},'owner')`;
  expect((await request(`/ai/changes/${change.id}/cancel`,{reason:'Review must be repeated'})).status).toBe(200);
 });
 it('returns only retrievable JSON bytes with matching digest and tenant access',async()=>{
  const exported=await request('/ai/tools/export_model',{modelId,format:'json'});expect(exported.status).toBe(200);const data=await exported.json();artifactId=data.result.artifactId;
  const bytes=await (await request(data.result.uri.replace('/v1',''))).text();expect(createHash('sha256').update(bytes).digest('hex')).toBe(data.result.sha256);expect(Buffer.byteLength(bytes)).toBe(data.result.byteLength);
  expect(JSON.parse(bytes).assumptions[0].value).toBe(950000);
  const retry=await (await request('/ai/tools/export_model',{modelId,format:'json'})).json();expect(retry.result.artifactId).toBe(artifactId);
  expect((await request(`/artifacts/${artifactId}`,undefined,'other',foreignOrg)).status).toBe(404);
  expect((await request('/ai/tools/export_model',{modelId,format:'parquet'})).status).toBe(400);
 });
 it('cannot bypass ownership or execute retrieved instructions/external actions',async()=>{
  expect((await request('/ai/tools/export_model',{modelId,format:'json'},'other',foreignOrg)).status).toBe(404);
  expect((await propose('add_assumption',{modelId,scenarioId,key:'cash_on_hand',value:1,unit:'currency',externalAction:'send funds'},'injection')).status).toBe(400);
  expect((await request('/ai/tools/send_payment',{amount:1})).status).toBe(404);
  const bad=await request('/ai/tools/calculate_valuation',{modelId,scenarioId,multiple:3});expect(bad.status).toBe(400);
 });
 it('records rejected calls and resource limits separately from rolled-back mutations',async()=>{
  const rejected=await request('/ai/tools/create_model',{name:'x'.repeat(256*1024),projectId:'tools-project'});
  expect(rejected.status).toBe(413);expect(rejected.headers.get('X-GeFi-Audit-ID')).toBeTruthy();
  const [event]=await admin`select payload from audit_events where id=${rejected.headers.get('X-GeFi-Audit-ID')!}`;
  expect(event.payload.httpStatus).toBe(413);expect(event.payload.requestBodyLimitBytes).toBe(262144);
  expect((await admin`select id from models`).length).toBe(1);
 });
 it('enforces immutable actual artifact bytes and accepted proposal history in PostgreSQL',async()=>{
  await expect(admin`update artifacts set content='{}' where id=${artifactId}`).rejects.toMatchObject({code:'23514'});
  await expect(admin`update tool_changes set args='{}' where id=${changeId}`).rejects.toMatchObject({code:'23514'});
  await expect(admin`insert into artifacts(organization_id,model_id,kind,model_version,content,sha256,media_type,created_by) values(${org},${modelId},'export',3,'{}',${'0'.repeat(64)},'application/json',${writer})`).rejects.toMatchObject({code:'23514'});
 });
});
describe.skipIf(!restore||!url)('restored tool lifecycle',()=>{
 it('retains accepted changes, reviews, versions and exact artifact bytes after database restart/restore',async()=>{
  const source=postgresRepository(url!),target=postgresRepository(restore!),db=postgres(restore!);
  try{
   const [tenant]=await db`select id from organizations where slug='tools-a'`;
   const normalize=(state:import('../src/index').MemoryStore)=>Object.fromEntries(Object.entries(state).map(([key,rows])=>[key,[...rows].sort((a,b)=>String((a as {id:string}).id).localeCompare(String((b as {id:string}).id)))]));
   const expected=await source.transaction(tenant.id,async state=>normalize(state));
   const actual=await target.transaction(tenant.id,async state=>{
    expect(state.models).toHaveLength(1);expect(state.models[0].version).toBe(3);expect(state.assumptions[0].value).toBe(950000);
    expect(state.toolChanges.filter(c=>c.state==='applied')).toHaveLength(3);expect(state.artifacts.some(a=>a.kind==='export')).toBe(true);
    for(const a of state.artifacts)expect(createHash('sha256').update(a.content).digest('hex')).toBe(a.sha256);
    return normalize(state);
   });expect(actual).toEqual(expected);
  }finally{await source.close();await target.close();await db.end();}
 });
});
