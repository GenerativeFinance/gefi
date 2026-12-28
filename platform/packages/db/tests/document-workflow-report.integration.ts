import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {randomInt,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {migrate} from 'drizzle-orm/postgres-js/migrator';
import {canonical} from '../../schemas/src/domain/common';
import {postgresRepository} from '../src/repository';
import {groundedOptionsFromEnvironment} from '../../../apps/api/src/generative/runtime';
import {createApp} from '../../../apps/api/src/index';
import type {CitationPlan,SourceBundle} from '../../../apps/api/src/generative/grounding';
import {bundle,persist,produce,sha,type ProducerEvidence} from './document-workflow-support';

const url=process.env.TEST_DOCUMENT_DATABASE_URL;
const tenant=randomUUID(),project='report-workflow',model=randomUUID();
const actorNumber=randomInt(100000,2000000000);
const actors=[{id:randomUUID(),subject:`github|${actorNumber}`,role:'admin'},
  {id:randomUUID(),subject:`github|${actorNumber+1}`,role:'reviewer'},
  {id:randomUUID(),subject:`github|${actorNumber+2}`,role:'viewer'}] as const;
let sql:ReturnType<typeof postgres>,repo:ReturnType<typeof postgresRepository>,app:ReturnType<typeof createApp>;
let evidence:ProducerEvidence,original:SourceBundle[],corrected:SourceBundle[],plan:CitationPlan|undefined;
let first:{draftId:string;draftDigest:string;attemptId:string},next:typeof first;
let fixtureScopeAuthority=false;
const observations:Record<string,unknown>[]=[];
const permissions=['drafts:read','drafts:write','drafts:review','drafts:export','runs:read','evidence:read'];
function request(path:string,body?:unknown,actor=0){return app.request('/v1/generative/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer gho_${actors[actor].subject.split('|')[1]}`,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
function input(sources:SourceBundle[],mark:string,parentAttemptId:string|null=null){return {capability:'board-lp-report-generator',context:{modelId:model,projectId:project,period:{start:'2026-01-01',end:'2026-12-31'},units:[...new Set(sources.flatMap(s=>JSON.parse(Buffer.from(s.bytes).toString()).facts.map((f:{unit:string})=>f.unit)))],sourceIds:sources.map(s=>s.sourceId),configuration:{kind:'board',investorScope:'fund',performanceRunId:sources[0].receipt.runId,markSnapshotId:mark,commentaryVersion:'public-commentary-v1'}},question:'Prepare the source-bound board report with gross and net results and critical findings.',proofRequired:false,parentAttemptId};}

describe.skipIf(!url)('Python Board/LP facts through authenticated PostgreSQL document routes',()=>{
  beforeAll(async()=>{
    if(!new URL(url!).pathname.endsWith('_test'))throw new Error('dedicated *_test DB required');
    evidence=produce(190);sql=postgres(url!);repo=postgresRepository(url!);
    await migrate(drizzle(sql),{migrationsFolder:fileURLToPath(new URL('../drizzle',import.meta.url))});
    await sql`insert into organizations(id,name,slug) values(${tenant},'Public synthetic report workflow',${'report-'+tenant})`;
    await sql`insert into domain_projects(organization_id,id) values(${tenant},${project})`;
    await sql`insert into models(id,organization_id,project_id,name,version) values(${model},${tenant},${project},'Public synthetic Board report',1)`;
    for(const actor of actors){
      await sql`insert into users(id,email,display_name,identity_subject) values(${actor.id},${actor.id+'@example.test'},'Public synthetic actor',${actor.subject})`;
      await sql`insert into memberships(organization_id,user_id,role) values(${tenant},${actor.id},${actor.role})`;
      const grants=actor.role==='viewer'?['drafts:read','runs:read','evidence:read']:permissions;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${tenant},${project},${actor.id},${grants})`;
    }
    original=await Promise.all(evidence.cases[0].sources.map(s=>bundle(evidence,evidence.cases[0],s,tenant,project)));
    corrected=await Promise.all(evidence.cases[1].sources.map(s=>bundle(evidence,evidence.cases[1],s,tenant,project)));
    await persist(repo,tenant,model,actors[0].id,original,new Date('2026-12-01T01:00:00Z'));
    const options=groundedOptionsFromEnvironment({GEFI_GROUNDED_SOURCE_REVISION:evidence.provenance.sourceRevision},repo)!;
    const admission=options.resolveAdmission;
    options.resolveAdmission=(state,actor,projectId)=>{
      const current=admission(state,actor,projectId);
      // Explicit integration-only policy adapter. The first case below proves
      // that the unmodified durable scope authority cannot yet enable reports.
      return fixtureScopeAuthority&&current.projectIds.includes(project)&&actor.role!=='viewer'
        ?{...current,permissions:[...current.permissions,'reports:board:fund:read']}:current;
    };
    options.planner=async({sources})=>plan??({citations:sources[0].payload.facts.map(f=>({sourceId:sources[0].sourceId,factId:f.id,unit:f.unit,currency:f.currency})),quotes:[{sourceId:sources[3].sourceId,paragraphId:'commentary-v1'}]});
    app=createApp(repo,tenant,{mode:'authenticated',identityEnvironment:'dev',audience:'document-fixture',verifyIdentity:async request=>{
      const token=request.headers.get('Authorization')?.replace(/^Bearer /,'');
      const actor=actors.find(a=>'gho_'+a.subject.split('|')[1]===token);
      return actor?{active:true,credential_type:'user',claims:{iss:'https://github.com',sub:actor.subject,aud:'document-fixture',iat:Math.floor(Date.now()/1000)-1,exp:Math.floor(Date.now()/1000)+60}}:{active:false};
    }},undefined,undefined,undefined,undefined,undefined,undefined,options);
  },60000);
  afterAll(async()=>{
    if(process.env.DOCUMENT_EVIDENCE_DIR&&evidence){mkdirSync(process.env.DOCUMENT_EVIDENCE_DIR,{recursive:true});writeFileSync(process.env.DOCUMENT_EVIDENCE_DIR+'/report-workflow.json',JSON.stringify({producer:evidence,observations,topology:'in-process authenticated Hono HTTP routes + PostgreSQL + separate Python producer process',planner:'citation-only integration fixture; not a deployed or evaluated language provider'},null,2));}
    await repo?.close();await sql?.end();
  });
  it('retains the production scope-grant blocker before using fixture authority',async()=>{
    await expect(sql`update domain_project_grants set permissions=${[...permissions,'reports:board:fund:read']} where organization_id=${tenant} and user_id=${actors[0].id}`).rejects.toMatchObject({code:'23514',constraint_name:'domain_project_permissions'});
    const denied=await request('attempts',input(original,'marks-v1'));expect(denied.status).toBe(403);expect(await denied.json()).toEqual({error:'report_recipient_scope_required'});
    observations.push({case:'unmodified_scope_authority',databaseError:'23514 domain_project_permissions',httpStatus:403,stage:'report authorization before planner or draft creation',productionActivation:'blocked; S01 scoped permission provisioning required'});
    fixtureScopeAuthority=true;
  });
  it('generates and retrieves exact gross/net figures, totals and source-revision citations',async()=>{
    const response=await request('attempts',input(original,'marks-v1'));expect(response.status).toBe(200);first=await response.json();expect(first.draftId).toBeTruthy();
    const read=await request('drafts/'+first.draftId);expect(read.status).toBe(200);const document=await read.json();
    expect(document.context.period).toEqual({start:'2026-01-01',end:'2026-12-31'});
    expect(document.specific.reconciliation).toBe('engine_reconciled');
    const values=Object.fromEntries(document.draft.facts.map((f:{id:string;value:string})=>[f.id,f.value]));
    expect(values).toMatchObject({'paid_in-fund-gross-marks-v1':'1','distributed-fund-gross-marks-v1':'0.3','residual_value-fund-gross-marks-v1':'0.9',
      'paid_in-fund-net-marks-v1':'1.1','distributed-fund-net-marks-v1':'0.2','residual_value-fund-net-marks-v1':'0.85','tvpi-fund-net-marks-v1':'0.954545'});
    expect(document.specific.figures.some((f:{feeBasis:string})=>f.feeBasis==='gross')).toBe(true);expect(document.specific.figures.some((f:{feeBasis:string})=>f.feeBasis==='net')).toBe(true);
    for(const fact of document.draft.facts){expect(fact.receiptId).toBe(original[0].receipt.id);expect(fact.artifactDigest).toBe(sha(original[0].bytes));expect(fact.runId).toBe(original[0].receipt.runId);}
    expect(document.sources[0].manifest.body.sourceRevision).toBe(evidence.provenance.sourceRevision);
    expect(document.draft.languageGeneration).toBe('not_run');
    const {id,digest,status,...body}=document;expect(sha(canonical(body))).toBe(digest);
    observations.push({case:'original_document',httpStatus:read.status,draftId:id,digest,sourceRevision:evidence.provenance.sourceRevision,sourceReceipt:original[0].receipt,values});
  });
  it('records an actual independent fixture review and exports only for an authorized recipient',async()=>{
    expect((await request('drafts/'+first.draftId+'/reviews',{decision:'approve',reason:'Fixture actor reviewed exact pinned input/output amounts; not a professional or language-quality review.'})).status).toBe(403);
    const review=await request('drafts/'+first.draftId+'/reviews',{decision:'approve',reason:'Independent synthetic reviewer compared period, source amounts and gross/net labels.'},1);expect(review.status).toBe(200);
    const allowed=await request('drafts/'+first.draftId+'/exports',{recipientSubject:actors[1].subject,approvedOnly:true});expect(allowed.status).toBe(200);const exported=await allowed.json();expect(exported.watermark).toBe('REVIEWED');expect(exported.digest).toBe(first.draftDigest);expect(exported.distribution).toBe('not_performed');
    const denied=await request('drafts/'+first.draftId+'/exports',{recipientSubject:actors[2].subject,approvedOnly:true});expect(denied.status).toBe(403);expect(await denied.json()).toEqual({error:'report_recipient_scope_required'});
    observations.push({case:'recipient_export',approvedStatus:allowed.status,deniedStatus:denied.status,export:exported,review:'executed fixture review event; no human correction-rate statistic'});
  });
  it('regenerates from corrected marks and retains the original source attribution',async()=>{
    await persist(repo,tenant,model,actors[0].id,corrected,new Date('2026-12-01T02:00:00Z'));
    const response=await request('attempts',input(corrected,'marks-v2',first.attemptId));expect(response.status).toBe(200);next=await response.json();expect(next.draftId).toBeTruthy();expect(next.draftId).not.toBe(first.draftId);
    const regenerated=await (await request('drafts/'+next.draftId)).json();const old=await (await request('drafts/'+first.draftId)).json();
    expect(regenerated.status).toBe('draft');expect(regenerated.specific.markSnapshotId).toBe('marks-v2');expect(old.specific.markSnapshotId).toBe('marks-v1');expect(old.digest).toBe(first.draftDigest);
    expect(old.draft.facts.find((f:{id:string})=>f.id==='residual_value-fund-net-marks-v1').value).toBe('0.85');
    expect(regenerated.draft.facts.find((f:{id:string})=>f.id==='residual_value-fund-net-marks-v2').value).toBe('0.8');
    expect(regenerated.draft.facts.find((f:{metric:string})=>f.metric==='mark_correction')).toMatchObject({value:'-0.05',severity:'critical'});
    expect(regenerated.draft.facts.every((f:{receiptId:string})=>f.receiptId===corrected[0].receipt.id)).toBe(true);
    expect((await request('drafts/'+next.draftId+'/exports',{recipientSubject:actors[1].subject,approvedOnly:true})).status).toBe(409);
    observations.push({case:'regeneration',originalDigest:old.digest,regeneratedDigest:regenerated.digest,oldMark:'0.85',newMark:'0.8',correction:'-0.05',parentAttempt:first.attemptId,newAttempt:next.attemptId,originalAttribution:'retained readable immutable version; no claim that it is current'});
  });
  it('refuses to pair original performance figures with corrected marks', async () => {
    const mixed = [original[0], ...corrected.slice(1)];
    const response = await request('attempts', input(mixed, 'marks-v2'));
    expect(response.status).toBe(200);
    const blocked = await response.json();
    expect(blocked.draftId).toBeNull();
    expect(blocked.wire).toMatchObject({ status: 'blocked', reason: 'invalid_grounded_proposal' });
    const old = await (await request('drafts/' + first.draftId)).json();
    expect(old.digest).toBe(first.draftDigest);
    expect(old.specific.markSnapshotId).toBe('marks-v1');
    observations.push({
      case: 'mixed_mark_snapshot',
      expected: { status: 'blocked', draftId: null, historicalDigest: first.draftDigest },
      observed: { status: blocked.wire.status, draftId: blocked.draftId, historicalDigest: old.digest },
      performanceReceipt: original[0].receipt.id,
      marksReceipt: corrected[2].receipt.id,
    });
  });

  it('rejects a substituted old citation and a mixed reporting period before admitting a draft',async()=>{
    plan={citations:[{sourceId:original[0].receipt.id,factId:'residual_value-fund-net-marks-v1',unit:'USD',currency:'USD'}],quotes:[]};
    const substitution=await request('attempts',input(corrected,'marks-v2',next.attemptId));expect(substitution.status).toBe(200);const rejected=await substitution.json();expect(rejected.draftId).toBeNull();expect(rejected.wire.reason).toBe('citation_not_found');plan=undefined;
    const mixed=input(corrected,'marks-v2');mixed.context.period.end='2026-09-30';const mismatch=await request('attempts',mixed);expect(mismatch.status).toBe(503);expect(await mismatch.json()).toEqual({error:'grounding_or_policy_unavailable'});
    observations.push({case:'obsolete_citation',httpStatus:substitution.status,attempt:rejected,stage:'citation resolution before draft admission'}, {case:'mixed_period',httpStatus:mismatch.status,stage:'source period validation before planner'});
  });
  it('rechecks access at retrieval/export and retains attempts without claiming language evaluation',async()=>{
    await sql`update domain_project_grants set revoked_at=now() where organization_id=${tenant} and project_id=${project} and user_id=${actors[1].id}`;
    expect((await request('drafts/'+next.draftId,undefined,1)).status).toBe(403);
    const denied=await request('drafts/'+first.draftId+'/exports',{recipientSubject:actors[1].subject,approvedOnly:true});
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({error:'recipient_access_required'});
    const history=await (await request('attempts?projectId='+project)).json();expect(history.length).toBe(4);expect(history.every((a:{modelEvaluation:string;wire:{status:string}})=>a.modelEvaluation==='not_run'&&a.wire.status==='blocked')).toBe(true);
    const rows=await sql`select kind,body,sha256 from grounded_records where organization_id=${tenant}`;expect(rows.filter(r=>r.kind==='review')).toHaveLength(1);expect(rows.filter(r=>r.kind==='draft')).toHaveLength(2);
    for(const row of rows)expect(sha(canonical(row.body))).toBe(row.sha256);
    observations.push({case:'current_access_and_retention',readAfterRevocation:403,exportAfterRevocation:403,exportStage:'recipient permission recheck; no export returned',attempts:history,records:rows});
  });
});
