import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import type {Repository,MemoryStore,PrivacyRelease,ProtectedPrivacyScope,ModelPrivacyPolicy} from '@gefi/db';
import {canonical} from '@gefi/schemas/domain/common';
import {currentPrincipal,AccessError,type Principal} from './authorization.js';
export const ACCOUNTANT_VERSION='dp-accounting/0.6.0:RdpAccountant';
export const GaussianPolicyRecord=z.object({clip_norm:z.number().finite().min(1e-9).max(1e9),noise_multiplier:z.number().finite().min(.01).max(1000),dimensions:z.number().int().min(1).max(4096),roster_size:z.number().int().min(1).max(10000),query:z.enum(['sum','mean']),profile:z.literal('gefi.central-gaussian.zero-out.v1'),adjacency:z.literal('zero_out_one_participant_slot'),sampling_rate:z.literal(1)}).strict();
export type GaussianExposure={exposure_id:string;protected_scope_id:string;model_id:string;artifact_digest:string;policy:z.infer<typeof GaussianPolicyRecord>};
const resultSchema=z.object({protected_scope_id:z.string(),epsilon:z.number().finite().nonnegative(),delta:z.number().finite().positive(),orders:z.array(z.number().finite().positive()).min(1).max(100),rdp:z.array(z.number().finite().nonnegative()).min(1).max(100),optimal_order:z.number().finite().positive(),exposure_count:z.number().int().nonnegative(),duplicate_deliveries:z.number().int().nonnegative(),accountant:z.literal(ACCOUNTANT_VERSION),assurance:z.literal('conditional_accounting_only')}).strict();
export type ConditionalAccounting=z.infer<typeof resultSchema>;
export type CompleteProtectedHistory={scope:ProtectedPrivacyScope;actual:GaussianExposure[];reservations:GaussianExposure[];cancelledReleaseIds:string[]};
export type PureAccountant=(scopeId:string,exposures:GaussianExposure[],delta:number)=>Promise<ConditionalAccounting>;
export class PrivacyLedgerError extends Error{constructor(readonly code:string){super(code);}}
const hash=(v:unknown)=>createHash('sha256').update(canonical(v)).digest('hex');
/** Runs the unchanged Session 04 implementation from an explicitly pinned checkout. */
export function pythonReferenceAccountant(options:{python:string;accountantRoot:string;expectedSourceRevision:string}):PureAccountant{
 const run=(command:string,args:string[],input?:string)=>new Promise<string>((resolve,reject)=>{
  const child=execFile(command,args,{cwd:options.accountantRoot,timeout:10000,maxBuffer:262144,killSignal:'SIGKILL',...(input===undefined?{}:{env:{PYTHONPATH:options.accountantRoot,PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',LANG:'C.UTF-8'}})},(error,stdout)=>error?reject(new PrivacyLedgerError('accountant_unavailable')):resolve(stdout));
  child.stdin?.on('error',()=>reject(new PrivacyLedgerError('accountant_unavailable')));if(input!==undefined)child.stdin?.end(input);else child.stdin?.end();
 });
 return async(scopeId,exposures,delta)=>{
  if(!/^[a-f0-9]{40}$/.test(options.expectedSourceRevision))throw new PrivacyLedgerError('accountant_source_unapproved');
  const revision=(await run('git',['rev-parse','HEAD'])).trim(),dirty=(await run('git',['status','--porcelain','--','.'])).trim();
  if(revision!==options.expectedSourceRevision||dirty)throw new PrivacyLedgerError('accountant_source_unapproved');
  const input=JSON.stringify({protected_scope_id:scopeId,exposures,delta});if(Buffer.byteLength(input)>8*1024*1024)throw new PrivacyLedgerError('history_resource_limit');
  let result:unknown;try{result=JSON.parse(await run(options.python,[fileURLToPath(new URL('../scripts/accountant-reference.py',import.meta.url))],input));}catch{throw new PrivacyLedgerError('accountant_unavailable');}
  const parsed=resultSchema.safeParse(result);if(!parsed.success)throw new PrivacyLedgerError('accountant_unavailable');return parsed.data;
 };
}
/** Trusted server-only ledger. No HTTP body can provision scope, policy or history. */
export function privacyExposureLedger(repository:Repository,tenantId:string,options:{account?:PureAccountant;verifyStagedArtifact?:(s:MemoryStore,modelId:string,digest:string)=>boolean}={}){
 const tx=<T>(p:Principal,work:(s:MemoryStore)=>Promise<T>)=>repository.transaction(tenantId,async s=>{const actor=currentPrincipal(s,p.subject,tenantId);if(actor.userId!==p.userId||actor.organizationId!==p.organizationId||!['owner','admin','developer'].includes(actor.role))throw new AccessError(403,'privacy_ledger_permission_required');return work(s);});
 const policy=(s:MemoryStore,modelId:string)=>{const row=s.modelPrivacyPolicies.filter(p=>p.modelId===modelId).sort((a,b)=>b.version-a.version)[0];if(!row)throw new PrivacyLedgerError('frozen_mechanism_policy_required');const value=GaussianPolicyRecord.parse(row.policy);if(hash(value)!==row.policyHash)throw new PrivacyLedgerError('mechanism_policy_digest_mismatch');return row;};
 function scope(s:MemoryStore,id:string){const row=s.protectedPrivacyScopes.find(r=>r.id===id);if(!row||row.accountantVersion!==ACCOUNTANT_VERSION)throw new PrivacyLedgerError('protected_scope_unavailable');return row;}
 function expose(s:MemoryStore,row:PrivacyRelease):GaussianExposure{const p=s.modelPrivacyPolicies.find(p=>p.id===row.policyId);if(!p||p.scopeId!==row.scopeId||p.modelId!==row.modelId)throw new PrivacyLedgerError('release_policy_binding_mismatch');if(hash(GaussianPolicyRecord.parse(p.policy))!==p.policyHash)throw new PrivacyLedgerError('mechanism_policy_digest_mismatch');return {exposure_id:row.id,protected_scope_id:row.scopeId,model_id:row.modelId,artifact_digest:row.artifactDigest,policy:GaussianPolicyRecord.parse(p.policy)};}
 function history(s:MemoryStore,id:string):CompleteProtectedHistory{const target=scope(s,id),rows=s.privacyReleases.filter(r=>r.scopeId===id);if(rows.length>10000)throw new PrivacyLedgerError('history_resource_limit');return {scope:structuredClone(target),actual:rows.filter(r=>r.state==='possible'||r.state==='disclosed').map(r=>expose(s,r)),reservations:rows.filter(r=>r.state==='reserved').map(r=>expose(s,r)),cancelledReleaseIds:rows.filter(r=>r.state==='cancelled').map(r=>r.id)};}
 const event=(s:MemoryStore,row:PrivacyRelease,p:Principal,kind:string)=>s.privacyReleaseEvents.push({id:randomUUID(),organizationId:tenantId,scopeId:row.scopeId,releaseId:row.id,kind,actorId:p.userId,createdAt:new Date()});
 const context=(s:MemoryStore,roundId:string)=>{const r=s.trainingRounds.find(r=>r.id===roundId);if(!r||!['enrolling','proving'].includes(r.status))throw new PrivacyLedgerError('round_unavailable');return {roundId:r.id,modelId:r.modelId,modelVersionHash:r.modelVersionHash,manifest:s.roundManifests.find(m=>m.roundId===r.id)?.manifest??null};};
 async function account(h:CompleteProtectedHistory,exposures:GaussianExposure[]){if(!options.account)throw new PrivacyLedgerError('accountant_unavailable');const value=resultSchema.parse(await options.account(h.scope.id,exposures,h.scope.delta));if(value.protected_scope_id!==h.scope.id||value.delta!==h.scope.delta||value.exposure_count!==exposures.length||value.duplicate_deliveries!==0||value.orders.length!==value.rdp.length)throw new PrivacyLedgerError('accountant_result_binding_mismatch');return value;}
 return {
  readCompleteProtectedScope:(p:Principal,scopeId:string)=>tx(p,async s=>history(s,scopeId)),
  async accountCurrent(p:Principal,scopeId:string){const h=await tx(p,async s=>history(s,scopeId));return {actual:await account(h,h.actual),includingReservations:await account(h,[...h.actual,...h.reservations]),productionRelease:'blocked_sampler_unavailable' as const,
   // #64: what the bound is over. One protected scope (its enrolled unit), cumulative over the scope's whole lifetime:
   // nothing resets, expires or refunds a possible exposure. A reset window would be a separate, approved policy.
   basis:{unit:'protected_scope' as const,period:'protected_scope_lifetime' as const}};},
  async reserve(p:Principal,input:{roundId:string;operationKey:string;artifactDigest:string}){
   if(!/^[A-Za-z0-9:_-]{1,128}$/.test(input.operationKey)||!/^[a-f0-9]{64}$/.test(input.artifactDigest))throw new PrivacyLedgerError('invalid_release_identity');
   const releaseId=randomUUID();
   for(let attempt=0;attempt<4;attempt++){
    const snapshot=await tx(p,async s=>{const ctx=context(s,input.roundId),mechanism=policy(s,ctx.modelId),h=history(s,mechanism.scopeId),inputHash=hash({...input,policyHash:mechanism.policyHash,scopeId:mechanism.scopeId}),previous=s.privacyReleases.find(r=>r.scopeId===mechanism.scopeId&&r.operationKey===input.operationKey);if(previous){if(previous.inputHash!==inputHash)throw new PrivacyLedgerError('release_idempotency_conflict');return {previous};}if(!options.verifyStagedArtifact?.(s,ctx.modelId,input.artifactDigest))throw new PrivacyLedgerError('verified_staged_artifact_required');return {ctx,mechanism,h,inputHash,contextHash:hash(ctx)};});
    if(snapshot.previous)return snapshot.previous;
    const {ctx,mechanism,h,inputHash,contextHash}=snapshot;
    const prospective:GaussianExposure={exposure_id:releaseId,protected_scope_id:h!.scope.id,model_id:ctx!.modelId,artifact_digest:input.artifactDigest,policy:GaussianPolicyRecord.parse(mechanism!.policy)};
    const quote=await account(h!,[...h!.actual,...h!.reservations,prospective]);if(quote.epsilon>h!.scope.maxEpsilon)throw new PrivacyLedgerError('protected_scope_budget_exhausted');
    const committed=await tx(p,async s=>{
     const current=scope(s,h!.scope.id);if(current.revision!==h!.scope.revision||policy(s,ctx!.modelId).id!==mechanism!.id||hash(context(s,input.roundId))!==contextHash)return null;
     if(!options.verifyStagedArtifact?.(s,ctx!.modelId,input.artifactDigest))throw new PrivacyLedgerError('verified_staged_artifact_required');
     const now=new Date(),row:PrivacyRelease={id:releaseId,organizationId:tenantId,scopeId:current.id,modelId:ctx!.modelId,roundId:input.roundId,operationKey:input.operationKey,inputHash:inputHash!,contextHash:contextHash!,policyId:mechanism!.id,artifactDigest:input.artifactDigest,state:'reserved',reservedBound:quote.epsilon,createdAt:now,updatedAt:now};s.privacyReleases.push(row);current.revision++;event(s,row,p,'release.reserved');return row;
    });if(committed)return committed;
   }throw new PrivacyLedgerError('privacy_reservation_conflict');
  },
  async markPossible(p:Principal,releaseId:string){
   for(let attempt=0;attempt<4;attempt++){
    const snapshot=await tx(p,async s=>{const row=s.privacyReleases.find(r=>r.id===releaseId);if(!row)throw new PrivacyLedgerError('release_not_found');if(row.state==='possible'||row.state==='disclosed')return {previous:row};if(row.state!=='reserved')throw new PrivacyLedgerError('release_cancelled');if(hash(context(s,row.roundId))!==row.contextHash||policy(s,row.modelId).id!==row.policyId)throw new PrivacyLedgerError('release_context_requires_review');return {row,h:history(s,row.scopeId)};});
    if(snapshot.previous)return {release:snapshot.previous,newlyMarked:false};const {row,h}=snapshot;const quote=await account(h!,[...h!.actual,...h!.reservations]);if(quote.epsilon>h!.scope.maxEpsilon)throw new PrivacyLedgerError('protected_scope_budget_exhausted');
    const committed=await tx(p,async s=>{const current=scope(s,h!.scope.id),release=s.privacyReleases.find(r=>r.id===releaseId)!;if(current.revision!==h!.scope.revision)return null;if(release.state!=='reserved'||hash(context(s,release.roundId))!==release.contextHash||policy(s,release.modelId).id!==release.policyId)throw new PrivacyLedgerError('release_context_requires_review');
     if(!options.verifyStagedArtifact?.(s,release.modelId,release.artifactDigest))throw new PrivacyLedgerError('verified_staged_artifact_required');
     release.state='possible';release.updatedAt=new Date();current.revision++;event(s,release,p,'disclosure.possible');return release;});if(committed)return {release:committed,newlyMarked:true};
   }throw new PrivacyLedgerError('privacy_reservation_conflict');
  },
  markDisclosed:(p:Principal,releaseId:string)=>tx(p,async s=>{const row=s.privacyReleases.find(r=>r.id===releaseId);if(!row)throw new PrivacyLedgerError('release_not_found');if(row.state==='disclosed')return row;if(row.state!=='possible')throw new PrivacyLedgerError('disclosure_intent_required');row.state='disclosed';row.updatedAt=new Date();scope(s,row.scopeId).revision++;event(s,row,p,'disclosure.confirmed');return row;}),
  cancelBeforeDispatch:(p:Principal,releaseId:string)=>tx(p,async s=>{const row=s.privacyReleases.find(r=>r.id===releaseId);if(!row)throw new PrivacyLedgerError('release_not_found');if(row.state==='cancelled')return row;if(row.state!=='reserved')throw new PrivacyLedgerError('possible_exposure_cannot_be_refunded');row.state='cancelled';row.updatedAt=new Date();scope(s,row.scopeId).revision++;event(s,row,p,'reservation.cancelled_before_dispatch');return row;}),
 };
}
