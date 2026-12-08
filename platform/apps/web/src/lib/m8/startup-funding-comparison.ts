// Recorded GF-M31 comparison only; no startup/runway producer or alert mapping changes.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import artifact from './startup-funding-observed.json' with { type:'json' };
import identity from './startup-funding-manifest.json' with { type:'json' };
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const money=z.string().regex(/^-?(0|[1-9]\d*)$/).refine(x=>BigInt(x)>=-9223372036854775808n&&BigInt(x)<=9223372036854775807n);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>{const d=new Date(x+'T00:00:00Z');return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===x;});
const blob=z.object({json:z.string(),sha256:digest});
const funding=z.object({id:z.string(),date,amountMinor:money,currency:z.literal('USD'),status:z.enum(['committed_fixture_assumption','uncommitted'])});
const policy=z.object({id:z.enum(['committed-only','pending-closes']),revision:z.string(),includeUncommitted:z.boolean()});
const planSchema=z.object({currency:z.literal('USD'),minorDigits:z.literal(2),startDate:date,endExclusive:date,sourceObservedOn:date,openingCashMinor:money,thresholdMinor:money,fundraising:z.array(funding),assumptions:z.array(policy).length(2),scenarios:z.array(z.object({id:z.string(),monthlyExpenseMinor:money})).length(2)}).passthrough();
const inputSchema=z.object({currency:z.literal('USD'),minorDigits:z.literal(2),startDate:date,sourceObservedOn:date,openingCashMinor:money,thresholdMinor:money,scenarioId:z.string(),funding:z.array(z.object({id:z.string(),date,amountMinor:money})),periods:z.array(z.object({operatingExpenseMinor:money}).passthrough()).length(3)}).passthrough();
const point=z.object({date,kind:z.enum(['opening','posting']),closingMinor:money}).passthrough();
const crossing=z.object({status:z.enum(['observed','not_reached']),date:date.nullable(),pointIndex:z.number().int().nonnegative().nullable()});
const outSchema=z.object({model:z.literal('GF-M31'),modelVersion:z.literal('startup-1.0.0'),experimentStatus:z.literal('not_run'),scenarioId:z.string(),currency:z.literal('USD'),minorDigits:z.literal(2),additionalFundingToThresholdMinor:money,projection:z.object({startDate:date,endExclusive:date,points:z.array(point).min(1),thresholdCrossing:crossing,zeroCashCrossing:crossing}).passthrough(),dataFreshness:z.object({sourceObservedOn:date,status:z.literal('fresh')}).passthrough(),forecastError:z.object({status:z.literal('unavailable'),reason:z.literal('no_actual_observations')})}).passthrough();
const reportSchema=z.object({schema:z.literal('gefi.public.startup-funding-comparison.v1'),scope:z.literal('public_synthetic_cash_planning_not_authorized_run'),spec:blob,modelSourceRevision:z.string(),originalStudySha256:digest,startupDeclarationSha256:digest,pairs:z.array(z.object({id:z.string(),revision:z.string(),fundingTreatment:z.array(funding.extend({included:z.boolean(),treatment:z.string()})),cases:z.array(z.object({id:z.string(),input:blob,output:blob})).length(2)})).length(2)}).passthrough();
function parseBlob(b:z.infer<typeof blob>){if(sha(b.json)!==b.sha256)throw new Error('Recorded artifact bytes mismatch');return JSON.parse(b.json);}
function same(a:unknown,b:unknown,message:string){if(!isDeepStrictEqual(a,b))throw new Error(message);}
export const fundingChoices=[{id:'committed-only',label:'Committed fixture funds only'},{id:'pending-closes',label:'Conditional · uncommitted round closes'}];

export function decodeFundingComparison(raw:unknown,selected:string){
 const report=reportSchema.parse(raw);
 if(report.spec.sha256!==identity.planSha256||report.originalStudySha256!==identity.originalStudySha256)throw new Error('Recorded source identity mismatch');
 const spec=planSchema.parse(parseBlob(report.spec));
 if(spec.sourceObservedOn>spec.startDate)throw new Error('Source observation is after forecast origin');
 const declared=spec.assumptions.find(x=>x.id===selected),pair=report.pairs.find(x=>x.id===selected);
 if(!declared||!pair||pair.revision!==declared.revision||new Set(report.pairs.map(x=>x.id)).size!==2)throw new Error('Fundraising assumption unavailable');
 const treatments=spec.fundraising.map(f=>{
  if(f.date<spec.startDate)throw new Error('Funding date before modeled horizon');
  const outside=f.date>=spec.endExclusive,included=!outside&&(f.status==='committed_fixture_assumption'||declared.includeUncommitted);
  return {...f,included,treatment:outside?'outside_modeled_horizon':included?f.status==='uncommitted'?'conditional_uncommitted_close':'committed_fixture_assumption':'uncommitted_excluded'};
 });
 same(pair.fundingTreatment,treatments,'Funding status/date treatment differs from declared assumption');
 const expectedFunding=treatments.filter(x=>x.included).map(({id,date,amountMinor})=>({id,date,amountMinor}));
 const cases=pair.cases.map((c,i)=>{
  const terms=spec.scenarios[i];if(c.id!==terms.id)throw new Error('Operating scenario identity mismatch');
  const input=inputSchema.parse(parseBlob(c.input)),output=outSchema.parse(parseBlob(c.output));
  same(input.funding,expectedFunding,'Pending or outside-horizon funds counted incorrectly');
  if(input.scenarioId!==c.id||output.scenarioId!==c.id||input.startDate!==spec.startDate||input.sourceObservedOn!==spec.sourceObservedOn||output.dataFreshness.sourceObservedOn!==input.sourceObservedOn||input.openingCashMinor!==spec.openingCashMinor||input.thresholdMinor!==spec.thresholdMinor||input.periods.some(x=>x.operatingExpenseMinor!==terms.monthlyExpenseMinor))throw new Error('Scenario/source assumption mismatch');
  if(output.projection.startDate!==spec.startDate||output.projection.endExclusive!==spec.endExclusive)throw new Error('Projection horizon mismatch');
  const points=output.projection.points;
  if(points[0].kind!=='opening'||points[0].date!==spec.startDate||points[0].closingMinor!==input.openingCashMinor||points.some((p,j)=>p.date<spec.startDate||p.date>=spec.endExclusive||(j>0&&p.date<points[j-1].date)))throw new Error('Invalid dated cash points');
  const minimum=points.reduce((a,b)=>BigInt(b.closingMinor)<BigInt(a.closingMinor)?b:a);
  const firstBuffer=points.find(p=>BigInt(p.closingMinor)<BigInt(spec.thresholdMinor));
  const firstDeficit=points.find(p=>BigInt(p.closingMinor)<0n);
  const firstZero=points.findIndex(p=>BigInt(p.closingMinor)<=0n);
  same(output.projection.thresholdCrossing,firstBuffer?{status:'observed',date:firstBuffer.date,pointIndex:points.indexOf(firstBuffer)}:{status:'not_reached',date:null,pointIndex:null},'Buffer crossing disagrees with retained cash');
  same(output.projection.zeroCashCrossing,firstZero>=0?{status:'observed',date:points[firstZero].date,pointIndex:firstZero}:{status:'not_reached',date:null,pointIndex:null},'Zero crossing disagrees with retained cash');
  const fundingNeed=BigInt(spec.thresholdMinor)-BigInt(minimum.closingMinor);
  if(output.additionalFundingToThresholdMinor!==(fundingNeed>0n?fundingNeed:0n).toString())throw new Error('Funding-to-buffer disagrees with minimum');
  return {id:c.id,input,output,inputSha256:c.input.sha256,outputSha256:c.output.sha256,minimumMinor:minimum.closingMinor,minimumDate:minimum.date,firstBufferDate:firstBuffer?.date??null,firstDeficitDate:firstDeficit?.date??null};
 });
 const a=structuredClone(cases[0].input),b=cases[1].input;a.scenarioId=b.scenarioId;a.periods=structuredClone(b.periods);same(a,b,'Scenarios change more than declared operating expenses');
 return {spec,report,id:pair.id,revision:pair.revision,treatments,cases};
}
export function readFundingComparison(id:string|string[]|undefined){try{if(Array.isArray(id))throw new Error('Ambiguous fundraising assumption');return {kind:'ready' as const,value:decodeFundingComparison(artifact,id??'committed-only')};}catch(e){return {kind:'unavailable' as const,message:e instanceof Error?e.message:'Comparison unavailable'};}}
