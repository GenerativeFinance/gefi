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

function reviewEvent(packet, kind, payload, actorId = packet.review.reviewerIds[0]) {
  return {
    ...packet.events[0], id: randomUUID(), kind, payload, actorId,
    reason: 'Scoped evidence',
  };
}

test('passing evidence, suggestions and partial or duplicate decisions cannot constitute approval', async () => {
  for (const mutate of [
    p => p.events = [],
    p => p.events[0].kind = 'finding.generated',
    p => p.events[0].kind = 'decision.blocked',
    p => p.events[0].actorId = p.review.requestedBy,
    p => p.events[0].payload.decision = 'reject',
    p => p.events[0].payload.scopeHash = hash('an earlier revision'),
    p => p.review.reviewerIds.push(randomUUID()),
    p => p.events.push({ ...p.events[0], id: randomUUID() }),
    p => {
      p.review.scope.observation.manifestDigest = null;
      p.review.scopeHash = hash(canonical(p.review.scope));
      p.events[0].payload.scopeHash = p.review.scopeHash;
    },
  ]) {
    const packet = fixture(); mutate(packet);
    await assert.rejects(readReviewRecord(packet, packet.review.id));
  }

  const packet = fixture();
  const secondReviewer = randomUUID();
  packet.review.reviewerIds.push(secondReviewer);
  packet.events.push(reviewEvent(packet, 'decision.recorded', packet.events[0].payload, secondReviewer));
  const read = await readReviewRecord(packet, packet.review.id);
  assert.equal(read.effectiveStatus, 'approved');
  assert.deepEqual(read.decisions.map(event => event.actorId), packet.review.reviewerIds);
});

test('a rejected packet requires a recorded rejection for the submitted scope', async () => {
  const packet = fixture();
  packet.effectiveStatus = 'rejected';
  packet.releases = [];
  await assert.rejects(readReviewRecord(packet, packet.review.id), /Rejection/);
  packet.events[0].payload.decision = 'reject';
  const record = await readReviewRecord(packet, packet.review.id);
  assert.equal(record.decisions[0].decision, 'reject');
  packet.effectiveStatus = 'pending';
  await assert.rejects(readReviewRecord(packet, packet.review.id), /Rejection/);
});

function packetWithFindings() {
  const packet = fixture();
  const critical = reviewEvent(packet, 'finding.opened', { severity: 'blocking' });
  const advisory = reviewEvent(packet, 'finding.opened', { severity: 'advisory' });
  const remediation = reviewEvent(packet, 'finding.remediated', { findingId: critical.id }, packet.review.requestedBy);
  return { ...packet, effectiveStatus: 'findings_open', releases: [],
    events: [critical, advisory, remediation], openFindings: [critical.id] };
}

test('author remediation leaves blockers open and advisory findings have their own state', async () => {
  const packet = packetWithFindings();
  const [critical, advisory] = packet.events;
  const record = await readReviewRecord(packet, packet.review.id);
  assert.deepEqual(record.findings.map(({ id, severity, resolved }) => ({ id, severity, resolved })), [
    { id: critical.id, severity: 'blocking', resolved: false },
    { id: advisory.id, severity: 'advisory', resolved: false },
  ]);
  assert.deepEqual(record.decisions, []);

  packet.events.push(reviewEvent(packet, 'finding.resolved', { findingId: critical.id }));
  packet.effectiveStatus = 'pending';
  packet.openFindings = [];
  const refreshed = await readReviewRecord(packet, packet.review.id);
  assert.deepEqual(refreshed.findings.map(finding => finding.resolved), [true, false]);
});

test('foreign, hidden or still-open blocking findings fail packet binding', async () => {
  for (const mutate of [
    p => p.openFindings = [],
    p => p.openFindings = [randomUUID()],
    p => p.openFindings.push(p.openFindings[0]),
    p => p.events[0].actorId = p.review.requestedBy,
    p => p.events[0].payload.severity = 'automated',
    p => p.events.push(reviewEvent(p, 'finding.resolved', { findingId: randomUUID() })),
    p => p.events.push(reviewEvent(p, 'finding.resolved', { findingId: p.openFindings[0] }, p.review.requestedBy)),
    p => p.effectiveStatus = 'approved',
  ]) {
    const packet = packetWithFindings();
    mutate(packet);
    await assert.rejects(readReviewRecord(packet, packet.review.id));
  }
});

test('missing source and a changed revision keep their original evidence without current approval', async () => {
  const packet = fixture();
  const original = structuredClone(packet.review.scope);
  packet.effectiveStatus = 'blocked';
  packet.releases = [];
  packet.events = [reviewEvent(packet, 'decision.blocked', { cause: 'blocked' })];
  packet.observation = { ...packet.observation, manifestDigest: null };
  const blocked = await readReviewRecord(packet, packet.review.id);
  assert.equal(blocked.observation.manifestDigest, null);
  assert.deepEqual(blocked.decisions, []);
  assert.deepEqual(blocked.review.scope, original);

  const stale = fixture();
  stale.effectiveStatus = 'stale';
  stale.releases = [];
  const historical = await readReviewRecord(stale, stale.review.id);
  assert.equal(historical.decisions[0].payload.scopeHash, historical.review.scopeHash);
  stale.review.scope.artifactDigest = hash('replacement');
  await assert.rejects(readReviewRecord(stale, stale.review.id), /binding/);
});
