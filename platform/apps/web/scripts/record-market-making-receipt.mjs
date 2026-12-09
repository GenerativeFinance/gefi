// Full readback observations; never imports a producer or paired-study runner.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readMakingArchive, makingReceiptView } from '../src/lib/m8/market-making-receipt.ts';
const platform=new URL('../../../',import.meta.url);
const raw=JSON.parse(readFileSync(new URL('apps/web/src/lib/m8/market-making-receipt-evidence.json',platform)));
const read=await readMakingArchive(raw);if(read.state!=='available')throw new Error(read.reason);
const a=read.archive;const views=a.records.map(r=>makingReceiptView(a,r.id));
if(views.some(v=>v.state==='unavailable'))throw new Error('retained_view_unavailable');
const result={schema:'gefi.gfm65.inventory-reader-observations.v1',scope:'synthetic_model_specific_readback_not_new_study_scoring',
  sourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:platform,encoding:'utf8'}).trim(),recordedAt:new Date().toISOString(),node:process.version,
  payloadSha256:raw.payloadSha256,sources:a.sources,study:a.study,independentExpected:a.fixture.cases,views,
  counts:{records:views.length,archive:views.filter(v=>v.record.kind==='archive').length,controls:views.filter(v=>v.record.kind==='control').length,
    configurationRefused:views.filter(v=>v.state==='configuration_refused').length,
    archivedQuotePolicyRefusals:views.filter(v=>v.state==='simulated'&&v.record.kind==='archive').reduce((n,v)=>n+v.policyRefusalCount,0),
    producerCalls:0,study817Calls:0},
  limitation:'Control native outputs omit per-trade reasons; reasons remain unavailable. The original #817 independent audit reasons remain distinct. No shared result admission or execution authority is established.'};
const dir=new URL('evaluation/results/gfm65-inventory-reader/',platform);mkdirSync(dir,{recursive:true});
writeFileSync(new URL('reader-observations.json',dir),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result.counts));
