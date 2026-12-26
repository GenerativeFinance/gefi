// #1519 local measurements. They compare engines on one machine; they are not hosted latency, cost or capacity.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { appendAuditEvent, verifyAuditChain, type StoredAuditEvent } from "../../packages/audit-events/src/index.js";
import type { MemoryStore } from "../../packages/db/src/index.js";
import type { Repository } from "../../packages/db/src/repository.js";
import { candidateRepository, StoreError } from "./repository.mjs";
import { ENGINES, openRepository, prepareReference, PROJECT, referenceUrl, sha256, startWorkerd, TENANTS, versions, type EngineName } from "./engines.mjs";

const EVENTS = [500, 5_000], ROUNDS = 30, WRITERS = 20, ARTIFACT_MIB = [0.5, 3, 9];
const [tenant, spare] = TENANTS, bin = process.env.GEFI_PARITY_PG_BIN;
assert.ok(bin?.startsWith("/"), "GEFI_PARITY_PG_BIN must name the PostgreSQL bin directory");
const url = referenceUrl(), restoredUrl = url.replace(/([^/]+)$/, "$1_restored");
const setup = await prepareReference(url), persistence = await mkdtemp(join(tmpdir(), "gefi-parity-")), other = await mkdtemp(join(tmpdir(), "gefi-parity-restore-"));
let workerd = startWorkerd(persistence);
const timed = async <T,>(work: () => Promise<T>): Promise<[number, T]> => { const start = performance.now(); const value = await work(); return [Math.round((performance.now() - start) * 10) / 10, value]; };
const percentile = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * share) - 1]!;
const add = (state: MemoryStore) => appendAuditEvent(state, { organizationId: tenant.org, actorId: tenant.user, kind: "model.viewed", subjectType: "model", subjectId: "synthetic", payload: { note: "x".repeat(200) } });
const open = (engine: EngineName) => openRepository(engine, setup.appUrl, (path, body) => workerd.send(path, body), setup.reference);
/** Peak resident memory of this process's workerd children, from the kernel's high-water mark. */
async function workerdPeakMib() {
  let peak = 0;
  for (const pid of (await readdir("/proc")).filter(name => /^\d+$/.test(name))) {
    const status = await readFile(`/proc/${pid}/status`, "utf8").catch(() => "");
    if (/^Name:\s+workerd/m.test(status) && status.includes(`PPid:\t${process.pid}\n`)) peak = Math.max(peak, Number(/VmHWM:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024);
  }
  return peak ? Math.round(peak) : null;
}
const report: Record<string, unknown>[] = [];
try {
  let repository: Repository = open("postgresql");
  const provisioned = await repository.transaction(tenant.org, async state => structuredClone(state));
  const provisionedSpare = await repository.transaction(spare.org, async state => structuredClone(state));
  await repository.close();
  for (const engine of ENGINES) {
    if (engine !== "postgresql") await candidateRepository(engine, (path, body) => workerd.send(path, body), setup.reference).provision(tenant.org, provisioned);
    let stored = 0;
    for (const events of EVENTS) {
      repository = open(engine);
      for (; stored < events; stored += 500) await repository.transaction(tenant.org, async state => { for (let i = 0; i < 500; i++) add(state); });
      await repository.close();
      // Cold: a new workerd process, or a new PostgreSQL connection pool. The PostgreSQL server keeps its cache.
      if (engine !== "postgresql") { await workerd.stop(); workerd = startWorkerd(persistence); await workerd.send(`/memory/${tenant.org}/begin`, {}); }
      repository = open(engine);
      const [cold] = await timed(() => repository.transaction(tenant.org, async () => {}));
      const reads: number[] = [], writes: number[] = [];
      for (let i = 0; i < ROUNDS; i++) {
        reads.push((await timed(() => repository.transaction(tenant.org, async () => {})))[0]);
        writes.push((await timed(() => repository.transaction(tenant.org, async state => { add(state); })))[0]);
      }
      const [burst] = await timed(() => Promise.all(Array.from({ length: WRITERS }, () => repository.transaction(tenant.org, async state => { add(state); }))));
      const chain = verifyAuditChain(await repository.transaction(tenant.org, async state => state.auditEvents as StoredAuditEvent[]));
      assert.deepEqual([chain.ok, chain.intactThrough], [true, (stored += ROUNDS + WRITERS)]);
      const bytes = engine === "postgresql" ? Number((await setup.sql`select sum(pg_total_relation_size(c.oid)) as bytes from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`)[0]!.bytes)
        : await candidateRepository(engine, (path, body) => workerd.send(path, body), setup.reference).size(tenant.org);
      report.push({ engine, auditEvents: stored, coldMs: cold, readP50Ms: percentile(reads, 0.5), readP95Ms: percentile(reads, 0.95),
        writeP50Ms: percentile(writes, 0.5), writeP95Ms: percentile(writes, 0.95), concurrentWriters: WRITERS, concurrentTotalMs: burst, storedMib: Math.round(bytes / 1024 / 102.4) / 10,
        workerdPeakMib: engine === "postgresql" ? null : await workerdPeakMib() });
      await repository.close();
    }

    // Artifacts go to the second organisation, so every engine restores the same rows of the first one.
    repository = open(engine);
    const model = spare.org.replace(/^c1519000/, "c1519001"), artifacts: Record<string, string> = {};
    if (engine !== "postgresql") await candidateRepository(engine, (path, body) => workerd.send(path, body), setup.reference).provision(spare.org, provisionedSpare);
    await repository.transaction(spare.org, async state => { state.models.push({ id: model, organizationId: spare.org, projectId: PROJECT, name: "Synthetic", version: 1, status: "draft", contentHash: "0".repeat(64), createdAt: new Date(), updatedAt: new Date() }); });
    for (const [index, mib] of ARTIFACT_MIB.entries()) {
      const content = "a".repeat(mib * 1024 * 1024);
      artifacts[`${mib} MiB`] = await repository.transaction(spare.org, async state => { state.artifacts.push({ id: randomUUID(), organizationId: spare.org, modelId: model, modelVersion: index + 1,
        kind: "version_snapshot", content, sha256: sha256(content), mediaType: "application/json", createdBy: spare.user, createdAt: new Date() }); })
        .then(() => "stored", error => error instanceof StoreError ? error.code : `refused by ${error.constraint_name ?? error.message}`);
    }
    report.push({ engine, oneArtifactRow: artifacts });

    // Restore into an empty store, then prove it: same rows, intact chain, and the next write is accepted.
    const source = await repository.transaction(tenant.org, async state => structuredClone(state));
    let restoreWorkerd: ReturnType<typeof startWorkerd> | undefined, copy: Repository;
    const [restoreMs] = await timed(async () => {
      if (engine === "postgresql") {
        const dump = join(other, "reference.dump");
        execFileSync(join(bin!, "pg_dump"), ["-Fc", "-f", dump, url]);
        execFileSync(join(bin!, "createdb"), ["--maintenance-db", url, new URL(restoredUrl).pathname.slice(1)]);
        execFileSync(join(bin!, "pg_restore"), ["-d", restoredUrl, dump]);
      } else {
        restoreWorkerd = startWorkerd(join(other, engine));
        await candidateRepository(engine, restoreWorkerd.send, setup.reference).provision(tenant.org, source);
      }
    });
    copy = openRepository(engine, Object.assign(new URL(restoredUrl), { username: "gefi_app" }).href, restoreWorkerd?.send ?? workerd.send, setup.reference);
    const restored = await copy.transaction(tenant.org, async state => structuredClone(state));
    assert.deepEqual(restored, source, engine);
    await copy.transaction(tenant.org, async state => { add(state); });
    const chain = verifyAuditChain(await copy.transaction(tenant.org, async state => state.auditEvents as StoredAuditEvent[]));
    assert.deepEqual([chain.ok, chain.intactThrough], [true, stored + 1]);
    report.push({ engine, restore: engine === "postgresql" ? "pg_dump and pg_restore" : "rows re-imported by this fixture", restoreMs, rowsEqual: true, chainIntact: true, nextWriteAccepted: true });
    await copy.close();
    await restoreWorkerd?.stop();
    if (engine === "postgresql") execFileSync(join(bin!, "dropdb"), ["--maintenance-db", url, new URL(restoredUrl).pathname.slice(1)]);
    await repository.close();
  }
  const regional = startWorkerd(join(other, "regional"), { jurisdiction: "eu" });
  report.push({ jurisdiction: "eu", localRuntime: await regional.send(`/durable-object/${tenant.org}/identity`, {}).then(result => result.body, error => String(error.message).slice(0, 160)) });
  await regional.stop();
  console.log(JSON.stringify({ measuredAt: new Date().toISOString(), cpus: cpus().length, ...versions, postgresql: (await setup.sql`show server_version`)[0]!.server_version, rounds: ROUNDS, report }, null, 1));
} finally {
  await workerd.stop();
  await setup.sql.end();
  await Promise.all([persistence, other].map(path => rm(path, { recursive: true, force: true })));
}
