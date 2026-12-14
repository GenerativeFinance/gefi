import { hftPerformanceView } from "../../lib/m8/hft-performance-receipt";
import type { ExperimentReceipt } from "@/lib/m8/experiment-receipt";
export function HftPerformanceSummary({receipt}:{receipt:ExperimentReceipt}){
  const v=hftPerformanceView(receipt);if(!v)return null;
  return <section aria-label="HFT performance profile" className="col" style={{gap:10,minWidth:0}}><h3>HFT performance profile · {v.status}</h3>
    {v.status==="unavailable"?<p role="status">{v.reason} No qualified performance values are displayed.</p>:<>
      {v.status==="incomplete"&&<p role="status">Performance coverage incomplete: {v.missing.join(", ")}. Missing resource measurements are unavailable, not zero; comparison is blocked.</p>}
      <dl className="kvs"><dt>Workload / profile</dt><dd>{v.context.profile.messages} input events; {v.context.profile.samples} sample times × {v.context.profile.delays.length} delays = {v.context.profile.sampleDelayRows} sample/delay rows; depth {v.context.profile.depthLevels}; Hawkes disabled. Estimated work {v.context.profile.estimatedWorkUnits} units.</dd>
        <dt>Exact-clock mode</dt><dd>{v.context.profile.clockMode}; synthetic capture origin <code>{v.context.profile.clockOriginNs}</code> ns, sequence origin <code>{v.context.profile.sequenceOrigin}</code>.</dd>
        <dt>Recorded measurement environment</dt><dd>{v.environmentClass}</dd>
        <dt>Runtime / producer</dt><dd>{v.context.environment.implementation} {v.context.environment.python}; {v.context.producerVersion}</dd>
        <dt>Median full adapter call</dt><dd>{v.wallNs===null?"Unavailable":`${v.wallNs} nanoseconds across 3 fresh processes`}.</dd>
        <dt>Replay throughput</dt><dd>{v.throughput===null?"Unavailable":`${v.throughput} input events/second for this fixed workload`}.</dd>
        <dt>Peak process RSS</dt><dd>{v.peakRssBytes===null?"Unavailable · missing resource metric":`${v.peakRssBytes} bytes; one separate process, including interpreter and input/output`}.</dd>
        <dt>CPU time / per-event venue latency</dt><dd>Unavailable · not measured by this receipt</dd>
      </dl><p>Pinned #815 reference trials (separate from this bundle): {v.archivedTrials.join(", ")} nanoseconds. These host-specific observations measure the whole adapter call, not network or exchange latency. The recorded environment is the benchmark parent runtime; per-child environment attestations, CPU model and container identity were not supplied. Matching runtime labels alone do not establish identical hardware or statistically comparable hosts.</p>
    </>}
    <p>This is a labeled synthetic transport fixture for retained #815 diagnostics. Its wrapper IDs and timestamps do not establish historical admission or new execution. The original mechanics outcome remains passed; empirical GF-M66 remains not_run. Artifact metadata is inspected; byte verification and current access require the source service.</p>
  </section>;
}
