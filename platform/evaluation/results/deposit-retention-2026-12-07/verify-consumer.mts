/** Existing shared declaration checker and exact rational risk-table consumer. */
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
const version='deposit-retention-grouped-1.0.0';
const d=JSON.parse(readFileSync(join(quant,'declarations',version+'.json'),'utf8'));
const stage=mkdtempSync(join(tmpdir(),'s03-deposit-retention-'));
let report;
try{
  for(const suffix of ['.json','-example.json'])copyFileSync(join(quant,'declarations',version+suffix),join(stage,version+suffix));
  const old=join(quant,'gefi_quant/deposit_behavior.py');
  report=checkModelDeclarations({root,producerRoot:quant,declarations:stage,
    protocols:{'GF-M83':{modelDefinitionId:d.modelDefinitionId}},
    admitted:[{experimentId:'GF-M83',modelDefinitionId:d.modelDefinitionId,modelVersionId:'deposit-behavior-1_0_0',
      module:'gefi_quant.deposit_behavior',version:'deposit-behavior-1.0.0',engineSha256:createHash('sha256').update(readFileSync(old)).digest('hex')}],
    closure:(paths:string[])=>JSON.parse(execFileSync(process.env.S03_PYTHON??'python3',
      [join(root,'ci/import_closure.py'),quant,...paths],{encoding:'utf8'}))});
  assert.equal(report.declarations[0].relation,'separate_producer');assert.equal(report.declarations[0].closure?.complete,true);
}finally{rmSync(stage,{recursive:true,force:true});}
const refs=JSON.parse(readFileSync(new URL('references.json',import.meta.url),'utf8'));
let checks=0;
function same(a:unknown,b:unknown){assert.deepEqual(a,b);checks++;}
function ratio(q:{numerator:string,denominator:string}){same(typeof q.numerator,'string');same(typeof q.denominator,'string');assert(BigInt(q.denominator)>0n);checks++;}
for(const row of refs.cases){
  const c=row.input,r=row.observed;
  same(r.configurationSha256,createHash('sha256').update(canonical(c)).digest('hex'));
  same(r.experimentStatus,'not_run');same(r.forecastAccuracy,'not_evaluated_no_holdout');
  same(r.target,'account_count_retention_not_balance_runoff');
  for(const segment of r.segments){
    let remaining=segment.accounts.inCohort;
    for(const t of segment.removalTable){
      same(t.atRisk,remaining);same(t.totalRemovals,t.customerClosures+t.internalMigrations+t.administrativeCensors);
      remaining-=t.totalRemovals;same(t.remainingAfterDay,remaining);
    }
    same(remaining,0);
    for(const name of ['customerRetention','migrationAsExitSensitivity']){
      const curve=segment[name];
      for(const row of [...curve.steps,...curve.atHorizons]){
        ratio(row.survival);
        if(row.variance!==null){
          ratio(row.variance);ratio(row.greenwoodSum);
          const s=row.survival,g=row.greenwoodSum,v=row.variance;
          same(BigInt(v.numerator)*BigInt(s.denominator)**2n*BigInt(g.denominator),
            BigInt(v.denominator)*BigInt(s.numerator)**2n*BigInt(g.numerator));
        }else same(row.uncertaintyStatus,'unavailable_all_at_risk_events');
      }
    }
  }
}
console.log(JSON.stringify({status:'passed',node:process.version,checks,cases:refs.cases.length,
  scope:'shared_checker_and_exact_rational_consumer_not_authorized_registry_admission',declaration:report.declarations[0]},null,2));
