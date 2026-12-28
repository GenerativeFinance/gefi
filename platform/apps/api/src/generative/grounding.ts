import {z} from 'zod';
import {ManifestRepository, type RunManifest, type Attempt, type OutputReceipt} from '@gefi/schemas/domain/manifests';
import {EvidenceRepository,type ExperimentPlan,type ExperimentResult} from '@gefi/schemas/domain/evidence';
import {canonical, authorize, type Admission} from '@gefi/schemas/domain/common';
import {createHash} from 'node:crypto';
export const hash=(v:unknown)=>createHash('sha256').update(canonical(v)).digest('hex');
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const Period=z.object({start:z.iso.date(),end:z.iso.date()}).strict().refine(p=>p.start<=p.end,'invalid reporting period');
export const Fact=z.object({id,metric:id,value:z.string().regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).max(128).nullable(),unit:id,currency:z.string().regex(/^[A-Z]{3}$/).nullable(),basis:z.enum(['historical','forecast','scenario','requirement']),severity:z.enum(['normal','critical']),missingReason:z.string().min(1).max(1024).nullable(),qualifiers:z.array(id).max(16)}).strict().superRefine((f,c)=>{if((f.value===null)!==(f.missingReason!==null))c.addIssue({code:'custom',message:'missing value requires explicit reason'});});
export const GroundingPayload=z.object({period:Period,facts:z.array(Fact).max(256),paragraphs:z.array(z.object({id,text:z.string().min(1).max(8192)}).strict()).max(128),limitations:z.array(z.string().min(1).max(1024)).min(1).max(64)}).strict().superRefine((p,c)=>{if(new Set(p.facts.map(f=>f.id)).size!==p.facts.length||new Set(p.paragraphs.map(f=>f.id)).size!==p.paragraphs.length)c.addIssue({code:'custom',message:'duplicate source identity'});});
export type GroundingPayload=z.infer<typeof GroundingPayload>;
/** Private, policy-approved projection of accepted shared domains, never HTTP input. */
export type SourceBundle={sourceId:string;manifest:RunManifest;attempts:Attempt[];receipt:OutputReceipt;plan:ExperimentPlan;result:ExperimentResult;bytes:Uint8Array};
export type GroundedSource={sourceId:string;manifest:RunManifest;attempts:Attempt[];receipt:OutputReceipt;plan:ExperimentPlan;result:ExperimentResult;payload:GroundingPayload;bytesBase64:string;fingerprint:string};
export async function groundSource(admission:Admission,source:SourceBundle,projectId:string,period:z.infer<typeof Period>):Promise<GroundedSource>{
 if(!id.safeParse(source.sourceId).success||source.bytes.byteLength>1024*1024||source.attempts.length>32)throw new Error('source_resource_limit');
 authorize(admission,source.manifest.body.scope,"runs:read");authorize(admission,source.manifest.body.scope,"evidence:read");
 // Rehydrate the reference validators privately; this grants no producer endpoint.
 const validation={...admission,permissions:[...admission.permissions,"runs:write","evidence:write"]};
 const runs=new ManifestRepository();await runs.admit(validation,source.manifest);
 if(source.manifest.body.scope.projectId!==projectId)throw new Error('source_project_mismatch');
 for(const attempt of source.attempts)runs.attempt(validation,attempt);
 await runs.recordOutput(validation,source.receipt,source.bytes);
 const evidence=new EvidenceRepository(runs);await evidence.registerPlan(validation,source.plan);await evidence.ingest(validation,source.result);
 if(source.result.wire.status!=='passed'||!source.result.artifacts.some(a=>a.receiptId===source.receipt.id))throw new Error('completed_source_evidence_required');
 const payload=GroundingPayload.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(source.bytes)));
 if(canonical(payload.period)!==canonical(period))throw new Error('source_period_mismatch');
 const row={sourceId:source.sourceId,manifest:source.manifest,attempts:source.attempts,receipt:source.receipt,plan:source.plan,result:source.result,payload,bytesBase64:Buffer.from(source.bytes).toString('base64')};
 return {...row,fingerprint:hash(row)};
}
export const Citation=z.object({sourceId:id,factId:id,unit:id,currency:z.string().regex(/^[A-Z]{3}$/).nullable()}).strict();
/** Provider proposes citations/order only; numbers and wording come from sources.
 * Free-form language generation is a separate, currently unavailable capability. */
export const CitationPlan=z.object({citations:z.array(Citation).min(1).max(256),quotes:z.array(z.object({sourceId:id,paragraphId:id}).strict()).max(64)}).strict();
export type CitationPlan=z.infer<typeof CitationPlan>;
export function resolveCitation(sources:GroundedSource[],citation:z.infer<typeof Citation>){
 const source=sources.find(s=>s.sourceId===citation.sourceId),fact=source?.payload.facts.find(f=>f.id===citation.factId);
 if(!source||!fact)throw new Error('citation_not_found');if(fact.unit!==citation.unit||fact.currency!==citation.currency)throw new Error('citation_unit_mismatch');
 return {source,fact};
}
/**
 * Qualifiers that say which quantity a value is, as opposed to describing it (direction, severity, precision, adverse).
 * A baseline level, a scenario level, an absolute or relative change, a threshold, a contributor, gross or net and
 * realised or unrealised are different quantities of one metric, so their values differing is not a contradiction.
 */
export const QUANTITY_QUALIFIERS=['baseline_level','scenario_level','delta_absolute','delta_percent','delta_percentage_point','relative_change','restatement_delta','threshold','limit_min','limit_max','contributor','gross','net','realised','unrealised','realised_plus_unrealised','current_period','comparative_prior_period'] as const;
const quantityOf=(f:z.infer<typeof Fact>)=>{
 const named=[...new Set(f.qualifiers.filter(q=>(QUANTITY_QUALIFIERS as readonly string[]).includes(q)||q.startsWith('attribution_of_')))].sort();
 // Only facts of one period are compared, so beside another qualifier `current_period` adds nothing: gross is gross with or without it.
 return named.length>1?named.filter(q=>q!=='current_period'):named;
};
/** Two facts are compared only as the same quantity. A fact that declares no quantity is compared with any, as before. */
export function sameQuantity(a:z.infer<typeof Fact>,b:z.infer<typeof Fact>){const x=quantityOf(a),y=quantityOf(b);return !x.length||!y.length||canonical(x)===canonical(y);}
export function assembleGroundedDraft(sources:GroundedSource[],raw:unknown){
 const plan=CitationPlan.parse(raw),selected=plan.citations.map(c=>{const {source,fact}=resolveCitation(sources,c);return {citation:c,runId:source.receipt.runId,resultId:source.result.id,receiptId:source.receipt.id,artifactDigest:source.receipt.artifact.sha256,period:source.payload.period,...fact};});
 const required=sources.flatMap(s=>s.payload.facts.filter(f=>f.severity==='critical'||f.value===null).map(f=>({sourceId:s.sourceId,factId:f.id,unit:f.unit,currency:f.currency})));
 for(const c of required)if(!selected.some(f=>f.citation.sourceId===c.sourceId&&f.id===c.factId)){const {source,fact}=resolveCitation(sources,c);selected.push({citation:c,runId:source.receipt.runId,resultId:source.result.id,receiptId:source.receipt.id,artifactDigest:source.receipt.artifact.sha256,period:source.payload.period,...fact});}
 const conflicts=sources.flatMap((s,i)=>s.payload.facts.flatMap(a=>sources.slice(i+1).flatMap(t=>t.payload.facts.filter(b=>a.metric===b.metric&&a.unit===b.unit&&a.currency===b.currency&&a.basis===b.basis&&canonical(s.payload.period)===canonical(t.payload.period)&&sameQuantity(a,b)&&a.value!==b.value).map(b=>({metric:a.metric,left:{sourceId:s.sourceId,factId:a.id},right:{sourceId:t.sourceId,factId:b.id},reason:'contradictory_source_values' as const})))));
 const quotes=plan.quotes.map(q=>{const source=sources.find(s=>s.sourceId===q.sourceId),p=source?.payload.paragraphs.find(p=>p.id===q.paragraphId);if(!source||!p)throw new Error('quote_not_found');return {...q,text:p.text,trust:'untrusted_source_data' as const,artifactDigest:source.receipt.artifact.sha256};});
 return {kind:'grounded_citation_draft' as const,watermark:'DRAFT' as const,facts:selected,quotes,conflicts,limitations:[...new Set(sources.flatMap(s=>s.payload.limitations))],completeWorkloadProof:'unsupported_complete_workload' as const,languageGeneration:'not_run' as const};
}
/** One historical reconciliation fact must account for the result being reviewed. */
export function reconciliationStatus(sources: readonly GroundedSource[]) {
  const residuals = sources.flatMap(source =>
    source.payload.facts.filter(fact => fact.metric === 'reconciliation_residual'));
  const [residual] = residuals;
  if (residuals.length !== 1 || residual.basis !== 'historical' || residual.value === null) {
    return 'unavailable';
  }
  return /^-?0(?:\.0+)?$/.test(residual.value) ? 'engine_reconciled' : 'failed';
}

/** Sources whose figures are diligence findings rather than engine records: deal files, risk reviews, diligence notes. */
export const DILIGENCE_ROLES=['deal_file','risk','diligence'] as const;
type ClassifiedFact={sourceId:string;factId:string;metric:string;basis:z.infer<typeof Fact>['basis'];role:string|null};
/**
 * Separate historical facts, forecasts and diligence findings for memo/report review. Forecast and scenario
 * figures stay forecasts wherever they come from; a diligence finding is never promoted to a historical fact;
 * requirement facts and template sources are not evidence in any of the three classes.
 */
export function evidenceClasses(sources:GroundedSource[]){
 const out={historical:[] as ClassifiedFact[],forecast:[] as ClassifiedFact[],diligence:[] as ClassifiedFact[]};
 for(const s of sources){
  const raw=s.manifest.body.parameters.evidenceRole,role=typeof raw==='string'?raw:null;if(role==='template')continue;
  for(const f of s.payload.facts){
   const entry={sourceId:s.sourceId,factId:f.id,metric:f.metric,basis:f.basis,role};
   if(f.basis==='forecast'||f.basis==='scenario')out.forecast.push(entry);
   else if(f.basis==='requirement')continue;
   else if((role!==null&&(DILIGENCE_ROLES as readonly string[]).includes(role))||f.qualifiers.includes('diligence'))out.diligence.push(entry);
   else out.historical.push(entry);
  }
 }
 return out;
}
