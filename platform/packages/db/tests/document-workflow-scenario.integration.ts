import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {digest} from '../../schemas/src/domain/common';
import type {SourceBundle} from '../../../apps/api/src/generative/grounding';
import {documentHarness} from './document-workflow-harness';
const url=process.env.TEST_DOCUMENT_DATABASE_URL;
let h:Awaited<ReturnType<typeof documentHarness>>,sources:SourceBundle[],contradictory:SourceBundle[],draftId:string;
function configuration(metric='net_income',register='board',rows=sources){return {comparisonId:rows[0].manifest.body.parameters.comparisonId,comparisonManifestDigest:rows[0].manifest.body.parameters.comparisonManifestDigest,baselineRunId:rows[0].receipt.runId,scenarioRunId:rows[1].receipt.runId,metric,register};}
describe.skipIf(!url)('scenario comparison producer through durable narrative packet',()=>{
  beforeAll(async()=>{h=await documentHarness(191);sources=await h.sources();contradictory=await h.sources(1);},60000);
  afterAll(async()=>{await h?.close();});
  it('binds quantitative statements to the identified source comparison and flags unsupported causality',async()=>{
    const manifest=h.producer.cases[0].result.comparisonManifest;
    expect(await digest('scenario-comparison',manifest)).toBe(h.producer.cases[0].result.comparisonManifestDigest);
    expect(manifest).toMatchObject({algorithmVersion:'scenario-comparison-1.1.0',displayPlaces:6,scenarioThresholds:(h.producer.cases[0].input.scenario as {thresholds:unknown}).thresholds,scenarioContributors:(h.producer.cases[0].input.scenario as {contributors:unknown}).contributors});
    const generated=await h.request('attempts',h.input('scenario-narrative-engine',sources,configuration()));expect(generated.status).toBe(200);const value=await generated.json();draftId=value.draftId;expect(draftId).toBeTruthy();
    const response=await h.request('drafts/'+draftId);expect(response.status).toBe(200);const document=await response.json();
    expect(document.sources[0].manifest.body.parameters).toMatchObject({upstreamBaselineRunId:'run-base',upstreamScenarioRunId:'run-adverse',runRecordScope:'public_synthetic_input_not_executed_stress_engine'});
    expect(document.specific).toMatchObject({causalClaims:'unsupported',baselineRunId:sources[0].receipt.runId,scenarioRunId:sources[1].receipt.runId});
    expect(document.specific.statements).toContainEqual(expect.objectContaining({value:'-1500.75',unit:'currency_amount',kind:'delta_absolute',direction:'decrease'}));
    expect(document.specific.statements).toContainEqual(expect.objectContaining({value:null,kind:'delta_percent',missingReason:'sign_change_or_negative_baseline'}));
    expect(document.draft.facts.find((f:{id:string})=>f.id==='net_income-delta-absolute')).toMatchObject({severity:'critical',qualifiers:expect.arrayContaining(['sign_reversal'])});
    for(const f of document.draft.facts){const source=sources.find(s=>s.sourceId===f.citation.sourceId)!;expect(source).toBeTruthy();expect(f.runId).toBe(source.receipt.runId);expect(f.artifactDigest).toBe(source.receipt.artifact.sha256);expect(JSON.parse(Buffer.from(source.bytes).toString()).facts.find((p:{id:string})=>p.id===f.id)).toMatchObject({value:f.value,unit:f.unit,currency:f.currency});}
    expect(value.wire).toMatchObject({status:'blocked',reason:'language_generation_and_permitted_evaluation_unavailable'});
  });
  it('keeps zero-baseline relative change unavailable and percent distinct from percentage points in all three registers',async()=>{
    for(const register of ['board','specialist','supervisory']){
      const zero=await (await h.request('attempts',h.input('scenario-narrative-engine',sources,configuration('provisions',register)))).json();expect(zero.draftId).toBeTruthy();const document=await (await h.request('drafts/'+zero.draftId)).json();
      expect(document.specific.statements).toContainEqual(expect.objectContaining({value:'450',unit:'currency_amount',kind:'delta_absolute'}));
      expect(document.specific.statements).toContainEqual(expect.objectContaining({value:null,kind:'delta_percent',missingReason:'zero_baseline',direction:'unavailable'}));expect(document.specific.register).toBe(register);
    }
    const cet1=await (await h.request('attempts',h.input('scenario-narrative-engine',sources,configuration('cet1_ratio')))).json();const document=await (await h.request('drafts/'+cet1.draftId)).json();
    expect(document.specific.statements).toContainEqual(expect.objectContaining({value:'-2.5',unit:'percentage_point',kind:'delta_percentage_point'}));
    expect(document.specific.statements).toContainEqual(expect.objectContaining({value:'-17.605634',unit:'percent',kind:'delta_percent'}));
  });
  it('retains incomplete-run blocking before completed artifact admission and rejects contradictory attribution',async()=>{
    expect(h.producer.producerErrors![0]).toMatchObject({id:'incomplete-run-blocked',code:'INCOMPLETE_RUN',stage:'Python producer before any completed grounding artifact'});
    const response=await h.request('attempts',h.input('scenario-narrative-engine',contradictory,configuration('cet1_ratio','board',contradictory)));expect(response.status).toBe(200);expect(await response.json()).toMatchObject({draftId:null,wire:{status:'blocked',reason:'invalid_grounded_proposal'}});
  });
  it('rejects substituted run identity and a citation from a different comparison before draft admission',async()=>{
    const config=configuration();config.scenarioRunId=contradictory[1].receipt.runId;
    expect(await (await h.request('attempts',h.input('scenario-narrative-engine',sources,config))).json()).toMatchObject({draftId:null,wire:{reason:'invalid_grounded_proposal'}});
    h.setPlan({citations:[{sourceId:contradictory[1].sourceId,factId:'net_income-level',unit:'currency_amount',currency:'EUR'}],quotes:[]});
    expect(await (await h.request('attempts',h.input('scenario-narrative-engine',sources,configuration()))).json()).toMatchObject({draftId:null,wire:{reason:'citation_not_found'}});h.setPlan();
  });
  it('does not admit unsupported causal text through the citation-only plan',async()=>{
    const first=JSON.parse(Buffer.from(sources[0].bytes).toString()).facts[0];
    h.setPlan({citations:[{sourceId:sources[0].sourceId,factId:first.id,unit:first.unit,currency:first.currency}],quotes:[{sourceId:sources[1].sourceId,paragraphId:'causal-explanation'}]});
    const rejected=await (await h.request('attempts',h.input('scenario-narrative-engine',sources,configuration()))).json();expect(rejected).toMatchObject({draftId:null,wire:{reason:'invalid_grounded_proposal'}});h.setPlan();
    const original=await (await h.request('drafts/'+draftId)).json();expect(original.specific.causalClaims).toBe('unsupported');expect(original.draft.languageGeneration).toBe('not_run');
  });
  it('keeps a small positive baseline and exact delta through the ordinary scenario route',async()=>{
    const small=await h.sources(2),config=configuration('net_income','board',small);
    const response=await h.request('attempts',h.input('scenario-narrative-engine',small,config));expect(response.status).toBe(200);const generated=await response.json();expect(generated.draftId).toBeTruthy();
    const retained=await (await h.request('drafts/'+generated.draftId)).json();
    expect(retained.sources[0].manifest.body.parameters.producerVersion).toBe('scenario-comparison-1.1.0');
    expect(retained.draft.facts.find((f:{id:string;qualifiers:string[]})=>f.id==='net_income-level'&&f.qualifiers.includes('baseline_level'))).toMatchObject({value:'0.125',qualifiers:expect.arrayContaining(['source_precision_preserved'])});
    expect(retained.specific.statements).toContainEqual(expect.objectContaining({value:'0.125',kind:'delta_absolute',direction:'increase'}));
    expect(retained.specific.statements).toContainEqual(expect.objectContaining({value:'100',kind:'delta_percent',direction:'increase'}));
  });
  it('rejects legacy incomplete comparison identity at policy validation after actual source loading',async()=>{
    const actual=h.producer.cases[0].result.comparisonManifest as Record<string,unknown>;
    const legacy:Record<string,unknown>={...actual,algorithmVersion:'scenario-comparison-1.0.0'};delete legacy.displayPlaces;delete legacy.scenarioThresholds;delete legacy.scenarioContributors;
    const before=h.plannerCalls,config={...configuration(),comparisonManifestDigest:await digest('scenario-comparison',legacy)};
    const result=await (await h.request('attempts',h.input('scenario-narrative-engine',sources,config))).json();
    expect(result).toMatchObject({draftId:null,wire:{status:'blocked',reason:'invalid_grounded_proposal'}});expect(h.plannerCalls).toBe(before+1);
    h.observations.push({case:'legacy_comparison_digest',stage:'grounded proposal policy after source loading and citation planning',nativeExecution:'not_part_of_this_component'});
  });
});
