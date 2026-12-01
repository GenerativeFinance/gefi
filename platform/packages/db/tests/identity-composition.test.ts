import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {createApp} from '../../../apps/api/src/index';
import {privateBindingVerifier,type ApiSecurity} from '../../../apps/api/src/authorization';
const url=process.env.TEST_IDENTITY_DATABASE_URL;
let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,worker:{fetch(request:Request,env:Record<string,string>):Promise<Response>};
const orgA=randomUUID(),orgB=randomUUID(),userA=randomUUID(),userB=randomUUID(),modelA=randomUUID(),modelB=randomUUID();
let revoked=false,outage=false,wrongApp=false,expired=false,configured=true;
const env={GITHUB_OAUTH_CLIENT_ID:'fixture-client',GITHUB_OAUTH_CLIENT_SECRET:'fixture-only-secret',AUTH_USER_AUDIENCE:'gefi-canonical'};
const security:ApiSecurity={mode:'authenticated',audience:'gefi-canonical',verifyIdentity:privateBindingVerifier({fetch:request=>worker.fetch(request,configured?env:{AUTH_USER_AUDIENCE:'gefi-canonical'})})};
const request=(tenant:string,token:string,path='/models',method='GET',body?:unknown)=>createApp(repo,tenant,security).request('/v1'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json','X-GeFi-Role':'admin','X-Tenant-ID':tenant===orgA?orgB:orgA},...(body===undefined?{}:{body:JSON.stringify(body)})});
describe.skipIf(!url)('merged identity Worker and canonical PostgreSQL composition',()=>{
 beforeAll(async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test database required');
  db=postgres(url!);repo=postgresRepository(url!);await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');await migrate(drizzle(db),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
  const source=fileURLToPath(new URL('../../../../infrastructure/cloudflare/workers/auth/src/index.ts',import.meta.url));worker=(await import(/* @vite-ignore */ source)).default;
  await db`insert into organizations(id,name,slug) values(${orgA},'Identity A','identity-a'),(${orgB},'Identity B','identity-b')`;
  await db`insert into users(id,email,display_name,identity_subject) values(${userA},'identity-a@example.test','A','github|1001'),(${userB},'identity-b@example.test','B','github|1002')`;
  await db`insert into memberships(organization_id,user_id,role) values(${orgA},${userA},'developer'),(${orgB},${userB},'viewer')`;
  await db`insert into models(id,organization_id,name,version) values(${modelA},${orgA},'Owned A',1),(${modelB},${orgB},'Owned B',1)`;
 });
 beforeEach(()=>{revoked=false;outage=false;wrongApp=false;expired=false;configured=true;vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  expect(String(input)).toBe('https://api.github.com/applications/fixture-client/token');expect(new Headers(init?.headers).get('authorization')).toBe('Basic '+btoa('fixture-client:fixture-only-secret'));
  if(outage)throw new Error('fixture provider outage');if(revoked)return new Response(null,{status:404});
  const token=JSON.parse(String(init?.body)).access_token;
  return Response.json({app:{client_id:wrongApp?'foreign-app':'fixture-client'},user:{id:token==='gho_userA'?1001:1002,type:'User'},expires_at:expired?'2000-01-01T00:00:00Z':null});
 }));});
 afterAll(async()=>{vi.unstubAllGlobals();await repo?.close();await db?.end();});
 it('composes the merged Worker envelope with two distinct current PostgreSQL tenants',async()=>{
  const a=await request(orgA,'gho_userA'),b=await request(orgB,'gho_userB');expect(a.status).toBe(200);expect(b.status).toBe(200);expect((await a.json()).items.map((m:{id:string})=>m.id)).toEqual([modelA]);expect((await b.json()).items.map((m:{id:string})=>m.id)).toEqual([modelB]);
  expect((await request(orgB,'gho_userA')).status).toBe(403);expect((await request(orgA,'gho_userB')).status).toBe(403);
 });
 it('ignores caller role/tenant selectors and denies viewer escalation and foreign model writes',async()=>{
  expect((await request(orgB,'gho_userB','/models','POST',{organizationId:orgB,name:'Escalation',role:'admin'})).status).toBe(403);
  expect((await request(orgA,'gho_userA',`/models/${modelB}/scenarios`,'POST',{name:'Foreign',type:'base',config:{}})).status).toBe(404);
 });
 it('does not cache identity success across provider revocation, wrong app or expired credential',async()=>{
  expect((await request(orgA,'gho_userA')).status).toBe(200);revoked=true;expect((await request(orgA,'gho_userA')).status).toBe(401);revoked=false;wrongApp=true;expect((await request(orgA,'gho_userA')).status).toBe(401);wrongApp=false;expired=true;expect((await request(orgA,'gho_userA')).status).toBe(401);
 });
 it('fails closed on provider outage or missing private Worker configuration',async()=>{
  outage=true;expect((await request(orgA,'gho_userA')).status).toBe(503);outage=false;configured=false;expect((await request(orgA,'gho_userA')).status).toBe(503);
 });
 it('reloads removed membership and changed roles after valid Worker identity',async()=>{
  await db`update memberships set role='viewer' where user_id=${userA}`;
  try{expect((await request(orgA,'gho_userA','/models','POST',{organizationId:orgA,name:'Denied'})).status).toBe(403);await db`delete from memberships where user_id=${userA}`;expect((await request(orgA,'gho_userA')).status).toBe(403);}
  finally{await db`insert into memberships(organization_id,user_id,role) values(${orgA},${userA},'developer')`;}
 });
});
