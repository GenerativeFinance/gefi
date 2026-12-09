import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildCalendarContracts, CALENDAR_SOURCES } from '../../../scripts/build-calendar-contracts.mjs';
import { readCalendarArchive, reviewCalendarContract, calendarContractView, lastCalendarExit, calendarExact, calendarSource } from './calendar-contracts.ts';

const root = new URL('../../../../../', import.meta.url);
const raw = JSON.parse(readFileSync(new URL('./calendar-contracts-evidence.json', import.meta.url)));
const read = await readCalendarArchive(raw);
assert.equal(read.state, 'available');
const a = read.archive;
const r = a.records.find(v => v.id === 'held-contract-sizes');
const control = id => a.controls.cases.find(c => c.id === id);
const view = id => { const c = control(id); return reviewCalendarContract(r, c.asOfDate, c.proposedRollDate, c); };
const clone = v => JSON.parse(JSON.stringify(v));
const input = path => readFileSync(new URL('../' + path, root));

test('extract reproduces pinned raw sources without executing the producer or replay', () => {
  assert.deepEqual(buildCalendarContracts(), raw);
  for (const [kind, s] of Object.entries(CALENDAR_SOURCES)) {
    assert.equal(createHash('sha256').update(input(s.path)).digest('hex'), s.sha256);
    assert.equal(calendarSource(a, kind), `https://github.com/GenerativeFinance/gefi/blob/${s.revision}/${s.path}`);
  }
  assert.throws(() => buildCalendarContracts(() => Buffer.from('{}')), /calendar_source_mismatch:example/);
  assert.throws(() => buildCalendarContracts(() => { throw new Error('missing'); }), /missing/);
});

test('archive round-trip preserves nine records and distinct missing, excluded and blocked outcomes', async () => {
  assert.deepEqual((await readCalendarArchive(clone(raw))).archive, a);
  assert.equal(a.records.length, 9);
  assert.equal(a.records.filter(v => v.retainedStatus === 'completed').length, 5);
  assert.equal(a.records.find(v => v.id === 'held-delivery-breach').retainedStatus, 'excluded_contract');
  assert.equal(a.study.empiricalStatus, 'not_run'); assert.equal(a.study.admission, 'not_admitted');
});

test('missing, altered source, incorrect version and changed financial bytes refuse admission to this reader', async () => {
  for (const mutate of [v => delete v.payload.sources.report, v => v.payload.sources.report.sha256 = '0'.repeat(64),
    v => v.payload.producerVersion = 'futures-calendar-marks-2.0.0', v => v.payload.records[0].completedNetMajor.numerator = '0',
    v => v.payloadSha256 = '0'.repeat(64), v => delete v.payload.controls.binding]) {
    const copy = clone(raw); mutate(copy); assert.equal((await readCalendarArchive(copy)).state, 'unavailable');
  }
  assert.equal((await readCalendarArchive(null)).state, 'unavailable');
});

test('native delivery dates never imply settlement, last exchange session or physical restrictions', () => {
  for (const record of a.records) for (const c of record.contracts) {
    assert.equal(c.settlementType, null); assert.equal(c.lastEligibleExitSession, null); assert.equal(c.deliveryRestriction, null);
  }
  const v = reviewCalendarContract(r, '2027-03-06', '2027-03-06');
  assert.equal(v.freshness, 'unavailable_not_supplied'); assert.equal(v.windowStatus, 'unavailable_not_supplied');
  assert.equal(v.contracts[0].supplementalTerms, null);
  assert.equal(v.authority, 'unavailable_no_verified_approval'); assert.equal(v.execution, 'unavailable_retained_research_only');
});

test('exclusive cutoff yields a calendar bound, including weekend and leap date, never a session lookup', () => {
  assert.equal(lastCalendarExit('2026-12-20'), '2026-12-19'); // Saturday is deliberately not changed to Friday.
  assert.equal(lastCalendarExit('2028-03-01'), '2028-02-29');
  assert.equal(lastCalendarExit('2027-01-01'), '2026-12-31');
  assert.throws(() => lastCalendarExit('2027-02-29'));
});

test('all precommitted controls match their independent expected date and freshness classifications', () => {
  for (const c of a.controls.cases) {
    const v = view(c.id); assert.equal(v.state, 'available', c.id);
    assert.equal(v.freshness, c.expected.freshness, c.id);
    assert.equal(v.windowStatus, c.expected.window, c.id);
    assert.equal(v.dateChecks, c.expected.dateChecks, c.id);
    assert.equal(v.authority, 'unavailable_no_verified_approval');
    assert.deepEqual(v.record, r); // Review never rewrites dates, versions, ledgers or P&L.
  }
});

test('aged instrument metadata is historical while a new revision recovers without changing v1', () => {
  const before = clone(control('aged-record')); const aged = view('aged-record'); const fresh = view('refreshed-record');
  assert.equal(aged.freshness, 'stale'); assert.equal(aged.contracts[0].termsState, 'historical_stale');
  assert.equal(aged.instrumentRecord.revision, 'v1'); assert.equal(aged.reviewState, 'blocked_reporting_checks');
  assert.equal(fresh.freshness, 'current'); assert.equal(fresh.instrumentRecord.revision, 'v2');
  assert.deepEqual(control('aged-record'), before); assert.deepEqual(fresh.record, aged.record);
  assert.equal(view('current-inside').freshness, 'current'); // validThrough is inclusive.
});

test('declared roll bounds are inclusive and an outside date cannot promote the original retained outcome', () => {
  assert.equal(view('current-inside').windowStatus, 'inside_declared_window');
  assert.equal(view('window-start-inclusive').windowStatus, 'inside_declared_window');
  for (const id of ['outside-window', 'before-window']) {
    const v = view(id); assert.equal(v.windowStatus, 'outside_declared_window'); assert.equal(v.reviewState, 'blocked_reporting_checks');
    assert.equal(v.record.plannedRollDate, '2027-03-06'); assert.equal(calendarExact(v.record.completedNetMajor), '1876');
    assert.equal(v.record.retainedStatus, 'completed');
  }
});

test('native cutoff equality is blocked and last supplied session is separately bounded', () => {
  const v = view('exclusive-cutoff'); assert.equal(v.dateChecks, 'at_or_after_native_cutoff');
  const near = v.contracts.find(c => c.contractId === 'NEAR');
  assert.equal(near.exitBeforeDate, '2027-03-15'); assert.equal(near.lastAllowedCalendarExit, '2027-03-14');
  assert.equal(near.supplementalTerms.lastEligibleExitSession, '2027-03-12');
  assert.equal(near.proposedDateCheck, 'blocked_exclusive_cutoff');
  const afterSession = reviewCalendarContract(r, '2027-03-06', '2027-03-13', control('current-inside'));
  assert.equal(afterSession.dateChecks, 'within_native_cutoffs'); assert.equal(afterSession.contracts[0].lastSessionCheck, 'after_declared_last_session');
  assert.equal(afterSession.reviewState, 'blocked_reporting_checks');
});

test('cash and physical terms exist only as labeled supplemental controls; null is not zero or cash', () => {
  const v = view('current-inside'); const near = v.contracts.find(c => c.contractId === 'NEAR');
  assert.equal(near.settlementType, null); assert.equal(near.supplementalTerms.settlementType, 'physical');
  assert.equal(v.contracts.find(c => c.contractId === 'FAR').supplementalTerms.settlementType, 'cash');
  assert.equal(near.termsState, 'synthetic_control_only');
  const unknown = view('unknown-terms').contracts.find(c => c.contractId === 'NEAR');
  assert.equal(unknown.supplementalTerms.settlementType, null); assert.equal(unknown.lastSessionCheck, 'unavailable');
});

test('future publication hides metadata identity, settlement terms and unpublished window', () => {
  const v = view('unpublished-instrument'); assert.equal(v.freshness, 'not_public_as_of');
  assert.equal(v.instrumentRecord, null); assert.ok(v.contracts.every(c => c.supplementalTerms === null));
  const c = clone(control('current-inside')); c.rollWindow.publishedOn = '2027-03-08';
  const w = reviewCalendarContract(r, '2027-03-06', '2027-03-06', c);
  assert.equal(w.declaredWindow, null); assert.equal(w.windowStatus, 'unavailable_not_supplied');
});

test('wrong episode, duplicated identities, contradictory dates, unsupported approval and invalid ISO dates refuse', () => {
  for (const mutate of [c => c.episodeId = 'dev-smooth', c => c.instrumentRecord.contracts[1].contractId = 'NEAR',
    c => c.instrumentRecord.contracts.pop(), c => c.instrumentRecord.observedOn = '2027-03-09',
    c => c.rollWindow.startDate = '2027-03-09', c => c.rollWindow.authority = 'approved',
    c => c.instrumentRecord.contracts[0].lastEligibleExitSession = '2027-03-15']) {
    const c = clone(control('current-inside')); mutate(c); assert.equal(reviewCalendarContract(r, '2027-03-06', '2027-03-06', c).state, 'unavailable');
  }
  assert.equal(reviewCalendarContract(r, '2027-02-29', '2027-03-06').state, 'unavailable');
  assert.equal(reviewCalendarContract(r, '2027-03-06', 'bad').state, 'unavailable');
  assert.equal(calendarContractView(a, 'absent', '2027-03-06', '2027-03-06').state, 'unavailable');
  assert.equal(calendarContractView(a, r.id, '2027-03-06', '2027-03-06', 'absent').state, 'unavailable');
});

test('signed marks, unavailable logarithms and the seasonal loss survive serialization and date review', () => {
  const v = calendarContractView(a, 'signed-marks-example', '2026-12-09', '2026-12-20');
  assert.equal(calendarExact(v.record.completedGrossMajor), '-6630'); assert.equal(calendarExact(v.record.completedCostsMajor), '88');
  assert.equal(calendarExact(v.record.completedNetMajor), '-6718');
  for (const curve of [v.record.ledgerViews[0].entryCurve, v.record.ledgerViews[0].exitCurve]) {
    assert.equal(curve.logCarry.status, 'unavailable'); assert.equal(curve.logCarry.value, null); assert.equal(curve.logCarry.reason, 'NONPOSITIVE_FUTURES_PRICE');
  }
  assert.equal(calendarExact(a.records.find(v => v.id === 'held-seasonal-reversal').completedNetMajor), '-3108');
  const signed = a.records.find(v => v.id === 'held-signed-zero-marks');
  assert.equal(calendarExact(signed.completedNetMajor), '1892');
  assert.ok(signed.ledgerViews.some(l => l.entryCurve.logCarry.status === 'unavailable' || l.exitCurve.logCarry.status === 'unavailable'));
});

test('blocked-roll residual exposure and known costs never become a completed zero P&L', () => {
  const v = calendarContractView(a, 'held-roll-thin', '2027-11-06', '2027-11-06');
  assert.equal(v.record.retainedStatus, 'blocked_roll_liquidity'); assert.equal(v.record.completedNetMajor, null);
  assert.deepEqual(v.record.openContracts, { NEAR: -1, FAR: 1 }); assert.equal(calendarExact(v.record.knownCostsThroughBlockMajor), '38');
  assert.equal(v.record.ledgerViews.length, 1); assert.equal(v.dateChecks, 'within_native_cutoffs');
  assert.equal(v.execution, 'unavailable_retained_research_only');
});

test('descriptive study results and original receipts stay unchanged; exact large rationals avoid Number conversion', () => {
  const report = JSON.parse(input(CALENDAR_SOURCES.report.path));
  assert.deepEqual(a.study.descriptive, report.evaluation.descriptive);
  for (const o of report.evaluation.observations) {
    const v = a.records.find(v => v.id === o.id); assert.equal(v.retainedStatus, o.status);
    assert.deepEqual(v.completedNetMajor, o.strategy?.summary?.netMajor ?? null);
  }
  assert.equal(calendarExact({ numerator: '900719925474099312345', denominator: '100' }), '900719925474099312345/100');
});

test('projection does not mutate source records or controls and malformed native added metadata is rejected', () => {
  const before = clone(r); const c = clone(control('current-inside')); const cBefore = clone(c);
  const v = reviewCalendarContract(r, '2027-03-06', '2027-03-06', c);
  assert.deepEqual(r, before); assert.deepEqual(c, cBefore); assert.ok(Object.isFrozen(v.record));
  assert.throws(() => { v.record.contracts[0].multiplier = '1'; }, TypeError);
  const bad = clone(r); bad.contracts[0].settlementType = 'physical';
  assert.equal(reviewCalendarContract(bad, '2027-03-06', '2027-03-06').state, 'unavailable');
});
