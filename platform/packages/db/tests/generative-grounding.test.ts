import {disclosurePolicyFor,paragraphDigest} from '../../../apps/api/src/generative/disclosure';
import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {postgresRepository} from '../src/repository';
import {groundedDraftService,type GroundedOptions} from '../../../apps/api/src/generative/service';
import {sourceBundle,payload,period,citationPlan} from '../../../apps/api/src/generative/test-support';
import {createApp} from '../../../apps/api/src/index';
import {createRuntime} from '../../../apps/api/src/runtime';
import {scopedDomainId} from '../../../apps/api/src/domain-access';
import {hash} from '../../../apps/api/src/generative/grounding';
import type {Principal} from '../../../apps/api/src/authorization';
const url=process.env.TEST_GROUNDED_DATABASE_URL,restore=process.env.RESTORE_GROUNDED_DATABASE_URL;
const org=randomUUID(),foreign=randomUUID(),user=randomUUID(),reviewer=randomUUID(),viewer=randomUUID();let db:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>;
const principal:Principal={userId:user,organizationId:org,subject:'github|501',email:'draft@example.test',role:'admin'},reviewerPrincipal:Principal={userId:reviewer,organizationId:org,subject:'github|502',email:'reviewer@example.test',role:'reviewer'};
async function fixture(override:Partial<GroundedOptions>={}, project="project-a"){
 const model=randomUUID();
 await db`insert into domain_projects (organization_id,id) values (${org},${project}) on conflict do nothing`;
 await db`insert into models(id,organization_id,project_id,name,version) values(${model},${org},${project},'Grounding fixture',1)`;
 let source=await sourceBundle(org),rights=true,recipientAccess=true;
 const context={modelId:model,projectId:'project-a',period,units:['USD','breach'],sourceIds:['source-a'],configuration:{}};
 const input={capability:'gefi-copilot',context,question:'Summarise pinned cash and risks.',proofRequired:false,parentAttemptId:null};
 const options:GroundedOptions={sourceRevision:'a'.repeat(40),resolveAdmission:(s,p,project)=>({subjectId:p.userId,tenantId:p.organizationId,projectIds:project==='project-a'&&(recipientAccess||p.userId!==reviewer)?['project-a']:[],permissions:p.role==='viewer'?['drafts:read','runs:read','evidence:read']:p.role==='reviewer'?['drafts:read','drafts:review','runs:read','evidence:read']:['drafts:read','drafts:write','drafts:review','drafts:export','runs:read','evidence:read','tools:read']}),loadSource:(_s,a,id)=>rights&&id===source.sourceId&&a.tenantId===org?source:undefined,planner:async()=>citationPlan,...override};
 return {model,input,options,service:groundedDraftService(repo,org,options),correct:async()=>{source=await sourceBundle(org,'project-a','source-a',payload('14'));},revoke:()=>{rights=false;},revokeRecipient:()=>{recipientAccess=false;}};
}
describe.skipIf(!url||!!restore)('durable authorized grounding and draft review',()=>{
 beforeAll(async()=>{if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test DB required');db=postgres(url!);repo=postgresRepository(url!);await db.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');await migrate(drizzle(db),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});await db`insert into organizations(id,name,slug) values(${org},'Draft fixtures','draft-fixtures'),(${foreign},'Other drafts','other-drafts')`;for(const [u,sub,role]of [[user,'github|501','admin'],[reviewer,'github|502','reviewer'],[viewer,'github|503','viewer']]){await db`insert into users(id,email,display_name,identity_subject) values(${u},${u+'@example.test'},'Fixture',${sub})`;await db`insert into memberships(organization_id,user_id,role) values(${org},${u},${role})`;}});
 afterAll(async()=>{await repo?.close();await db?.end();});
 it("configures the durable receipt reader and records provider unavailability only for permitted sources", async () => {
   const project = "grounding-runtime";
   const f = await fixture({}, project);
   const stamp = new Date();
   const source = await sourceBundle(org, project, "runtime");
   source.receipt.artifact.id = randomUUID();
   await db`insert into domain_project_grants (organization_id,project_id,user_id,permissions) values
     (${org},${project},${user},ARRAY['drafts:write','drafts:read','runs:read','evidence:read'])`;
   await repo.transaction(org, async state => {
     const { manifest, receipt, plan, result, bytes } = source;
     const [attempt] = source.attempts;
     const common = { organizationId: org, projectId: project, manifestId: manifest.manifestId, createdAt: stamp };
     const attemptId = scopedDomainId(project, attempt.id);
     const planId = scopedDomainId(project, `${plan.id}:${plan.version}`);
     state.runManifests.push({ id: manifest.manifestId, organizationId: org, projectId: project, manifest, createdAt: stamp });
     state.runAttempts.push({ ...common, id: attemptId, runId: attempt.runId, parentAttemptId: null, attempt });
     state.experimentPlans.push({ ...common, id: planId, plan });
     state.experimentResults.push({ ...common, id: scopedDomainId(project, result.id), planId, runId: attempt.runId, attemptId, result });
     state.artifacts.push({ id: receipt.artifact.id, organizationId: org, modelId: f.model, modelVersion: 1, kind: "export",
       content: Buffer.from(bytes).toString("utf8"), sha256: receipt.artifact.sha256, mediaType: receipt.artifact.mediaType, createdBy: user, createdAt: stamp });
     state.runOutputs.push({ ...common, id: scopedDomainId(project, receipt.id), attemptId, runId: attempt.runId, receipt });
   });
   const runtime = createRuntime({ GEFI_MODE: "demo", DATABASE_URL: url, GEFI_ORGANIZATION_ID: org, GEFI_GROUNDED_SOURCE_REVISION: "a".repeat(40) }, {
     mode: "authenticated", identityEnvironment: "dev", audience: "grounding-fixture",
     verifyIdentity: async () => ({ active: true, credential_type: "user", claims: { iss: "https://github.com", sub: principal.subject,
       aud: "grounding-fixture", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }),
   });
   const submit = () => runtime.app.request("/v1/generative/attempts", { method: "POST",
     headers: { Authorization: "Bearer gho_grounding", "Content-Type": "application/json" },
     body: JSON.stringify({ ...f.input, context: { ...f.input.context, projectId: project, sourceIds: [source.receipt.id] } }),
   });
   try {
     const allowed = await submit();
     expect({ status: allowed.status, body: await allowed.json() }).toMatchObject({ status: 200,
       body: { draftId: null, wire: { status: "blocked", reason: "model_provider_unavailable" } } });
     await db`update domain_project_grants set permissions=ARRAY['drafts:write','drafts:read','runs:read']
       where organization_id=${org} and project_id=${project} and user_id=${user}`;
     const denied = await submit();
     expect({ status: denied.status, body: await denied.json() }).toEqual({ status: 403, body: { error: "source_not_authorized" } });
   } finally {
     await Promise.all([runtime.readiness.close(), runtime.repository.close()]);
   }
 });
 it('records actual blocked provider/proof attempts in the shared envelope and retains retry lineage',async()=>{const f=await fixture({planner:undefined}),first=await f.service.generate(principal,f.input),second=await f.service.generate(principal,{...f.input,parentAttemptId:first.attemptId,proofRequired:true});expect(first.wire).toMatchObject({schemaVersion:'gefi.contracts.v1',status:'blocked',reason:'model_provider_unavailable'});expect(first.draftId).toBeNull();expect(second.wire.reason).toBe('UNSUPPORTED_CAPABILITY');const history=await f.service.history(principal,'project-a');expect(history.find(h=>h.id===second.attemptId)).toMatchObject({parentAttemptId:first.attemptId,modelEvaluation:'not_run',observations:[]});});
 it('requires canonical tenant/project membership and rejects forged viewer authority',async()=>{const f=await fixture();await expect(f.service.generate({...principal,organizationId:foreign},f.input)).rejects.toThrow();await expect(f.service.generate({...principal,userId:viewer,subject:'github|503',role:'admin'},f.input)).rejects.toThrow();await expect(f.service.generate(principal,{...f.input,context:{...f.input.context,projectId:'project-foreign'}})).rejects.toThrow();});
 it("requires the requested model to belong to the current project before reading sources or recording attempts", async () => {
   const f = await fixture();
   const otherProject = "grounding-other-project";
   const otherModel = randomUUID();
   await db`insert into domain_projects (organization_id,id) values (${org},${otherProject}) on conflict do nothing`;
   await db`insert into models (id,organization_id,project_id,name,version)
     values (${otherModel},${org},${otherProject},'Other project model',1)`;
   const load = f.options.loadSource;
   let sourceReads = 0;
   f.options.loadSource = (...args) => {
     sourceReads++;
     return load(...args);
   };
   const context = { ...f.input.context, modelId: otherModel };
   for (const proofRequired of [false, true]) {
     await expect(f.service.generate(principal, { ...f.input, context, proofRequired }))
       .rejects.toMatchObject({ message: "owned_model_required" });
   }
   expect(sourceReads).toBe(0);
   expect(await db`select id from grounded_records where model_id=${otherModel}`).toEqual([]);

   const accepted = await f.service.generate(principal, f.input);
   const historicalId = randomUUID();
   await repo.transaction(org, async state => {
     const acceptedRow = state.groundedRecords.find(row => row.id === accepted.attemptId)!;
     const body = { ...acceptedRow.body, input: { ...f.input, context } };
     state.groundedRecords.push({ ...acceptedRow, id: historicalId, modelId: otherModel, body, sha256: hash(body) });
   });
   const history = await f.service.history(principal, f.input.context.projectId);
   expect(history.some(row => row.id === accepted.attemptId)).toBe(true);
   expect(history.some(row => row.id === historicalId)).toBe(false);
   expect(await db`select id from grounded_records where id=${historicalId}`).toEqual([{ id: historicalId }]);
 });
 it('records denied tools without executing or admitting a draft',async()=>{const f=await fixture({planner:async({callTool})=>{try{await callTool('transfer_funds',{sourceIds:['source-a']});}catch{}return citationPlan;}}),result=await f.service.generate(principal,f.input);expect(result.draftId).toBeNull();expect(result.wire.reason).toBe('tool_denied');const h=(await f.service.history(principal,'project-a')).find(h=>h.id===result.attemptId);expect(h?.toolCalls).toEqual([{name:'transfer_funds',authorized:false}]);});
 it('bounds tool calls and never lets a read tool mutate canonical model state',async()=>{const f=await fixture();f.options.tools={read_facts:{access:'read',permission:'tools:read',execute:(s)=>{s.models.find(m=>m.id===f.model)!.name='forged write';return [];}}};f.options.planner=async({callTool})=>{for(let i=0;i<5;i++)await callTool('read_facts',{sourceIds:['source-a']});return citationPlan;};const service=groundedDraftService(repo,org,f.options),r=await service.generate(principal,f.input);expect(r.wire.reason).toBe('tool_budget_exhausted');expect((await db`select name from models where id=${f.model}`)[0].name).toBe('Grounding fixture');});
 it('persists distinct draft/reviewer revisions and cannot inherit approval',async()=>{const f=await fixture(),r=await f.service.generate(principal,f.input);expect(r.wire.status).toBe('blocked');const draftId=r.draftId!;expect((await f.service.read(principal,draftId)).status).toBe('draft');await expect(f.service.review(principal,draftId,{decision:'approve',reason:'self'})).rejects.toThrow('independent_reviewer_required');await expect(f.service.export(principal,draftId,reviewerPrincipal.subject)).rejects.toThrow('approved_revision_required');await f.service.review(reviewerPrincipal,draftId,{decision:'approve',reason:'Reviewed exact source-linked fixture.'});const approved=await f.service.export(principal,draftId,reviewerPrincipal.subject);expect(approved.watermark).toBe('REVIEWED');expect(approved.distribution).toBe('not_performed');const revised=await f.service.revise(principal,draftId,citationPlan);expect(revised.id).not.toBe(draftId);expect((await f.service.read(principal,revised.id)).status).toBe('draft');expect((await f.service.read(principal,draftId)).status).toBe('approved');});
 it('invalidates corrected citations before read, review or export and retains old bytes',async()=>{const f=await fixture(),r=await f.service.generate(principal,f.input);await f.service.review(reviewerPrincipal,r.draftId!,{decision:'approve',reason:'Original'});await f.correct();await expect(f.service.read(principal,r.draftId!)).rejects.toThrow('stale_source_citation');await expect(f.service.review(reviewerPrincipal,r.draftId!,{decision:'approve',reason:'Stale'})).rejects.toThrow('stale_source_citation');await expect(f.service.export(principal,r.draftId!,reviewerPrincipal.subject)).rejects.toThrow('stale_source_citation');const next=await f.service.generate(principal,{...f.input,parentAttemptId:r.attemptId});expect((await f.service.read(principal,next.draftId!)).status).toBe('draft');expect((await db`select body from grounded_records where id=${r.draftId!}`)[0].body.draft.facts[0].value).toBe('12');});
 it('rechecks recipient access and source rights at export',async()=>{const f=await fixture(),r=await f.service.generate(principal,f.input);await f.service.review(reviewerPrincipal,r.draftId!,{decision:'approve',reason:'Original'});f.revokeRecipient();await expect(f.service.export(principal,r.draftId!,reviewerPrincipal.subject)).rejects.toThrow();f.revoke();await expect(f.service.read(principal,r.draftId!)).rejects.toThrow('source_not_authorized');});
 it('keeps a memo with missing sources as a draft and rejects approval of unresolved evidence gaps',async()=>{const f=await fixture(),bundles=new Map();for(const role of ['template','deal_file','financials','risk']){const p=payload();if(role==='financials')p.facts.push({...p.facts[0],id:'residual',metric:'reconciliation_residual',value:'0'});bundles.set(role,await sourceBundle(org,'project-a',role,p,{evidenceRole:role,reviewed:true,templateId:'credit-template',templateVersion:'v1'}));}f.options.loadSource=(_s,_a,id)=>bundles.get(id);f.options.planner=async()=>({citations:[{sourceId:'financials',factId:'cash',unit:'USD',currency:'USD'}],quotes:[]});const service=groundedDraftService(repo,org,f.options),r=await service.generate(principal,{...f.input,capability:'ic-credit-memo-generator',context:{...f.input.context,sourceIds:[...bundles.keys()],configuration:{templateId:'credit-template',templateVersion:'v1'}}});expect(r.draftId).toBeTruthy();expect((await service.read(principal,r.draftId!)).specific.approvalBlockedReasons).toContain('missing_valuation');await expect(service.review(reviewerPrincipal,r.draftId!,{decision:'approve',reason:'Cannot suppress gaps'})).rejects.toThrow('unresolved_evidence_gaps');});
 it('gates report exports by current recipient investor scope and invalidates corrected mark citations',async()=>{const f=await fixture(),bundles=new Map();for(const role of ['performance','cash_flows','marks','commentary']){const p=payload();if(role==='performance'){p.facts[0].qualifiers=['performance_metric','gross','unrealised'];p.facts.push({...p.facts[0],id:'residual',metric:'reconciliation_residual',value:'0',qualifiers:[]});}bundles.set(role,await sourceBundle(org,'project-a',role,p,{evidenceRole:role,investorScope:'investor-a',markSnapshotId:'marks-v1',commentaryVersion:'v1',reviewed:true}));}let recipientAllowed=true;const resolver=f.options.resolveAdmission;f.options.resolveAdmission=(s,p,project)=>{const a=resolver(s,p,project);return {...a,permissions:p.userId===reviewer&&!recipientAllowed?a.permissions:[...a.permissions,'reports:lp:investor-a:read']};};f.options.loadSource=(_s,_a,id)=>bundles.get(id);f.options.planner=async()=>({citations:[{sourceId:'performance',factId:'cash',unit:'USD',currency:'USD'}],quotes:[]});const service=groundedDraftService(repo,org,f.options),input={...f.input,capability:'board-lp-report-generator',context:{...f.input.context,sourceIds:[...bundles.keys()],configuration:{kind:'lp',investorScope:'investor-a',performanceRunId:'run-performance',markSnapshotId:'marks-v1',commentaryVersion:'v1'}}},r=await service.generate(principal,input);expect(r.draftId).toBeTruthy();await service.review(reviewerPrincipal,r.draftId!,{decision:'approve',reason:'Exact source review'});expect((await service.export(principal,r.draftId!,reviewerPrincipal.subject)).watermark).toBe('REVIEWED');recipientAllowed=false;await expect(service.export(principal,r.draftId!,reviewerPrincipal.subject)).rejects.toThrow('report_recipient_scope_required');recipientAllowed=true;bundles.set('marks',await sourceBundle(org,'project-a','marks',payload('18'),{evidenceRole:'marks',investorScope:'investor-a',markSnapshotId:'marks-v2',commentaryVersion:'v1',reviewed:true}));await expect(service.read(principal,r.draftId!)).rejects.toThrow('stale_source_citation');const refreshed=payload();refreshed.facts[0].qualifiers=['performance_metric','gross','unrealised'];refreshed.facts.push({...refreshed.facts[0],id:'residual',metric:'reconciliation_residual',value:'0',qualifiers:[]});bundles.set('performance',await sourceBundle(org,'project-a','performance',refreshed,{evidenceRole:'performance',investorScope:'investor-a',markSnapshotId:'marks-v2',commentaryVersion:'v1',reviewed:true}));const next=await service.generate(principal,{...input,parentAttemptId:r.attemptId,context:{...input.context,configuration:{...input.context.configuration,markSnapshotId:'marks-v2'}}});expect((await service.read(principal,next.draftId!)).status).toBe('draft');});
 it('keeps disclosure redlines unapproved, invalidates corrected financials and rechecks dated requirements at export',async()=>{const f=await fixture(),bundles=new Map(),priorPeriod={start:'2025-01-01',end:'2025-12-31'};let clock=new Date('2026-12-01T12:00:00Z');for(const role of ['prior_filing','requirements','financials','risk']){const p=payload();if(role==='prior_filing')p.period=priorPeriod;bundles.set(role,await sourceBundle(org,'project-a',role,p,{evidenceRole:role,jurisdiction:'CH',filingType:'annual',requirementsVersion:'req-v1',effectiveFrom:'2026-01-01',effectiveUntil:'2027-01-01',reviewed:true}));}const resolver=f.options.resolveAdmission;f.options.resolveAdmission=(s,p,project)=>{const a=resolver(s,p,project);return {...a,permissions:[...a.permissions,'disclosures:CH:read']};};f.options.loadSource=(_s,_a,id)=>bundles.get(id);const plan={citations:[{sourceId:'financials',factId:'cash',unit:'USD',currency:'USD'},{sourceId:'risk',factId:'cash',unit:'USD',currency:'USD'}],quotes:[]};f.options.planner=async()=>plan;f.options.policies={'disclosure-drafter':disclosurePolicyFor(()=>clock)};const service=groundedDraftService(repo,org,f.options),input={...f.input,capability:'disclosure-drafter',context:{...f.input.context,sourceIds:[...bundles.keys()],configuration:{filingType:'annual',jurisdiction:'CH',requirementsVersion:'req-v1',priorFilingSourceId:'prior_filing',priorPeriod,redlines:[{paragraphId:'document',beforeDigest:paragraphDigest(payload().paragraphs[0].text),citations:plan.citations}]}}},r=await service.generate(principal,input);expect(r.draftId).toBeTruthy();await expect(service.export(principal,r.draftId!,reviewerPrincipal.subject)).rejects.toThrow('approved_revision_required');await service.review(reviewerPrincipal,r.draftId!,{decision:'approve',reason:'Professional fixture review'});clock=new Date('2027-01-01T00:00:00Z');await expect(service.export(principal,r.draftId!,reviewerPrincipal.subject)).rejects.toThrow('requirements_obsolete_or_inapplicable');clock=new Date('2026-12-01T12:00:00Z');bundles.set('financials',await sourceBundle(org,'project-a','financials',payload('15'),{evidenceRole:'financials',reviewed:true}));await expect(service.export(principal,r.draftId!,reviewerPrincipal.subject)).rejects.toThrow('stale_source_citation');const next=await service.generate(principal,{...input,parentAttemptId:r.attemptId});expect((await service.read(principal,next.draftId!)).status).toBe('draft');});
 it('serializes concurrent API instances without losing attempts or drafts and survives reconnect',async()=>{const f=await fixture(),second=postgresRepository(url!);try{const results=await Promise.all([f.service.generate(principal,f.input),groundedDraftService(second,org,f.options).generate(principal,f.input)]);expect(new Set(results.map(r=>r.attemptId)).size).toBe(2);expect(new Set(results.map(r=>r.draftId)).size).toBe(2);await repo.close();repo=postgresRepository(url!);expect((await groundedDraftService(repo,org,f.options).read(principal,results[0].draftId!)).draft.facts[0].value).toBe('12');}finally{await second.close();}});
 it('enforces immutable database records and composes routes with verified identity',async()=>{const f=await fixture(),app=createApp(repo,org,{mode:'authenticated',identityEnvironment:'dev',audience:'grounding-fixture',verifyIdentity:async()=>({active:true,credential_type:'user',claims:{iss:'https://github.com',sub:principal.subject,aud:'grounding-fixture',iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+60}})},undefined,undefined,undefined,undefined,undefined,undefined,f.options);const response=await app.request('/v1/generative/attempts',{method:'POST',headers:{Authorization:'Bearer gho_fixture','content-type':'application/json'},body:JSON.stringify(f.input)});expect(response.status).toBe(200);const result=await response.json();expect(result.draftId).toBeTruthy();await expect(db`update grounded_records set body='{}' where id=${result.draftId}`).rejects.toMatchObject({code:'23514'});const read=await app.request('/v1/generative/drafts/'+result.draftId,{headers:{Authorization:'Bearer gho_fixture'}});expect(read.status).toBe(200);});
});
describe.skipIf(!url||!restore)('restored grounded drafts',()=>{it('retains immutable source bytes, blocked attempts, reviewer events and draft revisions',async()=>{const source=postgresRepository(url!),target=postgresRepository(restore!),sql=postgres(restore!);try{const [tenant]=await sql`select id from organizations where slug='draft-fixtures'`;const original=await source.transaction(tenant.id,async s=>s.groundedRecords),restored=await target.transaction(tenant.id,async s=>s.groundedRecords);expect(restored).toEqual(original);expect(restored.some(r=>r.kind==='review')).toBe(true);expect(restored.some(r=>r.kind==='attempt'&&r.body.modelEvaluation==='not_run')).toBe(true);}finally{await source.close();await target.close();await sql.end();}});});
