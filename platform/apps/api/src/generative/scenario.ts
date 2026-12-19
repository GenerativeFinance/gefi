import {z} from 'zod';
import type {DraftPolicy} from './service.js';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const config=z.object({comparisonId:id,comparisonManifestDigest:z.string().regex(/^[a-f0-9]{64}$/),baselineRunId:id,scenarioRunId:id,metric:id,register:z.enum(['board','specialist','supervisory'])}).strict();
const zero=(v:string)=>/^-?0(?:\.0+)?$/.test(v);
export const scenarioPolicy:DraftPolicy={experimentId:'GF-M79',validate:(context,sources,plan)=>{
 const c=config.parse(context.configuration);if(sources.length!==2||c.baselineRunId===c.scenarioRunId)throw new Error('one_pinned_scenario_comparison_required');
 const baseline=sources.find(s=>s.receipt.runId===c.baselineRunId),scenario=sources.find(s=>s.receipt.runId===c.scenarioRunId);if(!baseline||!scenario||baseline.manifest.body.numericalSemanticsId!==scenario.manifest.body.numericalSemanticsId)throw new Error('cross_run_comparison');
 for(const s of sources)if(s.manifest.body.parameters.comparisonId!==c.comparisonId||s.manifest.body.parameters.comparisonManifestDigest!==c.comparisonManifestDigest)throw new Error('comparison_manifest_mismatch');
 if(plan.quotes.length)throw new Error('unreviewed_causal_language_unsupported');
 const base=baseline.payload.facts.find(f=>f.metric===c.metric&&!f.qualifiers.some(q=>q.startsWith('delta_'))),deltas=scenario.payload.facts.filter(f=>f.metric===c.metric&&f.qualifiers.some(q=>q.startsWith('delta_')));
 if(!base||base.value===null||!deltas.length)throw new Error('baseline_or_delta_unavailable');
 const statements=deltas.map(f=>{
  const kind=f.qualifiers.filter(q=>['delta_absolute','delta_percent','delta_percentage_point'].includes(q));if(kind.length!==1)throw new Error('delta_semantics_ambiguous');
  if(f.basis!=='scenario'||f.currency!==base.currency||kind[0]==='delta_absolute'&&f.unit!==base.unit||kind[0]==='delta_percent'&&f.unit!=='percent'||kind[0]==='delta_percentage_point'&&(f.unit!=='percentage_point'||base.unit!=='percent'))throw new Error('delta_unit_mismatch');
  if(kind[0]==='delta_percent'&&zero(base.value!)){if(f.value!==null||f.missingReason!=='zero_baseline')throw new Error('zero_baseline_percent_unavailable');}
  // A stated change carries exactly one direction: a cited figure never carries two signs.
  if(f.value!==null&&f.qualifiers.filter(q=>q.startsWith('direction_')).length!==1)throw new Error('delta_direction_ambiguous');
  let direction='unavailable';if(f.value!==null){direction=zero(f.value)?'unchanged':f.value.startsWith('-')?'decrease':'increase';if(!f.qualifiers.includes('direction_'+direction))throw new Error('delta_sign_reversal');}
  return {sourceId:scenario.sourceId,factId:f.id,kind:kind[0],direction,value:f.value,unit:f.unit,missingReason:f.missingReason,assurance:'conditional_scenario_output'};
 });
 const residual=scenario.payload.facts.find(f=>f.metric==='attribution_residual');if(residual?.value!==null&&residual?.value!==undefined&&!zero(residual.value))throw new Error('attribution_reconciliation_failed');
 return {comparisonId:c.comparisonId,comparisonManifestDigest:c.comparisonManifestDigest,baselineRunId:c.baselineRunId,scenarioRunId:c.scenarioRunId,register:c.register,statements,decomposition:residual?.value!==null&&residual?.value!==undefined?'engine_reconciled':'unavailable',causalClaims:'unsupported',limitations:['Scenario changes are conditional engine outputs; no real-economy causal claim.','Missing contributor decomposition is unavailable, never inferred.']};
}};
