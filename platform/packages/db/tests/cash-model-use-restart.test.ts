// #2308: a new process and a restarted PostgreSQL still refuse the version that cash-model-use.test.ts left suspended.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { cashApp, headersOf, pausableProducer, registerOf, requestOf, ROUTES, type CashModel } from "./cash-model-use-fixture.js";
import { testClock } from "./model-use-fixture.js";

const url = process.env.TEST_CASH_MODEL_USE_DATABASE_URL, handoffPath = process.env.TEST_CASH_MODEL_USE_HANDOFF;

describe.skipIf(!url || !handoffPath)("cash runs under the model-use register after a PostgreSQL restart", () => {
  let repository: Repository;
  beforeAll(() => {
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
  });
  afterAll(async () => { await repository?.close(); });

  it("refuses new runs, returns the recorded one and calculates again once the version is reinstated", async () => {
    const kept = JSON.parse(readFileSync(handoffPath!, "utf8")) as { model: CashModel; useId: string; recorded: { runId: string }; aheadMs: number; key: string };
    const clock = testClock(kept.aheadMs), cash = pausableProducer(), app = cashApp(repository, cash.producer, clock.now);
    const post = async (route: string, key: string) => {
      const response = await app.request(route, { method: "POST", headers: { ...headersOf("admin"), "Idempotency-Key": key }, body: JSON.stringify(requestOf(kept.model)) });
      return { status: response.status, body: await response.json() };
    };
    for (const route of ROUTES) {
      expect(await post(route, kept.key)).toEqual({ status: 409, body: { error: "model_version_suspended" } });
      expect(await post(route, "before-restart")).toEqual({ status: 200, body: kept.recorded });
    }
    expect(await (await app.request(`${ROUTES[0]}/${kept.recorded.runId}`, { headers: headersOf("admin") })).json()).toEqual(kept.recorded);
    expect(cash.calls).toBe(0);
    await registerOf(repository, clock).reinstate(kept.useId);
    expect((await post(ROUTES[0], kept.key)).status).toBe(200);
  });
});
