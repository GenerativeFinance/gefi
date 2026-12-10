// Project frozen records only. No model, paired-study runner, scorer or order API import.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../../../../', import.meta.url));
export const MM_SOURCES = {
  protocol: {revision:'9a8577cbf20875cf48d8a7f61599da85db67b825',path:'platform/evaluation/protocols/gfm65-paper-quoting-v1.json',sha256:'e05b1e9ca45fb4400d783eb29e5b2352e15a2106de430942a486e4a7d7872362'},
  report: {revision:'9a8577cbf20875cf48d8a7f61599da85db67b825',path:'platform/evaluation/results/gfm65-paper-quoting-v1.json',sha256:'e9d6294b720f39f2cca10f5d2c9b1c6be374608ce52ebe5440b18b6e3569534b'},
  declaration: {revision:'2fef6a805ea18e43814181f0db9a089ee23f9196',path:'platform/services/quant-engine/declarations/avellaneda-stoikov-replay-1.0.0.json',sha256:'35b2c4304fd38d133432766e61f14fae5be5ab8c9c1a28a71eb6243a2cab37a0'},
  fixture: {revision:'b96fd3a8a615e7801e8894de990dd88b9691f9ce',path:'platform/evaluation/fixtures/gfm65-inventory-reader-v1.json',sha256:'86a6c6d96467b40c3ede4b43aa33f8db0053e6e8ab7b4aac03c3488cfbd384e0'},
  controls: {revision:'b96fd3a8a615e7801e8894de990dd88b9691f9ce',path:'platform/evaluation/results/gfm65-inventory-reader/producer-controls.json',sha256:'8759e577bdc72c5fced8ef8fee7c5a3274f4a7e434aa386010ad3df24e2a8c40'},
};
const hash = v => createHash('sha256').update(v).digest('hex');
const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object'
  ? `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
export function buildMarketMakingReceipt(read = path => readFileSync(resolve(repo,path))) {
  const src=Object.fromEntries(Object.entries(MM_SOURCES).map(([k,s])=>{
    const bytes=read(s.path); if(hash(bytes)!==s.sha256)throw new Error(`market_making_source_mismatch:${k}`);
    return [k,JSON.parse(bytes)];
  }));
  const {protocol:p,report:r,fixture:f,controls:c}=src;
  if(r.protocolSha256!==MM_SOURCES.protocol.sha256 || r.declarationSha256!==MM_SOURCES.declaration.sha256 ||
    c.fixtureSha256!==MM_SOURCES.fixture.sha256 || c.declarationSha256!==MM_SOURCES.declaration.sha256)throw new Error('market_making_source_binding');
  const records=[];
  for(const tape of p.cases){
    const events=tape.events.map(([time,kind,price,quantity],i)=>({seq:i+1,time,price,type:kind==='mid'?'mid':'trade',...(kind==='mid'?{}:{side:kind,quantity})}));
    const input={...p.baseInput,...tape.overrides,events,variants:Object.keys(p.fillAssumptions).map(id=>({id,fillPolicy:id,cancelLatencySeconds:tape.cancelLatencySeconds}))};
    for(const [variant,row] of Object.entries(r.runs[tape.id]))records.push({id:`${tape.id}/${variant}`,kind:'archive',caseId:tape.id,variant,
      sourceKind:'report',sourcePointer:`/runs/${tape.id}/${variant}`,status:'simulated',input,configurationSha256:hash(canonical(input)),
      observed:row.observed,tradeOutcomes:row.tradeOutcomes,error:null});
  }
  for(const row of c.cases)records.push({id:`control/${row.id}`,kind:'control',caseId:row.id,variant:'touch',sourceKind:'controls',
    sourcePointer:`/cases/${c.cases.indexOf(row)}`,status:row.status,input:row.input,configurationSha256:row.configurationSha256,
    observed:row.output?.variants[0]??null,tradeOutcomes:null,error:row.error});
  const payload={schema:'gefi.web.market-making-receipt.v1',sources:MM_SOURCES,producerVersion:p.producer.version,
    units:{position:'instrument_units',time:'seconds',price:'synthetic_currency_per_instrument_unit',money:'synthetic_currency_units'},
    study:{studyId:r.studyId,attemptId:r.attemptId,registrationCommit:r.registrationCommit,status:r.status,empiricalStatus:r.empiricalStatus,
      measured:r.measured,unmeasured:r.unmeasured,outputSha256ByCase:r.outputSha256ByCase},
    fixture:f,records};
  return {payload,payloadSha256:hash(canonical(payload))};
}
if(import.meta.url===`file://${process.argv[1]}`){const data=buildMarketMakingReceipt();writeFileSync(resolve(repo,'platform/apps/web/src/lib/m8/market-making-receipt-evidence.json'),JSON.stringify(data,null,1)+'\n');console.log(JSON.stringify({records:data.payload.records.length,payloadSha256:data.payloadSha256}));}
