import {it,expect} from 'vitest';
import {reportPolicy} from './report';
import {assembleGroundedDraft,groundSource} from './grounding';
import {sourceBundle,payload,period} from './test-support';
import type {DraftContext} from './service';
async function fixture(markSnapshotId = 'marks-v1'){
 const admission={subjectId:'user',tenantId:'tenant-a',projectIds:['project-a'],permissions:['runs:read','evidence:read','reports:lp:investor-a:read']},sources=[];
 for(const role of ['performance','cash_flows','marks','commentary']){const p=payload();if(role==='performance'){p.facts[0].qualifiers=['performance_metric','gross','unrealised'];p.facts.push({...p.facts[0],id:'net',value:'11',qualifiers:['performance_metric','net','realised']},{...p.facts[0],id:'residual',metric:'reconciliation_residual',value:'0',qualifiers:[]});}sources.push(await groundSource(admission,await sourceBundle('tenant-a','project-a',role,p,{evidenceRole:role,investorScope:'investor-a',markSnapshotId:role==='marks'?markSnapshotId:'marks-v1',commentaryVersion:'v1',reviewed:true}),'project-a',period));}
 const c:DraftContext={modelId:'00000000-0000-4000-8000-000000000001',projectId:'project-a',period,units:['USD','breach'],sourceIds:sources.map(s=>s.sourceId),configuration:{kind:'lp',investorScope:'investor-a',performanceRunId:'run-performance',markSnapshotId,commentaryVersion:'v1'}};
 const plan={citations:[{sourceId:'performance',factId:'cash',unit:'USD',currency:'USD'}],quotes:[]};return {admission,c,sources,plan};
}
it('keeps gross/net and realised/unrealised figures separately labeled with performance lineage',async()=>{const f=await fixture();const r=reportPolicy.validate(f.c,f.sources,f.plan);expect(r.figures).toMatchObject([{feeBasis:'gross',realisation:'unrealised',value:'12'},{feeBasis:'net',realisation:'realised',value:'11'}]);expect(r.approvalBlockedReasons).toEqual([]);expect(r.distribution).toBe('not_performed');});
it('rejects gross/net confusion and absent realised/unrealised labels',async()=>{const f=await fixture();f.sources[0].payload.facts[0].qualifiers.push('net');expect(()=>reportPolicy.validate(f.c,f.sources,f.plan)).toThrow('gross_net_or_realisation_ambiguous');f.sources[0].payload.facts[0].qualifiers=['performance_metric','gross'];expect(()=>reportPolicy.validate(f.c,f.sources,f.plan)).toThrow('gross_net_or_realisation_ambiguous');});
it('rejects mixed reporting periods',async()=>{const f=await fixture();f.sources[1].payload.period.end='2026-06-30';expect(()=>reportPolicy.validate(f.c,f.sources,f.plan)).toThrow('report_period_mismatch');});
it('rejects corrected marks pinned under an earlier snapshot',async()=>{const f=await fixture();f.c.configuration.markSnapshotId='marks-v2';expect(()=>reportPolicy.validate(f.c,f.sources,f.plan)).toThrow('corrected_mark_snapshot_mismatch');});
it('requires current independent recipient scope permission',async()=>{const f=await fixture();expect(()=>reportPolicy.authorize!({...f.admission,permissions:['drafts:read']},f.c,'export')).toThrow('report_recipient_scope_required');expect(()=>reportPolicy.authorize!(f.admission,f.c,'export')).not.toThrow();});
it('prevents mixing investor scopes and unrelated performance runs',async()=>{const f=await fixture();f.c.configuration.investorScope='investor-b';expect(()=>reportPolicy.validate(f.c,f.sources,f.plan)).toThrow('report_investor_scope_mismatch');const g=await fixture();g.c.configuration.performanceRunId='run-foreign';expect(()=>reportPolicy.validate(g.c,g.sources,g.plan)).toThrow('pinned_performance_run_required');});
it('blocks approval when engine reconciliation or mandatory reporting sources are missing',async()=>{const f=await fixture();f.sources[0].payload.facts=f.sources[0].payload.facts.filter(f=>f.id!=='residual');const r=reportPolicy.validate(f.c,f.sources.filter(s=>s.sourceId!=='cash_flows'),f.plan);expect(r.approvalBlockedReasons).toContain('performance_reconciliation_unavailable_or_failed');expect(r.missingInformation).toContainEqual({role:'cash_flows',status:'missing_source'});});
it('retains source figures exactly and requires current reviewed commentary',async()=>{const f=await fixture();expect(assembleGroundedDraft(f.sources,f.plan).facts[0].value).toBe('12');f.c.configuration.commentaryVersion='v2';expect(()=>reportPolicy.validate(f.c,f.sources,f.plan)).toThrow('approved_commentary_required');});
it('labels report figures as historical or forecast and keeps forward-looking commentary out of the historical record',async()=>{
 const f=await fixture();f.sources.find(s=>s.sourceId==='commentary')!.payload.facts[0].basis='forecast';
 const classes=reportPolicy.validate(f.c,f.sources,f.plan).evidenceClasses as Record<'historical'|'forecast'|'diligence',{sourceId:string;factId:string}[]>;
 const key=(e:{sourceId:string;factId:string})=>`${e.sourceId}:${e.factId}`;
 expect(classes.forecast.map(key)).toEqual(['commentary:cash']);
 expect(classes.historical.map(key)).not.toContain('commentary:cash');
 expect(classes.historical.map(key)).toEqual(expect.arrayContaining(['performance:cash','performance:net','marks:cash','cash_flows:cash']));
 expect(classes.diligence).toEqual([]);
});

it('rejects corrected marks paired with performance calculated from a different snapshot', async () => {
  const f = await fixture('marks-v2');
  expect(() => reportPolicy.validate(f.c, f.sources, f.plan)).toThrow('performance_mark_snapshot_mismatch');
});

it('keeps a report with conflicting engine residuals as a draft in either source order', async () => {
  const f = await fixture();
  const { facts } = f.sources[0].payload;
  facts.push({ ...facts.find(f => f.id === 'residual')!, id: 'other-residual', value: '0.01' });
  for (let check = 0; check < 2; check++) {
    const report = reportPolicy.validate(f.c, f.sources, f.plan);
    expect(report.approvalBlockedReasons).toContain('performance_reconciliation_unavailable_or_failed');
    facts.reverse();
  }
});

it('blocks approval if there is no common currency for performance amounts', async () => {
  const f = await fixture();
  f.sources[0].payload.facts.find(fact => fact.id === 'net')!.currency = 'EUR';
  expect(reportPolicy.validate(f.c, f.sources, f.plan).approvalBlockedReasons)
    .toContain('performance_currency_mismatch');
});
