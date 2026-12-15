import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { DOMAIN_VERSION, bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import { buildManifest, ManifestRepository } from "@gefi/schemas/domain/manifests";
import { EvidenceRepository } from "@gefi/schemas/domain/evidence";
import { readConvertibleReceipt } from "../../../web/src/lib/m8/convertible-terms.ts";
const root=new URL("../../../../../",import.meta.url);
const fixture=JSON.parse(readFileSync(new URL("../../../web/src/lib/m8/fixtures/convertible-retained-terms-v1.json",import.meta.url)));
const clone=v=>JSON.parse(JSON.stringify(v));
const hash=v=>bytesDigest(new TextEncoder().encode(canonical(v)));
const scope={tenantId:"synthetic-terms-tenant",projectId:"synthetic-terms-project"};
const admission={subjectId:"synthetic-terms-reader",tenantId:scope.tenantId,projectIds:[scope.projectId],permissions:["runs:read","runs:write","evidence:read","evidence:write"]};
const startedAt=new Date().toISOString();
async function bundle(index=0,change){
  const c=clone(fixture.cases[index]);await change?.(c.parameters);
  const runs=new ManifestRepository(), evidence=new EvidenceRepository(runs),source=readFileSync(new URL("../../../web/src/lib/m8/convertible-terms.ts",import.meta.url));
  const manifest=await buildManifest({schemaVersion:DOMAIN_VERSION,scope,modelDefinitionId:"model-convertible-arbitrage-modeler",modelVersionId:"convertible-arb-1_0_0",
    sourceRevision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),sourceDigest:await bytesDigest(source),environmentDigest:await digest("environment",{node:process.version}),
    engine:{id:"convertible-terms-fixture-reader",sha256:await bytesDigest(source),bytes:source.length,mediaType:"text/typescript"},datasets:[],transforms:[],numericalSemanticsId:"convertible-retained-terms-v1",
    parameters:{scope:"synthetic_terms_readback_not_pricing",convertibleTerms:c.parameters},policies:[await hash(fixture.assumptions)],requestedAssurance:"none",
    ceilings:{cpuSeconds:5,memoryBytes:134217728,wallSeconds:10,artifactBytes:1048576,gpuCount:0,spendingMicros:"0"}});
  await runs.admit(admission,clone(manifest));
  const attempt={id:"terms-attempt-"+c.id,runId:"terms-run-"+c.id,manifestId:manifest.manifestId,parentAttemptId:null,createdAt:startedAt};runs.attempt(admission,clone(attempt));
  const content=new TextEncoder().encode(canonical({format:fixture.format,case:c.id,parameters:c.parameters}));
  const output={id:"terms-output-"+c.id,scope,runId:attempt.runId,attemptId:attempt.id,manifestId:manifest.manifestId,modelVersionId:manifest.body.modelVersionId,
    createdAt:new Date().toISOString(),artifact:{id:"terms-fixture-"+c.id,sha256:await bytesDigest(content),bytes:content.length,mediaType:"application/json"}};
  await runs.recordOutput(admission,clone(output),content);
  const plan={schemaVersion:DOMAIN_VERSION,id:"GF-M59-TERMS-READBACK",version:c.id,scope,manifestId:manifest.manifestId,
    criteria:[{id:"fixture-bound",metricId:"fixture-bound",unit:"indicator",operator:"eq",threshold:1,description:"Synthetic metadata check only; no pricing, Greeks, paper P&L or empirical execution."}],requiredArtifactRoles:["synthetic_terms_fixture"],requiredSuite:false};
  const criteriaDigest=await evidence.registerPlan(admission,clone(plan));
  const unavailable=c.parameters.records.find(r=>r.versionId===c.parameters.selectedTerms.versionId)?.conversionRatio.state==="unknown",status=unavailable?"inconclusive":"passed";
  const result={schemaVersion:DOMAIN_VERSION,id:"terms-result-"+c.id,experimentId:plan.id,experimentVersion:plan.version,scope,manifestId:manifest.manifestId,attemptId:attempt.id,parentAttemptId:null,
    wire:{schemaVersion:"gefi.contracts.v1",runId:attempt.runId,sourceRevision:manifest.body.sourceRevision,status,reason:"Synthetic/reference terms readback check. No financial producer execution; empirical GF-M59 not_run."},
    environmentDigest:manifest.body.environmentDigest,dataVersions:[],configurationDigest:await digest("configuration",manifest.body.parameters),criteriaDigest,
    metrics:[{id:"fixture-bound",value:unavailable?null:1,unit:"indicator",denominator:1,interval:null}],artifacts:[{role:"synthetic_terms_fixture",receiptId:output.id}],
    suite:null,processExitCode:0,startedAt,completedAt:output.createdAt,states:{computation:status,proof:"not_run",privacy:"not_run",review:"unreviewed"},limitations:fixture.assumptions};
  await evidence.ingest(admission,clone(result));
  return clone({manifest:runs.get(admission,manifest.manifestId),plan,result:evidence.get(admission,result.id),attempt,receipts:[runs.receipt(admission,output.id)]});
}
async function rehashTerms(p){p.selectedTerms.sha256=await hash(p.records.find(r=>r.versionId===p.selectedTerms.versionId));}
async function rebind(b,body){b.manifest=await buildManifest(body);b.plan.manifestId=b.result.manifestId=b.attempt.manifestId=b.receipts[0].manifestId=b.manifest.manifestId;b.receipts[0].modelVersionId=body.modelVersionId;b.result.configurationDigest=await digest("configuration",body.parameters);}

test("five frozen term records round-trip through shared reference admission and the existing result reader",async()=>{
  const outputs=[];
  for(let i=0;i<fixture.cases.length;i++){
    const b=await bundle(i),before=canonical(b),r=await readConvertibleReceipt(JSON.parse(JSON.stringify(b))),f=fixture.cases[i],t=r.terms;
    assert.equal(t.version,f.expected.selectedVersion);assert.equal(t.effectiveDate,f.expected.effectiveText);assert.equal(t.conversionRatio,f.expected.ratioText==="Unknown"?"Unknown":f.expected.ratioText+" shares per bond");
    assert.equal(canonical(b),before);outputs.push({id:f.id,bundle:b,view:t});
  }
  if(process.env.TEST_CONVERTIBLE_TERMS_EVIDENCE_DIR){mkdirSync(process.env.TEST_CONVERTIBLE_TERMS_EVIDENCE_DIR,{recursive:true});writeFileSync(join(process.env.TEST_CONVERTIBLE_TERMS_EVIDENCE_DIR,"observed.json"),JSON.stringify({execution:{startedAt,completedAt:new Date().toISOString(),node:process.version,sourceRevision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),sourceDirty:!!execFileSync("git",["status","--porcelain"],{encoding:"utf8"}).trim()},outputs},null,2)+"\n",{flag:"wx"});}
});
test("later amendments do not replace any original conversion, coupon or effective-date assumption",async()=>{
  const b=await bundle(),t=(await readConvertibleReceipt(b)).terms;
  assert.equal(t.version,"terms-v1");assert.equal(t.effectiveDate,"2026-01-01");assert.equal(t.conversionRatio,"0 shares per bond");assert.deepEqual(t.coupons,[1,2,3,4,5].map(y=>`5 currency units per bond at +${y} years`));
  assert.deepEqual(t.amendments,[{version:"terms-v2",effectiveDate:"2026-02-01"},{version:"terms-v3",effectiveDate:"Unknown"}]);
  const a=(await readConvertibleReceipt(await bundle(1))).terms;assert.equal(a.version,"terms-v2");assert.equal(a.conversionRatio,"2 shares per bond");assert.equal(a.effectiveDate,"2026-02-01");assert.deepEqual(a.coupons,["0 currency units per bond at +1 years"]);
  assert.deepEqual((await readConvertibleReceipt(b)).terms,t);
});
test("unknown terms, true zero and a known empty coupon schedule remain distinct",async()=>{
  const zero=(await readConvertibleReceipt(await bundle(1))).terms,missing=(await readConvertibleReceipt(await bundle(2))).terms,empty=(await readConvertibleReceipt(await bundle(3))).terms;
  assert.deepEqual(zero.coupons,["0 currency units per bond at +1 years"]);assert.equal(zero.state,"known");assert.equal(missing.conversionRatio,"Unknown");assert.equal(missing.effectiveDate,"Unknown");assert.deepEqual(missing.coupons,["Unknown"]);assert.equal(missing.missing.length,3);assert.equal(missing.state,"unknown");assert.deepEqual(empty.coupons,["Known schedule: no coupon payments"]);
  const undated=(await readConvertibleReceipt(await bundle(4))).terms;assert.equal(undated.effectiveDate,"Unknown");assert.equal(undated.conversionRatio,"0 shares per bond");
});
test("each displayed coupon amount/time and conversion literal must match the recorded bond",async()=>{
  for(const change of [p=>p.recordedBond.conversionRatio="2",p=>p.recordedBond.coupons[0].amount="0",p=>p.recordedBond.coupons[0].timeYears="2",p=>p.recordedBond.coupons=[]])await assert.rejects(()=>bundle(0,change).then(readConvertibleReceipt),/disagrees/);
});
test("a current-version pointer or future-effective record cannot replace the retained version",async()=>{
  for(const change of [async p=>{p.selectedTerms.versionId="terms-v2";await rehashTerms(p);},async p=>{p.records[0].effectiveDate.value="2026-02-01";await rehashTerms(p);},async p=>{p.records[0].recordedAt="2026-01-11T00:00:00Z";await rehashTerms(p);}])await assert.rejects(()=>bundle(0,change).then(readConvertibleReceipt),/future record or effective date/);
});
test("missing version, duplicate versions, orphan/cyclic ancestry and snapshot tampering are refused",async()=>{
  for(const change of [p=>p.selectedTerms.versionId="missing",p=>p.records.push(clone(p.records[0])),p=>p.records[1].supersedes="missing",p=>p.records[0].supersedes="terms-v2",p=>p.records[0].coupons.value[0].amount="6",p=>p.records[1].securityId="foreign-security"])await assert.rejects(()=>bundle(0,change).then(readConvertibleReceipt),/Convertible terms:/);
});
test("unknown cannot be silently replaced by zero or an empty schedule",async()=>{
  for(const change of [p=>p.recordedBond.conversionRatio="0",p=>p.recordedBond.coupons=[]])await assert.rejects(()=>bundle(2,change).then(readConvertibleReceipt),/disagrees/);
});
test("missing provenance is unavailable, never a fabricated current version",async()=>{
  const b=await bundle(),body=clone(b.manifest.body);delete body.parameters.convertibleTerms;await rebind(b,body);const t=(await readConvertibleReceipt(b)).terms;
  assert.equal(t.source,"unavailable");assert.equal(t.version,"Unknown");assert.equal(t.conversionRatio,"Unknown");assert.deepEqual(t.coupons,["Unknown"]);
});
test("malformed/missing terms, units, dates and numeric coercions are refused",async()=>{
  for(const change of [p=>delete p.records[0].conversionRatio,p=>p.records[0].conversionRatio.value=0,p=>p.records[0].coupons.value[0].amount="-1",p=>p.records[0].effectiveDate.value="2026-02-30",p=>p.records[0].coupons.unit="percent",p=>p.records[0].coupons.value[0].timeYears="0"])await assert.rejects(()=>bundle(0,change).then(readConvertibleReceipt));
});
test("shared configuration, model and attempt mismatch checks precede projection",async()=>{
  const b=await bundle();b.manifest.body.parameters.convertibleTerms.recordedBond.conversionRatio="2";await assert.rejects(()=>readConvertibleReceipt(b),/manifest_digest_mismatch/);
  const other=await bundle();other.attempt.id="foreign";await assert.rejects(()=>readConvertibleReceipt(other),/attempt history/);
  const version=await bundle(),body=clone(version.manifest.body);body.modelVersionId="other-version";await rebind(version,body);await assert.rejects(()=>readConvertibleReceipt(version),/model version/);
});
test("accepted source/declaration/example/archive pins and original term assumptions are unchanged",()=>{
  for(const [p,h] of Object.entries(fixture.sourcePins))assert.equal(createHash("sha256").update(readFileSync(new URL(p,root))).digest("hex"),h,p);
  const original=JSON.parse(readFileSync(new URL("platform/services/quant-engine/declarations/convertible-arb-1.0.0-example.json",root)));assert.equal(fixture.cases[0].parameters.recordedBond.conversionRatio,original.input.bond.conversionRatio);assert.deepEqual(fixture.cases[0].parameters.recordedBond.coupons,original.input.bond.coupons);
  assert.equal(fixture.referenceContext.report.sha256,"7ec56051a7d7d72397ea286cc3d2f7cf8074648466eb3c046fab0612d6872638");assert.equal(fixture.referenceContext.runtimeDependency,false);
});


test("the route's retained fixture pack displays exactly the verified projection without changing its old attempts",async()=>{
  const pack=JSON.parse(readFileSync(new URL("../../../web/src/lib/m8/fixtures/convertible-retained-examples-v1.json",import.meta.url)));
  assert.equal(pack.execution.sourceDirty,false);assert.equal(pack.outputs.length,5);
  for(const item of pack.outputs){const before=canonical(item);const result=await readConvertibleReceipt(item.bundle);assert.deepEqual(result.terms,item.view);assert.equal(canonical(item),before);}
});
