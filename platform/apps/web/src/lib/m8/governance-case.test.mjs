import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caseTransition as step, initialCase, caseSummary, ACCESS_FAILURES } from './governance-case.ts';

test('missing permission to independently authorized research; policy change retains original decision', () => {
  const original = initialCase();
  const before = structuredClone(original);
  assert.equal(step(original, 'approve', 'author'), original);
  let state = step(original, 'supply', 'author');
  assert.equal(state.phase, 'evidence_ready');
  assert.equal(step(state, 'approve', 'author'), state);
  state = step(state, 'approve', 'reviewer');
  assert.equal(state.phase, 'approved');
  assert.equal(step(state, 'authorize', 'reviewer'), state);
  state = step(state, 'authorize', 'authority');
  assert.equal(caseSummary(state).title, 'Authorized, awaiting execution');
  const decision = state.history.find(e => e.kind === 'Independent decision recorded');
  state = step(state, 'change_policy', 'reviewer');
  assert.equal(state.phase, 'stale');
  assert.ok(state.history.includes(decision));
  assert.equal(decision.policy, 2);
  assert.equal(state.policy, 3);
  assert.equal(step(state, 'approve', 'reviewer'), state);
  state = step(state, 'reassess', 'author');
  state = step(state, 'approve', 'reviewer');
  assert.equal(state.history.filter(e => e.kind === 'Independent decision recorded').length, 2);
  assert.deepEqual(original, before);
});

test('access loss clears case data and disallows every private transition; restoration starts fresh', () => {
  let state = step(initialCase(), 'supply', 'author');
  state = step(state, 'lose_access', 'reviewer');
  assert.equal(state.access, false);
  assert.deepEqual(state.history, []);
  for (const action of ['supply', 'approve', 'authorize', 'change_policy', 'reassess']) assert.equal(step(state, action, 'authority'), state);
  assert.deepEqual(step(state, 'restore', 'reviewer'), initialCase());
});

test('profile, organization, assignment and service failures keep distinct recovery owners and clear case contents', () => {
  const populated = step(step(initialCase(), 'supply', 'author'), 'approve', 'reviewer');
  for (const failure of Object.keys(ACCESS_FAILURES)) {
    const denied = step(populated, failure, 'reviewer');
    assert.equal(denied.access, false); assert.equal(denied.accessReason, failure);
    assert.deepEqual(denied.history, []);
    assert.deepEqual(step(denied, 'restore', 'reviewer'), initialCase());
  }
  assert.equal(populated.history.length, 3);
});
