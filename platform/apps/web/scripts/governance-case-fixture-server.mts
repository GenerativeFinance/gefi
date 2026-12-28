/** Local browser fixture only: actual API handlers, memory repository, synthetic evidence/identity.
 * No OAuth, persistent database, deployment adapter, or production permission changes.
 * Run from platform: pnpm --filter @gefi/api exec tsx ../web/scripts/governance-case-fixture-server.mts
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { GovernanceObservation } from '../../api/src/governance.ts';
import { createApp } from '../../api/src/index.ts';
import type { MemoryStore } from '../../../packages/db/src/index.ts';
import { createMemoryStore, memoryRepository } from '../../../packages/db/src/index.ts';
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const state = createMemoryStore(), memory = memoryRepository(state);
const organizationId = randomUUID(), createdAt = new Date();
const actors = ['developer', 'reviewer', 'admin'].map((role, index) => {
  const id = randomUUID(), subject = 'github|' + (100 + index), token = 'Bearer gho_LocalFixture' + index;
  state.users.push({ id, email: `governance-${index}@example.test`, displayName: role, identitySubject: subject, disabledAt: null, createdAt });
  state.memberships.push({ id: randomUUID(), organizationId, userId: id, role: role as 'developer' | 'reviewer' | 'admin', createdAt });
  return { id, subject, token };
});
let identityExpired = false, adapterUnavailable = false;
const observations = new Map<string, GovernanceObservation>();
const api = createApp({ kind: 'memory', transaction<T>(tenant: string | null, work: (state: MemoryStore) => Promise<T>): Promise<T> { assert.equal(tenant, organizationId); return memory.transaction(null, work); }, close: () => memory.close() }, organizationId,
  { mode: 'authenticated', identityEnvironment: 'dev', audience: 'local-browser-fixture', async verifyIdentity(request) {
    const actor = actors.find(a => a.token === request.headers.get('authorization'));
    if (!actor) return { active: false };
    const now = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: actor.subject, aud: 'local-browser-fixture', iat: identityExpired ? now - 120 : now - 1, exp: identityExpired ? now - 60 : now + 60 } };
  } }, undefined, { inspect: (_state, subject) => { if (adapterUnavailable) throw new Error('synthetic_adapter_outage'); return structuredClone(observations.get(subject.artifactId)); } });
async function call(actor: number, path: string, input?: unknown, headers: Record<string, string> = {}) {
  const result = await api.request(path, { method: input ? 'POST' : 'GET', headers: { authorization: actors[actor].token, 'content-type': 'application/json', ...headers }, ...(input ? { body: JSON.stringify(input) } : {}) });
  return { status: result.status, body: await result.json() as Record<string, unknown> };
}
const ids: Record<string, string> = {};
for (const phase of ['blocked', 'pending', 'authorized', 'stale']) {
  const modelId = randomUUID(), artifactId = randomUUID(), content = JSON.stringify({ synthetic: true, phase });
  state.models.push({ id: modelId, organizationId, name: 'Synthetic governance ' + phase, version: 1, status: 'draft', contentHash: null, createdAt, updatedAt: createdAt });
  state.artifacts.push({ id: artifactId, organizationId, modelId, kind: 'export', modelVersion: 1, content, sha256: hash(content), mediaType: 'application/json', createdBy: actors[0].id, createdAt });
  const observation: GovernanceObservation = { supported: phase !== 'blocked', evidenceIdentity: hash('identity-' + phase), manifestDigest: phase === 'blocked' ? null : hash('manifest'), datasetDigests: [hash('dataset')], policyDigest: hash('policy-v2'), monitoringPolicyDigest: hash('monitor'), proof: { status: phase === 'blocked' ? 'blocked' : 'passed', artifactDigest: phase === 'blocked' ? null : hash('proof') }, evaluation: { status: 'passed', artifactDigest: hash('evaluation') }, allowedEnvironments: ['research'] };
  observations.set(artifactId, observation);
  const submitted = await call(0, '/v1/governance/reviews', { modelId, artifactId, intendedUse: 'Synthetic research only · browser fixture', reviewerIds: [actors[1].id], reason: 'Check DS-0115 training permission before releasing this synthetic financial result.' });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  const id = (submitted.body.review as { id: string }).id; ids[phase] = id;
  if (phase === 'blocked') {
    const finding = await call(1, `/v1/governance/reviews/${id}/findings`, { severity: 'blocking', reason: 'Dataset purpose permission missing; author must supply current evidence.' });
    assert.equal(finding.status, 201);
  }
  if (phase === 'authorized' || phase === 'stale') {
    assert.equal((await call(0, `/v1/governance/reviews/${id}/decisions`, { decision: 'approve', reason: 'Self approval forbidden' })).status, 403);
    assert.equal((await call(1, `/v1/governance/reviews/${id}/decisions`, { decision: 'approve', reason: 'Independent review of the synthetic research scope' })).status, 200);
    const authorization = await call(2, '/v1/governance/releases', { reviewId: id, action: 'promote', environment: 'research', targetId: null, reason: 'Research only; no deployment adapter configured' }, { 'idempotency-key': 'fixture-' + phase });
    assert.equal(authorization.status, 202, JSON.stringify(authorization.body));
    assert.equal(authorization.body.executionState, 'not_executed');
    if (phase === 'stale') observations.set(artifactId, { ...observation, policyDigest: hash('policy-v3') });
  }
  const read = await call(1, '/v1/governance/reviews/' + id);
  assert.equal(read.status, 200);
  assert.equal(read.body.effectiveStatus, phase === 'authorized' ? 'approved' : phase);
}
let removedMembership: typeof state.memberships[number] | undefined;
const server = createServer(async (request, response) => {
  if (request.method === 'POST' && request.url?.startsWith('/__fixture/')) {
    if (request.url === '/__fixture/expire-identity') identityExpired = true;
    else if (request.url === '/__fixture/fail-evidence') adapterUnavailable = true;
    else if (request.url === '/__fixture/restore-service') { identityExpired = false; adapterUnavailable = false; }
    else if (request.url === '/__fixture/revoke' && !removedMembership) {
      const index = state.memberships.findIndex(row => row.userId === actors[1].id);
      removedMembership = state.memberships.splice(index, 1)[0];
    } else if (request.url === '/__fixture/restore' && removedMembership) {
      state.memberships.push(removedMembership); removedMembership = undefined;
    }
    response.end(JSON.stringify({ revoked: !!removedMembership, identityExpired, adapterUnavailable })); return;
  }
  const result = await api.request(request.url!, { method: 'GET', headers: { authorization: actors[1].token } });
  response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
});
server.listen(3867, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'actual governance handlers / memory / synthetic identities and evidence', port: 3867, ids })));
