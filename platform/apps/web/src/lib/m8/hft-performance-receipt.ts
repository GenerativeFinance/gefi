import { z } from "zod";
import { canonical } from "@gefi/schemas/domain/common";
import type { ExperimentReceipt } from "./experiment-receipt";
import reference from "./hft-performance-reference.json";
const sha=z.string().regex(/^[a-f0-9]{64}$/);
const environment=z.object({python:z.string().min(1),implementation:z.string().min(1),system:z.string().min(1),release:z.string().min(1),machine:z.string().min(1)}).strict();
const context=z.object({schemaVersion:z.literal("gefi.hft-performance-context.v1"),
  profile:z.object({id:z.string(),clockMode:z.string(),messages:z.number().int(),samples:z.number().int(),delays:z.array(z.string()),sampleDelayRows:z.number().int(),
    clockOriginNs:z.string().regex(/^\d+$/),sequenceOrigin:z.string().regex(/^\d+$/),estimatedWorkUnits:z.number().int(),depthLevels:z.number().int(),hawkes:z.null()}).strict(),
  producerVersion:z.string(),inputSha256:sha,deterministicArtifactSha256:sha,reportSha256:sha,originalAttempt:z.string(),environment}).strict();

export const hftEnvironmentClass=(e:z.infer<typeof environment>)=>`${e.implementation} ${e.python} / ${e.system} ${e.release} / ${e.machine}`;
export function hftPerformanceView(receipt:ExperimentReceipt){
  const b=receipt.manifest.body;
  if(b.modelDefinitionId!=="model-hft-signal-research-engine" && !b.parameters.hftPerformanceContext)return null;
  try{
    const c=context.parse(b.parameters.hftPerformanceContext);
    if(b.modelDefinitionId!=="model-hft-signal-research-engine"||b.modelVersionId!=="l2-replay-exact-clock-1_0_0"||b.engine.sha256!==reference.producerSha256
      ||c.producerVersion!==reference.producerVersion||b.numericalSemanticsId!=="hft-exact-clock-performance-readback-v1")throw new Error("Unsupported HFT producer or performance method identity.");
    if(canonical(c.profile)!==canonical(reference.profile)||c.inputSha256!==reference.inputSha256||c.deterministicArtifactSha256!==reference.artifactSha256
      ||c.reportSha256!==reference.pins.report.sha256||c.originalAttempt!==reference.originalAttempt)throw new Error("The workload, exact-clock profile or retained benchmark identity differs from #815.");
    if(canonical(c.environment)!==canonical(reference.performance.environment)||b.environmentDigest!==reference.environmentDigest)
      throw new Error("The reported runtime/environment class differs from the retained Linux measurement. Its performance is unavailable here.");
    const expected=[
      {id:"input-events",value:432,unit:"events",denominator:null},
      {id:"adapter-median-wall",value:reference.performance.medianWallNs,unit:"nanoseconds",denominator:3},
      {id:"adapter-throughput",value:reference.performance.inputEventsPerSecond.value,unit:"input events/second",denominator:432},
      {id:"process-peak-rss",value:reference.performance.memory.peakRssBytes,unit:"bytes",denominator:1},
    ];
    const metrics=receipt.result.metrics;
    if(metrics.some(m=>!expected.some(x=>x.id===m.id)))throw new Error("A metric is not part of the retained #815 performance report.");
    const missing=expected.filter(e=>!metrics.some(m=>m.id===e.id&&m.value!==null)).map(x=>x.id);
    for(const m of metrics){const e=expected.find(x=>x.id===m.id)!;
      if(m.unit!==e.unit||m.denominator!==e.denominator||(m.value!==null&&m.value!==e.value)||m.interval!==null)
        throw new Error("A reported performance value, unit or population does not match the retained measurement.");}
    const output=receipt.receipts.find(x=>receipt.result.artifacts.some(a=>a.role==="benchmark-report"&&a.receiptId===x.id));
    if(!output||output.artifact.sha256!==reference.pins.report.sha256||output.artifact.bytes!==reference.reportBytes)throw new Error("The retained benchmark report receipt metadata is missing or mismatched.");
    return {status:missing.length?"incomplete" as const:"bound" as const,context:c,environmentClass:hftEnvironmentClass(c.environment),missing,
      wallNs:metrics.find(m=>m.id==="adapter-median-wall")?.value??null,peakRssBytes:metrics.find(m=>m.id==="process-peak-rss")?.value??null,
      throughput:metrics.find(m=>m.id==="adapter-throughput")?.value??null,
      archivedTrials:reference.performance.throughput.map(x=>x.wallNs),empiricalStatus:reference.empiricalStatus,
      reportSha256:c.reportSha256,supportsComparison:missing.length===0};
  }catch(e){return {status:"unavailable" as const,reason:e instanceof z.ZodError?"HFT workload, exact-clock mode, runtime or environment context is missing or invalid.":e instanceof Error?e.message:"HFT performance context unavailable.",supportsComparison:false};}
}
export function hftPerformanceComparison(left:ExperimentReceipt,right:ExperimentReceipt){
  const l=hftPerformanceView(left),r=hftPerformanceView(right);if(!l&&!r)return null;
  const lc=context.safeParse(left.manifest.body.parameters.hftPerformanceContext),rc=context.safeParse(right.manifest.body.parameters.hftPerformanceContext);
  if(lc.success&&rc.success&&canonical(lc.data.environment)!==canonical(rc.data.environment))return "HFT measurements from different runtime/environment classes cannot be pooled or compared as the same performance profile.";
  if(l?.status!=="bound"||r?.status!=="bound")return "HFT comparison requires a matching workload/exact-clock profile and complete timing/resource coverage in both receipts.";
  if(l.reportSha256===r.reportSha256)return "Both wrappers reference the same retained HFT measurements; they are not independent performance runs.";
  return null;
}
