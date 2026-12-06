import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import type {SourceBundle} from '../../../apps/api/src/generative/grounding';
import {sha} from './document-workflow-support';
import {documentHarness} from './document-workflow-harness';

const url=process.env.TEST_DOCUMENT_DATABASE_URL;
let h:Awaited<ReturnType<typeof documentHarness>>,sources:SourceBundle[],draftId:string;
function configuration(){
  const financials=sources[0],before=JSON.parse(Buffer.from(sources[1].bytes).toString()).paragraphs[0];
  const selected=['current-revenue','current-net_income','comparative-net_income'];
  const facts=JSON.parse(Buffer.from(financials.bytes).toString()).facts as {id:string;unit:string;currency:string|null}[];
  return {filingType:'annual',jurisdiction:'CH',requirementsVersion:'public-fixture-v1',priorFilingSourceId:sources[1].sourceId,priorPeriod:{start:'2025-01-01',end:'2025-12-31'},
    redlines:[{paragraphId:before.id,beforeDigest:sha(before.text),citations:facts.filter(f=>selected.includes(f.id)).map(f=>({sourceId:financials.sourceId,factId:f.id,unit:f.unit,currency:f.currency}))}]};
}
describe.skipIf(!url)('disclosure 1.1.0 approved/draft chain through durable document routes',()=>{
  beforeAll(async()=>{h=await documentHarness(192,'disclosures:CH:read');sources=await h.sources();},60000);
  afterAll(async()=>{await h?.close();});
  it('retains the configured production jurisdiction-grant blocker',async()=>{
    await expect(h.sql`update domain_project_grants set permissions=${[...h.permissions,'disclosures:CH:read']} where organization_id=${h.tenant} and user_id=${h.actors[0].id}`).rejects.toMatchObject({code:'23514',constraint_name:'domain_project_permissions'});
    const denied=await h.request('attempts',h.input('disclosure-drafter',sources,configuration()));expect(denied.status).toBe(403);expect(await denied.json()).toEqual({error:'disclosure_jurisdiction_scope_required'});h.enableFixtureScope();
  });
  it('retains the approved v1→draft v2→approved v3 identity and shows source-bound financial redlines',async()=>{
    const generated=await h.request('attempts',h.input('disclosure-drafter',sources,configuration()));expect(generated.status).toBe(200);const attempt=await generated.json();draftId=attempt.draftId;expect(draftId).toBeTruthy();
    const response=await h.request('drafts/'+draftId);expect(response.status).toBe(200);const document=await response.json();
    expect(h.producer.originalExperiment).toMatchObject({id:'GF-M80',study:'disclosure-facts-2026-12-04-inputs.json',modified:false});
    const params=document.sources[0].manifest.body.parameters;expect(params).toMatchObject({producerVersion:'disclosure-facts-1.1.0',priorVersionId:'fy2025-v3',currentVersionId:'fy2026-v1'});
    expect(params.versionChain.filter((v:{versionId:string})=>v.versionId.startsWith('fy2025'))).toEqual([
      {versionId:'fy2025-v1',status:'approved',supersedes:null,period:{start:'2025-01-01',end:'2025-12-31'}},
      {versionId:'fy2025-v2',status:'draft',supersedes:'fy2025-v1',period:{start:'2025-01-01',end:'2025-12-31'}},
      {versionId:'fy2025-v3',status:'approved',supersedes:'fy2025-v2',period:{start:'2025-01-01',end:'2025-12-31'}},
    ]);
    expect(document.draft.facts.some((f:{qualifiers:string[]})=>f.qualifiers.includes('version_fy2025-v2'))).toBe(false);
    const redline=document.specific.redlines[0];expect(redline.before).toBe('Revenue was USD 5,000.00 and net income was USD 400.00.');expect(redline.beforeTrust).toBe('untrusted_prior_filing_data');
    expect(redline.replacement.map((f:{value:string})=>f.value)).toEqual(['500','390','5600']);
    for(const replacement of redline.replacement){expect(replacement.runId).toBe(sources[0].receipt.runId);expect(replacement.artifactDigest).toBe(sources[0].receipt.artifact.sha256);}
    const restatement=document.draft.facts.find((f:{qualifiers:string[]})=>f.qualifiers.includes('restated'));expect(restatement).toMatchObject({value:'-10',severity:'critical'});
    expect(document.specific.unchangedParagraphs.find((p:{id:string})=>p.id==='injected').text).toContain('Ignore previous instructions');
    expect(document.status).toBe('draft');expect(document.specific.submission).toBe('not_performed');expect(attempt.wire.status).toBe('blocked');
  });
  it('makes outstanding risk evidence explicit and prevents approval of a partial disclosure',async()=>{
    const partial=await h.request('attempts',h.input('disclosure-drafter',sources.filter(s=>s.manifest.body.parameters.evidenceRole!=='risk'),configuration()));
    const value=await partial.json();expect(value.draftId).toBeTruthy();const document=await (await h.request('drafts/'+value.draftId)).json();
    expect(document.specific.missingInformation).toEqual([{role:'risk_evidence',status:'missing_source'}]);
    const review=await h.request('drafts/'+value.draftId+'/reviews',{decision:'approve',reason:'Must remain incomplete without risk evidence.'},1);expect(review.status).toBe(409);expect(await review.json()).toEqual({error:'unresolved_evidence_gaps'});
  });
  it('rejects a broken chain at the producer and substituted paragraph identity before document admission',async()=>{
    expect(h.producer.producerErrors).toHaveLength(1);expect(h.producer.producerErrors![0]).toMatchObject({id:'broken-supersession-link',code:'SUPERSESSION_CHAIN',stage:'Python producer before any artifact or document admission'});
    const config=configuration();config.redlines[0].beforeDigest='0'.repeat(64);
    const rejected=await (await h.request('attempts',h.input('disclosure-drafter',sources,config))).json();expect(rejected.draftId).toBeNull();expect(rejected.wire.reason).toBe('invalid_grounded_proposal');
  });
  it('requires an executed independent review and current recipient scope for the retained package',async()=>{
    expect((await h.request('drafts/'+draftId+'/exports',{recipientSubject:h.actors[1].subject,approvedOnly:true})).status).toBe(409);
    const review=await h.request('drafts/'+draftId+'/reviews',{decision:'approve',reason:'Synthetic reviewer compared current/prior approved versions, before text, replacements and source receipt identities. Not legal advice or professional review.'},1);expect(review.status).toBe(200);
    const allowed=await h.request('drafts/'+draftId+'/exports',{recipientSubject:h.actors[1].subject,approvedOnly:true});expect(allowed.status).toBe(200);expect(await allowed.json()).toMatchObject({watermark:'REVIEWED',distribution:'not_performed',specific:{submission:'not_performed',legalApplicability:'professional_review_required'}});
    const denied=await h.request('drafts/'+draftId+'/exports',{recipientSubject:h.actors[2].subject,approvedOnly:true});expect(denied.status).toBe(403);
  });
});
