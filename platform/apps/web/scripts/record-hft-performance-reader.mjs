// Readback only: no workload generation, producer call or latency measurement.
import { mkdirSync,writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fixtures,reference } from './hft-performance-fixture.mjs';
import { checkExperimentReceipt,comparisonIssue } from '../src/lib/m8/experiment-receipt.ts';
import { hftPerformanceView } from '../src/lib/m8/hft-performance-receipt.ts';
const rows=[];const expected=['bound','incomplete','unavailable','unavailable'];
for(const [i,f] of (await fixtures()).entries()){
  const receipt=await checkExperimentReceipt(f.bundle);const view=hftPerformanceView(receipt);
  if(view.status!==expected[i])throw new Error('unexpected HFT reader state');
  rows.push({id:f.id,expected:expected[i],observed:view.status,matches:true,receipt,view,
    comparison:f.baseline?comparisonIssue(await checkExperimentReceipt(f.baseline),receipt):null});
}
const platform=new URL('../../../',import.meta.url);const dir=new URL('evaluation/results/gfm66-performance-reader/',platform);mkdirSync(dir,{recursive:true});
writeFileSync(new URL('reader-observations.json',dir),JSON.stringify({schema:'gefi.gfm66.performance-reader-observations.v1',
  scope:'synthetic_transport_of_retained_Linux_diagnostics_not_authorized_admission_or_fresh_measurement',
  readerSourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:platform,encoding:'utf8'}).trim(),recordedAt:new Date().toISOString(),readerRuntime:process.version,
  originalReference:reference,loadCalls:0,measurementCalls:0,rows},null,2)+'\n');
console.log(JSON.stringify({controls:rows.length,matched:rows.length,loadCalls:0,measurementCalls:0}));
