/** Existing shared declaration checker and credit input normalization identity consumer. */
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
const version='credit-oracle-missing-1.0.0';
const d=JSON.parse(readFileSync(join(quant,'declarations',version+'.json'),'utf8'));
const stage=mkdtempSync(join(tmpdir(),'s03-credit-missing-'));
let report;
try{
  for(const suffix of ['.json','-example.json'])copyFileSync(join(quant,'declarations',version+suffix),join(stage,version+suffix));
  const old=join(quant,'gefi_quant/credit_oracle.py');
  report=checkModelDeclarations({root,producerRoot:quant,declarations:stage,
    protocols:{'GF-M06':{modelDefinitionId:d.modelDefinitionId}},
    admitted:[{experimentId:'GF-M06',modelDefinitionId:d.modelDefinitionId,modelVersionId:'credit-oracle-1_0_0',
      module:'gefi_quant.credit_oracle',version:'credit-oracle-1.0.0',engineSha256:createHash('sha256').update(readFileSync(old)).digest('hex')}],
    closure:(paths:string[])=>JSON.parse(execFileSync(process.env.S03_PYTHON??'python3',
      [join(root,'ci/import_closure.py'),quant,...paths],{encoding:'utf8'}))});
  assert.equal(report.declarations[0].relation,'separate_producer');assert.equal(report.declarations[0].closure?.complete,true);
}finally{rmSync(stage,{recursive:true,force:true});}
const refs=JSON.parse(readFileSync(new URL('references.json',import.meta.url),'utf8'));
let checks=0;
function same(a:unknown,b:unknown){assert.deepEqual(a,b);checks++;}
const digest=(v:unknown)=>createHash('sha256').update(canonical(v)).digest('hex');
for(const row of refs.cases){
  const c=row.input,r=row.observed;
  same(r.configurationSha256,digest(c));
  const normalized=structuredClone(c),removed=[];
  for(const f of c.scorecard.features){
    if(!f.required && Object.hasOwn(c.applicant.features,f.name) && c.applicant.features[f.name]===null){
      delete normalized.applicant.features[f.name];removed.push(f.name);
    }
  }
  same(r.normalization.computationInputSha256,digest(normalized));same(r.normalization.optionalNullToAbsent,removed.sort());
  for(const [key,value] of Object.entries(row.expected))same(r[key],value);
  same(r.modelVersion,version);same(r.upstreamModelVersion,'credit-oracle-1.0.0');
  same(r.experimentStatus,'not_run');same(r.experimentScope,'unregistered_missingness_controls_supplement');
  same(r.recommendationStatus,'reviewer_decision_required');same(BigInt(r.expectedLossMinor).toString(),r.expectedLossMinor);
}
console.log(JSON.stringify({status:'passed',node:process.version,checks,cases:refs.cases.length,
  scope:'shared_checker_and_credit_identity_consumer_not_registry_admission',declaration:report.declarations[0]},null,2));
