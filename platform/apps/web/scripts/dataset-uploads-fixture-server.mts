/** #1536, #1538: the real upload API over PostgreSQL, as the application role under row-level security, for dataset-uploads-browser-check.mjs.
 * Synthetic people, parties and amounts. It drops and re-migrates a disposable database whose name must end in _test.
 * Run from platform/apps/api:
 *   UPLOAD_FIXTURE_DATABASE_URL=postgres://…/uploads_test node_modules/.bin/tsx ../web/scripts/dataset-uploads-fixture-server.mts [port]
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../api/src/index.ts';
import { DATED_FIELDS } from '../../../packages/schemas/src/domain/dated-upload.ts';
import { postgresRepository } from '../../../packages/db/src/index.ts';
import { DATABASE_ROLES } from '../../../packages/db/src/row-level-security.ts';
import { dataset, datasetsAs, ORG, PEOPLE, policy, PROJECT, provision, subject, type Person } from '../../../packages/db/tests/dataset-uploads-fixture.ts';

const fromDb = createRequire(new URL('../../../packages/db/package.json', import.meta.url));
const postgres = fromDb('postgres') as typeof import('postgres').default;
const { drizzle } = fromDb('drizzle-orm/postgres-js') as typeof import('drizzle-orm/postgres-js');
const { migrate } = fromDb('drizzle-orm/postgres-js/migrator') as typeof import('drizzle-orm/postgres-js/migrator');

const url = process.env.UPLOAD_FIXTURE_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('UPLOAD_FIXTURE_DATABASE_URL must name a disposable *_test database');
const port = Number(process.argv[2] ?? 4405), db = new URL('../../../packages/db/', import.meta.url);
const admin = postgres(url, { onnotice: () => {} });
await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL('drizzle', db)) });
await admin.unsafe(readFileSync(new URL('scripts/setup-database-roles.sql', db), 'utf8'));
await provision(admin);
const restricted = new URL(url); restricted.username = DATABASE_ROLES.application;
const repository = postgresRepository(restricted.href), owner = datasetsAs(repository, 'uploader');
await owner.register(dataset()); await owner.policy(policy(1));
await owner.register(dataset(ORG, { id: 'series', name: 'Fictional scores', fields: DATED_FIELDS.map(name => ({ name, type: 'string', unit: 'none' })) }));
await owner.policy(policy(1, { id: 'series-policy-1', datasetId: 'series' }));
const app = createApp(repository, ORG, { mode: 'authenticated', identityEnvironment: 'dev', audience: 'upload-fixture', verifyIdentity: async request => {
  const token = request.headers.get('authorization')?.replace(/^Bearer gho_/, '') as Person | undefined, iat = Math.floor(Date.now() / 1000);
  return token && PEOPLE.includes(token) ? { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: subject(token), aud: 'upload-fixture', iat, exp: iat + 60 } } : { active: false };
} });
let version = 1;

createServer(async (request, response) => {
  // The provider ends the permission, as an outside event.
  if (request.url === '/__fixture/revoke') { await owner.policy(policy(++version, { revoked: true })); response.end('{}'); return; }
  if (request.url === '/__fixture/facts') { response.end(JSON.stringify({ project: PROJECT })); return; }
  const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk as Buffer);
  const headers = Object.fromEntries(['authorization', 'accept', 'content-type', 'idempotency-key'].flatMap(name => typeof request.headers[name] === 'string' ? [[name, request.headers[name] as string]] : []));
  const result = await app.request(request.url!, { method: request.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'upload API / PostgreSQL / synthetic identities', port })));
