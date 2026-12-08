import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {readProjectScenario,projectScenarioPin as pin} from './project-scenario.ts';
const archive=JSON.parse(readFileSync(new URL('./project-scenario-archive.json',import.meta.url)));
test('public archive copies original records and downloaded bytes exactly',()=>{
 const bytes=readFileSync(new URL('../../../public'+pin.href,import.meta.url));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),pin.sha256);assert.equal(bytes.length,pin.bytes);
 for(const [key,p] of Object.entries(pin.records)){
  const original=readFileSync(new URL('../../../../../../'+p.source,import.meta.url),'utf8');
  assert.equal(archive.records[key],original);
 }
});
test('selected reference reopens its exact model, receipt, timing and covenant configuration',async()=>{
 const v=await readProjectScenario({scenario:'base'});
 assert.equal(v.trace.binding.producerVersion,'project-finance-1.0.0');
 assert.equal(v.trace.binding.receiptId,'schedule-receipt-base');
 assert.equal(v.trace.retained.construction.modeledOperationStart.date,'2027-01-01');
 assert.deepEqual(v.trace.retained.observationSchedule.dates.map(d=>d.date),['2028-01-01','2028-12-31']);
 assert.deepEqual(v.periods.map(p=>[p.phase,p.startDate,p.endExclusive]),[['construction','2026-01-01','2027-01-01'],['operation','2027-01-01','2028-01-01'],['operation','2028-01-01','2028-12-31']]);
 assert.equal(v.trace.retained.covenants.definitions.dscrMinimumPpm.value,1200000);
 assert.equal(v.trace.retained.covenants.approval,'not_established');
 assert.equal(v.execution.status,'unavailable');
 const q=Object.fromEntries(new URL(v.receiptHref,'https://reference.invalid').searchParams);
 assert.deepEqual((await readProjectScenario(q)).trace,v.trace);
});
test('changed operation timing cannot replace retained dates, receipt or definitions',async()=>{
 const a=await readProjectScenario({}),b=await readProjectScenario({change:'moved'});
 assert.deepEqual(b.trace.binding,a.trace.binding);assert.deepEqual(b.trace.retained,a.trace.retained);
 assert.equal(b.trace.comparison.projection.construction.modeledOperationStart.date,'2028-01-01');
 assert.notEqual(b.trace.comparison.configurationDigest,b.trace.binding.configurationDigest);
 assert.equal(b.trace.comparison.execution,'not_established_by_candidate_manifest');
 assert.deepEqual(b.trace.comparison.projection.observationSchedule.dates.map(d=>d.date),['2028-12-31']);
 assert.equal(b.trace.retained.debt.facilities[0].maturityDate,'2028-12-31');
 assert.equal(b.execution.status,'unavailable');
});
test('missing definition has no candidate financial receipt and cannot become covenant approval',async()=>{
 const v=await readProjectScenario({change:'missing'});
 assert.equal(v.trace.comparison.projection.covenants.status,'unavailable_missing_definition');
 assert.equal(v.trace.comparison.projection.covenants.definitions.dscrDefinition.value,null);
 assert.equal(v.trace.comparison.reviewStatus,'blocked_covenant_definition');
 assert.equal(v.candidateRejection.code,'INPUT_FIELDS');
 assert.notEqual(v.trace.retained.covenants.definitions.dscrDefinition.value,null);
});
for(const q of [{scenario:'other'},{scenario:['base','base']},{change:['moved','missing']},{change:'later'},{receipt:'different-attempt'},{manifest:'0'.repeat(64)}])
 test('rejects unavailable or ambiguous identity '+JSON.stringify(q),async()=>{await assert.rejects(readProjectScenario(q));});
test('changed source bytes are refused even when the financial values appear unchanged',async()=>{
 const a=structuredClone(archive);a.records.retained+=' ';
 await assert.rejects(readProjectScenario({},a),/reference bytes changed/);
});
