/** Loopback-only public synthetic browser test topology. Never production authentication. */
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {mkdirSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {documentHarness} from './document-workflow-harness';
import type {SourceBundle} from '../../../apps/api/src/generative/grounding';

if(process.env.GEFI_DOCUMENT_BROWSER_FIXTURE!=='1')throw new Error('Explicit GEFI_DOCUMENT_BROWSER_FIXTURE=1 required');
const directory=process.env.DOCUMENT_BROWSER_DIR;
if(!directory)throw new Error('DOCUMENT_BROWSER_DIR required');
mkdirSync(directory,{recursive:true});
const statePath=directory+'/state.json',indexPath=directory+'/index.json',logPath=directory+'/requests.jsonl';
const apiPort=Number(process.env.DOCUMENT_API_PORT??3842),gatewayPort=Number(process.env.DOCUMENT_GATEWAY_PORT??3840),nextPort=Number(process.env.DOCUMENT_NEXT_PORT??3841);
for(const port of [apiPort,gatewayPort,nextPort])if(!Number.isSafeInteger(port)||port<1024||port>65535)throw new Error('invalid fixture port');
const fixtures=new Map<number,Awaited<ReturnType<typeof documentHarness>>>();
const reviewRole=process.env.DOCUMENT_INDEPENDENT_REVIEW_ROLE??'reviewer';
if(reviewRole!=='reviewer'&&reviewRole!=='analyst')throw new Error('Fixture review role must be reviewer or analyst');
const index:Record<string,unknown>={mode:'public_synthetic_browser_fixture_only',productionAuthentication:'not_exercised',topology:{gatewayPort,nextPort,apiPort,postgres:new URL(process.env.TEST_DOCUMENT_DATABASE_URL!).pathname},models:{}};
async function generate(h:Awaited<ReturnType<typeof documentHarness>>,capability:string,sources:SourceBundle[],configuration:Record<string,unknown>){
  const response=await h.request('attempts',h.input(capability,sources,configuration));const result=await response.json();if(response.status!==200||!result.draftId)throw new Error(`fixture document not admitted: ${JSON.stringify(result)}`);return result;
}
for(const issue of [190,192,189,191]){
  const h=await documentHarness(issue,issue===190?'reports:board:fund:read':issue===192?'disclosures:CH:read':undefined,reviewRole);h.enableFixtureScope();fixtures.set(issue,h);
  const sources=await h.sources();let documents:Record<string,unknown>;
  if(issue===190){
    const configuration=(rows:SourceBundle[],mark:string)=>({kind:'board',investorScope:'fund',performanceRunId:rows[0].receipt.runId,markSnapshotId:mark,commentaryVersion:'public-commentary-v1'});
    const original=await generate(h,'board-lp-report-generator',sources,configuration(sources,'marks-v1'));
    const correctedSources=await h.sources(1),corrected=await generate(h,'board-lp-report-generator',correctedSources,configuration(correctedSources,'marks-v2'));
    documents={original,corrected};
  }else if(issue===192){
    const prior=JSON.parse(Buffer.from(sources[1].bytes).toString()),financials=JSON.parse(Buffer.from(sources[0].bytes).toString());
    const citations=financials.facts.filter((f:{id:string})=>['current-net_income','comparative-net_income','current-revenue'].includes(f.id)).map((f:{id:string;unit:string;currency:string|null})=>({sourceId:sources[0].sourceId,factId:f.id,unit:f.unit,currency:f.currency}));
    const configuration={filingType:'annual',jurisdiction:'CH',requirementsVersion:'public-fixture-v1',priorFilingSourceId:sources[1].sourceId,priorPeriod:prior.period,redlines:[{paragraphId:prior.paragraphs[0].id,beforeDigest:createHash('sha256').update(prior.paragraphs[0].text).digest('hex'),citations}]};
    documents={complete:await generate(h,'disclosure-drafter',sources,configuration),partial:await generate(h,'disclosure-drafter',sources.filter(s=>s.manifest.body.parameters.evidenceRole!=='risk'),configuration)};
  }else if(issue===189){
    h.setPlan({citations:[{sourceId:sources[0].sourceId,factId:'audited-fs-revenue',unit:'currency_amount',currency:'USD'}],quotes:[]});
    documents={adverse:await generate(h,'ic-credit-memo-generator',sources.filter(s=>s.manifest.body.parameters.evidenceRole!=='valuation'),{templateId:'credit-review',templateVersion:'public-v1'})};
  }else{
    documents={comparison:await generate(h,'scenario-narrative-engine',sources,{comparisonId:sources[0].manifest.body.parameters.comparisonId,comparisonManifestDigest:sources[0].manifest.body.parameters.comparisonManifestDigest,baselineRunId:sources[0].receipt.runId,scenarioRunId:sources[1].receipt.runId,metric:'net_income',register:'board'})};
  }
  (index.models as Record<string,unknown>)[issue]={organizationId:h.tenant,projectId:h.project,modelId:h.model,actors:h.actors,documents,producer:h.producer.provenance};
}
writeFileSync(indexPath,JSON.stringify(index,null,2));
writeFileSync(statePath,JSON.stringify({issue:190,actor:0,offline:false,signedOut:false,delayDraftId:null,delayMs:0}));
function state(){return JSON.parse(readFileSync(statePath,'utf8')) as {issue:number;actor:number;offline:boolean;signedOut:boolean;delayDraftId:string|null;delayMs:number};}
function parsed(value:string){try{return JSON.parse(value);}catch{return value;}}
async function body(req:IncomingMessage){const chunks:Buffer[]=[];let size=0;for await(const part of req){size+=part.length;if(size>1048576)throw new Error('fixture_request_too_large');chunks.push(Buffer.from(part));}return Buffer.concat(chunks);}
async function send(res:ServerResponse,response:Response){const headers:Record<string,string>={};for(const [key,value]of response.headers)if(!['content-length','content-encoding','transfer-encoding','connection'].includes(key))headers[key]=value;res.writeHead(response.status,headers);res.end(Buffer.from(await response.arrayBuffer()));}
const api=createServer(async(req,res)=>{
  const began=Date.now();try{
    const selected=state();if(selected.offline){appendFileSync(logPath,JSON.stringify({time:new Date().toISOString(),path:req.url,status:503,stage:'fixture_backend_outage'})+'\n');await send(res,Response.json({error:'fixture_backend_unavailable'},{status:503}));return;}
    const token=req.headers.authorization,owner=[...fixtures.values()].find(h=>h.actors.some(a=>`Bearer gho_${a.subject.split('|')[1]}`===token));
    const h=owner??fixtures.get(selected.issue)!;
    const bytes=await body(req),headers=new Headers();for(const key of ['authorization','content-type','accept'])if(typeof req.headers[key]==='string')headers.set(key,req.headers[key]);
    const response=await h.app.fetch(new Request(`http://127.0.0.1:${apiPort}${req.url}`,{method:req.method,headers,...(['GET','HEAD'].includes(req.method??'GET')?{}:{body:bytes})}));
    const responseText=await response.clone().text();appendFileSync(logPath,JSON.stringify({time:new Date().toISOString(),path:req.url,method:req.method,status:response.status,elapsedMs:Date.now()-began,response:parsed(responseText)})+'\n');
    if(selected.delayDraftId&&req.url===`/v1/generative/drafts/${selected.delayDraftId}`)await new Promise(resolve=>setTimeout(resolve,Math.min(4000,Math.max(0,selected.delayMs))));
    await send(res,response);
  }catch(error){appendFileSync(logPath,JSON.stringify({stage:'fixture_api',error:String(error)})+'\n');if(!res.headersSent)await send(res,Response.json({error:'fixture_api_failure'},{status:503}));}
});
const gateway=createServer(async(req,res)=>{
  try{
    const selected=state(),h=fixtures.get(selected.issue);if(!h||!h.actors[selected.actor])throw new Error('invalid fixture actor');
    const bytes=await body(req),headers=new Headers();for(const key of ['content-type','accept','user-agent'])if(typeof req.headers[key]==='string')headers.set(key,req.headers[key]);
    // Explicit synthetic gateway identity. No real credential is read, stored,
    // logged or used, and the production web proxy is unchanged.
    if(!selected.signedOut)headers.set('Authorization',`Bearer gho_${h.actors[selected.actor].subject.split('|')[1]}`);
    const response=await fetch(`http://127.0.0.1:${nextPort}${req.url}`,{method:req.method,headers,redirect:'manual',...(['GET','HEAD'].includes(req.method??'GET')?{}:{body:bytes})});await send(res,response);
  }catch{if(!res.headersSent)await send(res,Response.json({error:'fixture_gateway_unavailable'},{status:503}));}
});
await new Promise<void>(resolve=>api.listen(apiPort,'127.0.0.1',resolve));
await new Promise<void>(resolve=>gateway.listen(gatewayPort,'127.0.0.1',resolve));
console.log(JSON.stringify({index:indexPath,state:statePath,requests:logPath,gateway:`http://127.0.0.1:${gatewayPort}`,scope:'public synthetic fixture gateway + actual Next/control proxy + authenticated owner API + PostgreSQL + actual Python producer'}));
for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,()=>{gateway.close();api.close();void Promise.all([...fixtures.values()].map(h=>h.close())).then(()=>process.exit(0));});
