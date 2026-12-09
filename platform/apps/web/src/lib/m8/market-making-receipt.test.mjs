import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildMarketMakingReceipt, MM_SOURCES } from '../../../scripts/build-market-making-receipt.mjs';
import { readMakingArchive, makingReceiptView, makingExact, makingSource } from './market-making-receipt.ts';
import { checkExperimentReceipt } from './experiment-receipt.ts';
const raw=JSON.parse(readFileSync(new URL('./market-making-receipt-evidence.json',import.meta.url)));
const read=await readMakingArchive(raw); assert.equal(read.state,'available'); const a=read.archive;
const view=id=>makingReceiptView(a,id); const clone=v=>JSON.parse(JSON.stringify(v));
const repo=new URL('../../../../../../',import.meta.url);
const file=p=>JSON.parse(readFileSync(new URL(p,repo)));

test('read-only extract reproduces frozen source bytes, source identity and fourteen records',()=>{
  assert.deepEqual(buildMarketMakingReceipt(),raw); assert.equal(a.records.length,14);
  for(const [k,s] of Object.entries(MM_SOURCES)) assert.equal(makingSource(a,k),`https://github.com/GenerativeFinance/gefi/blob/${s.revision}/${s.path}`);
  assert.throws(()=>buildMarketMakingReceipt(()=>Buffer.from('{}')),/market_making_source_mismatch:protocol/);
  assert.throws(()=>buildMarketMakingReceipt(()=>{throw new Error('absent')}),/absent/);
});
test('round-trip retains all archived paired outcomes without rerunning or promoting them',async()=>{
  assert.deepEqual((await readMakingArchive(clone(raw))).archive,a);
  const retained=file(MM_SOURCES.report.path);
  for(const r of a.records.filter(r=>r.kind==='archive')){
    assert.deepEqual(r.observed,retained.runs[r.caseId][r.variant].observed);
    assert.deepEqual(r.tradeOutcomes,retained.runs[r.caseId][r.variant].tradeOutcomes);
  }
  assert.equal(a.study.status,'passed');assert.equal(a.study.empiricalStatus,'not_run');
  assert.deepEqual(a.study.outputSha256ByCase,retained.outputSha256ByCase);
});
test('every archived refusal retains exact limit, unit, decision clock, refusal clock and event binding',()=>{
  let count=0;
  for(const r of a.records.filter(r=>r.kind==='archive')){
    const v=view(r.id); assert.equal(v.state,'simulated');
    assert.equal(v.units.position,'instrument_units'); assert.equal(v.units.time,'seconds');
    for(const q of v.quotes.filter(q=>q.classification==='quote_policy_refusal')){
      count++;assert.equal(q.inventoryLimit,2);assert.ok(q.refusalTime);assert.equal(makingExact(q.decisionTime),makingExact(q.refusalTime));
      const e=r.input.events.find(e=>e.seq===q.eventSeq);assert.equal(makingExact(q.decisionTime),e.time);
    }
  }
  const source=file(MM_SOURCES.report.path);
  const original=Object.values(source.runs).flatMap(v=>Object.values(v)).reduce((n,r)=>n+r.observed.quoteStateCounts.suppressed_inventory_limit+r.observed.quoteStateCounts.rejected_invalid_price+r.observed.quoteStateCounts.rejected_self_cross,0);
  assert.equal(count,original);assert.equal(count,19);
});
test('both independent limit controls preserve exact expected cash, quantities and refusal clocks',()=>{
  for(const c of a.fixture.cases.slice(0,2)){
    const v=view('control/'+c.id),e=c.expected;assert.equal(v.state,'simulated');assert.equal(v.inventoryLimit,e.limit);
    assert.equal(v.record.observed.finalInventory,e.finalInventory);assert.equal(makingExact(v.record.observed.finalCash.exact),e.finalCash);
    assert.equal(makingExact(v.record.observed.pnl.total.exact),e.totalPnl);
    const rate=v.record.observed.fillRate.exact;assert.equal(`${rate.numerator}/${rate.denominator}`,e.fillRate);
    const qs=v.quotes.filter(q=>q.state==='suppressed_inventory_limit');assert.equal(qs.length,e.inventoryRefusals.length);
    for(const [i,q] of qs.entries()){const expected=e.inventoryRefusals[i];assert.equal(q.id,expected.id);assert.equal(makingExact(q.refusalTime),expected.time);assert.equal(q.inventoryAtDecision,expected.inventory);}
  }
});
test('only cap changes between independent configurations; inventory refresh and prior proposal remain identifiable',()=>{
  const one=view('control/limit-one'),two=view('control/limit-two');
  const x=clone(one.record.input),y=clone(two.record.input);delete x.inventoryLimit;delete y.inventoryLimit;assert.deepEqual(x,y);
  for(const v of [one,two]){
    const q=v.quotes.find(q=>q.id==='touch-q3');assert.equal(q.eventSeq,2);assert.equal(q.trigger,'inventory_event_refresh');
    assert.equal(q.inventoryAtDecision,1);assert.equal(makingExact(q.decisionTime),'1');assert.equal(makingExact(q.price.exact),'98');
    assert.equal(q.previousProposal.id,'touch-q1');assert.equal(makingExact(q.previousProposal.price),'98.85');assert.equal(q.changedPrice,true);
  }
  assert.equal(one.quotes[2].state,'suppressed_inventory_limit');assert.equal(two.quotes[2].state,'filled');
  const changed=two.quotes.find(q=>q.id==='touch-q6');assert.equal(changed.inventoryAtDecision,2);assert.equal(makingExact(changed.price.exact),'99.45');
});
test('absent fill on the cap-one tape is a measured zero fill, not configuration refusal or a fabricated reason',()=>{
  const v=view('control/limit-one');assert.equal(v.state,'simulated');
  const t=v.trades.find(t=>t.eventSeq===3);assert.equal(t.classification,'no_fill_under_declared_policy');
  assert.equal(makingExact(t.time),'2');assert.equal(t.filled,0);assert.equal(t.unfilled,1);
  assert.equal(t.reason,'reason_unavailable_in_native_output');assert.equal(t.reasonSource,'not_recorded');
  assert.equal(v.record.error,null);assert.equal(v.record.observed.fills.length,1);
});
test('configuration refusal has no fictional t=0, simulated ledger or zero fill denominator',()=>{
  const v=view('control/configuration-refusal');assert.equal(v.state,'configuration_refused');
  assert.equal(v.record.input.inventoryLimit,1);assert.equal(v.record.input.initialInventory,2);
  assert.equal(v.refusal.code,'INITIAL_INVENTORY_LIMIT');assert.equal(v.refusal.field,'initialInventory');
  assert.equal(v.refusal.phase,'before_event_replay');assert.equal(v.eventTime,null);assert.equal(v.record.observed,null);
  assert.equal(v.fillAvailability,'unavailable_no_simulation');
});
test('missing inventory cap remains missing rather than zero and cannot be a no-fill result',()=>{
  const v=view('control/missing-limit');assert.equal(v.state,'configuration_refused');assert.equal(v.refusal.code,'INPUT_FIELDS');
  assert.equal(v.record.input.inventoryLimit,undefined);assert.equal(v.record.observed,null);assert.equal(v.eventTime,null);
});
test('refused quotes, no posted denominator and a genuine zero fill rate remain distinct',()=>{
  const refused=view('all-quotes-refused/touch');assert.equal(refused.state,'simulated');assert.equal(refused.record.observed.fillRate,null);
  assert.equal(refused.policyRefusalCount,4);assert.equal(refused.noFillCount,2);
  assert.ok(refused.trades.every(t=>t.reason==='no_live_quote_on_side'&&t.reasonSource==='archived_independent_audit'));
  const unfilled=view('instant-cancel-control/touch');assert.equal(unfilled.state,'simulated');
  assert.equal(makingExact(unfilled.record.observed.fillRate.exact),'0');assert.equal(unfilled.record.observed.fills.length,0);
  assert.equal(unfilled.record.error,null);
});
test('touch/through absent-fill contrast and archived negative P&L are unchanged',()=>{
  const t=view('delayed-price-jump/touch'),p=view('delayed-price-jump/through');
  assert.equal(t.record.observed.fills.length,1);assert.equal(p.record.observed.fills.length,0);
  assert.equal(makingExact(t.record.observed.pnl.total.exact),'-5.85');assert.equal(makingExact(p.record.observed.pnl.total.exact),'0');
  assert.equal(p.trades[0].reason,'strict_through_at_touch');assert.equal(makingExact(p.trades[0].time),'2');
  assert.equal(t.quotes.find(q=>q.id==='touch-q3').state,'rejected_self_cross');
  assert.equal(makingExact(view('one-sided-saturation/touch').record.observed.pnl.total.exact),'-6.85');
  assert.equal(makingExact(view('one-sided-saturation/through').record.observed.pnl.total.exact),'-7');
});
test('horizon and unfinished quotes keep null terminal time and uncovered markout information',()=>{
  const v=view('post-horizon-stale-fill/touch');assert.equal(v.record.observed.pnl.markoutsUnavailable,1);
  assert.equal(makingExact(v.record.observed.fills[0].time.exact),'2');
  const q=v.quotes.find(q=>q.state==='unfilled_at_end');assert.equal(q.endedAt,null);assert.equal(q.refusalTime,null);
});
test('missing result and ambiguous quote clocks return unavailable rather than an empty fill history',()=>{
  assert.equal(view('missing').state,'unavailable');
  const copy=clone(a);copy.records[0].input.events.push(clone(copy.records[0].input.events[0]));
  assert.equal(makingReceiptView(copy,copy.records[0].id).state,'unavailable');
});
test('missing fields, version, cap, clock, units, source and financial tampering refuse the pinned archive',async()=>{
  for(const mutate of [v=>delete v.payload.records[0].observed.fills,v=>delete v.payload.records[0].observed.quotes[0].postedAt,
    v=>v.payload.producerVersion='other-version',v=>v.payload.records[0].input.inventoryLimit=1,
    v=>v.payload.units.position='shares',v=>delete v.payload.sources.report,
    v=>v.payload.records[0].observed.pnl.total.exact.numerator='0',v=>v.payload.records[12].error.eventTime='0',
    v=>v.payloadSha256='0'.repeat(64)]){
    const copy=clone(raw);mutate(copy);assert.equal((await readMakingArchive(copy)).state,'unavailable');
  }
  assert.equal((await readMakingArchive(null)).state,'unavailable');
});
test('large exact cash/clock strings and repeating rates never round through Number',()=>{
  assert.equal(makingExact({numerator:'900719925474099312345',denominator:'100'}),'9007199254740993123.45');
  assert.equal(makingExact({numerator:'-137',denominator:'20'}),'-6.85');assert.equal(makingExact({numerator:'1',denominator:'3'}),'1/3');
});
test('projection leaves immutable archive, original outcomes and configurations untouched',()=>{
  const before=JSON.stringify(a);for(const r of a.records)view(r.id);assert.equal(JSON.stringify(a),before);
  assert.ok(Object.isFrozen(a.records[0].input));assert.throws(()=>{a.records[0].input.inventoryLimit=1},TypeError);
});
test('raw paired study is rejected by the existing shared receipt reader, not silently granted admission',async()=>{
  await assert.rejects(checkExperimentReceipt(file(MM_SOURCES.report.path)));
});
