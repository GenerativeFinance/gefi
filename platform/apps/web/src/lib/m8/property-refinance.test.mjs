import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canonical,bytesDigest,digest} from '@gefi/schemas/domain/common';
import {propertyRefinance} from './property-refinance.ts';
const root=new URL('../../../../../',import.meta.url),data=JSON.parse(readFileSync(new URL('apps/web/src/lib/m8/property-refinance.json',root)));
const get=id=>structuredClone(data.cases.find(c=>c.id===id));
const select=r=>({id:r.id,payloadSha256:r.binding.payloadSha256});
async function rebind(r){const {binding,...payload}=r;void binding;r.binding={payloadSha256:await bytesDigest(new TextEncoder().encode(canonical(payload))),contextDigest:await digest('configuration',{modelVersion:data.modelVersion,input:r.input,plan:r.plan})};return r;}
test('every displayed input/output/plan exactly matches the pinned original or retained control archive',async()=>{
 const bytes=readFileSync(new URL(data.archive.path,root));assert.equal(await bytesDigest(bytes),data.archive.sha256);const archived=JSON.parse(bytes);
 for(const r of data.cases){const {binding,...payload}=r;assert.deepEqual(payload,archived.cases.find(x=>x.id===r.id));const original=readFileSync(new URL(r.source.path,root));assert.equal(await bytesDigest(original),r.source.sha256);assert.equal(binding.payloadSha256,await bytesDigest(new TextEncoder().encode(canonical(payload))));}
});
test('retained refinance binds original600/new600, start/end dates, full terms and exit assumptions',async()=>{
 const r=get('retained-refinance'),v=await propertyRefinance(r,select(r));assert.equal(v.status,'modeled_annual_window');assert.equal(v.context.effectiveDate,'2027-01-01');assert.equal(v.context.oldSettlementDate,'2028-01-01');assert.equal(v.oldDebt.openingPrincipalMinor,'600');assert.equal(v.oldDebt.mandatoryPrincipalPaidMinor,'600');assert.equal(v.newDebt.drawMinor,'600');assert.equal(v.context.newTerms.ratePath[0].referenceRatePpm,0);assert.equal(v.context.newTerms.maturityDate,'2030-01-01');assert.equal(v.exit.equityExitAfterPayoffRequirementMinor,'400');assert.equal(Object.isFrozen(v.context.newTerms),true);
});
test('debt proceeds and distributions stay separate from NOI and the negative operating cash-on-cash ratio',async()=>{
 const r=get('retained-refinance'),v=await propertyRefinance(r,select(r));assert.equal(v.period.noiMinor,'100');assert.equal(v.period.debt.drawsMinor,'600');assert.equal(v.period.debt.cashPaidMinor,'660');assert.equal(v.period.investorDistributionMinor,'40');assert.equal(v.period.cashOnCash.numerator,'-7');assert.equal(v.period.cashOnCash.denominator,'5');assert.deepEqual(v.record.outcome.output.propertyCashFlows.map(x=>x.amountMinor),['-1000','100','1100']);
});
test('missing refinance rate is an unavailable refusal, not zero-rate success or a reused output',async()=>{
 const r=get('missing-refinance-rate'),v=await propertyRefinance(r,select(r));assert.equal(v.status,'unavailable');assert.equal(v.context.newTerms.ratePath,undefined);assert.equal(v.period,null);assert.equal(v.exit,null);assert.equal(v.record.outcome.code,'INPUT_FIELDS');
});
test('after-horizon proposal supplies no draw, retains560 missed service and withholds investor IRR',async()=>{
 const r=get('after-horizon-refinance'),v=await propertyRefinance(r,select(r));assert.equal(v.status,'outside_horizon');assert.equal(v.context.effectiveDate,'2028-02-01');assert.equal(v.context.horizonEnd,'2028-01-01');assert.equal(v.newDebt.drawMinor,'0');assert.equal(v.period.noiMinor,'100');assert.equal(v.period.fundingShortfallMinor,'560');assert.equal(v.exit.equityExitAfterPayoffRequirementMinor,'440');assert.equal(v.record.outcome.output.investorIrr.status,'unavailable');
});
test('case/source/context/output substitutions reject against the selected retained payload',async()=>{
 const original=get('retained-refinance');for(const mutate of [r=>r.id='other',r=>r.source.sha256='0'.repeat(64),r=>r.input.facilities[1].commitmentMinor='800',r=>r.plan.effectiveDate='2028-02-01',r=>r.input.exitCapRatePpm=80000,r=>r.outcome.output.periods[1].noiMinor='700']){const r=structuredClone(original);mutate(r);await assert.rejects(propertyRefinance(r,select(original)),/selected_payload/);}
 await assert.rejects(propertyRefinance(original,{id:'other',payloadSha256:original.binding.payloadSha256}),/selected_payload/);
});
test('a changed context digest cannot relabel an otherwise identical receipt',async()=>{
 const r=get('retained-refinance');r.binding.contextDigest='0'.repeat(64);await assert.rejects(propertyRefinance(r,select(r)),/context_mismatch/);
});
test('freshly rebound wrong units, maturity and annual timing still fail the model-local boundary',async()=>{
 for(const mutate of [r=>r.outcome.output.currency='EUR',r=>r.outcome.output.periods[1].debt.facilities[1].maturityDate='2031-01-01',r=>r.plan.effectiveDate='2027-03-01']){const r=get('retained-refinance');mutate(r);await rebind(r);await assert.rejects(propertyRefinance(r,select(r)));}
});
test('a fresh future annotation cannot carry the old in-horizon600 draw into a successful late case',async()=>{
 const r=get('retained-refinance');r.plan.effectiveDate='2028-02-01';r.plan.oldSettlementDate='2028-02-01';await rebind(r);await assert.rejects(propertyRefinance(r,select(r)),/future_draw_in_horizon/);
});
test('independent readbacks leave both original and late records unchanged',async()=>{
 const old=get('retained-refinance'),before=structuredClone(old),late=get('after-horizon-refinance');const first=await propertyRefinance(old,select(old));await propertyRefinance(late,select(late));const reopened=await propertyRefinance(old,select(old));assert.deepEqual(first,reopened);assert.deepEqual(old,before);
});
