// Read the accepted receipts and named input assumptions. No producer or scorer.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const root=new URL("../../../../",import.meta.url);
const hash=v=>createHash("sha256").update(v).digest("hex");
const canonical=v=>Array.isArray(v)?`[${v.map(canonical).join(",")}]`:v&&typeof v==="object"?`{${Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")}}`:JSON.stringify(v);
export const SEPARATION_SOURCES={
  study:{revision:"209dbde2054a62e0e4e741f6fc237f3af53fa164",path:"platform/services/quant-engine/tests/reference_studies/spin-off-2026-12-04-observed.json",sha256:"1b8cbdf28267ec50d07fdf9c0b0061fc44501f078949b8493dcfbb9dd3ece76f"},
  plan:{revision:"786a82668618a2517a55514574ac2155c38feca9",path:"platform/evaluation/protocols/gfm25-transition-stranded-sensitivity-v1.json",sha256:"9adee840c3d92fe7972202d60231b509941cc553c9f2dfb8c172ee5c42578c36"},
  appendix:{revision:"786a82668618a2517a55514574ac2155c38feca9",path:"platform/evaluation/results/gfm25-transition-stranded-sensitivity/appendix-v1.json",sha256:"775196753ee255955ed3326b54ecc21b12aa5c0036f6cb9301b2418797d8af78"},
};
export function buildSpinOffAssumptions(read=p=>readFileSync(new URL(p,root))){
  const data=Object.fromEntries(Object.entries(SEPARATION_SOURCES).map(([k,s])=>{const b=read(s.path);if(hash(b)!==s.sha256)throw new Error(`separation_source_mismatch:${k}`);return [k,JSON.parse(b)];}));
  const before=data.study.cases.find(c=>c.id==="usage-largest-remainder"),base=data.study.cases.find(c=>c.id==="reference-separation");
  const assumption=data.plan.cases.find(c=>c.id==="stranded-cost-released"),after=data.appendix.cases.find(c=>c.id===assumption.id);
  if(assumption.frozenCase!==base.id||after.frozenCase!==base.id||assumption.transitionWindow||assumption.parentOpeningCashMinor)throw new Error("separation_assumption_identity");
  const facts=(input,allocation,row)=>({parentAllocationMinor:allocation.parentAllocatedMinor,spinAllocationMinor:allocation.spinAllocatedMinor,
    parentCostMinor:input.parentCostMinor,parentStrandedMinor:row.parentStrandedCostMinor,eliminatedMinor:input.eliminatedMinor,
    parentCashMinor:row.parentClosingCashMinor,spinCashMinor:row.spinClosingCashMinor,
    combinedCashMinor:(BigInt(row.parentClosingCashMinor)+BigInt(row.spinClosingCashMinor)).toString()});
  const payload={schema:"gefi.spin-off.assumption-explanation.v1",sources:SEPARATION_SOURCES,producerVersion:"spin-off-1.0.0",currency:before.input.currency,minorDigits:before.input.minorDigits,
    scope:"retained_public_synthetic_comparison_not_new_scenario_or_authorized_run",
    before:{id:before.id,basis:before.input.pools[0].basis,drivers:[before.input.pools[0].parentDriver,before.input.pools[0].spinDriver],
      facts:facts(before.input.periods[0].poolOutcomes[0],before.observed.historicalAllocations[0],before.observed.periods[0]),
      observedPointer:`/cases/${data.study.cases.indexOf(before)}/observed`,allocationPointer:`/cases/${data.study.cases.indexOf(before)}/input/pools/0`},
    after:{id:after.id,basis:base.input.pools[0].basis,drivers:[base.input.pools[0].parentDriver,base.input.pools[0].spinDriver],
      facts:facts({...base.input.periods[0].poolOutcomes[0],...assumption.itPool},base.observed.historicalAllocations[0],after.observed),
      observedPointer:`/cases/${data.appendix.cases.indexOf(after)}/observed`,allocationPointer:`/cases/${data.study.cases.indexOf(base)}/input/pools/0`,
      releasePointer:`/cases/${data.plan.cases.indexOf(assumption)}/itPool`,allocationEvidence:"inherited_unchanged_reference_inputs_and_output"},
    referenceFacts:facts(base.input.periods[0].poolOutcomes[0],base.observed.historicalAllocations[0],base.observed.periods[0]),
    transitionFeeMinor:after.observed.transitionFeeMinor,combinedResidualMinor:after.cashBridge.combinedCashResidualMinor};
  return {payload,payloadSha256:hash(canonical(payload))};
}
if(process.argv[1]===fileURLToPath(import.meta.url))writeFileSync(new URL("../src/lib/m8/spin-off-assumptions-evidence.json",import.meta.url),JSON.stringify(buildSpinOffAssumptions(),null,2)+"\n");
