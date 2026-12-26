import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {createApp} from '../../../apps/api/src/index';
import {privateBindingVerifier,type ApiSecurity} from '../../../apps/api/src/authorization';
const url=process.env.TEST_IDENTITY_DATABASE_URL;
const nodeFetch = globalThis.fetch;
let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,worker:{fetch(request:Request,env:Record<string,string>):Promise<Response>};
const orgA=randomUUID(),orgB=randomUUID(),userA=randomUUID(),userB=randomUUID(),modelA=randomUUID(),modelB=randomUUID();
let revoked=false,outage=false,wrongApp=false,expired=false,configured=true;
const env={GITHUB_OAUTH_CLIENT_ID:'fixture-client',GITHUB_OAUTH_CLIENT_SECRET:'fixture-only-secret',AUTH_USER_AUDIENCE:'gefi-canonical',AUTH_ENVIRONMENT:'dev'};
const security:ApiSecurity={mode:'authenticated',identityEnvironment:'dev',audience:'gefi-canonical',verifyIdentity:privateBindingVerifier({fetch:request=>worker.fetch(request,configured?env:{AUTH_USER_AUDIENCE:'gefi-canonical'})})};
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
 it('serves authenticated PostgreSQL through the actual Node entry point and private socket', async () => {
  await db`insert into domain_projects(organization_id,id) values(${orgA},'node-project-a'),(${orgB},'node-project-b')`;
  await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
    (${orgA},'node-project-a',${userA},ARRAY['runs:read']),(${orgB},'node-project-b',${userB},ARRAY['models:read'])`;
  const directory = await mkdtemp(join(tmpdir(), 'gefi-id-'));
  const socket = join(directory, 'auth.sock');
  const relay = createServer(async (incoming, outgoing) => {
   expect(incoming.headers['x-tenant-id']).toBeUndefined();
   expect(incoming.headers['x-gefi-role']).toBeUndefined();
   const headers = new Headers();
   if (incoming.headers.authorization) headers.set('authorization', incoming.headers.authorization);
   const result = await worker.fetch(new Request(`https://gefi-auth${incoming.url}`, { method: incoming.method, headers }),
    configured ? env : { AUTH_USER_AUDIENCE: env.AUTH_USER_AUDIENCE });
   outgoing.writeHead(result.status, { 'content-type': 'application/json' });
   outgoing.end(await result.text());
  });
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address() as AddressInfo;
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  relay.listen(socket);
  await once(relay, 'listening');
  const apiDir = fileURLToPath(new URL('../../../apps/api', import.meta.url));
  const launch = (socketPath: string) => {
   const subprocess = spawn(join(apiDir, 'node_modules/.bin/tsx'), ['src/serve.ts'], {
    cwd: apiDir, env: { ...process.env, GEFI_MODE: 'demo', NODE_ENV: 'test', PORT: String(port),
     DATABASE_URL: url, GEFI_ORGANIZATION_ID: orgA, GEFI_IDENTITY_ENVIRONMENT: "dev", GEFI_IDENTITY_SOCKET: socketPath, GEFI_IDENTITY_AUDIENCE: env.AUTH_USER_AUDIENCE },
    stdio: ['ignore', 'pipe', 'pipe'],
   });
   let logs = '';
   for (const stream of [subprocess.stdout, subprocess.stderr]) stream.on('data', bytes => { logs += bytes; });
   return { subprocess, logs: () => logs };
  };
  let child: ReturnType<typeof launch> | undefined;
  const origin = `http://127.0.0.1:${port}`;
  const get = (path: string, token?: string) => nodeFetch(origin + path, {
   headers: { ...(token && { authorization: `Bearer ${token}` }), 'x-tenant-id': orgB, 'x-gefi-role': 'admin' },
  });
  try {
   configured = false;
   for (const [socketPath, diagnostic] of [
    [socket, 'The private identity verifier is missing its OAuth app or audience configuration'],
    [join(directory, 'absent.sock'), 'The private identity verifier relay is unavailable or returned an invalid startup response'],
   ]) {
    const failed = launch(socketPath);
    const [code] = await once(failed.subprocess, 'close');
    expect(code).toBe(1);
    expect(failed.logs()).toContain(diagnostic);
    expect(failed.logs()).not.toContain(socketPath);
    expect(failed.logs()).not.toContain(env.GITHUB_OAUTH_CLIENT_SECRET);
    expect(failed.logs()).not.toContain('gefi-api listening');
   }
   configured = true;
   child = launch(socket);
   let live: Response | undefined;
   for (let attempt = 0; attempt < 80; attempt++) {
    if (child.subprocess.exitCode !== null) throw new Error(`Canonical runtime exited: ${child.logs()}`);
    live = await get('/live').catch(() => undefined);
    if (live?.ok) break;
    await new Promise(resolve => setTimeout(resolve, 75));
   }
   expect(live?.status).toBe(200);
   expect((await get('/v1/models')).status).toBe(401);
   expect((await get('/v1/models', 'gho_userB')).status).toBe(403);
   const owned = await get('/v1/models', 'gho_userA');
   expect(owned.status).toBe(200);
   expect((await owned.json()).items.map((model: { id: string }) => model.id)).toEqual([modelA]);
   const unauthenticated = await get('/v1/projects');
   expect(unauthenticated.status).toBe(401);
   expect(unauthenticated.headers.get('cache-control')).toBe('private, no-store');
   expect((await get('/v1/projects', 'gho_userB')).status).toBe(403);
   const identity = await get('/v1/auth/me', 'gho_userA');
   expect(identity.headers.get('cache-control')).toBe('private, no-store');
   expect(await identity.json()).toMatchObject({ organizationId: orgA, userId: userA, roles: ['developer'] });
   const projects = await get('/v1/projects', 'gho_userA');
   expect(projects.headers.get('cache-control')).toBe('private, no-store');
   expect(await projects.json()).toEqual({ organizationId: orgA, projectIds: ['node-project-a'] });
   await db`update domain_project_grants set revoked_at=now() where organization_id=${orgA} and user_id=${userA}`;
   const afterRevocation = await get('/v1/projects', 'gho_userA');
   expect(afterRevocation.status).toBe(200);
   expect(await afterRevocation.json()).toEqual({ organizationId: orgA, projectIds: [] });
   expired = true;
   expect((await get('/v1/projects', 'gho_userA')).status).toBe(401);
   expired = false;
   expect(await (await get('/ready')).json()).toMatchObject({ storage: 'postgres', productionReady: false,
    proofVerification: 'unavailable', dependencies: { identity: 'ready', postgres: 'ready' } });
   outage = true;
   const unavailable = await get('/v1/auth/me', 'gho_userA');
   expect(unavailable.status).toBe(503);
   expect(await unavailable.json()).toEqual({ error: 'identity_verifier_unavailable' });
   expect(child.logs()).not.toContain('gho_userA');
   expect(child.logs()).not.toContain(env.GITHUB_OAUTH_CLIENT_SECRET);
   outage = false;
   configured = false;
   expect((await get('/v1/models', 'gho_userA')).status).toBe(503);
   expect((await get('/v1/projects', 'gho_userA')).status).toBe(503);
   expect(await (await get('/ready')).json()).toMatchObject({ ok: false, dependencies: { identity: 'unavailable' } });
  } finally {
   if (child?.subprocess.exitCode === null) {
    const exited = once(child.subprocess, 'exit');
    child.subprocess.kill('SIGTERM');
    await exited;
   }
   relay.closeAllConnections();
   await new Promise<void>(resolve => relay.close(() => resolve()));
   await rm(directory, { recursive: true, force: true });
  }
 }, 30_000);
});
