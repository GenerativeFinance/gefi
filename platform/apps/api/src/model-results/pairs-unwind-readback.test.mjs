import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, test } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import { ManifestRepository, buildManifest } from "@gefi/schemas/domain/manifests";
import { EvidenceRepository } from "@gefi/schemas/domain/evidence";
import { checkExperimentReceipt } from "../../../web/src/lib/m8/experiment-receipt.ts";
import { PAIRS_UNWIND_ROLE, UNWIND_CHECKER_SHA256, PAIRS_PRIMARY_SHA256, readPairsUnwind } from "./pairs-unwind-readback.ts";
const root=new URL("../../../../",import.meta.url);
const source=readFileSync(new URL("evaluation/gfm58_unwind_receipt.py",root));
const fixture=JSON.parse(readFileSync(new URL("evaluation/fixtures/gfm58-unwind-receipt-v1.json",root)));
const clone=v=>JSON.parse(JSON.stringify(v));
const hash=v=>bytesDigest(new TextEncoder().encode(canonical(v)));
let samples,execution;
beforeAll(()=>{
  const python=process.env.TEST_PAIRS_UNWIND_PYTHON??"python3";
  const env={...process.env,PYTHONPATH:new URL("evaluation",root).pathname};
  const result=JSON.parse(execFileSync(python,["-B",new URL("evaluation/gfm58_unwind_receipt.py",root).pathname],{env,encoding:"utf8",timeout:15000}));
  samples=result.cases;execution=result.execution;
  const wide=clone(samples[0]);wide.id="wide";wide.input.receiptId="SYN-GFM58-wide";wide.input.initialCash="100000000000000.01";
  Object.assign(wide.input.observedReceipt,{cashBalance:"100000000000009.9893",netAssetValue:"100000000000009.9893",cashMinor:"10000000000000999"});
  // This independent, hand-specified initial-cash shift checks serialization;
  // no hedge selector, primary scorer or held-out study is imported/executed.
  wide.output=JSON.parse(execFileSync(python,["-B","-c","import json,sys;from gfm58_unwind_receipt import check_unwind;print(json.dumps(check_unwind(json.load(sys.stdin))))"],
    {env,encoding:"utf8",input:JSON.stringify(wide.input),timeout:15000}));samples.push(wide);execution.completedAt=new Date().toISOString();
});
const scope={tenantId:"synthetic-unwind-tenant",projectId:"synthetic-unwind-project"};
const admission={subjectId:"synthetic-unwind-reader",tenantId:scope.tenantId,projectIds:[scope.projectId],permissions:["runs:read","runs:write","evidence:read","evidence:write"]};
/** Reference repositories and fixture identities only. The primary model slot
 * associates the check; the engine truthfully identifies this Python checker. */
async function admitted(mutate){
  const runs=new ManifestRepository(),evidence=new EvidenceRepository(runs),items=new Map();let access=admission;
  assert.equal(await bytesDigest(source),UNWIND_CHECKER_SHA256);
  for(const original of samples){
    const s=clone(original);await mutate?.(s);
    const manifest=await buildManifest({schemaVersion:DOMAIN_VERSION,scope,modelDefinitionId:"model-pairs-trading-engine",modelVersionId:"pairs-financing-ledger-1_0_0",
      sourceRevision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),sourceDigest:UNWIND_CHECKER_SHA256,
      environmentDigest:await digest("environment",{python:execution.python,platform:execution.platform,node:process.version}),
      engine:s.engineOverride??{id:"gfm58-unwind-receipt-check",sha256:UNWIND_CHECKER_SHA256,bytes:source.length,mediaType:"text/x-python"},
      datasets:[],transforms:[],numericalSemanticsId:"gfm58-unwind-receipt-v1",requestedAssurance:"none",policies:[await hash(s.input.parent)],
      parameters:{scope:"synthetic_receipt_validation_not_strategy_or_live_execution",input:s.input,referenceEvidence:s.referenceOverride??fixture.heldoutContext},
      ceilings:{cpuSeconds:10,memoryBytes:268435456,wallSeconds:15,artifactBytes:1048576,gpuCount:0,spendingMicros:"0"}});
    await runs.admit(admission,clone(manifest));
    const attempt={id:"unwind-attempt-"+s.id,runId:"unwind-run-"+s.id,manifestId:manifest.manifestId,parentAttemptId:null,createdAt:execution.startedAt};
    runs.attempt(admission,clone(attempt));
    const bytes=new TextEncoder().encode(canonical({runId:attempt.runId,attemptId:attempt.id,manifestId:manifest.manifestId,modelVersionId:manifest.body.modelVersionId,output:s.output}));
    const receipt={id:"unwind-artifact-receipt-"+s.id,scope,runId:attempt.runId,attemptId:attempt.id,manifestId:manifest.manifestId,modelVersionId:manifest.body.modelVersionId,
      createdAt:execution.completedAt,artifact:{id:"unwind-artifact-"+s.id,sha256:await bytesDigest(bytes),bytes:bytes.length,mediaType:"application/json"}};
    await runs.recordOutput(admission,clone(receipt),bytes);
    const plan={schemaVersion:DOMAIN_VERSION,id:"GF-M58-UNWIND-RECEIPT",version:s.id,scope,manifestId:manifest.manifestId,
      criteria:[{id:"receipt-reconciled",metricId:"receipt-reconciled",unit:"indicator",operator:"eq",threshold:1,
        description:"Exact supplied paper receipt reconciliation only. Residual exposure can remain open; no strategy/execution approval."}],
      requiredArtifactRoles:[PAIRS_UNWIND_ROLE],requiredSuite:false};
    const criteriaDigest=await evidence.registerPlan(admission,clone(plan));
    const result={schemaVersion:DOMAIN_VERSION,id:"unwind-result-"+s.id,experimentId:plan.id,experimentVersion:plan.version,scope,manifestId:manifest.manifestId,attemptId:attempt.id,parentAttemptId:null,
      wire:{schemaVersion:"gefi.contracts.v1",runId:attempt.runId,sourceRevision:manifest.body.sourceRevision,status:s.status,reason:"Synthetic paper receipt check; primary experiment not_run, no native staggered execution or live fill claim."},
      environmentDigest:manifest.body.environmentDigest,dataVersions:[],configurationDigest:await digest("configuration",manifest.body.parameters),criteriaDigest,
      metrics:s.metrics,artifacts:[{role:PAIRS_UNWIND_ROLE,receiptId:receipt.id}],suite:null,processExitCode:0,startedAt:execution.startedAt,completedAt:execution.completedAt,
      states:{computation:s.status,proof:"not_run",privacy:"not_run",review:"unreviewed"},
      limitations:["In-memory reference admission with synthetic identities only; no model activation, durable receipt, market/source-rights or execution permission.",
        "Receipt checker engine is distinct from the associated unchanged pairs-financing-ledger-1.0.0 joint-close producer; no hedge selection or primary scoring here.",
        "Book cash includes declared short proceeds, not withdrawable collateral. Open residual borrowing and future exit costs remain unresolved after asOf."]};
    await evidence.ingest(admission,clone(result));
    const bundle={manifest,plan,result,attempt,receipts:[receipt]};
    const ports={getResult:async(requested,id)=>{authorize(access,requested,"evidence:read");return evidence.get(access,id);},
      getRun:async(requested,id)=>{authorize(access,requested,"runs:read");if(id!==attempt.runId)throw new Error("not_found");return {manifest:runs.get(access,manifest.manifestId),attempts:runs.lineage(access,manifest.manifestId)};},
      retrieveArtifact:async(requested,id,role)=>{authorize(access,requested,"evidence:read");const ref=evidence.get(access,id).artifacts.find(a=>a.role===role);
        if(!ref)throw new Error("not_found");return {receipt:runs.receipt(access,ref.receiptId),bytes};}};
    items.set(s.id,{sample:s,bundle,ports,bytes,receipt,selection:{scope,resultId:result.id,receiptId:s.input.receiptId,asOf:s.input.marks.at(-1).at,configurationSha256:await hash(s.input)}});
  }
  return {items,runs,evidence,revoke:()=>{access={...admission,permissions:[]};}};
}

test("seven real Python receipt-check outputs round-trip through shared admission, the existing reader and model-specific cash checks",async()=>{
  const {items}=await admitted();assert.equal(items.size,7);
  for(const f of items.values()){
    const generic=await checkExperimentReceipt(clone(f.bundle)),read=await readPairsUnwind(f.ports,f.selection);
    assert.deepEqual(read.output,f.sample.output);assert.deepEqual(generic.result.metrics,f.sample.metrics);assert.equal(read.artifactSha256,await bytesDigest(f.bytes));
    if(process.env.TEST_PAIRS_UNWIND_EVIDENCE_DIR){mkdirSync(process.env.TEST_PAIRS_UNWIND_EVIDENCE_DIR,{recursive:true});
      writeFileSync(join(process.env.TEST_PAIRS_UNWIND_EVIDENCE_DIR,f.sample.id+".json"),JSON.stringify({bundle:generic,artifactContent:new TextDecoder().decode(f.bytes),readback:read},null,2)+"\n",{flag:"wx"});}
  }
});
test("each leg's own exit controls its funding/borrow clock",async()=>{
  const {items}=await admitted();
  const a=items.get("long-exits-first"),b=items.get("short-exits-first");
  const x=(await readPairsUnwind(a.ports,a.selection)).output,y=(await readPairsUnwind(b.ports,b.selection)).output;
  assert.equal(x.legs.y.fundingCost,"201/5000");assert.equal(x.legs.x.borrowCost,"97/250");
  assert.equal(y.legs.x.borrowCost,"99/500");assert.equal(y.legs.y.fundingCost,"51/625");
  assert.equal(x.legs.y.closedAt,"2028-01-03T21:00:00Z");assert.equal(x.legs.x.closedAt,"2028-01-05T21:00:00Z");
});
test("negative hedge leaves two distinct short-leg borrowing amounts",async()=>{
  const {items}=await admitted(),f=items.get("both-short-negative-hedge"),o=(await readPairsUnwind(f.ports,f.selection)).output;
  assert.equal(o.legs.y.initialQuantity,"-1");assert.equal(o.legs.x.initialQuantity,"-2");
  assert.equal(o.legs.y.borrowCost,"201/1000");assert.equal(o.legs.x.borrowCost,"97/250");assert.equal(o.bookNetPnl,"7637/2000");
});
test("residual short is visible even when its cash receipt reconciles",async()=>{
  const {items}=await admitted(),f=items.get("residual-short"),o=(await readPairsUnwind(f.ports,f.selection)).output;
  assert.equal(f.bundle.result.wire.status,"passed");assert.equal(f.bundle.result.metrics[1].value,0);assert.equal(f.bundle.result.metrics[2].value,1);
  assert.equal(o.unwindComplete,false);assert.equal(o.legs.x.remainingQuantity,"-1");assert.equal(o.legs.x.closedAt,null);
  assert.equal(o.legs.x.lastExitAt,"2028-01-04T21:00:00Z");assert.equal(o.legs.x.accrualThrough,o.asOf);
  assert.equal(o.cashBalance,"5275469/5000");assert.equal(o.openPositionValue,"-46");assert.equal(o.netAssetValue,"5045469/5000");
  assert.equal(o.realizedGrossPnl,"6");assert.equal(o.unrealizedGrossPnl,"4");assert.equal(o.bookNetPnl,"45469/5000");
});
test("missing active rate/mark remains inconclusive, preserving remaining units without invented cash or exposure zero",async()=>{
  const {items}=await admitted();
  for(const id of ["missing-active-borrow","missing-open-mark"]){const f=items.get(id),o=(await readPairsUnwind(f.ports,f.selection)).output;
    assert.equal(f.bundle.result.wire.status,"inconclusive");assert.equal(f.bundle.result.metrics[0].value,null);
    assert.equal(o.legs.x.remainingQuantity,"-1");assert.equal(o.unwindComplete,false);assert.equal(o.cashBalance,null);assert.equal(o.netAssetValue,null);
    assert.equal(o.openPositionValue,id==="missing-active-borrow"?"-46":null);}
});
test("wide exact cash and minor digits survive JSON without Number coercion",async()=>{
  const {items}=await admitted(),f=items.get("wide"),o=(await readPairsUnwind(f.ports,f.selection)).output;
  assert.equal(o.cashMinor,"10000000000000999");assert.notEqual(BigInt(Number(o.cashMinor)),BigInt(o.cashMinor));assert.equal(o.bookNetPnl,"99793/10000");
});
test("transport-correct rehashed financial/exit mutations are refused",async()=>{
  for(const change of [s=>{s.output.legs.x.borrowCost="0";},s=>{s.output.unwindComplete=true;},s=>{s.output.netAssetValue=s.output.cashBalance;},
    s=>{s.output.legs.x.closedAt="2028-01-04T21:00:00Z";},s=>{s.output.rows[3].borrowCostByLeg.x="0";}]){
    const {items}=await admitted(s=>{if(s.id==="residual-short")change(s);}),f=items.get("residual-short");
    await checkExperimentReceipt(clone(f.bundle));await assert.rejects(()=>readPairsUnwind(f.ports,f.selection),/reconciliation|identity|leg_exit_clock/);
  }
});
test("checker output cannot masquerade as execution by the accepted joint-close producer",async()=>{
  const {items}=await admitted(s=>{s.engineOverride={id:"gefi_quant-pairs_financing",sha256:PAIRS_PRIMARY_SHA256,bytes:1,mediaType:"text/x-python"};});
  const f=items.get("long-exits-first");await assert.rejects(()=>readPairsUnwind(f.ports,f.selection),/checker_not_native_engine/);
});
test("original inconclusive held-out result cannot be relabeled passed by this receipt check",async()=>{
  const {items}=await admitted(s=>{s.referenceOverride={...fixture.heldoutContext,syntheticOutcome:"passed"};});
  const f=items.get("long-exits-first");await assert.rejects(()=>readPairsUnwind(f.ports,f.selection));
  const normal=await admitted(),n=normal.items.get("long-exits-first"),read=await readPairsUnwind(n.ports,n.selection);
  assert.equal(read.referenceEvidence.syntheticOutcome,"inconclusive");assert.equal(read.referenceEvidence.empiricalExperiment,"not_run");
});
test("wrong selected receipt, asOf or delayed result cannot attach to another paper unwind",async()=>{
  const {items}=await admitted(),a=items.get("long-exits-first"),b=items.get("residual-short");
  await assert.rejects(()=>readPairsUnwind({...a.ports,getResult:async()=>b.bundle.result},a.selection),/result_identity/);
  await assert.rejects(()=>readPairsUnwind(a.ports,{...a.selection,receiptId:b.selection.receiptId}),/selection/);
  await assert.rejects(()=>readPairsUnwind(a.ports,{...a.selection,asOf:"2028-01-04T21:00:00Z"}),/selection/);
});
test("byte/receipt/availability tampering and arbitrary completion metrics are refused",async()=>{
  const {items}=await admitted(),f=items.get("residual-short");
  for(const patch of [{bytes:new TextEncoder().encode("{}")},{receipt:{...f.receipt,attemptId:"foreign"}}]){
    await assert.rejects(()=>readPairsUnwind({...f.ports,retrieveArtifact:async()=>({receipt:f.receipt,bytes:f.bytes,...patch})},f.selection));}
  const forged=clone(f.bundle.result);forged.metrics[1].value=1;
  await assert.rejects(()=>readPairsUnwind({...f.ports,getResult:async()=>forged},f.selection),/result_status/);
});
test("prior residual receipts remain unchanged and shared histories cannot be overwritten",async()=>{
  const f=await admitted(),old=f.items.get("residual-short"),closed=f.items.get("long-exits-first"),before=await readPairsUnwind(old.ports,old.selection);
  await readPairsUnwind(closed.ports,closed.selection);assert.deepEqual(await readPairsUnwind(old.ports,old.selection),before);
  await assert.rejects(()=>f.evidence.ingest(admission,old.bundle.result),/attempt_result_exists/);
  await assert.rejects(()=>f.runs.recordOutput(admission,old.receipt,old.bytes),/receipt_exists/);
});
test("project denial and access loss during artifact retrieval refuse the checked result",async()=>{
  const f=await admitted(),a=f.items.get("residual-short");
  await assert.rejects(()=>readPairsUnwind(a.ports,{...a.selection,scope:{...scope,projectId:"foreign"}}),/not_found/);
  const ports={...a.ports,retrieveArtifact:async(...args)=>{const v=await a.ports.retrieveArtifact(...args);f.revoke();return v;}};
  await assert.rejects(()=>readPairsUnwind(ports,a.selection),/not_found/);
});

test("a fully rehashed but invalid negative borrow credit cannot pass the receipt reader",async()=>{
  const plusFifth=s=>{const [a,b="1"]=s.split("/");return `${5n*BigInt(a)+BigInt(b)}/${5n*BigInt(b)}`;};
  const {items}=await admitted(async s=>{
    if(s.id!=="long-exits-first")return;
    s.input.terms.x.borrowPerBar[0]="-0.001";
    Object.assign(s.input.observedReceipt,{cashBalance:"1010.1793",netAssetValue:"1010.1793",bookNetPnl:"10.1793",cashMinor:"101018"});
    s.input.observedReceipt.borrowCostByLeg.x="0.188";
    const o=s.output;o.configurationSha256=await hash(s.input);o.legs.x.borrowCost="47/250";
    o.cashBalance=plusFifth(o.cashBalance);o.netAssetValue=plusFifth(o.netAssetValue);o.bookNetPnl=plusFifth(o.bookNetPnl);
    o.cashMinor="101018";o.bookNetPnlMinor="1018";
    o.rows[1].borrowCostByLeg.x="-1/10";o.rows[1].cashChange=plusFifth(o.rows[1].cashChange);
    for(const row of o.rows.slice(1)){row.cashBalance=plusFifth(row.cashBalance);row.netAssetValue=plusFifth(row.netAssetValue);}
  });
  const f=items.get("long-exits-first");await checkExperimentReceipt(clone(f.bundle));
  await assert.rejects(()=>readPairsUnwind(f.ports,f.selection),/input_semantics/);
});
