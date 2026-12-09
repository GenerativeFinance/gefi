import { createHash } from "node:crypto";
import { canonical } from "@gefi/schemas/domain/common";
import study from "../../../../../services/quant-engine/tests/reference_studies/carve-out-2026-12-04-observed.json" with {type:"json"};
import { carveOutProfile, carveOutStudySource, readCarveOutCase } from "./carve-out-reference";
type View=NonNullable<ReturnType<typeof readCarveOutCase>>;
type Query=string|string[]|undefined;
const digest=(value:unknown)=>createHash("sha256").update(canonical(value)).digest("hex");
export function carveOutResultIdentity(view:View){const identity={caseId:view.id,modelVersion:view.result.modelVersion,inputSha256:digest(view.input),outputSha256:digest(view.result)};return {...identity,selectionSha256:digest(identity)};}

/** Internal public-reference links only; no mutation, approval or permission lookup. */
export function carveOutReviewHref(view:View,comparison:Query,context=false,line?:string){
  const q=new URLSearchParams({profile:carveOutProfile,observation:view.id,carveReceipt:carveOutResultIdentity(view).selectionSha256});
  for(const value of Array.isArray(comparison)?comparison:comparison===undefined?[]:[comparison])q.append("comparison",value);
  if(context)q.set("carveContext","source");
  if(line)q.set("carveLine",line);
  return `/evaluation/owner-reference?${q.toString()}#${context?"carve-source-context":"case-result"}`;
}
export function readCarveOutReviewContext(view:View,receipt:Query,line:Query){
  const identity=carveOutResultIdentity(view);
  if(Array.isArray(receipt)||Array.isArray(line))return {state:"unavailable" as const,reason:"The retained result or source line identity is ambiguous."};
  if(receipt!==undefined&&receipt!==identity.selectionSha256)return {state:"unavailable" as const,reason:"The selected case does not match the requested retained input/result identity. No different result is substituted."};
  const lines=view.input.ledgerLines.filter(x=>line===undefined||x.id===line);
  if(line!==undefined&&lines.length!==1)return {state:"unavailable" as const,reason:"The requested source line is absent or ambiguous in this retained result."};
  const originalId=view.workedReplay?"reference-ledger":view.id;
  const index=study.cases.findIndex(x=>x.id===originalId);
  const unmappedIds=new Set<string>(view.result.unmappedLedgerIds),dependencyIds=new Set<string>(view.result.unresolvedDependencyIds);
  return {state:"ready" as const,identity,lines,unmappedLines:view.input.ledgerLines.filter(x=>unmappedIds.has(x.id)),
    dependencies:view.input.dependencies.filter(x=>dependencyIds.has(x.id)),
    evidenceValidity:"unavailable_no_dated_validity_metadata" as const,
    expiredTransition:view.periods?.some(p=>p.transition==="Expired")??false,
    transitionStart:view.terms.transitionStartDate,transitionEndExclusive:view.terms.transitionEndExclusive,
    originalSource:{href:carveOutStudySource,inputPointer:`/cases/${index}/input`,outputPointer:`/cases/${index}/observed`},
    workedSource:view.workedReplay?{revision:"c8360ce354641c89e46a1a028e3ddbd9149aa44d",
      definition:"platform/apps/web/src/lib/m8/carve-out-expiry-case.json",observation:"platform/apps/web/src/lib/m8/carve-out-expiry-observed.json"}:null};
}
