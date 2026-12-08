import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeLifecycle, lifecycleRows, lifecycleAt, lifecycleMoney } from './infrastructure-lifecycle.ts';
const bytes = readFileSync(new URL('../../../public/infrastructure-lifecycle-reference.json', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('./infrastructure-lifecycle-manifest.json', import.meta.url)));
const report = decodeLifecycle(bytes.toString());
const get = id => report.cases.find(x => x.id === id);
const mutate = fn => { const x = JSON.parse(bytes); fn(x); return JSON.stringify(x); };

test('public reference is exact build-bound bytes and original study identity', () => {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.assetSha256);
  assert.equal(report.originalStudy.sha256, manifest.originalStudySha256);
  assert.equal(report.modelSourceRevision, manifest.modelSourceRevision);
  const receipt = readFileSync(new URL('../../../../../services/quant-engine/tests/reference_studies/infrastructure-2026-12-04-observed.json', import.meta.url));
  assert.equal(createHash('sha256').update(receipt).digest('hex'), report.originalStudy.sha256);
  assert.deepEqual(get('reference').output, JSON.parse(receipt).cases.find(x => x.id === 'reference-capped-toll-handback').observed);
});
test('reference adds terminal handback only once and retains distinct maintenance', () => {
  assert.deepEqual(lifecycleRows(get('reference')).map(x => [x.maintenanceMinor,x.handbackMinor,x.composedMinor,x.includedMinor]), [['0','0','0','0'],['0','0','0','0'],['0','10','10','10']]);
  assert.deepEqual(lifecycleRows(get('major-maintenance')).map(x => [x.maintenanceMinor,x.handbackMinor]), [['0','0'],['30','0'],['0','10']]);
});
test('termination binds handback to actual effective end and excludes later source amount', () => {
  const x=get('early-termination'), rows=lifecycleRows(x);
  assert.equal(x.input.concessionEndExclusive,'2028-12-31');
  assert.equal(x.input.terminationDate,'2028-01-01');
  assert.deepEqual(rows.map(x=>x.recognition),['included_not_payment_confirmation','included_not_payment_confirmation','outside_effective_horizon']);
  assert.equal(rows[1].handbackMinor,'10'); assert.equal(rows[1].terminalEvent,'early_termination');
  assert.equal(rows[2].maintenanceMinor,'7');
  for(const key of ['handbackMinor','composedMinor','includedMinor'])assert.equal(rows[2][key],null);
});
test('scheduled timeline after default never becomes observed financial zero or payment',()=>{
  const x=get('default-before-handback'), rows=lifecycleRows(x);
  assert.equal(x.output.computationStatus,'blocked_default_terms_required');
  assert.equal(rows[2].recognition,'scheduled_only_after_financing_stop');
  assert.equal(rows[2].maintenanceMinor,'7');assert.equal(rows[2].handbackMinor,'10');assert.equal(rows[2].composedMinor,'17');assert.equal(rows[2].includedMinor,null);
  assert.equal(lifecycleRows(get('zero-final-use'))[2].handbackMinor,'10');
  assert.equal(get('zero-final-use').output.computationStatus,'blocked_terminal_debt');
});
test('period inspection treats exclusive end separately from preceding terminal cash',()=>{
  const x=get('reference');
  assert.equal(lifecycleAt(x,'2025-12-31'),'before_modeled_horizon');
  assert.equal(lifecycleAt(x,'2027-07-01'),'included_not_payment_confirmation');
  assert.equal(lifecycleAt(x,'2028-12-31'),'outside_effective_horizon');
  assert.equal(lifecycleAt(x,'2029-01-01'),'outside_effective_horizon');
  assert.equal(lifecycleRows(x)[2].terminalEvent,'concession_handback');
  assert.equal(lifecycleAt(get('early-termination'),'2028-01-01'),'outside_effective_horizon');
  assert.equal(lifecycleAt(get('default-before-handback'),'2028-06-01'),'scheduled_only_after_financing_stop');
  assert.throws(()=>lifecycleAt(x,'2027-02-29'));
});
test('mismatched model, units, prefix, dates and terminal amounts are unavailable',()=>{
  for(const fn of [
    x=>x.cases[0].output.modelVersion='infrastructure-2.0.0',
    x=>x.cases[0].output.currency='EUR',
    x=>x.cases[0].output.minorDigits=0,
    x=>x.cases[0].output.operatingTimeline[2].handbackCostMinor='0',
    x=>x.cases[0].output.operatingTimeline[1].terminationCompensationMinor='40',
    x=>x.cases[0].output.projectFinance.periods[0].endExclusive='2027-01-02',
    x=>x.cases[0].output.operatingTimeline.pop(),
    x=>x.cases[0].input.project.periods[1].startDate='2027-02-29',
    x=>x.cases[3].output.computationStatus='computed',
    x=>x.cases.push(x.cases[0]),
  ])assert.throws(()=>decodeLifecycle(mutate(fn)));
});
test('case-relative source pointers resolve to displayed values and switching has no mutation',()=>{
  const before=JSON.stringify(report);
  for(const item of [...report.cases].reverse()) for(const row of lifecycleRows(item)) {
    const value=row.inputPointer.split('/').slice(1).reduce((x,k)=>x[k],item);
    assert.equal(value,row.maintenanceMinor);
  }
  assert.equal(JSON.stringify(report),before);
  assert.equal(lifecycleMoney(null),'Unavailable · not an observed zero');
  assert.equal(lifecycleMoney('10'),'0.10 USD (10 minor)');
  assert.equal(lifecycleMoney('9223372036854775807'),'92233720368547758.07 USD (9223372036854775807 minor)');
});
