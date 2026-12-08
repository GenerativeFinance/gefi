// Public fixture reader only. Project results require their own authorized receipt.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import observed from './recap-dated-observed.json' with { type: 'json' };
import manifest from './recap-dated-manifest.json' with { type: 'json' };
const sha = (raw: string) => createHash('sha256').update(raw).digest('hex');
const money = z.string().regex(/^-?(0|[1-9]\d*)$/).refine(x => BigInt(x) >= -9223372036854775808n && BigInt(x) <= 9223372036854775807n);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x => {const d=new Date(x+'T00:00:00Z');return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10)===x;});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const blob = z.object({json:z.string(),sha256:digest});
const ratio = z.object({numerator:money,denominator:z.string().regex(/^[1-9]\d*$/)});
const facility = z.object({id:z.string(),openingPrincipalMinor:money,maturityDate:date,drawPolicy:z.string()}).passthrough();
const sourceSchema = z.object({currency:z.literal('USD'),minorDigits:z.literal(2),closingDate:date,openingCashMinor:money,covenantEbitdaMinor:money,maxNetLeveragePpm:money,oldFacilities:z.array(z.object({id:z.string(),principalMinor:money})),proposedDebt:z.object({reserveCashMinor:money,facilities:z.array(facility),periods:z.array(z.object({startDate:date,endExclusive:date}))})});
const period = z.object({startDate:date,endExclusive:date,closingCashMinor:money,fundingShortfallMinor:money,facilities:z.array(z.object({facilityId:z.string(),maturityDate:date,closingPrincipalMinor:money,mandatoryPrincipalPaidMinor:money,sweepPrincipalPaidMinor:money}))});
const outcomeSchema = z.object({model:z.literal('GF-M27'),modelVersion:z.literal('recapitalization-1.1.0'),currency:z.literal('USD'),minorDigits:z.literal(2),computationStatus:z.enum(['computed','blocked_debt_funding','blocked_insufficient_refinancing']),sourcesMinor:money,payoffMinor:money,transactionFeesMinor:money,distributionMinor:money,retainedCashMinor:money,fundingGapMinor:money,closingResidualMinor:money,oldPrincipalMinor:money,newPrincipalMinor:money,netLeverage:ratio.nullable(),netLeverageStatus:z.enum(['defined','undefined_nonpositive_ebitda']),suppliedCovenantHeadroom:ratio.nullable(),debtSchedule:z.object({periods:z.array(period)}).nullable()});
const reportSchema = z.object({schema:z.literal('gefi.public.recap-dated-comparison.v1'),scope:z.literal('public_synthetic_reference_only'),sourceRevision:z.string().regex(/^[a-f0-9]{40}$/),protocol:blob,ownerReceiptSha256:digest,historicalStudySha256:digest,sourceSha256:z.record(z.string(),digest),cases:z.array(z.object({id:z.string(),input:blob,output:blob}))});
const planSchema=z.object({informationCutoff:date,beforeTerms:z.array(z.object({facilityId:z.string(),maturityDate:date.nullable(),source:z.string()})),unresolvedTerms:z.array(z.string()),cases:z.array(z.object({id:z.string(),label:z.string()}))});
function unpack(b:z.infer<typeof blob>):unknown {if(sha(b.json)!==b.sha256)throw new Error('Retained bytes do not match their identity');return JSON.parse(b.json);}
export function formatMinor(value:string) {const n=BigInt(value),a=n<0n?-n:n;return 'USD '+(n<0n?'−':'')+(a/100n).toLocaleString('en-US')+'.'+(a%100n).toString().padStart(2,'0');}
export function formatRatio(value:z.infer<typeof ratio>|null) {return value ? value.numerator+'/'+value.denominator+' × (exact)' : 'Unavailable · nonpositive EBITDA';}
function fraction(n:bigint,d:bigint){function gcd(a:bigint,b:bigint):bigint{return b===0n?(a<0n?-a:a):gcd(b,a%b);}const g=gcd(n,d);return {numerator:(n/g).toString(),denominator:(d/g).toString()};}
export function decodeRecapDated(raw:unknown,selected:string|string[]|undefined) {
 if(Array.isArray(selected))throw new Error('Ambiguous scenario selection');
 if(sha(JSON.stringify(raw))!==manifest.reportJsonSha256)throw new Error('Comparison artifact identity mismatch');
 const report=reportSchema.parse(raw),plan=planSchema.parse(unpack(report.protocol));
 const id=selected??'recorded-base',record=report.cases.find(x=>x.id===id),spec=plan.cases.find(x=>x.id===id);
 if(!record||!spec)throw new Error('Selected scenario is not retained');
 const input=sourceSchema.parse(unpack(record.input)),output=outcomeSchema.parse(unpack(record.output));
 const d=input.proposedDebt,end=output.debtSchedule?.periods.at(-1),startDate=d.periods[0].startDate,endDate=d.periods.at(-1)!.endExclusive;
 if(input.closingDate!==startDate||output.closingResidualMinor!=='0')throw new Error('Closing context or funding reconciliation mismatch');
 const ebitda=BigInt(input.covenantEbitdaMinor),old=BigInt(output.oldPrincipalMinor),beforeNet=old-BigInt(input.openingCashMinor);
 const beforeLeverage=ebitda>0n?fraction(beforeNet,ebitda):null;
 const beforeHeadroom=ebitda>0n?fraction(BigInt(input.maxNetLeveragePpm)*ebitda-beforeNet*1000000n,ebitda*1000000n):null;
 const afterCash=BigInt(output.retainedCashMinor),reserve=BigInt(d.reserveCashMinor);
 const maturities=[...input.oldFacilities.map(f=>({phase:'Before · immediately before closing',id:f.id,principal:f.principalMinor,date:plan.beforeTerms.find(t=>t.facilityId===f.id)?.maturityDate??null,remaining:null,source:'protocol.beforeTerms · supplied synthetic review metadata'})),...d.facilities.map(f=>({phase:'After · at closing',id:f.id,principal:f.openingPrincipalMinor,date:f.maturityDate,remaining:end?.facilities.find(r=>r.facilityId===f.id)?.closingPrincipalMinor??null,source:'input.proposedDebt.facilities · producer terms'}))];
 return {report,plan,record,input,output,id,label:spec.label,startDate,endDate,end,beforeLeverage,beforeHeadroom,
  beforeCashAboveReserve:null, // old reserve requirement absent; do not assume zero
  afterCashAboveReserve:(afterCash>reserve?afterCash-reserve:0n).toString(),maturities,manifest};
}
export function readRecapDated(id:string|string[]|undefined){try{return {kind:'ready' as const,value:decodeRecapDated(observed,id)};}catch(e){return {kind:'unavailable' as const,message:e instanceof Error?e.message:'Retained comparison unavailable'};}}
