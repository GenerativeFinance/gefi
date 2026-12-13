import test from 'node:test';
import assert from 'node:assert/strict';
import raw from './allowance-bridge-observed.json' with {type:'json'};
import {decodeAllowanceBridge,readAllowanceBridge,allowanceMoney,movementLabel} from './allowance-bridge.ts';
test('versioned reference bridge keeps new exposure and stage transfer bound to source entries',()=>{
 const {selected:s}=decodeAllowanceBridge(raw);assert.equal(s.output.bridge.openingMinor,'30000');assert.equal(s.output.bridge.closingMinor,'474843');assert.equal(s.output.bridge.movements.new_exposures,'440000');assert.equal(s.output.bridge.movements.transfer_stage_1_to_2,'8388');
 const b=s.exposures.find(x=>x.id==='loan-b'),c=s.exposures.find(x=>x.id==='loan-c');assert.equal(b.prior.stage,1);assert.equal(b.stage,2);assert.equal(b.prior.allowanceMinor,'13000');assert.equal(c.prior,null);assert.equal(s.record.readback.modelVersionId,'ecl-1_0_0');assert.match(movementLabel('transfer_stage_1_to_2'),/combined allowance change/);assert.match(movementLabel('new_exposures'),/supplied prior/);
});
test('monthly default windows and lifetime credit-impaired encoded zero stay distinct',()=>{
 const s=decodeAllowanceBridge(raw,{case:'ifrs9-monthly-horizons'}).selected;assert.deepEqual(s.exposures.map(e=>[e.stage,e.horizonPeriods,e.defaultWindowMonths,e.lifeMonths,e.allowanceMinor]),[[1,12,12,24,'1'],[2,24,24,24,'1'],[3,0,null,24,'50']]);assert.equal(s.output.bridge.openingMinor,'0');assert.equal(s.comparablePeriod.totalMinor,null);assert.equal(s.comparablePeriod.date,null);assert.equal(s.comparablePeriod.status,'unavailable');
});
test('CECL remains lifetime with supplied reversion and no stages',()=>{
 const s=decodeAllowanceBridge(raw,{case:'cecl-straight-line-reversion'}).selected;assert.equal(s.output.framework,'cecl');assert.equal(s.exposures[0].stage,null);assert.equal(s.exposures[0].horizonPeriods,4);assert.equal(s.exposures[0].lifeMonths,48);assert.equal(s.input.policy.forecastPeriods,1);assert.equal(s.input.policy.reversionPeriods,2);assert.equal(s.comparablePeriod.totalMinor,null);
});
test('only identical non-policy inputs permit an explicitly scoped supplied-policy contrast',()=>{
 const v=decodeAllowanceBridge(raw,{case:'cecl-straight-line-reversion',compare:'cecl-immediate-reversion'});assert.equal(v.compatibility.kind,'policy_contrast');assert.equal(v.compatibility.differenceMinor,'-6667');assert.equal(v.selected.output.allowanceMinor,'41667');assert.equal(v.other.output.allowanceMinor,'35000');
});
test('cross-framework, cross-frequency and changed-exposure comparisons do not produce numeric deltas',()=>{
 for(const [a,b] of [['cecl-wide-minor','ifrs9-wide-minor'],['reference-ifrs9-stages-bridge','ifrs9-monthly-horizons'],['reference-ifrs9-stages-bridge','dpd-backstop-transfer']]){const v=decodeAllowanceBridge(raw,{case:a,compare:b});assert.equal(v.compatibility.kind,'incompatible');assert.equal(v.compatibility.differenceMinor,null);}
 assert.equal(decodeAllowanceBridge(raw,{compare:'reference-ifrs9-stages-bridge'}).compatibility.kind,'same');
});
test('wide currency amounts and signed policy delta never use unsafe numeric money',()=>{
 const s=decodeAllowanceBridge(raw,{case:'cecl-wide-minor'}).selected;assert.equal(s.output.allowanceMinor,'9007199254740993');assert.equal(allowanceMoney(s.output.allowanceMinor,'USD',2),'USD 90,071,992,547,409.93');assert.equal(allowanceMoney('-6667','USD',2),'USD −66.67');assert.equal(allowanceMoney('440000','EUR',2),'EUR 4,400.00');
});
test('unknown or repeated selected/other records withhold the view',()=>{
 for(const q of [{case:'missing'},{compare:'missing'},{case:['cecl-wide-minor','ifrs9-wide-minor']},{compare:['cecl-wide-minor','ifrs9-wide-minor']}])assert.equal(readAllowanceBridge(q).kind,'unavailable');assert.equal(readAllowanceBridge({}).kind,'ready');
});
test('substituted readback, source identity or lost field cannot masquerade as frozen display data',()=>{
 for(const change of [x=>x.cases[0].record.json=x.cases[1].record.json,x=>x.cases[0].id='other',x=>x.pins['apps/api/src/model-results/ecl-readback.ts']='0'.repeat(64),x=>x.cases[0].record.json=x.cases[0].record.json.replace('474843','474844')]){const c=structuredClone(raw);change(c);assert.throws(()=>decodeAllowanceBridge(c),/identity mismatch/);}
});
