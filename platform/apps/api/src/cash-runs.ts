import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {projectCash,NumericalError} from '@gefi/calc';
import {CashInputV1,admitCashFlowArtifactV1} from '@gefi/schemas/financial-cash-v1';
import {buildManifest,ManifestRepository,type RunManifest,type OutputReceipt,type Attempt} from '@gefi/schemas/domain/manifests';
import {canonical,digest,bytesDigest,authorize,type Admission} from '@gefi/schemas/domain/common';
import {EvidenceSchema,CONTRACT_VERSION} from '@gefi/schemas';
import type {Repository,MemoryStore,GroundedRecord} from '@gefi/db';
import {AccessError,currentPrincipal,type Principal} from './authorization.js';
export const CashRunInput=z.object({modelId:z.string().uuid(),modelVersion:z.number().int().positive().safe(),scenarioId:z.string().uuid(),projectId:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),input:CashInputV1,proofRequired:z.boolean()}).strict();
export type CashRuntime={sourceRevision:string;engineDigest:string;environmentDigest:string};
export type CashRunOptions={runtime:CashRuntime;currencyMinorDigits:Readonly<Record<string,number>>;resolveAdmission:(s:MemoryStore,p:Principal,modelId:string)=>Admission};
const hash=(v:unknown)=>createHash('sha256').update(canonical(v)).digest('hex');
/** Pin the actual unchanged numerical source and actual Node environment. */
export async function cashRuntimeFromCheckout(sourceRevision:string):Promise<CashRuntime>{
 if(!/^[a-f0-9]{40}$/.test(sourceRevision))throw new Error('cash_source_revision_required');
 const path=fileURLToPath(new URL('../../../packages/calc/src/cash-flow.ts',import.meta.url)),bytes=await readFile(path);
 const committed=await new Promise<string>((resolve,reject)=>execFile('git',['show',sourceRevision+':platform/packages/calc/src/cash-flow.ts'],{cwd:fileURLToPath(new URL('.',import.meta.url)),timeout:5000,maxBuffer:262144},(e,stdout)=>e?reject(new Error('cash_source_unavailable')):resolve(stdout)));
 if(!bytes.equals(Buffer.from(committed)))throw new Error('cash_source_unapproved');
 return {sourceRevision,engineDigest:await bytesDigest(bytes),environmentDigest:hash({node:{...process.versions},arch:process.arch,platform:process.platform,numerics:'cashflow-1.0.0'})};
}
export function cashRunService(repo:Repository,tenant:string,options:CashRunOptions){
 const runtime=z.object({sourceRevision:z.string().regex(/^[a-f0-9]{40}$/),engineDigest:z.string().regex(/^[a-f0-9]{64}$/),environmentDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(options.runtime);
 const tx=<T>(p:Principal,work:(s:MemoryStore,actor:Principal)=>Promise<T>)=>repo.transaction(tenant,async s=>{const actor=currentPrincipal(s,p.subject,tenant);if(actor.userId!==p.userId||p.organizationId!==tenant)throw new AccessError(403,'current_identity_required');return work(s,actor);});
 function allowed(s:MemoryStore,p:Principal,input:{modelId:string;projectId:string},permission:string){
  if(!s.models.some(m=>m.id===input.modelId&&m.organizationId===tenant))throw new AccessError(403,'owned_model_required');const a=options.resolveAdmission(s,p,input.modelId);if(a.subjectId!==p.userId)throw new AccessError(403,'project_permission_required');try{authorize(a,{tenantId:tenant,projectId:input.projectId},permission);}catch{throw new AccessError(403,'project_permission_required');}return a;
 }
 function context(s:MemoryStore,input:z.infer<typeof CashRunInput>){
  const model=s.models.find(m=>m.id===input.modelId)!,version=s.modelVersions.find(v=>v.modelId===model.id&&v.version===input.modelVersion),snapshot=version&&s.artifacts.find(a=>a.modelId===model.id&&a.kind==='version_snapshot'&&a.sha256===version.contentHash);
  if(model.version!==input.modelVersion||!version||!snapshot||model.contentHash!==version.contentHash||createHash('sha256').update(snapshot.content).digest('hex')!==snapshot.sha256)throw new Error('current_model_snapshot_required');
  if(!s.scenarios.some(r=>r.id===input.scenarioId&&r.modelId===model.id))throw new AccessError(403,'owned_scenario_required');return {modelId:model.id,modelVersion:model.version,scenarioId:input.scenarioId,projectId:input.projectId,modelSnapshotDigest:version.contentHash};
 }
 const saved=(s:MemoryStore,id:string)=>{const row=s.groundedRecords.find(r=>r.id===id&&r.kind==='cash_run');if(!row||hash(row.body)!==row.sha256)throw new AccessError(403,'cash_run_not_found');return row;};
 const response=(row:GroundedRecord):Record<string,unknown>&{runId:string}=>({runId:row.id,...row.body});
 return {
  async execute(p:Principal,key:string,raw:unknown){
   if(!/^[A-Za-z0-9:_-]{1,128}$/.test(key))throw new Error('idempotency_key_required');const input=CashRunInput.parse(raw),inputHash=hash(input);
   if(!Object.hasOwn(options.currencyMinorDigits,input.input.currency)||options.currencyMinorDigits[input.input.currency]!==input.input.minorDigits)throw new Error('unsupported_currency_exponent');
   const snapshot=await tx(p,async(s,actor)=>{allowed(s,actor,input,'runs:write');const prior=s.groundedRecords.find(r=>r.kind==='cash_run'&&r.body.idempotencyKey===key);if(prior){if(prior.body.inputHash!==inputHash)throw new Error('idempotency_conflict');return {prior:saved(s,prior.id)};}return {context:context(s,input)};});if(snapshot.prior)return response(snapshot.prior);
   const runId=randomUUID(),attemptId=randomUUID(),createdAt=new Date().toISOString(),scope={tenantId:tenant,projectId:input.projectId},inputDigest=await digest('cash-input-v1',input.input);
   const manifest=await buildManifest({schemaVersion:'gefi.domain.v1',scope,modelDefinitionId:'model-startup-runway-tracker',modelVersionId:input.modelId+'-v'+input.modelVersion,sourceRevision:runtime.sourceRevision,sourceDigest:runtime.engineDigest,environmentDigest:runtime.environmentDigest,engine:{id:'cashflow-1-0-0',sha256:runtime.engineDigest,mediaType:'text/typescript',bytes:(await readFile(fileURLToPath(new URL('../../../packages/calc/src/cash-flow.ts',import.meta.url)))).byteLength},datasets:[],transforms:[],numericalSemanticsId:'cashflow-1-0-0',parameters:{...snapshot.context!,inputDigest,input:input.input},policies:[hash(options.currencyMinorDigits)],ceilings:{cpuSeconds:10,memoryBytes:134217728,wallSeconds:10,artifactBytes:4194304,gpuCount:0,spendingMicros:'0'},requestedAssurance:input.proofRequired?'genuine_proof':'none'});
   const attempt:Attempt={id:attemptId,runId,manifestId:manifest.manifestId,parentAttemptId:null,createdAt};
   let artifact:unknown=null,content:string|null=null,receipt:OutputReceipt|null=null,status:'passed'|'failed'|'blocked'='blocked',reason='UNSUPPORTED_CAPABILITY';
   if(!input.proofRequired)try{
    const result=projectCash(input.input);
    const admission:Admission={subjectId:p.userId,tenantId:tenant,projectIds:[input.projectId],permissions:['runs:write','runs:read']};
    artifact=await admitCashFlowArtifactV1({schemaVersion:'gefi.financial-result.v1',scope,runId,attemptId,manifestId:manifest.manifestId,sourceRevision:runtime.sourceRevision,engineDigest:runtime.engineDigest,environmentDigest:runtime.environmentDigest,input:input.input,result},admission,{manifestId:manifest.manifestId,...runtime,inputDigest});
    content=canonical(artifact);const bytes=Buffer.from(content);if(bytes.byteLength>manifest.body.ceilings.artifactBytes)throw new Error('cash_artifact_limit');
    receipt={id:randomUUID(),scope,runId,attemptId,manifestId:manifest.manifestId,modelVersionId:manifest.body.modelVersionId,artifact:{id:randomUUID(),sha256:await bytesDigest(bytes),bytes:bytes.byteLength,mediaType:'application/json'},createdAt:new Date().toISOString()};
    const validator=new ManifestRepository();await validator.admit(admission,manifest);validator.attempt(admission,attempt);await validator.recordOutput(admission,receipt,bytes);status='passed';reason='exact_calendar_cash_computed';
   }catch(e){status='failed';reason=e instanceof NumericalError?e.code:'cash_execution_or_contract_failed';artifact=null;content=null;receipt=null;}
   const wire=EvidenceSchema.parse({schemaVersion:CONTRACT_VERSION,runId,status,reason,sourceRevision:runtime.sourceRevision});
   return tx(p,async(s,actor)=>{allowed(s,actor,input,'runs:write');const prior=s.groundedRecords.find(r=>r.kind==='cash_run'&&r.body.idempotencyKey===key);if(prior){if(prior.body.inputHash!==inputHash)throw new Error('idempotency_conflict');return response(saved(s,prior.id));}if(hash(context(s,input))!==hash(snapshot.context))throw new Error('stale_model_context');
    if(content&&receipt)s.artifacts.push({id:receipt.artifact.id,organizationId:tenant,modelId:input.modelId,modelVersion:input.modelVersion,kind:'cash_flow_v1',content,sha256:receipt.artifact.sha256,mediaType:'application/json',createdBy:actor.userId,createdAt:new Date()});
    const body={idempotencyKey:key,inputHash,input,manifest,attempt,receipt,wire,artifact:receipt?{id:receipt.artifact.id,uri:`/v1/financial/cash-runs/${runId}/artifact`,sha256:receipt.artifact.sha256,bytes:receipt.artifact.bytes}:null,assurance:{computation:status,proof:input.proofRequired?'blocked':'not_run',privacy:'not_run',review:'unreviewed'},limitations:['Deterministic cash projection only; no predictive/credit/valuation experiment or financial advice.','Declared resource ceilings are not an OS sandbox or measured usage.']};
    const row:GroundedRecord={id:runId,organizationId:tenant,modelId:input.modelId,projectId:input.projectId,kind:'cash_run',body,sha256:hash(body),createdBy:actor.userId,createdAt:new Date()};s.groundedRecords.push(row);s.auditEvents.push({id:randomUUID(),organizationId:tenant,actorId:actor.userId,kind:'financial.cash.'+status,subjectType:'cash_run',subjectId:runId,payload:{manifestId:manifest.manifestId,artifactDigest:receipt?.artifact.sha256??null},createdAt:new Date()});return response(row);
   });
  },
  read:(p:Principal,id:string)=>tx(p,async(s,actor)=>{const row=saved(s,id);allowed(s,actor,row,'runs:read');return response(row);}),
  readArtifact:(p:Principal,id:string)=>tx(p,async(s,actor)=>{const row=saved(s,id);allowed(s,actor,row,'runs:read');const ref=row.body.artifact as {id:string;sha256:string;bytes:number}|null;if(!ref)throw new Error('cash_output_unavailable');const a=s.artifacts.find(a=>a.id===ref.id&&a.modelId===row.modelId&&a.kind==='cash_flow_v1');if(!a||Buffer.byteLength(a.content)!==ref.bytes||createHash('sha256').update(a.content).digest('hex')!==ref.sha256)throw new Error('cash_artifact_integrity_failed');return {content:a.content,sha256:a.sha256};}),
 };
}
