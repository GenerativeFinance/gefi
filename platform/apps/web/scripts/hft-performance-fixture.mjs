// Frozen reader fixtures only; never imports the benchmark, generator or producer.
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildManifest } from '@gefi/schemas/domain/manifests';
import { digest } from '@gefi/schemas/domain/common';
const json=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)));
const root=new URL('../../../',import.meta.url);
const domain=json('../../../domain/examples/experiment-evidence.v1.json');
const run=json('../../../domain/examples/run-manifest.v1.json');
const pins={
  protocol:{path:'evaluation/protocols/gfm66-exact-clock-benchmark-v1.json',sha256:'ec83ce34f4b96d808c16a8827cb3fbf78e771ee8b7fa00c6f1b0432fc705c322'},
  report:{path:'evaluation/results/gfm66-exact-clock-benchmark-v1.json',sha256:'47495d25019746e872cc798d9166bb65120bd5fa627b664e6f711cbb57d77c9a'},
};
export function frozen(){
  const loaded=Object.fromEntries(Object.entries(pins).map(([key,s])=>{const bytes=readFileSync(new URL(s.path,root));
    if(createHash('sha256').update(bytes).digest('hex')!==s.sha256)throw new Error('hft_source_mismatch:'+key);return[key,{bytes,json:JSON.parse(bytes)}];}));
  const p=loaded.protocol.json,r=loaded.report.json;
  if(r.protocolSha256!==pins.protocol.sha256)throw new Error('hft_protocol_binding');
  for(const [name,sha] of Object.entries(p.producer.filesSha256))if(createHash('sha256').update(readFileSync(new URL('services/quant-engine/gefi_quant/'+name,root))).digest('hex')!==sha)throw new Error('hft_producer_source_mismatch:'+name);
  return {pins,revision:'f4cc139110e33f23bc9ac4c0c64daf36b5961383',reportBytes:loaded.report.bytes.length,
    producerVersion:p.producer.version,producerSha256:p.producer.filesSha256['hft_exact_clock.py'],
    originalAttempt:r.attemptId,registration:r.registrationCommit,originalStatus:r.status,empiricalStatus:r.empiricalStatus,
    inputSha256:r.deterministic.inputSha256,artifactSha256:r.deterministic.artifactSha256,
    profile:{id:'gfm66-exact-clock-benchmark-v1',clockMode:'canonical_decimal_string_nanoseconds',messages:r.measured.messageCount,
      samples:p.population.sampleBlocks.length*p.population.sampleOffsetsNs.length,delays:p.population.observationDelaysNs,
      sampleDelayRows:r.measured.sampleDelayRows,clockOriginNs:p.population.clockOriginNs,sequenceOrigin:p.population.sequenceOrigin,
      estimatedWorkUnits:r.deterministic.baseWorkUnits,depthLevels:p.population.depthLevels,hawkes:p.population.hawkes},
    performance:r.performance};
}
export const reference=frozen();
reference.environmentDigest=await digest('environment',reference.performance.environment);
export async function bundle(edit=()=>{},id='baseline',unmeasured=false){
  const body=structuredClone(run.manifest.body);
  body.sourceRevision=reference.revision;body.modelDefinitionId='model-hft-signal-research-engine';body.modelVersionId='l2-replay-exact-clock-1_0_0';
  body.sourceDigest=await digest('source',{producerVersion:reference.producerVersion,producerSha256:reference.producerSha256,protocolSha256:reference.pins.protocol.sha256});
  body.engine={id:'l2-replay-exact-clock-1_0_0',sha256:reference.producerSha256,bytes:readFileSync(new URL('services/quant-engine/gefi_quant/hft_exact_clock.py',root)).length,mediaType:'text/x-python'};
  body.numericalSemanticsId='hft-exact-clock-performance-readback-v1';body.environmentDigest=reference.environmentDigest;
  body.ceilings.artifactBytes=1024*1024;body.ceilings.memoryBytes=2**30;body.datasets=[];
  body.parameters={fixturePurpose:'synthetic_reader_transport_only_not_authorized_run',hftPerformanceContext:{schemaVersion:'gefi.hft-performance-context.v1',
    profile:structuredClone(reference.profile),producerVersion:reference.producerVersion,inputSha256:reference.inputSha256,
    deterministicArtifactSha256:reference.artifactSha256,reportSha256:reference.pins.report.sha256,
    originalAttempt:reference.originalAttempt,environment:structuredClone(reference.performance.environment)}};
  edit(body);
  const manifest=structuredClone(await buildManifest(body));
  const plan=structuredClone(domain.plan);
  plan.id='gfm66-reader-transport';plan.manifestId=manifest.manifestId;plan.requiredSuite=false;plan.requiredArtifactRoles=['benchmark-report'];
  plan.criteria=[{id:'workload-count',metricId:'input-events',unit:'events',operator:'eq',threshold:432,description:'Reader transport retains the fixed synthetic workload, not a performance threshold'}];
  const result=structuredClone(domain.result);result.id='hft-reader-'+id;result.experimentId=plan.id;result.manifestId=manifest.manifestId;
  result.configurationDigest=await digest('configuration',body.parameters);result.environmentDigest=body.environmentDigest;result.wire.sourceRevision=body.sourceRevision;
  result.criteriaDigest=await digest('criteria',plan.criteria);result.dataVersions=[];
  result.limitations=['Synthetic receipt transport fixture only; IDs and timestamps are not original #815 admission evidence.',
    'Recorded #815 Linux diagnostics only, not a fresh execution, venue latency, empirical GF-M66 or current authorization.'];
  if(unmeasured)return {manifest,plan,result,attempt:null,receipts:[]};
  const p=reference.performance;
  result.wire.status='passed';result.processExitCode=0;result.states.computation='passed';result.startedAt='2026-12-08T00:00:00Z';result.completedAt='2026-12-08T00:00:01Z';
  result.attemptId='hft-reader-'+id;result.metrics=[
    {id:'input-events',value:432,unit:'events',denominator:null,interval:null},
    {id:'adapter-median-wall',value:p.medianWallNs,unit:'nanoseconds',denominator:3,interval:null},
    {id:'adapter-throughput',value:p.inputEventsPerSecond.value,unit:'input events/second',denominator:432,interval:null},
    {id:'process-peak-rss',value:p.memory.peakRssBytes,unit:'bytes',denominator:1,interval:null}];
  const receiptId='hft-report-'+id;result.artifacts=[{role:'benchmark-report',receiptId}];
  const attempt={...run.attempt,id:result.attemptId,manifestId:manifest.manifestId,createdAt:result.startedAt};
  const output={...run.receipt,id:receiptId,manifestId:manifest.manifestId,modelVersionId:body.modelVersionId,attemptId:result.attemptId,
    createdAt:result.completedAt,artifact:{id:'gfm66-retained-report',bytes:reference.reportBytes,sha256:reference.pins.report.sha256,mediaType:'application/json'}};
  return {manifest,plan,result,attempt,receipts:[output]};
}
export async function fixtures(){
  const baseline=await bundle();
  const missing=await bundle(()=>{},'missing-rss');missing.result.metrics=missing.result.metrics.filter(m=>m.id!=='process-peak-rss');
  const mismatch=await bundle(b=>{b.parameters.hftPerformanceContext.profile.clockMode='floating_point_nanoseconds';},'mismatched-profile');
  const environment={python:'3.11.16',implementation:'CPython',system:'Darwin',release:'unmeasured-control',machine:'arm64'};
  const envDigest=await digest('environment',environment);
  const other=await bundle(b=>{b.parameters.hftPerformanceContext.environment=environment;b.environmentDigest=envDigest;},'other-environment',true);
  return [{id:'baseline',label:'Retained Linux HFT diagnostic · synthetic transport',bundle:baseline},
    {id:'missing-rss',label:'Missing RSS control',bundle:missing},
    {id:'mismatched-profile',label:'Mismatched clock profile control',bundle:mismatch},
    {id:'other-environment',label:'Other environment · unmeasured control',bundle:other,baseline}];
}
if(import.meta.url===`file://${process.argv[1]}`){
  const dir=new URL('../src/lib/m8/',import.meta.url);mkdirSync(dir,{recursive:true});
  writeFileSync(new URL('hft-performance-reference.json',dir),JSON.stringify(reference,null,2)+'\n');
  writeFileSync(new URL('hft-performance-fixtures.json',dir),JSON.stringify(await fixtures(),null,2)+'\n');
  console.log(JSON.stringify({profiles:4,loadCalls:0,measurementCalls:0,environment:reference.performance.environment}));
}
