/** PostgreSQL variant of audit-activity-fixture-server.mts (#112 / #83): the real GET /v1/audit handler over
 * postgresRepository, on a disposable database whose name must end in _test. It drops and re-migrates that database's
 * public schema, then seeds synthetic identities, grants and events. No OAuth, deployment or production data.
 * Fixture-only controls: POST /__fixture/verifier/{up|down} and POST /__fixture/grant/{revoke|restore} (the analyst's
 * grant on project alpha, to change scope while a page is open).
 * Run from platform/apps/api:
 *   AUDIT_FIXTURE_DATABASE_URL=postgres://…/audit_fixture_test node_modules/.bin/tsx ../web/scripts/audit-activity-pg-fixture-server.mts [port]
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../api/src/index.ts';
import { postgresRepository } from '../../../packages/db/src/index.ts';

const fromDb = createRequire(new URL('../../../packages/db/package.json', import.meta.url));
const postgres = fromDb('postgres') as typeof import('postgres').default;
const { drizzle } = fromDb('drizzle-orm/postgres-js') as typeof import('drizzle-orm/postgres-js');
const { migrate } = fromDb('drizzle-orm/postgres-js/migrator') as typeof import('drizzle-orm/postgres-js/migrator');

const url = process.env.AUDIT_FIXTURE_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('AUDIT_FIXTURE_DATABASE_URL must name a disposable *_test database');
const port = Number(process.argv[2] ?? 4403);
const org = '00000000-0000-4000-8000-0000000000f1', other = '00000000-0000-4000-8000-0000000000f2';
const user = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const [analyst, viewer, reviewer, owner, outsider] = [1, 2, 3, 4, 5].map(user);
const subjects: Record<string, string> = { 'Bearer gho_FixtureAnalyst': 'github|90', 'Bearer gho_FixtureViewer': 'github|91',
  'Bearer gho_FixtureReviewer': 'github|92', 'Bearer gho_FixtureOwner': 'github|93', 'Bearer gho_FixtureOutsider': 'github|99' };
const mAlpha = '00000000-0000-4000-8000-000000000201', mBeta = '00000000-0000-4000-8000-000000000202';

const admin = postgres(url, { onnotice: () => {} });
await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL('../../../packages/db/drizzle', import.meta.url)) });
await admin`insert into organizations(id,name,slug) values(${org},'Fixture','fixture'),(${other},'Other','other')`;
await admin`insert into users(id,email,display_name,identity_subject) values
  (${analyst},'analyst@example.test','Analyst','github|90'),(${viewer},'viewer@example.test','Viewer','github|91'),
  (${reviewer},'reviewer@example.test','Reviewer','github|92'),(${owner},'owner@example.test','Owner','github|93'),
  (${outsider},'outsider@example.test','Outsider','github|99')`;
await admin`insert into memberships(organization_id,user_id,role) values
  (${org},${analyst},'analyst'),(${org},${viewer},'viewer'),(${org},${reviewer},'reviewer'),(${org},${owner},'owner'),(${other},${outsider},'owner')`;
await admin`insert into domain_projects(organization_id,id,archived_at) values (${org},'alpha',null),(${org},'beta',null)`;
await admin`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at,revoked_at) values
  (${org},'alpha',${analyst},ARRAY['models:read','runs:read','evidence:read'],null,null),
  (${org},'beta',${analyst},ARRAY['models:read','runs:read','evidence:read'],null,null)`;
await admin`insert into models(id,organization_id,project_id,name) values
  (${mAlpha},${org},'alpha','Synthetic alpha model'),(${mBeta},${org},'beta','Synthetic beta model')`;
const events: [string, string, string][] = [['model.created', 'model', mAlpha], ['model.created', 'model', mBeta]];
for (let i = 0; i < 150; i += 1) events.push(['billing.operation.recorded', 'billing_operation', `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`]);
events.push(['model.updated', 'model', mAlpha], ['model.updated', 'model', mBeta]);
for (const [i, [kind, subjectType, subjectId]] of events.entries())
  await admin`insert into audit_events(organization_id,actor_id,kind,subject_type,subject_id,payload,created_at)
    values(${org},${owner},${kind},${subjectType},${subjectId},${JSON.stringify({ synthetic: true })}::jsonb,${new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString()})`;

let verifierDown = false;
const api = createApp(postgresRepository(url), org, { mode: 'authenticated', identityEnvironment: 'dev', audience: 'local-browser-fixture', async verifyIdentity(request: Request) {
  if (verifierDown) throw new Error('synthetic_identity_verifier_outage');
  const sub = subjects[request.headers.get('authorization') ?? ''];
  if (!sub) return { active: false };
  const now = Math.floor(Date.now() / 1000);
  return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub, aud: 'local-browser-fixture', iat: now - 1, exp: now + 60 } };
} });

const server = createServer(async (request, response) => {
  const control = request.method === 'POST' ? request.url?.match(/^\/__fixture\/(verifier|grant)\/(up|down|revoke|restore)$/) : null;
  if (control) {
    if (control[1] === 'verifier') verifierDown = control[2] === 'down';
    else if (control[2] === 'revoke') await admin`update domain_project_grants set revoked_at = now()
      where organization_id = ${org} and project_id = 'alpha' and user_id = ${analyst}`;
    else await admin`update domain_project_grants set revoked_at = null
      where organization_id = ${org} and project_id = 'alpha' and user_id = ${analyst}`;
    // Fixed reply: nothing from the request is echoed back.
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{"ok":true}'); return;
  }
  const headers: Record<string, string> = {};
  for (const name of ['authorization', 'accept']) { const value = request.headers[name]; if (typeof value === 'string') headers[name] = value; }
  const result = await api.request(request.url!, { method: request.method, headers });
  response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
});
server.listen(port, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'actual GET /v1/audit handler / PostgreSQL / synthetic identities', port, events: events.length })));
