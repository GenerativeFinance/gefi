// Existing frozen output readback only. Never imports replay, producer or scorer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { readCalendarArchive, calendarFinancialReadback, calendarExact, calendarContractView } from "../src/lib/m8/calendar-contracts.ts";
const root=new URL("../../../../",import.meta.url);
const hash=b=>createHash("sha256").update(b).digest("hex");
const sources={
  reference:["platform/evaluation/fixtures/gfm63-cost-readback-v1.json","d632d4586449fb1fe377954ffda9037298ab620ff126894fb4368a9e53cd06e1"],
  extract:["platform/apps/web/src/lib/m8/calendar-contracts-evidence.json","5dff7defe52a0c39c7d6b670c653c562248d57ed63a224023839cc3aa5d779a8"],
  report:["platform/evaluation/results/gfm63-fixed-calendar-replay/final-attempt-1.json","647d4e20ca63c283994386be18ceb0f0a4ac747717f8dd5fa61799c031efdf1c"],
};
export async function checkCalendarCostReadback(){
  const inputs={},pins={},checks=[];
  const check=(label,expected,observed)=>{assert.deepEqual(observed,expected,label);checks.push({label,expected,observed,passed:true});};
  for(const [key,[path,sha256]] of Object.entries(sources)){
    const b=readFileSync(new URL(path,root));check(`${key}/sha256`,sha256,hash(b));
    inputs[key]=JSON.parse(b);pins[key]={path,sha256,bytes:b.length};
  }
  const read=await readCalendarArchive(inputs.extract);check("archive-state","available",read.state);
  const e=inputs.reference,r=read.archive.records.find(r=>r.id===e.recordId),view=calendarFinancialReadback(r);
  check("financial-state","available",view.state);
  const original=inputs.report.evaluation.observations.find(r=>r.id===e.recordId).strategy;
  check("retained-cost-bytes",original.costs,view.costs);
  check("currency",e.currency,r.currency);check("minor-digits",e.minorDigits,view.minorDigits);check("dimensions",e.units,view.units);
  for(const key of ["grossMajor","totalCostsMajor","netMajor"])check(key,e[key],calendarExact(view[key]));
  for(const [key,amount] of Object.entries(e.costs))check(`cost/${key}`,amount,calendarExact(view.costs[key]));
  for(const [key,field] of [["ledgerGrossMajor","exactGrossMajor"],["ledgerCostsMajor","exactCostsMajor"],["ledgerNetMajor","exactNetMajor"]])
    check(key,e[key],view.ledgers.map(l=>calendarExact(l.summary[field])));
  for(const [index,l] of view.ledgers.entries())for(const [key,value] of Object.entries(l.costs))
    check(`ledger${index}/${key}`,original.ledgers[index].costs[key].exactMajor,value);
  check("attribution-cost-scope",e.attribution.costScope,view.attribution.costScope);
  for(const key of ["grossMajor","costsMajor","netMajor"])check(`attribution/${key}`,e.attribution[key],calendarExact(view.attribution[key]));
  for(const q of e.signedQuoteReferences){
    const found=view.marks.find(m=>m.date===q.date).quotes.find(x=>x.contractId===q.contractId);
    check(`${q.date}/${q.contractId}/signed-bid`,q.bid,found.bid);check(`${q.date}/${q.contractId}/signed-ask`,q.ask,found.ask);
  }
  const curves=view.ledgers.flatMap(l=>[l.entryCurve,l.exitCurve]);
  check("slope-denominator-bytes",e.curveSlopes,curves.map(c=>c.priceSlopePerCalendarYear));
  for(const [i,c] of curves.entries())check(`curve${i}/unavailable-log-carry`,e.logCarry,c.logCarry);
  check("same-selected-result-in-existing-consumer",view,calendarContractView(read.archive,e.recordId,"2027-07-06","2027-07-06").financial);
  const round=JSON.parse(JSON.stringify(inputs.extract)),rr=await readCalendarArchive(round);
  check("round-trip-financial-readback",view,calendarFinancialReadback(rr.archive.records.find(r=>r.id===e.recordId)));
  for(const [key,[path,sha256]] of Object.entries(sources))check(`${key}/unchanged-after-read`,sha256,hash(readFileSync(new URL(path,root))));
  return {status:"passed",scope:"retained_synthetic_roll_cost_readback_not_holdout_rescoring_or_admission",sourceRevision:execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(),
    node:process.version,checked:checks.length,empiricalStatus:"not_run",sources:pins,observed:view,checks};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await checkCalendarCostReadback(),null,2));
