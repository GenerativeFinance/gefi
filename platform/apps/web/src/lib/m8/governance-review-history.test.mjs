import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { canonical } from '@gefi/schemas/domain/common';
import { approvalsNotCounted, readReviewRecord, reviewNextActor, reviewerStanding } from './governance-review.ts';
import { effectiveDecision, reviewHistory, scopeChanges, withdrawnReleases } from './governance-review-history.ts';

const hash = v => createHash('sha256').update(v).digest('hex');
/** An approved review whose research promotion was executed (synthetic identities only). */
function executed() {
  const scope = { modelId: randomUUID(), artifactId: randomUUID(), intendedUse: 'Synthetic research', modelVersion: 1, artifactModelVersion: 1, artifactDigest: hash('artifact'), observation: { supported: true, evidenceIdentity: hash('evidence'), manifestDigest: hash('manifest'), datasetDigests: [hash('dataset')], policyDigest: hash('policy'), proof: { status: 'passed', artifactDigest: hash('proof') }, evaluation: { status: 'passed', artifactDigest: hash('eval') }, monitoringPolicyDigest: hash('monitor'), allowedEnvironments: ['research', 'paper'] } };
  const review = { id: randomUUID(), organizationId: randomUUID(), modelId: scope.modelId, artifactId: scope.artifactId, scopeHash: hash(canonical(scope)), scope, requestedBy: randomUUID(), reviewerIds: [randomUUID()], reason: 'Synthetic release', createdAt: '2026-12-09T10:00:00.000Z' };
  const at = minute => `2026-12-09T10:0${minute}:00.000Z`;
  const base = { reviewId: review.id, organizationId: review.organizationId };
  const events = [
    { ...base, id: randomUUID(), actorId: review.requestedBy, kind: 'review.requested', reason: 'Synthetic release', payload: {}, createdAt: at(0) },
    { ...base, id: randomUUID(), actorId: review.reviewerIds[0], kind: 'decision.recorded', reason: 'Independent check', payload: { decision: 'approve', scopeHash: review.scopeHash }, createdAt: at(1) },
    { ...base, id: randomUUID(), actorId: randomUUID(), kind: 'release.dispatched', reason: 'Dispatch research', payload: {}, createdAt: at(3) },
  ];
  const release = { ...base, id: randomUUID(), action: 'promote', environment: 'research', status: 'authorized', reason: 'Research only', artifactDigest: scope.artifactDigest, monitoringPolicyDigest: scope.observation.monitoringPolicyDigest, targetId: null, authorizedBy: events[2].actorId, createdAt: at(2), currentlyEffective: true, executionState: 'completed' };
  return { review, effectiveStatus: 'approved', observation: structuredClone(scope.observation), events, openFindings: [], releases: [release] };
}
const read = packet => readReviewRecord(packet, packet.review.id);
/** The same review after drift: the service reports stale and the executed promotion as not effective. */
function drifted(change) {
  const packet = executed();
  packet.effectiveStatus = 'stale';
  packet.releases[0].currentlyEffective = false;
  change(packet.observation);
  return packet;
}

test('an executed approval reads as effective with its release, and nothing is withdrawn', async () => {
  const record = await read(executed());
  assert.equal(effectiveDecision(record).state, 'effective');
  assert.match(effectiveDecision(record).detail, /Currently effective release: promote to research/);
  assert.deepEqual(withdrawnReleases(record), []);
  assert.deepEqual(scopeChanges(record), []);
});

test('each drift kind withdraws the executed promotion and names what changed', async () => {
  const cases = {
    policy: [o => { o.policyDigest = hash('policy-v2'); }, /Policy changed/],
    dataset: [o => { o.datasetDigests = [hash('dataset-v2')]; }, /Dataset evidence changed: 1 submitted digest\(s\), 1 current/],
    evidence: [o => { o.evaluation.artifactDigest = hash('eval-v2'); }, /Evaluation evidence changed: submitted passed, now passed with a different artifact/],
    model: [() => {}, /model or artifact revision changed/],
  };
  for (const [kind, [change, label]] of Object.entries(cases)) {
    const packet = drifted(change);
    const before = structuredClone(packet);
    const record = await read(packet);
    const decision = effectiveDecision(record);
    assert.equal(decision.state, 'withdrawn', kind);
    assert.equal(decision.heading, 'Withdrawn · no decision is currently effective');
    assert.match(decision.detail, /promote to research was authorized and executed/);
    assert.match(decision.detail, /recorded approval applies to the submitted revision only/);
    assert.deepEqual(withdrawnReleases(record).map(r => r.id), [packet.releases[0].id]);
    const changes = scopeChanges(record);
    assert.equal(changes.length, 1, kind);
    assert.match(changes[0].label, label);
    // Reading never alters the returned history or the submitted scope.
    assert.deepEqual(packet, before);
    assert.equal(record.decisions[0].decision, 'approve');
  }
});

test('a missing manifest or failed proof after execution is itemized and withdraws too', async () => {
  const packet = executed();
  packet.effectiveStatus = 'blocked'; packet.releases[0].currentlyEffective = false;
  packet.observation.manifestDigest = null;
  packet.observation.proof = { status: 'failed', artifactDigest: null };
  const record = await read(packet);
  assert.equal(effectiveDecision(record).state, 'withdrawn');
  assert.match(effectiveDecision(record).detail, /Restore the evidence/);
  assert.deepEqual(scopeChanges(record).map(c => c.kind), ['manifest', 'proof']);
  assert.match(scopeChanges(record)[1].label, /submitted passed, now failed · no digest/);
});

test('without current evidence the change is not guessed', async () => {
  const packet = drifted(() => {});
  delete packet.observation;
  const record = await read(packet);
  assert.equal(scopeChanges(record), null);
  assert.equal(effectiveDecision(record).state, 'withdrawn');
});

test('a stale review that was never executed has no withdrawn release and no effective decision', async () => {
  const packet = drifted(o => { o.policyDigest = hash('policy-v2'); });
  packet.releases[0].executionState = 'not_executed';
  const record = await read(packet);
  assert.deepEqual(withdrawnReleases(record), []);
  assert.equal(effectiveDecision(record).heading, 'No decision is currently effective');
  assert.match(effectiveDecision(record).detail, /cannot be renewed on this review/);
});

test('history keeps every recorded entry in recorded order, including refused attempts after drift', async () => {
  const packet = drifted(o => { o.policyDigest = hash('policy-v2'); });
  const second = randomUUID();
  packet.review.reviewerIds.push(second);
  packet.review.scopeHash = hash(canonical(packet.review.scope));
  packet.events[1].payload.scopeHash = packet.review.scopeHash;
  const base = { reviewId: packet.review.id, organizationId: packet.review.organizationId };
  packet.events.push({ ...base, id: randomUUID(), actorId: second, kind: 'decision.blocked', reason: 'Approve after drift', payload: { cause: 'stale' }, createdAt: '2026-12-09T10:05:00.000Z' });
  packet.releases.push({ ...packet.releases[0], id: randomUUID(), status: 'blocked', reason: 'release_gate:stale:research:target_valid', executionState: 'not_executed', createdAt: '2026-12-09T10:05:00.000Z' });
  const record = await read(packet);
  const history = reviewHistory(record);
  assert.deepEqual(history.map(e => e.label), [
    'Review requested', 'Approval recorded', 'Release authorized · promote to research', 'Release dispatched',
    'Decision refused by the review service', 'Release request blocked · promote to research',
  ]);
  assert.match(history[4].detail, /refused because the review was stale; nothing was approved/);
  assert.equal(new Set(history.map(e => e.id)).size, packet.events.length + packet.releases.length);
  assert.deepEqual(history.filter(e => e.source === 'release').map(e => e.id), packet.releases.map(r => r.id));
  // The refused approval is not a decision and the blocked request is not withdrawn.
  assert.equal(record.decisions.length, 1);
  assert.deepEqual(withdrawnReleases(record).map(r => r.id), [packet.releases[0].id]);
});

test('a rejection and an undecided restart are not presented as effective approvals', async () => {
  const packet = executed();
  packet.events[1].payload.decision = 'reject';
  packet.effectiveStatus = 'rejected';
  packet.releases = [];
  assert.equal(effectiveDecision(await read(packet)).state, 'rejected');
  assert.equal(reviewHistory(await read(packet))[1].label, 'Rejection recorded');
  const restart = executed();
  restart.effectiveStatus = 'pending'; restart.events = restart.events.slice(0, 1); restart.releases = [];
  assert.deepEqual(effectiveDecision(await read(restart)), { state: 'none', heading: 'No decision yet', detail: 'No approval is in effect until every assigned reviewer records one and no blocking finding is open.' });
});

test('a logged release event is named by its authorization and not shown twice', async () => {
  const packet = executed();
  const release = packet.releases[0];
  const base = { reviewId: packet.review.id, organizationId: packet.review.organizationId };
  packet.events.splice(2, 0, { ...base, id: randomUUID(), actorId: release.authorizedBy, kind: 'release.authorized', reason: release.reason, payload: { authorizationId: release.id }, createdAt: release.createdAt });
  packet.events.push({ ...base, id: randomUUID(), actorId: release.authorizedBy, kind: 'release.completed', reason: 'deployed', payload: { authorizationId: release.id }, createdAt: '2026-12-09T10:04:00.000Z' });
  const history = reviewHistory(await read(packet));
  assert.deepEqual(history.map(e => e.label), ['Review requested', 'Approval recorded', 'Release authorized · promote to research', 'Release dispatched', 'Execution outcome · completed']);
  assert.ok(history.every(e => e.source === 'event'));
  assert.equal(history.length, packet.events.length);
});

/** Two assigned reviewers; `second` is the second reviewer's decision, if any. */
function twoReviewers(effectiveStatus, second) {
  const packet = executed();
  packet.releases = []; packet.events.pop();
  packet.review.reviewerIds.push(randomUUID());
  packet.effectiveStatus = effectiveStatus;
  if (second) packet.events.push({ ...packet.events[1], id: randomUUID(), actorId: packet.review.reviewerIds[1], reason: 'Second check', payload: { decision: second, scopeHash: packet.review.scopeHash }, createdAt: '2026-12-09T10:04:00.000Z' });
  return packet;
}

test('approval by everyone that the service still reports as pending is not shown as undecided', async () => {
  const record = await read(twoReviewers('pending', 'approve'));
  assert.equal(approvalsNotCounted(record), true);
  assert.equal(effectiveDecision(record).state, 'none');
  assert.equal(effectiveDecision(record).heading, 'Every assigned reviewer approved, but the service does not count all of them now');
  assert.match(effectiveDecision(record).detail, /does not say which reviewer is not counted, or why.*If that reviewer counts again, so does the recorded approval/);
  assert.match(reviewNextActor(record), /counts again.*Otherwise, request a new review/);
  assert.doesNotMatch(reviewNextActor(record), /record a scoped decision/);
});

test('one missing decision stays an ordinary pending review, listed reviewer by reviewer', async () => {
  const record = await read(twoReviewers('pending'));
  assert.equal(approvalsNotCounted(record), false);
  assert.equal(effectiveDecision(record).heading, 'No decision yet');
  assert.match(reviewNextActor(record), /record a scoped decision/);
  assert.deepEqual(reviewerStanding(record), [
    { reviewerId: record.review.reviewerIds[0], decision: 'approve', at: '2026-12-09T10:01:00.000Z' },
    { reviewerId: record.review.reviewerIds[1], decision: null, at: null },
  ]);
});

test('one approval does not outvote a rejection', async () => {
  const record = await read(twoReviewers('rejected', 'reject'));
  assert.equal(effectiveDecision(record).state, 'rejected');
  assert.equal(approvalsNotCounted(record), false);
  assert.deepEqual(reviewerStanding(record).map(row => row.decision), ['approve', 'reject']);
});
