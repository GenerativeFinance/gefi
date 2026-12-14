// Read-only synthetic HTTP projection for NORMAL Chrome checks, not an owner API, database,
// model admission, activation or valuation execution. No browser driver is imported or launched.
// Run with Node 24 from this checkout. Frontend: next start on 54876, API_INTERNAL_URL=http://127.0.0.1:4207.
import { createServer, request } from 'node:http';
import { appendFileSync } from 'node:fs';
const calls = '/private/tmp/s03-registry-reader-calls.jsonl';
const versions = ['liquidation-1_0_0', 'runtime-blocked', 'revoked', 'superseded', 'unreported', 'mismatched'];
const artifact = (id, fill) => ({ id, sha256: fill.repeat(64), bytes: 1024, mediaType: 'application/json' });
const identity = { organizationId: '10000000-0000-4000-8000-000000000001', userId: '20000000-0000-4000-8000-000000000001', roles: ['analyst'] };
let unavailable = false;
function json(res, status, body) { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); }
createServer((req, res) => {
  appendFileSync(calls, JSON.stringify({ method: req.method, path: req.url }) + '\n');
  if (req.method !== 'GET') return json(res, 405, { error: 'read_only_fixture' });
  if (req.url === '/v1/auth/me') return json(res, 200, identity);
  if (req.url === '/v1/projects') return json(res, 200, { organizationId: identity.organizationId, projectIds: ['reader-fixture'] });
  const path = '/v1/projects/reader-fixture/model-registry';
  if (req.url === path) return json(res, 200, { definitions: [{ id: 'model-liquidation-valuation', slug: 'liquidation-valuation', experimentId: 'GF-M19', name: 'Liquidation valuation (synthetic reader fixture)', availability: 'planned', projectAvailability: 'implemented', activeCapabilities: ['deterministic'] }], versions: versions.map(id => ({ id, definitionId: 'model-liquidation-valuation', version: 'liquidation-1.0.0' })), activations: [] });
  const id = req.url.startsWith(path + '/') ? req.url.slice(path.length + 1) : '';
  if (!versions.includes(id)) return json(res, 404, { error: 'not_found' });
  if (unavailable) return json(res, 503, { error: 'model_registry_unavailable' });
  const config = artifact('liquidation-declaration', 'b');
  const detail = {
    version: { schemaVersion: 'gefi.domain.v1', id, definitionId: 'model-liquidation-valuation', version: 'liquidation-1.0.0', engine: artifact('liquidation-engine', 'a'), configuration: config, environment: artifact('admission-environment', 'c'), capabilities: ['deterministic'], acceptedEvidenceIds: ['synthetic-reader-evidence'] },
    source: { sourceRevision: 'synthetic-reader-fixture-not-executed', sourceDigest: 'a'.repeat(64), environmentDigest: 'c'.repeat(64) }, evidenceStatus: 'bound',
    activations: [{ activationId: 'fixture-activation', capability: 'deterministic', status: 'active', reason: null, recordDigest: 'e'.repeat(64), createdAt: '2026-12-07T00:00:00.000Z' }],
    exactCash: { status: 'blocked', reason: 'cash_context_unavailable' },
    execution: { status: 'available', activationId: 'fixture-activation', activationDigest: 'e'.repeat(64), configuration: config, runtimeEnvironmentDigest: 'f'.repeat(64) },
  };
  if (id === 'runtime-blocked') detail.execution = { status: 'blocked', reason: 'valuation_runtime_unavailable' };
  if (id === 'revoked' || id === 'superseded') {
    detail.activations[0].status = id === 'revoked' ? 'revoked' : 'blocked';
    detail.activations[0].reason = id === 'revoked' ? 'activation_revoked' : 'superseded_by_later_attempt';
    detail.execution = { status: 'blocked', reason: 'valuation_activation_unavailable' };
  }
  if (id === 'unreported') delete detail.execution;
  if (id === 'mismatched') detail.execution.configuration = artifact('substituted-declaration', 'd');
  return json(res, 200, detail);
}).listen(4207, '127.0.0.1');
createServer((req, res) => {
  // Fixture-only availability toggle; no production permissions or data exist here.
  if (req.method === 'GET' && req.url.startsWith('/fixture/')) { unavailable = req.url === '/fixture/unavailable'; return json(res, 200, { syntheticReaderFixture: true, unavailable }); }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'read_only_fixture' });
  try {
    if (!req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
      return json(res, 400, { error: 'invalid_path' });
    }
    const target = new URL(req.url, 'http://127.0.0.1:54876');
    if (target.origin !== 'http://127.0.0.1:54876') return json(res, 400, { error: 'invalid_origin' });
    const headers = { authorization: 'Bearer synthetic-reader-fixture' };
    for (const name of ['accept', 'accept-language', 'rsc', 'next-router-state-tree', 'next-url']) {
      if (req.headers[name]) headers[name] = req.headers[name];
    }
    // The destination socket is fixed. Only origin-form path and query
    // reach the request line. The HTTP client never follows redirects.
    const upstream = request({
      hostname: '127.0.0.1', port: 54876, method: req.method,
      path: target.pathname + target.search, headers,
    }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) json(res, 503, { error: 'fixture_frontend_unavailable' });
      else res.destroy();
    });
    upstream.end();
  } catch { json(res, 503, { error: 'fixture_frontend_unavailable' }); }
}).listen(4208, '127.0.0.1');
console.log('Synthetic read-only reader projection listening on 4207; browser proxy 4208. No model execution.');
