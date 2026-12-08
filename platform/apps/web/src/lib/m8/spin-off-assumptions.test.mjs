import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSpinOffAssumptions } from "../../../scripts/build-spin-off-assumptions.mjs";
import { readSpinOffAssumptions } from "./spin-off-assumptions.ts";
const raw=JSON.parse(readFileSync(new URL("./spin-off-assumptions-evidence.json",import.meta.url)));
const expected=JSON.parse(readFileSync(new URL("../../../../../evaluation/fixtures/gfm25-opposing-assumptions-v1.json",import.meta.url)));
const clone=x=>JSON.parse(JSON.stringify(x));
test("explanation reuses exact retained sources and refuses a missing or altered source",()=>{
  assert.deepEqual(buildSpinOffAssumptions(),raw);
  assert.throws(()=>buildSpinOffAssumptions(()=>Buffer.from("{}")),/separation_source_mismatch/);
  assert.throws(()=>buildSpinOffAssumptions(()=>{throw new Error("missing")}),/missing/);
});
test("independent comparison preserves exact opposite movements and entity cash values",async()=>{
  const read=await readSpinOffAssumptions(raw);assert.equal(read.state,"available");
  const p=read.data;assert.equal(p.before.id,expected.beforeId);assert.equal(p.after.id,expected.afterId);
  assert.deepEqual(p.before.facts,expected.before);assert.deepEqual(p.after.facts,expected.after);
  for(const [key,wanted] of Object.entries(expected.delta))assert.equal(read.delta[key],wanted);
  assert.equal(p.currency,"USD");assert.equal(p.minorDigits,2);
  assert.equal(read.decision,"review_named_assumptions_not_approval_or_execution");
});
test("the allocation-only retained control changes no cash; cost release is a separate named assumption",async()=>{
  const {data:p}=await readSpinOffAssumptions(raw);
  assert.equal(p.before.basis,"usage");assert.deepEqual(p.before.drivers,["1","2"]);
  assert.equal(p.after.basis,"revenue");assert.deepEqual(p.after.drivers,["600","400"]);
  assert.equal(p.referenceFacts.parentCashMinor,p.before.facts.parentCashMinor);
  assert.equal(p.referenceFacts.spinCashMinor,p.before.facts.spinCashMinor);
  assert.equal(p.after.allocationEvidence,"inherited_unchanged_reference_inputs_and_output");
  assert.equal(p.after.releasePointer,"/cases/10/itPool");
  assert.equal(BigInt(p.after.facts.parentCashMinor)-BigInt(p.referenceFacts.parentCashMinor),10n);
  assert.equal(p.transitionFeeMinor,"20");assert.equal(p.combinedResidualMinor,"0");
});
test("cash and historical pool reconcile without charging the stranded subset twice",async()=>{
  const {data:p}=await readSpinOffAssumptions(raw);
  for(const f of [p.before.facts,p.after.facts]){
    assert.equal(BigInt(f.parentAllocationMinor)+BigInt(f.spinAllocationMinor),100n);
    assert.equal(BigInt(f.parentCashMinor)+BigInt(f.spinCashMinor),BigInt(f.combinedCashMinor));
    assert.ok(BigInt(f.parentStrandedMinor)<=BigInt(f.parentCostMinor));
  }
  assert.equal(600n-300n-60n-5n+20n,BigInt(p.after.facts.parentCashMinor));
});
test("missing assumptions, changed result, source, currency or version stay unavailable",async()=>{
  for(const mutate of [r=>delete r.payload.after.releasePointer,r=>r.payload.after.facts.parentCashMinor="245",
    r=>r.payload.currency="EUR",r=>r.payload.minorDigits=0,r=>r.payload.after.id="other-result",
    r=>r.payload.producerVersion="spin-off-2.0.0",r=>delete r.payload.sources.appendix,
    r=>r.payload.sources.appendix.sha256="0".repeat(64)]){
    const x=clone(raw);mutate(x);assert.equal((await readSpinOffAssumptions(x)).state,"unavailable");
  }
  assert.equal((await readSpinOffAssumptions(null)).state,"unavailable");
});
test("serialization and reading leave original receipts and exact immutable values unchanged",async()=>{
  const before=JSON.stringify(raw);const a=await readSpinOffAssumptions(raw),b=await readSpinOffAssumptions(clone(raw));
  assert.deepEqual(a,b);assert.equal(JSON.stringify(raw),before);assert.ok(Object.isFrozen(a.data));
});
