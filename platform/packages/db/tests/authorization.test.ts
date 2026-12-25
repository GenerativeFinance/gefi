import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { postgresRepository } from "../src/repository";
import { createApp } from "../../../apps/api/src/index";
import { insertAuditEvents } from "./audit-event-fixture";
const url = process.env.TEST_AUTH_DATABASE_URL;
const orgA=randomUUID(),orgB=randomUUID(),userA=randomUUID(),userB=randomUUID(),modelA=randomUUID(),modelB=randomUUID(),roundA=randomUUID(),roundB=randomUUID();
let admin:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>;
let revoked=false;
const envelope=(subject:string)=>({active:!revoked,credential_type:"user",claims:{iss:"https://github.com",sub:subject,aud:"canonical:test",iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+60,roles:["owner"],tenant_id:orgB}});
const security={mode:"authenticated" as const,identityEnvironment:"dev",audience:"canonical:test",verifyIdentity:async(req:Request)=>{
 const auth=req.headers.get("authorization");
 if(auth==="Bearer gho_expired") return {...envelope("github|1"),claims:{...envelope("github|1").claims,exp:1}};
 return envelope(auth==="Bearer gho_B"?"github|2":"github|1");
}};
const request=async(org:string,path:string,method="GET",body?:unknown,token:string|null="gho_A")=>{
 const app=createApp(repo,org,security);
 return app.request('/v1'+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`} :{}),"Content-Type":"application/json","Idempotency-Key":`fixture-${path.split("/").at(-2)}`,"X-Role":"owner","X-Organization-ID":orgB},...(body!==undefined?{body:JSON.stringify(body)}:{})});
};
describe.skipIf(!url)("canonical authorization against PostgreSQL",()=>{
 beforeAll(async()=>{
   if(!new URL(url!).pathname.endsWith('_test')) throw new Error('dedicated *_test database required');
   admin=postgres(url!); repo=postgresRepository(url!);
   await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
   await migrate(drizzle(admin),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
   await admin`insert into organizations(id,name,slug) values(${orgA},'A','a'),(${orgB},'B','b')`;
   await admin`insert into users(id,email,display_name,identity_subject) values(${userA},'a@example.test','A','github|1'),(${userB},'b@example.test','B','github|2')`;
   await admin`insert into memberships(organization_id,user_id,role) values(${orgA},${userA},'analyst'),(${orgB},${userB},'owner')`;
   await admin`insert into domain_projects(organization_id,id,archived_at) values
     (${orgA},'shared',null),(${orgB},'shared',null),(${orgA},'project-alpha',null),(${orgB},'project-beta',null),
     (${orgA},'empty',null),(${orgA},'expired',null),(${orgA},'archived',now()),(${orgA},'unassigned',null)`;
   await admin`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at) values
     (${orgA},'shared',${userA},ARRAY['models:read'],null),(${orgB},'shared',${userB},ARRAY['runs:read'],null),
     (${orgA},'project-alpha',${userA},ARRAY['runs:read'],null),(${orgB},'project-beta',${userB},ARRAY['models:read'],null),
     (${orgA},'empty',${userA},ARRAY[]::text[],null),(${orgA},'expired',${userA},ARRAY['runs:read'],now()),
     (${orgA},'archived',${userA},ARRAY['runs:read'],null)`;
   await admin`insert into models(id,organization_id,name) values(${modelA},${orgA},'A'),(${modelB},${orgB},'B')`;
   await admin`insert into model_versions(model_id,version,content_hash) values(${modelA},1,${'a'.repeat(64)}),(${modelB},1,${'b'.repeat(64)})`;
   await admin`insert into training_rounds(id,model_id,model_version_hash,protocol_version,privacy) values(${roundA},${modelA},${'a'.repeat(64)},'fixture','{}'),(${roundB},${modelB},${'b'.repeat(64)},'fixture','{}')`;
   await insertAuditEvents(admin,[{organizationId:orgA,kind:'fixture.a',subjectType:'model',subjectId:modelA},{organizationId:orgB,kind:'fixture.b',subjectType:'model',subjectId:modelB}]);
 });
 afterAll(async()=>{await repo?.close();await admin?.end();});
 const protectedRoutes=[['GET','/auth/me'],['GET','/models'],['GET','/audit'],['GET',`/calculations/${randomUUID()}`],['GET',`/models/${modelA}/privacy-budget`],['GET',`/federation/rounds/${roundA}`],['POST','/organizations'],['POST','/models'],['POST',`/models/${modelA}/scenarios`],['POST',`/models/${modelA}/calculations`],['POST',`/models/${modelA}/validations`],['POST','/ai/tools/export_model'],['POST','/federation/rounds'],['POST',`/federation/rounds/${roundA}/updates`],['POST',`/federation/rounds/${roundA}/aggregate`],['POST',`/federation/rounds/${roundA}/proofs/verify`]];
 for(const [method,path] of protectedRoutes) it(`rejects anonymous ${method} ${path}`,async()=>{
   expect((await request(orgA,path,method,method==='POST'?{}:undefined,null)).status).toBe(401);
 });
 it('checks two-tenant list/detail/audit/export and forged body ownership',async()=>{
   expect((await request(orgA.toUpperCase(),'/models')).status).toBe(200);
   expect((await (await request(orgA,'/models')).json()).items.map((x:{id:string})=>x.id)).toEqual([modelA]);
   expect((await (await request(orgA,'/audit')).json()).items.map((x:{kind:string})=>x.kind)).toEqual(['fixture.a']);
   expect((await request(orgB,'/models')).status).toBe(403);
   for(const path of [`/federation/rounds/${roundB}`,`/models/${modelB}/privacy-budget`,`/calculations/${randomUUID()}`]) expect((await request(orgA,path)).status).toBe(404);
   expect((await request(orgA,'/ai/tools/export_model','POST',{modelId:modelB,format:'json'})).status).toBe(404);
   expect((await request(orgA,'/models','POST',{organizationId:orgB,name:'forged',role:'owner'})).status).toBe(404);
   expect((await request(orgB,'/models','GET',undefined,'gho_B')).status).toBe(200);
 });
 it("discovers only the current user's active projects within the configured tenant", async () => {
   const a = await request(orgA, `/projects?organizationId=${orgB}&userId=${userB}`);
   expect(a.status).toBe(200);
   expect(a.headers.get("cache-control")).toBe("private, no-store");
   expect(await a.json()).toEqual({ organizationId: orgA, projectIds: ["project-alpha", "shared"] });
   const b = await request(orgB, "/projects", "GET", undefined, "gho_B");
   expect(b.status).toBe(200);
   expect(await b.json()).toEqual({ organizationId: orgB, projectIds: ["project-beta", "shared"] });
   const foreign = await request(orgB, "/projects");
   expect(foreign.status).toBe(403);
   expect(await foreign.json()).toEqual({ error: "membership_required" });
 });
 it("rechecks revoked project grants and workspace role before returning discovery", async () => {
   try {
     await admin`update domain_project_grants set revoked_at=now()
       where organization_id=${orgA} and user_id=${userA} and project_id='project-alpha'`;
     const afterRevocation = await request(orgA, "/projects");
     expect(afterRevocation.status).toBe(200);
     expect(await afterRevocation.json()).toEqual({ organizationId: orgA, projectIds: ["shared"] });
     await admin`update memberships set role='reviewer' where organization_id=${orgA} and user_id=${userA}`;
     for (const path of ["/auth/me", "/projects"]) {
       const denied = await request(orgA, path);
       expect(denied.status).toBe(403);
       expect(denied.headers.get("cache-control")).toBe("private, no-store");
       expect(await denied.json()).toEqual({ error: "permission_denied" });
     }
   } finally {
     await admin`update memberships set role='analyst' where organization_id=${orgA} and user_id=${userA}`;
     await admin`update domain_project_grants set revoked_at=null
       where organization_id=${orgA} and user_id=${userA} and project_id='project-alpha'`;
   }
 });
 it('ignores forged identity roles and denies user credentials at the participant audience',async()=>{
   expect((await request(orgA,`/federation/rounds/${roundA}/aggregate`,'POST',{})).status).toBe(403);
   expect((await request(orgA,`/federation/rounds/${roundA}/updates`,'POST',{})).status).toBe(403);
   const me=await (await request(orgA,'/auth/me')).json(); expect(me.roles).toEqual(['analyst']); expect(me.organizationId).toBe(orgA);
 });
 it('rechecks removed membership, demotion and account suspension on each request',async()=>{
   await admin`delete from memberships where user_id=${userA}`;
   expect((await request(orgA,'/models')).status).toBe(403);
   await admin`insert into memberships(organization_id,user_id,role) values(${orgA},${userA},'viewer')`;
   expect((await request(orgA,'/models','POST',{organizationId:orgA,name:'denied'})).status).toBe(403);
   await admin`update users set disabled_at=now() where id=${userA}`;
   expect((await request(orgA,'/auth/me')).status).toBe(403);
   await admin`update users set disabled_at=null where id=${userA}`;
 });
 it('rejects malformed, expired and revoked credentials before protected data',async()=>{
   expect((await request(orgA,'/models','GET',undefined,'not-a-user-token')).status).toBe(401);
   expect((await request(orgA,'/models','GET',undefined,'gho_expired')).status).toBe(401);
   revoked=true;
   try{expect((await request(orgA,'/models')).status).toBe(401);}finally{revoked=false;}
 });
 it('cannot complete a proof-required round using local simulation in authenticated execution',async()=>{
   await admin`update memberships set role='developer' where user_id=${userA}`;
   const created=await request(orgA,'/models','POST',{organizationId:orgA,name:'Proof required'});
   expect(created.status).toBe(201); const model=await created.json();
   const enrolled=[];
   for(let i=0;i<3;i++) {
     const id=randomUUID(),publicKey=generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'}).toString();
     await admin`insert into participants(id,organization_id,display_name,public_key) values(${id},${orgA},'fixture',${publicKey})`;
     enrolled.push(id);
   }
   const opened=await request(orgA,'/federation/rounds','POST',{modelId:model.id,modelVersionHash:'c'.repeat(64),approvedParticipantIds:enrolled});
   expect(opened.status).toBe(201); const round=await opened.json();
   for(const participant of enrolled){
     await admin`insert into client_updates(round_id,participant_id,update_commitment,dataset_snapshot_commitment,dp_applied,signature) values(${round.id},${participant},${'d'.repeat(64)},${'e'.repeat(64)},true,'fixture')`;
   }
   expect((await request(orgA,`/federation/rounds/${round.id}/aggregate`,'POST',{})).status).toBe(503);
   const retained=await (await request(orgA,`/federation/rounds/${round.id}`)).json();
   expect(retained.round.status).toBe('aborted'); expect(retained.proofs).toEqual([]);
   expect(retained.acceptance.stage).toBe('failed');
   expect(retained.acceptance.failure).toBe('approved_context_unavailable');
   const budget=await (await request(orgA,`/models/${model.id}/privacy-budget`)).json();
   expect(budget.epsilonSpent).toBe(0); expect(budget.epsilonReserved).toBe(0.5);
 });

});
