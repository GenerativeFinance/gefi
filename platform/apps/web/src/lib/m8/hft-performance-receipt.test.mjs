import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest } from '@gefi/schemas/domain/common';
import { checkExperimentReceipt } from './experiment-receipt.ts';
import { comparisonIssue } from './experiment-comparison.ts';
import { hftPerformanceView } from './hft-performance-receipt.ts';
import { bundle,fixtures,reference,frozen } from '../../../scripts/hft-performance-fixture.mjs';
const read=async edit=>checkExperimentReceipt(await bundle(edit));
const view=async edit=>hftPerformanceView(await read(edit));
const copy=v=>JSON.parse(JSON.stringify(v));

test('frozen report/producer closure load without measurement and retain the original artifact and trial identity',()=>{
  const f=frozen();assert.equal(f.pins.report.sha256,'47495d25019746e872cc798d9166bb65120bd5fa627b664e6f711cbb57d77c9a');
  assert.equal(f.artifactSha256,'c4410927644d67b3906cb477d55d27e930ae99b86587bf2c5ff061df9d8f52de');
  assert.deepEqual(f.performance.throughput.map(x=>x.wallNs),[30857759,31688348,29602291]);
  assert.equal(f.performance.memory.peakRssBytes,16252928);assert.equal(f.empiricalStatus,'not_run');
});
test('existing reader binds workload, exact string clocks, producer, runtime and environment class',async()=>{
  const v=await view();assert.equal(v.status,'bound');assert.equal(v.context.profile.messages,432);
  assert.equal(v.context.profile.samples,64);assert.equal(v.context.profile.sampleDelayRows,128);
  assert.deepEqual(v.context.profile.delays,['0','1']);assert.equal(v.context.profile.estimatedWorkUnits,1757808);
  assert.equal(v.context.profile.clockOriginNs,'9007199254740993');assert.equal(v.context.profile.sequenceOrigin,'9007199254741201');
  assert.equal(v.context.profile.clockMode,'canonical_decimal_string_nanoseconds');
  assert.equal(v.environmentClass,'CPython 3.12.14 / Linux 6.18.64 / x86_64');
  assert.equal(v.wallNs,30857759);assert.equal(v.peakRssBytes,16252928);
});
test('reported throughput and RSS units reconcile independently from retained integers without a new benchmark',()=>{
  const p=reference.performance,times=p.throughput.map(x=>x.wallNs).sort((a,b)=>a-b);
  assert.equal(p.medianWallNs,times[1]);const q=p.inputEventsPerSecond.exact;
  assert.equal(BigInt(q.numerator)*BigInt(p.medianWallNs),432n*1000000000n*BigInt(q.denominator));
  assert.equal(BigInt(p.memory.peakRssBytes)*2n,31n*1048576n);
});
test('serialized transport retains source measurements without relabeling them as the reader runtime',async()=>{
  const raw=await bundle();const before=JSON.stringify(raw);
  const checked=await checkExperimentReceipt(copy(raw));const v=hftPerformanceView(checked);
  assert.equal(v.context.environment.python,'3.12.14');assert.equal(v.context.environment.system,'Linux');
  assert.equal(JSON.stringify(raw),before);assert.deepEqual(v.archivedTrials,reference.performance.throughput.map(x=>x.wallNs));
});
test('raw #815 benchmark is not silently accepted as a shared run or authorized artifact bundle',async()=>{
  const raw=JSON.parse(readFileSync(new URL('../../../../../evaluation/results/gfm66-exact-clock-benchmark-v1.json',import.meta.url)));
  await assert.rejects(checkExperimentReceipt(raw));
});
test('a mismatched clock profile remains unavailable even in a newly self-consistent manifest',async()=>{
  const v=await view(b=>{b.parameters.hftPerformanceContext.profile.clockMode='floating_point_nanoseconds';});
  assert.equal(v.status,'unavailable');assert.match(v.reason,/workload, exact-clock profile/);
});
test('workload size, samples, delays, work bound and exact-clock origins cannot be substituted',async()=>{
  for(const edit of [p=>p.messages=433,p=>p.samples=63,p=>p.delays=['0'],p=>p.estimatedWorkUnits=1,
    p=>p.clockOriginNs='9007199254740992',p=>p.id='another-benchmark']){
    assert.equal((await view(b=>edit(b.parameters.hftPerformanceContext.profile))).status,'unavailable');
  }
  await assert.rejects(bundle(b=>{b.parameters.hftPerformanceContext.profile.clockOriginNs=9007199254740992;}),/noncanonical_number/);
});
test('missing profile, runtime fields and environment context do not become a generic qualified performance result',async()=>{
  for(const edit of [b=>delete b.parameters.hftPerformanceContext,b=>delete b.parameters.hftPerformanceContext.environment.python,
    b=>delete b.parameters.hftPerformanceContext.environment.machine,b=>delete b.parameters.hftPerformanceContext.profile.clockMode])
    assert.equal((await view(edit)).status,'unavailable');
});
test('producer/version, input, artifact and report identity mismatches are unavailable',async()=>{
  for(const edit of [b=>b.modelVersionId='l2-other',b=>b.engine.sha256='0'.repeat(64),
    b=>b.parameters.hftPerformanceContext.inputSha256='0'.repeat(64),
    b=>b.parameters.hftPerformanceContext.deterministicArtifactSha256='0'.repeat(64),
    b=>b.parameters.hftPerformanceContext.reportSha256='0'.repeat(64)])
    assert.equal((await view(edit)).status,'unavailable');
});
test('missing resource metric is incomplete, never a fabricated zero; known timing stays scoped',async()=>{
  const raw=await bundle();raw.result.metrics=raw.result.metrics.filter(m=>m.id!=='process-peak-rss');
  const v=hftPerformanceView(await checkExperimentReceipt(raw));assert.equal(v.status,'incomplete');
  assert.deepEqual(v.missing,['process-peak-rss']);assert.equal(v.peakRssBytes,null);assert.equal(v.wallNs,30857759);assert.equal(v.supportsComparison,false);
});
test('explicit null memory stays missing while zero and invented memory values are refused',async()=>{
  for(const [value,status] of [[null,'incomplete'],[0,'unavailable'],[123,'unavailable']]){
    const raw=await bundle();raw.result.metrics.find(m=>m.id==='process-peak-rss').value=value;
    assert.equal(hftPerformanceView(await checkExperimentReceipt(raw)).status,status);
  }
});
test('missing wall and throughput are independent unavailable observations',async()=>{
  const raw=await bundle();raw.result.metrics=raw.result.metrics.filter(m=>!['adapter-median-wall','adapter-throughput'].includes(m.id));
  const v=hftPerformanceView(await checkExperimentReceipt(raw));assert.equal(v.status,'incomplete');assert.equal(v.wallNs,null);assert.equal(v.throughput,null);assert.equal(v.peakRssBytes,16252928);
});
test('units, trial count, denominator, interval and non-recorded metrics cannot be qualified',async()=>{
  for(const edit of [r=>r.metrics.find(m=>m.id==='process-peak-rss').unit='KiB',
    r=>r.metrics.find(m=>m.id==='adapter-median-wall').denominator=432,
    r=>r.metrics.find(m=>m.id==='adapter-throughput').denominator=128,
    r=>r.metrics.find(m=>m.id==='adapter-median-wall').interval=[1,999999999],
    r=>r.metrics.push({id:'cpu-time',value:0,unit:'seconds',denominator:null,interval:null})]){
    const raw=await bundle();edit(raw.result);assert.equal(hftPerformanceView(await checkExperimentReceipt(raw)).status,'unavailable');
  }
});
test('different unmeasured environment is not given Linux performance and cannot be pooled',async()=>{
  const fs=await fixtures();const baseline=await checkExperimentReceipt(fs[0].bundle);const other=await checkExperimentReceipt(fs[3].bundle);
  assert.equal(other.result.wire.status,'not_run');assert.deepEqual(other.result.metrics,[]);
  assert.equal(hftPerformanceView(other).status,'unavailable');assert.match(comparisonIssue(baseline,other),/different runtime\/environment classes/);
});
test('different Python or OS with even a consistently rebound environment digest cannot relabel retained measurements',async()=>{
  for(const change of [e=>e.python='3.11.16',e=>e.system='Darwin',e=>e.machine='arm64',e=>e.release='different-kernel']){
    const env=copy(reference.performance.environment);change(env);const envDigest=await digest('environment',env);
    const r=await bundle(b=>{b.parameters.hftPerformanceContext.environment=env;b.environmentDigest=envDigest;});
    assert.equal(hftPerformanceView(await checkExperimentReceipt(r)).status,'unavailable');
  }
});
test('missing RSS or mismatched profile blocks existing comparison, not just the descriptive panel',async()=>{
  const fs=await fixtures();const baseline=await checkExperimentReceipt(fs[0].bundle);
  for(const id of ['missing-rss','mismatched-profile']){const r=await checkExperimentReceipt(fs.find(f=>f.id===id).bundle);assert.match(comparisonIssue(baseline,r),/matching workload\/exact-clock profile/);}
});
test('two wrapper IDs around the same source measurement are not independent replications',async()=>{
  const l=await checkExperimentReceipt(await bundle(()=>{},'first')),r=await checkExperimentReceipt(await bundle(()=>{},'second'));
  assert.match(comparisonIssue(l,r),/same retained HFT measurements/);
});
test('retained output receipt metadata must identify the exact report length and bytes digest',async()=>{
  const r=await bundle();r.receipts[0].artifact.bytes++;
  assert.equal(hftPerformanceView(await checkExperimentReceipt(r)).status,'unavailable');
});
test('shared manifest digest checks still reject edits made without rebuilding the bundle',async()=>{
  const r=await bundle();r.manifest.body.parameters.hftPerformanceContext.profile.messages=1;
  await assert.rejects(checkExperimentReceipt(r),/manifest_digest_mismatch/);
});
