/** Fixed synthetic route harness, not a production source/current-version resolver. */
import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createMemoryStore, type Repository } from '@gefi/db';
import type { AppEnv } from '../index.js';
import { currentPrincipal } from '../authorization.js';
import { registerGroundedRoutes } from './routes.js';
import { sourceBundle } from './test-support.js';
import type { SourceBundle, GroundingPayload } from './grounding.js';
import type { GroundedOptions, GenerateInput } from './service.js';
export async function scenarioLifecycleFixture(){
 const state=createMemoryStore(),tenant=randomUUID(),model=randomUUID(),project='scenario-lifecycle-fixture',now=new Date();
 const author=randomUUID(),reviewer=randomUUID();
 for(const [id,subject,role] of [[author,'github|1410','analyst'],[reviewer,'github|1411','reviewer']]){
  state.users.push({id,email:id+'@example.test',displayName:'Synthetic actor',identitySubject:subject,disabledAt:null,createdAt:now});
  state.memberships.push({id:randomUUID(),organizationId:tenant,userId:id,role,createdAt:now});
 }
 state.models.push({id:model,organizationId:tenant,projectId:project,name:'Synthetic scenario narrative',version:1,status:'draft',contentHash:null,createdAt:now,updatedAt:now});
 const repository:Repository={kind:'memory',async transaction(_t,fn){const copy=structuredClone(state);const value=await fn(copy);Object.assign(state,copy);return value;},async close(){}};
 const study=JSON.parse(readFileSync(new URL('../../../../services/quant-engine/tests/reference_studies/scenario-comparison-2026-12-04-observed.json',import.meta.url),'utf8'));
 const bundles=new Map<string,SourceBundle>();
 const inputs:GenerateInput[]=[];
 for(const [index,name] of ['reference-adverse','milder-cet1'].entries()){
  const item=study.cases.find((c:{id:string})=>c.id===name),o=item.observed;
  const sources=await Promise.all(['baseline','scenario'].map(async(side)=>{
   const payload=o[side+'Payload'] as GroundingPayload,id=`${side}-v${index+1}`;
   const b=await sourceBundle(tenant,project,id,payload,{comparisonId:o.comparisonId,comparisonManifestDigest:o.comparisonManifestDigest,upstreamRunId:item.input[side].runId,publicSynthetic:true,producerVersion:'scenario-comparison-1.0.0'});bundles.set(id,b);return b;
  }));
  inputs.push({capability:'scenario-narrative-engine',context:{modelId:model,projectId:project,period:sources[0].bytes?o.baselinePayload.period:item.input.baseline.period,units:[...new Set(sources.flatMap(s=>JSON.parse(Buffer.from(s.bytes).toString()).facts.map((f:{unit:string})=>f.unit)))] as string[],sourceIds:sources.map(s=>s.sourceId),configuration:{comparisonId:o.comparisonId,comparisonManifestDigest:o.comparisonManifestDigest,baselineRunId:sources[0].receipt.runId,scenarioRunId:sources[1].receipt.runId,metric:'cet1_ratio',register:'board'}},question:'Explain only this identified comparison with its limitations.',proofRequired:false,parentAttemptId:null});
 }
 let rights=true;
 const options:GroundedOptions={sourceRevision:'6625746095e8f4ce96f0085d9c2d002ed41f4d4f',resolveAdmission:(_s,actor,p)=>({subjectId:actor.userId,tenantId:tenant,projectIds:actor.organizationId===tenant?[project]:[],permissions:p===project?['drafts:read','drafts:write','drafts:review','drafts:export','runs:read','evidence:read']:[]}),loadSource:(_s,_a,id)=>rights?bundles.get(id):undefined,planner:async({sources})=>({citations:sources.flatMap(s=>s.payload.facts.map(f=>({sourceId:s.sourceId,factId:f.id,unit:f.unit,currency:f.currency}))),quotes:[]})};
 const app=new Hono<AppEnv>();
 app.use('/v1/*',async(c,next)=>{c.set('principal',currentPrincipal(state,c.req.header('x-fixture-actor')==='reviewer'?'github|1411':'github|1410',tenant));await next();});
 registerGroundedRoutes(app,repository,tenant,options);
 const call=async(path:string,body?:unknown,actor='author')=>{const response=await app.request('/v1/generative/'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','x-fixture-actor':actor},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json() as Record<string,unknown>};};
 return {app,state,tenant,project,model,inputs,options,bundles,call,revoke:()=>{rights=false;}};
}
export async function recordScenarioLifecycle(){
 const f=await scenarioLifecycleFixture(),first=await f.call('attempts',f.inputs[0]),id=String(first.body.draftId);
 const review=await f.call('drafts/'+id+'/reviews',{decision:'approve',reason:'Synthetic independent fixture review, not human comprehension.'},'reviewer');
 const old=await f.call('drafts/'+id);
 const second=await f.call('attempts',{...f.inputs[1],parentAttemptId:first.body.attemptId});
 const next=second.body.draftId?await f.call('drafts/'+second.body.draftId):null,retained=await f.call('drafts/'+id);
 f.options.planner=undefined;
 const unavailable=await f.call('attempts',{...f.inputs[1],parentAttemptId:second.body.attemptId});
 const history=await f.call('attempts?projectId='+f.project);
 return {scope:'synthetic_service_component_only',topology:'Hono existing routes + transactional memory fixture; no deployed identity, PostgreSQL, provider or upstream execution',tenant:f.tenant,project:f.project,first,review,old,second,next,retained,unavailable,history};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await recordScenarioLifecycle(),null,2));
