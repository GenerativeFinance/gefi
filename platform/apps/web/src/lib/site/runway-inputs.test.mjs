import {test} from "node:test";
import assert from "node:assert/strict";
import {calculateRunwayForm} from "./runway-inputs.ts";
import {baselineDraft, calculateSessionRun, reportBundle, sourceBoundExplanation, summarizeRun} from "../m8/model-workspace.ts";

const form = () => ({...baselineDraft(), "A-03":"3"});

test("public three-percent input binds the result, explanation and export once", () => {
  const values=Object.freeze(form());
  const result=calculateRunwayForm(values,1);
  assert.ok(result.ok);
  const bundle=reportBundle(result.run);
  assert.equal(bundle.assumptions.find(a=>a.id==="A-03").value,0.03);
  assert.equal(bundle.assumptions.find(a=>a.id==="A-04").value,0.72);
  assert.equal(bundle.assumptions.find(a=>a.id==="A-06").value,0.01);
  assert.equal(bundle.explanation.growth,0.03);
  assert.equal(bundle.summary.runway,"20");
  // Independent 50-digit Decimal closed cash calculation; USD0.005 tolerance.
  assert.ok(Math.abs(bundle.summary.closing - -927715.40136763916702051231420801665611572775130608)<0.005);
  assert.equal(bundle.summary.firstNegative.label,"Sep 2028");
  assert.equal(bundle.summary.reconciled,true);
  assert.equal(bundle.periods.length,24);
  assert.equal(bundle.runId,bundle.explanation.runId);
  assert.equal(values["A-03"],"3");
  // Mutation control reproduces the removed form conversion, not a new oracle.
  const old=calculateSessionRun({...values,"A-03":"0.03","A-04":"0.72","A-06":"0.01"},1);
  assert.ok(old.ok);
  assert.notEqual(sourceBoundExplanation(old.run).growth,bundle.explanation.growth);
  assert.equal(summarizeRun(old.run).runway,"13");
});

test("public baseline preserves the existing sample and formatted money inputs",()=>{
  const values={...baselineDraft(),"A-01":"5,400,000","A-02":" 180000 "};
  const before=structuredClone(values);
  const r=calculateRunwayForm(values,2);
  assert.ok(r.ok);
  assert.equal(sourceBoundExplanation(r.run).growth,0.06);
  assert.equal(Math.round(summarizeRun(r.run).closing),1196313);
  assert.equal(summarizeRun(r.run).runway,"24+");
  assert.deepEqual(values,before);
});

test("decimal percentage text uses the shared exact conversion",()=>{
  const r=calculateRunwayForm({...form(),"A-03":"14.3","A-04":"72.5","A-06":"0.25"},3);
  assert.ok(r.ok);
  assert.deepEqual(r.run.assumptions.filter(a=>["A-03","A-04","A-06"].includes(a.id)).map(a=>a.value),[0.143,0.725,0.0025]);
});

test("invalid, missing and out-of-range public values cannot produce a run",()=>{
  for(const [id,value] of [["A-03",""],["A-03","NaN"],["A-03","1e2"],["A-03","-100"],["A-03","100.01"],["A-04","100.01"],["A-04","-1"],["A-06","Infinity"],["A-01","-1"],["A-02","1000000000001"]]){
    const r=calculateRunwayForm({...form(),[id]:value},4);
    assert.equal(r.ok,false,`${id}:${value}`);assert.ok(r.errors[id]);
  }
  const missing=form();delete missing["A-04"];
  const r=calculateRunwayForm(missing,4);assert.equal(r.ok,false);assert.ok(r.errors["A-04"]);
  assert.equal(calculateRunwayForm({...form(),unexpected:"1"},4).ok,false);
});

test("zero and negative growth stay distinct and each monthly balance reconciles",()=>{
  for(const growth of ["0","-3","100"]){
    const r=calculateRunwayForm({...form(),"A-03":growth},5);assert.ok(r.ok);
    assert.equal(sourceBoundExplanation(r.run).growth,Number(growth)/100);
    assert.equal(summarizeRun(r.run).reconciled,true);
    for(const [i,p] of r.run.periods.entries())assert.ok(Math.abs(p.cash-((i?r.run.periods[i-1].cash:5400000)+p.netCashFlow))<0.005);
  }
});
