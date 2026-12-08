import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFactorContributions } from "../../../scripts/build-factor-contributions.mjs";
import { factorContributionView, factorPayloadSha } from "./factor-contributions.ts";
const catalog=JSON.parse(readFileSync(new URL("./factor-contributions.json",import.meta.url)));
const view=id=>factorContributionView(catalog,id);
const clone=x=>structuredClone(x);
test("extract reproduces all eleven exact records without producer or scoring calls",async()=>{
  assert.deepEqual(await buildFactorContributions(),catalog);
  assert.equal(catalog.records.length,11);
});
test("tied scores retain opposing contributions, competition ranks and deterministic display order",async()=>{
  const v=await view("reference:offsetting-factors-all-tied");
  assert.equal(v.status,"bound");assert.equal(v.rows.length,5);
  assert.ok(v.rows.every(r=>r.rank===1&&r.score===0&&Math.abs(r.residual)<1e-12));
  assert.equal(v.rows[0].factors[0].contribution,-v.rows[0].factors[1].contribution);
  assert.deepEqual(v.result.tieGroups,[["A","B","C","D","E"]]);
});
test("missing component is unavailable and effective weight is renormalized, not copied from requested weights",async()=>{
  const v=await view("reference:missing-factor-renormalised");
  const b=v.rows.find(r=>r.id==="B");
  assert.equal(v.status,"bound");assert.equal(b.factors[1].contribution,null);
  assert.match(b.factors[1].reason,/No observation supplied/);
  assert.deepEqual(b.factors[0].effectiveWeight,{numerator:"1",denominator:"1"});
  assert.equal(b.factors[0].requestedWeight,"0.5");
});
test("a true zero survives with its source while the absent factor has no source",async()=>{
  const v=await view("policy:policy-renormalize"),b=v.rows.find(r=>r.id==="B");
  assert.equal(b.score,0);assert.equal(b.factors[0].contribution,0);
  assert.equal(b.factors[0].sourceId,"synthetic-B-value");assert.equal(b.factors[1].sourceId,null);
});
test("policy change retains independent rank3->2 fixture and original normalization population",async()=>{
  const a=await view("policy:policy-renormalize"),b=await view("policy:policy-exclude");
  assert.notEqual(a.policySha256,b.policySha256);assert.notEqual(a.configurationSha256,b.configurationSha256);
  assert.equal(a.weightingSha256,b.weightingSha256);assert.equal(a.policyVersion,null);
  assert.deepEqual(a.result.normalisation,b.result.normalisation);
  assert.equal(a.rows.find(r=>r.id==="A").rank,3);assert.equal(b.rows.find(r=>r.id==="A").rank,2);
  assert.deepEqual(b.result.excluded,[{id:"B",reason:"insufficient_factor_coverage",availableFactors:["value"]}]);
});
test("normalization limits, sector grouping and degeneracy are retained",async()=>{
  const v=await view("reference:outlier-winsorised");
  assert.equal(v.request.policy.standardization,"population_zscore");
  assert.ok(v.result.normalisation.some(n=>n.factor==="value"&&n.upperClip===4&&n.clippedCount===1));
  const s=await view("reference:sector-neutral");assert.equal(s.request.policy.sectorNeutral,true);
  assert.deepEqual([...new Set(s.result.normalisation.map(n=>n.group))].sort(),["energy","tech"]);
});
test("all computed records reconcile contributions, identities and serialization",async()=>{
  for(const r of catalog.records) {
    const a=await factorContributionView(catalog,r.id),b=await factorContributionView(catalog,r.id,JSON.parse(JSON.stringify(r)));
    assert.deepEqual(a,b);assert.ok(["bound","refused"].includes(a.status),a.reason);
    if(a.status==="bound")assert.ok(a.rows.every(x=>Math.abs(x.residual)<=1e-12));
  }
});
test("native invalid configurations remain refused, not empty or successful rankings",async()=>{
  const v=await view("reference:weights-not-normalised");
  assert.equal(v.status,"refused");assert.equal(v.reason,"WEIGHTS_NOT_NORMALISED");
});
test("a missing selected result is unavailable",async()=>{
  assert.match((await view("missing")).reason,/missing/);
});
test("mismatched report receipt cannot attach to a selected case",async()=>{
  const r=clone(catalog.records[0]);r.source.sha256="a".repeat(64);
  assert.equal((await factorContributionView(catalog,r.id,r)).status,"unavailable");
});
test("another valid result cannot replace the selected record",async()=>{
  assert.equal((await factorContributionView(catalog,catalog.records[0].id,catalog.records[1])).status,"unavailable");
});
test("changed contribution, missing normalization or forged weights are rejected",async()=>{
  for(const mutate of [r=>r.observed.ranking[0].contributions.value+=.1,
    r=>delete r.observed.normalisation,r=>r.input.factors[0].weight="0.8"]) {
    const r=clone(catalog.records[0]);mutate(r);
    assert.equal((await factorContributionView(catalog,r.id,r)).status,"unavailable");
  }
});
test("development inconclusive and final synthetic passed retain exact distinct reports and units",()=>{
  assert.deepEqual(catalog.studies.map(s=>[s.stage,s.status,s.windows]),[["development","inconclusive",6],["final","passed",12]]);
  assert.notEqual(catalog.studies[0].source.sha256,catalog.studies[1].source.sha256);
  assert.ok(catalog.studies.every(s=>/not retained/.test(s.attribution)));
  assert.ok(catalog.studies.every(s=>s.metrics.find(m=>m.id==="net-spread-advantage").unit==="return_ratio"));
});
test("readback digest normalizes binary64 negative zero only, frozen file digest remains separate",async()=>{
  assert.equal(await factorPayloadSha({x:-0}),await factorPayloadSha({x:0}));
  await assert.rejects(factorPayloadSha({x:Infinity}),/noncanonical/);
});
test("input and catalog remain immutable after success and refusal",async()=>{
  const before=JSON.stringify(catalog);
  await view(catalog.records[0].id);await view("missing");
  assert.equal(JSON.stringify(catalog),before);
});
