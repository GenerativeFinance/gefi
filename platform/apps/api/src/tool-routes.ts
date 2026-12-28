import { HTTPException } from "hono/http-exception";
import type { Hono } from 'hono';
import { randomUUID,createHash } from 'node:crypto';
import { z } from 'zod';
import { invokeTool,ToolNameSchema,ToolArgumentSchemas } from '@gefi/ai-tools';
import { appendAuditEvent } from '@gefi/audit-events';
import type { MemoryStore,MemoryModel,MemoryArtifact,MemoryToolChange } from '@gefi/db';
import { createBudget } from './privacy-budget';
import { financialProjectAllowed,financialProjectOf,type FinancialPermission } from './project-admission.js';
import { isValuationArtifact } from './valuation-runs.js';
import type { Principal } from './authorization.js';
import type { AppEnv } from './index';

const digest=(content:string)=>createHash('sha256').update(content).digest('hex');
function stable(value:unknown):string {
 if(value instanceof Date) return JSON.stringify(value.toISOString());
 if(Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
 if(value && typeof value==='object') return `{${Object.keys(value).sort().filter(k=>(value as Record<string,unknown>)[k]!==undefined).map(k=>`${JSON.stringify(k)}:${stable((value as Record<string,unknown>)[k])}`).join(',')}}`;
 if(typeof value==='number' && !Number.isFinite(value)) throw new Error('non_finite_model_state');
 return JSON.stringify(value);
}
/** Demo mode can run a tool before any organisation exists. Its in-memory events then chain under this id. */
const DEMO_ORGANIZATION='00000000-0000-4000-8000-000000000000';
function audit(store:MemoryStore,org:string|null,actor:string,kind:string,id:string,payload:Record<string,unknown>={}) {
 appendAuditEvent(store,{organizationId:org,actorId:actor,kind,subjectType:kind.startsWith('ai.change.')?'tool_change':kind==='ai.export.created'?'artifact':'tool_call',subjectId:id,payload});
}
function artifact(store:MemoryStore,model:MemoryModel,kind:string,actor:string):MemoryArtifact {
 const view={schemaVersion:'gefi.financial-export.v1',model:{id:model.id,organizationId:model.organizationId,name:model.name,version:model.version,status:model.status},
  scenarios:store.scenarios.filter(s=>s.modelId===model.id).sort((a,b)=>a.id.localeCompare(b.id)),
  assumptions:store.assumptions.filter(a=>a.modelId===model.id).sort((a,b)=>a.id.localeCompare(b.id)),
  calculations:store.calculations.filter(c=>c.modelId===model.id).sort((a,b)=>a.id.localeCompare(b.id))};
 const content=stable(view);if(Buffer.byteLength(content)>4*1024*1024)throw new HTTPException(413,{message:"artifact_too_large"});
 const sha256=digest(content);
 const existing=store.artifacts.find(a=>a.modelId===model.id&&a.kind===kind&&a.sha256===sha256);
 if(existing)return existing;
 const record={id:randomUUID(),organizationId:model.organizationId,modelId:model.id,kind,modelVersion:model.version,content,sha256,mediaType:'application/json',createdBy:actor,createdAt:new Date()};
 store.artifacts.push(record);return record;
}
const receipt=(a:MemoryArtifact)=>({artifactId:a.id,uri:`/v1/artifacts/${a.id}`,modelId:a.modelId,modelVersion:a.modelVersion,sha256:a.sha256,mediaType:a.mediaType,byteLength:Buffer.byteLength(a.content)});
/** Every financial-tool route asks the same shared project question; a denial is indistinguishable from absence. */
const allowed=(store:MemoryStore,principal:Principal|null,subject:{modelId:string|null;args?:Record<string,unknown>},permission:FinancialPermission)=>
 !principal||financialProjectAllowed(store,principal,financialProjectOf(store,subject),permission);
const toolPermission=(tool:string):FinancialPermission=>tool==='create_model'||tool==='add_assumption'?'models:write':'models:read';
function apply(store:MemoryStore,change:MemoryToolChange,actor:string):Record<string,unknown> {
 let model=change.modelId?store.models.find(m=>m.id===change.modelId):undefined;
 if(change.tool==='create_model') {
  model={id:randomUUID(),organizationId:change.organizationId,projectId:typeof change.args.projectId==='string'?change.args.projectId:null,name:change.args.name as string,version:1,status:'draft',contentHash:null,createdAt:new Date(),updatedAt:new Date()};
  store.models.push(model);store.privacyBudgets.push({id:randomUUID(),...createBudget(model.id),updatedAt:new Date()});change.modelId=model.id;
 } else {
  if(!model||model.version!==change.expectedVersion)throw new Error('stale_model_version');
  const args=change.args as {scenarioId:string;key:string;value:number|string|boolean;unit:string};
  if(!store.scenarios.some(s=>s.id===args.scenarioId&&s.modelId===model!.id))throw new Error('source_not_found');
  const prior=store.assumptions.find(a=>a.modelId===model!.id&&a.scenarioId===args.scenarioId&&a.key===args.key);
  if(prior)Object.assign(prior,{value:args.value,unit:args.unit,source:change.source,effectiveFrom:new Date()});
  else store.assumptions.push({id:randomUUID(),modelId:model.id,scenarioId:args.scenarioId,key:args.key,value:args.value,unit:args.unit,source:change.source,confidence:null,effectiveFrom:new Date()});
  model.version=store.modelVersions.filter(v=>v.modelId===model!.id).reduce((max,v)=>Math.max(max,v.version),model.version)+1;
  model.updatedAt=new Date();
 }
 const snapshot=artifact(store,model,'version_snapshot',actor);
 model.contentHash=snapshot.sha256;
 store.modelVersions.push({id:randomUUID(),modelId:model.id,version:model.version,contentHash:snapshot.sha256,artifactUri:`/v1/artifacts/${snapshot.id}`,createdAt:new Date()});
 return {modelId:model.id,version:model.version,artifact:receipt(snapshot),applied:true,changeId:change.id};
}
/** Feature module: ordinary permissions/context are supplied by canonical composition. */
export function registerToolRoutes(app:Hono<AppEnv>,demo:boolean,tenantId:string|null) {
 app.post('/v1/ai/tools/:tool',async c=>{
  const store=c.get('store'),principal=c.get('principal'),actor=principal?.userId??'demo';
  const name=ToolNameSchema.safeParse(c.req.param('tool'));if(!name.success)return c.json({error:'unknown_tool'},404);
  if (!demo && ['build_revenue_forecast', 'calculate_runway', 'generate_sensitivity_table', 'run_scenario', 'validate_model'].includes(name.data)) {
    return c.json({ error: 'exact_cash_context_required' }, 409);
  }
  const raw=z.record(z.string(),z.unknown()).safeParse(await c.req.json().catch(()=>null));if(!raw.success)return c.json({error:'invalid_tool_arguments'},400);
  const args=raw.data;
  if(!demo){
   if(args.organizationId!==undefined&&args.organizationId!==tenantId)return c.json({error:'not_found'},404);
   if(name.data==='create_model'){args.organizationId=tenantId;if(typeof args.projectId!=='string')return c.json({error:'project_required'},400);}
   else if(typeof args.modelId!=='string')return c.json({error:'model_required'},400);
  }
  const model=typeof args.modelId==='string'?store.models.find(m=>m.id===args.modelId):undefined;
  if((!demo||name.data==='export_model')&&name.data!=='create_model'&&!model)return c.json({error:'not_found'},404);
  if(!allowed(store,principal,{modelId:model?.id??null,args},toolPermission(name.data)))return c.json({error:'not_found'},404);
  if(args.scenarioId!==undefined&&!demo&&!store.scenarios.some(s=>s.id===args.scenarioId&&s.modelId===args.modelId))return c.json({error:'not_found'},404);
  const parsed=ToolArgumentSchemas[name.data].safeParse(args);if(!parsed.success)return c.json({ok:false,error:'invalid_arguments'},400);
  if(name.data==='create_model'||name.data==='add_assumption'){
   if(!principal)return c.json(invokeTool(name.data,args)); // Explicit demo returns unapplied proposal only.
   const key=c.req.header('Idempotency-Key')??'';if(!/^[A-Za-z0-9:_-]{1,128}$/.test(key))return c.json({error:'idempotency_key_required'},400);
   const source=c.req.header('X-GeFi-Tool-Source')??null;if(source&&source.length>2000)return c.json({error:'source_too_large'},400);
   const inputHash=digest(stable({tool:name.data,args:parsed.data,source,actor}));
   const prior=store.toolChanges.find(ch=>ch.idempotencyKey===key);
   if(prior)return prior.inputHash===inputHash?c.json(prior):c.json({error:'idempotency_conflict'},409);
   const change:MemoryToolChange={id:randomUUID(),organizationId:principal.organizationId,modelId:model?.id??null,tool:name.data,args:parsed.data as Record<string,unknown>,inputHash,idempotencyKey:key,state:'proposed',proposedBy:actor,reviewedBy:null,reason:null,source,expectedVersion:model?.version??null,result:null,createdAt:new Date(),updatedAt:new Date()};
   store.toolChanges.push(change);audit(store,change.organizationId,actor,'ai.change.proposed',change.id,{tool:change.tool,inputHash,source,expectedVersion:change.expectedVersion});return c.json(change,201);
  }
  if(name.data==='export_model'){
   if(args.format!=='json')return c.json({error:'unsupported_export_format'},400);
   const output=artifact(store,model!,'export',actor);audit(store,model!.organizationId,actor,'ai.export.created',output.id,{sha256:output.sha256,modelVersion:output.modelVersion});
   return c.json({tool:name.data,ok:true,result:receipt(output)});
  }
  const result=invokeTool(name.data,args);
  if(result.ok)audit(store,model?.organizationId??tenantId??store.organizations[0]?.id??(principal?null:DEMO_ORGANIZATION),actor,`ai.tool.${name.data}`,result.audit.toolCallId,{ok:true,argumentHash:digest(stable(args)),modelVersion:model?.version??null});
  return c.json({...result,basis:{modelVersion:model?.version??null,assumptionSource:"request_arguments"}},result.ok?200:400);
 });
 app.get('/v1/ai/changes/:changeId',c=>{const store=c.get('store'),change=store.toolChanges.find(ch=>ch.id===c.req.param('changeId'));return change&&allowed(store,c.get('principal'),change,'models:read')?c.json(change):c.json({error:'not_found'},404);});
 app.post('/v1/ai/changes/:changeId/:action',async c=>{
  const store=c.get('store'),principal=c.get('principal');if(!principal)return c.json({error:'authenticated_review_required'},403);
  const change=store.toolChanges.find(ch=>ch.id===c.req.param('changeId'));if(!change||!allowed(store,principal,change,'models:write'))return c.json({error:'not_found'},404);
  const actor=principal.userId,action=c.req.param('action');
  let eventReason:string|null=null;
  if(action==='review'){
   if(!['owner','admin'].includes(principal.role)||change.proposedBy===actor)return c.json({error:'independent_reviewer_required'},403);
   const parsed=z.object({decision:z.enum(['approve','reject']),reason:z.string().min(1).max(2000)}).strict().safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:'invalid_review'},400);
   if(change.state!=='proposed')return c.json({error:'change_already_decided'},409);
   change.state=parsed.data.decision==='approve'?'approved':'cancelled';change.reviewedBy=actor;change.reason=parsed.data.reason;
  }else if(action==='cancel'){
   if(change.proposedBy!==actor&&!['owner','admin'].includes(principal.role))return c.json({error:'permission_denied'},403);
   if(change.state==='applied')return c.json({error:'already_applied'},409);
   if(change.state==='cancelled')return c.json(change);
   const cancelled=z.object({reason:z.string().min(1).max(2000)}).strict().safeParse(await c.req.json().catch(()=>null));
   if(!cancelled.success)return c.json({error:'cancellation_reason_required'},400);
   eventReason=cancelled.data.reason;change.state='cancelled';
  }else if(action==='apply'){
   if(change.proposedBy!==actor&&!['owner','admin'].includes(principal.role))return c.json({error:'permission_denied'},403);
   if(change.state==='applied')return c.json(change.result);
   if(change.state!=='approved'||!change.reviewedBy||change.reviewedBy===change.proposedBy)return c.json({error:'review_required'},409);
   const reviewerMembership=store.memberships.find(m=>m.userId===change.reviewedBy&&m.organizationId===change.organizationId&&['owner','admin'].includes(m.role));
   const reviewerUser=store.users.find(u=>u.id===change.reviewedBy&&!u.disabledAt);
   if(!reviewerMembership||!reviewerUser||!allowed(store,{userId:reviewerUser.id,organizationId:reviewerMembership.organizationId,subject:reviewerUser.identitySubject??'',email:reviewerUser.email,role:reviewerMembership.role},change,'models:write'))return c.json({error:'reviewer_authority_changed'},409);
   if(change.tool!=='create_model'&&change.tool!=='add_assumption')return c.json({error:'unsupported_change'},409);
   const currentContract=ToolArgumentSchemas[change.tool].safeParse(change.args);
   if(!currentContract.success||stable(currentContract.data)!==stable(change.args))return c.json({error:'proposal_contract_changed'},409);
   if(change.modelId&&store.models.find(m=>m.id===change.modelId)?.version!==change.expectedVersion)return c.json({error:'stale_model_version'},409);
   if(change.tool==='add_assumption'&&!store.scenarios.some(s=>s.id===change.args.scenarioId&&s.modelId===change.modelId))return c.json({error:'not_found'},404);
   change.result=apply(store,change,actor);change.state='applied';
  }else return c.json({error:'unknown_action'},404);
  change.updatedAt=new Date();audit(store,change.organizationId,actor,`ai.change.${change.state}`,change.id,{tool:change.tool,source:change.source,expectedVersion:change.expectedVersion,result:change.result,reason:eventReason??change.reason});
  return c.json(action==='apply'?change.result:change);
 });
 app.get('/v1/artifacts/:artifactId',c=>{
  const store=c.get('store'),a=store.artifacts.find(a=>a.id===c.req.param('artifactId'));if(!a||a.kind==='cash_flow_v1'||isValuationArtifact(store,a.id)||!allowed(store,c.get('principal'),{modelId:a.modelId},'models:read'))return c.json({error:'not_found'},404);
  return c.body(a.content,200,{'Content-Type':a.mediaType,'Cache-Control':'private, no-store','ETag':`"sha256-${a.sha256}"`,'X-Content-SHA256':a.sha256,'X-Content-Type-Options':'nosniff'});
 });
}
