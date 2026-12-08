// Consumer-only observations. Never imports publication preparation or signal replay.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {momentumAdjustmentView} from "../src/lib/m8/momentum-adjustments.ts";
const data=JSON.parse(readFileSync(new URL("../src/lib/m8/momentum-adjustments.json",import.meta.url)));
const reference=JSON.parse(readFileSync(new URL("../../../evaluation/fixtures/gfm68-adjustment-reader-reference.json",import.meta.url)));
const observations=[];
const summary=v=>v.status==="unavailable"?v:{status:v.status,reason:v.reason,selectedId:v.record.id,source:v.record.source,
  configurationSha256:v.record.configurationSha256,adjustmentSnapshotSha256:v.record.adjustmentSnapshotSha256,
  adjustmentVersion:v.adjustmentVersion,admission:v.admission,rows:v.rows};
for(const r of data.records){
  const v=await momentumAdjustmentView(data,r.id),expected=r.kind==="study"?"bound":"incomplete";
  observations.push({id:r.id,expectedStatus:expected,observed:summary(v),matches:v.status===expected});
}
for(const control of ["missing-adjustments","changed-adjustment","missing-result"]){
  const r=structuredClone(data.records.find(r=>r.id==="attempt-2:p3"));
  if(control==="missing-adjustments")r.adjustments=null;
  if(control==="changed-adjustment")r.adjustments[0].exDate="2099-01-01";
  const v=await momentumAdjustmentView(data,control==="missing-result"?"missing":r.id,r);
  const expected=control==="missing-adjustments"?"incomplete":"unavailable";
  observations.push({control,expectedStatus:expected,observed:summary(v),matches:v.status===expected});
}
const independentChecks=[];
for(const c of reference.checks){
  const v=await momentumAdjustmentView(data,c.record),r=v.rows.find(r=>r.id===c.security);
  const values={rawStart:r.rawStart?.close,rawEnd:r.rawEnd?.close,...r.trace,
    effectiveDate:r.delistDate??r.trace?.applicableActions[0]?.effectiveDate,ranked:r.pricePosition!==null,
    terminalEntry:r.terminal?.entryAdjustedPrice,terminalExit:r.terminal?.exitAdjustedPrice,terminalReturn:r.terminal?.return,
    exclusion:r.excludedReasons[0],recordedReturn:r.recordedReturn?r.recordedReturn.numerator+"/"+r.recordedReturn.denominator:null,
    economicAdjustmentQualification:r.adjustmentQualification};
  for(const [field,expected] of Object.entries(c.expected))independentChecks.push({record:c.record,security:c.security,field,expected,
    observed:values[field],matches:expected===values[field]});
}
if([...observations,...independentChecks].some(x=>!x.matches))throw new Error("Consumer or independent rational reference mismatch");
const report={schemaVersion:"gefi.momentum-reader-observations.v1",scope:reference.scope,
  sourceRevision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),
  sourceTreeDirty:!!execFileSync("git",["status","--porcelain"],{encoding:"utf8"}),
  command:"node --import ./scripts/ts-extension-hook.mjs scripts/record-momentum-adjustments.mjs",
  runtime:process.version,platform:process.platform,arch:process.arch,signalReplayCalls:0,publicationCheckCalls:0,
  sources:data.sources,observations,independentChecks};
const out=new URL("../../../evaluation/results/gfm68-adjustment-reader/reader-observations.json",import.meta.url);
mkdirSync(new URL(".",out),{recursive:true});writeFileSync(out,JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify({states:observations.length,matchedStates:observations.filter(x=>x.matches).length,
  independentChecks:independentChecks.length,matchedChecks:independentChecks.filter(x=>x.matches).length,signalReplayCalls:0,publicationCheckCalls:0}));
