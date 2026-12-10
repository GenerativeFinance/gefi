// Read retained public records only; no producer, policy comparison or authorized API calls.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readCarveOutCase } from "../src/lib/m8/carve-out-reference.ts";
import { carveOutResultIdentity, carveOutReviewHref, readCarveOutReviewContext } from "../src/lib/m8/carve-out-review-context.ts";
const checks=[],observations=[];
const check=(label,expected,observed)=>{assert.deepEqual(observed,expected,label);checks.push({label,expected,observed,passed:true});};
for(const id of ["unmapped-line-blocks","expired-transition"]){
  const view=readCarveOutCase(id),identity=carveOutResultIdentity(view);
  const source=new URL(carveOutReviewHref(view,"independent-ledger",true,id==="unmapped-line-blocks"?"unknown":undefined),"https://gefi.invalid");
  const context=readCarveOutReviewContext(view,source.searchParams.get("carveReceipt"),source.searchParams.get("carveLine")??undefined);
  check(`${id}/context-state`,"ready",context.state);
  check(`${id}/selection-binding`,identity.selectionSha256,source.searchParams.get("carveReceipt"));
  check(`${id}/comparison-preserved`,"independent-ledger",source.searchParams.get("comparison"));
  check(`${id}/evidence-validity-not-invented`,"unavailable_no_dated_validity_metadata",context.evidenceValidity);
  const returned=new URL(carveOutReviewHref(view,"independent-ledger"),source);
  const reopened=readCarveOutCase(returned.searchParams.get("observation"));
  check(`${id}/reopened-identity`,identity,carveOutResultIdentity(reopened));
  check(`${id}/reopened-result`,view.result,reopened.result);
  if(id==="unmapped-line-blocks"){
    check("unmapped/source-line",{id:"unknown",kind:"cost",perimeter:"unmapped",poolId:null,amountMinor:"5"},context.lines[0]);
    check("unmapped/financial-columns",null,view.column);
    check("unmapped/ERP-still-unresolved",["erp"],context.dependencies.map(x=>x.id));
  }else{
    check("expiry/contract-term-expired",true,context.expiredTransition);
    check("expiry/fee-minor","0",view.periods[0].transitionFeeMinor);
    check("expiry/cash-minor","135",view.periods[0].operatingCashMinor);
  }
  observations.push({caseId:id,identity,sourceContextHref:source.pathname+source.search+source.hash,returnHref:returned.pathname+returned.search+returned.hash,context,result:view.result});
}
console.log(JSON.stringify({status:"passed",scope:"synthetic_retained_reviewer_readback_not_expired_evidence_policy_or_authorized_execution",sourceRevision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),node:process.version,checked:checks.length,checks,observations},null,2));
