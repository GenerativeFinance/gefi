import {z} from 'zod';
import {canonical} from '@gefi/schemas/domain/common';
import type {DraftPolicy} from './service.js';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const configuration=z.object({templateId:id,templateVersion:id}).strict();
const requiredRoles=['deal_file','financials','valuation','risk'];
const sections=['summary','financial_figures','valuation','risks','covenants','assumptions','unresolved_diligence'];
export const memoPolicy:DraftPolicy={experimentId:'GF-M77',validate:(context,sources)=>{
 const c=configuration.parse(context.configuration);
 if(sources.some(s=>canonical(s.payload.period)!==canonical(context.period)))throw new Error('memo_period_mismatch');
 const template=sources.find(s=>s.manifest.body.parameters.evidenceRole==='template');if(!template||template.manifest.body.parameters.templateId!==c.templateId||template.manifest.body.parameters.templateVersion!==c.templateVersion||template.manifest.body.parameters.reviewed!==true)throw new Error('reviewed_template_required');
 const role=(name:string)=>sources.filter(s=>s.manifest.body.parameters.evidenceRole===name);
 if(role('deal_file').some(s=>s.manifest.body.parameters.reviewed!==true))throw new Error('reviewed_deal_file_required');
 const missing=requiredRoles.filter(r=>!role(r).length),risks=sources.flatMap(s=>s.payload.facts.filter(f=>f.qualifiers.includes('adverse')||f.qualifiers.includes('covenant_breached')).map(f=>({sourceId:s.sourceId,factId:f.id,severity:f.severity,qualifiers:f.qualifiers})));
 if(risks.some(r=>r.severity!=='critical'))throw new Error('adverse_risk_requires_critical_marker');
 const residual=role('financials').flatMap(s=>s.payload.facts).find(f=>f.metric==='reconciliation_residual');
 const reconciliation=!residual||residual.value===null?'unavailable':/^-?0(?:\.0+)?$/.test(residual.value)?'engine_reconciled':'failed';
 return {templateId:c.templateId,templateVersion:c.templateVersion,sections:sections.map(name=>({name,status:missing.length?'contains_missing_information':'source_bound'})),missingInformation:missing.map(role=>({role,status:'missing_source'})),criticalRisks:risks,assumptions:sources.flatMap(s=>s.payload.facts.filter(f=>f.basis==='forecast'||f.basis==='scenario').map(f=>({sourceId:s.sourceId,factId:f.id,basis:f.basis}))),reconciliation,approvalBlockedReasons:[...missing.map(r=>'missing_'+r),...(reconciliation==='engine_reconciled'?[]:['financial_reconciliation_'+reconciliation])],judgment:'professional_review_required'};
}};
