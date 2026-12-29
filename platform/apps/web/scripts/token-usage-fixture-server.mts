/** Local browser fixture for /admin/ai-tokens (#1255): the real API handler and the real allowance code on an in-memory store, with
 * synthetic people and invented numbers. No provider, database, price or deployment.
 * Run from platform: pnpm --filter @gefi/api exec tsx ../web/scripts/token-usage-fixture-server.mts [port] */
import { createServer } from 'node:http';
import { createApp } from '../../api/src/index.ts';
import { createTokenAllowance } from '../../api/src/token-allowance.ts';
import { createMemoryStore, memoryRepository, type MemoryStore, type Repository } from '../../../packages/db/src/index.ts';

const port = Number(process.argv[2] ?? 4403), organizationId = '00000000-0000-4000-8000-0000000000f2';
const state = createMemoryStore(), memory = memoryRepository(state);
const repository = { kind: 'memory', close: () => memory.close(), transaction<T>(tenant: string | null, work: (s: MemoryStore) => Promise<T>): Promise<T> {
  if (tenant !== organizationId) throw new Error('unexpected tenant');
  return memory.transaction(null, work);
} } as Repository;
const now = Date.now(), createdAt = new Date('2026-01-01T00:00:00Z');
const month = (step: number) => { const date = new Date(now); return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step, 1)); };
const monthId = (step: number) => month(step).toISOString().slice(0, 7);
state.organizations.push({ id: organizationId, name: 'Synthetic', slug: 'synthetic', createdAt } as never);
state.domainProjects.push({ id: 'treasury-plan', organizationId, createdAt, archivedAt: null } as never);
['owner', 'analyst'].forEach((name, index) => {
  const id = `00000000-0000-4000-8000-00000000002${index}`;
  state.users.push({ id, email: `${name}@example.test`, displayName: `Synthetic ${name}`, identitySubject: `github|8${index}`, disabledAt: null, createdAt } as never);
  state.memberships.push({ id: `m-${name}`, organizationId, userId: id, role: name, createdAt } as never);
  state.projectGrants.push({ id: `g-${name}`, organizationId, projectId: 'treasury-plan', userId: id, permissions: ['runs:read'], createdAt, revokedAt: null, expiresAt: null } as never);
});

let at = month(-1).getTime() + 1_000;
const ledger = createTokenAllowance(repository, organizationId, { now: () => at });
const call = (who: number, operationKey: string, modelId: string, maxTokens: number, usage: unknown) =>
  ledger.metered(`github|8${who}`, { operationKey, projectId: 'treasury-plan', purpose: 'draft', modelId, maxTokens }, async () => ({ value: null, usage }));
await ledger.setPlan({ fromMonth: monthId(-1), tokensPerMonth: 100_000, reference: 'synthetic-agreement' });
await call(1, 'last-month', '@cf/example/small', 5_000, { inputTokens: 3_000, outputTokens: 500 });
at = month(0).getTime() + 1_000;
await ledger.addCredit({ creditId: 'pack-2026', tokens: 50_000, expiresAt: month(6).toISOString(), reference: 'synthetic-invoice' });
await ledger.addCredit({ creditId: 'pack-refunded', tokens: 10_000, expiresAt: null, reference: 'synthetic-invoice' });
await ledger.reverseCredit('pack-refunded', 'synthetic-refund');
await call(0, 'memo-1', '@cf/example/large-model-with-a-long-name', 80_000, { inputTokens: 70_000, outputTokens: 4_321 });
await call(1, 'memo-2', '@cf/example/small', 9_000, { inputTokens: 8_000, outputTokens: 1_250 });
await call(1, 'memo-lost', '@cf/example/small', 2_000, undefined).catch(() => {});

const people: Record<string, string> = { 'Bearer gho_FixtureOwner': 'github|80', 'Bearer gho_FixtureAnalyst': 'github|81' };
let down = false;
const api = createApp(repository, organizationId, { mode: 'authenticated', identityEnvironment: 'dev', audience: 'local-browser-fixture', async verifyIdentity(request) {
  const sub = people[request.headers.get('authorization') ?? ''];
  if (!sub) return { active: false };
  const seconds = Math.floor(Date.now() / 1000);
  return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub, aud: 'local-browser-fixture', iat: seconds - 1, exp: seconds + 60 } };
} });
createServer(async (request, response) => {
  if (request.method === 'POST' && request.url?.startsWith('/__fixture/')) { down = request.url.endsWith('/down'); response.end(); return; }
  if (down) { response.writeHead(503, { 'content-type': 'application/json' }); response.end('{"error":"synthetic_outage"}'); return; }
  // The real member list needs PostgreSQL, so this one answer is the fixture's own.
  if (request.url === '/v1/members' && people[request.headers.authorization ?? ''] === 'github|80') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ items: state.users.map(user => ({ userId: user.id, displayName: user.displayName })) })); return;
  }
  const headers: Record<string, string> = {};
  for (const name of ['authorization', 'accept']) { const value = request.headers[name]; if (typeof value === 'string') headers[name] = value; }
  const result = await api.request(request.url!, { method: request.method, headers });
  response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'token usage', port })));
