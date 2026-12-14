import assert from 'node:assert/strict';
import test from 'node:test';
import observed from './recap-dated-observed.json' with {type:'json'};
import {decodeRecapDated,readRecapDated,formatMinor,formatRatio} from './recap-dated.ts';
test('closing comparison uses current/proposed cash and exact ratios, not forecast end cash',()=>{
 const v=decodeRecapDated(observed,'recorded-base');assert.equal(v.input.closingDate,'2026-01-01');
 assert.deepEqual(v.beforeLeverage,{numerator:'8',denominator:'5'});assert.deepEqual(v.beforeHeadroom,{numerator:'12',denominator:'5'});
 assert.deepEqual(v.output.netLeverage,{numerator:'39',denominator:'10'});assert.deepEqual(v.output.suppliedCovenantHeadroom,{numerator:'1',denominator:'10'});
 assert.equal(v.afterCashAboveReserve,'5');assert.equal(v.beforeCashAboveReserve,null);assert.equal(v.end.closingCashMinor,'10');
 assert.equal(v.maturities[0].date,'2027-01-01');assert.equal(v.maturities[1].date,'2030-01-01');assert.equal(v.maturities[1].remaining,'200');
});
test('moving maturity beyond forecast retains debt and dates, not debt repayment',()=>{
 const a=decodeRecapDated(observed,'maturity-at-horizon'),b=decodeRecapDated(observed,'maturity-beyond-horizon');
 assert.equal(a.end.closingCashMinor,'35');assert.equal(b.end.closingCashMinor,'235');
 assert.equal(a.maturities[1].remaining,'0');assert.equal(b.maturities[1].remaining,'200');assert.equal(b.endDate,'2027-01-01');
 assert.deepEqual(a.output.suppliedCovenantHeadroom,b.output.suppliedCovenantHeadroom);
});
test('undefined ratios cannot become zero or a covenant pass',()=>{
 const v=decodeRecapDated(observed,'undefined-ratio');assert.equal(v.beforeLeverage,null);assert.equal(v.beforeHeadroom,null);assert.equal(v.output.netLeverage,null);assert.equal(v.output.suppliedCovenantHeadroom,null);assert.equal(v.output.netLeverageStatus,'undefined_nonpositive_ebitda');assert.equal(formatRatio(null),'Unavailable · nonpositive EBITDA');
});
test('unknown and repeated selection withholds values, reset recovers',()=>{
 for(const id of ['missing',['recorded-base','undefined-ratio']])assert.equal(readRecapDated(id).kind,'unavailable');assert.equal(readRecapDated(undefined).kind,'ready');
});
test('substituted dates, versions, bytes and scenario identities are refused',()=>{
 for(const change of [x=>x.sourceRevision='0'.repeat(40),x=>x.cases[0].id='other',x=>x.cases[0].output.json=x.cases[1].output.json,x=>x.protocol.json=x.protocol.json.replace('2027-01-01','2028-01-01')]){const copy=structuredClone(observed);change(copy);assert.throws(()=>decodeRecapDated(copy,'recorded-base'),/identity mismatch/);}
});
test('monetary display preserves minor units and exact ratio has no misleading rounded pass',()=>{
 assert.equal(formatMinor('235'),'USD 2.35');assert.equal(formatMinor('-5'),'USD −0.05');assert.equal(formatMinor('9223372036854775807'),'USD 92,233,720,368,547,758.07');assert.equal(formatRatio({numerator:'1',denominator:'10'}),'1/10 × (exact)');
});
