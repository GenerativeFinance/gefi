import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {buildMomentumAdjustments} from "../../../scripts/build-momentum-adjustments.mjs";
import {momentumAdjustmentView,momentumPriceTrace,momentumDecimal,momentumSha} from "./momentum-adjustments.ts";
const data=JSON.parse(readFileSync(new URL("./momentum-adjustments.json",import.meta.url)));
const reference=JSON.parse(readFileSync(new URL("../../../../../evaluation/fixtures/gfm68-adjustment-reader-reference.json",import.meta.url)));
const view=id=>momentumAdjustmentView(data,id);
const ratio=q=>q? q.numerator+"/"+q.denominator:null;
test("extract reproduces thirteen selected results without availability checks or signal replay",async()=>{
  assert.deepEqual(await buildMomentumAdjustments(),data);assert.equal(data.records.length,13);
});
test("independently frozen raw, split and terminal references reconcile exactly",async()=>{
  for(const c of reference.checks){
    const v=await view(c.record),r=v.rows.find(r=>r.id===c.security);
    const values={rawStart:r.rawStart?.close,rawEnd:r.rawEnd?.close,...r.trace,
      effectiveDate:r.delistDate??r.trace?.applicableActions[0]?.effectiveDate,
      ranked:r.pricePosition!==null,terminalEntry:r.terminal?.entryAdjustedPrice,terminalExit:r.terminal?.exitAdjustedPrice,
      terminalReturn:r.terminal?.return,exclusion:r.excludedReasons[0],recordedReturn:ratio(r.recordedReturn),
      economicAdjustmentQualification:r.adjustmentQualification};
    for(const [k,expected] of Object.entries(c.expected))assert.deepEqual(values[k],expected,c.record+"/"+c.security+"/"+k);
  }
});
test("split snapshot binds the exact ranking configuration and model version",async()=>{
  const v=await view("attempt-2:p3");assert.equal(v.status,"bound");
  assert.equal(v.record.modelVersion,"momentum-screener-1.0.0");
  assert.equal(v.record.configurationSha256,"18b2624f778dc66d08c2f5741e63d785182e7640aaa5d574661c67541bd9f23b");
  assert.equal(v.rows.find(r=>r.id==="SPLIT").trace.return,"4/25");
  assert.equal(v.adjustmentVersion,null);assert.equal(v.currency,null);assert.equal(v.admission,"not_admitted");
});
test("a notice in date-only input is not effective before its exDate",async()=>{
  const v=await view("attempt-1:p2"),r=v.rows.find(r=>r.id==="SPLIT");
  assert.deepEqual(r.trace.futureActions,["split-SPLIT"]);assert.equal(r.trace.startFactor,"1/1");
  assert.equal(r.trace.return,"7/50");assert.equal(v.record.outcome,"failed");
});
test("on the exDate a close is already in post-split units",()=>{
  const a=[{securityId:"S",sourceId:"split",exDate:"2026-08-15",splitRatio:"2"}];
  const r=momentumPriceTrace({date:"2026-08-14",close:"200"},{date:"2026-08-15",close:"100"},a,"S","2026-08-15");
  assert.deepEqual([r.startFactor,r.endFactor,r.adjustedStart,r.adjustedEnd,r.return],["2/1","1/1","100/1","100/1","0/1"]);
});
test("an empty split list is not authenticated coverage or a vendor adjustment version",async()=>{
  const v=await view("attempt-2:p2");assert.equal(v.record.adjustments.length,0);
  assert.match(v.rows[0].completeness,/Unavailable/);assert.equal(v.adjustmentVersion,null);
});
test("missing adjustment metadata stays visible and cannot qualify archived numeric values",async()=>{
  const r=structuredClone(data.records.find(r=>r.id==="attempt-2:p3"));r.adjustments=null;
  const v=await momentumAdjustmentView(data,r.id,r),s=v.rows.find(x=>x.id==="SPLIT");
  assert.equal(v.status,"incomplete");assert.equal(s.trace,null);assert.equal(ratio(s.recordedReturn),"4/25");
  assert.equal(s.pricePosition,r.rankings.priceOnly.indexOf("SPLIT")+1);
  assert.match(s.adjustmentQualification,/unavailable_missing/);
});
test("the actual archived missing-split reference stays negative and unqualified",async()=>{
  const v=await view("reference:missing-split-adjustment"),c=v.rows.find(x=>x.id==="C");
  assert.equal(v.status,"incomplete");assert.equal(c.trace,null);assert.equal(ratio(c.recordedReturn),"-9/20");
  assert.equal(c.adjustmentQualification,"unavailable_known_missing_split");
});
test("effective delisting removes a name rather than zeroing its momentum",async()=>{
  const before=await view("attempt-2:p4"),after=await view("attempt-2:p5");
  const a=before.rows.find(x=>x.id==="DELIST"),b=after.rows.find(x=>x.id==="DELIST");
  assert.notEqual(a.pricePosition,null);assert.equal(b.pricePosition,null);assert.equal(b.recordedReturn,null);
  assert.deepEqual(b.excludedReasons,["delisted_by_as_of"]);assert.equal(b.delistDate,"2026-10-05");
  assert.equal(b.adjustmentQualification,"unavailable_no_retained_price_window");
});
test("the later terminal label is separate from the as-of screen and exactly -4/5",async()=>{
  const v=await view("attempt-2:p4"),d=v.rows.find(x=>x.id==="DELIST");
  assert.equal(d.terminal.return,"-4/5");assert.ok(d.terminal.availableAt>v.record.cutoff);
  assert.equal(d.delistingNotice.effectiveDate,"2026-10-05");
  assert.equal(d.delistingNotice.availableAt,"2026-09-29T09:00:00Z");
});
test("missing result and another origin cannot attach to the selected ranking",async()=>{
  assert.equal((await view("missing")).status,"unavailable");
  assert.equal((await momentumAdjustmentView(data,"attempt-2:p3",data.records.find(r=>r.id==="attempt-2:p4"))).status,"unavailable");
});
test("changed split ratio, effective date or source identity is refused",async()=>{
  for(const mutate of [r=>r.adjustments[0].splitRatio="3",r=>r.adjustments[0].exDate="2026-10-01",r=>r.adjustments[0].sourceId="replacement"]){
    const r=structuredClone(data.records.find(r=>r.id==="attempt-2:p3"));mutate(r);
    assert.equal((await momentumAdjustmentView(data,r.id,r)).status,"unavailable");
  }
});
test("report substitution or changed raw boundary cannot retain a qualified ranking",async()=>{
  for(const mutate of [r=>r.source.sha256="a".repeat(64),r=>r.rows.find(x=>x.id==="SPLIT").rawEnd.close="777"]){
    const r=structuredClone(data.records.find(r=>r.id==="attempt-2:p3"));mutate(r);
    assert.equal((await momentumAdjustmentView(data,r.id,r)).status,"unavailable");
  }
});
test("both original failed and passed arms remain separately identifiable",()=>{
  assert.deepEqual([...new Set(data.records.filter(r=>r.kind==="study").map(r=>r.attempt+":"+r.outcome))],["1:failed","2:passed"]);
  assert.equal(data.admission,"not_admitted");
});
test("source notice publication data is read from retained decisions, not requalified",async()=>{
  const v=await view("attempt-2:p3"),a=v.record.adjustments[0];
  assert.equal(a.sourceRecord.recordId,"split-SPLIT");assert.equal(a.sourceRecord.auditIncluded,true);
  assert.equal(a.sourceRecord.availableAt,"2026-08-10T09:00:00Z");
  assert.equal(v.record.adapterVersion,"momentum-pit-availability-1.0.0");assert.notEqual(v.adjustmentVersion,v.record.adapterVersion);
});
test("exact decimal zero and fractional factors do not depend on float arithmetic",()=>{
  assert.deepEqual(momentumDecimal("0"),{n:0n,d:1n});
  assert.deepEqual(momentumDecimal("-0.25"),{n:-1n,d:4n});
  assert.throws(()=>momentumDecimal("NaN"),/Invalid/);
  assert.throws(()=>momentumPriceTrace({date:"2026-01-01",close:"0"},{date:"2026-02-01",close:"1"},[],"S","2026-03-01"),/positive/);
});
test("all retained records survive serialization with exact amounts and dates",async()=>{
  for(const r of data.records)assert.deepEqual(await momentumAdjustmentView(data,r.id),await momentumAdjustmentView(data,r.id,JSON.parse(JSON.stringify(r))));
});
test("readback keeps inputs immutable and rejects nonfinite metadata digests",async()=>{
  const before=JSON.stringify(data);await view("attempt-2:p3");await view("missing");assert.equal(JSON.stringify(data),before);
  await assert.rejects(momentumSha({value:NaN}),/noncanonical/);
});
