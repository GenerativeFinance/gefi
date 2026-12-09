// Presentation of pinned #797 readbacks. Exact admission/serialization stays in its existing owner module.
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {canonical} from '@gefi/schemas/domain/common';
import archive from './allowance-bridge-observed.json' with {type:'json'};
import manifest from './allowance-bridge-manifest.json' with {type:'json'};
const sha=(raw:string)=>createHash('sha256').update(raw).digest('hex');
const money=z.string().regex(/^(0|-?[1-9]\d*)$/).max(24),digest=z.string().regex(/^[a-f0-9]{64}$/),stage=z.number().int().min(1).max(3).nullable();
const blob=z.object({json:z.string(),sha256:digest});
const framework=z.enum(['cecl','ifrs9']);
const prior=z.object({id:z.string(),allowanceMinor:money,stage});
const inputSchema=z.object({framework,currency:z.string().regex(/^[A-Z]{3}$/),minorDigits:z.number().int().min(0).max(6),reportingDate:z.iso.date(),periodsPerYear:z.union([z.literal(1),z.literal(4),z.literal(12)]),policy:z.record(z.string(),z.json()),priorAllowances:z.array(prior),exposures:z.array(z.object({id:z.string(),eadMinor:z.array(money)}).passthrough())}).passthrough();
const outputSchema=z.object({modelVersion:z.literal('ecl-1.0.0'),framework,currency:z.string(),minorDigits:z.number().int(),reportingDate:z.iso.date(),configurationSha256:digest,allowanceMinor:money,bridge:z.object({openingMinor:money,movements:z.record(z.string(),money),closingMinor:money,residualMinor:money}),exposures:z.array(z.object({id:z.string(),stage,measurement:z.enum(['twelve_month','lifetime','lifetime_credit_impaired']),horizonPeriods:z.number().int().min(0),allowanceMinor:money,stageReasons:z.array(z.string()).nullable()})),calibration:z.string(),accountingPolicyCompliance:z.string()});
const recordSchema=z.object({scope:z.literal('public_synthetic_numerical_readback_not_activation'),manifest:z.object({manifestId:digest,body:z.object({parameters:z.object({input:inputSchema}),sourceRevision:z.string(),environmentDigest:digest})}),readback:z.object({resultId:z.string(),runId:z.string(),attemptId:z.string(),manifestId:digest,receiptId:z.string(),artifactSha256:digest,framework,modelVersionId:z.literal('ecl-1_0_0'),output:outputSchema,scope:z.literal('synthetic_numerical_validation_not_policy_approval')})});
const reportSchema=z.object({schema:z.literal('gefi.public.allowance-bridge-view.v1'),scope:z.literal('public_synthetic_retained_readbacks_only'),baselineRevision:z.string(),plan:blob,pins:z.record(z.string(),digest),cases:z.array(z.object({id:z.string(),source:z.string(),record:blob}))});
export type AllowanceQuery={case?:string|string[];compare?:string|string[]};
export function allowanceMoney(n:string,currency:string,digits:number){const amount=BigInt(n),a=amount<0n?-amount:amount,scale=10n**BigInt(digits);return currency+' '+(amount<0n?'−':'')+(a/scale).toLocaleString('en-US')+(digits?'.'+(a%scale).toString().padStart(digits,'0'):'');}
export function movementLabel(key:string){if(key==='new_exposures')return 'New to supplied prior-allowance set';if(key==='remeasurement')return 'Remeasurement of retained exposures';if(key==='derecognised')return 'Removed from supplied current-exposure set';const m=/^transfer_stage_([123])_to_([123])$/.exec(key);return m?'Stage '+m[1]+' → '+m[2]+' · combined allowance change':'Recorded movement · '+key;}
function readRecord(report:z.infer<typeof reportSchema>,id:string){
 const retained=report.cases.find(c=>c.id===id);if(!retained)throw new Error('Selected allowance record is unavailable');
 if(sha(retained.record.json)!==retained.record.sha256)throw new Error('Retained readback bytes differ');
 const record=recordSchema.parse(JSON.parse(retained.record.json)),input=record.manifest.body.parameters.input,output=record.readback.output;
 const exposures=output.exposures.map(e=>{const p=input.priorAllowances.find(p=>p.id===e.id),source=input.exposures.find(x=>x.id===e.id);if(!source)throw new Error('Exposure input unavailable');return {...e,prior:p??null,lifePeriods:source.eadMinor.length,lifeMonths:source.eadMinor.length*12/input.periodsPerYear,defaultWindowMonths:e.stage===3?null:e.horizonPeriods*12/input.periodsPerYear};});
 return {id,retained,record,input,output,exposures,removed:input.priorAllowances.filter(p=>!output.exposures.some(e=>e.id===p.id)),
   comparablePeriod:{status:'unavailable' as const,totalMinor:null,date:null,reason:'No independently dated comparable-period report total or completeness evidence is supplied'},
   netFromSuppliedEntries:(BigInt(output.bridge.closingMinor)-BigInt(output.bridge.openingMinor)).toString()};
}
export type AllowanceView=ReturnType<typeof readRecord>;
export function allowanceCompatibility(a:AllowanceView,b:AllowanceView){
 if(a.id===b.id)return {kind:'same' as const,reasons:['Same retained record selected twice'],differenceMinor:null};
 const reasons:string[]=[];
 if(a.output.framework!==b.output.framework)reasons.push('Different accounting frameworks: CECL and IFRS 9 are not interchangeable');
 if(a.output.currency!==b.output.currency||a.output.minorDigits!==b.output.minorDigits)reasons.push('Different currency or monetary scale');
 if(a.output.reportingDate!==b.output.reportingDate)reasons.push('Different reporting dates');
 if(a.input.periodsPerYear!==b.input.periodsPerYear)reasons.push('Different period frequencies and horizon units');
 const strip=(v:AllowanceView)=>{const rest={...v.input};delete (rest as Record<string,unknown>).policy;return rest;};
 if(canonical(strip(a))!==canonical(strip(b)))reasons.push('Exposure, scenario, prior-entry or other non-policy assumptions differ');
 if(reasons.length)return {kind:'incompatible' as const,reasons,differenceMinor:null};
 return {kind:'policy_contrast' as const,reasons:['Identical non-policy inputs; explicit supplied policy contrast only, not an accounting-policy approval'],differenceMinor:(BigInt(b.output.allowanceMinor)-BigInt(a.output.allowanceMinor)).toString()};
}
export function decodeAllowanceBridge(raw:unknown,query:AllowanceQuery={}){
 if(Object.values(query).some(Array.isArray))throw new Error('Ambiguous allowance selection');
 if(sha(JSON.stringify(raw))!==manifest.reportJsonSha256)throw new Error('Allowance presentation archive identity mismatch');
 const report=reportSchema.parse(raw),selected=readRecord(report,z.string().parse(query.case??'reference-ifrs9-stages-bridge'));
 const other=query.compare?readRecord(report,z.string().parse(query.compare)):null;
 return {report,selected,other,compatibility:other?allowanceCompatibility(selected,other):null,manifest};
}
export function readAllowanceBridge(query:AllowanceQuery){try{return {kind:'ready' as const,value:decodeAllowanceBridge(archive,query)};}catch(e){return {kind:'unavailable' as const,message:e instanceof Error?e.message:'Allowance bridge unavailable'};}}
