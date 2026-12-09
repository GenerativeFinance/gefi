// Read-only public debt-1.0.0 presentation. No financial producer or activation authority.
import {createHash} from 'node:crypto';
import {z} from 'zod';
import observed from './debt-maturity-observed.json' with {type:'json'};
import manifest from './debt-maturity-manifest.json' with {type:'json'};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const amount=z.string().regex(/^-?(0|[1-9]\d*)$/).refine(x=>BigInt(x)>=-9223372036854775808n&&BigInt(x)<=9223372036854775807n);
const principal=amount.refine(x=>BigInt(x)>=0n);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>{const d=new Date(x+'T00:00:00Z');return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===x;});
const blob=z.object({json:z.string(),sha256:digest});
const terms=z.object({id:z.string(),kind:z.string(),openingPrincipalMinor:principal,commitmentMinor:principal,maturityDate:date});
const inputSchema=z.object({currency:z.literal('USD'),minorDigits:z.literal(2),facilities:z.array(terms).min(1),periods:z.array(z.object({startDate:date,endExclusive:date})).min(1)});
const facility=z.object({facilityId:z.string(),maturityDate:date,closingPrincipalMinor:principal,mandatoryPrincipalDueMinor:principal,mandatoryPrincipalPaidMinor:principal,sweepPrincipalPaidMinor:principal,unpaidInterestMinor:amount,unpaidFeesMinor:principal,undrawnCapacityMinor:principal});
const period=z.object({startDate:date,endExclusive:date,facilities:z.array(facility),remainingMaturityConcentrationMinor:z.record(z.string(),principal),fundingShortfallMinor:principal,unpaidMandatoryMinor:principal});
const outputSchema=z.object({model:z.literal('GF-M48'),modelVersion:z.literal('debt-1.0.0'),currency:z.literal('USD'),minorDigits:z.literal(2),computationStatus:z.enum(['computed','blocked']),fundingStatus:z.enum(['covered','shortfall']),covenantStatus:z.literal('not_evaluated_definitions_required'),periods:z.array(period).min(1)});
const reportSchema=z.object({schema:z.literal('gefi.public.debt-maturity-view.v1'),scope:z.literal('public_synthetic_reference_only'),sourceRevision:z.string().regex(/^[a-f0-9]{40}$/),plan:blob,sources:z.record(z.string(),digest),debtProducerSha256:digest,cases:z.array(z.object({id:z.string(),source:z.string(),sourceRevision:z.string(),input:blob,output:blob})),admittedExperiment:z.object({path:z.string(),sha256:digest,meaning:z.literal('registered_catalogue_experiment_result_not_project_authorization'),modelVersionId:z.literal('debt-1_0_0'),status:z.literal('passed'),manifestId:digest,receiptId:z.string(),reportSha256:digest,sourceRevision:z.string()})});
const planSchema=z.object({cases:z.array(z.object({id:z.string(),label:z.string()})),limitations:z.string()});
function unpack(b:z.infer<typeof blob>):unknown{if(sha(b.json)!==b.sha256)throw new Error('Recorded bytes do not match their digest');return JSON.parse(b.json);}
export type MaturityQuery={case?:string|string[];snapshot?:string|string[];end?:string|string[]};
export function percent(n:bigint,total:bigint){
 if(total===0n)return null;
 const scaled=n*10000n,q=scaled/total,r=scaled%total,bps=q+(r*2n>total||r*2n===total&&q%2n===1n?1n:0n);
 return {text:(bps/100n)+'.'+(bps%100n).toString().padStart(2,'0')+'%',numerator:n.toString(),denominator:total.toString(),bar:Number(bps)/100};
}
export function debtMoney(value:string){const n=BigInt(value),a=n<0n?-n:n;return 'USD '+(n<0n?'−':'')+(a/100n).toLocaleString('en-US')+'.'+(a%100n).toString().padStart(2,'0');}
export function decodeDebtMaturity(raw:unknown,query:MaturityQuery={}){
 for(const value of Object.values(query))if(Array.isArray(value))throw new Error('Ambiguous maturity-view selection');
 if(sha(JSON.stringify(raw))!==manifest.reportJsonSha256)throw new Error('Debt reference artifact identity mismatch');
 const report=reportSchema.parse(raw),plan=planSchema.parse(unpack(report.plan)),id=z.string().parse(query.case??'reference-two-facility-waterfall');
 const record=report.cases.find(c=>c.id===id),spec=plan.cases.find(c=>c.id===id);if(!record||!spec)throw new Error('Unknown retained debt case');
 const input=inputSchema.parse(unpack(record.input)),output=outputSchema.parse(unpack(record.output));
 const options=[{id:'opening',date:input.periods[0].startDate,label:'Opening · before draws and service'},...output.periods.map((p,index)=>({id:'period-'+index,date:p.endExclusive,label:'After modeled payments · '+p.endExclusive}))];
 const key=z.string().parse(query.snapshot??'period-0'),selected=options.find(x=>x.id===key);if(!selected)throw new Error('Observation date is not recorded');
 const selectedPeriod=key==='opening'?null:output.periods[Number(key.slice(7))];
 const windowEnd=date.parse(query.end??'2028-01-01');if(windowEnd<selected.date)throw new Error('Maturity window ends before the observation');
 if(new Set(input.facilities.map(f=>f.id)).size!==input.facilities.length)throw new Error('Duplicate facility identity');
 for(const [index,p] of output.periods.entries()){
  const source=input.periods[index];if(!source||source.startDate!==p.startDate||source.endExclusive!==p.endExclusive)throw new Error('Dated output does not match input schedule');
  if(p.facilities.length!==input.facilities.length||new Set(p.facilities.map(f=>f.facilityId)).size!==p.facilities.length)throw new Error('Incomplete or repeated output facility');
  const buckets:Record<string,string>={};
  for(const row of p.facilities){const t=input.facilities.find(f=>f.id===row.facilityId);if(!t||t.maturityDate!==row.maturityDate)throw new Error('Facility maturity differs from retained terms');buckets[row.maturityDate]=(BigInt(buckets[row.maturityDate]??'0')+BigInt(row.closingPrincipalMinor)).toString();}
  if(JSON.stringify(Object.entries(buckets).sort())!==JSON.stringify(Object.entries(p.remainingMaturityConcentrationMinor).sort()))throw new Error('Recorded maturity buckets disagree with facility balances');
 }
 const rows=input.facilities.map(f=>{const actual=selectedPeriod?.facilities.find(row=>row.facilityId===f.id);return {id:f.id,kind:f.kind,maturity:f.maturityDate,principal:key==='opening'?f.openingPrincipalMinor:actual!.closingPrincipalMinor};}).sort((a,b)=>a.maturity.localeCompare(b.maturity)||a.id.localeCompare(b.id));
 const total=rows.reduce((sum,r)=>sum+BigInt(r.principal),0n),grouped=new Map<string,bigint>();
 for(const r of rows)grouped.set(r.maturity,(grouped.get(r.maturity)??0n)+BigInt(r.principal));
 const buckets=[...grouped].map(([maturity,balance])=>({maturity,principal:balance.toString(),share:percent(balance,total),classification:balance===0n?'no_remaining_principal':maturity<=selected.date?'due_or_overdue':maturity<=windowEnd?'within_window':'beyond_window'}));
 const sum=(kind:string)=>buckets.filter(b=>b.classification===kind).reduce((s,b)=>s+BigInt(b.principal),0n).toString();
 const largest=total===0n?null:[...buckets].sort((a,b)=>BigInt(a.principal)===BigInt(b.principal)?a.maturity.localeCompare(b.maturity):BigInt(a.principal)>BigInt(b.principal)?-1:1)[0];
 return {report,plan,record,id,label:spec.label,input,output,options,selected,selectedPeriod,windowEnd,rows,buckets,total:total.toString(),largest,inside:sum('within_window'),outside:sum('beyond_window'),overdue:sum('due_or_overdue'),payments:output.periods.flatMap(p=>p.facilities.map(f=>({date:p.endExclusive,...f}))),manifest};
}
export function readDebtMaturity(query:MaturityQuery){try{return {kind:'ready' as const,value:decodeDebtMaturity(observed,query)};}catch(e){return {kind:'unavailable' as const,message:e instanceof Error?e.message:'Debt maturity view unavailable'};}}
