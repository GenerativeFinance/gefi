// #1527: 100 synthetic operations in four organisations, 20 of which fail once before they succeed. Invented prices.
//   TEST_SERVICE_REPORT_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDurableJobs } from "../../../apps/api/src/durable-jobs.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { freezeObjective, internalServiceReport, readOperations } from "../../../apps/api/src/service-level.js";
import { createSpendCap } from "../../../apps/api/src/spend-cap.js";
import type { RateCard } from "../../schemas/src/domain/compute-quote.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { serviceReport, type Partition, type ServiceObjective } from "../../schemas/src/domain/service-report.js";
import { openForReport } from "../src/operator-report.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { applicationUrl, setUpApplicationRole } from "./application-role.js";

const url = process.env.TEST_SERVICE_REPORT_DATABASE_URL;
const EACH = 25, FAILING = 5, orgs = [1, 2, 3, 4].map(n => `15270000-0000-4000-8000-00000000000${n}`);
const rate = (micros: string) => ({ micros, perUnits: 1, evidenceDigest: "e".repeat(64) });
const card: RateCard = { schemaVersion: "gefi.compute-quote.v1", id: "synthetic-card", revision: 1, basis: "synthetic", region: "eu", currency: "USD", minorDigits: 2, validFrom: "2020-01-01T00:00:00Z", expiresAt: "2100-01-01T00:00:00Z",
  rates: { compute: rate("10000"), storage: rate("0"), transfer: rate("0"), coordination: rate("0"), data_rights: rate("0"), fee: rate("0") } };
const expected = { compute: "10", storage: "0", transfer: "0", coordination: "0", data_rights: "0", fee: "0" };
const ceilings = { cpuSeconds: 100, memoryBytes: 1, wallSeconds: 86_400, artifactBytes: 1024, gpuCount: 0, spendingMicros: "1000000" };

describe.skipIf(!url)("service report against PostgreSQL", () => {
  let sql: ReturnType<typeof postgres>, repo: Repository, objective: ServiceObjective = { journey: "backtest", cohort: "pilot", revision: 1, deadlineSeconds: 600, acceptanceRule: "published_receipt", targetBasisPoints: 9_900 };
  const base = Date.now(), clocks = new Map(orgs.map(org => [org, base]));
  const window = { from: new Date(base - 1).toISOString(), until: new Date(base + 86_400_000).toISOString() }, asOf = base + 90_000_000;
  const collect = () => Promise.all(orgs.map(org => readOperations(repo, org, () => false, () => asOf)));
  const report = (partitions: Partition[]) => serviceReport({ window, asOf: new Date(asOf).toISOString(), expectedPartitions: orgs, partitions, currencies: ["USD"], traces: null });

  async function organisation(org: string) {
    const who = { organizationId: org, subject: `github|${org.slice(-1)}1527` }, scope = { tenantId: org, projectId: "service" }, now = () => clocks.get(org)!, stopped = new Set<string>(), artifacts = new Map<string, Buffer>();
    const spend = createSpendCap(repo, who, { resolveGrants: resolveProjectGrants, isBudgetOwner: () => true, budgetMinor: () => "1000000", rateCard: () => card, quoteValidMs: 86_400_000, now });
    const jobs = createDurableJobs(repo, who, { resolveGrants: resolveProjectGrants, capacity: { cpuSlots: 100, memoryBytes: 100, gpuCount: 0 }, approveRun: freezeObjective(spend.approveRun, () => objective, now),
      executionStopped: (_state, spec) => stopped.has(spec.id), exposureReceiptIds: () => [], now });
    const runs = createRunManifestRepository(repo, who, { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async (_scope, artifact) => artifacts.get(artifact.id)! });
    const engine = { id: "engine", mediaType: "application/json", bytes: 1, sha256: "e".repeat(64) };
    const { manifestId } = await runs.admit(await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "synthetic", modelVersionId: "v1", sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64),
      environmentDigest: "c".repeat(64), engine, datasets: [], transforms: [], numericalSemanticsId: "exact", parameters: {}, policies: ["d".repeat(64)], ceilings, requestedAssurance: "none" }));
    const attempt = (name: string, n: number) => runs.attempt({ id: `${name}-a${n}`, runId: `${name}-run`, manifestId, parentAttemptId: n > 1 ? `${name}-a${n - 1}` : null, createdAt: "2026-12-23T11:00:00.000Z" });
    async function run(name: string, failFirst: boolean, publish = true) {
      const spec = { schemaVersion: "gefi.domain.v1" as const, id: name, idempotencyKey: name, scope, runId: `${name}-run`, manifestId, ceilings, inputBytes: 1, maxInputBytes: 1, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 60 };
      const { quoteDigest } = await spend.quote(spec, "backtest", expected);
      await spend.approve(scope, name, quoteDigest, { amountMinor: "100", currency: "USD" });
      await attempt(name, 1);
      await jobs.admit(spec);
      let held = await jobs.reserve(scope, name, `${name}-a1`), last = 1;
      if (failFirst) {
        clocks.set(org, now() + 61_000);
        stopped.add(name);
        await jobs.recover(scope, name);
        stopped.delete(name);
        await attempt(name, 2);
        held = await jobs.reserve(scope, name, `${name}-a${last = 2}`);
      }
      const bytes = Buffer.from(JSON.stringify({ name })), artifact = { id: `${name}-out`, mediaType: "application/json", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
      artifacts.set(artifact.id, bytes);
      await runs.recordOutput({ id: `${name}-r`, scope, runId: `${name}-run`, attemptId: `${name}-a${last}`, manifestId, modelVersionId: "v1", artifact, createdAt: "2026-12-23T12:00:00.000Z" });
      await jobs.advance(scope, name, held.fence, "evaluating");
      await jobs.advance(scope, name, held.fence, "publishing");
      if (!publish) return;
      stopped.add(name);
      await jobs.advance(scope, name, held.fence, "completed", `${name}-r`);
      for (let n = 1; n <= last; n++) await spend.recordCost(scope, name, { reference: `${name}-i${n}`, attemptId: `${name}-a${n}`, currency: "USD", amountMinor: "7", amends: null });
      await spend.settle(scope, name);
    }
    return { run, jobs, spend, scope };
  }
  const services: Awaited<ReturnType<typeof organisation>>[] = [];

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await setUpApplicationRole(sql);
    for (const [n, org] of orgs.entries()) {
      const user = `15270000-0000-4000-8000-00000000001${n}`;
      await sql`insert into organizations(id, name, slug) values (${org}, ${"service" + n}, ${"service" + n})`;
      await sql`insert into domain_projects(organization_id, id) values (${org}, 'service')`;
      await sql`insert into users(id, email, display_name, identity_subject) values (${user}, ${user + "@example.test"}, 'Synthetic', ${`github|${org.slice(-1)}1527`})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
      await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, 'service', ${user}, ${["jobs:write", "jobs:work", "jobs:recover", "runs:read", "runs:write"]})`;
    }
    repo = postgresRepository(applicationUrl(url!));
    services.push(...await Promise.all(orgs.map(organisation)));
    // The organisations are independent, so they run side by side. Within one, every step waits for the tenant lock anyway.
    await Promise.all(services.map(async service => { for (let n = 0; n < EACH; n++) await service.run(`op${n}`, n < FAILING); }));
  }, 120_000);
  afterAll(async () => { await repo?.close(); await sql?.end(); });

  it("reconciles 100 operations with 120 attempts, 100 accepted receipts and the cost of every attempt", async () => {
    const result = report(await collect());
    expect(result).toMatchObject({ denominatorKnown: true, checks: { units: { unexpectedCurrencies: [] }, nulls: { objective: 0, cost: 0 } } });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({ admitted: 100, due: 100, onTime: 100, failures: 0, unknown: 0, attempts: 120, onTimeRange: { low: 100, high: 100, of: 100 }, target: "met",
      costPerAcceptedResult: { USD: { costMinor: "840", results: 100 } }, queueMs: { sample: 100, p50: 0 }, nextAction: "none" });
    expect((await sql`select (select count(*)::int from domain_job_attempt_bindings) as attempts, (select count(*)::int from domain_run_outputs) as receipts`)[0]).toEqual({ attempts: 120, receipts: 100 });
    expect((await sql`select count(*)::int as frozen from audit_events where kind = 'service.objective_frozen'`)[0]).toEqual({ frozen: 100 });
  }, 30_000);

  it("adds no attempt, receipt or cost when a lost response is read again five times", async () => {
    const { jobs, spend, scope } = services[0]!, counts = async () => (await sql`select (select count(*)::int from domain_job_attempt_bindings) as attempts, (select count(*)::int from domain_run_outputs) as receipts, (select count(*)::int from audit_events) as events`)[0];
    const before = [await counts(), report(await collect())];
    for (let n = 0; n < 5; n++) expect([(await jobs.get(scope, `op${n}`)).stage, (await spend.settle(scope, `op${n}`)).costMinor]).toEqual(["completed", "14"]);
    expect([await counts(), report(await collect())]).toEqual(before);
  }, 30_000);

  it("keeps the objective from admission when the objective changes later", async () => {
    objective = { ...objective, revision: 2, deadlineSeconds: 1 };
    await services[1]!.run("strict", true);
    const groups = report(await collect()).groups;
    expect(groups.map(group => [group.objective.revision, group.onTime, group.failures, group.target])).toEqual([[1, 100, 0, "met"], [2, 0, 1, "missed"]]);
    expect(groups[1]!.failureReasons).toEqual({ completed_late: 1 });
  }, 30_000);

  it("adds a late invoice to the cost per result and changes no outcome", async () => {
    const { spend, scope } = services[2]!, before = report(await collect()).groups[0]!;
    await spend.recordCost(scope, "op9", { reference: "late", attemptId: "op9-a1", currency: "USD", amountMinor: "3", amends: null });
    expect(report(await collect()).groups[0]).toEqual({ ...before, costPerAcceptedResult: { USD: { costMinor: "843", results: 100 } } });
  }, 30_000);

  it("shows a lost outcome record and an unreadable organisation as unknown, never as success", async () => {
    const partitions = await collect(), first = partitions[0]!;
    const lost = { ...first, operations: first.operations.map((operation, n) => n === 0 ? { ...operation, receiptPresent: false } : operation) };
    expect(report([lost, ...partitions.slice(1)]).groups[0]).toMatchObject({ onTimeRange: { low: 99, high: 100, of: 100 }, unknownReasons: { receipt_missing: 1 } });
    const unread = report(partitions.slice(1));
    expect(unread.sources.missingPartitions).toEqual([orgs[0]]);
    expect(unread.groups[0]).toMatchObject({ onTime: 75, onTimeRange: null });
  }, 30_000);

  describe("the operator's command", () => {
    // The fixture's clocks run ahead of real time, so only the first jobs of each organisation fall in a window that has closed.
    const from = new Date(base - 1).toISOString(), api = fileURLToPath(new URL("../../../apps/api", import.meta.url));
    const command = (env: Record<string, string>, ...args: string[]) => new Promise<{ status: number; stdout: string; stderr: string }>(done =>
      execFile("node", ["--import", "tsx", "src/service-report-cli.ts", ...args], { cwd: api, env: { PATH: process.env.PATH!, ...env } }, (error, stdout, stderr) => done({ status: error ? Number(error.code) : 0, stdout, stderr })));
    const until = () => new Date().toISOString();

    it("prints the same groups as the report on every organisation, and writes nothing", async () => {
      const rows = async () => (await sql`select (select count(*)::int from audit_events) as events, (select max(revision)::int from domain_jobs) as revision`)[0];
      const before = await rows(), result = await command({ SERVICE_REPORT_DATABASE_URL: url! }, from, until(), "USD");
      expect([result.status, result.stderr]).toEqual([0, ""]);
      const printed = JSON.parse(result.stdout), [first] = printed.groups;
      expect(printed).toMatchObject({ use: "internal_review", denominatorKnown: true, sources: { missingPartitions: [], stalePartitions: [], unexpectedPartitions: [] } });
      expect(first.admitted).toBeGreaterThan(0);
      expect(first.onTime).toBe(first.admitted);
      expect(await rows()).toEqual(before);
    }, 60_000);

    it("is refused by PostgreSQL when it tries to write", async () => {
      const { organizationIds, repository } = await openForReport(url!);
      try {
        expect(organizationIds).toEqual(orgs);
        await expect(repository.transaction(orgs[0]!, async state => { state.durableJobs[0]!.revision += 1; })).rejects.toThrow(/read-only transaction/);
      } finally { await repository.close(); }
    });

    it("refuses a role that row-level security would show an empty platform", async () => {
      await sql.unsafe("create role service_report_bound login password 'fixture-only'; grant select on organizations to service_report_bound");
      const bound = new URL(url!);
      bound.username = "service_report_bound"; bound.password = "fixture-only";
      try {
        await expect(openForReport(bound.href)).rejects.toThrow("report_role_must_bypass_row_security");
      } finally { await sql.unsafe("drop owned by service_report_bound; drop role service_report_bound"); }
    });

    it("keeps an organisation that cannot be read as missing, gives no rate and names no stored value", async () => {
      const failures: string[][] = [], [event] = await sql`select id, payload from audit_events where kind = 'service.objective_frozen' and organization_id = ${orgs[3]!} order by id limit 1`;
      await sql.begin(async tx => {
        await tx`set local session_replication_role = replica`;
        await tx`update audit_events set payload = ${JSON.stringify({ private: "marker" })} where id = ${event!.id}`;
      });
      try {
        const result = await internalServiceReport(url!, { from, until: until(), currencies: ["USD"] }, (...failure) => failures.push(failure));
        expect(result).toMatchObject({ denominatorKnown: false, sources: { missingPartitions: [orgs[3]] } });
        expect(result.groups.every(group => group.onTimeRange === null && group.nextAction === "restore_missing_sources")).toBe(true);
        expect(failures).toEqual([[orgs[3], "ZodError"]]);
        const { status, stdout, stderr } = await command({ SERVICE_REPORT_DATABASE_URL: url! }, from, until(), "USD");
        expect([status, stderr.trim()]).toEqual([1, `could not read ${orgs[3]}: ZodError`]);
        expect(stdout + stderr).not.toContain("marker");
      } finally {
        await sql.begin(async tx => {
          await tx`set local session_replication_role = replica`;
          await tx`update audit_events set payload = ${JSON.stringify(event!.payload)} where id = ${event!.id}`;
        });
      }
    }, 60_000);

    it("refuses an open window, a reversed one and wrong arguments with status 3", async () => {
      const env = { SERVICE_REPORT_DATABASE_URL: url! }, later = new Date(Date.now() + 3_600_000).toISOString();
      const results = await Promise.all([command(env, from, later, "USD"), command(env, until(), from, "USD"), command(env, from, from, "usd"), command(env, from), command({}, from, from, "USD")]);
      expect(results.map(result => [result.status, result.stdout])).toEqual(results.map(() => [3, ""]));
      expect(results[0]!.stderr).toContain("window_not_closed");
      expect(results[1]!.stderr).toContain("invalid_window");
    }, 60_000);
  });
});
