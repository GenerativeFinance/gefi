/** Existing shared declaration and exact JSON consumer, not registry admission. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkModelDeclarations } from '../../../ci/model-declarations.mts';
import { canonical } from '../../../packages/schemas/src/domain/common.ts';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const quant=join(root,'services/quant-engine');
const version='irrbb-gap-ledger-1.0.0';
const declaration=JSON.parse(readFileSync(join(quant,'declarations',version+'.json'),'utf8'));
const primary=JSON.parse(readFileSync(join(quant,'declarations/irrbb-1.0.0.json'),'utf8'));
const stage=mkdtempSync(join(tmpdir(),'s03-irrbb-gap-contract-'));
let report;
try {
  for(const suffix of ['.json','-example.json'])copyFileSync(join(quant,'declarations',version+suffix),join(stage,version+suffix));
  report=checkModelDeclarations({root,producerRoot:quant,declarations:stage,
    protocols:{'GF-M82':{modelDefinitionId:primary.modelDefinitionId}},
    admitted:[{experimentId:'GF-M82',modelDefinitionId:primary.modelDefinitionId,
      modelVersionId:primary.producer.modelVersionId,module:primary.producer.module,
      version:primary.producer.version,engineSha256:primary.producer.sha256}],
    closure:(paths:string[])=>JSON.parse(execFileSync(process.env.S03_PYTHON??'python3',
      [join(root,'ci/import_closure.py'),quant,...paths],{encoding:'utf8'}))});
  assert.equal(report.declarations[0].relation,'separate_producer');
  assert.equal(report.declarations[0].closure?.complete,true);
} finally {rmSync(stage,{recursive:true,force:true});}

const records=JSON.parse(readFileSync(new URL('interfaces.json',import.meta.url),'utf8'));
let checks=0;
function same(actual:unknown,expected:unknown){assert.deepEqual(actual,expected);checks++;}
for(const row of records.cases){
  const c=row.input,r=row.output;
  same(r.configurationSha256,createHash('sha256').update(canonical(c)).digest('hex'));
  same(r.modelVersion,version);same(r.policyStatus,'caller_supplied_not_approved');
  same(r.experimentStatus,'not_run');same(r.experimentScope,'unregistered_gap_ledger_supplement');
  let a=0n,l=0n,cumulative=0n;
  for(let i=0;i<r.buckets.length;i++){
    const b=r.buckets[i];same(b.upToPeriod,i<c.bucketEnds.length?c.bucketEnds[i]:null);
    same(b.afterPeriod,i===0?0:c.bucketEnds[i-1]);
    const pa=BigInt(b.posted.assetsMinor),pl=BigInt(b.posted.liabilitiesMinor);
    a+=pa;l+=pl;cumulative+=pa-pl;
    same(BigInt(b.posted.gapMinor),pa-pl);same(BigInt(b.posted.cumulativeGapMinor),cumulative);
    for(const key of ['assetsMinor','liabilitiesMinor','gapMinor','cumulativeGapMinor']){
      same(typeof b.posted[key],'string');same(BigInt(b.posted[key]).toString(),b.posted[key]);
      const q=b.exact[key],d=b.roundingDelta[key];
      same(BigInt(d.numerator)*BigInt(q.denominator),
        (BigInt(b.posted[key])*BigInt(q.denominator)-BigInt(q.numerator))*BigInt(d.denominator));
    }
  }
  same(BigInt(r.postedTotals.assetsMinor),a);same(BigInt(r.postedTotals.liabilitiesMinor),l);
  same(BigInt(r.postedTotals.netMinor),a-l);
  same(BigInt(r.totalRoundingDeltaMinor.assets),a-BigInt(r.opening.assetsMinor));
  same(BigInt(r.totalRoundingDeltaMinor.liabilities),l-BigInt(r.opening.liabilitiesMinor));
  if(c.postingPolicy.method==='largest_remainder_sides_then_net'){
    same(a,BigInt(r.opening.assetsMinor));same(l,BigInt(r.opening.liabilitiesMinor));
  }
}
const wide=records.cases.find((r:{id:string})=>r.id==='wide-aggregate');
same(wide.output.postedTotals.assetsMinor,'18446744073709551614');
console.log(JSON.stringify({status:'passed',node:process.version,checks,interfaces:records.cases.length,
  scope:'existing_shared_declaration_and_exact_JSON_consumer_not_authorized_admission',
  declaration:report.declarations[0]},null,2));
