import {z} from 'zod';
import {canonical,bytesDigest,digest,immutable} from '@gefi/schemas/domain/common';
const minor=z.string().regex(/^(0|-?[1-9][0-9]{0,18})$/),date=z.iso.date(),hash=z.string().regex(/^[a-f0-9]{64}$/);
const fraction=z.object({numerator:minor,denominator:z.string().regex(/^[1-9][0-9]{0,18}$/)});
const facility=z.object({id:z.string(),commitmentMinor:minor,maturityDate:date,dayCount:z.string(),referenceFloorPpm:z.number().int(),spreadPpm:z.number().int(),undrawnFeePpm:z.number().int(),prepayAllowed:z.boolean(),prepaymentFeePolicy:z.string(),interestCapitalization:z.string(),arrearsPolicy:z.string(),ratePath:z.array(z.object({effectiveDate:date,referenceRatePpm:z.number().int()})).optional()}).passthrough();
const action=z.object({facilityId:z.string(),drawMinor:minor,scheduledPrincipalMinor:minor,fixedFeeMinor:minor});
const input=z.object({currency:z.string(),minorDigits:z.number().int().min(0).max(6),acquisitionDate:date,noiDefinition:z.literal('rent_plus_other_income_minus_property_opex_excludes_debt_capex_income_tax'),facilities:z.array(facility),periods:z.array(z.object({startDate:date,endExclusive:date,debtActions:z.array(action)}).passthrough()).min(1),exitNextYearNoiMinor:minor,exitCapRatePpm:z.number().int(),sellingCostPpm:z.number().int(),exitFixedCostMinor:minor}).passthrough();
const debtRow=z.object({facilityId:z.string(),openingPrincipalMinor:minor,drawMinor:minor,deniedDrawMinor:minor,interestPaidMinor:minor,feesPaidMinor:minor,mandatoryPrincipalPaidMinor:minor,sweepPrincipalPaidMinor:minor,closingPrincipalMinor:minor,unpaidInterestMinor:minor,unpaidFeesMinor:minor,maturityDate:date}).passthrough();
const output=z.object({modelVersion:z.literal('re-underwriting-1.0.0'),currency:z.string(),minorDigits:z.number().int(),computationStatus:z.enum(['funded_scenario','unfunded_scenario']),outstandingDebtAndArrearsBeforeExitMinor:minor,
 periods:z.array(z.object({startDate:date,endExclusive:date,noiMinor:minor,noiUnit:z.literal('currency_per_365_day_year'),debtServiceDueMinor:minor,investorDistributionMinor:minor,closingCashMinor:minor,fundingShortfallMinor:minor,cashOnCash:z.object({status:z.literal('finite'),...fraction.shape}).passthrough(),debt:z.object({drawsMinor:minor,cashPaidMinor:minor,facilities:z.array(debtRow)}).passthrough()}).passthrough()).min(1),
 exit:z.object({exitCapRatePpm:z.number().int(),grossSaleMinor:minor,sellingCostsMinor:minor,netSaleMinor:minor,equityExitAfterPayoffRequirementMinor:minor,exitFundingGapMinor:minor}).passthrough(),investorIrr:z.object({status:z.string()}).passthrough(),propertyCashFlows:z.array(z.object({date,amountMinor:minor})),investorCashFlows:z.array(z.object({date,amountMinor:minor}))}).passthrough();
const schema=z.object({id:z.string(),kind:z.enum(['retained_numerical_reference','new_synthetic_control']),input,plan:z.object({version:z.literal('synthetic-refinance-context-1'),oldFacilityId:z.string(),newFacilityId:z.string(),effectiveDate:date,oldSettlementDate:date,scope:z.literal('synthetic_proposal_not_lender_approval')}),
 source:z.object({path:z.string(),sha256:hash,bytes:z.number().int().positive()}),outcome:z.discriminatedUnion('state',[z.object({state:z.literal('computed'),output}),z.object({state:z.literal('unavailable'),code:z.literal('INPUT_FIELDS')})]),binding:z.object({payloadSha256:hash,contextDigest:hash})});
export type RefinanceSelection={id:string;payloadSha256:string};
/** Public retained-record adapter only. Production owner must supply a currently
 * authorized admitted record and trusted selected identity; no port grants access. */
export async function propertyRefinance(raw:unknown,selection:RefinanceSelection){
 const snapshot=immutable(raw),r=schema.parse(snapshot);
 const {binding,...payload}=snapshot as Record<string,unknown>;
 void binding;
 if(r.id!==selection.id||r.binding.payloadSha256!==selection.payloadSha256||await bytesDigest(new TextEncoder().encode(canonical(payload)))!==selection.payloadSha256)throw new Error('refinance_selected_payload_mismatch');
 if(await digest('configuration',{modelVersion:'re-underwriting-1.0.0',input:r.input,plan:r.plan})!==r.binding.contextDigest)throw new Error('refinance_context_mismatch');
 const ids=r.input.facilities.map(f=>f.id),old=r.input.facilities.find(f=>f.id===r.plan.oldFacilityId),replacement=r.input.facilities.find(f=>f.id===r.plan.newFacilityId);
 if(new Set(ids).size!==ids.length||!old||!replacement||old===replacement)throw new Error('refinance_facility_identity');
 const horizonEnd=r.input.periods.at(-1)!.endExclusive,outside=r.plan.effectiveDate>=horizonEnd;
 const context={modelVersion:'re-underwriting-1.0.0',currency:r.input.currency,minorDigits:r.input.minorDigits,horizonStart:r.input.acquisitionDate,horizonEnd,
 effectiveDate:r.plan.effectiveDate,oldSettlementDate:r.plan.oldSettlementDate,contextDigest:r.binding.contextDigest,sourceSha256:r.source.sha256,payloadSha256:r.binding.payloadSha256,
 exitAssumptions:{nextYearNoiMinor:r.input.exitNextYearNoiMinor,capRatePpm:r.input.exitCapRatePpm,sellingCostPpm:r.input.sellingCostPpm,fixedCostMinor:r.input.exitFixedCostMinor},oldTerms:old,newTerms:replacement};
 if(r.outcome.state==='unavailable')return immutable({record:r,context,status:'unavailable' as const,reason:'Refinance ratePath is missing; INPUT_FIELDS. No earlier computed scenario is substituted.',period:null,oldDebt:null,newDebt:null,exit:null});
 if(!replacement.ratePath?.length)throw new Error('refinance_rate_terms_missing');
 const out=r.outcome.output;
 if(out.currency!==r.input.currency||out.minorDigits!==r.input.minorDigits||out.periods.length!==r.input.periods.length||out.periods.some((p,i)=>p.startDate!==r.input.periods[i].startDate||p.endExclusive!==r.input.periods[i].endExclusive)||out.exit.exitCapRatePpm!==r.input.exitCapRatePpm)throw new Error('refinance_output_context');
 for(const [i,p] of out.periods.entries()){
  if(new Set(p.debt.facilities.map(f=>f.facilityId)).size!==ids.length||p.debt.facilities.length!==ids.length)throw new Error('refinance_output_facilities');
  for(const f of p.debt.facilities){const terms=r.input.facilities.find(t=>t.id===f.facilityId),act=r.input.periods[i].debtActions.find(a=>a.facilityId===f.facilityId);
   if(!terms||!act||f.maturityDate!==terms.maturityDate||BigInt(f.drawMinor)+BigInt(f.deniedDrawMinor)!==BigInt(act.drawMinor))throw new Error('refinance_action_or_terms');}
 }
 const index=outside?out.periods.length-1:r.input.periods.findIndex(p=>p.startDate===r.plan.effectiveDate);
 if(index<0||(!outside&&r.plan.oldSettlementDate!==out.periods[index].endExclusive))throw new Error('refinance_annual_timing_unsupported');
 if(outside&&out.periods.some(p=>p.debt.facilities.some(f=>f.facilityId===replacement.id&&BigInt(f.drawMinor)!==0n)))throw new Error('refinance_future_draw_in_horizon');
 const p=out.periods[index],oldDebt=p.debt.facilities.find(f=>f.facilityId===old.id)!,newDebt=p.debt.facilities.find(f=>f.facilityId===replacement.id)!;
 return immutable({record:r,context,status:outside?'outside_horizon' as const:'modeled_annual_window' as const,
 reason:outside?'Proposed refinance falls after exit; no funding or benefit from it is included in the modeled periods.':'New debt draws at period start; old mandatory service settles at period end. This is not atomic same-day refinancing.',
 period:p,oldDebt,newDebt,exit:out.exit});
}
