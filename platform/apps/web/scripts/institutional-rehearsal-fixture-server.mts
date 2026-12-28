/** #1579: the real API over PostgreSQL for institutional-rehearsal-browser-check.mjs, with two synthetic institutions. The paths under
 * /__fixture/operator do what an operator does without a screen: approve the data a cash policy may use, export the exit package, and
 * restore the database into a new one and serve that. It drops and re-migrates a disposable database whose name must end in _test.
 * Run from platform/apps/api:
 *   REPORT_FIXTURE_DATABASE_URL=postgres://…/rehearsal_test REHEARSAL_PG_BIN=/usr/lib/postgresql/16/bin TEST_REPORT_PYTHON=/abs/python3 \
 *     node_modules/.bin/tsx ../web/scripts/institutional-rehearsal-fixture-server.mts [port]
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { postgresRepository } from '../../../packages/db/src/index.ts';
import { verifyAuditChains } from '../../../packages/db/src/audit-chain.ts';
import { exportTenant } from '../../../packages/db/src/tenant-exit.ts';
import { journey, scenarioInputs } from '../../../packages/db/tests/cash-journey-fixture.ts';
import { dataset, policy } from '../../../packages/db/tests/dataset-uploads-fixture.ts';
import { readPackage } from '../../../packages/db/tests/exit-package-fixture.ts';
import { approvedRun, id, INTERNAL, openApp, ORG, OTHER, OTHER_MODEL, PROJECT, provision, provisionOther, subject } from '../../../packages/db/tests/institutional-reports-fixture.ts';
import { createProvisionedDatasetRepository } from '../../api/src/project-admission.ts';

const fromDb = createRequire(new URL('../../../packages/db/package.json', import.meta.url));
const postgres = fromDb('postgres') as typeof import('postgres').default;
const { drizzle } = fromDb('drizzle-orm/postgres-js') as typeof import('drizzle-orm/postgres-js');
const { migrate } = fromDb('drizzle-orm/postgres-js/migrator') as typeof import('drizzle-orm/postgres-js/migrator');

const url = process.env.REPORT_FIXTURE_DATABASE_URL, bin = process.env.REHEARSAL_PG_BIN;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('REPORT_FIXTURE_DATABASE_URL must name a disposable *_test database');
if (!bin) throw new Error('REHEARSAL_PG_BIN must name the folder of pg_dump and pg_restore');
const port = Number(process.argv[2] ?? 4406);
let serving = url, admin = postgres(url, { onnotice: () => {} });
await admin.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE');
await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL('../../../packages/db/drizzle', import.meta.url)) });
let repository = postgresRepository(url), opened = await openApp(repository);
await provision(admin, repository, opened.producer); await provisionOther(admin, repository, opened.producer);

// The institution's own dataset, under the register a deployment uses, and a second scenario to challenge the plan with.
const scope = { tenantId: ORG, projectId: INTERNAL }, datasets = createProvisionedDatasetRepository(repository, { organizationId: ORG, subject: subject('finance') });
await datasets.register(dataset(ORG, { id: 'cash-ledger', scope, providerId: 'fixture', name: 'Our cash ledger' }));
await datasets.policy(policy(1, { id: 'cash-ledger-1', datasetId: 'cash-ledger', scope, providerId: 'fixture' }));
await admin`insert into domain_cash_policies(organization_id, project_id, model_id, scenario_id, model_version, currency, minor_digits, snapshot_ids) values (${ORG}, ${INTERNAL}, ${journey.model}, ${journey.scenarios.downside.id}, 1, 'USD', 2, ARRAY['snapshot-1'])`;
await admin`update domain_project_grants set permissions = permissions || '{datasets:read}' where project_id = ${INTERNAL} and user_id = ${id('risk')}`;

// The second institution, where some of the same people work, has an approved result and a released report of its own.
const other = (await openApp(repository, { tenant: OTHER })).call, theirRun = await approvedRun(other, 'base', 'other-base', true, PROJECT, undefined, OTHER_MODEL);
const theirs = (await other('finance', 'POST', `/v1/projects/${PROJECT}/reports`, { audience: 'board', runId: theirRun.runId, cashReviewId: theirRun.cashReviewId, reviewerIds: [id('chair'), id('risk')], approvalsRequired: 2, dissent: 'blocks' })).body;
for (const person of ['chair', 'risk'] as const) await other(person, 'POST', `/v1/projects/${PROJECT}/reports/${theirs.reportId}/decisions`, { kind: 'decide', subjectDigest: theirs.subjectDigest, decision: 'approve', rationale: 'Agrees with the run', conditions: [] });

/** Every row of the second institution, as one digest per table, and whether its report still stands. */
async function secondInstitution() {
  const rows: Record<string, string> = {}, tables = await admin`select c.table_name as name from information_schema.columns c join information_schema.tables t using (table_schema, table_name) where c.table_schema = 'public' and c.column_name = 'organization_id' and t.table_type = 'BASE TABLE' order by 1`;
  for (const { name } of tables) { const [row] = await admin`select count(*)::int as n, md5(coalesce(string_agg(r::text, '|' order by r::text), '')) as seen from ${admin(name)} r where organization_id = ${OTHER}`; if (row!.n) rows[name] = `${row!.n} ${row!.seen}`; }
  const call = (await openApp(repository, { tenant: OTHER })).call;
  return { rows, report: (await call('chair', 'GET', `/v1/projects/${PROJECT}/reports/${theirs.reportId}`)).body.status as string };
}
const operator: Record<string, (query: URLSearchParams) => Promise<unknown>> = {
  '/facts': async () => ({ project: INTERNAL, model: journey.model, scenarios: { base: journey.scenarios.base.id, downside: journey.scenarios.downside.id }, inputs: { base: scenarioInputs.base, downside: scenarioInputs.downside }, people: { finance: id('finance'), chair: id('chair'), risk: id('risk'), board: id('board'), audit: id('audit') } }),
  '/second-institution': secondInstitution,
  '/operator/allow-data': async query => ({ policies: (await admin`update domain_cash_policies set snapshot_ids = ARRAY[${query.get('snapshot')!}] where organization_id = ${ORG} and project_id = ${INTERNAL}`).count }),
  '/operator/exit': async () => {
    const folder = mkdtempSync(join(tmpdir(), 'gefi-rehearsal-exit-'));
    try { const left = await exportTenant({ url: serving, organizationId: ORG, folder: join(folder, 'package') }), read = readPackage(left.folder, '--sha256', left.sha256); return { ok: read.status === 0, tables: left.manifest.tables, withheld: left.manifest.withheldValues.length }; }
    finally { rmSync(folder, { recursive: true, force: true }); }
  },
  '/operator/restore': async () => {
    const target = new URL(url); target.pathname = target.pathname.replace(/_test$/, '_restored_test'); const name = target.pathname.slice(1), folder = mkdtempSync(join(tmpdir(), 'gefi-rehearsal-dump-'));
    try {
      execFileSync(join(bin, 'pg_dump'), ['-Fc', '-d', url, '-f', join(folder, 'dump')]);
      await admin`drop database if exists ${admin(name)}`; await admin`create database ${admin(name)}`;
      execFileSync(join(bin, 'pg_restore'), ['-d', target.href, '--exit-on-error', join(folder, 'dump')]);
    } finally { rmSync(folder, { recursive: true, force: true }); }
    const next = postgresRepository(target.href), app = await openApp(next);
    await repository.close(); await admin.end(); repository = next; opened = app; serving = target.href; admin = postgres(serving, { onnotice: () => {} });
    return { auditChains: (await verifyAuditChains(serving)).ok };
  },
};

createServer(async (request, response) => {
  const asked = new URL(request.url!, 'http://fixture'), act = asked.pathname.startsWith('/__fixture') ? operator[asked.pathname.slice('/__fixture'.length)] : undefined;
  if (act) {
    const [status, body] = await act(asked.searchParams).then(result => [200, result] as const, (error: unknown) => [500, { error: String(error) }] as const);
    response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body)); return;
  }
  const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk as Buffer);
  const headers = Object.fromEntries(['authorization', 'accept', 'content-type', 'idempotency-key'].flatMap(name => typeof request.headers[name] === 'string' ? [[name, request.headers[name] as string]] : []));
  const result = await opened.app.request(request.url!, { method: request.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'rehearsal API / PostgreSQL / pinned cash producer / two synthetic institutions', port })));
