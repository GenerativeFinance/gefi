// #2308: the model-use register also stops cash runs, through the application role without BYPASSRLS. Synthetic data only.
// scripts/test-model-use.sh runs this file, restarts the server and runs cash-model-use-restart.test.ts on what it left.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { admitCashModel, cashApp, headersOf, OTHER, pausableProducer, provisionCash, registerOf, requestOf, ROUTES, USE, withdrawData,
  type CashModel } from "./cash-model-use-fixture.js";
import { admitVersion, INSURER, LENDER, PROJECT, provision, testClock, type Person } from "./model-use-fixture.js";

const url = process.env.TEST_CASH_MODEL_USE_DATABASE_URL;
const [runs, tool] = ROUTES;
const name = (route: string) => route === tool ? "tool" : "runs";

describe.skipIf(!url)("cash runs under the model-use register on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, app: ReturnType<typeof cashApp>, register: ReturnType<typeof registerOf>;
  const clock = testClock(), cash = pausableProducer();
  // The API's own clock. A test can hold it at one instant.
  let held: Date | undefined;

  type Options = { route?: string; projectId?: string; input?: object; person?: Person; organizationId?: string };
  async function post(model: CashModel, key: string, { route = runs, projectId, input, person = "admin", organizationId }: Options = {}) {
    const response = await app.request(route, { method: "POST", headers: { ...headersOf(person, organizationId), "Idempotency-Key": key },
      body: JSON.stringify(requestOf(model, projectId, input)) });
    return { status: response.status, body: await response.json() };
  }
  const get = (path: string, person: Person = "admin") => app.request(path, { headers: headersOf(person) });
  const refused = (reason: string) => ({ status: 409, body: { error: reason } });
  /** Every row a cash run or replay can leave behind. */
  const stored = async () => (await admin`select (select count(*) from domain_cash_runs)::int as runs, (select count(*) from domain_run_manifests)::int as manifests,
    (select count(*) from domain_run_attempts)::int as attempts, (select count(*) from domain_run_outputs)::int as outputs,
    (select count(*) from domain_experiment_plans)::int as plans, (select count(*) from domain_experiment_results)::int as results,
    (select count(*) from artifacts)::int as artifacts, (select count(*) from audit_events where kind like 'financial.cash.%')::int as audited`)[0]!;
  /** A cash model whose version has one validated use. */
  async function governed(projects?: string[], days?: number) {
    const model = await admitCashModel(repository, admin, cash.producer, projects);
    const useId = await register.registerUse(model.versionId);
    return { model, useId, reviewBy: await register.validate(useId, days) };
  }
  /** Starts a request, does `meanwhile` while its calculation is running, then lets it finish. */
  async function during<T>(request: () => Promise<T>, meanwhile: () => unknown) {
    const { reached, release } = cash.pause(), answer = request();
    // A request that never reaches the calculation settles first; it must not leave the test waiting.
    await Promise.race([reached, answer]);
    await meanwhile();
    release();
    return answer;
  }

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    await provisionCash(admin);
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
    register = registerOf(repository, clock);
    app = cashApp(repository, cash.producer, () => held ?? clock.now());
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), admin?.end()]); });

  it("runs as an application role that cannot bypass row-level security", async () => {
    const connection = postgres(url!, { max: 1 });
    try {
      expect(await connection`select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user`)
        .toEqual([{ name: "gefi_app", rolsuper: false, rolbypassrls: false }]);
    } finally { await connection.end(); }
  });

  it("finds the governing use by the project's exact version id and never by the catalogue version's name", async () => {
    const model = await admitCashModel(repository, admin, cash.producer);
    // A version that nobody validated a use for depends on its admission alone, as before.
    const first = await post(model, "unvalidated-1");
    expect(first).toMatchObject({ status: 200, body: { manifest: { body: { modelVersionId: model.versionId } } } });
    const useId = await register.registerUse(model.versionId);
    expect((await post(model, "unvalidated-2")).status).toBe(200);

    // A finding on the catalogue version says nothing about this registry version, even though both calculate runway.
    await admitVersion(repository, LENDER, "runway-1_0_0", [USE], "deterministic");
    const catalogueUse = await register.registerUse("runway-1_0_0");
    await register.validate(catalogueUse);
    await register.suspend(catalogueUse);
    expect((await post(model, "catalogue-suspended")).status).toBe(200);

    await register.validate(useId);
    expect((await post(model, "validated")).status).toBe(200);
    await register.suspend(useId);
    expect(await post(model, "suspended")).toEqual(refused("model_version_suspended"));
  });

  it("refuses a suspended version on both routes before the calculation and keeps recorded results readable", async () => {
    const { model, useId } = await governed([PROJECT, OTHER]);
    const recorded = await post(model, "recorded");
    expect(recorded.status).toBe(200);
    const version = `/v1/projects/${PROJECT}/model-registry/${model.versionId}`;
    expect(await (await get(version)).json()).toMatchObject({ exactCash: { status: "available" } });
    await register.suspend(useId);
    const calls = cash.calls, before = await stored();
    for (const route of ROUTES) expect(await post(model, `new-${name(route)}`, { route })).toEqual(refused("model_version_suspended"));
    expect(await (await get(version)).json()).toMatchObject({ exactCash: { status: "blocked", reason: "model_version_suspended" } });

    // The same key returns the recorded run, on either route. The key with another input stays a conflict.
    for (const route of ROUTES) expect(await post(model, "recorded", { route })).toEqual(recorded);
    expect(await post(model, "recorded", { input: { openingCashMinor: "2000" } })).toEqual(refused("idempotency_conflict"));
    const { runId, artifact } = recorded.body;
    expect(await (await get(`${runs}/${runId}`)).json()).toEqual(recorded.body);
    for (const path of [artifact.uri, `${runs}/${runId}/historical`]) expect((await get(path)).status, path).toBe(200);
    expect([cash.calls - calls, await stored()]).toEqual([0, before]);

    // The other project has the same local ids and no finding of its own.
    expect((await post(model, "other-project", { projectId: OTHER })).status).toBe(200);
    expect(cash.calls - calls).toBe(1);

    await register.reinstate(useId);
    expect((await post(model, `new-${name(runs)}`)).status).toBe(200);
  });

  it("stores nothing when the version is suspended during the calculation, and the same key works after reinstatement", async () => {
    const { model, useId } = await governed();
    for (const route of ROUTES) {
      const calls = cash.calls, before = await stored(), key = `during-${name(route)}`;
      expect(await during(() => post(model, key, { route }), () => register.suspend(useId))).toEqual(refused("model_version_suspended"));
      expect([cash.calls - calls, await stored()]).toEqual([1, before]);
      expect(await post(model, key, { route })).toEqual(refused("model_version_suspended"));
      expect(cash.calls - calls).toBe(1);
      await register.reinstate(useId);
      expect((await post(model, key, { route })).status).toBe(200);
    }
    // Suspended and reinstated while one calculation ran: the version is current when the result is stored.
    expect((await during(() => post(model, "round-trip"), async () => { await register.suspend(useId); await register.reinstate(useId); })).status).toBe(200);
  });

  it("stops at the exact review date, also when it passes during the calculation, unless another use is current", async () => {
    const { model, reviewBy } = await governed(undefined, 2);
    const last = new Date(reviewBy.getTime() - 1);
    try {
      held = last;
      expect((await post(model, "last-moment")).status).toBe(200);
      const calls = cash.calls, before = await stored();
      expect(await during(() => post(model, "expires-during"), () => { held = reviewBy; })).toEqual(refused("model_use_not_current"));
      expect([cash.calls - calls, await stored()]).toEqual([1, before]);
      for (const route of ROUTES) expect(await post(model, `expired-${name(route)}`, { route })).toEqual(refused("model_use_not_current"));
      expect(cash.calls - calls).toBe(1);

      held = undefined;
      await register.validate(await register.registerUse(model.versionId), 20);
      held = reviewBy;
      expect((await post(model, "second-use")).status).toBe(200);
    } finally { held = undefined; }
  });

  it("answers a caller without the rights as before, so the refusal tells them nothing about the case", async () => {
    const { model, useId } = await governed();
    const asViewer = () => post(model, "viewer", { person: "viewer" });
    const asStranger = () => post(model, "stranger", { person: "admin", organizationId: INSURER });
    const asOwner = () => post(model, "no-project", { person: "owner", projectId: OTHER });
    const before = [await asViewer(), await asStranger(), await asOwner()];
    expect(before.map(answer => answer.status)).toEqual([403, 403, 403]);
    await register.suspend(useId);
    expect([await asViewer(), await asStranger(), await asOwner()]).toEqual(before);
    await register.reinstate(useId);

    // Data rights and the version are lost in the same moment: the missing right answers, and nothing is stored.
    const counted = await stored();
    const both = await during(() => post(model, "both-lost"), async () => { await register.suspend(useId); await withdrawData(repository, model); });
    expect(both).toMatchObject({ status: 403, body: { error: expect.stringMatching(/^cash_/) } });
    expect(await stored()).toEqual(counted);
  });

  it("treats an approximate rerun as a new calculation and an exact replay as a check of the recorded bytes", async () => {
    const { model, useId } = await governed();
    const { body: { runId } } = await post(model, "replayed");
    const replay = async (key: string, mode: string) => {
      const response = await app.request(`${runs}/${runId}/replays`, { method: "POST", headers: { ...headersOf("admin"), "Idempotency-Key": key }, body: JSON.stringify({ mode }) });
      return { status: response.status, body: await response.json() };
    };
    const outputs = async () => { const { outputs, artifacts } = await stored(); return [outputs, artifacts]; };
    const before = await outputs();
    expect(await during(() => replay("rerun-during", "approximate_rerun"), () => register.suspend(useId))).toEqual(refused("model_version_suspended"));
    expect(await outputs()).toEqual(before);
    // The started rerun is kept as blocked, with the reason and without an output.
    expect(await replay("rerun-during", "approximate_rerun")).toMatchObject({ status: 503, body: { output: null, replay: { status: "blocked", reason: "model_version_suspended", outputDigest: null } } });
    const calls = cash.calls, attempts = (await stored()).attempts;
    expect(await replay("rerun", "approximate_rerun")).toEqual(refused("model_version_suspended"));
    expect([cash.calls - calls, (await stored()).attempts]).toEqual([0, attempts]);
    expect(await replay("exact", "exact_replay")).toMatchObject({ status: 200, body: { replay: { status: "passed", outputMatch: true } } });
  });

  it("leaves a suspended version and one recorded run for the restart check", async () => {
    const { model, useId } = await governed();
    const recorded = await post(model, "before-restart", { route: tool });
    expect(recorded.status).toBe(200);
    await register.suspend(useId);
    if (process.env.TEST_CASH_MODEL_USE_HANDOFF) {
      writeFileSync(process.env.TEST_CASH_MODEL_USE_HANDOFF, JSON.stringify({ model, useId, recorded: recorded.body, aheadMs: clock.aheadMs, key: randomUUID() }));
    }
  });
});
