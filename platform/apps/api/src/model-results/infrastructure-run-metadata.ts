import {z} from "zod";
import {bytesDigest,canonical,digest,immutable,Scope,type Scope as ProjectScope} from "@gefi/schemas/domain/common";
import {ExperimentResult} from "@gefi/schemas/domain/evidence";
import {Attempt,OutputReceipt,verifyManifest,type RunManifest} from "@gefi/schemas/domain/manifests";

const version="infrastructure-indexed-tariffs-1_0_0";
const tag="infrastructure-indexed-tariffs-1.0.0";
// Exact separate #717 producer; the historical infrastructure-1.0.0 is not interchangeable.
const engineSha256="ecfecefd948e44ba60864630832b1e3976351ec55ea3bbcf3fb19c70d2f9d411";
const date=z.iso.date();
const period=z.object({startDate:date,endExclusive:date});
const publication=z.object({offset:z.number().int(),value:z.string(),sourceId:z.string(),availableDate:date});
const inputShape=z.object({dataClass:z.enum(["synthetic","historical","live"]),
 concession:z.object({completionDate:date,concessionEndExclusive:date,terminationDate:date.nullable(),
  project:z.object({currency:z.string(),minorDigits:z.number().int(),periods:z.array(period).min(1).max(120)})}),
 tariffPeriodStarts:z.array(date).min(1).max(120),tariffs:z.object({index:z.array(publication).max(256),
  escalation:z.object({type:z.literal("indexed"),indexId:z.string().min(1),lagPeriods:z.number().int().min(0).max(24)})})});
const outputShape=z.object({model:z.literal("GF-M43"),modelVersion:z.literal(tag),configurationSha256:z.string(),
 currency:z.string(),minorDigits:z.number().int(),dataClass:z.enum(["synthetic","historical","live"]),
 sourceIdentityStatus:z.literal("caller_declared_not_registry_verified"),
 computationStatus:z.enum(["computed","blocked_terminal_debt","blocked_default_terms_required","blocked_negative_cash_terms_required"]),
 indexAvailability:z.array(z.object({offset:z.number().int(),availableDate:date})),
 tariffPeriodBinding:z.array(z.object({periodIndex:z.number().int(),startDate:date,includedInProjectFinance:z.boolean()}))});
const selectionShape=z.object({scope:Scope,resultId:z.string().min(1),modelVersionId:z.literal(version),
 manifestId:z.string().regex(/^[a-f0-9]{64}$/),configurationDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export type InfrastructureMetadataSelection=z.infer<typeof selectionShape>;
/** Server-composed CURRENT-authorizing evidence/run/artifact ports only. Never
 * take callbacks/records from an HTTP caller. This reader issues no authority. */
export type InfrastructureMetadataPorts={
 getResult(scope:ProjectScope,id:string):Promise<unknown>;
 getRun(scope:ProjectScope,runId:string):Promise<{manifest:RunManifest;attempts:Attempt[]}>;
 retrieveArtifact(scope:ProjectScope,resultId:string,role:string):Promise<{receipt:OutputReceipt;bytes:Uint8Array}>;
};
const same=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
function fail(reason:string):never{throw new Error(`infrastructure_metadata_${reason}`);}
function projection(raw:unknown){
 const input=inputShape.parse(raw);
 const original=raw as {concession:Record<string,unknown>};
 if(["assetLifeYears","assetLifeRevision","assetLife"].some(key=>key in original.concession))fail("undeclared_asset_life");
 if(new Set(input.tariffs.index.map(row=>row.offset)).size!==input.tariffs.index.length||
  input.tariffPeriodStarts.length!==input.concession.project.periods.length||
  input.concession.project.periods.some((p,i)=>p.startDate!==input.tariffPeriodStarts[i]))fail("input_period_identity");
 return {dataClass:input.dataClass,
  concession:{status:"supplied_configuration_only",completionDate:input.concession.completionDate,
   concessionEndExclusive:input.concession.concessionEndExclusive,terminationDate:input.concession.terminationDate,
   sourcePath:"/parameters/input/concession",approvedDocumentRevision:null,approval:"unavailable_no_accepted_source_mapping"},
  publications:input.tariffs.index.map((row,i)=>({...row,sourcePath:`/parameters/input/tariffs/index/${i}`,
   identityStatus:"caller_label_and_supplied_date_only",acceptedSnapshotRevision:null})),
  publicationPolicy:{...input.tariffs.escalation,sourcePath:"/parameters/input/tariffs/escalation",
   approvedPolicyRevision:null,meaning:"supplied_index_and_lag_configuration_not_source_approval"},
  assetLife:{status:"unavailable_not_in_accepted_version",years:null,revision:null,
   reason:"Concession end and modeled horizon do not establish engineering asset life."},
  modeledHorizon:{startDate:input.concession.project.periods[0].startDate,
   endExclusive:input.concession.project.periods.at(-1)!.endExclusive,meaning:"supplied_analysis_grid_not_asset_life"},
  sourceApproval:{status:"unavailable_model_specific_mapping_required",reason:"Generic dataset bindings do not identify an approved concession document, publication vintage or asset-life revision."}};
}

/** Metadata readback only: no tariff, cash, maintenance, coverage or return math.
 * A candidate manifest is unexecuted input context and cannot replace a receipt. */
export async function readInfrastructureRunMetadata(ports:InfrastructureMetadataPorts,rawSelection:InfrastructureMetadataSelection,candidate?:RunManifest){
 const selected=selectionShape.parse(rawSelection);
 const result=ExperimentResult.parse(await ports.getResult(selected.scope,selected.resultId));
 if(result.id!==selected.resultId||!same(result.scope,selected.scope)||result.processExitCode!==0||
  !["passed","blocked"].includes(result.wire.status))fail("result_identity");
 const run=await ports.getRun(selected.scope,result.wire.runId),manifest=await verifyManifest(run.manifest),body=manifest.body;
 const attempt=run.attempts.map(a=>Attempt.parse(a)).find(a=>a.id===result.attemptId);
 if(manifest.manifestId!==selected.manifestId||result.manifestId!==selected.manifestId||
  result.configurationDigest!==selected.configurationDigest)fail("selected_revision");
 if(!attempt||attempt.runId!==result.wire.runId||attempt.manifestId!==manifest.manifestId||
  attempt.parentAttemptId!==result.parentAttemptId||!same(body.scope,selected.scope))fail("lineage");
 if(body.modelDefinitionId!=="model-infrastructure-investment-modeler"||body.modelVersionId!==version||
  body.engine.sha256!==engineSha256||body.engine.mediaType!=="text/x-python"||body.numericalSemanticsId!==version)fail("model_identity");
 if(result.configurationDigest!==await digest("configuration",body.parameters)||result.environmentDigest!==body.environmentDigest||
  result.wire.sourceRevision!==body.sourceRevision||!same(result.dataVersions,body.datasets.map(d=>d.snapshotId)))fail("provenance");
 const input=inputShape.parse(body.parameters.input),retained=projection(body.parameters.input);
 const {receipt:rawReceipt,bytes}=await ports.retrieveArtifact(selected.scope,result.id,"valuation_result"),receipt=OutputReceipt.parse(rawReceipt);
 if(!same(receipt.scope,selected.scope)||receipt.manifestId!==manifest.manifestId||receipt.modelVersionId!==version||
  receipt.runId!==result.wire.runId||receipt.attemptId!==attempt.id||!result.artifacts.some(a=>a.role==="valuation_result"&&a.receiptId===receipt.id))fail("receipt_identity");
 if(bytes.length>Math.min(body.ceilings.artifactBytes,4194304)||receipt.artifact.mediaType!=="application/json"||
  receipt.artifact.bytes!==bytes.length||receipt.artifact.sha256!==await bytesDigest(bytes))fail("artifact_identity");
 const envelope=z.object({runId:z.string(),attemptId:z.string(),manifestId:z.string(),modelVersionId:z.string(),output:z.unknown()}).strict()
  .parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
 if(envelope.runId!==receipt.runId||envelope.attemptId!==attempt.id||envelope.manifestId!==manifest.manifestId||envelope.modelVersionId!==version)fail("artifact_binding");
 const output=outputShape.parse(envelope.output);
 if(output.configurationSha256!==await bytesDigest(new TextEncoder().encode(canonical(body.parameters.input))))fail("input_output_identity");
 if(output.currency!==input.concession.project.currency||output.minorDigits!==input.concession.project.minorDigits||output.dataClass!==input.dataClass)fail("money_or_data_class");
 const status=output.computationStatus==="computed"?"passed":"blocked";
 if(result.wire.status!==status||result.states.computation!==status)fail("status_mapping");
 const availability=input.tariffs.index.map(({offset,availableDate})=>({offset,availableDate})).sort((a,b)=>a.offset-b.offset);
 if(!same(output.indexAvailability,availability)||output.tariffPeriodBinding.length!==input.tariffPeriodStarts.length||
  output.tariffPeriodBinding.some((p,i)=>p.periodIndex!==i||p.startDate!==input.tariffPeriodStarts[i]))fail("publication_or_period_binding");
 let comparison=null;
 if(candidate){
  const next=await verifyManifest(candidate);
  if(!same(next.body.scope,selected.scope)||next.body.modelDefinitionId!==body.modelDefinitionId||next.body.modelVersionId!==version)fail("candidate_identity");
  const nextProjection=projection(next.body.parameters.input);
  comparison={manifestId:next.manifestId,configurationDigest:await digest("configuration",next.body.parameters),
   sourceRevision:next.body.sourceRevision,sourceDigest:next.body.sourceDigest,projection:nextProjection,
   status:next.manifestId===manifest.manifestId?"same_recorded_binding":"different_binding_prior_result_not_current",
   execution:"not_established_by_candidate_manifest",sourceApproval:"unavailable_owner_review_required"};
 }
 if(!same(await ports.getResult(selected.scope,selected.resultId),result))fail("result_changed_during_read");
 return immutable({scope:"metadata_only_not_financial_or_source_approval",binding:{resultId:result.id,runId:receipt.runId,attemptId:attempt.id,
  receiptId:receipt.id,manifestId:manifest.manifestId,configurationDigest:result.configurationDigest,
  inputSha256:output.configurationSha256,artifactSha256:receipt.artifact.sha256,producerVersion:tag,
  modelVersionId:version,sourceRevision:body.sourceRevision,sourceDigest:body.sourceDigest,environmentDigest:body.environmentDigest,
  engineDigest:body.engine.sha256,datasets:body.datasets,policies:body.policies},retained,comparison,
  authorizedExecution:"not_established_by_metadata_reader",financialAssessment:"not_performed_use_809_readback"});
}
