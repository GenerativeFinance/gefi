import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkMarketMakingCancellation, lifecycleFragment, lifecycleSummary, exact } from "../../../scripts/check-market-making-cancellation.mjs";
import { makingQuoteCancellation, readMakingArchive, makingReceiptView } from "./market-making-receipt.ts";
const spec=JSON.parse(readFileSync(new URL("../../../../../evaluation/fixtures/gfm65-cancellation-lifecycle-v1.json",import.meta.url)));
const raw=JSON.parse(readFileSync(new URL("./market-making-receipt-evidence.json",import.meta.url)));
const read=await readMakingArchive(raw);assert.equal(read.state,"available");
const clone=v=>JSON.parse(JSON.stringify(v));
const fragment=id=>lifecycleFragment(spec.cases.find(c=>c.id===id));

test("frozen independent lifecycle references and original receipt readback reconcile without scoring",async()=>{
  const r=await checkMarketMakingCancellation();assert.equal(r.status,"passed");assert.equal(r.empiricalStatus,"not_run");
  assert.equal(r.observations.length,7);assert.ok(r.checks.every(c=>c.passed));
});
test("all retained quote rows expose a trace or a never-posted refusal without changing their original fields",()=>{
  for(const r of read.archive.records.filter(r=>r.observed)){
    const v=makingReceiptView(read.archive,r.id);assert.equal(v.state,"simulated");
    assert.deepEqual(makingReceiptView(clone(read.archive),r.id),v);
    for(const q of v.quotes){
      assert.equal(q.cancellation.state,q.classification==="quote_policy_refusal"?"not_posted":"traceable",`${r.id}/${q.id}`);
      for(const [key,wanted] of Object.entries(r.observed.quotes.find(x=>x.id===q.id)))assert.deepEqual(q[key],wanted);
      if(q.cancellation.state==="traceable")assert.equal(q.cancellation.configurationSha256,r.configurationSha256);
    }
  }
});
test("pending cancellation at horizon retains a schedule and no fabricated effective cancellation",()=>{
  const r=fragment("pending-at-horizon"),trace=makingQuoteCancellation(r,"quote-A");
  assert.deepEqual(lifecycleSummary(trace),spec.cases[0].expected);
  assert.equal(trace.effectiveCancellationAt,null);assert.equal(trace.terminalFillAt,null);
  assert.equal(trace.request.evidence,"reconstructed_from_retained_input_and_fills");
  assert.equal(trace.terminalEvidence,"retained_simulator_quote_state_not_exchange_acknowledgement");
});
test("partial fill remains eligible before expiry; its refresh cannot postpone the first cancellation deadline",()=>{
  const trace=makingQuoteCancellation(fragment("partial-fill-before-effective-cancel"),"quote-A");
  assert.deepEqual(lifecycleSummary(trace),spec.cases[1].expected);assert.equal(trace.fills[0].withinLiveInterval,true);
  assert.equal(trace.fills[0].quantity,1);assert.equal(trace.request.eventSeq,2);
});
test("a full fill at the quoting horizon supersedes the pending cancellation without claiming acknowledgement",()=>{
  const trace=makingQuoteCancellation(fragment("full-fill-wins-cancel-race"),"quote-A");
  assert.deepEqual(lifecycleSummary(trace),spec.cases[2].expected);assert.equal(trace.effectiveCancellationAt,null);
});
test("horizon alone does not cancel live quotes and future tape coverage is not invented",()=>{
  const r=fragment("horizon-is-not-an-implicit-cancel");assert.deepEqual(lifecycleSummary(makingQuoteCancellation(r,"quote-A")),spec.cases[3].expected);
  r.input.horizonSeconds="10";
  // The t=1 mid now requests cancellation but the tape stops before both expiry and horizon.
  assert.equal(makingQuoteCancellation(r,"quote-A").atHorizon,"unobserved_tape_ends_before_horizon");
});
test("contradictory or missing cancellation/fill evidence refuses instead of fabricating a lifecycle",()=>{
  const source=fragment("full-fill-wins-cancel-race");
  const mutations=[
    r=>{r.observed.fills[0].time=exact("3");r.input.events[2].time="3";r.input.events[3].time="4";r.observed.quotes[0].endedAt=exact("3");},
    r=>{r.observed.quotes[0].state="cancelled";r.observed.quotes[0].unfilled=1;r.observed.fills=[];r.observed.quotes[0].endedAt=exact("2");},
    r=>{r.observed.quotes[0].state="unfilled_at_end";r.observed.quotes[0].unfilled=1;r.observed.fills=[];r.observed.quotes[0].endedAt=null;r.input.events.push({seq:5,time:"3",type:"mid"});},
    r=>{r.input.events[1].type="trade";r.observed.quotes[0].state="cancelled";r.observed.quotes[0].unfilled=1;r.observed.fills=[];r.observed.quotes[0].endedAt=exact("2");},
    r=>delete r.observed.quotes[0].postedAt,
    r=>{r.observed.quotes[0].endedAt=null;},
    r=>{r.observed.fills[0].quantity=2;},
    r=>{r.input.events[1].time="0";},
    r=>{r.observed.fills[0].time=exact("1.5");},
    r=>{r.observed.quotes[0].state="rejected_self_cross";},
    r=>{r.observed.quotes=[];},
  ];
  for(const [i,mutate] of mutations.entries()){const r=clone(source);mutate(r);assert.equal(makingQuoteCancellation(r,"quote-A").state,"unavailable",`control${i}`);}
});
test("missing simulation, latency or selected quote remain unavailable and inputs remain unchanged",()=>{
  const r=fragment("pending-at-horizon"),before=JSON.stringify(r);
  makingQuoteCancellation(r,"quote-A");assert.equal(JSON.stringify(r),before);
  assert.equal(makingQuoteCancellation(r,"absent").state,"unavailable");
  r.observed=null;assert.equal(makingQuoteCancellation(r,"quote-A").state,"unavailable");
  const noLatency=fragment("pending-at-horizon");noLatency.input.variants=[];assert.equal(makingQuoteCancellation(noLatency,"quote-A").state,"unavailable");
});
test("zero latency records immediate cancellation, while clocks above the JS safe integer remain exact",()=>{
  const immediate=fragment("pending-at-horizon");immediate.input.variants[0].cancelLatencySeconds="0";
  immediate.observed.quotes[0].state="cancelled";immediate.observed.quotes[0].endedAt=exact("1");
  const now=makingQuoteCancellation(immediate,"quote-A");assert.equal(lifecycleSummary(now).effectiveAt,"1");
  assert.equal(now.atHorizon,"cancelled");
  const wide=fragment("pending-at-horizon"),origin=9007199254740993n;
  for(const e of wide.input.events)e.time=(origin+BigInt(e.time)).toString();
  wide.input.horizonSeconds=(origin+2n).toString();wide.observed.quotes[0].postedAt=exact(origin.toString());
  const trace=makingQuoteCancellation(wide,"quote-A");
  assert.equal(lifecycleSummary(trace).createdAt,"9007199254740993");
  assert.equal(lifecycleSummary(trace).requestAt,"9007199254740994");
  assert.equal(lifecycleSummary(trace).scheduledAt,"9007199254740996");assert.equal(trace.atHorizon,"pending_cancellation");
});
