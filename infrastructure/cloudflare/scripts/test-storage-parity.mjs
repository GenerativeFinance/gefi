// Synthetic qualification only. Run from the Cloudflare workspace.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";

const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const run = promisify(execFile);
const { GEFI_PARITY_PG_SOCKET: socket, GEFI_PARITY_PG_PORT: port } = process.env;
assert.ok(socket?.startsWith("/") && /^\d{1,5}$/.test(port ?? ""),
  "Use a disposable local PostgreSQL instance and set GEFI_PARITY_PG_SOCKET and GEFI_PARITY_PG_PORT");

const tenants = ["synthetic-a", "synthetic-b"];
const schema = [
  "CREATE TABLE review (id TEXT PRIMARY KEY, version INTEGER NOT NULL, winner TEXT)",
  "CREATE TABLE audit (seq INTEGER PRIMARY KEY, request TEXT NOT NULL UNIQUE)",
];
const seed = [
  "INSERT INTO review (id, version) VALUES ('shared-review', 0)",
  "INSERT INTO audit (seq, request) VALUES (1, 'created')",
];
const readReview = "SELECT version, winner FROM review WHERE id = 'shared-review'";
const readAudit = "SELECT seq, request FROM audit ORDER BY seq";

// Only fixed synthetic literals reach SQL. The unique audit key also deduplicates
// redelivery of the winning request after a response is lost.
function change(request, fail = false) {
  assert.ok(["failed", "left", "right", "independent"].includes(request));
  return [
    `UPDATE review SET version = 1, winner = '${request}' WHERE id = 'shared-review' AND version = 0`,
    `INSERT INTO audit (seq, request)
       SELECT 2, ${fail ? "NULL" : `'${request}'`} FROM review WHERE winner = '${request}'
       ON CONFLICT (seq) DO NOTHING`,
  ];
}

class Postgres {
  async sql(tenant, statement) {
    assert.ok(tenants.includes(tenant));
    const namespace = tenant.replace("-", "_");
    const { stdout } = await run("psql", [
      "-X", "--no-password", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", socket, "-p", port,
      "-U", "gefi", "-d", "gefi_storage_parity", "-c", `SET search_path TO ${namespace}; ${statement}`,
    ]);
    return stdout.trim();
  }

  async init(tenant) {
    await this.sql(tenant, `CREATE SCHEMA ${tenant.replace("-", "_")}`);
    await this.batch(tenant, [...schema, ...seed]);
  }

  async batch(tenant, statements) {
    await this.sql(tenant, `BEGIN; ${statements.join("; ")}; COMMIT`);
  }

  async read(tenant, query) {
    return JSON.parse(await this.sql(tenant, `SELECT COALESCE(json_agg(row), '[]') FROM (${query}) AS row`));
  }
}

const worker = `
import { DurableObject } from "cloudflare:workers";
export class TenantFixture extends DurableObject {
  batch(statements) {
    this.ctx.storage.transactionSync(() => {
      for (const statement of statements) this.ctx.storage.sql.exec(statement);
    });
  }
  read(sql) {
    return this.ctx.storage.sql.exec(sql).toArray();
  }
}
export default {fetch() { return new Response(null, {status: 404}); }};
`;

const persistence = await mkdtemp(join(tmpdir(), "gefi-storage-parity-"));
let runtime;

function startRuntime() {
  return new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: worker,
    compatibilityDate: "2026-04-01",
    durableObjects: { TENANT: { className: "TenantFixture", useSQLite: true } },
    isolatedResourcePersistencePath: persistence,
    resourcePersistencePath: persistence,
    d1Databases: { A: "synthetic-a", B: "synthetic-b" },
  }));
}

const d1 = {
  async db(tenant) {
    return runtime.getD1Database(tenant === tenants[0] ? "A" : "B");
  },
  async batch(tenant, statements) {
    const db = await this.db(tenant);
    await db.batch(statements.map(statement => db.prepare(statement)));
  },
  async read(tenant, query) {
    return (await (await this.db(tenant)).prepare(query).all()).results;
  },
};

const objects = {
  async stub(tenant) {
    const binding = await runtime.getDurableObjectNamespace("TENANT");
    return binding.get(binding.idFromName(tenant));
  },
  async batch(tenant, statements) {
    await (await this.stub(tenant)).batch(statements);
  },
  async read(tenant, query) {
    return (await this.stub(tenant)).read(query);
  },
};

const initialReview = [{ version: 0, winner: null }];
const initialAudit = [{ seq: 1, request: "created" }];
const measurements = [];
const engines = [["postgresql", new Postgres()], ["d1", d1], ["sqlite_durable_object", objects]];
const retained = new Map();
let checks = 0;

async function equal(actual, expected, label) {
  assert.deepEqual(await actual, expected, label);
  checks++;
}

try {
  runtime = startRuntime();
  for (const [engine, store] of engines) {
    const started = performance.now();
    for (const tenant of tenants) {
      if (store instanceof Postgres) await store.init(tenant);
      else await store.batch(tenant, [...schema, ...seed]);
    }
    await assert.rejects(store.batch(tenants[0], change("failed", true)), /not.null/i);
    checks++;
    await equal(store.read(tenants[0], readReview), initialReview, `${engine}: failed transaction rolls back review`);
    await equal(store.read(tenants[0], readAudit), initialAudit, `${engine}: failed transaction rolls back audit`);

    await Promise.all(["left", "right"].map(request => store.batch(tenants[0], change(request))));
    const winner = (await store.read(tenants[0], readReview))[0]?.winner;
    assert.ok(winner === "left" || winner === "right", `${engine}: one racing writer won`);
    checks++;
    const review = [{ version: 1, winner }];
    const audit = [...initialAudit, { seq: 2, request: winner }];
    await equal(store.read(tenants[0], readReview), review, `${engine}: one version increment`);
    await equal(store.read(tenants[0], readAudit), audit, `${engine}: one contiguous audit entry`);
    await equal(store.read(tenants[1], readReview), initialReview, `${engine}: tenant B retains its own same-id review`);
    await equal(store.read(tenants[1], readAudit), initialAudit, `${engine}: tenant B audit is unchanged`);
    await store.batch(tenants[1], change("independent"));
    await equal(store.read(tenants[0], readReview), review, `${engine}: tenant B write leaves A unchanged`);
    retained.set(engine, { winner, review, audit });
    measurements.push({ engine, fixtureMilliseconds: Math.round(performance.now() - started) });
  }

  await runtime.dispose();
  runtime = startRuntime();
  for (const [engine, store] of engines) {
    const { winner, review, audit } = retained.get(engine);
    await equal(store.read(tenants[0], readAudit), audit, `${engine}: read from fresh runtime or psql client`);
    await store.batch(tenants[0], change(winner));
    await equal(store.read(tenants[0], readReview), review, `${engine}: retry retains accepted review`);
    await equal(store.read(tenants[0], readAudit), audit, `${engine}: retry adds no audit entry`);
    await equal(store.read(tenants[1], readReview), [{ version: 1, winner: "independent" }],
      `${engine}: tenant B independent result survived`);
  }
  console.log(JSON.stringify({
    checks,
    node: process.version,
    miniflare: wranglerRequire("miniflare/package.json").version,
    wrangler: require("wrangler/package.json").version,
    postgresqlClient: (await run("psql", ["--version"])).stdout.trim(),
    measurements,
  }, null, 2));
} finally {
  try {
    await runtime?.dispose();
  } finally {
    await rm(persistence, { recursive: true, force: true });
  }
}
