import {z} from 'zod';
import {bytesDigest,canonical} from '@gefi/schemas/domain/common';
import {readProjectFinanceSchedule,type ProjectSchedulePorts} from '../../../../api/src/model-results/project-finance-schedule-readback.ts';
import archive from './project-scenario-archive.json' with {type:'json'};
import pin from './project-scenario-pins.json' with {type:'json'};
export const projectScenarioPin=pin;
export const projectScenarioChanges=[['original','Original retained configuration'],['moved','Operation phase starts one year later'],['missing','Candidate missing DSCR definition']] as const;
export type ProjectScenarioQuery={scenario?:string|string[];change?:string|string[];receipt?:string|string[];manifest?:string|string[]};
const querySchema=z.object({scenario:z.literal('base').default('base'),change:z.enum(['original','moved','missing']).default('original'),receipt:z.string().optional(),manifest:z.string().optional()});
const recordSchema=z.object({schema:z.literal('gefi.public.project-scenario-reference.v1'),records:z.object({retained:z.string(),moved:z.string(),missing:z.string()})});
/** Public synthetic archive ports only. These are never used for private project results. */
export async function readProjectScenario(query:ProjectScenarioQuery,raw:unknown=archive){
 const q=querySchema.parse(query),a=recordSchema.parse(raw);
 for(const key of ['retained','moved','missing'] as const){
  const bytes=new TextEncoder().encode(a.records[key]);
  if(bytes.length!==pin.records[key].bytes||await bytesDigest(bytes)!==pin.records[key].sha256)throw new Error('Project reference bytes changed; no result is shown.');
 }
 const base=JSON.parse(a.records.retained);
 if(q.receipt!==undefined&&q.receipt!==base.receipt.id||q.manifest!==undefined&&q.manifest!==base.manifest.manifestId)throw new Error('The requested receipt or manifest is not in this reference archive.');
 const selected={scope:base.result.scope,resultId:base.result.id,modelVersionId:base.manifest.body.modelVersionId};
 const assertScope=(scope:unknown)=>{if(canonical(scope)!==canonical(selected.scope))throw new Error('Reference scope mismatch');};
 const ports:ProjectSchedulePorts={
  async getResult(scope,id){assertScope(scope);if(id!==base.result.id)throw new Error('Reference result mismatch');return base.result;},
  async getRun(scope,id){assertScope(scope);if(id!==base.attempt.runId)throw new Error('Reference run mismatch');return {manifest:base.manifest,attempts:[base.attempt]};},
  async retrieveArtifact(scope,id,role){assertScope(scope);if(id!==base.result.id||role!=='valuation_result')throw new Error('Reference artifact mismatch');return {receipt:base.receipt,bytes:new TextEncoder().encode(base.artifactContent)};},
 };
 const candidate=q.change==='original'?null:JSON.parse(a.records[q.change]);
 const trace=await readProjectFinanceSchedule(ports,selected,candidate?.candidate);
 // Display is derived anew from the original shared reader, never the stored projection alone.
 const originalInput=base.manifest.body.parameters.input;
 const periods=(originalInput.periods as {startDate:string;endExclusive:string;phase:string}[]).map(p=>({...p,
  observation:(trace.retained.construction.periods.find(row=>row.endExclusive===p.endExclusive)??
   trace.retained.observationSchedule.dates.find(row=>row.date===p.endExclusive))?.observation??'not_in_retained_output'}));
 return {query:q,trace,candidateRejection:candidate?.producerRejection??null,
  periods,
  currency:originalInput.currency as string,minorDigits:originalInput.minorDigits as number,
  execution:{status:'unavailable' as const,reason:'Public reference mode has no authorized GF-M42 run action. Reviewed registry declaration, activation, runtime dispatch and covenant/default policy approval remain required.'},
  receiptHref:`/evaluation/project-finance-reference?scenario=base&receipt=${encodeURIComponent(trace.binding.receiptId)}&manifest=${trace.binding.manifestId}&change=original#project-result`,
  archiveHref:pin.href,archiveSha256:pin.sha256};
}
