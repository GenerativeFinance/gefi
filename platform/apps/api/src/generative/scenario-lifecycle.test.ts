import { it, expect } from 'vitest';
import { scenarioLifecycleFixture,recordScenarioLifecycle } from './scenario-lifecycle.fixture.js';
it('retains reviewed narrative identity after a separately identified scenario is generated',async()=>{
 const r=await recordScenarioLifecycle();expect(r.first.status).toBe(200);expect(r.review.status).toBe(200);expect(r.old.body.status).toBe('approved');expect(r.retained).toEqual(r.old);
 expect(r.next).toBeNull();expect(r.second.body).toMatchObject({draftId:null,wire:{status:'blocked',reason:'invalid_grounded_proposal'}});
 expect(r.unavailable.body).toMatchObject({draftId:null,draftDigest:null,wire:{status:'blocked',reason:'model_provider_unavailable'}});
 expect(r.history.status).toBe(200);expect(r.history.body).toHaveLength(3);
});
it('rejects old comparison bindings paired with newly identified source receipts',async()=>{
 const f=await scenarioLifecycleFixture(),mixed=structuredClone(f.inputs[1]);mixed.context.configuration=f.inputs[0].context.configuration;
 const r=await f.call('attempts',mixed);expect(r.body.draftId).toBeNull();expect(r.body.wire).toMatchObject({status:'blocked',reason:'invalid_grounded_proposal'});
 expect(f.state.groundedRecords.filter(r=>r.kind==='draft')).toHaveLength(0);
});
it('refuses revoked reads rather than relabeling the historic narrative as current',async()=>{
 const f=await scenarioLifecycleFixture(),first=await f.call('attempts',f.inputs[0]);f.revoke();const denied=await f.call('drafts/'+first.body.draftId);expect(denied.status).toBe(403);expect(denied.body).toEqual({error:'source_not_authorized'});
});
it('captures the missing current-version authority: historical sources remain valid to the generic endpoint',async()=>{
 const f=await scenarioLifecycleFixture();await f.call('attempts',f.inputs[0]);await f.call('attempts',f.inputs[1]);
 const historic=await f.call('attempts',f.inputs[0]);expect(historic.body.draftId).toBeTypeOf('string');
 // This supports an explicitly historical component request, not a current-version regeneration guarantee.
 // The consumer must not expose a current regeneration action without the owner resolver.
});
