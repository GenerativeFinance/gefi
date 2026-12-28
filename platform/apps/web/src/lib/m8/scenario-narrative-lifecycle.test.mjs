import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canonical,bytesDigest} from '@gefi/schemas/domain/common';
import {verifyDocument,DocumentSelection,documentRecovery,DocumentError,attemptsResponse} from './grounded-document.ts';
import {narrativeBinding,regenerateCurrentNarrative} from './scenario-narrative-lifecycle.ts';
const fixture=JSON.parse(readFileSync(new URL('../../../../../docs/generative/evidence/narrative-lifecycle-2026-12-08/route-fixture.json',import.meta.url)));
const old=()=>structuredClone(fixture.old.body),expected=d=>({id:d.id,projectId:fixture.project,organizationId:fixture.tenant});
const verified=async()=>verifyDocument(old(),expected(old()));
const currentInput=d=>({...structuredClone(fixture.history.body[1].input),parentAttemptId:d.data.attemptId});
const blocked=fixture.unavailable.body;
test('reviewed historical narrative retains exact original comparison, figures and review after changed-source refusal',async()=>{
 const d=await verified(),b=narrativeBinding(d);assert.equal(d.data.status,'approved');assert.deepEqual(fixture.old,fixture.retained);assert.equal(b.scenarioSourceId,'scenario-v1');assert.equal(b.scenarioRunId,'run-scenario-v1');assert.notEqual(b.comparisonManifestDigest,fixture.history.body[1].input.context.configuration.comparisonManifestDigest);assert.equal(d.data.draft.conflicts.length,0);assert.equal(d.data.draft.facts.find(f=>f.id==='cet1_ratio-level'&&f.qualifiers.includes('scenario_level')).value,'11.7');
});
test('historic request never becomes current when owner resolver is absent',async()=>{
 let calls=0;await assert.rejects(regenerateCurrentNarrative(await verified(),fixture.tenant,undefined,async()=>{calls++;return blocked;},new AbortController().signal),{code:'current_scenario_resolution_unavailable'});assert.equal(calls,0);
});
test('fresh owner callback is required twice and submits its current request with retained parent lineage',async()=>{
 const d=await verified(),request=currentInput(d),seen=[];let reads=0;const result=await regenerateCurrentNarrative(d,fixture.tenant,async(scope)=>{reads++;assert.equal(scope.organizationId,fixture.tenant);return request;},async input=>{seen.push(input);return blocked;},new AbortController().signal);assert.equal(reads,2);assert.deepEqual(seen,[request]);assert.equal(result.draftId,null);assert.equal(result.wire.reason,'model_provider_unavailable');assert.equal(d.data.status,'approved');
});
test('revoked, changed, cross-project/model/period/register or wrong-lineage resolution never submits',async()=>{
 const d=await verified();
 for(const change of [x=>x.context.projectId='other',x=>x.context.modelId=crypto.randomUUID(),x=>x.context.period.end='2027-12-31',x=>x.context.configuration.register='specialist',x=>x.parentAttemptId=crypto.randomUUID()]){const r=currentInput(d);change(r);let calls=0;await assert.rejects(regenerateCurrentNarrative(d,fixture.tenant,async()=>r,async()=>{calls++;return blocked;},new AbortController().signal));assert.equal(calls,0);}
 let reads=0,calls=0;await assert.rejects(regenerateCurrentNarrative(d,fixture.tenant,async()=>{if(++reads===2)throw new DocumentError(403,'source_not_authorized');return currentInput(d);},async()=>{calls++;return blocked;},new AbortController().signal),{status:403});assert.equal(calls,0);
 reads=0;await assert.rejects(regenerateCurrentNarrative(d,fixture.tenant,async()=>{const r=currentInput(d);if(++reads===2)r.context.configuration.comparisonId='changed';return r;},async()=>{calls++;return blocked;},new AbortController().signal),{code:'current_scenario_changed'});assert.equal(calls,0);
});
test('cancelled selection prevents regeneration and stale reads lose authority',async()=>{
 const d=await verified(),selection=new DocumentSelection(),a=selection.begin();let calls=0;const operation=regenerateCurrentNarrative(d,fixture.tenant,async()=>{selection.begin();return currentInput(d);},async()=>{calls++;return blocked;},a.signal);await assert.rejects(operation,{name:'AbortError'});assert.equal(calls,0);assert.equal(a.current(),false);
});
test('consistent record rehash cannot substitute scenario config or cross-run citations',async()=>{
 const d=old();d.context.configuration.scenarioRunId='run-scenario-v2';const body={...d};delete body.id;delete body.digest;delete body.status;d.digest=await bytesDigest(new TextEncoder().encode(canonical(body)));const v=await verifyDocument(d,expected(d));assert.throws(()=>narrativeBinding(v),{code:'scenario_binding_mismatch'});
 const other=old();other.draft.facts[0].runId='run-foreign';const b={...other};delete b.id;delete b.digest;delete b.status;other.digest=await bytesDigest(new TextEncoder().encode(canonical(b)));await assert.rejects(verifyDocument(other,expected(other)),{code:'document_citation_mismatch'});
});
test('provider-unavailable attempt stays blocked with no replacement and exact parent',()=>{
 const history=attemptsResponse.parse(fixture.history.body);assert.equal(history.at(-1).wire.reason,'model_provider_unavailable');assert.equal(history.at(-1).parentAttemptId,fixture.second.body.attemptId);assert.equal(fixture.unavailable.body.draftId,null);assert.match(documentRecovery(new DocumentError(401,'unauthorized')).title,/Sign in/);assert.match(documentRecovery(new DocumentError(409,'contradictory_evidence')).title,/sources disagree/);assert.match(documentRecovery(new DocumentError(403,'source_not_authorized')).title,/Access/);
});
