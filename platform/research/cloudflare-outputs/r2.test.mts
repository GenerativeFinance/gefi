// #1525: the storage contract of `output-store.ts` against real local R2 (workerd). No account, no public bucket, synthetic bytes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { r2Objects } from "./r2.mjs";

const cloudflare = createRequire(new URL("../../../infrastructure/cloudflare/package.json", import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = createRequire(cloudflare.resolve("wrangler/package.json"))("miniflare");
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const tenant = `${sha256("tenant")}/`, key = (attempt: string, bytes: Uint8Array) => `${tenant}${sha256(attempt)}/${sha256(bytes)}`;
const script = readFileSync(new URL("./objects.mjs", import.meta.url), "utf8"), options = { modules: true, script, compatibilityDate: "2026-04-01" };
let runtime: any, unbound: any;
const over = (worker: () => any) => r2Objects((path, init) => worker().dispatchFetch(`http://objects.internal${path}`, init));
const objects = over(() => runtime);

before(async () => {
  runtime = new Miniflare(convertV4MiniflareOptions({ ...options, r2Buckets: ["OUTPUTS"], bindings: { PAGE_SIZE: 2 } }));
  unbound = new Miniflare(convertV4MiniflareOptions(options));
  await Promise.all([runtime.ready, unbound.ready]);
});
after(() => Promise.all([runtime?.dispose(), unbound?.dispose()]));

test("a key is created once, also by twenty writers at the same time", async () => {
  const bytes = Buffer.from("one"), name = key("race", bytes);
  const created = await Promise.all(Array.from({ length: 20 }, () => objects.create(name, bytes)));
  assert.equal(created.filter(Boolean).length, 1);
  assert.deepEqual(Buffer.from((await objects.read(name))!), bytes);
});

test("a read before the upload does not hide the object afterwards", async () => {
  const bytes = Buffer.from("late"), name = key("negative", bytes);
  assert.equal(await objects.read(name), null);
  assert.equal(await objects.create(name, bytes), true);
  assert.deepEqual(Buffer.from((await objects.read(name))!), bytes);
});

test("bytes that do not match the digest in the key are never stored", async () => {
  const name = key("wrong", Buffer.from("expected"));
  await assert.rejects(objects.create(name, Buffer.from("different")), /output_storage_unavailable/);
  assert.equal(await objects.read(name), null);
});

test("a listing covers every page of one tenant, and a removed object is gone", async () => {
  const other = `${sha256("other tenant")}/${sha256("a")}/${sha256("x")}`;
  assert.equal(await objects.create(other, Buffer.from("x")), true);
  const names: string[] = [];
  for (const value of ["p1", "p2", "p3", "p4", "p5"]) { names.push(key("pages", Buffer.from(value))); await objects.create(names.at(-1)!, Buffer.from(value)); }
  const listed = await objects.list(tenant);
  assert.deepEqual(listed.map(object => object.key).filter(name => names.includes(name)).sort(), [...names].sort());
  assert.ok(listed.every(object => object.key.startsWith(tenant) && Math.abs(Date.now() - object.createdAt) < 60_000));
  await objects.remove(names[0]!);
  await objects.remove(names[0]!);
  assert.equal(await objects.read(names[0]!), null);
});

test("other keys, a listing of the whole bucket and a missing binding are refused", async () => {
  for (const path of ["/", "/readme.txt", "/?prefix=", `/${tenant}..%2F${sha256("a")}`]) {
    assert.equal((await runtime.dispatchFetch(`http://objects.internal${path}`)).status, 422, path);
  }
  await assert.rejects(over(() => unbound).read(key("any", Buffer.from("any"))), /output_storage_unavailable/);
});
