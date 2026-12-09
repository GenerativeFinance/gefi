import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReply, pending, readRetainedReply, recovery, routeUsableAt, selectionStatus, startJourney, unreadable } from './payment-quote-recovery.ts';

test('the retained start is an expired selection that is never usable or executable', () => {
  const journey = startJourney();
  const status = selectionStatus(journey.current);
  assert.deepEqual(status, { usable: false, executable: false, label: 'Expired quote · not usable' });
  assert.equal(recovery.selection.rejectedRoutes[0].hops[0].expiresAt, recovery.selection.decisionAt);
  assert.equal(recovery.dataKind, 'synthetic');
});

test('a fresh reply replaces the selection and keeps the expired one unchanged as replaced', async () => {
  const start = startJourney();
  const before = structuredClone(start.current);
  for (const [id, route, landed] of [['fresh-quote', 'D', '7912'], ['fallback-route', 'H1>H2', '7960']]) {
    const next = applyReply(pending(start), await readRetainedReply(id));
    assert.equal(next.phase, 'selected');
    assert.equal(next.current.decision.recommendedRoute.routeId, route);
    assert.equal(next.current.decision.recommendedRoute.landedAmountMinor, landed);
    assert.deepEqual(selectionStatus(next.current), { usable: true, executable: false, label: 'Fresh at its retained decision time · recommendation only' });
    assert.deepEqual(next.replaced, [before]);
    assert.equal(selectionStatus(next.replaced[0]).usable, false);
    assert.deepEqual(selectionStatus(next.current, true), { usable: false, executable: false, label: 'Replaced · not the current selection' });
  }
  assert.deepEqual(start.current, before);
});

test('refused replies leave the current selection and history in place', async () => {
  let journey = applyReply(startJourney(), await readRetainedReply('fallback-route'));
  const selected = journey.current;
  for (const [id, code] of [['refused-direction', 'QUOTE_CURRENCY_MISMATCH'], ['refused-tier-table', 'INPUT_FIELDS']]) {
    journey = applyReply(pending(journey), await readRetainedReply(id));
    assert.equal(journey.phase, 'refused');
    assert.match(journey.message, new RegExp(code));
    assert.equal(journey.current, selected);
    assert.equal(journey.replaced.length, 1);
  }
});

test('a reply without a usable route does not replace the selection', async () => {
  const fresh = await readRetainedReply('fresh-quote');
  const expired = structuredClone(fresh);
  expired.recommendedRoute.hops[0].expiresAt = expired.decisionAt;
  const journey = applyReply(startJourney(), expired);
  assert.equal(journey.phase, 'no_route');
  assert.equal(journey.current.origin, 'retained');
  assert.equal(routeUsableAt(null, fresh.decisionAt), false);
  const late = structuredClone(fresh);
  late.decisionAt = '2026-03-02T09:00:01Z';
  assert.equal(applyReply(startJourney(), late).phase, 'no_route', 'a quote is not usable at or after its expiry');
});

test('unknown replies are refused before they can be shown', async () => {
  await assert.rejects(readRetainedReply('live-provider'), /not one of the retained cases/);
  const journey = unreadable(pending(startJourney()), new Error('x'));
  assert.equal(journey.phase, 'unreadable');
  assert.equal(journey.current.origin, 'retained');
});
