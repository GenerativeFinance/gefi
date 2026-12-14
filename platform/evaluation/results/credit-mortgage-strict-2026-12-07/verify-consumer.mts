/** Actual current shared Criterion/Metric/evaluate, never an admission receipt. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Criterion,Metric,evaluate,type ExperimentPlan} from '../../../packages/schemas/src/domain/evidence.ts';
import {digest} from '../../../packages/schemas/src/domain/common.ts';
const r=JSON.parse(readFileSync(new URL('readback.json',import.meta.url),'utf8'));
let checks=0;
function same(a:unknown,b:unknown){assert.deepEqual(a,b);checks++;}
async function check(projection:any,expected:string){
  const criteria=projection.criteria.map((c:unknown)=>Criterion.parse(c));checks+=criteria.length;
  const metrics=projection.metrics.map((m:unknown)=>Metric.parse(m));checks+=metrics.length;
  const status=evaluate({criteria} as ExperimentPlan,metrics);same(status,expected);
  return {status,criteriaDigest:await digest('criteria',criteria),criteria:criteria.length,metrics:metrics.length};
}
const studies=[];
for(const study of r.studies){
  const attempts=[];
  for(const a of study.attempts){
    const raw=readFileSync(new URL('../../../'+a.sourceReportPath,import.meta.url));
    same(createHash('sha256').update(raw).digest('hex'),a.sourceReportSha256);
    same(a.recordedExecutionStartedAt,null);
    const report=JSON.parse(raw.toString('utf8'));same(report.decision.status,a.registeredStatus);
    const result=await check(a.projection,a.expectedSharedStatus);
    attempts.push({attemptId:a.attemptId,registeredStatus:a.registeredStatus,sourceReportSha256:a.sourceReportSha256,
      originalRecordedStart:null,legacyContractSha256:a.legacyContractSha256,...result});
  }
  studies.push({experimentId:study.experimentId,attempts});
}
const boundaries=[];
for(const b of r.boundaryCases)boundaries.push({id:b.id,...await check(b.projection,b.expectedSharedStatus)});
const boundary=r.boundaryCases[1].projection;
same(evaluate({criteria:boundary.criteria.map((c:any)=>({...c,operator:'lte'}))} as ExperimentPlan,boundary.metrics),'passed');
same((await check(boundary,'inconclusive')).status,'inconclusive');
same(r.newModelExecution,'not_run');same(r.durableAdmission,'not_executed');
console.log(JSON.stringify({status:'passed',node:process.version,checks,scope:'current_shared_schema_evaluation_of_retained_readback_not_admission',
  projectionVersion:r.projectionVersion,studies,boundaries,
  sharedSources:['../../../packages/schemas/src/domain/evidence.ts','../../../ci/gfm-research-admission.mts'].map(p=>({
    path:fileURLToPath(new URL(p,import.meta.url)).split('/platform/')[1],sha256:createHash('sha256').update(readFileSync(new URL(p,import.meta.url))).digest('hex')}))},null,2));
