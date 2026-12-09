import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {renewableManifest,decodeRenewableRecord,renewablePresentation} from './renewable-result.ts';
import {retainedRenewableAssumptions,renewableAssumptionDraft} from './renewable-assumptions.ts';
const load=id=>{const choice=renewableManifest.cases.find(x=>x.id===id),bytes=readFileSync(new URL('../../../public'+choice.asset,import.meta.url));return {choice,bytes,record:decodeRenewableRecord(bytes.toString(),choice)};};

test('monthly planning fixture shows exact 30-day inputs, annual policy and all source pointers',()=>{
 const {record}=load('construction-paid'),facts=retainedRenewableAssumptions(record);
 assert.equal(facts.kind,'physical');assert.equal(facts.capacityMw,'1 MW');assert.equal(facts.capacityMilliMw,1000);assert.equal(facts.annualDegradation,'10%');assert.equal(facts.cod,'2026-01-31');
 assert.deepEqual(facts.rows.map(x=>[x.startDate,x.endExclusive,x.durationDays,x.capacityFactor,x.outageHours,x.curtailment,x.activeHours,x.completedYears,x.retainedFraction]),[['2026-01-01','2026-01-31',30,'100%',0,'0%',0,0,'1'],['2026-01-31','2026-03-02',30,'100%',0,'0%',720,0,'1']]);
 const value=p=>p.split('/').slice(1).reduce((v,k)=>v[k],record);
 assert.equal(value(facts.capacityPointer),1000);assert.equal(value(facts.degradationPointer),100000);
 for(const r of facts.rows){assert.equal(value(r.outagePointer),r.outageHours);assert.equal(value(r.capacityFactorPointer),r.capacityFactorPpm);assert.equal(value(r.curtailmentPointer),r.curtailmentPpm);}
});
test('capacity review cannot relabel the old input, energy, finance or asset identity',()=>{
 const {record,choice,bytes}=load('construction-paid'),before=JSON.stringify(record),presentation=renewablePresentation(record),draft=renewableAssumptionDraft(record,'capacity-x2');
 assert.equal(draft.status,'different_capacity_requires_new_authorized_run');assert.equal(draft.candidate.capacityMilliMw,2000);assert.equal(draft.retained.capacityMilliMw,1000);assert.equal(draft.resultBinding,'retained_result_does_not_apply_to_candidate');assert.equal(draft.execution,'not_requested_by_this_view');
 assert.equal(JSON.stringify(record),before);assert.deepEqual(renewablePresentation(record),presentation);assert.equal(createHash('sha256').update(bytes).digest('hex'),choice.sha256);
});
test('missing operating outage is unavailable, not zero, and the retained record stays complete',()=>{
 const {record}=load('construction-paid'),draft=renewableAssumptionDraft(record,'missing-outage');
 assert.equal(draft.activeIndex,1);assert.equal(draft.status,'blocked_missing_operational_input');assert.equal(draft.candidate.intervals[1].outageHours,undefined);assert.equal(draft.changed[0].after,'Unavailable · not supplied');assert.equal(draft.retained.rows[1].outageHours,0);assert.equal(retainedRenewableAssumptions({...record,input:draft.candidate}).kind,'unavailable');
});
test('negative-price curtailment metadata remains distinct from energy/currency outputs',()=>{
 const {record}=load('negative-price-250000'),facts=retainedRenewableAssumptions(record);
 assert.equal(facts.rows[0].curtailment,'25%');assert.equal(facts.rows[0].completedYears,0);assert.equal(renewablePresentation(record).energy[0].generation,'18 MWh');assert.equal(renewablePresentation(record).energy[0].cash,'−0.90 USD');
});
test('PPA block records never infer missing physical assumptions or accept a physical review draft',()=>{
 for(const id of ['ppa-full-hedge','ppa-negative-price-suspension']){const {record}=load(id);assert.equal(retainedRenewableAssumptions(record).kind,'unavailable');assert.match(retainedRenewableAssumptions(record).reason,/settlement blocks/);assert.equal(renewableAssumptionDraft(record,'capacity-x2').kind,'unavailable');}
});
test('retained outage substitution or missing input paired with old result is rejected',()=>{
 const {choice,bytes}=load('construction-paid');
 for(const fn of [x=>x.input.intervals[1].outageHours=1,x=>delete x.input.intervals[1].outageHours]){const x=JSON.parse(bytes);fn(x);assert.throws(()=>decodeRenewableRecord(JSON.stringify(x),choice));}
});
