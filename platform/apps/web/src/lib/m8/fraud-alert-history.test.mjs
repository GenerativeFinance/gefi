import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertHistories, historyHref, historySelection, historyTimeline, historyUncertainty } from './fraud-alert-history.ts';

const byId = id => alertHistories.histories.find(h => h.id === id);

test('selection is read from the URL and refuses unknown alerts and perspectives', () => {
  assert.deepEqual(historySelection(undefined, undefined), { kind: 'index', perspective: 'investigator' });
  assert.equal(historySelection('bridge-after', 'viewer').kind, 'history');
  assert.equal(historySelection('bridge-after', 'viewer').perspective, 'viewer');
  const unknown = historySelection('T_X', undefined);
  assert.equal(unknown.kind, 'unavailable');
  const forged = historySelection('bridge-after', 'admin');
  assert.equal(forged.kind, 'unavailable');
  assert.equal(forged.perspective, 'viewer', 'an unknown perspective falls back to the restricted one');
  assert.equal(historySelection(['bridge-after', 'late-label'], undefined).kind, 'unavailable');
  assert.equal(historyHref('late-label', 'viewer'), '/models/fraud-graph/alert-history?alert=late-label&as=viewer');
  assert.equal(historyHref(null, 'investigator'), '/models/fraud-graph/alert-history');
});

test('a bridge before the decision is used by it and fails separation', () => {
  const history = byId('bridge-before');
  const timeline = historyTimeline(history);
  assert.equal(timeline[0].title, 'Device bridge admitted before the decision');
  assert.equal(timeline[0].afterDecision, false);
  assert.match(timeline[1].evidence, /TRAIN_BRIDGE/);
  assert.equal(historyUncertainty(history).state, 'separation_failed');
});

test('a bridge at or after the decision stays out of it and leaves the history inconclusive', () => {
  for (const id of ['bridge-at-decision', 'bridge-after']) {
    const history = byId(id);
    const timeline = historyTimeline(history);
    const decision = timeline.find(entry => entry.title.startsWith('Alert decision'));
    assert.doesNotMatch(decision.evidence, /TRAIN_BRIDGE/, id);
    const bridge = timeline.find(entry => entry.title.startsWith('Device bridge'));
    assert.equal(bridge.afterDecision, true, id);
    assert.ok(timeline.find(entry => entry.title === 'Identity check at the later cutoff: connected to a training account').afterDecision);
    const uncertainty = historyUncertainty(history);
    assert.equal(uncertainty.state, 'inconclusive');
    assert.match(uncertainty.detail, /recorded decision stays as made/);
    // Entries are in time order; the decision comes before every later view.
    const times = timeline.map(entry => Date.parse(entry.at));
    assert.deepEqual([...times].sort((a, b) => a - b), times);
  }
});

test('a delayed adjudication is shown, not counted, and leaves the alert inconclusive', () => {
  const history = byId('late-label');
  const timeline = historyTimeline(history);
  assert.equal(timeline.at(-1).title, 'Delayed adjudication received: fraud');
  assert.match(timeline.at(-1).detail, /not counted/);
  assert.match(timeline[0].detail, /score is a default, not an observation/);
  assert.equal(historyUncertainty(history).state, 'inconclusive');
  assert.equal(history.decision.label, null);
});

test('missing later evidence never resolves to a finding', () => {
  const history = structuredClone(byId('bridge-after'));
  history.separationLater = null;
  assert.notEqual(historyUncertainty(history).state, 'separation_failed');
  assert.equal(historyTimeline(history).some(entry => entry.title.includes('later cutoff')), false);
});
