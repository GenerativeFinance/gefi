/** Actual Python producer bytes + public synthetic roles; never a language evaluation. */
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {buildManifest,type OutputReceipt} from '../../schemas/src/domain/manifests';
import {DOMAIN_VERSION,bytesDigest,canonical,digest} from '../../schemas/src/domain/common';
import {ExperimentPlan,ExperimentResult} from '../../schemas/src/domain/evidence';
import {GroundingPayload,type SourceBundle} from '../../../apps/api/src/generative/grounding';
import {scopedDomainId} from '../../../apps/api/src/domain-access';
import type {Repository} from '../src/index';

export const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
type ProducerSource={role:string;payload:GroundingPayload;parameters:Record<string,unknown>};
type ProducerCase={id:string;input:Record<string,unknown>;result:Record<string,unknown>;inputSha256:string;resultSha256:string;sources:ProducerSource[]};
export type ProducerEvidence={issue:number;originalExperiment:{id:string;study:string;inputsSha256:string;modified:false};producerErrors?:{id:string;code:string;stage:string;input:unknown}[];cases:ProducerCase[];provenance:{sourceRevision:string;sourceDigest:string;engine:{id:string;sha256:string;bytes:number;mediaType:string};environment:Record<string,string>;mode:string;languageEvaluation:string}};
export function produce(issue:number):ProducerEvidence {
  const cwd=fileURLToPath(new URL('../../../services/quant-engine/',import.meta.url));
  const python=process.env.GEFI_DOCUMENT_PYTHON;
  if(!python)throw new Error('GEFI_DOCUMENT_PYTHON is required: no skipped or canned producer can satisfy this gate');
  const revision=execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim();
  const result=JSON.parse(execFileSync(python,['-m','gefi_quant.document_workflow','--issue',String(issue),'--source-revision',revision],{cwd,encoding:'utf8',maxBuffer:4*1024*1024})) as ProducerEvidence;
  if(result.provenance.sourceRevision!==revision||result.provenance.mode!=='public_synthetic_citation_component_only')throw new Error('producer_identity_mismatch');
  const frozen=readFileSync(new URL(`../../../services/quant-engine/tests/reference_studies/${result.originalExperiment.study}`,import.meta.url));
  if(sha(frozen)!==result.originalExperiment.inputsSha256)throw new Error('registered_experiment_changed');
  for(const item of result.cases){
    if(sha(canonical(item.input))!==item.inputSha256||sha(canonical(item.result))!==item.resultSha256)throw new Error('producer_snapshot_digest_mismatch');
    for(const source of item.sources)GroundingPayload.parse(source.payload);
  }
  return result;
}

export async function bundle(evidence:ProducerEvidence,item:ProducerCase,source:ProducerSource,tenantId:string,projectId:string):Promise<SourceBundle> {
  const bytes=Buffer.from(canonical(source.payload)),scope={tenantId,projectId},now=new Date().toISOString();
  const manifest=await buildManifest({schemaVersion:DOMAIN_VERSION,scope,
    modelDefinitionId:`document-workflow-${evidence.issue}`,modelVersionId:String(item.result.modelVersion??item.result.projectionVersion).replaceAll('.','_'),
    sourceRevision:evidence.provenance.sourceRevision,sourceDigest:evidence.provenance.sourceDigest,
    environmentDigest:await digest('document-workflow-environment',evidence.provenance.environment),engine:evidence.provenance.engine,
    datasets:[],transforms:[],numericalSemanticsId:'grounding-payload-projection-1_0_0',
    parameters:{...source.parameters,evidenceRole:source.role,publicSynthetic:true,caseId:item.id,producerVersion:item.result.modelVersion,
      inputSha256:item.inputSha256,producerResultSha256:item.resultSha256,originalExperiment:evidence.originalExperiment},
    policies:[await digest('document-workflow-policy',{use:'public synthetic component conformance only',languageEvaluation:'not_run'})],
    ceilings:{cpuSeconds:30,memoryBytes:268435456,wallSeconds:60,artifactBytes:1048576,gpuCount:0,spendingMicros:'0'},requestedAssurance:'none'});
  const runId='run-'+randomUUID(),attemptId='attempt-'+randomUUID();
  const attempts=[{id:attemptId,runId,manifestId:manifest.manifestId,parentAttemptId:null,createdAt:now}];
  const receipt:OutputReceipt={id:'receipt-'+randomUUID(),scope,runId,attemptId,manifestId:manifest.manifestId,modelVersionId:manifest.body.modelVersionId,
    artifact:{id:randomUUID(),sha256:await bytesDigest(bytes),bytes:bytes.length,mediaType:'application/json'},createdAt:now};
  // One executed schema check for this exact source payload. This is deliberately
  // a separate component plan, not a forged re-use of the GF-M78 experiment result.
  const conformance=GroundingPayload.safeParse(source.payload).success?1:0;
  // Bind the component plan version to the complete existing manifest digest,
  // including producer/environment changes with identical numeric inputs.
  const plan=ExperimentPlan.parse({schemaVersion:DOMAIN_VERSION,id:`document-${evidence.issue}-${source.role}`,version:`v2-${manifest.manifestId}`,scope,manifestId:manifest.manifestId,
    criteria:[{id:'payload-schema',metricId:'payload-schema',unit:'count',operator:'eq',threshold:1,description:'Actual Python-produced source payload conforms to the existing private grounding schema; no language-quality claim.'}],requiredArtifactRoles:['grounding-payload'],requiredSuite:true});
  const result=ExperimentResult.parse({schemaVersion:DOMAIN_VERSION,id:'result-'+randomUUID(),experimentId:plan.id,experimentVersion:plan.version,scope,
    wire:{schemaVersion:'gefi.contracts.v1',runId,status:conformance?'passed':'failed',sourceRevision:manifest.body.sourceRevision},attemptId,parentAttemptId:null,
    manifestId:manifest.manifestId,environmentDigest:manifest.body.environmentDigest,dataVersions:[],configurationDigest:await digest('configuration',manifest.body.parameters),
    criteriaDigest:await digest('criteria',plan.criteria),metrics:[{id:'payload-schema',value:conformance,unit:'count',denominator:1,interval:null}],
    artifacts:[{role:'grounding-payload',receiptId:receipt.id}],suite:{collected:1,passed:conformance,failed:1-conformance,skipped:0},processExitCode:conformance?0:1,
    startedAt:now,completedAt:now,states:{computation:conformance?'passed':'failed',proof:'not_run',privacy:'not_run',review:'unreviewed'},
    limitations:['Executed source-schema conformance over public synthetic producer bytes. Not the registered GF model experiment, model-language evaluation, or human review.']});
  return {sourceId:receipt.id,bytes,manifest,receipt,attempts,plan,result};
}

export async function persist(repo:Repository,tenantId:string,modelId:string,userId:string,bundles:SourceBundle[],stamp:Date) {
  await repo.transaction(tenantId,async state=>{
    for(const {manifest,receipt,attempts:[attempt],plan,result,bytes} of bundles){
      const projectId=manifest.body.scope.projectId,common={organizationId:tenantId,projectId,manifestId:manifest.manifestId,createdAt:stamp};
      const attemptId=scopedDomainId(projectId,attempt.id),planId=scopedDomainId(projectId,`${plan.id}:${plan.version}`);
      state.runManifests.push({id:manifest.manifestId,organizationId:tenantId,projectId,manifest,createdAt:stamp});
      state.runAttempts.push({...common,id:attemptId,runId:attempt.runId,parentAttemptId:null,attempt});
      // Manifest-bound plans are immutable. A new source snapshot has a new
      // plan version; never overwrite the original experiment or source record.
      state.experimentPlans.push({...common,id:planId,plan});
      state.experimentResults.push({...common,id:scopedDomainId(projectId,result.id),planId,runId:attempt.runId,attemptId,result});
      const identical=state.artifacts.find(a=>a.organizationId===tenantId&&a.modelId===modelId&&a.kind==='export'&&a.sha256===receipt.artifact.sha256);
      if(identical)receipt.artifact.id=identical.id;
      else state.artifacts.push({id:receipt.artifact.id,organizationId:tenantId,modelId,modelVersion:1,kind:'export',content:Buffer.from(bytes).toString('utf8'),
        sha256:receipt.artifact.sha256,mediaType:receipt.artifact.mediaType,createdBy:userId,createdAt:stamp});
      state.runOutputs.push({...common,id:scopedDomainId(projectId,receipt.id),attemptId,runId:attempt.runId,receipt});
    }
  });
}
