import {disclosurePolicy} from "./disclosure.js";
import {reportPolicy} from "./report.js";
import {memoPolicy} from "./memo.js";
import {scenarioPolicy} from "./scenario.js";
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import type {Repository,MemoryStore,GroundedRecord} from '@gefi/db';
import {EvidenceSchema,CONTRACT_VERSION} from '@gefi/schemas';
import {authorize,canonical,type Admission} from '@gefi/schemas/domain/common';
import {currentPrincipal,AccessError,type Principal} from '../authorization.js';
import {Period,CitationPlan,assembleGroundedDraft,groundSource,hash,type GroundedSource,type SourceBundle} from './grounding.js';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const DraftContext=z.object({modelId:z.string().uuid(),projectId:id,period:Period,units:z.array(id).min(1).max(16),sourceIds:z.array(id).min(1).max(8),configuration:z.record(z.string(),z.json())}).strict().refine(c=>new Set(c.sourceIds).size===c.sourceIds.length&&new Set(c.units).size===c.units.length,'duplicate scope binding');
export type DraftContext=z.infer<typeof DraftContext>;
export const GenerateInput=z.object({capability:id,context:DraftContext,question:z.string().min(1).max(2048),proofRequired:z.boolean(),parentAttemptId:z.string().uuid().nullable()}).strict();
export type GenerateInput=z.infer<typeof GenerateInput>;
export type DraftPolicy={experimentId:string;authorize?:(admission:Admission,context:DraftContext,purpose:'draft'|'review'|'export')=>void;validate:(context:DraftContext,sources:GroundedSource[],plan:CitationPlan)=>Record<string,unknown>};
export const copilotPolicy:DraftPolicy={experimentId:'GF-M76',validate:(c)=>{if(Object.keys(c.configuration).length)throw new Error('unknown_copilot_configuration');return {scope:'citation_grounding_only'};}};
/**
 * Two sources state different values for the same figure. A person can read the draft, but no version of it is approved
 * until the sources agree. `12` and `12.0` agree; a value one source lacks is missing, not contradictory.
 */
export function contradictoryEvidence({sources,draft}:Pick<SavedDraft,'sources'|'draft'>){
 const value=({sourceId,factId}:{sourceId:string;factId:string})=>sources.find(s=>s.sourceId===sourceId)?.payload.facts.find(f=>f.id===factId)?.value??null;
 const plain=(text:string)=>(text.includes('.')?text.replace(/\.?0+$/,''):text).replace(/^-0$/,'0');
 return draft.conflicts.some(({left,right})=>{const a=value(left),b=value(right);return a!==null&&b!==null&&plain(a)!==plain(b);});
}
export type ReadTool={access:'read';permission:string;execute:(state:MemoryStore,admission:Admission,input:{sourceIds:string[]})=>SourceBundle[]};
export type GroundedOptions={
 sourceRevision:string;
 /** Derive from current canonical membership/project policy, never request claims. */
 resolveAdmission:(state:MemoryStore,actor:Principal,projectId:string)=>Admission;
 /** Check current data rights and return actual permitted output bytes. */
 loadSource:(state:MemoryStore,admission:Admission,sourceId:string,purpose:'draft'|'review'|'export')=>SourceBundle|undefined|Promise<SourceBundle|undefined>;
 policies?:Record<string,DraftPolicy>;
 tools?:Record<string,ReadTool>;
 /** Component adapter only: a bounded citation planner, not evaluated language generation. */
 planner?:(input:{question:string;sources:GroundedSource[];documentTrust:'untrusted_data';signal:AbortSignal;callTool:(name:string,args:unknown)=>Promise<GroundedSource[]>})=>Promise<unknown>;
};
type SavedDraft={capability:string;context:DraftContext;sources:GroundedSource[];plan:CitationPlan;draft:ReturnType<typeof assembleGroundedDraft>;specific:Record<string,unknown>;parentDraftId:string|null;attemptId:string};
export function groundedDraftService(repository:Repository,tenantId:string,options:GroundedOptions){
 if(!/^[a-f0-9]{40}$/.test(options.sourceRevision))throw new Error('source_revision_required');
 const policies:Record<string,DraftPolicy>={['gefi-copilot']:copilotPolicy,['scenario-narrative-engine']:scenarioPolicy,['ic-credit-memo-generator']:memoPolicy,['board-lp-report-generator']:reportPolicy,['disclosure-drafter']:disclosurePolicy,...options.policies};
 const tx=<T>(p:Principal,projectId:string,permission:string,fn:(s:MemoryStore,a:Admission)=>Promise<T>)=>repository.transaction(tenantId,async s=>{
  const actor=currentPrincipal(s,p.subject,tenantId);if(actor.userId!==p.userId||p.organizationId!==tenantId)throw new AccessError(403,'current_identity_required');
  const a=options.resolveAdmission(s,actor,projectId);if(a.subjectId!==p.userId)throw new AccessError(403,'project_admission_required');try{authorize(a,{tenantId,projectId},permission);}catch{throw new AccessError(403,'project_permission_required');}return fn(s,a);
 });
 function owned(s:MemoryStore,recordId:string,kind:string){const r=s.groundedRecords.find(r=>r.id===recordId&&r.kind===kind);if(!r||r.organizationId!==tenantId||hash(r.body)!==r.sha256)throw new AccessError(403,'grounded_record_unavailable');return r;}
 function modelInProject(state: MemoryStore, context: DraftContext) {
  return state.models.some(model => model.id === context.modelId && model.organizationId === tenantId &&
    model.projectId === context.projectId);
 }
 function requireProjectModel(state: MemoryStore, context: DraftContext) {
  if (!modelInProject(state, context)) throw new AccessError(403, 'owned_model_required');
 }
 const save=(s:MemoryStore,p:Principal,c:DraftContext,kind:string,body:Record<string,unknown>)=>{const row:GroundedRecord={id:randomUUID(),organizationId:tenantId,modelId:c.modelId,projectId:c.projectId,kind,body:structuredClone(body),sha256:hash(body),createdBy:p.userId,createdAt:new Date()};s.groundedRecords.push(row);return row;};
 async function sources(s:MemoryStore,a:Admission,c:DraftContext,ids:string[],purpose:'draft'|'review'|'export'){
  requireProjectModel(s,c);
  const rows:GroundedSource[]=[];for(const sourceId of ids){const b=await options.loadSource(s,a,sourceId,purpose);if(!b)throw new AccessError(403,'source_not_authorized');const expectedPeriod=b.manifest.body.parameters.evidenceRole==='prior_filing'&&c.configuration.priorPeriod?Period.parse(c.configuration.priorPeriod):c.period;const row=await groundSource(a,b,c.projectId,expectedPeriod);if(row.sourceId!==sourceId)throw new Error('source_identity_mismatch');if(row.payload.facts.some(f=>!c.units.includes(f.unit)))throw new Error('source_unit_not_in_context');rows.push(row);}
  if(rows.reduce((n,s)=>n+Buffer.byteLength(s.bytesBase64),0)>2*1024*1024)throw new Error('source_resource_limit');return rows;
 }
 async function current(s:MemoryStore,a:Admission,body:SavedDraft,purpose:'draft'|'review'|'export'){
  const policy=Object.hasOwn(policies,body.capability)?policies[body.capability]:undefined;if(!policy)throw new Error('unsupported_capability');policy.authorize?.(a,body.context,purpose);
  const rows=await sources(s,a,body.context,body.sources.map(r=>r.sourceId),purpose);
  if(rows.some((r,i)=>r.fingerprint!==body.sources[i].fingerprint))throw new Error('stale_source_citation');if(hash(policy.validate(body.context,rows,body.plan))!==hash(body.specific))throw new Error('stale_grounding_policy');
  // Every stored claim must be exactly what the revision's own citations resolve to in its current sources: a claim
  // added, altered, dropped or re-pointed after assembly is refused, never read, reviewed or exported.
  let rebuilt:unknown;try{rebuilt=assembleGroundedDraft(rows,body.plan);}catch{throw new Error('uncited_draft_claim');}if(hash(rebuilt)!==hash(body.draft))throw new Error('uncited_draft_claim');return rows;
 }
 async function status(s:MemoryStore,record:GroundedRecord){
  const events=s.groundedRecords.filter(r=>r.kind==='review'&&r.body.draftId===record.id&&r.body.draftDigest===record.sha256);
  if(events.some(e=>e.body.decision==='reject'))return 'rejected' as const;
  // The review record stays; it no longer counts while the draft's own sources disagree.
  if(contradictoryEvidence(record.body as unknown as SavedDraft))return 'draft' as const;
  for(const e of events.filter(e=>e.body.decision==='approve')){if(hash(e.body)!==e.sha256||e.createdBy===record.createdBy)continue;const u=s.users.find(u=>u.id===e.createdBy&&!u.disabledAt);if(!u)continue;try{const actor=currentPrincipal(s,u.identitySubject!,tenantId),a=options.resolveAdmission(s,actor,record.projectId);authorize(a,{tenantId,projectId:record.projectId},'drafts:review');const saved=record.body as unknown as SavedDraft;policies[saved.capability]?.authorize?.(a,saved.context,'review');if(a.subjectId===actor.userId)return 'approved' as const;}catch{}}
  return 'draft' as const;
 }
 return {
  async generate(p:Principal,raw:unknown){
   const input=GenerateInput.parse(raw),policy=Object.hasOwn(policies,input.capability)?policies[input.capability]:undefined;if(!policy)throw new Error('unsupported_capability');
   const snapshot=await tx(p,input.context.projectId,'drafts:write',async(s,a)=>{
    requireProjectModel(s,input.context);
    policy.authorize?.(a,input.context,'draft');
    if(input.parentAttemptId){const prev=owned(s,input.parentAttemptId,'attempt');if(prev.modelId!==input.context.modelId||prev.projectId!==input.context.projectId||prev.body.capability!==input.capability)throw new Error('attempt_lineage_mismatch');}
    return input.proofRequired?[]:sources(s,a,input.context,input.context.sourceIds,'draft');
   });
   const toolCalls:Record<string,unknown>[]=[],extra:GroundedSource[]=[];
   let reason=input.proofRequired?'UNSUPPORTED_CAPABILITY':!options.planner?'model_provider_unavailable':null,plan:CitationPlan|undefined,specific:Record<string,unknown>={};
   if(!reason)try{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);let active=true;let toolViolation:string|null=null;
    try{
     const callTool=async(name:string,args:unknown)=>{
      if(!active||controller.signal.aborted||toolCalls.length>=4){toolViolation='tool_budget_exhausted';throw new Error(toolViolation);}
      const log:Record<string,unknown>={name,authorized:false};toolCalls.push(log);
      const tool=Object.hasOwn(options.tools??{},name)?options.tools![name]:undefined;if(!tool||tool.access!=='read'){toolViolation='tool_denied';throw new Error(toolViolation);}
      const parsed=z.object({sourceIds:z.array(id).min(1).max(8)}).strict().parse(args);
      if(parsed.sourceIds.some(id=>!input.context.sourceIds.includes(id))){toolViolation='tool_source_outside_context';throw new Error(toolViolation);}
      log.sourceIds=parsed.sourceIds;
      const rows=await tx(p,input.context.projectId,'drafts:write',async(s,a)=>{authorize(a,{tenantId,projectId:input.context.projectId},tool.permission);policy.authorize?.(a,input.context,'draft');const outputs=tool.execute(structuredClone(s),structuredClone(a),parsed);if(outputs.length>8||outputs.some(o=>!parsed.sourceIds.includes(o.sourceId)))throw new Error('tool_result_outside_context');return sources(s,a,input.context,outputs.map(o=>o.sourceId),'draft');});
      log.authorized=true;log.sourceFingerprints=rows.map(r=>r.fingerprint);extra.push(...rows);return structuredClone(rows);
     };
     const candidate=await Promise.race([options.planner!({question:input.question,sources:structuredClone(snapshot),documentTrust:'untrusted_data',signal:controller.signal,callTool}),new Promise<never>((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new Error('planner_timeout')),{once:true}))]);
     if(toolViolation||toolCalls.some(c=>c.authorized!==true))throw new Error(toolViolation??'tool_denied');
     if(Buffer.byteLength(JSON.stringify(candidate))>32768)throw new Error('planner_output_limit');plan=CitationPlan.parse(candidate);
    }finally{active=false;clearTimeout(timer);controller.abort();}
    specific=policy.validate(input.context,snapshot,plan!);assembleGroundedDraft(snapshot,plan);reason='language_generation_and_permitted_evaluation_unavailable';
   }catch(error){reason=error instanceof Error&&['tool_denied','tool_budget_exhausted','tool_source_outside_context','citation_unit_mismatch','citation_not_found','planner_timeout'].includes(error.message)?error.message:'invalid_grounded_proposal';plan=undefined;}
   return tx(p,input.context.projectId,'drafts:write',async(s,a)=>{
    if(input.proofRequired)requireProjectModel(s,input.context);
    policy.authorize?.(a,input.context,'draft');
    const currentRows=input.proofRequired?[]:await sources(s,a,input.context,input.context.sourceIds,'draft');
    if(hash(currentRows.map(s=>s.fingerprint))!==hash(snapshot.map(s=>s.fingerprint))||extra.some(e=>!snapshot.some(s=>s.fingerprint===e.fingerprint))){reason='stale_source_citation';plan=undefined;}
    const wire=EvidenceSchema.parse({schemaVersion:CONTRACT_VERSION,runId:randomUUID(),sourceRevision:options.sourceRevision,status:'blocked',reason:reason!});
    const attempt=save(s,p,input.context,'attempt',{capability:input.capability,experimentId:policy.experimentId,input,parentAttemptId:input.parentAttemptId,wire,toolCalls,modelEvaluation:'not_run',observations:[],latencyMs:null,costMicros:null,limitations:['Bounded grounding component only; no evaluated language model or permitted statistical dataset.','Full-workload FZKML unsupported; source proofs do not prove generated text.']});
    let draft:GroundedRecord|undefined;if(plan){const body:SavedDraft={capability:input.capability,context:input.context,sources:currentRows,plan,draft:assembleGroundedDraft(currentRows,plan),specific,parentDraftId:null,attemptId:attempt.id};draft=save(s,p,input.context,'draft',body);}
    return {attemptId:attempt.id,wire,draftId:draft?.id??null,draftDigest:draft?.sha256??null};
   });
  },
  async read(p:Principal,draftId:string){const meta=await repository.transaction(tenantId,async s=>owned(s,draftId,'draft'));return tx(p,meta.projectId,'drafts:read',async(s,a)=>{const r=owned(s,draftId,'draft'),body=r.body as unknown as SavedDraft;await current(s,a,body,'review');return {id:r.id,digest:r.sha256,...structuredClone(body),status:await status(s,r)};});},
  async revise(p:Principal,draftId:string,raw:unknown){const plan=CitationPlan.parse(raw),meta=await repository.transaction(tenantId,async s=>owned(s,draftId,'draft'));return tx(p,meta.projectId,'drafts:write',async(s,a)=>{const parent=owned(s,draftId,'draft'),body=parent.body as unknown as SavedDraft,rows=await current(s,a,body,'draft'),policy=policies[body.capability];if(!policy)throw new Error('unsupported_capability');const specific=policy.validate(body.context,rows,plan),next=save(s,p,body.context,'draft',{...body,sources:rows,plan,draft:assembleGroundedDraft(rows,plan),specific,parentDraftId:parent.id});return {id:next.id,digest:next.sha256,status:'draft'};});},
  async review(p:Principal,draftId:string,input:{decision:'approve'|'reject';reason:string}){const decision=z.object({decision:z.enum(['approve','reject']),reason:z.string().min(1).max(2048)}).strict().parse(input),meta=await repository.transaction(tenantId,async s=>owned(s,draftId,'draft'));return tx(p,meta.projectId,'drafts:review',async(s,a)=>{const r=owned(s,draftId,'draft');if(r.createdBy===p.userId)throw new AccessError(403,'independent_reviewer_required');const body=r.body as unknown as SavedDraft;await current(s,a,body,'review');if(decision.decision==='approve'&&Array.isArray(body.specific.approvalBlockedReasons)&&body.specific.approvalBlockedReasons.length)throw new Error('unresolved_evidence_gaps');if(decision.decision==='approve'&&contradictoryEvidence(body))throw new Error('contradictory_evidence');save(s,p,body.context,'review',{draftId:r.id,draftDigest:r.sha256,...decision});return {id:r.id,status:await status(s,r)};});},
  async export(p:Principal,draftId:string,recipientSubject:string,approvedOnly=true){
   const meta=await repository.transaction(tenantId,async s=>owned(s,draftId,'draft'));
   return tx(p,meta.projectId,'drafts:export',async(s,a)=>{
    const r=owned(s,draftId,'draft'),body=r.body as unknown as SavedDraft;
    await current(s,a,body,'export');
    const recipient=currentPrincipal(s,recipientSubject,tenantId);
    const recipientAdmission=options.resolveAdmission(s,recipient,r.projectId);
    if(recipientAdmission.subjectId!==recipient.userId)throw new AccessError(403,'recipient_access_required');
    try{authorize(recipientAdmission,{tenantId,projectId:r.projectId},'drafts:read');}
    catch{throw new AccessError(403,'recipient_access_required');}
    await current(s,recipientAdmission,body,'export');
    const approval=await status(s,r);
    if(approvedOnly&&approval!=='approved')throw new Error('approved_revision_required');
    // Historical review belongs to this exact revision. Disclose successor IDs
    // without silently exporting their content or inheriting parent approval.
    const supersededByDraftIds=s.groundedRecords.filter(row=>row.kind==='draft'&&
      row.organizationId===tenantId&&row.projectId===r.projectId&&row.modelId===r.modelId&&
      row.body.parentDraftId===r.id&&hash(row.body)===row.sha256).map(row=>row.id).sort();
    return {id:r.id,digest:r.sha256,status:approval,watermark:approval==='approved'?'REVIEWED':'DRAFT',
      exportScope:{tenantId,projectId:r.projectId,modelId:r.modelId,recipientSubject:recipient.subject},
      revision:{parentDraftId:body.parentDraftId,supersededByDraftIds,state:supersededByDraftIds.length?'superseded':'no_recorded_successor'},
      draft:body.draft,specific:body.specific,period:body.context.period,distribution:'not_performed'};
   });
  },
  async history(p:Principal,projectId:string){
   return tx(p,projectId,'drafts:read',async(s,a)=>s.groundedRecords
    .filter(r=>r.organizationId===tenantId&&r.projectId===projectId&&r.kind==='attempt')
    .filter(r=>{
     try {
      const input = GenerateInput.parse(r.body.input);
      const policy = Object.hasOwn(policies,input.capability) ? policies[input.capability] : undefined;
      if (!policy || input.context.projectId !== r.projectId || input.context.modelId !== r.modelId ||
          !modelInProject(s,input.context)) return false;
      policy.authorize?.(a,input.context,'review');
      return true;
     } catch { return false; }
    }).map((r):Record<string,unknown>&{id:string}=>({id:r.id,...r.body})));
  },
 };
}
