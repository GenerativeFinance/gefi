import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql as raw } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

// PostgreSQL ends connections on a restart, a failover or an administrator's request. postgres.js 3.x then sent the
// transaction's remaining statements, its ROLLBACK included, on the closed connection. That stopped the process, or,
// once the pool had reconnected, wrote into whichever transaction used the connection next. The old connection's error
// was also delivered to that next user. packages/db/patches/postgres@3.4.10.patch stops all three. Synthetic data only.
const url = process.env.TEST_CONNECTION_LOSS_DATABASE_URL;

describe.skipIf(!url)("a PostgreSQL connection lost inside a transaction", () => {
  const table = `connection_loss_${randomUUID().replaceAll("-", "")}`;
  let admin: ReturnType<typeof postgres>, client: ReturnType<typeof postgres>;
  const rows = async () => (await admin<{ who: string }[]>`select who from ${admin(table)} order by who`).map(row => row.who);
  const end = async (pid: number) => { await admin`select pg_terminate_backend(${pid})`; };
  const outcome = (promise: PromiseLike<unknown>) => Promise.resolve(promise).then(() => "resolved", (error: { code?: string }) => error.code ?? String(error));

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    admin = postgres(url!, { max: 1 });
    await admin`create table ${admin(table)} (who text not null)`;
  });
  // One connection, so the next transaction must use the one that was lost.
  beforeEach(async () => { client = postgres(url!, { max: 1 }); await admin`truncate ${admin(table)}`; });
  afterEach(async () => { await client.end({ timeout: 1 }); });
  afterAll(async () => { await admin`drop table ${admin(table)}`; await admin.end({ timeout: 1 }); });

  it("rejects the transaction, keeps the process running and serves the next one", async () => {
    // Vitest reports an exception thrown from the driver's timer as an unhandled error and fails the run.
    const lost = client.begin(async tx => {
      const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      await tx`insert into ${tx(table)} values ('lost')`;
      const running = tx`select pg_sleep(10)`;
      running.catch(() => undefined);
      await end(row!.pid);
      await running;
    });
    // The server's own code when its last message was read before the close, the driver's otherwise.
    expect(["57P01", "CONNECTION_CLOSED"]).toContain(await outcome(lost));
    await sleep(50);
    await client.begin(tx => tx`insert into ${tx(table)} values ('next')`);
    expect(await rows()).toEqual(["next"]);
  });

  it("does not give the lost connection's error to the next query", async () => {
    for (let round = 0; round < 5; round++) {
      const [row] = await client<{ pid: number }[]>`select pg_backend_pid() as pid`;
      const running = outcome(client`select pg_sleep(10)`);
      await sleep(20);
      await end(row!.pid);
      expect(["57P01", "CONNECTION_CLOSED"]).toContain(await running);
      expect(await client`select 1 as ok`).toEqual([{ ok: 1 }]);
    }
  });

  it("refuses a late statement instead of running it in the next transaction", async () => {
    let resume!: () => void, late: Promise<string> | undefined;
    const paused = new Promise<void>(resolve => { resume = resolve; });
    let finished!: () => void;
    const attempted = new Promise<void>(resolve => { finished = resolve; });
    const lost = client.begin(async tx => {
      const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      await end(row!.pid);
      await paused;
      late = outcome(tx`insert into ${tx(table)} values ('late')`);
      await late;
      finished();
    });
    expect(await outcome(lost)).toBe("CONNECTION_CLOSED");
    await client.begin(async tx => {
      await tx`insert into ${tx(table)} values ('next')`;
      resume();
      await attempted;
    });
    expect(await late).toBe("CONNECTION_CLOSED");
    expect(await rows()).toEqual(["next"]);
  });

  it("refuses late statements through Drizzle and inside a savepoint", async () => {
    const db = drizzle(client);
    let resume!: () => void, finished!: () => void;
    const paused = new Promise<void>(resolve => { resume = resolve; }), attempted = new Promise<void>(resolve => { finished = resolve; });
    const late: string[] = [];
    const lost = db.transaction(tx => tx.transaction(async nested => {
      const [row] = await nested.execute<{ pid: number }>(raw`select pg_backend_pid() as pid`);
      await end(row!.pid);
      await paused;
      for (const each of [nested, tx]) late.push(await outcome(each.execute(raw`insert into ${raw.identifier(table)} values ('late')`)));
      finished();
    }));
    expect(await outcome(lost)).toBe("CONNECTION_CLOSED");
    await client.begin(async tx => {
      await tx`insert into ${tx(table)} values ('next')`;
      resume();
      await attempted;
    });
    expect(late).toHaveLength(2);
    expect(late).not.toContain("resolved");
    expect(await rows()).toEqual(["next"]);
  });

  it("settles statements that were still queued when the connection was lost", async () => {
    const settled: string[] = [];
    const lost = client.begin(async tx => {
      const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      const all = Array.from({ length: 5 }, () => outcome(tx`select pg_sleep(${10}::float8)`));
      await sleep(50);
      await end(row!.pid);
      settled.push(...await Promise.all(all));
    });
    expect(await outcome(lost)).toBe("CONNECTION_CLOSED");
    await expect.poll(() => settled).toEqual(Array(5).fill("CONNECTION_CLOSED"));
  });
});
