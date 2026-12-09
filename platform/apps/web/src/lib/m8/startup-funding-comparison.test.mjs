import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeFundingComparison,readFundingComparison } from './startup-funding-comparison.ts';
const read=p=>readFileSync(new URL(p,import.meta.url));const hash=x=>createHash('sha256').update(x).digest('hex');
const raw=read('./startup-funding-observed.json'),report=JSON.parse(raw),plan=JSON.parse(report.spec.json),manifest=JSON.parse(read('./startup-funding-manifest.json'));
const changed=(blob,fn)=>{const x=JSON.parse(blob.json);fn(x);blob.json=JSON.stringify(x,null,2)+'\n';blob.sha256=hash(blob.json);};

test('exact recorded artifact, plan, original receipt and numerical source identities are pinned',()=>{
 assert.equal(hash(raw),manifest.artifactSha256);assert.equal(hash(read('../../../../../evaluation/fixtures/startup-funding-comparison-v1.json')),report.spec.sha256);
 assert.equal(hash(read('../../../../../services/quant-engine/tests/reference_studies/startup-2026-12-04-observed.json')),report.originalStudySha256);
 assert.equal(hash(read('../../../../../services/quant-engine/declarations/startup-1.0.0.json')),report.startupDeclarationSha256);
 for(const [path,digest]of Object.entries(report.sourceSha256))assert.equal(hash(read('../../../../../'+path)),digest);
});
test('both scenarios match independently precommitted minima, dates and first new funding needs',()=>{
 for(const assumption of ['committed-only','pending-closes']){
  const x=decodeFundingComparison(report,assumption);
  for(const c of x.cases){const expected=plan.expected[assumption][c.id];assert.equal(c.minimumMinor,expected.minimumMinor);assert.equal(c.minimumDate,expected.minimumDate);assert.equal(c.firstBufferDate,expected.firstBufferShortfallDate);assert.equal(c.firstDeficitDate,expected.firstCashDeficitDate);assert.equal(c.output.additionalFundingToThresholdMinor,expected.fundingToBufferMinor);}
 }
});
test('default excludes pending, conditional never relabels it committed, and outside dates stay outside',()=>{
 const a=decodeFundingComparison(report,'committed-only'),b=decodeFundingComparison(report,'pending-closes');
 assert.equal(a.treatments[1].included,false);assert.equal(a.treatments[1].status,'uncommitted');assert.equal(b.treatments[1].included,true);assert.equal(b.treatments[1].status,'uncommitted');
 for(const x of [a,b]){assert.equal(x.treatments[2].included,false);assert.equal(x.treatments[2].treatment,'outside_modeled_horizon');for(const c of x.cases)assert.ok(!c.input.funding.some(x=>x.id==='later-round'));}
 assert.equal(a.cases[0].firstDeficitDate,null);assert.equal(a.cases[1].firstDeficitDate,'2026-03-31');assert.equal(b.cases[1].firstDeficitDate,null);
});
test('pending inclusion, foreign scenario and dates/units cannot be silently substituted under rehashed bytes',()=>{
 const mutations=[
  x=>changed(x.pairs[0].cases[0].input,c=>c.funding.push({id:'pending-round',date:'2026-03-15',amountMinor:'600'})),
  x=>changed(x.pairs[0].cases[0].input,c=>c.sourceObservedOn='2026-01-02'),
  x=>changed(x.pairs[0].cases[0].input,c=>c.periods[0].operatingExpenseMinor='500'),
  x=>changed(x.pairs[0].cases[0].output,c=>c.currency='EUR'),
  x=>changed(x.pairs[0].cases[0].output,c=>c.minorDigits=0),
  x=>changed(x.pairs[0].cases[0].output,c=>c.scenarioId='higher-cost'),
  x=>changed(x.pairs[0].cases[0].output,c=>c.projection.endExclusive='2026-05-01'),
  x=>changed(x.pairs[0].cases[0].output,c=>c.projection.points[1].date='2026-04-01'),
  x=>changed(x.pairs[0].cases[0].output,c=>c.projection.points[1].date='2026-02-29'),
 ];
 for(const mutate of mutations){const x=structuredClone(report);mutate(x);assert.throws(()=>decodeFundingComparison(x,'committed-only'));}
});
test('summary, immutable funding labels and point ordering reject corrupted readback',()=>{
 const mutations=[x=>x.pairs[0].fundingTreatment[1].included=true,x=>x.pairs[0].revision='approved-v3',x=>x.pairs[0].cases[0].output.json+=' ',x=>changed(x.pairs[0].cases[0].output,c=>c.additionalFundingToThresholdMinor='1'),x=>changed(x.pairs[0].cases[0].output,c=>c.projection.thresholdCrossing={status:'observed',date:'2026-01-31',pointIndex:1}),x=>changed(x.pairs[0].cases[0].output,c=>c.projection.zeroCashCrossing={status:'observed',date:'2026-01-31',pointIndex:1}),x=>changed(x.pairs[0].cases[0].output,c=>c.projection.points.reverse())];
 for(const mutate of mutations){const x=structuredClone(report);mutate(x);assert.throws(()=>decodeFundingComparison(x,'committed-only'));}
});
test('selection is bounded and recovery never changes the archived comparison',()=>{
 const before=JSON.stringify(report);assert.equal(readFundingComparison().value.id,'committed-only');assert.equal(readFundingComparison('missing').kind,'unavailable');assert.equal(readFundingComparison(['committed-only','pending-closes']).kind,'unavailable');
 for(const id of ['pending-closes','committed-only'])assert.equal(readFundingComparison(id).kind,'ready');assert.equal(JSON.stringify(report),before);
});
