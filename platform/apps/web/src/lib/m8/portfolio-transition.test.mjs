import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {portfolioTransition,transitionNumber,transitionMoney} from './portfolio-transition.ts';
const root=new URL('../../../../../',import.meta.url);
const data=JSON.parse(readFileSync(new URL('src/lib/m8/portfolio-transition.json',new URL('apps/web/',root))));
const clone=x=>structuredClone(x);
const get=id=>data.cases.find(x=>x.id===id);
const ratio=(numerator,denominator='1')=>({numerator,denominator});
test('all four displayed records equal their pinned original retained inputs and outputs',()=>{
 for(const c of data.cases){const bytes=readFileSync(new URL(c.source.path,root)),archive=JSON.parse(bytes);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),c.source.sha256);assert.equal(bytes.length,c.source.bytes);
 const actual=archive.cases?archive.cases.find(x=>x.id===c.id):archive;
 assert.deepEqual(c.input,actual.input);assert.deepEqual(c.output,actual.observed);assert.equal(portfolioTransition(c).record.output.configurationSha256,actual.observed.configurationSha256);}
 assert.equal(data.cases.length,4);
});
test('50/50 to 60/40 reconciles signed changes, 10% one-way versus 20% gross, and USD1.30 notional',()=>{
 const r=portfolioTransition(get('turnover'));assert.deepEqual(r.rows.map(x=>x.change),[ratio('1','10'),ratio('-1','10')]);
 assert.deepEqual(r.oneWayTurnover,ratio('1','10'));assert.deepEqual(r.grossWeightChange,ratio('1','5'));assert.deepEqual(r.turnoverMinor,ratio('130'));
 assert.equal(transitionMoney(r.turnoverMinor,2),'1.30');assert.equal(transitionNumber(r.oneWayTurnover,100n),'10.00');
 assert.equal(Object.isFrozen(r.rows),true);
});
test('a zero-weight asset remains a full exit row and starting allocations reconcile by asset ID',()=>{
 const source=clone(get('synthetic-zero-weight-exit'));source.output.weights.reverse();const r=portfolioTransition(source);
 assert.deepEqual(r.rows.map(x=>[x.assetId,x.target,x.action]),[['a',ratio('0'),'Full proposed exit'],['b',ratio('1'),'Proposed increase']]);
 assert.deepEqual(r.oneWayTurnover,ratio('1','2'));assert.equal(transitionMoney(r.turnoverMinor,2),'6.50');
});
test('zero turnover is a measured zero while missing starting weights withhold changes, exits and notional',()=>{
 const zero=portfolioTransition(get('zero_turnover')),missing=portfolioTransition(get('two_asset'));
 assert.deepEqual(zero.oneWayTurnover,ratio('0'));assert.equal(zero.rows[0].action,'Unchanged');
 assert.equal(missing.oneWayTurnover,null);assert.equal(missing.grossWeightChange,null);assert.equal(missing.turnoverMinor,null);
 assert.ok(missing.rows.every(x=>x.current===null&&x.change===null&&x.action==='Starting allocation unavailable'));
});
test('cost estimates remain unsupported for every case, even zero turnover or a supplied unsupported fee field',()=>{
 for(const c of data.cases){const raw=clone(c);raw.output.estimatedCostMinor='0';const r=portfolioTransition(raw);assert.equal(r.costs.status,'unsupported');assert.equal(r.costs.amount,null);}
});
test('missing, duplicate and substituted target assets never silently become zero exits',()=>{
 for(const edit of [c=>c.output.weights.pop(),c=>c.output.weights[1].assetId='a',c=>c.output.weights[1].assetId='outside',c=>c.input.market.assetIds[1]='a']){
 const c=clone(get('turnover'));edit(c);assert.throws(()=>portfolioTransition(c),/asset_identity/);}
});
test('mismatched unit, scale, currency and period context refuses the comparison',()=>{
 for(const edit of [c=>c.output.currency='EUR',c=>c.output.minorDigits=0,c=>c.output.period.endExclusive='2026-03-01',c=>c.input.market.assetCurrencies[0]='EUR']){
 const c=clone(get('turnover'));edit(c);assert.throws(()=>portfolioTransition(c),/units/);}
});
test('changed starting budget, output exposure and producer turnover are refused instead of normalized',()=>{
 for(const edit of [c=>c.input.limits.currentWeights=['0.4','0.4'],c=>c.output.weights[0].exposureMinor=ratio('1'),c=>c.output.oneWayTurnover=ratio('0'),c=>c.output.oneWayTurnover=null]){
 const c=clone(get('turnover'));edit(c);assert.throws(()=>portfolioTransition(c));}
 const missing=clone(get('two_asset'));missing.output.oneWayTurnover=ratio('0');assert.throws(()=>portfolioTransition(missing),/turnover/);
});
test('only the supported optimal version is rendered; input records remain unchanged',()=>{
 const c=clone(get('turnover')),before=clone(c);portfolioTransition(c);assert.deepEqual(c,before);
 for(const edit of [x=>x.output.modelVersion='other-1.0.0',x=>x.output.computationStatus='infeasible',x=>x.output.weights[0].weight.denominator='0']){const raw=clone(c);edit(raw);assert.throws(()=>portfolioTransition(raw));}
});
test('half-even percentage/money display retains fractional minor values without unsafe Number conversion',()=>{
 assert.equal(transitionNumber(ratio('1','32'),100n),'3.12');assert.equal(transitionNumber(ratio('3','32'),100n),'9.38');
 assert.equal(transitionNumber(ratio('-1','10'),100n),'−10.00');assert.equal(transitionMoney(ratio('9007199254740993'),2),'90071992547409.93');
});
