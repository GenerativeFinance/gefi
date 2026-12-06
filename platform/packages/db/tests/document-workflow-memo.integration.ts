import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import type {SourceBundle} from '../../../apps/api/src/generative/grounding';
import {documentHarness} from './document-workflow-harness';
const url=process.env.TEST_DOCUMENT_DATABASE_URL;
let h:Awaited<ReturnType<typeof documentHarness>>,sources:SourceBundle[],draftId:string;
const config={templateId:'credit-review',templateVersion:'public-v1'};
describe.skipIf(!url)('IC/credit memo producer through durable review packet',()=>{
  beforeAll(async()=>{h=await documentHarness(189);sources=await h.sources();},60000);
  afterAll(async()=>{await h?.close();});
  it('records the ordinary runtime missing-provider outcome without inventing a document',async()=>{
    h.setPlannerAvailable(false);const response=await h.request('attempts',h.input('ic-credit-memo-generator',sources,config));expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({draftId:null,wire:{status:'blocked',reason:'model_provider_unavailable'}});h.setPlannerAvailable(true);
  });
  it('excludes mixed-period values, traces each material figure and retains the critical adverse finding',async()=>{
    const selected=sources.filter(s=>s.manifest.body.parameters.evidenceRole!=='valuation');
    // Deliberately omit the adverse finding from the proposed narrative plan.
    // The shared assembler must still carry it into the review packet.
    h.setPlan({citations:[{sourceId:sources[0].sourceId,factId:'audited-fs-revenue',unit:'currency_amount',currency:'USD'}],quotes:[]});
    const response=await h.request('attempts',h.input('ic-credit-memo-generator',selected,config));expect(response.status).toBe(200);const generated=await response.json();draftId=generated.draftId;expect(draftId).toBeTruthy();
    const document=await (await h.request('drafts/'+draftId)).json();
    expect(document.sources[0].manifest.body.parameters.producerVersion).toBe('credit-memo-facts-1.1.0');
    expect(document.specific.reconciliation).toBe('engine_reconciled');expect(document.specific.approvalBlockedReasons).toContain('missing_valuation');
    const packet=document.draft.facts;expect(packet.find((f:{id:string})=>f.id==='covenant-max-leverage')).toMatchObject({value:'4',severity:'critical',qualifiers:expect.arrayContaining(['adverse','covenant_breached'])});
    expect(packet.find((f:{id:string})=>f.id==='covenant-max-leverage-headroom')).toMatchObject({value:'-0.5',severity:'critical'});
    expect(packet.find((f:{id:string})=>f.id==='covenant-max-leverage-threshold')).toMatchObject({value:'3.5',basis:'requirement',severity:'critical',qualifiers:expect.arrayContaining(['supplied_covenant_threshold','threshold','limit_max','test_basis_historical'])});
    expect(document.sources[0].manifest.body.parameters.suppliedCovenantDefinitions).toEqual(h.producer.cases[0].input.covenants);
    expect(packet.find((f:{id:string})=>f.id==='excluded-prior-period-financials')).toMatchObject({value:null,severity:'critical',missingReason:'period_mismatch:2025-01-01/2025-12-31'});
    expect(packet.some((f:{id:string})=>f.id.startsWith('prior-period-financials-'))).toBe(false);
    const financials=JSON.parse(Buffer.from(sources[0].bytes).toString());
    for(const f of packet){const source=sources.find(s=>s.sourceId===f.citation.sourceId)!;expect(f.artifactDigest).toBe(source.receipt.artifact.sha256);expect(f.runId).toBe(source.receipt.runId);expect(f.receiptId).toBe(source.receipt.id);expect(JSON.parse(Buffer.from(source.bytes).toString()).facts.find((v:{id:string})=>v.id===f.id)).toMatchObject({value:f.value,unit:f.unit});}
    const original=h.producer.cases[0].input.documents as {id:string;version:string;lines:{metric:string;amountMinor:string}[]}[];
    for(const fact of financials.facts.filter((f:{id:string})=>f.id.startsWith('audited-fs-'))){const metric=fact.id.slice('audited-fs-'.length);const line=original[0].lines.find(l=>l.metric===metric)!;expect(BigInt(line.amountMinor)%100n).toBe(0n);expect(fact.value).toBe((BigInt(line.amountMinor)/100n).toString());}
    expect(document.sources[0].manifest.body.parameters.documentVersions).toContainEqual(expect.objectContaining({id:'audited-fs',version:'v1',status:'in_period'}));
    expect(document.specific.criticalRisks.some((r:{factId:string})=>r.factId==='covenant-max-leverage')).toBe(true);
  });
  it('blocks approval/export when valuation is missing and records only an actually executed review',async()=>{
    const approve=await h.request('drafts/'+draftId+'/reviews',{decision:'approve',reason:'Missing valuation cannot be approved.'},1);expect(approve.status).toBe(409);
    const before=await h.repo.transaction(h.tenant,async s=>s.groundedRecords.filter(r=>r.kind==='review'));expect(before).toHaveLength(0);
    expect((await h.request('drafts/'+draftId+'/exports',{recipientSubject:h.actors[1].subject,approvedOnly:true})).status).toBe(409);
    const review=await h.request('drafts/'+draftId+'/reviews',{decision:'reject',reason:'Synthetic reviewer rejects: missing valuation and leverage4 above3.5 with −0.5 headroom. Obtain authorized corrected source evidence; this is not a measured human correction.'},1);expect(review.status).toBe(200);expect(await review.json()).toMatchObject({status:'rejected'});
    const events=await h.repo.transaction(h.tenant,async s=>s.groundedRecords.filter(r=>r.kind==='review'));expect(events).toHaveLength(1);expect(events[0].body.decision).toBe('reject');
  });
  it('retains missing-source and adverse markers when a revision proposes only favorable revenue',async()=>{
    const response=await h.request('drafts/'+draftId+'/revisions',{citations:[{sourceId:sources[0].sourceId,factId:'audited-fs-revenue',unit:'currency_amount',currency:'USD'}],quotes:[]});expect(response.status).toBe(200);const revision=await response.json();
    const document=await (await h.request('drafts/'+revision.id)).json();expect(document.parentDraftId).toBe(draftId);expect(document.status).toBe('draft');
    expect(document.draft.facts.some((f:{id:string;severity:string})=>f.id==='covenant-max-leverage'&&f.severity==='critical')).toBe(true);expect(document.specific.approvalBlockedReasons).toContain('missing_valuation');
    expect(document.draft.facts.some((f:{id:string;value:string})=>f.id==='covenant-max-leverage-threshold'&&f.value==='3.5')).toBe(true);
  });
  it('rejects substituted stored threshold bytes before planning and recovers from the original artifact',async()=>{
    const source=sources[0],payload=JSON.parse(Buffer.from(source.bytes).toString());
    payload.facts.find((f:{id:string})=>f.id==='covenant-max-leverage-threshold').value='4.5';
    const before=h.plannerCalls,records=await h.repo.transaction(h.tenant,async state=>state.groundedRecords.filter(r=>r.kind==='draft').length);
    try{
      // Fault injection is confined to this invocation's public synthetic artifact.
      await h.sql`update artifacts set content=${JSON.stringify(payload)} where id=${source.receipt.artifact.id} and organization_id=${h.tenant}`;
      const response=await h.request('attempts',h.input('ic-credit-memo-generator',sources,config));
      expect(response.status).toBe(503);expect(await response.json()).toEqual({error:'grounding_or_policy_unavailable'});
      expect(h.plannerCalls).toBe(before);
      expect(await h.repo.transaction(h.tenant,async state=>state.groundedRecords.filter(r=>r.kind==='draft').length)).toBe(records);
      h.observations.push({case:'substituted_threshold_bytes',stage:'configured stored-source reader / artifact receipt validation before planner',plannerCallsBefore:before,plannerCallsAfter:h.plannerCalls,draftCountUnchanged:true});
    }finally{
      await h.sql`update artifacts set content=${Buffer.from(source.bytes).toString()} where id=${source.receipt.artifact.id} and organization_id=${h.tenant}`;
    }
    const recovered=await h.request('attempts',h.input('ic-credit-memo-generator',sources,config));expect(recovered.status).toBe(200);const accepted=await recovered.json();expect(accepted.draftId).toBeTruthy();
    expect(h.plannerCalls).toBe(before+1);const retained=await (await h.request('drafts/'+accepted.draftId)).json();
    expect(retained.draft.facts.find((f:{id:string})=>f.id==='covenant-max-leverage-threshold').value).toBe('3.5');
  });
});
