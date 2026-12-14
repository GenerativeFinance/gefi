// Retain read-only expected/observed consumer states. No numerical producer/scorer import.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { factorContributionView } from "../src/lib/m8/factor-contributions.ts";
const data=JSON.parse(readFileSync(new URL("../src/lib/m8/factor-contributions.json",import.meta.url)));
const summarize=v=>v.status==="bound"?{
  status:v.status,selectedId:v.record.id,source:v.record.source,outputSha256:v.record.outputSha256,
  configurationSha256:v.configurationSha256,weightingSha256:v.weightingSha256,policySha256:v.policySha256,
  policyVersion:v.policyVersion,requestPolicy:v.request.policy,rows:v.rows,excluded:v.result.excluded,normalisation:v.result.normalisation
}:v.status==="refused"?{status:v.status,selectedId:v.record.id,source:v.record.source,reason:v.reason}:v;
const observations=[];
for(const r of data.records){
  const expected=Object.hasOwn(r.observed,"errorCode")?"refused":"bound";
  const actual=await factorContributionView(data,r.id);
  observations.push({selectedId:r.id,expectedStatus:expected,observed:summarize(actual),matches:actual.status===expected});
}
for(const mode of ["missing","mismatched"]){
  const r=structuredClone(data.records[0]);r.source.sha256="a".repeat(64);
  const actual=await factorContributionView(data,mode==="missing"?"missing":r.id,mode==="missing"?undefined:r);
  observations.push({control:mode,expectedStatus:"unavailable",observed:summarize(actual),matches:actual.status==="unavailable"});
}
if(observations.some(x=>!x.matches))throw new Error("Factor consumer control differs from expected status");
const report={schemaVersion:"gefi.factor-consumer-observations.v1",scope:"synthetic_numerical_readback",
  sourceRevision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),
  sourceTreeDirty:!!execFileSync("git",["status","--porcelain"],{encoding:"utf8"}),
  command:"node --import ./scripts/ts-extension-hook.mjs scripts/record-factor-contributions.mjs",
  node:process.version,environment:{platform:process.platform,arch:process.arch},producerCalls:0,walkForwardScorings:0,
  runnerSha256:createHash("sha256").update(readFileSync(new URL(import.meta.url))).digest("hex"),
  studies:data.studies,sources:data.sources,observations};
const out=new URL("../../../evaluation/results/gfm67-contribution-policy/reader-observations.json",import.meta.url);
mkdirSync(new URL(".",out),{recursive:true});
writeFileSync(out,JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify({matched:observations.length,total:observations.length,producerCalls:0,walkForwardScorings:0}));
