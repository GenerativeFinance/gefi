import { canonical } from '@gefi/schemas/domain/common';
import { z } from 'zod';
import { DocumentError,generationRequest,generationResponse,type VerifiedDocument } from './grounded-document';
const config=z.object({comparisonId:z.string(),comparisonManifestDigest:z.string().regex(/^[a-f0-9]{64}$/),baselineRunId:z.string(),scenarioRunId:z.string(),metric:z.string(),register:z.enum(['board','specialist','supervisory'])}).strict();
export function narrativeBinding(document:VerifiedDocument){
 const d=document.data;if(d.capability!=='scenario-narrative-engine')throw new DocumentError(502,'scenario_narrative_required');
 const c=config.parse(d.context.configuration);
 const keys=Object.keys(c).filter(k=>k!=='metric');
 const specific=Object.fromEntries(keys.map(k=>[k,d.specific[k]]));
 if(canonical(specific)!==canonical(Object.fromEntries(keys.map(k=>[k,c[k as keyof typeof c]]))))throw new DocumentError(502,'scenario_binding_mismatch');
 const left=d.sources.find(s=>s.receipt.runId===c.baselineRunId),right=d.sources.find(s=>s.receipt.runId===c.scenarioRunId);
 if(!left||!right||d.sources.some(s=>s.manifest.body.parameters.comparisonId!==c.comparisonId||s.manifest.body.parameters.comparisonManifestDigest!==c.comparisonManifestDigest))throw new DocumentError(502,'scenario_binding_mismatch');
 return {...c,baselineSourceId:left.sourceId,scenarioSourceId:right.sourceId,upstreamBaselineRunId:left.manifest.body.parameters.upstreamRunId??null,upstreamScenarioRunId:right.manifest.body.parameters.upstreamRunId??null};
}
/** Owner adapter prerequisite, not a new endpoint or caller assertion of authorization.
 * It must resolve current project/model/scenario and its admitted receipts under live server grants.
 * Generic attempt history and retained draft context are insufficient implementations. */
export type CurrentScenarioResolver=(scope:{organizationId:string;projectId:string;modelId:string;period:VerifiedDocument['data']['context']['period'];register:string},signal:AbortSignal)=>Promise<unknown>;
export async function regenerateCurrentNarrative(document:VerifiedDocument,organizationId:string,resolve:CurrentScenarioResolver|undefined,submit:(input:unknown,signal:AbortSignal)=>Promise<unknown>,signal:AbortSignal){
 if(!resolve)throw new DocumentError(503,'current_scenario_resolution_unavailable');
 const binding=narrativeBinding(document),d=document.data,scope={organizationId,projectId:d.context.projectId,modelId:d.context.modelId,period:d.context.period,register:binding.register};
 const read=async()=>{
  if(signal.aborted)throw new DOMException('Cancelled','AbortError');
  const request=generationRequest.parse(await resolve(scope,signal)),c=config.parse(request.context.configuration);
  if(request.capability!==d.capability||request.context.projectId!==scope.projectId||request.context.modelId!==scope.modelId||canonical(request.context.period)!==canonical(scope.period)||c.register!==scope.register||request.parentAttemptId!==d.attemptId||request.proofRequired)throw new DocumentError(409,'current_scenario_scope_mismatch');
  return request;
 };
 const first=await read(),current=await read();
 if(canonical(first)!==canonical(current))throw new DocumentError(409,'current_scenario_changed');
 if(signal.aborted)throw new DOMException('Cancelled','AbortError');
 // Existing service must still reauthorize at acceptance; these client checks grant no rights.
 return generationResponse.parse(await submit(current,signal));
}
