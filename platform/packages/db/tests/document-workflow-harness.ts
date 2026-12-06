/** Public fixture authority, real durable source reader, real authenticated handlers. */
import {randomInt,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {groundedOptionsFromEnvironment} from '../../../apps/api/src/generative/runtime';
import {createApp} from '../../../apps/api/src/index';
import type {CitationPlan,SourceBundle} from '../../../apps/api/src/generative/grounding';
import type {GenerateInput} from '../../../apps/api/src/generative/service';
import {bundle,persist,produce} from './document-workflow-support';

export async function documentHarness(issue:number,scopePermission?:string,reviewRole:'reviewer'|'analyst'='reviewer') {
  const url=process.env.TEST_DOCUMENT_DATABASE_URL;
  if(!url||!new URL(url).pathname.endsWith('_test'))throw new Error('dedicated TEST_DOCUMENT_DATABASE_URL *_test required');
  const producer=produce(issue),sql=postgres(url),repo=postgresRepository(url),tenant=randomUUID(),model=randomUUID(),project=`document-${issue}`;
  const actorNumber=randomInt(100000,2000000000);
  const actors=['admin',reviewRole,'viewer'].map((role,index)=>({id:randomUUID(),subject:`github|${actorNumber+index}`,role}));
  const permissions=['drafts:read','drafts:write','drafts:review','drafts:export','runs:read','evidence:read'];
  const observations:Record<string,unknown>[]=[];
  let fixtureScopeAuthority=false,proposal:CitationPlan|undefined,plannerCalls=0;
  try {
    await migrate(drizzle(sql),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
    await sql`insert into organizations(id,name,slug) values(${tenant},'Public synthetic document workflow',${'document-'+tenant})`;
    await sql`insert into domain_projects(organization_id,id) values(${tenant},${project})`;
    await sql`insert into models(id,organization_id,project_id,name,version) values(${model},${tenant},${project},${`Public synthetic document ${issue}`},1)`;
    for(const actor of actors){
      await sql`insert into users(id,email,display_name,identity_subject) values(${actor.id},${actor.id+'@example.test'},'Public synthetic actor',${actor.subject})`;
      await sql`insert into memberships(organization_id,user_id,role) values(${tenant},${actor.id},${actor.role})`;
      const grants=actor.role==='viewer'?['drafts:read','runs:read','evidence:read']:permissions;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${tenant},${project},${actor.id},${grants})`;
    }
    const options=groundedOptionsFromEnvironment({GEFI_GROUNDED_SOURCE_REVISION:producer.provenance.sourceRevision},repo)!;
    const admission=options.resolveAdmission;
    options.resolveAdmission=(state,actor,projectId)=>{
      const current=admission(state,actor,projectId);
      return scopePermission&&fixtureScopeAuthority&&current.projectIds.includes(project)&&actor.role!=='viewer'
        ?{...current,permissions:[...current.permissions,scopePermission]}:current;
    };
    const fixturePlanner:NonNullable<typeof options.planner>=async({sources})=>{plannerCalls++;return proposal??({citations:sources.filter(s=>s.manifest.body.parameters.evidenceRole!=='prior_filing')
      .flatMap(s=>s.payload.facts.map(f=>({sourceId:s.sourceId,factId:f.id,unit:f.unit,currency:f.currency}))),quotes:[]});};
    options.planner=fixturePlanner;
    const app=createApp(repo,tenant,{mode:'authenticated',audience:'document-fixture',verifyIdentity:async request=>{
      const token=request.headers.get('Authorization')?.replace(/^Bearer /,''),actor=actors.find(a=>'gho_'+a.subject.split('|')[1]===token);
      return actor?{active:true,credential_type:'user',claims:{iss:'https://github.com',sub:actor.subject,aud:'document-fixture',iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+60}}:{active:false};
    }},undefined,undefined,undefined,undefined,undefined,undefined,options);
    return {
      producer,sql,repo,tenant,model,project,actors,permissions,observations,app,
      get plannerCalls(){return plannerCalls;},enableFixtureScope(){fixtureScopeAuthority=true;},setPlan(value?:CitationPlan){proposal=value;},
      setPlannerAvailable(value:boolean){options.planner=value?fixturePlanner:undefined;},
      async sources(caseIndex=0){const item=producer.cases[caseIndex],sources=await Promise.all(item.sources.map(s=>bundle(producer,item,s,tenant,project)));await persist(repo,tenant,model,actors[0].id,sources,new Date());return sources;},
      input(capability:string,sources:SourceBundle[],configuration:Record<string,unknown>,period=JSON.parse(Buffer.from(sources[0].bytes).toString()).period):GenerateInput {
        return {capability,context:{modelId:model,projectId:project,period,units:[...new Set<string>(sources.flatMap(s=>JSON.parse(Buffer.from(s.bytes).toString()).facts.map((f:{unit:string})=>f.unit)))],sourceIds:sources.map(s=>s.sourceId),configuration:configuration as GenerateInput['context']['configuration']},question:'Prepare a source-bound review document and retain critical findings and missing information.',proofRequired:false,parentAttemptId:null};
      },
      async request(path:string,body?:unknown,actor=0){
        const response=await app.request('/v1/generative/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer gho_${actors[actor].subject.split('|')[1]}`,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
        observations.push({path,actorRole:actors[actor].role,request:body??null,status:response.status,response:await response.clone().json()});return response;
      },
      async close(){
        if(process.env.DOCUMENT_EVIDENCE_DIR){mkdirSync(process.env.DOCUMENT_EVIDENCE_DIR,{recursive:true});const records=await repo.transaction(tenant,async state=>state.groundedRecords);writeFileSync(`${process.env.DOCUMENT_EVIDENCE_DIR}/document-${issue}.json`,JSON.stringify({producer,observations,records,topology:'separate Python process + in-process authenticated Hono HTTP routes + PostgreSQL',authority:scopePermission?'explicit fixture scope authority over current durable grants':'current durable grants; no extra scope',planner:'citation-only integration fixture; not deployed/evaluated language'},null,2));}
        await repo.close();await sql.end();
      },
    };
  } catch(error){await repo.close();await sql.end();throw error;}
}
