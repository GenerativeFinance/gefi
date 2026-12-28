import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { CONNECTION_LIMITS, connectionLimits, databaseBusy } from "./connection-limits";
import { postgresRepository } from "./repository";
import { postgresTenantClient } from "./tenant-client";

const url = process.env.TEST_CONNECTION_LIMITS_DATABASE_URL;

describe("connection limits", () => {
  it("cannot be switched off", () => {
    for (const waitForLock of [0, -1, 1.5, Number.NaN]) expect(() => connectionLimits({ ...CONNECTION_LIMITS, waitForLock })).toThrow("invalid_connection_limits");
  });
  it("calls only a wait or statement that ran out busy", () => {
    expect([{ code: "55P03" }, { code: "57014" }, { code: "23505" }, new Error("x"), null, undefined].map(databaseBusy)).toEqual([true, true, false, false, false, false]);
  });
});

describe.skipIf(!url)("connection limits on PostgreSQL (dedicated *_test database)", () => {
  const tenant = randomUUID(), limits = { waitForLock: 500, statement: 2_000, idleInTransaction: 1_500 };
  let sql: ReturnType<typeof postgres>;
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("TEST_CONNECTION_LIMITS_DATABASE_URL must use a dedicated *_test database");
    sql = postgres(url!, { onnotice: () => {} });
    await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values (${tenant},'Limits','limits')`;
  }, 60_000);
  afterAll(async () => { await sql?.end(); });

  it("frees the institution from a stopped transaction, stores nothing of it, and tells others to retry meanwhile", async () => {
    // Two repositories stand for two API processes.
    const stopped = postgresRepository(url!, limits), other = postgresRepository(url!, limits);
    let begun!: () => void;
    const holding = new Promise<void>(resolve => { begun = resolve; });
    const held = stopped.transaction(tenant, async state => {
      state.models.push({ id: randomUUID(), organizationId: tenant, name: "Never stored", description: null, createdAt: new Date() } as never);
      begun();
      await new Promise(() => {});
    }).then(() => "stored", () => "ended");
    await holding;
    const refused = await other.transaction(tenant, async () => "served").catch((error: unknown) => error);
    expect(databaseBusy(refused)).toBe(true);
    expect(await held).toBe("ended");
    expect(await other.transaction(tenant, async state => state.models.length)).toBe(0);
    // The repository whose connection was closed opens a new one.
    expect(await stopped.transaction(tenant, async () => "served")).toBe("served");
    await Promise.all([stopped.close(), other.close()]);
  }, 20_000);

  it("ends a statement that runs too long, and opens every tenant connection with the limits", async () => {
    const client = postgresTenantClient(url!);
    const [row] = await client.transaction(tenant, sql => sql`select current_setting('lock_timeout') as lock, current_setting('statement_timeout') as statement, current_setting('idle_in_transaction_session_timeout') as idle`);
    expect(row).toEqual({ lock: "15s", statement: "30s", idle: "30s" });
    const slow = await client.transaction(tenant, async sql => { await sql`set local statement_timeout = 200`; return sql`select pg_sleep(5)`; }).catch((error: unknown) => error);
    expect(databaseBusy(slow)).toBe(true);
    await client.close();
  }, 20_000);
});
