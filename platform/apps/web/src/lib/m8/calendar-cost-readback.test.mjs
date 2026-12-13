import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkCalendarCostReadback } from "../../../scripts/check-calendar-cost-readback.mjs";
import { readCalendarArchive, calendarFinancialReadback } from "./calendar-contracts.ts";
const raw=JSON.parse(readFileSync(new URL("./calendar-contracts-evidence.json",import.meta.url)));
const read=await readCalendarArchive(raw);assert.equal(read.state,"available");const a=read.archive;
const selected=a.records.find(r=>r.id==="held-signed-zero-marks");
const clone=x=>JSON.parse(JSON.stringify(x));

test("chosen retained synthetic held-out roll preserves exact fees, financing, signs and cost scopes",async()=>{
  const r=await checkCalendarCostReadback();assert.equal(r.status,"passed");assert.equal(r.empiricalStatus,"not_run");
  assert.ok(r.checks.every(c=>c.passed));assert.equal(r.observed.financingScope,"explicit_total_scenario_amount_not_a_rate_or_funding_feasibility");
});
test("all completed retained records reconcile six costs and segment P&L without replay",()=>{
  for(const r of a.records.filter(r=>r.completedNetMajor!==null))assert.equal(calendarFinancialReadback(r).state,"available",r.id);
});
test("excluded and blocked runs cannot turn known costs into a completed or zero result",()=>{
  for(const r of a.records.filter(r=>r.completedNetMajor===null))assert.equal(calendarFinancialReadback(r).state,"unavailable",r.id);
  assert.deepEqual(calendarFinancialReadback(a.records.find(r=>r.id==="held-roll-thin")).knownCostsThroughBlockMajor,{numerator:"38",denominator:"1"});
  assert.equal(calendarFinancialReadback(null).state,"unavailable");
});
test("missing fees, funding mismatch, wrong unit, missing mark and false carry availability refuse",()=>{
  for(const mutate of [r=>delete r.financialEvidence.costs.feesMajor,
    r=>r.financialEvidence.costs.marginFundingMajor.numerator="0",r=>r.ledgerViews[0].currency="EUR",
    r=>r.ledgerViews[0].underlyingUnit="tonnes",r=>r.financialEvidence.minorDigits=3,
    r=>r.financialEvidence.marks[2].quotes.splice(2,1),r=>r.ledgerViews[0].entryCurve.logCarry={status:"available",value:0,reason:null},
    r=>r.ledgerViews[0].costs.feesMajor.numerator="0",r=>r.financialEvidence.attribution.netMajor.numerator="1892"]){
    const r=clone(selected);mutate(r);assert.equal(calendarFinancialReadback(r).state,"unavailable");
  }
});
test("signed marks, exact denominators and result identity are pinned; old projection cannot masquerade as v2",async()=>{
  for(const mutate of [r=>r.payload.records.find(x=>x.id===selected.id).financialEvidence.marks[0].quotes[0].bid="2.01",
    r=>r.payload.records.find(x=>x.id===selected.id).ledgerViews[0].entryCurve.priceSlopePerCalendarYear.denominator="365",
    r=>r.payload.schema="gefi.web.calendar-contracts.v1",r=>r.payload.records.find(x=>x.id===selected.id).id="different-result"]){
    const r=clone(raw);mutate(r);assert.equal((await readCalendarArchive(r)).state,"unavailable");
  }
});
test("exact cost readback is immutable in effect and preserves complete values under serialization",()=>{
  const before=JSON.stringify(selected),view=calendarFinancialReadback(selected);
  assert.deepEqual(calendarFinancialReadback(clone(selected)),view);assert.equal(JSON.stringify(selected),before);
  assert.deepEqual(view.marks,selected.financialEvidence.marks);
  assert.equal(a.study.status,"passed");assert.equal(a.study.empiricalStatus,"not_run");assert.equal(a.study.admission,"not_admitted");
});
