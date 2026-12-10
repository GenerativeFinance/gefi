// Read-only contract exercise. No producer, replay, scorer or order imports.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { readMakingArchive, makingQuoteCancellation, makingExact } from "../src/lib/m8/market-making-receipt.ts";
const root=new URL("../../../../",import.meta.url);
const hash=b=>createHash("sha256").update(b).digest("hex");
const pins={
  fixture:["platform/evaluation/fixtures/gfm65-cancellation-lifecycle-v1.json","7acf9795bf51058c30eeeab6289a5b0f8f3a50bdd2990bab220b92bba564627b"],
  extract:["platform/apps/web/src/lib/m8/market-making-receipt-evidence.json","85a68347dccff271fe24b2dc86de403708538d5e840a3fea212a5f201a76383d"],
  report:["platform/evaluation/results/gfm65-paper-quoting-v1.json","e9d6294b720f39f2cca10f5d2c9b1c6be374608ce52ebe5440b18b6e3569534b"],
};
export const exact=s=>{const [whole,decimal=""]=s.split(".");return {exact:{numerator:whole+decimal,denominator:"1"+"0".repeat(decimal.length)}};};
const text=r=>r===null?null:makingExact(r);
export function lifecycleSummary(trace){
  assert.equal(trace.state,"traceable");
  return {createdAt:text(trace.createdAt),requestAt:trace.request?text(trace.request.time):null,requestEventSeq:trace.request?.eventSeq??null,
    scheduledAt:text(trace.scheduledEffectiveAt),effectiveAt:text(trace.effectiveCancellationAt),terminalFillAt:text(trace.terminalFillAt),
    atHorizon:trace.atHorizon,atTapeEnd:trace.atTapeEnd,fillTimes:trace.fills.map(f=>text(f.time))};
}
/** Explicitly unadmitted temporal fragments, not invented financial producer outputs. */
export function lifecycleFragment(c){
  return {variant:"touch",configurationSha256:hash(JSON.stringify(c)),
    input:{horizonSeconds:c.horizon,variants:[{id:"touch",cancelLatencySeconds:c.latency}],
      events:c.events.map(([time,type],i)=>({seq:i+1,time,type}))},
    observed:{quotes:[{id:c.quote.id,size:c.quote.size,unfilled:c.quote.remaining,postedAt:exact(c.quote.posted),state:c.quote.state,
      endedAt:c.quote.ended===null?null:exact(c.quote.ended)}],
      fills:c.fills.map(f=>({...f,time:exact(f.time)}))}};
}
export async function checkMarketMakingCancellation(){
  const sources={},inputs={},checks=[],observations=[];
  const check=(label,expected,observed)=>{assert.deepEqual(observed,expected,label);checks.push({label,expected,observed,passed:true});};
  for(const [key,[path,sha256]] of Object.entries(pins)){
    const bytes=readFileSync(new URL(path,root));check(`${key}/sha256`,sha256,hash(bytes));
    sources[key]={path,sha256,bytes:bytes.length};inputs[key]=JSON.parse(bytes);
  }
  const read=await readMakingArchive(inputs.extract);check("pinned-reader-state","available",read.state);
  for(const c of inputs.fixture.cases){
    const fragment=lifecycleFragment(c),before=JSON.stringify(fragment);
    const trace=makingQuoteCancellation(fragment,c.quote.id),summary=lifecycleSummary(trace);
    for(const [field,wanted] of Object.entries(c.expected))check(`${c.id}/${field}`,wanted,summary[field]);
    check(`${c.id}/immutable`,before,JSON.stringify(fragment));
    observations.push({id:c.id,scope:inputs.fixture.scope,trace});
  }
  for(const c of inputs.fixture.retainedReferences){
    const record=read.archive.records.find(r=>r.id===c.recordId);
    const original=inputs.report.runs[record.caseId][record.variant].observed;
    check(`${c.recordId}/${c.quoteId}/original-quote`,original.quotes.find(q=>q.id===c.quoteId),record.observed.quotes.find(q=>q.id===c.quoteId));
    const trace=makingQuoteCancellation(record,c.quoteId),summary=lifecycleSummary(trace);
    for(const [field,key] of Object.entries({created:"createdAt",request:"requestAt",scheduled:"scheduledAt",effective:"effectiveAt",fill:"terminalFillAt",atHorizon:"atHorizon"}))
      if(Object.hasOwn(c,field))check(`${c.recordId}/${c.quoteId}/${field}`,c[field],summary[key]);
    check(`${c.recordId}/${c.quoteId}/request-provenance`,"reconstructed_from_retained_input_and_fills",trace.request.evidence);
    observations.push({recordId:c.recordId,quoteId:c.quoteId,scope:"retained_817_synthetic_record",sourcePointer:record.sourcePointer,trace});
  }
  for(const [key,[path,sha256]] of Object.entries(pins))check(`${key}/unchanged-after-read`,sha256,hash(readFileSync(new URL(path,root))));
  return {status:"passed",scope:"synthetic_cancellation_contract_readback_not_new_paper_run_or_admission",checked:checks.length,
    fixtureRegistration:"9a82d324",sourceRevision:execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(),node:process.version,
    empiricalStatus:"not_run",sources,observations,checks};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await checkMarketMakingCancellation(),null,2));
