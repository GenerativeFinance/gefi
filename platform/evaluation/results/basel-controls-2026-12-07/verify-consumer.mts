/** Existing shared declaration checker and exact BigInt SA/capital consumer. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkModelDeclarations} from '../../../ci/model-declarations.mts';
import {canonical} from '../../../packages/schemas/src/domain/common.ts';
const root=fileURLToPath(new URL('../../../',import.meta.url)),quant=join(root,'services/quant-engine');
const version='basel-rwa-controls-1.0.0';
const d=JSON.parse(readFileSync(join(quant,'declarations',version+'.json'),'utf8'));
const stage=mkdtempSync(join(tmpdir(),'s03-basel-controls-'));
let report;
try{
  for(const suffix of ['.json','-example.json'])copyFileSync(join(quant,'declarations',version+suffix),join(stage,version+suffix));
  const old=join(quant,'gefi_quant/basel_rwa.py');
  report=checkModelDeclarations({root,producerRoot:quant,declarations:stage,
    protocols:{'GF-M84':{modelDefinitionId:d.modelDefinitionId}},
    admitted:[{experimentId:'GF-M84',modelDefinitionId:d.modelDefinitionId,modelVersionId:'basel-rwa-1_0_0',
      module:'gefi_quant.basel_rwa',version:'basel-rwa-1.0.0',engineSha256:createHash('sha256').update(readFileSync(old)).digest('hex')}],
    closure:(paths:string[])=>JSON.parse(execFileSync(process.env.S03_PYTHON??'python3',
      [join(root,'ci/import_closure.py'),quant,...paths],{encoding:'utf8'}))});
  assert.equal(report.declarations[0].relation,'separate_producer');assert.equal(report.declarations[0].closure?.complete,true);
}finally{rmSync(stage,{recursive:true,force:true});}
const refs=JSON.parse(readFileSync(new URL('references.json',import.meta.url),'utf8'));
let checks=0;
function same(a:unknown,b:unknown){assert.deepEqual(a,b);checks++;}
for(const row of refs.cases){
  const c=row.input,r=row.observed;
  same(r.configurationSha256,createHash('sha256').update(canonical(c)).digest('hex'));
  same(r.rulePack.sha256,createHash('sha256').update(canonical(c.rulePack)).digest('hex'));
  const cap=r.capitalBridgeMinor;
  const ded=cap.deductions.reduce((s:bigint,d:{amountMinor:string})=>s+BigInt(d.amountMinor),0n);
  same(BigInt(cap.cet1),BigInt(cap.cet1Gross)-ded);
  same(BigInt(cap.tier1),BigInt(cap.cet1)+BigInt(cap.at1));
  same(BigInt(cap.total),BigInt(cap.tier1)+BigInt(cap.tier2));
  same(BigInt(r.totalRwaMinor),r.exposures.reduce((s:bigint,e:{rwaMinor:string})=>s+BigInt(e.rwaMinor),0n));
  same(r.eligibilityStatus,'not_assessed');same(r.regulatoryStatus,'rule_pack_supplied_not_reviewed');
  same(r.experimentStatus,'not_run');same(r.experimentScope,'unregistered_input_controls_supplement');
  for(const name of ['cet1','tier1','total']){
    const q=r.capitalRatios[name];
    if(q.status==='computed')same(BigInt(q.ratio.numerator)*BigInt(r.totalRwaMinor),BigInt(cap[name])*BigInt(q.ratio.denominator));
    else same(q.reason,'zero_rwa');
  }
  for(const [path,expected] of Object.entries(row.expected)){
    let value=r;for(const key of path.split('.'))value=value[key];same(value,expected);
  }
}
console.log(JSON.stringify({status:'passed',node:process.version,checks,cases:refs.cases.length,
  scope:'existing_shared_checker_and_BigInt_consumer_not_authorized_registry_admission',declaration:report.declarations[0]},null,2));
