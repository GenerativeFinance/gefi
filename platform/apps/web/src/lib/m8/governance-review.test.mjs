import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { canonical } from '@gefi/schemas/domain/common';
import { readReviewRecord, releaseLabel, reviewNextActor } from './governance-review.ts';
const hash = v => createHash('sha256').update(v).digest('hex');
function fixture() {
  const scope = { modelId: randomUUID(), artifactId: randomUUID(), intendedUse: 'Research only', modelVersion: 1, artifactModelVersion: 1, artifactDigest: hash('result'), observation: { supported: true, evidenceIdentity: hash('evidence'), manifestDigest: hash('manifest'), datasetDigests: [hash('dataset')], policyDigest: hash('policy'), proof: { status: 'passed', artifactDigest: hash('proof') }, evaluation: { status: 'passed', artifactDigest: hash('eval') }, monitoringPolicyDigest: hash('monitor'), allowedEnvironments: ['research'] } };
  const review = { id: randomUUID(), organizationId: randomUUID(), modelId: scope.modelId, artifactId: scope.artifactId, scopeHash: hash(canonical(scope)), scope, requestedBy: randomUUID(), reviewerIds: [randomUUID()], reason: 'Scoped release', createdAt: '2026-12-06T10:00:00Z' };
  const event = { id: randomUUID(), reviewId: review.id, organizationId: review.organizationId, actorId: review.reviewerIds[0], kind: 'decision.recorded', reason: 'Checked independent evidence', payload: { decision: 'approve', scopeHash: review.scopeHash }, createdAt: review.createdAt };
  const release = { id: randomUUID(), reviewId: review.id, organizationId: review.organizationId, action: 'promote', environment: 'research', status: 'authorized', reason: 'Research scope', artifactDigest: scope.artifactDigest, monitoringPolicyDigest: scope.observation.monitoringPolicyDigest, targetId: null, authorizedBy: randomUUID(), createdAt: review.createdAt, currentlyEffective: true, executionState: 'not_executed' };
  return { review, effectiveStatus: 'approved', observation: scope.observation, events: [event], openFindings: [], releases: [release] };
}
test('current evidence and release state remain separate from submitted scope and retained decisions', async () => {
  const packet = fixture();
  const before = structuredClone(packet);
  let record = await readReviewRecord(packet, packet.review.id);
  assert.equal(releaseLabel(record.releases[0]), 'Authorized, awaiting execution');
  assert.equal(record.events.length, 1);
  packet.effectiveStatus = 'stale'; packet.observation = { ...packet.observation, policyDigest: hash('policy-v2') }; packet.releases[0].currentlyEffective = false;
  record = await readReviewRecord(packet, packet.review.id);
  assert.equal(record.decisions[0].decision, 'approve');
  assert.equal(record.review.scope.observation.policyDigest, before.review.scope.observation.policyDigest);
  assert.notEqual(record.observation.policyDigest, record.review.scope.observation.policyDigest);
  assert.match(reviewNextActor(record), /new review/);
  assert.equal(releaseLabel(record.releases[0]), 'Authorized, awaiting execution');
});
test('reader rejects cross-review releases, contradictory current grants and independent-authority violations', async () => {
  for (const mutate of [p => p.releases[0].reviewId = randomUUID(), p => p.releases[0].organizationId = randomUUID(), p => p.releases[0].artifactDigest = hash('other'), p => p.releases[0].authorizedBy = p.review.requestedBy, p => p.releases[0].authorizedBy = p.review.reviewerIds[0], p => p.effectiveStatus = 'stale', p => p.releases.push(p.releases[0]), p => p.observation = {...p.observation, policyDigest: hash('unreviewed-policy')}]) {
    const packet = fixture(); mutate(packet);
    await assert.rejects(readReviewRecord(packet, packet.review.id));
  }
});
test('scope tampering, version mismatch, foreign event and self-review cannot be presented as bound evidence', async () => {
  for (const mutate of [p => p.review.scope.intendedUse = 'Live', p => p.review.scope.artifactModelVersion = 2, p => p.events[0].reviewId = randomUUID(), p => p.review.reviewerIds = [p.review.requestedBy]]) {
    const packet = fixture(); mutate(packet);
    await assert.rejects(readReviewRecord(packet, packet.review.id));
  }
});
test('older responses retain unknown current evidence and unknown release authorization', async () => {
  const packet = fixture(); delete packet.observation; delete packet.releases;
  const record = await readReviewRecord(packet, packet.review.id);
  assert.equal(record.observation, null); assert.deepEqual(record.releases, []);
});
