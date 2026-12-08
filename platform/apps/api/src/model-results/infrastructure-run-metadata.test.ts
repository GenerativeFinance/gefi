import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {beforeAll,expect,it} from "vitest";
import {createMemoryStore} from "@gefi/db";
import {bytesDigest,canonical,digest,type Admission} from "@gefi/schemas/domain/common";
import {ManifestRepository,buildManifest,type OutputReceipt} from "@gefi/schemas/domain/manifests";
import {EvidenceRepository,type ExperimentPlan,type ExperimentResult} from "@gefi/schemas/domain/evidence";
import {ModelVersion} from "@gefi/schemas/domain/models";
import {valuationAvailability} from "../valuation-runs.js";
import {readInfrastructureRunMetadata,type InfrastructureMetadataPorts} from "./infrastructure-run-metadata.js";

const quant=new URL("../../../../services/quant-engine/",import.meta.url);
const archive=readFileSync(new URL("tests/reference_studies/infrastructure-indexed-tariffs-2026-12-07-observed.json",quant));
const saved=JSON.parse(archive.toString());
const modelVersionId="infrastructure-indexed-tariffs-1_0_0" as const;
const scope={tenantId:"synthetic-infrastructure-metadata",projectId:"reference-project"};
const admission:Admission={subjectId:"fixture-reader",tenantId:scope.tenantId,projectIds:[scope.projectId],
 permissions:["runs:read","runs:write","evidence:read","evidence:write"]};
const clone=<T>(value:T):T=>structuredClone(value);
const directory=process.env.TEST_INFRA_METADATA_EVIDENCE;
const retain=(name:string,value:unknown)=>{if(directory)writeFileSync(join(directory,name+".json"),JSON.stringify(value,null,2)+"\n",{flag:"wx"});};
beforeAll(async()=>{
 expect(await bytesDigest(archive)).toBe("cf10202235c93805864ff3f29a521c3d7da5f440c13d98c7ca62b4b2d1bd7d8a");
 for(const [path,sha] of Object.entries(saved.filesSha256))expect(await bytesDigest(readFileSync(new URL(path,quant))),path).toBe(sha);
 if(directory)mkdirSync(directory,{recursive:true});
});
// Reuse recorded producer bytes/output. This test does not import or execute any financial producer.
async function fixture(mutateInput?:(input:Record<string,any>)=>void,mutateOutput?:(output:Record<string,any>)=>void){
 const input=clone(saved.input),output=clone(saved.observed);mutateInput?.(input);mutateOutput?.(output);
 const engine=readFileSync(new URL("gefi_quant/infrastructure_indexed_tariffs.py",quant));
 const manifest=await buildManifest({schemaVersion:"gefi.domain.v1",scope,modelDefinitionId:"model-infrastructure-investment-modeler",modelVersionId,
  sourceRevision:saved.sourceRevision,sourceDigest:await digest("infrastructure-fixture-sources",saved.filesSha256),environmentDigest:"b".repeat(64),
  engine:{id:"gefi_quant-infrastructure_indexed_tariffs",sha256:await bytesDigest(engine),bytes:engine.length,mediaType:"text/x-python"},
  datasets:[],transforms:[],numericalSemanticsId:modelVersionId,parameters:{scope:"public_synthetic_metadata_fixture",input},policies:["c".repeat(64)],
  ceilings:{cpuSeconds:10,memoryBytes:134217728,wallSeconds:10,artifactBytes:4194304,gpuCount:0,spendingMicros:"0"},requestedAssurance:"none"});
 const runs=new ManifestRepository(),evidence=new EvidenceRepository(runs);await runs.admit(admission,manifest);
 const stamp="2026-12-08T00:00:00Z",attempt={id:"metadata-attempt",runId:"metadata-run",manifestId:manifest.manifestId,parentAttemptId:null,createdAt:stamp};
 runs.attempt(admission,attempt);
 const bytes=new TextEncoder().encode(canonical({runId:attempt.runId,attemptId:attempt.id,manifestId:manifest.manifestId,modelVersionId,output}));
 const receipt:OutputReceipt={id:"metadata-receipt",scope,runId:attempt.runId,attemptId:attempt.id,manifestId:manifest.manifestId,modelVersionId,
  createdAt:stamp,artifact:{id:"metadata-artifact",sha256:await bytesDigest(bytes),bytes:bytes.length,mediaType:"application/json"}};
 await runs.recordOutput(admission,receipt,bytes);
 const plan:ExperimentPlan={schemaVersion:"gefi.domain.v1",id:"metadata-reference-serialization",version:"v1",scope,manifestId:manifest.manifestId,
  criteria:[{id:"serialization",metricId:"serialization",unit:"fixtures",operator:"eq",threshold:1,description:"Recorded synthetic artifact for metadata checks, not a new financial study."}],requiredArtifactRoles:["valuation_result"],requiredSuite:false};
 const criteriaDigest=await evidence.registerPlan(admission,plan);
 const result:ExperimentResult={schemaVersion:"gefi.domain.v1",id:"metadata-result",experimentId:plan.id,experimentVersion:plan.version,scope,
  wire:{schemaVersion:"gefi.contracts.v1",runId:attempt.runId,status:"passed",sourceRevision:manifest.body.sourceRevision},
  attemptId:attempt.id,parentAttemptId:null,manifestId:manifest.manifestId,environmentDigest:manifest.body.environmentDigest,dataVersions:[],
  configurationDigest:await digest("configuration",manifest.body.parameters),criteriaDigest,
  metrics:[{id:"serialization",value:1,unit:"fixtures",denominator:1,interval:null}],artifacts:[{role:"valuation_result",receiptId:receipt.id}],suite:null,
  processExitCode:0,startedAt:stamp,completedAt:stamp,states:{computation:"passed",proof:"not_run",privacy:"not_run",review:"unreviewed"},
  limitations:["Public synthetic reference permission fixture; no deployed identity, approved source revision, activation or financial reassessment."]};
 await evidence.ingest(admission,result);
 let access=clone(admission);
 const ports:InfrastructureMetadataPorts={
  getResult:async(_scope,id)=>evidence.get(access,id),
  getRun:async(_scope,id)=>{expect(id).toBe(attempt.runId);return {manifest:runs.get(access,manifest.manifestId),attempts:runs.lineage(access,manifest.manifestId)};},
  retrieveArtifact:async(_scope,id,role)=>{expect([id,role]).toEqual([result.id,"valuation_result"]);evidence.get(access,id);return {receipt:runs.receipt(access,receipt.id),bytes:clone(bytes)};},
 };
 const selected={scope,resultId:result.id,modelVersionId,manifestId:manifest.manifestId,configurationDigest:result.configurationDigest};
 return {input,output,manifest,attempt,receipt,result,bytes,ports,selected,
  revoke:()=>{access={...access,permissions:[]};}};
}

it("pins supplied concession and publication metadata to the selected existing version and receipt",async()=>{
 const f=await fixture(),view=await readInfrastructureRunMetadata(f.ports,f.selected);
 expect(view.binding).toMatchObject({manifestId:f.manifest.manifestId,configurationDigest:f.result.configurationDigest,
  inputSha256:saved.observed.configurationSha256,artifactSha256:await bytesDigest(f.bytes),producerVersion:"infrastructure-indexed-tariffs-1.0.0"});
 expect(view.retained.concession).toMatchObject({completionDate:"2027-01-01",concessionEndExclusive:"2028-12-31",terminationDate:null,approvedDocumentRevision:null});
 expect(view.retained.publications.map(p=>[p.offset,p.sourceId,p.availableDate,p.value])).toEqual([
  [-1,"synthetic-older","2025-12-31","100"],[0,"synthetic-base","2026-12-31","160"],[1,"synthetic-later","2027-12-31","240"]]);
 expect(view.retained.publicationPolicy).toMatchObject({type:"indexed",indexId:"synthetic-index",lagPeriods:1,approvedPolicyRevision:null});
 retain("original-readback",{manifest:f.manifest,attempt:f.attempt,result:f.result,receipt:f.receipt,artifactContent:new TextDecoder().decode(f.bytes),readback:view});
});

it("does not promote caller labels, generic bindings or a concession end into approved source or asset-life facts",async()=>{
 const f=await fixture(),view=await readInfrastructureRunMetadata(f.ports,f.selected);
 expect(view.retained.assetLife).toMatchObject({status:"unavailable_not_in_accepted_version",years:null,revision:null});
 expect(view.retained.modeledHorizon).toEqual({startDate:"2026-01-01",endExclusive:"2028-12-31",meaning:"supplied_analysis_grid_not_asset_life"});
 expect(view.retained.sourceApproval.status).toBe("unavailable_model_specific_mapping_required");
 expect(view.retained.publications.every(p=>p.acceptedSnapshotRevision===null&&p.identityStatus==="caller_label_and_supplied_date_only")).toBe(true);
 expect(view.authorizedExecution).toBe("not_established_by_metadata_reader");
});

it("retains the old publication and concession when a later source candidate is supplied",async()=>{
 const f=await fixture(),original=await readInfrastructureRunMetadata(f.ports,f.selected),input=clone(f.input);
 input.tariffs.index[1]={...input.tariffs.index[1],sourceId:"synthetic-base-revision-2",value:"161",availableDate:"2027-02-01"};
 input.concession.concessionEndExclusive="2029-12-31";
 const candidate=await buildManifest({...clone(f.manifest.body),parameters:{...f.manifest.body.parameters,input}});
 const compared=await readInfrastructureRunMetadata(f.ports,f.selected,candidate);
 expect(compared.binding).toEqual(original.binding);expect(compared.retained).toEqual(original.retained);
 expect(compared.comparison!.projection.publications[1]).toMatchObject({sourceId:"synthetic-base-revision-2",availableDate:"2027-02-01",value:"161"});
 expect(compared.comparison!.projection.concession.concessionEndExclusive).toBe("2029-12-31");
 expect(compared.comparison!.configurationDigest).not.toBe(original.binding.configurationDigest);
 expect(compared.comparison!.status).toBe("different_binding_prior_result_not_current");
 expect(compared.comparison!.execution).toBe("not_established_by_candidate_manifest");
 expect(await readInfrastructureRunMetadata(f.ports,f.selected)).toEqual(original);
 retain("later-source-candidate",{candidate,readback:compared});
});

it("refuses an old output attached to a changed source even after manifest, envelope, receipt and result hashes are updated",async()=>{
 // Keep the same sourceId: a label alone must not authorize a corrected value/date.
 const f=await fixture(input=>{input.tariffs.index[1].value="161";input.tariffs.index[1].availableDate="2027-02-01";});
 await expect(readInfrastructureRunMetadata(f.ports,f.selected)).rejects.toThrow("infrastructure_metadata_input_output_identity");
});
it("refuses publication dates substituted inside a consistently rehashed output artifact",async()=>{
 const f=await fixture(undefined,output=>{output.indexAvailability[1].availableDate="2027-02-01";});
 await expect(readInfrastructureRunMetadata(f.ports,f.selected)).rejects.toThrow("infrastructure_metadata_publication_or_period_binding");
});
it("refuses an unsupported asset-life field rather than silently accepting a new contract",async()=>{
 const f=await fixture(),input=clone(f.input);input.concession.assetLifeYears=40;
 const candidate=await buildManifest({...clone(f.manifest.body),parameters:{...f.manifest.body.parameters,input}});
 await expect(readInfrastructureRunMetadata(f.ports,f.selected,candidate)).rejects.toThrow("infrastructure_metadata_undeclared_asset_life");
});
it.each(["manifestId","configurationDigest"] as const)("refuses a later %s relabelling the selected result",async key=>{
 const f=await fixture();await expect(readInfrastructureRunMetadata(f.ports,{...f.selected,[key]:"0".repeat(64)})).rejects.toThrow("infrastructure_metadata_selected_revision");
});
it("refuses the legacy producer version as an indexed-adapter result",async()=>{
 const f=await fixture(undefined,output=>{output.modelVersion="infrastructure-1.0.0";});
 await expect(readInfrastructureRunMetadata(f.ports,f.selected)).rejects.toThrow();
});
it("refuses a foreign scope and another attempt's receipt",async()=>{
 const f=await fixture();await expect(readInfrastructureRunMetadata(f.ports,{...f.selected,scope:{...scope,projectId:"foreign"}})).rejects.toThrow("infrastructure_metadata_result_identity");
 const ports={...f.ports,retrieveArtifact:async()=>({receipt:{...f.receipt,attemptId:"other-attempt"},bytes:f.bytes})};
 await expect(readInfrastructureRunMetadata(ports,f.selected)).rejects.toThrow("infrastructure_metadata_receipt_identity");
});
it("refuses altered bytes and loss of current evidence permission after retrieval",async()=>{
 const f=await fixture();await expect(readInfrastructureRunMetadata({...f.ports,retrieveArtifact:async()=>({receipt:f.receipt,bytes:new Uint8Array([1])})},f.selected)).rejects.toThrow("infrastructure_metadata_artifact_identity");
 await expect(readInfrastructureRunMetadata({...f.ports,retrieveArtifact:async()=>{const r={receipt:f.receipt,bytes:f.bytes};f.revoke();return r;}},f.selected)).rejects.toThrow("not_found");
});
it("reports the actual service eligibility refusal for this separate version",async()=>{
 const f=await fixture();const version=ModelVersion.parse({schemaVersion:"gefi.domain.v1",id:modelVersionId,definitionId:f.manifest.body.modelDefinitionId,
  version:"infrastructure-indexed-tariffs-1.0.0",engine:f.manifest.body.engine,
  configuration:{id:"synthetic-fixture-configuration-not-approved-declaration",sha256:f.result.configurationDigest,bytes:0,mediaType:"application/json"},
  environment:{id:"synthetic-fixture-environment",sha256:f.manifest.body.environmentDigest,bytes:0,mediaType:"application/json"},acceptedEvidenceIds:[f.result.id],capabilities:["deterministic"]});
 const availability=await valuationAvailability(createMemoryStore(),scope,version,undefined);
 expect(availability).toEqual({status:"blocked",reason:"valuation_version_unsupported"});
 retain("execution-eligibility",{versionMeaning:"proposed_fixture_descriptor_not_registered_or_activated",availability});
});
