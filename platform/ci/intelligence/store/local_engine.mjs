// A bridge from JSON lines on stdin to D1 and R2 in the local Workers runtime (#1620, #1621). Used by local_engine.py.
// Everything is in memory on this machine: no account, credential, remote binding or persisted file.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const web = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const wrangler = createRequire(web.resolve("wrangler/package.json"));
const folder = mkdtempSync(join(tmpdir(), "gefi-local-engine-"));
const configPath = join(folder, "wrangler.json");
writeFileSync(configPath, JSON.stringify({ name: "local-engine", compatibility_date: "2026-11-01",
  d1_databases: [{ binding: "DB", database_name: "local", database_id: "local" }],
  r2_buckets: [{ binding: "BLOBS", bucket_name: "local" }] }));
const runtime = await web("wrangler").getPlatformProxy({ configPath, persist: false, remoteBindings: false, envFiles: [] });
const { DB: db, BLOBS: blobs } = runtime.env;

const operations = {
  versions: async () => ({ wrangler: wrangler("./package.json").version, miniflare: wrangler("miniflare/package.json").version,
    workerd: createRequire(wrangler.resolve("miniflare"))("workerd/package.json").version }),
  // One D1 batch is one transaction: a failed statement undoes the whole batch.
  batch: async ({ statements }) => (await db.batch(statements.map(([sql, ...values]) => db.prepare(sql).bind(...values)))).map(r => r.results),
  put: async ({ key, data, sha256 }) => (await blobs.put(key, Buffer.from(data, "base64"),
    { onlyIf: { etagDoesNotMatch: "*" }, sha256 })) !== null,
  get: async ({ key }) => { const found = await blobs.get(key); return found && Buffer.from(await found.arrayBuffer()).toString("base64"); },
  head: async ({ key }) => (await blobs.head(key))?.size ?? null,
};

for await (const line of createInterface({ input: process.stdin })) {
  const { id, op, ...input } = JSON.parse(line);
  // Requests run concurrently, so a test can race two writers. The reply carries the request's id.
  operations[op](input).then(value => reply({ id, value }), error => reply({ id, error: String(error?.message ?? error) }));
}
await runtime.dispose();
rmSync(folder, { recursive: true, force: true });

function reply(message) { process.stdout.write(JSON.stringify(message) + "\n"); }
