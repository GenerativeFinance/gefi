import assert from 'node:assert/strict';
import test from 'node:test';
import raw from './debt-maturity-observed.json' with {type:'json'};
import {decodeDebtMaturity,readDebtMaturity,percent,debtMoney} from './debt-maturity.ts';
test('maturity dates, balance and concentration use one after-payment snapshot',()=>{
 const v=decodeDebtMaturity(raw);assert.equal(v.selected.date,'2026-02-01');assert.equal(v.total,'393993');assert.equal(v.inside,'50000');assert.equal(v.outside,'343993');assert.equal(v.overdue,'0');assert.equal(v.largest.maturity,'2030-01-01');assert.equal(v.largest.share.text,'87.31%');assert.deepEqual([v.largest.share.numerator,v.largest.share.denominator],['343993','393993']);
 assert.equal(v.record.id,v.id);assert.equal(v.output.modelVersion,'debt-1.0.0');
});
test('a narrowed horizon retains outside principal and its concentration denominator',()=>{
 const a=decodeDebtMaturity(raw),b=decodeDebtMaturity(raw,{end:'2026-12-31'});assert.equal(b.inside,'0');assert.equal(b.outside,'393993');assert.equal(a.total,b.total);assert.deepEqual(a.largest,b.largest);assert.equal(b.buckets.length,2);
});
test('balloon shown before and after its exact repayment date, never treated as unpaid future debt',()=>{
 const a=decodeDebtMaturity(raw,{case:'maturity-balloon',snapshot:'opening',end:'2026-02-01'}),b=decodeDebtMaturity(raw,{case:'maturity-balloon',end:'2026-02-01'});
 assert.equal(a.total,'1000');assert.equal(a.buckets[0].classification,'within_window');assert.equal(a.buckets[0].share.text,'100.00%');assert.equal(b.selected.date,'2026-02-01');assert.equal(b.total,'0');assert.equal(b.largest,null);assert.equal(b.buckets[0].share,null);assert.equal(b.payments[0].mandatoryPrincipalPaidMinor,'1000');assert.equal(b.payments[0].date,'2026-02-01');
});
test('undrawn commitment is not principal exposure and arrears stay separate',()=>{
 const zero=decodeDebtMaturity(raw,{case:'undrawn-and-fixed-fees'});assert.equal(zero.total,'0');assert.equal(zero.largest,null);assert.equal(zero.payments[0].undrawnCapacityMinor,'1000');
 const short=decodeDebtMaturity(raw,{case:'mandatory-priority-shortfall'});assert.equal(short.total,'1500');assert.equal(short.selectedPeriod.unpaidMandatoryMinor,'300');assert.equal(short.selectedPeriod.fundingShortfallMinor,'300');assert.equal(short.output.covenantStatus,'not_evaluated_definitions_required');
});
test('unknown, repeated, unrecorded observation and invalid calendar/window choices withhold amounts',()=>{
 for(const query of [{case:'missing'},{case:['maturity-balloon','reference-two-facility-waterfall']},{snapshot:'2027-01-01'},{snapshot:['opening','period-0']},{end:'2026-02-30'},{end:'2025-01-01'},{end:['2027-01-01','2030-01-01']}])assert.equal(readDebtMaturity(query).kind,'unavailable',JSON.stringify(query));assert.equal(readDebtMaturity({}).kind,'ready');
});
test('substituted version, output amounts, dates, source or case identity cannot be displayed',()=>{
 for(const change of [x=>x.cases[0].output.json=x.cases[1].output.json,x=>x.cases[0].id='swapped',x=>x.debtProducerSha256='0'.repeat(64),x=>x.cases[0].input.json=x.cases[0].input.json.replace('2028-01-01','2029-01-01'),x=>x.admittedExperiment.modelVersionId='debt-construction-capitalization-1_0_0']){const copy=structuredClone(raw);change(copy);assert.throws(()=>decodeDebtMaturity(copy),/identity mismatch/);}
});
test('exact monetary units and half-even share formatting avoid large-integer float loss',()=>{
 assert.equal(debtMoney('343993'),'USD 3,439.93');assert.equal(debtMoney('9223372036854775807'),'USD 92,233,720,368,547,758.07');assert.equal(percent(1n,32n).text,'3.12%');assert.equal(percent(3n,32n).text,'9.38%');assert.equal(percent(0n,0n),null);
});
