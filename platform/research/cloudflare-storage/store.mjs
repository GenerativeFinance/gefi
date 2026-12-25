// Disposable candidate store for #1519. Runs in workerd only; nothing on the platform imports it.
// One tenant per SQLite Durable Object, or one tenant per D1 database. Both run the statements below.
import { DurableObject } from "cloudflare:workers";

const refuse = (when, reason) => `SELECT RAISE(ABORT, '${reason}') WHERE ${when}`;
const schema = immutable => [
  "CREATE TABLE row (tbl TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL CHECK (json_valid(body)), PRIMARY KEY (tbl, id))",
  "CREATE TABLE meta (one INTEGER PRIMARY KEY CHECK (one = 1), organization TEXT NOT NULL, migration TEXT NOT NULL, revision INTEGER NOT NULL, lease TEXT, lease_until INTEGER)",
  "CREATE TABLE immutable (tbl TEXT PRIMARY KEY)",
  // A failed CHECK is the only way to abort a D1 batch from inside it.
  "CREATE TABLE fence (lease_held INTEGER NOT NULL CHECK (lease_held = 1))",
  `CREATE TRIGGER row_delete BEFORE DELETE ON row BEGIN SELECT RAISE(ABORT, 'store_delete_refused'); END`,
  `CREATE TRIGGER row_update BEFORE UPDATE ON row BEGIN
     ${refuse("OLD.tbl IN (SELECT tbl FROM immutable)", "store_row_immutable")};
     ${refuse("NEW.tbl <> OLD.tbl OR NEW.id <> OLD.id", "store_row_identity_changed")};
     ${refuse("json_extract(NEW.body, '$.organizationId') <> (SELECT organization FROM meta)", "store_row_outside_tenant")}; END`,
  `CREATE TRIGGER row_insert BEFORE INSERT ON row BEGIN
     ${refuse("json_extract(NEW.body, '$.organizationId') <> (SELECT organization FROM meta)", "store_row_outside_tenant")}; END`,
  // Stricter than migration 0038, which refuses a repeated sequence but leaves a gap for the verifier to find.
  `CREATE TABLE audit_tail (one INTEGER PRIMARY KEY CHECK (one = 1), sequence INTEGER NOT NULL, hash TEXT NOT NULL)`,
  `INSERT INTO audit_tail VALUES (1, 0, '${"0".repeat(64)}')`,
  `CREATE TRIGGER audit_insert BEFORE INSERT ON row WHEN NEW.tbl = 'auditEvents' BEGIN
     ${refuse("json_extract(NEW.body, '$.sequence') IS NOT (SELECT sequence + 1 FROM audit_tail) OR json_extract(NEW.body, '$.previousHash') IS NOT (SELECT hash FROM audit_tail)", "store_audit_chain_broken")};
     UPDATE audit_tail SET sequence = json_extract(NEW.body, '$.sequence'), hash = json_extract(NEW.body, '$.hash'); END`,
  ...immutable.map(tbl => ["INSERT INTO immutable (tbl) VALUES (?)", tbl]),
];
const insert = row => ["INSERT INTO row (tbl, id, body) VALUES (?, ?, ?)", row.tbl, row.id, JSON.stringify(row.body)];

/** `batch` applies every statement or none. `all` returns rows. */
async function operate(store, tenant, op, input) {
  if (op === "provision") {
    await store.batch([...schema(input.immutable),
      ["INSERT INTO meta (one, organization, migration, revision) VALUES (1, ?, ?, 0)", tenant, input.migration], ...input.rows.map(insert)]);
    return { status: 201, body: {} };
  }
  const [table] = await store.all("SELECT 1 AS found FROM sqlite_master WHERE name = 'meta'");
  if (!table) return { status: 404, body: { error: "tenant_not_provisioned" } };
  if (op === "begin") {
    // The lease replaces PostgreSQL's advisory lock: one unit of work per tenant, taken before the rows are read.
    const now = Date.now();
    const [held] = await store.all(
      "UPDATE meta SET lease = ?, lease_until = ? WHERE lease IS NULL OR lease_until <= ? RETURNING revision", input.lease, now + input.leaseMs, now);
    if (!held) return { status: 409, body: { error: "tenant_busy" } };
    return { status: 200, body: { revision: held.revision, rows: await store.all("SELECT tbl, id, body FROM row") } };
  }
  if (op === "release") {
    await store.batch([["UPDATE meta SET lease = NULL, lease_until = NULL WHERE lease = ?", input.lease]]);
    return { status: 200, body: {} };
  }
  if (op === "commit") {
    // The lease is checked again in the same transaction, so work that outlived its lease cannot publish.
    await store.batch([
      ["INSERT INTO fence SELECT COALESCE((SELECT lease = ? AND revision = ? FROM meta), 0)", input.lease, input.revision],
      "DELETE FROM fence",
      ...input.inserts.map(insert),
      ...input.updates.map(row => ["UPDATE row SET body = ? WHERE tbl = ? AND id = ?", JSON.stringify(row.body), row.tbl, row.id]),
      "UPDATE meta SET revision = revision + 1, lease = NULL, lease_until = NULL",
    ]);
    return { status: 200, body: {} };
  }
  if (op === "status") return { status: 200, body: (await store.all("SELECT organization, migration, revision FROM meta"))[0] };
  if (op === "size") return { status: 200, body: { bytes: await store.size() } };
  return { status: 404, body: { error: "unknown_operation" } };
}
async function answer(store, tenant, op, request) {
  try {
    const { status, body } = await operate(store, tenant, op, await request.json());
    return Response.json(body, { status });
  } catch (error) {
    const text = String(error?.message ?? error);
    const code = /store_[a-z_]+/.exec(text)?.[0] ?? (text.includes("lease_held") ? "lease_lost"
      : /too big|TOOBIG/i.test(text) ? "store_value_too_large" : /UNIQUE/.test(text) ? "store_row_exists" : "store_failed");
    return Response.json({ error: code, detail: text }, { status: 422 });
  }
}
const parts = statement => typeof statement === "string" ? [statement] : statement;

export class TenantStore extends DurableObject {
  async fetch(request) {
    const [, , tenant, op] = new URL(request.url).pathname.split("/");
    const { storage } = this.ctx;
    if (op === "identity") return Response.json({ jurisdiction: this.ctx.id.jurisdiction ?? null });
    return answer({
      all: async (sql, ...bound) => storage.sql.exec(sql, ...bound).toArray(),
      batch: async statements => storage.transactionSync(() => { for (const s of statements) storage.sql.exec(...parts(s)); }),
      size: async () => storage.sql.databaseSize,
    }, tenant, op, request);
  }
}
const d1Store = db => ({
  all: async (sql, ...bound) => (await db.prepare(sql).bind(...bound).all()).results,
  batch: async statements => { await db.batch(statements.map(s => { const [sql, ...bound] = parts(s); return db.prepare(sql).bind(...bound); })); },
  size: async () => (await db.prepare("SELECT 1").all()).meta.size_after,
});
export default {
  async fetch(request, env) {
    const [, engine, tenant, op] = new URL(request.url).pathname.split("/");
    if (engine === "durable-object") {
      const namespace = env.JURISDICTION ? env.TENANT.jurisdiction(env.JURISDICTION) : env.TENANT;
      return namespace.get(namespace.idFromName(tenant)).fetch(request);
    }
    // One database per tenant needs one binding per tenant, so a new tenant needs a new deployment.
    const db = env[`D1_${tenant.replaceAll("-", "_")}`];
    if (engine !== "d1" || !db) return Response.json({ error: "store_binding_missing" }, { status: 503 });
    return answer(d1Store(db), tenant, op, request);
  },
};
