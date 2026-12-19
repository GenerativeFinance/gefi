import {AccessError} from "../authorization.js";
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {canonical} from '@gefi/schemas/domain/common';
import {Period,Citation,resolveCitation} from './grounding.js';
import type {DraftPolicy} from './service.js';
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const paragraphDigest=(text:string)=>createHash('sha256').update(text,'utf8').digest('hex');
const configuration=z.object({filingType:id,jurisdiction:id,requirementsVersion:id,priorFilingSourceId:id,priorPeriod:Period,redlines:z.array(z.object({paragraphId:id,beforeDigest:z.string().regex(/^[a-f0-9]{64}$/),citations:z.array(Citation).min(1).max(16)}).strict()).min(1).max(32)}).strict();
export function disclosurePolicyFor(now:()=>Date=()=>new Date()):DraftPolicy{return {experimentId:'GF-M80',authorize:(a,context)=>{const c=configuration.parse(context.configuration);if(!a.permissions.includes(`disclosures:${c.jurisdiction}:read`))throw new AccessError(403,'disclosure_jurisdiction_scope_required');},validate:(context,sources,plan)=>{
 const c=configuration.parse(context.configuration),today=now().toISOString().slice(0,10);
 if(c.priorPeriod.end>=context.period.start)throw new Error('prior_filing_period_must_precede_current');
 const prior=sources.find(s=>s.sourceId===c.priorFilingSourceId&&s.manifest.body.parameters.evidenceRole==='prior_filing');if(!prior||canonical(prior.payload.period)!==canonical(c.priorPeriod))throw new Error('pinned_prior_filing_required');
 for(const s of sources)if(s!==prior&&canonical(s.payload.period)!==canonical(context.period))throw new Error('disclosure_financial_period_mismatch');
 const requirements=sources.filter(s=>s.manifest.body.parameters.evidenceRole==='requirements');if(requirements.length!==1)throw new Error('dated_requirements_required');
 const p=requirements[0].manifest.body.parameters,from=z.iso.date().parse(p.effectiveFrom),until=z.iso.date().parse(p.effectiveUntil);
 if(p.jurisdiction!==c.jurisdiction||p.filingType!==c.filingType||p.requirementsVersion!==c.requirementsVersion||p.reviewed!==true||from>today||until<=today)throw new Error('requirements_obsolete_or_inapplicable');
 const financials=sources.filter(s=>s.manifest.body.parameters.evidenceRole==='financials');if(financials.some(s=>s.manifest.body.parameters.reviewed!==true))throw new Error('approved_financials_required');
 if(new Set(c.redlines.map(r=>r.paragraphId)).size!==c.redlines.length)throw new Error('duplicate_redline_paragraph');
 const cited=new Set<unknown>();
 const redlines=c.redlines.map(change=>{
  const before=prior.payload.paragraphs.find(p=>p.id===change.paragraphId);if(!before||paragraphDigest(before.text)!==change.beforeDigest)throw new Error('redline_before_digest_mismatch');
  const replacement=change.citations.map(citation=>{
   if(!plan.citations.some(p=>canonical(p)===canonical(citation)))throw new Error('redline_citation_omitted');const {source,fact}=resolveCitation(sources,citation);if(source===prior)throw new Error('current_evidence_required_for_replacement');const role=source.manifest.body.parameters.evidenceRole;cited.add(source);if(!['financials','risk','requirements'].includes(String(role))||role==='requirements'&&fact.basis!=='requirement')throw new Error('replacement_evidence_role_mismatch');
   return {citation,runId:source.receipt.runId,resultId:source.result.id,artifactDigest:source.receipt.artifact.sha256,metric:fact.metric,value:fact.value,unit:fact.unit,currency:fact.currency,basis:fact.basis,missingReason:fact.missingReason};
  });return {paragraphId:before.id,before:before.text,beforeDigest:change.beforeDigest,beforeTrust:'untrusted_prior_filing_data',replacementKind:'source_bound_facts',replacement};
 });
 // Any supplied risk source that no redline cites is an omitted risk section, not a pass: block approval explicitly.
 // Citing one risk source does not cover another.
 const risks=sources.filter(s=>s.manifest.body.parameters.evidenceRole==='risk'),uncitedRisk=risks.some(s=>!cited.has(s));
 const missing=[...(financials.length?[]:['approved_financials']),...(risks.length?[]:['risk_evidence'])];
 return {filingType:c.filingType,jurisdiction:c.jurisdiction,requirementsVersion:c.requirementsVersion,requirementsArtifactDigest:requirements[0].receipt.artifact.sha256,priorFilingArtifactDigest:prior.receipt.artifact.sha256,redlines,unchangedParagraphs:prior.payload.paragraphs.filter(p=>!c.redlines.some(r=>r.paragraphId===p.id)).map(p=>({id:p.id,text:p.text,sha256:paragraphDigest(p.text),trust:'untrusted_prior_filing_data'})),missingInformation:[...missing.map(role=>({role,status:'missing_source'})),...(uncitedRisk?[{role:'risk_evidence',status:'supplied_not_cited'}]:[])],approvalBlockedReasons:[...missing.map(role=>'missing_'+role),...(uncitedRisk?['uncited_risk_evidence']:[])],legalApplicability:'professional_review_required',submission:'not_performed'};
 }};}
export const disclosurePolicy=disclosurePolicyFor();
