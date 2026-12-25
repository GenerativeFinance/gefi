/** Local browser fixture for the activity reader (#112 / #83): the real GET /v1/audit handler from the checked-out
 * API, a fresh in-memory store, synthetic identities and synthetic events. No OAuth, database, deployment or
 * production permission change. The incoming Authorization header is forwarded as-is, so each fixture identity gets
 * the server's own answer.
 * Run from platform: pnpm --filter @gefi/api exec tsx ../web/scripts/audit-activity-fixture-server.mts [port]
 */
import { createServer } from 'node:http';
import { createApp } from '../../api/src/index.ts';
import type { MemoryStore } from '../../../packages/db/src/index.ts';
import { createMemoryStore, memoryRepository } from '../../../packages/db/src/index.ts';

const port = Number(process.argv[2] ?? 4402);
const state = createMemoryStore(), memory = memoryRepository(state);
const organizationId = '00000000-0000-4000-8000-0000000000f1', at = new Date('2026-12-01T00:00:00Z');
const row = <T,>(value: Record<string, unknown>) => value as unknown as T;
// Synthetic identities. "outsider" verifies but has no membership in this organization.
const people = { analyst: 'analyst', viewer: 'viewer', reviewer: 'reviewer', owner: 'owner' } as const;
const ids: Record<string, string> = {};
Object.keys(people).forEach((name, index) => {
  const id = `00000000-0000-4000-8000-0000000000${(index + 10).toString(16)}`;
  ids[name] = id;
  state.users.push({ id, email: `${name}@example.test`, displayName: name, identitySubject: `github|9${index}`, disabledAt: null, createdAt: at });
  state.memberships.push({ id: `m-${name}`, organizationId, userId: id, role: name as 'analyst', createdAt: at });
});
const subjects: Record<string, string> = { 'Bearer gho_FixtureAnalyst': 'github|90', 'Bearer gho_FixtureViewer': 'github|91',
  'Bearer gho_FixtureReviewer': 'github|92', 'Bearer gho_FixtureOwner': 'github|93', 'Bearer gho_FixtureOutsider': 'github|99' };

state.domainProjects.push({ id: 'alpha', organizationId, createdAt: at, archivedAt: null });
state.projectGrants.push({ id: 'g-analyst', organizationId, projectId: 'alpha', userId: ids.analyst,
  permissions: ['models:read', 'runs:read', 'evidence:read'], createdAt: at, revokedAt: null, expiresAt: null });
state.models.push(row({ id: 'm-alpha', organizationId, projectId: 'alpha', name: 'Synthetic runway model' }));
state.calculations.push(row({ id: 'calc-alpha', modelId: 'm-alpha' }));
state.governanceReviews.push(row({ id: 'rev-analyst', organizationId, requestedBy: ids.analyst, reviewerIds: [ids.owner] }));
let n = 0;
const event = (kind: string, subjectType: string, subjectId: string, actorId: string) => state.auditEvents.push({
  id: `evt-${String(++n).padStart(3, '0')}`, organizationId, actorId, kind, subjectType, subjectId, payload: { synthetic: true },
  createdAt: new Date(at.getTime() + n * 60_000) });
event('model.created', 'model', 'm-alpha', ids.analyst);
event('governance.review.requested', 'governance_review', 'rev-analyst', ids.analyst);
// 150 owner-only billing events after the analyst's: the server filters before its 100-event limit.
for (let i = 0; i < 150; i += 1) event('billing.operation.recorded', 'billing_operation', `bill-${i}`, ids.owner);
event('calculation.completed', 'calculation', 'calc-alpha', ids.analyst);
event('cash.run.completed', 'cash_run', 'cash-1', ids.analyst);

let verifierDown = false;
const api = createApp({ kind: 'memory', transaction<T>(tenant: string | null, work: (s: MemoryStore) => Promise<T>): Promise<T> {
  if (tenant !== organizationId) throw new Error('unexpected tenant');
  return memory.transaction(null, work);
}, close: () => memory.close() }, organizationId, { mode: 'authenticated', identityEnvironment: 'dev', audience: 'local-browser-fixture', async verifyIdentity(request) {
  if (verifierDown) throw new Error('synthetic_identity_verifier_outage');
  const sub = subjects[request.headers.get('authorization') ?? ''];
  if (!sub) return { active: false };
  const now = Math.floor(Date.now() / 1000);
  return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub, aud: 'local-browser-fixture', iat: now - 1, exp: now + 60 } };
} });

const server = createServer(async (request, response) => {
  if (request.method === 'POST' && request.url?.startsWith('/__fixture/verifier/')) {
    verifierDown = request.url.endsWith('/down');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(verifierDown ? '{"verifierDown":true}' : '{"verifierDown":false}'); return;
  }
  const headers: Record<string, string> = {};
  for (const name of ['authorization', 'accept']) { const value = request.headers[name]; if (typeof value === 'string') headers[name] = value; }
  const result = await api.request(request.url!, { method: request.method, headers });
  response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
});
server.listen(port, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'actual GET /v1/audit handler / memory store / synthetic identities', port, events: state.auditEvents.length })));
