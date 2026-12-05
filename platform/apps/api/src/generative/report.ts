import {AccessError} from "../authorization.js";
import {z} from 'zod';
import {canonical} from '@gefi/schemas/domain/common';
import type {DraftPolicy} from './service.js';
import {evidenceClasses} from './grounding.js';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const configuration=z.object({kind:z.enum(['board','lp']),investorScope:id,performanceRunId:id,markSnapshotId:id,commentaryVersion:id}).strict();
export const reportPolicy:DraftPolicy={experimentId:'GF-M78',authorize:(a,context)=>{const c=configuration.parse(context.configuration);if(!a.permissions.includes(`reports:${c.kind}:${c.investorScope}:read`))throw new AccessError(403,'report_recipient_scope_required');},validate:(context,sources)=>{
 const c=configuration.parse(context.configuration);if(sources.some(s=>canonical(s.payload.period)!==canonical(context.period)))throw new Error('report_period_mismatch');
 for(const s of sources)if(s.manifest.body.parameters.investorScope!==c.investorScope)throw new Error('report_investor_scope_mismatch');
 const role=(name:string)=>sources.filter(s=>s.manifest.body.parameters.evidenceRole===name),performance=role('performance');
 if(performance.length!==1||performance[0].receipt.runId!==c.performanceRunId)throw new Error('pinned_performance_run_required');
 const marks=role('marks');if(marks.length&&marks.some(s=>s.manifest.body.parameters.markSnapshotId!==c.markSnapshotId))throw new Error('corrected_mark_snapshot_mismatch');
 const commentary=role('commentary');if(commentary.some(s=>s.manifest.body.parameters.commentaryVersion!==c.commentaryVersion||s.manifest.body.parameters.reviewed!==true))throw new Error('approved_commentary_required');
 const figures=performance[0].payload.facts.filter(f=>f.qualifiers.includes('performance_metric')).map(f=>{
  const fee=f.qualifiers.filter(q=>q==='gross'||q==='net'),realisation=f.qualifiers.filter(q=>q==='realised'||q==='unrealised');if(fee.length!==1||realisation.length!==1)throw new Error('gross_net_or_realisation_ambiguous');
  return {sourceId:performance[0].sourceId,factId:f.id,metric:f.metric,value:f.value,unit:f.unit,currency:f.currency,feeBasis:fee[0],realisation:realisation[0]};
 });if(!figures.length)throw new Error('performance_figures_unavailable');
 const residual=performance[0].payload.facts.find(f=>f.metric==='reconciliation_residual'),reconciliation=residual?.value!==null&&residual?.value!==undefined&&/^-?0(?:\.0+)?$/.test(residual.value)?'engine_reconciled':'unavailable_or_failed';
 const missing=['cash_flows','marks','commentary'].filter(r=>!role(r).length);
 return {kind:c.kind,investorScope:c.investorScope,performanceRunId:c.performanceRunId,markSnapshotId:c.markSnapshotId,commentaryVersion:c.commentaryVersion,figures,reconciliation,evidenceClasses:evidenceClasses(sources),sections:['performance','cash_flows','marks','fees','risks','commentary'].map(name=>({name,status:missing.includes(name)?'missing_information':'source_bound'})),missingInformation:missing.map(role=>({role,status:'missing_source'})),approvalBlockedReasons:[...missing.map(r=>'missing_'+r),...(reconciliation==='engine_reconciled'?[]:['performance_reconciliation_unavailable_or_failed'])],distribution:'not_performed',standardsCertification:'not_established'};
}};
