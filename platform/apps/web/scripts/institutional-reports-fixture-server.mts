/** #1551-#1553: the real report API over PostgreSQL and the pinned cash producer, for institutional-reports-browser-check.mjs.
 * Synthetic people, provider and amounts. It drops and re-migrates a disposable database whose name must end in _test.
 * Run from platform/apps/api:
 *   REPORT_FIXTURE_DATABASE_URL=postgres://…/reports_test TEST_REPORT_PYTHON=/abs/python3 node_modules/.bin/tsx ../web/scripts/institutional-reports-fixture-server.mts [port]
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { postgresRepository } from '../../../packages/db/src/index.ts';
import { approvedRun, id, openApp, PROJECT, provision, withdrawLedger } from '../../../packages/db/tests/institutional-reports-fixture.ts';

const fromDb = createRequire(new URL('../../../packages/db/package.json', import.meta.url));
const postgres = fromDb('postgres') as typeof import('postgres').default;
const { drizzle } = fromDb('drizzle-orm/postgres-js') as typeof import('drizzle-orm/postgres-js');
const { migrate } = fromDb('drizzle-orm/postgres-js/migrator') as typeof import('drizzle-orm/postgres-js/migrator');

const url = process.env.REPORT_FIXTURE_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('REPORT_FIXTURE_DATABASE_URL must name a disposable *_test database');
const port = Number(process.argv[2] ?? 4404);
const admin = postgres(url, { onnotice: () => {} });
await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL('../../../packages/db/drizzle', import.meta.url)) });
const repository = postgresRepository(url), { app, call, producer } = await openApp(repository);
await provision(admin, repository, producer);
// One run that covers the last two months, for the month-end schedule.
const recent = new Date(); recent.setUTCDate(1); recent.setUTCMonth(recent.getUTCMonth() - 3);
const facts = { recent: await approvedRun(call, 'base', 'browser-recent', true, PROJECT, recent.toISOString().slice(0, 10)), project: PROJECT, base: await approvedRun(call, 'base', 'browser-base'), downside: await approvedRun(call, 'downside', 'browser-downside'),
  people: { finance: id('finance'), chair: id('chair'), risk: id('risk'), board: id('board') } };

createServer(async (request, response) => {
  if (request.url === '/__fixture/withdraw-data') { await withdrawLedger(repository); response.writeHead(204).end(); return; }
  if (request.url === '/__fixture/facts') { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(facts)); return; }
  const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk as Buffer);
  const headers = Object.fromEntries(['authorization', 'accept', 'content-type', 'idempotency-key'].flatMap(name => typeof request.headers[name] === 'string' ? [[name, request.headers[name] as string]] : []));
  const result = await app.request(request.url!, { method: request.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'report API / PostgreSQL / pinned cash producer / synthetic identities', port })));
