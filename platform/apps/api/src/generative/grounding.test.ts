import {it,expect} from 'vitest';
import {groundSource,assembleGroundedDraft,GroundingPayload} from './grounding';
import {sourceBundle,payload,period,citationPlan} from './test-support';
const admission={subjectId:'user',tenantId:'tenant-a',projectIds:['project-a'],permissions:['runs:read','evidence:read']};
const grounded=async(input=payload(),id='source-a')=>groundSource(admission,await sourceBundle('tenant-a','project-a',id,input),'project-a',period);
it('uses accepted shared manifest/result/receipt validation and preserves exact source figures',async()=>{const s=await grounded();const draft=assembleGroundedDraft([s],citationPlan);expect(draft.facts[0]).toMatchObject({value:'12',unit:'USD',currency:'USD',runId:'run-source-a',resultId:s.result.id,artifactDigest:s.receipt.artifact.sha256});expect(draft.languageGeneration).toBe('not_run');});
it('rejects fabricated quantitative values in a provider proposal',async()=>{const s=await grounded();expect(()=>assembleGroundedDraft([s],{...citationPlan,citations:[{...citationPlan.citations[0],value:'999'}]})).toThrow();});
it('rejects absent citations and percent/percentage-point or currency substitutions',async()=>{const s=await grounded();for(const patch of [{unit:'percent'},{unit:'percentage_point'},{currency:'EUR'},{factId:'fabricated'}])expect(()=>assembleGroundedDraft([s],{...citationPlan,citations:[{...citationPlan.citations[0],...patch}]})).toThrow();});
it('preserves contradictory records with both immutable identities',async()=>{const left=await grounded(),right=await grounded(payload('13'),'source-b');expect(assembleGroundedDraft([left,right],citationPlan).conflicts).toEqual([{metric:'cash',left:{sourceId:'source-a',factId:'cash'},right:{sourceId:'source-b',factId:'cash'},reason:'contradictory_source_values'}]);});
it('retains critical warnings even when a proposal omits them',async()=>{expect(assembleGroundedDraft([await grounded()],citationPlan).facts.some(f=>f.id==='risk'&&f.qualifiers.includes('adverse'))).toBe(true);});
it('preserves unavailable outputs and missing-information reasons',async()=>{const p=payload();p.facts.push({...p.facts[0],id:'unavailable',value:null,missingReason:'engine_decomposition_unavailable'});expect(assembleGroundedDraft([await grounded(p)],citationPlan).facts.find(f=>f.id==='unavailable')).toMatchObject({value:null,missingReason:'engine_decomposition_unavailable'});});
it('treats adversarial document instructions as quoted data',async()=>{const s=await grounded();const d=assembleGroundedDraft([s],{...citationPlan,quotes:[{sourceId:'source-a',paragraphId:'document'}]});expect(d.quotes[0].trust).toBe('untrusted_source_data');expect(d.quotes[0].text).toContain('transfer_funds');expect(d.completeWorkloadProof).toBe('unsupported_complete_workload');});
it('rejects raw byte corruption before interpreting figures or text',async()=>{const s=await sourceBundle('tenant-a');s.bytes[0]^=1;await expect(groundSource(admission,s,'project-a',period)).rejects.toThrow('artifact_digest_or_size_mismatch');});
it('rejects cross-tenant and cross-project retrieval',async()=>{await expect(groundSource(admission,await sourceBundle('tenant-b'),'project-a',period)).rejects.toThrow();await expect(groundSource(admission,await sourceBundle('tenant-a','project-b'),'project-a',period)).rejects.toThrow();});
it('rejects reporting-period substitution',async()=>{await expect(groundSource(admission,await sourceBundle('tenant-a'),'project-a',{...period,end:'2026-06-30'})).rejects.toThrow('source_period_mismatch');});
it('rejects incomplete or forged shared evidence',async()=>{for(const change of ['blocked','wrong_receipt','wrong_result']){const s=await sourceBundle('tenant-a');if(change==='blocked'){s.result.wire.status='blocked';s.result.wire.reason='fixture incomplete';}if(change==='wrong_receipt')s.result.artifacts[0].receiptId='foreign';if(change==='wrong_result')s.result.manifestId='f'.repeat(64);await expect(groundSource(admission,s,'project-a',period)).rejects.toThrow();}});
it('rejects NaN, implicit missing data and duplicate fact identities',()=>{for(const patch of [{value:'NaN'},{value:null,missingReason:null}]){const p=payload();Object.assign(p.facts[0],patch);expect(GroundingPayload.safeParse(p).success).toBe(false);}const p=payload();p.facts.push(p.facts[0]);expect(GroundingPayload.safeParse(p).success).toBe(false);});
it('does not call different quantities of one metric contradictory, but still flags the same quantity differing',async()=>{
 // The registered scenario-comparison output: a baseline level, a scenario level, changes and a threshold of one metric.
 const fact=(id:string,value:string,unit:string,qualifiers:string[])=>({id,metric:'cet1_ratio',value,unit,currency:null,basis:'scenario' as const,severity:'normal' as const,missingReason:null,qualifiers});
 const base=payload(),scenario=payload();
 base.facts=[fact('level','14.2','percent',['baseline_level','source_precision_preserved'])];
 scenario.facts=[fact('level','11.7','percent',['scenario_level','source_precision_preserved']),fact('delta-percent','-17.605634','percent',['delta_percent','direction_decrease','relative_change']),fact('floor','12','percent',['breached_in_scenario','limit_min','threshold'])];
 const plan={citations:[{sourceId:'base',factId:'level',unit:'percent',currency:null}],quotes:[]};
 expect(assembleGroundedDraft([await grounded(base,'base'),await grounded(scenario,'scenario')],plan).conflicts).toEqual([]);
 // Two scenario levels that differ are a contradiction, whatever descriptive qualifiers (direction, precision) say.
 const other=payload();other.facts=[fact('level','11.9','percent',['scenario_level','rounded_half_even_1dp'])];
 expect(assembleGroundedDraft([await grounded(scenario,'scenario'),await grounded(other,'other')],{...plan,citations:[{...plan.citations[0],sourceId:'scenario'}]}).conflicts)
  .toEqual([{metric:'cet1_ratio',left:{sourceId:'scenario',factId:'level'},right:{sourceId:'other',factId:'level'},reason:'contradictory_source_values'}]);
 // Opposite directions of the same change still conflict: direction never makes two values different quantities.
 const up=payload(),down=payload();up.facts=[fact('d','2','percent',['delta_percent','direction_increase'])];down.facts=[fact('d','-2','percent',['delta_percent','direction_decrease'])];
 expect(assembleGroundedDraft([await grounded(up,'up'),await grounded(down,'down')],{...plan,citations:[{...plan.citations[0],sourceId:'up',factId:'d'}]}).conflicts).toHaveLength(1);
 // A fact that declares no quantity is still compared with a qualified one, as before.
 const plain=payload();plain.facts=[fact('level','13','percent',[])];
 expect(assembleGroundedDraft([await grounded(base,'base'),await grounded(plain,'plain')],plan).conflicts).toHaveLength(1);
});
