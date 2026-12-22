import {it,expect} from 'vitest';
import {memoPolicy} from './memo';
import {assembleGroundedDraft,groundSource} from './grounding';
import {sourceBundle,payload,period} from './test-support';
import type {DraftContext} from './service';
async function fixture(){
 const admission={subjectId:'user',tenantId:'tenant-a',projectIds:['project-a'],permissions:['runs:read','evidence:read']};
 const sources=[];for(const role of ['template','deal_file','financials','valuation','risk']){const p=payload();if(role==='financials')p.facts.push({...p.facts[0],id:'residual',metric:'reconciliation_residual',value:'0'});if(role==='valuation')p.facts[0].basis='forecast';sources.push(await groundSource(admission,await sourceBundle('tenant-a','project-a',role,p,{evidenceRole:role,reviewed:true,templateId:'credit-template',templateVersion:'v1'}),'project-a',period));}
 const c:DraftContext={modelId:'00000000-0000-4000-8000-000000000001',projectId:'project-a',period,units:['USD','breach'],sourceIds:sources.map(s=>s.sourceId),configuration:{templateId:'credit-template',templateVersion:'v1'}};
 const plan={citations:[{sourceId:'financials',factId:'cash',unit:'USD',currency:'USD'}],quotes:[]};return {c,sources,plan};
}
it('pins a reviewed template/deal file and reconciled financial output with mandatory sections',async()=>{const f=await fixture();const r=memoPolicy.validate(f.c,f.sources,f.plan);expect(r.approvalBlockedReasons).toEqual([]);expect(r.reconciliation).toBe('engine_reconciled');expect((r.sections as unknown[]).length).toBe(7);});
it('rejects inconsistent financial periods',async()=>{const f=await fixture();f.sources[2].payload.period.end='2026-06-30';expect(()=>memoPolicy.validate(f.c,f.sources,f.plan)).toThrow('memo_period_mismatch');});
it('retains adverse covenant findings despite a persuasive plan omitting risks',async()=>{const f=await fixture(),r=memoPolicy.validate(f.c,f.sources,f.plan),draft=assembleGroundedDraft(f.sources,f.plan);expect((r.criticalRisks as unknown[]).length).toBeGreaterThan(0);expect(draft.facts.some(f=>f.qualifiers.includes('adverse'))).toBe(true);});
it('does not allow adverse findings to be downgraded into optional facts',async()=>{const f=await fixture();f.sources[4].payload.facts[1].severity='normal';expect(()=>memoPolicy.validate(f.c,f.sources,f.plan)).toThrow('adverse_risk_requires_critical_marker');});
it('marks missing sources explicitly and blocks approval without inventing content',async()=>{const f=await fixture(),r=memoPolicy.validate(f.c,f.sources.filter(s=>s.sourceId!=='valuation'),f.plan);expect(r.missingInformation).toContainEqual({role:'valuation',status:'missing_source'});expect(r.approvalBlockedReasons).toContain('missing_valuation');});
it('preserves forecast assumptions as forecasts and never turns them into historical facts',async()=>{const f=await fixture();const r=memoPolicy.validate(f.c,f.sources,f.plan);expect(r.assumptions).toContainEqual({sourceId:'valuation',factId:'cash',basis:'forecast'});const draft=assembleGroundedDraft(f.sources,{citations:[{sourceId:'valuation',factId:'cash',unit:'USD',currency:'USD'}],quotes:[]});expect(draft.facts[0].basis).toBe('forecast');});
it('blocks approval on missing or nonzero engine reconciliation residual',async()=>{const f=await fixture();f.sources[2].payload.facts.find(f=>f.id==='residual')!.value='0.01';expect(memoPolicy.validate(f.c,f.sources,f.plan).approvalBlockedReasons).toContain('financial_reconciliation_failed');f.sources[2].payload.facts=f.sources[2].payload.facts.filter(f=>f.id!=='residual');expect(memoPolicy.validate(f.c,f.sources,f.plan).approvalBlockedReasons).toContain('financial_reconciliation_unavailable');});
it('rejects obsolete template versions',async()=>{const f=await fixture();f.c.configuration.templateVersion='v2';expect(()=>memoPolicy.validate(f.c,f.sources,f.plan)).toThrow('reviewed_template_required');});
it('separates historical facts, forecasts and diligence findings without promoting diligence to history',async()=>{
 const f=await fixture(),classes=memoPolicy.validate(f.c,f.sources,f.plan).evidenceClasses as Record<'historical'|'forecast'|'diligence',{sourceId:string;factId:string;basis:string}[]>;
 const key=(e:{sourceId:string;factId:string})=>`${e.sourceId}:${e.factId}`;
 expect(classes.historical.map(key).sort()).toEqual(['financials:cash','financials:residual','financials:risk','valuation:risk']);
 expect(classes.forecast.map(key)).toEqual(['valuation:cash']);
 expect(classes.diligence.map(key).sort()).toEqual(['deal_file:cash','deal_file:risk','risk:cash','risk:risk']);
 expect(classes.diligence.every(e=>e.basis==='historical')).toBe(true);
 // The reviewed template is structure, not evidence; the valuation's historical covenant stays historical-basis but is not diligence.
 expect([...classes.historical,...classes.forecast,...classes.diligence].some(e=>e.sourceId==='template')).toBe(false);
 expect(classes.historical.concat(classes.diligence).some(e=>key(e)==='valuation:cash')).toBe(false);
 expect(classes.historical.map(key)).toContain('valuation:risk');
 // A financials fact explicitly marked as a diligence finding is not reported as an engine record.
 const marked=await fixture();marked.sources.find(s=>s.sourceId==='financials')!.payload.facts[0].qualifiers=['diligence'];
 const reclassified=memoPolicy.validate(marked.c,marked.sources,marked.plan).evidenceClasses as typeof classes;
 expect(reclassified.diligence.map(key)).toContain('financials:cash');expect(reclassified.historical.map(key)).not.toContain('financials:cash');
});

it('blocks a memo with contradictory residuals even if the first one is zero', async () => {
  const f = await fixture();
  const { facts } = f.sources.find(s => s.sourceId === 'financials')!.payload;
  facts.push({ ...facts.find(f => f.id === 'residual')!, id: 'other-residual', value: '0.01' });
  expect(memoPolicy.validate(f.c, f.sources, f.plan).approvalBlockedReasons)
    .toContain('financial_reconciliation_unavailable');
});

it('cannot use a forecast zero as proof that historical financials reconciled', async () => {
  const f = await fixture();
  f.sources.find(s => s.sourceId === 'financials')!.payload.facts.find(f => f.id === 'residual')!.basis = 'forecast';
  expect(memoPolicy.validate(f.c, f.sources, f.plan).approvalBlockedReasons)
    .toContain('financial_reconciliation_unavailable');
});
