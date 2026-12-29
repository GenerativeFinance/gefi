import {z} from 'zod';
import {canonical,bytesDigest,digest,Id,Digest} from '@gefi/schemas/domain/common';
import {RunManifest,OutputReceipt} from '@gefi/schemas/domain/manifests';

// Browser read projections of S01's private document response. Authorization and
// admission remain server-side; the accepted domain serializer is reused intact.
const decimal=z.string().regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).max(128);
const period=z.object({start:z.iso.date(),end:z.iso.date()});
const fact=z.object({id:Id,metric:Id,value:decimal.nullable(),unit:Id,currency:z.string().regex(/^[A-Z]{3}$/).nullable(),
  basis:z.enum(['historical','forecast','scenario','requirement']),severity:z.enum(['normal','critical']),missingReason:z.string().nullable(),qualifiers:z.array(Id).max(16)});
const citation=z.object({sourceId:Id,factId:Id,unit:Id,currency:z.string().nullable()});
const citedFact=fact.extend({citation,runId:Id,resultId:Id,receiptId:Id,artifactDigest:Digest,period});
const payload=z.object({period,facts:z.array(fact).max(256),paragraphs:z.array(z.object({id:Id,text:z.string()})).max(128),limitations:z.array(z.string())});
const source=z.object({sourceId:Id,manifest:RunManifest,receipt:OutputReceipt,payload,result:z.object({id:Id}),bytesBase64:z.string().max(1400000),fingerprint:Digest});
export const documentCapabilities={
  'board-lp-report-generator':'Board and LP report',
  'disclosure-drafter':'Disclosure draft',
  'ic-credit-memo-generator':'IC and credit memo',
  'scenario-narrative-engine':'Scenario narrative',
} as const;
const capability=z.enum(Object.keys(documentCapabilities) as [keyof typeof documentCapabilities,...(keyof typeof documentCapabilities)[]]);
const context=z.object({modelId:z.uuid(),projectId:Id,period,units:z.array(Id),sourceIds:z.array(Id).min(1).max(8),configuration:z.record(z.string(),z.json())});
export const generationRequest=z.object({capability,context:context.strict(),question:z.string().min(1).max(2048),proofRequired:z.boolean(),parentAttemptId:z.uuid().nullable()}).strict();
export const generationResponse=z.object({attemptId:z.uuid(),wire:z.object({status:z.string(),reason:z.string(),sourceRevision:z.string()}),draftId:z.uuid().nullable(),draftDigest:Digest.nullable()});
export const attemptsResponse=z.array(z.object({id:z.uuid(),capability,experimentId:z.string(),input:generationRequest,
  wire:z.object({status:z.string(),reason:z.string()}),modelEvaluation:z.literal('not_run'),parentAttemptId:z.uuid().nullable()}));
const projection=z.object({id:z.uuid(),digest:Digest,capability,context,sources:z.array(source).min(1).max(8),
  draft:z.object({kind:z.literal('grounded_citation_draft'),watermark:z.literal('DRAFT'),facts:z.array(citedFact).max(2304),
    quotes:z.array(z.object({sourceId:Id,paragraphId:Id,text:z.string(),trust:z.literal('untrusted_source_data'),artifactDigest:Digest})),
    conflicts:z.array(z.object({metric:Id,left:z.object({sourceId:Id,factId:Id}),right:z.object({sourceId:Id,factId:Id}),reason:z.string()})),
    limitations:z.array(z.string()),completeWorkloadProof:z.literal('unsupported_complete_workload'),languageGeneration:z.literal('not_run')}),
  specific:z.record(z.string(),z.json()),parentDraftId:z.uuid().nullable(),attemptId:z.uuid(),status:z.enum(['draft','approved','rejected'])});
export type DocumentProjection=z.infer<typeof projection>;
export type DocumentFact=z.infer<typeof citedFact>;
export type DocumentAttempt=z.infer<typeof attemptsResponse>[number];
export type VerifiedDocument={data:DocumentProjection;raw:Record<string,unknown>};
export class DocumentError extends Error {
  status:number;
  code:string;
  constructor(status:number,code:string){super(code);this.status=status;this.code=code;}
}
const fail=(code:string):never=>{throw new DocumentError(502,code);};
const encoded=(v:unknown)=>new TextEncoder().encode(canonical(v));

/** Byte consistency with a live owner response, not proof of an application round. */
export async function verifyDocument(raw:unknown,expected:{id:string;projectId:string;organizationId:string}):Promise<VerifiedDocument>{
  const parsed=projection.safeParse(raw);if(!parsed.success)return fail('invalid_document_response');
  const d=parsed.data,r=raw as Record<string,unknown>;
  if(d.id!==expected.id||d.context.projectId!==expected.projectId)return fail('document_selection_mismatch');
  const body={...r},recordDigest=r.digest;delete body.id;delete body.digest;delete body.status;
  if(await bytesDigest(encoded(body))!==recordDigest)return fail('document_digest_mismatch');
  const rawSources=(r.sources as Record<string,unknown>[]);
  if(canonical(d.context.sourceIds)!==canonical(d.sources.map(s=>s.sourceId)))return fail('document_source_selection_mismatch');
  for(let i=0;i<d.sources.length;i++){
    const s=d.sources[i],original=rawSources[i],{fingerprint,...sourceBody}=original;
    if(s.manifest.body.scope.tenantId!==expected.organizationId||s.manifest.body.scope.projectId!==expected.projectId)return fail('document_owner_mismatch');
    if(await digest('manifest',s.manifest.body)!==s.manifest.manifestId||await bytesDigest(encoded(sourceBody))!==fingerprint)return fail('document_source_digest_mismatch');
    let bytes:Uint8Array;
    try{bytes=Uint8Array.from(atob(s.bytesBase64),c=>c.charCodeAt(0));}catch{return fail('document_source_bytes_invalid');}
    if(bytes.length!==s.receipt.artifact.bytes||await bytesDigest(bytes)!==s.receipt.artifact.sha256)return fail('document_artifact_mismatch');
    let stored:unknown;try{stored=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return fail('document_source_bytes_invalid');}
    if(canonical(stored)!==canonical(original.payload))return fail('document_payload_mismatch');
    if(s.receipt.manifestId!==s.manifest.manifestId||s.receipt.modelVersionId!==s.manifest.body.modelVersionId||canonical(s.receipt.scope)!==canonical(s.manifest.body.scope))return fail('document_receipt_mismatch');
  }
  for(const f of d.draft.facts){
    const s=d.sources.find(s=>s.sourceId===f.citation.sourceId),original=s?.payload.facts.find(v=>v.id===f.citation.factId);
    const {citation,runId,resultId,receiptId,artifactDigest,period:factPeriod,...value}=f;
    if(!s||!original||canonical(value)!==canonical(original)||citation.factId!==f.id||citation.unit!==f.unit||citation.currency!==f.currency||
      runId!==s.receipt.runId||resultId!==s.result.id||receiptId!==s.receipt.id||artifactDigest!==s.receipt.artifact.sha256||canonical(factPeriod)!==canonical(s.payload.period))return fail('document_citation_mismatch');
  }
  for(const s of d.sources)for(const f of s.payload.facts.filter(f=>f.severity==='critical'||f.value===null)){
    if(!d.draft.facts.some(selected=>selected.citation.sourceId===s.sourceId&&selected.id===f.id))return fail('document_critical_finding_missing');
  }
  for(const q of d.draft.quotes){const s=d.sources.find(s=>s.sourceId===q.sourceId),p=s?.payload.paragraphs.find(p=>p.id===q.paragraphId);if(!s||!p||q.text!==p.text||q.artifactDigest!==s.receipt.artifact.sha256)return fail('document_quote_mismatch');}
  return {data:d,raw:r};
}

export async function documentCall(path:string,signal:AbortSignal,body?:unknown):Promise<unknown>{
  let response:Response;
  try{response=await fetch('/api/control/v1/generative/'+path,{cache:'no-store',signal,...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});}
  catch(error){if(signal.aborted)throw error;throw new DocumentError(0,'document_service_unavailable');}
  const reader=response.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
  if(reader)try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>4*1024*1024){await reader.cancel();return fail('document_response_too_large');}chunks.push(part.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
  let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return fail('invalid_document_response');}
  if(!response.ok){const code=z.object({error:z.string()}).safeParse(value);throw new DocumentError(response.status,code.success?code.data.error:'document_request_refused');}
  return value;
}

const exportBinding=z.object({
  exportScope:z.object({tenantId:z.string(),projectId:Id,modelId:z.uuid(),recipientSubject:z.string()}),
  revision:z.object({parentDraftId:z.uuid().nullable(),supersededByDraftIds:z.array(z.uuid()).max(1000),state:z.enum(['no_recorded_successor','superseded'])}),
});
export type ExportSelection={tenantId:string;projectId:string;modelId:string;recipientSubject:string;draftId:string;parentDraftId:string|null};
/** The package must name the selected scope and the submitted recipient, and its replaced state must agree with its successor list. */
export function checkExportBinding(raw:unknown,selected:ExportSelection){
  const parsed=exportBinding.safeParse(raw);if(!parsed.success)return fail('document_export_mismatch');
  const {exportScope:s,revision:r}=parsed.data,successors=r.supersededByDraftIds;
  if(s.tenantId!==selected.tenantId||s.projectId!==selected.projectId||s.modelId!==selected.modelId||s.recipientSubject!==selected.recipientSubject||
    r.parentDraftId!==selected.parentDraftId||(r.state==='superseded')!==successors.length>0||new Set(successors).size!==successors.length||successors.includes(selected.draftId))return fail('document_export_mismatch');
  return {recipientSubject:s.recipientSubject,supersededByDraftIds:successors};
}
/** A failed binding says nothing about who received data: the response is discarded and no file is saved. */
export const exportBindingRecovery={title:'The package could not be matched to this request',detail:'The response did not name the same document, organization, project, model, recipient and revision as this request. No file was saved. Open the document again and retry, or ask the service owner to check the export.'};
/** Plain facts for the download notice, from the checked response only. */
export function exportNotice(d:{id:string},file:{fileDigest:string;recordDigest:string;recipientSubject:string;supersededByDraftIds:string[]}){
  const replaced=file.supersededByDraftIds;
  return [`Downloaded the authorized package of ${d.id} for ${file.recipientSubject}.`,
    replaced.length?`A newer revision is recorded: ${replaced.join(', ')}. The downloaded file says so too. A newer revision may not be reviewed yet; open it before you use this package.`:'No newer revision was recorded at the time of this download.',
    `File SHA-256 ${file.fileDigest}. Saved record SHA-256 ${file.recordDigest}. Distribution to the recipient was not performed.`].join(' ');
}

export async function verifyExport(raw:unknown,document:VerifiedDocument,approvedOnly:boolean,request:{tenantId:string;recipientSubject:string}){
  const parsed=z.object({id:z.uuid(),digest:Digest,status:z.enum(['draft','approved','rejected']),watermark:z.enum(['DRAFT','REVIEWED']),draft:z.unknown(),specific:z.unknown(),period,distribution:z.literal('not_performed')}).safeParse(raw);
  if(!parsed.success)return fail('document_export_mismatch');const e=parsed.data;
  const d=document.data;
  if(e.id!==d.id||e.digest!==d.digest||canonical(e.draft)!==canonical(document.raw.draft)||canonical(e.specific)!==canonical(document.raw.specific)||canonical(e.period)!==canonical(d.context.period)||
    e.watermark!==(e.status==='approved'?'REVIEWED':'DRAFT')||approvedOnly&&e.status!=='approved')return fail('document_export_mismatch');
  const binding=checkExportBinding(raw,{...request,projectId:d.context.projectId,modelId:d.context.modelId,draftId:d.id,parentDraftId:d.parentDraftId});
  // This package is a projection. Its byte hash and the saved record digest
  // are separate identities and are both retained in the download notice.
  const text=JSON.stringify(raw,null,2)+'\n',fileDigest=await bytesDigest(new TextEncoder().encode(text));
  return {...binding,text,fileDigest,recordDigest:d.digest,filename:`gefi-${d.capability}-${d.id}-${d.digest.slice(0,12)}.json`};
}

export function documentRecovery(error:unknown){
  const e=error instanceof DocumentError?error:new DocumentError(503,'document_service_unavailable');
  if(e.status===401)return {title:'Sign in to open this document',detail:'Use your organization’s current browser session, then check access again.'};
  if(e.code==='independent_reviewer_required')return {title:'An independent reviewer is required',detail:'The author cannot review their own revision. No decision was accepted. Ask an authorized independent reviewer to open this exact document.'};
  if(e.status===403)return {title:'Access was refused',detail:'The service did not grant access to this document or recipient scope. Displayed values were cleared. Ask the project owner to check your current grants.'};
  if(e.code==='unresolved_evidence_gaps')return {title:'Evidence is still missing',detail:'Approval was refused. Complete the missing sections and review a new source-bound version.'};
  if(e.code==='contradictory_evidence')return {title:'Two sources disagree',detail:'Approval was refused because two sources give different values for the same figure. Correct the source and generate a new version, or reject this one.'};
  if(e.code==='approved_revision_required')return {title:'This revision needs approval',detail:'An independent reviewer must approve this exact revision before an approved package can be downloaded.'};
  if(e.status===409)return {title:'This document needs a fresh check',detail:'Its sources, policy or review no longer match the requested action. Open the saved version again or generate from newly admitted sources.'};
  if(e.status===502)return {title:'Document identity could not be confirmed',detail:'The received document or export did not match its included sources and selected identity. Nothing was downloaded. Retry or ask the owner to inspect the retained receipt.'};
  if(e.status===400)return {title:'Check this document request',detail:'Use the accepted request fields, a complete saved document identity and an authorized project. The service refused this request.'};
  return {title:'The document service is unavailable',detail:'Current access, source or policy checks could not be completed. Displayed values were cleared. Retry when the service is available.'};
}

export function factValue(f:Pick<DocumentFact,'value'|'unit'|'currency'|'missingReason'>){
  if(f.value===null)return 'Unavailable · '+(f.missingReason??'reason not reported').replaceAll('_',' ');
  const [whole,fraction]=f.value.split('.'),number=whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(fraction===undefined?'':'.'+fraction);
  return number+(f.unit==='percent'?' percent':f.unit==='percentage_point'?' percentage points':f.currency?' '+f.currency:' '+f.unit.replaceAll('_',' '));
}

/** Preserve the producer's financial meaning, not only its decimal bytes. */
export function factLabel(f:Pick<DocumentFact,'id'|'metric'|'qualifiers'>){
  const name=f.metric.replaceAll('_',' '),q=f.qualifiers;
  if(q.includes('delta_percentage_point'))return 'Percentage-point change in '+name;
  if(q.includes('delta_percent'))return 'Relative change in '+name;
  if(q.includes('delta_absolute'))return 'Absolute change in '+name;
  if(q.includes('baseline_level'))return 'Baseline level: '+name;
  if(q.includes('scenario_level'))return 'Scenario level: '+name;
  if(q.includes('threshold'))return 'Threshold: '+name;
  if(q.includes('comparative_prior_period'))return 'Prior-period comparative: '+name;
  if(q.includes('current_period'))return 'Current period: '+name;
  if(q.includes('restated'))return 'Restatement: '+name;
  if(q.includes('stated_in_prior_filing'))return 'Prior-filing stated '+name;
  if(f.id.startsWith('irr-fund-'))return 'Fund '+(q.includes('gross')?'gross':q.includes('net')?'net':'')+' IRR';
  return name;
}

/** Invalidating a selection also invalidates a late mutation/download continuation. */
export class DocumentSelection {
  private sequence=0;
  private active:AbortController|null=null;
  begin(){this.active?.abort();const controller=new AbortController(),sequence=++this.sequence;this.active=controller;return {signal:controller.signal,current:()=>sequence===this.sequence&&!controller.signal.aborted};}
  clear(){++this.sequence;this.active?.abort();this.active=null;}
}

/** Quote only explicit source declarations; never infer data rights or trust from a hash. */
export function sourceScopeDeclarations(d:VerifiedDocument['data']){
  return d.sources.flatMap(s=>{
    const parameters=s.manifest.body.parameters;
    const values=s.payload.limitations.filter(value=>/synthetic|fixture|permitted use|permitted data|data rights/i.test(value));
    if(typeof parameters.runRecordScope==='string')values.push(parameters.runRecordScope);
    if(parameters.publicSynthetic===true&&!values.some(value=>/synthetic/i.test(value)))values.push('This source manifest explicitly declares publicSynthetic: true.');
    return [...new Set(values)].map(value=>({sourceId:s.sourceId,role:typeof parameters.evidenceRole==='string'?parameters.evidenceRole:'source',value}));
  });
}
