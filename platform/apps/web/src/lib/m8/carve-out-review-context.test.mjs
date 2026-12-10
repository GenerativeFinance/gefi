import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readCarveOutCase } from "./carve-out-reference.ts";
import { carveOutResultIdentity, carveOutReviewHref, readCarveOutReviewContext } from "./carve-out-review-context.ts";
const blocked=readCarveOutCase("unmapped-line-blocks"),expired=readCarveOutCase("expired-transition");
const clone=x=>JSON.parse(JSON.stringify(x));
test("unmapped issue retains its exact source line, cost units and blocked financial columns",()=>{
  const c=readCarveOutReviewContext(blocked,undefined,"unknown");assert.equal(c.state,"ready");
  assert.deepEqual(c.lines,[{id:"unknown",kind:"cost",perimeter:"unmapped",poolId:null,amountMinor:"5"}]);
  assert.deepEqual(c.unmappedLines,c.lines);assert.equal(blocked.result.currency,"USD");assert.equal(blocked.result.minorDigits,2);
  assert.equal(blocked.column,null);assert.equal(blocked.result.computationStatus,"blocked_unmapped_ledger");
  assert.deepEqual(c.dependencies,[{id:"erp",kind:"system",status:"unresolved"}]);
});
test("expired TSA term is distinct from unavailable evidence-validity metadata",()=>{
  const c=readCarveOutReviewContext(expired,undefined,undefined);assert.equal(c.state,"ready");
  assert.equal(c.expiredTransition,true);assert.equal(c.evidenceValidity,"unavailable_no_dated_validity_metadata");
  assert.equal(c.transitionEndExclusive,"2026-01-01");assert.equal(expired.periods[0].transitionFeeMinor,"0");
  assert.equal(expired.periods[0].operatingCashMinor,"135");assert.ok(c.workedSource);
  assert.equal(readCarveOutReviewContext(blocked,undefined,undefined).expiredTransition,false);
});
test("source context and return links retain case, input/output binding and comparison selection",()=>{
  for(const view of [blocked,expired,readCarveOutCase("usage-allocation")]){
    const expected=carveOutResultIdentity(view);
    const source=new URL(carveOutReviewHref(view,"independent-ledger",true),"https://gefi.invalid");
    assert.equal(source.pathname,"/evaluation/owner-reference");assert.equal(source.searchParams.get("observation"),view.id);
    assert.equal(source.searchParams.get("comparison"),"independent-ledger");assert.equal(source.searchParams.get("carveContext"),"source");
    assert.equal(source.searchParams.get("carveReceipt"),expected.selectionSha256);
    const reopened=readCarveOutCase(source.searchParams.get("observation"));
    const c=readCarveOutReviewContext(reopened,source.searchParams.get("carveReceipt"),undefined);
    assert.equal(c.state,"ready");assert.deepEqual(c.identity,expected);
    const back=new URL(carveOutReviewHref(reopened,"independent-ledger"),source);
    assert.equal(back.searchParams.get("carveContext"),null);assert.equal(back.hash,"#case-result");
    assert.equal(back.searchParams.get("carveReceipt"),expected.selectionSha256);
  }
});
test("changed source with identical output cannot masquerade as the original retained selection",()=>{
  const identity=carveOutResultIdentity(blocked),changed=clone(blocked);
  changed.input.ledgerLines.at(-1).amountMinor="6";
  assert.equal(carveOutResultIdentity(changed).outputSha256,identity.outputSha256);
  assert.equal(readCarveOutReviewContext(changed,identity.selectionSha256,undefined).state,"unavailable");
});
test("missing or ambiguous source line and mismatched/ambiguous result identity fail closed",()=>{
  for(const [receipt,line] of [["0".repeat(64),undefined],[["a","b"],undefined],[undefined,["unknown","sc"]],[undefined,"missing"]])
    assert.equal(readCarveOutReviewContext(blocked,receipt,line).state,"unavailable");
  const url=new URL(carveOutReviewHref(blocked,["frozen-ledger","unmapped-ledger"],true,"unknown"),"https://gefi.invalid");
  assert.deepEqual(url.searchParams.getAll("comparison"),["frozen-ledger","unmapped-ledger"]);
  assert.equal(url.searchParams.get("carveLine"),"unknown");
});
test("context navigation cannot mutate or replace retained monetary results and original source bytes",()=>{
  const before=JSON.stringify(blocked);const first=carveOutResultIdentity(blocked);
  readCarveOutReviewContext(blocked,first.selectionSha256,"unknown");readCarveOutCase("expired-transition");
  assert.equal(JSON.stringify(blocked),before);assert.deepEqual(carveOutResultIdentity(readCarveOutCase(blocked.id)),first);
  const bytes=readFileSync(new URL("../../../../../services/quant-engine/tests/reference_studies/carve-out-2026-12-04-observed.json",import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),"3468f2af36684370b76d051a209c6c69e041457c233ce985baeb2418900de6ea");
});
