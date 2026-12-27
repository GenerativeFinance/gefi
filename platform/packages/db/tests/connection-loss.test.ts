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

  it.each(["commit", "rollback"])("refuses a statement sent after %s, while the next transaction has the connection", async ending => {
    let resume!: () => void;
    const paused = new Promise<void>(resolve => { resume = resolve; });
    let late!: Promise<string>;
    const first = outcome(client.begin(async tx => {
      await tx`insert into ${tx(table)} values ('first')`;
      late = paused.then(() => outcome(tx`insert into ${tx(table)} values ('late')`));
      if (ending === "rollback") throw Object.assign(new Error("no"), { code: "ROLLED_BACK" });
    }));
    expect(await first).toBe(ending === "commit" ? "resolved" : "ROLLED_BACK");
    await client.begin(async tx => {
      await tx`insert into ${tx(table)} values ('next')`;
      resume();
      expect(await late).toBe("TRANSACTION_ENDED");
    });
    expect(await rows()).toEqual(ending === "commit" ? ["first", "next"] : ["next"]);
  });

  it("keeps overlapping transactions whole while their connections are being ended", async () => {
    const pool = postgres(url!, { max: 3 }), stress = `${table}_stress`, late: Promise<void>[] = [];
    await admin`create table ${admin(stress)} (owner int not null, late boolean not null, xid xid8 not null default pg_current_xact_id())`;
    const settled = { committed: new Set<number>(), failed: 0 };
    let stop = false;
    const ender = (async () => {
      while (!stop) {
        await sleep(15 + Math.random() * 25);
        await admin`select pg_terminate_backend(pid) from pg_stat_activity
          where datname = current_database() and query like ${`%${stress}%`} and pid <> pg_backend_pid() order by random() limit 1`;
      }
    })();
    const run = (owner: number) => pool.begin(async tx => {
      // Work the callback does not wait for: it goes on after the transaction ended or lost its connection.
      late.push((async () => {
        for (let turn = 0; turn < 10; turn++) {
          await sleep(10);
          await outcome(tx`insert into ${tx(stress)} (owner, late) values (${owner}, true)`);
        }
      })());
      for (let row = 0; row < 5; row++) {
        await tx`insert into ${tx(stress)} (owner, late) values (${owner}, false)`;
        await sleep(Math.random() * 8);
      }
    }).then(() => { settled.committed.add(owner); }, () => { settled.failed++; });
    for (let batch = 0; batch < 20; batch++) await Promise.all(Array.from({ length: 6 }, (_, turn) => run(batch * 6 + turn)));
    stop = true;
    await Promise.all([ender, ...late]);
    const stored = await admin<{ owner: number; own: number; transactions: number }[]>`
      select owner, count(*) filter (where not late)::int as own, count(distinct xid)::int as transactions from ${admin(stress)} group by owner`;
    const mixed = await admin`select xid from ${admin(stress)} group by xid having count(distinct owner) > 1`;
    await pool.end({ timeout: 1 });
    await admin`drop table ${admin(stress)}`;
    // An owner outside `committed` can still be stored: its connection may end after PostgreSQL commits and before the
    // driver hears of it. What is stored must be whole, and from its own transaction only.
    expect(settled.failed).toBeGreaterThan(5);
    expect(stored.filter(({ own, transactions }) => own !== 5 || transactions !== 1)).toEqual([]);
    expect(mixed).toHaveLength(0);
    expect([...settled.committed].filter(owner => !stored.some(each => each.owner === owner))).toEqual([]);
  }, 30_000);
});
