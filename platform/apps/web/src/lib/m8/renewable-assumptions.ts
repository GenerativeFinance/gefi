import { z } from 'zod';
import { exactQuantity, type RenewableRecord } from './renewable-result';
const ppm=z.number().int().min(0).max(1_000_000);
const interval=z.object({outageHours:z.number().int().nonnegative(),capacityFactorPpm:ppm,curtailmentPpm:ppm}).passthrough();
const physical=z.object({capacityMilliMw:z.number().int().min(1).max(1_000_000_000),commercialOperationDate:z.iso.date(),annualDegradationPpm:ppm,resourcePolicy:z.literal('supplied_capacity_factor_scenario_no_exceedance_probability'),intervals:z.array(interval).min(1),project:z.object({periods:z.array(z.object({startDate:z.iso.date(),endExclusive:z.iso.date()}).passthrough()).min(1)}).passthrough()}).passthrough();
const metadata=z.object({activeHours:z.number().int().nonnegative(),outageHours:z.number().int().nonnegative(),completedDegradationYears:z.number().int().min(0).max(100),retainedCapacityFraction:z.object({numerator:z.string(),denominator:z.string()})}).passthrough();
export const assumptionDraftChoices=[{id:'recorded',label:'Retained assumptions only'},{id:'capacity-x2',label:'Review draft · double capacity'},{id:'missing-outage',label:'Review draft · outage input unavailable'}] as const;
export type AssumptionDraft=typeof assumptionDraftChoices[number]['id'];
const percent=(n:number)=>exactQuantity({numerator:String(n),denominator:'10000'})+'%';
const mw=(n:number)=>exactQuantity({numerator:String(n),denominator:'1000'})+' MW';

export function retainedRenewableAssumptions(record:RenewableRecord){
 const binding={caseId:record.id,version:record.version,sourceSha256:record.source.sha256,sourceRevision:record.source.revision,executionRevision:record.executionSourceRevision};
 if(record.version==='renewable-ppa-project-1.0.0')return {kind:'unavailable' as const,binding,reason:'Supplied PPA settlement blocks only · physical capacity, outage, degradation and curtailment inputs are not reported by this version.'};
 const parsed=physical.safeParse(record.input);
 if(!parsed.success) return {kind:'unavailable' as const,binding,reason:'Retained operational input unavailable or invalid; no physical assumption completeness is established.',missingPaths:parsed.error.issues.map(x=>'/input/'+x.path.join('/'))};
 const input=parsed.data;
 if(record.output.modelVersion!=='renewable-1.1.0'||input.intervals.length!==input.project.periods.length||record.output.generation.length!==input.intervals.length)throw new Error('Physical assumption period identity differs');
 const rows=input.project.periods.map((p,i)=>{
  const g=metadata.parse(record.output.modelVersion==='renewable-1.1.0'?record.output.generation[i]:undefined),x=input.intervals[i];
  if(g.outageHours!==x.outageHours)throw new Error('Retained outage input does not match output');
  const durationDays=(Date.parse(p.endExclusive+'T00:00:00Z')-Date.parse(p.startDate+'T00:00:00Z'))/86_400_000;
  return {startDate:p.startDate,endExclusive:p.endExclusive,durationDays,capacityFactorPpm:x.capacityFactorPpm,capacityFactor:percent(x.capacityFactorPpm),outageHours:x.outageHours,curtailmentPpm:x.curtailmentPpm,curtailment:percent(x.curtailmentPpm),activeHours:g.activeHours,completedYears:g.completedDegradationYears,retainedFraction:exactQuantity(g.retainedCapacityFraction),outagePointer:`/input/intervals/${i}/outageHours`,capacityFactorPointer:`/input/intervals/${i}/capacityFactorPpm`,curtailmentPointer:`/input/intervals/${i}/curtailmentPpm`,metadataPointer:`/output/generation/${i}`};
 });
 return {kind:'physical' as const,binding,capacityMilliMw:input.capacityMilliMw,capacityMw:mw(input.capacityMilliMw),capacityPointer:'/input/capacityMilliMw',cod:input.commercialOperationDate,codPointer:'/input/commercialOperationDate',annualDegradationPpm:input.annualDegradationPpm,annualDegradation:percent(input.annualDegradationPpm),degradationPointer:'/input/annualDegradationPpm',resourcePolicy:input.resourcePolicy,rows};
}

export function renewableAssumptionDraft(record:RenewableRecord,variant:AssumptionDraft){
 const retained=retainedRenewableAssumptions(record);
 if(retained.kind==='unavailable')return {kind:'unavailable' as const,retained,reason:retained.reason};
 const candidate:Record<string,unknown>=structuredClone(record.input);
 const index=retained.rows.findIndex(p=>p.activeHours>0),activeIndex=index<0?0:index;
 const changed:{pointer:string;before:string;after:string;unavailable:boolean}[]=[];
 if(variant==='capacity-x2'){
  const next=retained.capacityMilliMw*2;
  if(next>1_000_000_000)return {kind:'unavailable' as const,retained,reason:'Review capacity exceeds supported input bound'};
  candidate.capacityMilliMw=next;changed.push({pointer:retained.capacityPointer,before:retained.capacityMw,after:mw(next),unavailable:false});
 }else if(variant==='missing-outage'){
  const rows=candidate.intervals as Record<string,unknown>[];delete rows[activeIndex].outageHours;
  changed.push({pointer:retained.rows[activeIndex].outagePointer,before:`${retained.rows[activeIndex].outageHours} hours`,after:'Unavailable · not supplied',unavailable:true});
 }else if(variant!=='recorded')throw new Error('Unknown operational review draft');
 const check=physical.safeParse(candidate);
 return {kind:'review' as const,variant,retained,candidate,changed,activeIndex,revision:variant==='recorded'?'retained-input':`public-review-${variant}-v1`,status:!check.success?'blocked_missing_operational_input' as const:variant==='recorded'?'retained_input_unchanged' as const:'different_capacity_requires_new_authorized_run' as const,execution:'not_requested_by_this_view' as const,resultBinding:variant==='recorded'?'retained_result_matches_this_input' as const:'retained_result_does_not_apply_to_candidate' as const};
}
