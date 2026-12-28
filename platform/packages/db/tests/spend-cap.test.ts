// #1523: funds and a slot are reserved together, and every attempt's cost is kept. Invented prices and synthetic jobs only.
//   TEST_SPEND_CAP_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import { createDurableJobs } from "../../../apps/api/src/durable-jobs.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { createSpendCap, type SpendCapServices } from "../../../apps/api/src/spend-cap.js";
import { createSpendingBudgets, storedSpendServices } from "../../../apps/api/src/spend-routes.js";
import type { RateCard } from "../../schemas/src/domain/compute-quote.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { applicationUrl, setUpApplicationRole } from "./application-role.js";

const url = process.env.TEST_SPEND_CAP_DATABASE_URL;
const ORG = "15230000-0000-4000-8000-000000000001", OTHER = "15230000-0000-4000-8000-000000000002";
const USER = "15230000-0000-4000-8000-000000000011", OWNER = "15230000-0000-4000-8000-000000000012", STRANGER = "15230000-0000-4000-8000-000000000013";
const worker = { organizationId: ORG, subject: "github|15230011" }, owner = { organizationId: ORG, subject: "github|15230012" }, stranger = { organizationId: OTHER, subject: "github|15230013" };
const scope = { tenantId: ORG, projectId: "spend" };
const rate = (micros: string) => ({ micros, perUnits: 1, evidenceDigest: "e".repeat(64) });
const card: RateCard = { schemaVersion: "gefi.compute-quote.v1", id: "synthetic-card", revision: 1, basis: "synthetic", region: "eu", currency: "USD", minorDigits: 2,
  validFrom: "2020-01-01T00:00:00Z", expiresAt: "2100-01-01T00:00:00Z",
  rates: { compute: rate("100000"), storage: rate("0"), transfer: rate("0"), coordination: rate("500000"), data_rights: rate("1000000"), fee: rate("500000") } };
// 100 x 0.10 + 0.50 + 1.00 + 0.50 = $12.00, under a cap of $15.00.
const expected = { compute: "100", storage: "0", transfer: "0", coordination: "1", data_rights: "1", fee: "1" };
const ceilings = { cpuSeconds: 120, memoryBytes: 1, wallSeconds: 86_400, artifactBytes: 1024, gpuCount: 0, spendingMicros: "15000000" };

describe.skipIf(!url)("spend cap against PostgreSQL", () => {
  let sql: ReturnType<typeof postgres>, repo: Repository, manifestId: string, clock = Date.now(), budget: string | null, slots: number;
  const stopped = new Set<string>();
  const services: SpendCapServices = { resolveGrants: resolveProjectGrants, isBudgetOwner: (_state, principal) => principal.userId === OWNER, budgetMinor: (_state, currency) => currency === "USD" ? budget : null,
    rateCard: () => card, quoteValidMs: 600_000, now: () => clock };
  const spend = (who = worker, change: Partial<SpendCapServices> = {}) => createSpendCap(repo, who, { ...services, ...change });
  const jobs = () => createDurableJobs(repo, worker, { resolveGrants: resolveProjectGrants, capacity: { cpuSlots: slots, memoryBytes: 1_000, gpuCount: 0 }, approveRun: spend().approveRun,
    executionStopped: (_state, spec) => stopped.has(spec.id), exposureReceiptIds: () => [], now: () => clock });
  const runs = () => createRunManifestRepository(repo, worker, { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => { throw new Error("unused"); } });
  const spec = (name: string) => ({ schemaVersion: "gefi.domain.v1" as const, id: name, idempotencyKey: name, scope, runId: `${name}-run`, manifestId, ceilings, inputBytes: 1, maxInputBytes: 1, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 60 });
  const attempt = (name: string, n: number) => runs().attempt({ id: `${name}-a${n}`, runId: `${name}-run`, manifestId, parentAttemptId: n > 1 ? `${name}-a${n - 1}` : null, createdAt: "2026-12-23T11:00:00.000Z" });
  const cap = { amountMinor: "1500", currency: "USD" };
  const cost = (attemptId: string, reference: string, amountMinor: string, amends: string | null = null) => ({ reference, attemptId, currency: "USD", amountMinor, amends });
  async function approve(name: string) {
    const { quoteDigest } = await spend().quote(spec(name), "backtest", expected);
    await spend(owner).approve(scope, name, quoteDigest, cap);
    return quoteDigest;
  }
  async function queue(name: string) { await approve(name); await attempt(name, 1); return jobs().admit(spec(name)); }
  /** Ends an attempt the way a supervisor does: cancelled, then confirmed as stopped. */
  async function stop(name: string, fence: number) { await jobs().cancel(scope, name); stopped.add(name); await jobs().acknowledgeCancel(scope, name, fence); }
  const count = async (kind: string, name: string) => (await sql`select 1 from audit_events where kind = ${`spend.${kind}`} and subject_id = ${`spend:${name}`}`).length;

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await setUpApplicationRole(sql);
    for (const [org, slug] of [[ORG, "spend"], [OTHER, "other"]]) {
      await sql`insert into organizations(id, name, slug) values (${org!}, ${slug!}, ${slug!})`;
      await sql`insert into domain_projects(organization_id, id) values (${org!}, 'spend')`;
    }
    const all = ["jobs:write", "jobs:work", "jobs:recover", "runs:read", "runs:write"];
    for (const [id, who, permissions] of [[USER, worker, all], [OWNER, owner, ["runs:read"]], [STRANGER, stranger, all]] as const) {
      await sql`insert into users(id, email, display_name, identity_subject) values (${id}, ${id + "@example.test"}, 'Synthetic', ${who.subject})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${who.organizationId}, ${id}, 'owner')`;
      await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${who.organizationId}, 'spend', ${id}, ${permissions as unknown as string[]})`;
    }
    repo = postgresRepository(applicationUrl(url!));
    const engine = { id: "engine", mediaType: "application/json", bytes: 1, sha256: "e".repeat(64) };
    manifestId = (await runs().admit(await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: "synthetic", modelVersionId: "v1", sourceRevision: "a".repeat(40), sourceDigest: "b".repeat(64),
      environmentDigest: "c".repeat(64), engine, datasets: [], transforms: [], numericalSemanticsId: "exact", parameters: {}, policies: ["d".repeat(64)], ceilings, requestedAssurance: "none" }))).manifestId;
  }, 60_000);
  beforeEach(() => { budget = "1000000"; slots = 100; clock = Math.max(clock, Date.now()); });
  afterAll(async () => { await repo?.close(); await sql?.end(); });

  it("shows the estimate, cap, reservation and final cost separately", async () => {
    const { quoteDigest, quote } = await spend().quote(spec("sheet"), "backtest", expected);
    expect(quote).toMatchObject({ estimateMinor: "1200", capMinor: "1500", modelVersionId: "v1" });
    expect(await spend().summary(scope, "sheet")).toEqual({ currency: "USD", estimateMinor: "1200", capMinor: null, reservedMinor: "0", costMinor: null, adjustmentsMinor: null });
    await spend(owner).approve(scope, "sheet", quoteDigest, cap);
    await spend(owner).approve(scope, "sheet", quoteDigest, cap);
    expect(await count("cap_approved", "sheet")).toBe(1);
    await attempt("sheet", 1);
    await jobs().admit(spec("sheet"));
    expect((await spend().summary(scope, "sheet")).reservedMinor).toBe("0");
    const { fence } = await jobs().reserve(scope, "sheet", "sheet-a1");
    expect(await spend().summary(scope, "sheet")).toMatchObject({ capMinor: "1500", reservedMinor: "1500", costMinor: null });
    await stop("sheet", fence);
    await spend().recordCost(scope, "sheet", cost("sheet-a1", "inv-sheet", "940"));
    expect(await spend().settle(scope, "sheet")).toEqual({ costMinor: "940", releasedMinor: "560", overCapMinor: "0", currency: "USD" });
    expect(await spend().summary(scope, "sheet")).toEqual({ currency: "USD", estimateMinor: "1200", capMinor: "1500", reservedMinor: "0", costMinor: "940", adjustmentsMinor: "0" });
  }, 30_000);

  it("admits nothing without an approval of this exact job by the budget owner", async () => {
    await attempt("exact", 1);
    const { quoteDigest } = await spend().quote(spec("exact"), "backtest", expected);
    await expect(jobs().admit(spec("exact"))).rejects.toThrow("job_policy_unavailable");
    await expect(spend().approve(scope, "exact", quoteDigest, cap)).rejects.toThrow("budget_owner_required");
    await expect(spend(owner).approve(scope, "exact", quoteDigest, { ...cap, amountMinor: "1600" })).rejects.toThrow("cap_mismatch");
    await expect(spend(owner).approve(scope, "exact", quoteDigest, { ...cap, currency: "EUR" })).rejects.toThrow("cap_mismatch");
    await expect(spend(owner).approve(scope, "sheet", quoteDigest, cap)).rejects.toThrow("not_found");
    await spend(owner).approve(scope, "exact", quoteDigest, cap);
    await expect(jobs().admit({ ...spec("exact"), inputBytes: 0 })).rejects.toThrow("job_policy_unavailable");
    await expect(jobs().admit({ ...spec("exact"), ceilings: { ...ceilings, cpuSeconds: 60 } })).rejects.toThrow("job_policy_unavailable");
    expect((await jobs().admit(spec("exact"))).stage).toBe("queued");
  }, 30_000);

  it("refuses an approval that expired before approval, before admission or before dispatch", async () => {
    const { quoteDigest } = await spend().quote(spec("late"), "backtest", expected);
    clock += 600_000;
    await expect(spend(owner).approve(scope, "late", quoteDigest, cap)).rejects.toThrow("quote_expired");
    await approve("late");
    await attempt("late", 1);
    clock += 600_000;
    await expect(jobs().admit(spec("late"))).rejects.toThrow("job_policy_unavailable");
    await approve("late");
    await jobs().admit(spec("late"));
    clock += 600_000;
    await expect(jobs().reserve(scope, "late", "late-a1")).rejects.toThrow("job_policy_unavailable");
    expect(await count("reserved", "late")).toBe(0);
    await approve("late");
    expect((await jobs().reserve(scope, "late", "late-a1")).stage).toBe("preparing");
  }, 30_000);

  it("reserves funds and a slot together: simultaneous claims never pass the budget or the slots", async () => {
    const names = ["race1", "race2", "race3", "race4"];
    for (const name of names) await queue(name);
    const held = BigInt((await sql`select coalesce(sum((payload->>'capMinor')::bigint), 0)::text as held from audit_events r where kind = 'spend.reserved'
      and not exists (select 1 from audit_events s where s.kind = 'spend.settled' and s.subject_id = r.subject_id)`)[0]!.held);
    const settledCost = BigInt((await sql`select coalesce(sum((payload->>'costMinor')::bigint), 0)::text as cost from audit_events where kind = 'spend.settled'`)[0]!.cost);
    budget = String(held + settledCost + 2n * 1500n + 1499n); // Room for two of the four, and one cent short of a third.
    const claims = await Promise.allSettled(names.map(name => jobs().reserve(scope, name, `${name}-a1`)));
    expect(claims.filter(claim => claim.status === "fulfilled")).toHaveLength(2);
    for (const claim of claims) if (claim.status === "rejected") expect(String(claim.reason)).toContain("job_policy_unavailable");

    // Enough money, but no free slot: the claim fails and holds no funds either.
    budget = "1000000";
    slots = 1;
    const waiting = names.filter((_, n) => claims[n]!.status === "rejected");
    for (const name of waiting) {
      await expect(jobs().reserve(scope, name, `${name}-a1`)).rejects.toThrow("capacity_reserved");
      expect(await count("reserved", name)).toBe(0);
    }
    budget = null;
    slots = 100;
    await expect(jobs().reserve(scope, waiting[0]!, `${waiting[0]}-a1`)).rejects.toThrow("job_policy_unavailable"); // An unknown budget is not unlimited.
  }, 30_000);

  it("keeps the cost of both attempts, reserves once and settles once", async () => {
    await queue("retry");
    // A lost acknowledgement: the worker asks again and must not hold a second slot or more funds.
    const first = await jobs().reserve(scope, "retry", "retry-a1");
    await expect(jobs().reserve(scope, "retry", "retry-a1")).rejects.toThrow("job_not_reservable");
    clock += 61_000;
    stopped.add("retry");
    await jobs().recover(scope, "retry");
    stopped.delete("retry");
    clock += 600_000; // The quote has expired, but the job already holds its funds.
    await attempt("retry", 2);
    const second = await jobs().reserve(scope, "retry", "retry-a2");
    expect([first.attempt, second.attempt, await count("reserved", "retry")]).toEqual([1, 2, 1]);
    await expect(spend().settle(scope, "retry")).rejects.toThrow("worker_stop_unconfirmed");
    await jobs().cancel(scope, "retry");
    await expect(spend().settle(scope, "retry")).rejects.toThrow("worker_stop_unconfirmed");
    await stop("retry", second.fence);

    // The provider allocated the first attempt twice. Both costs are real, and a repeated report adds nothing.
    await Promise.all([1, 2, 3].map(() => spend().recordCost(scope, "retry", cost("retry-a1", "inv-1", "300"))));
    await spend().recordCost(scope, "retry", cost("retry-a1", "inv-1-again", "200"));
    await expect(spend().recordCost(scope, "retry", cost("retry-a1", "inv-1", "301"))).rejects.toThrow("cost_conflict");
    await expect(spend().settle(scope, "retry")).rejects.toThrow("cost_unknown"); // The second attempt has no cost, which is not zero.
    await spend().recordCost(scope, "retry", cost("retry-a2", "inv-2", "0"));
    const settled = await Promise.all([1, 2, 3].map(() => spend().settle(scope, "retry")));
    expect(settled).toEqual(Array(3).fill({ costMinor: "500", releasedMinor: "1000", overCapMinor: "0", currency: "USD" }));
    expect([await count("settled", "retry"), await count("cost_recorded", "retry")]).toEqual([1, 3]);
    await expect(jobs().reserve(scope, "retry", "retry-a2")).rejects.toThrow("job_not_reservable");
  }, 30_000);

  it("holds the funds of a job that failed on a limit until its worker is confirmed as stopped", async () => {
    await queue("limit");
    const { fence } = await jobs().reserve(scope, "limit", "limit-a1");
    // The worker measured more than the approved cap, so the coordinator failed the job. Its process may still be running.
    expect((await jobs().measure(scope, "limit", fence, { cpuSeconds: 1, peakMemoryBytes: 1, artifactBytes: 1, costMicros: "15000001" })).stage).toBe("failed");
    await spend().recordCost(scope, "limit", cost("limit-a1", "inv-limit", "1501"));
    await expect(spend().settle(scope, "limit")).rejects.toThrow("worker_stop_unconfirmed");
    expect((await spend().summary(scope, "limit")).reservedMinor).toBe("1500");
    clock += 61_000;
    stopped.add("limit");
    await jobs().recover(scope, "limit");
    expect(await spend().settle(scope, "limit")).toMatchObject({ costMinor: "1501", releasedMinor: "0", overCapMinor: "1" });
  }, 30_000);

  it("books a late or amended invoice as an adjustment and leaves the quote and settlement as they were", async () => {
    await queue("invoice");
    const { fence } = await jobs().reserve(scope, "invoice", "invoice-a1");
    await stop("invoice", fence); // Cancelled during startup, but the provider still charged for it.
    await spend().recordCost(scope, "invoice", cost("invoice-a1", "inv-a", "940"));
    await spend().settle(scope, "invoice");
    const before = await sql`select payload from audit_events where subject_id = 'spend:invoice' and kind in ('spend.quoted', 'spend.settled') order by sequence`;
    const amended = [{ reference: "inv-a", currency: "USD", amountMinor: "900" }, { reference: "inv-late", currency: "USD", amountMinor: "700" }];
    expect(await spend().compareInvoice(scope, "invoice", amended)).toEqual({ matches: false, differences: [
      { reference: "inv-a", invoiced: { amountMinor: "900", currency: "USD" }, recorded: { amountMinor: "940", currency: "USD" } },
      { reference: "inv-late", invoiced: { amountMinor: "700", currency: "USD" }, recorded: null }] });
    await spend().recordCost(scope, "invoice", cost("invoice-a1", "credit-a", "-40", "inv-a"));
    await spend().recordCost(scope, "invoice", cost("invoice-a1", "inv-late", "700"));
    expect(await spend().compareInvoice(scope, "invoice", amended)).toEqual({ matches: true, differences: [] });
    expect((await spend().compareInvoice(scope, "invoice", amended.slice(1))).differences).toMatchObject([{ reference: "inv-a", invoiced: null }]);
    expect((await spend().compareInvoice(scope, "invoice", amended.map(line => ({ ...line, currency: "EUR" })))).differences).toHaveLength(2);
    expect(await spend().summary(scope, "invoice")).toMatchObject({ estimateMinor: "1200", capMinor: "1500", costMinor: "940", adjustmentsMinor: "660" });
    expect(await sql`select payload from audit_events where subject_id = 'spend:invoice' and kind in ('spend.quoted', 'spend.settled') order by sequence`).toEqual(before);
    for (const [entry, error] of [[cost("invoice-a1", "bad-1", "-901", "inv-a"), "negative_cost"], [cost("invoice-a1", "bad-2", "-1", "unknown"), "amended_cost_unknown"], [cost("invoice-a1", "bad-3", "-1"), "negative_cost"],
      [{ ...cost("invoice-a1", "bad-4", "1"), currency: "EUR" }, "currency_mismatch"], [cost("sheet-a1", "bad-5", "1"), "not_found"]] as const) await expect(spend().recordCost(scope, "invoice", entry)).rejects.toThrow(error);
  }, 30_000);

  it("shows a cost above the cap, and counts late costs against the budget", async () => {
    await queue("over");
    const { fence } = await jobs().reserve(scope, "over", "over-a1");
    await stop("over", fence);
    await spend().recordCost(scope, "over", cost("over-a1", "inv-over", "1700"));
    expect(await spend().settle(scope, "over")).toEqual({ costMinor: "1700", releasedMinor: "0", overCapMinor: "200", currency: "USD" });

    const committed = async () => BigInt((await sql`select (coalesce(sum((payload->>'capMinor')::bigint) filter (where kind = 'spend.reserved' and not exists (select 1 from audit_events s where s.kind = 'spend.settled' and s.subject_id = e.subject_id)), 0)
      + coalesce(sum((payload->>'costMinor')::bigint) filter (where kind = 'spend.settled'), 0) + coalesce(sum((payload->'entry'->>'amountMinor')::bigint) filter (where kind = 'spend.adjusted'), 0))::text as total from audit_events e`)[0]!.total);
    await queue("next");
    budget = String(await committed() + 1500n);
    await spend().recordCost(scope, "over", cost("over-a1", "inv-over-late", "1"));
    await expect(jobs().reserve(scope, "next", "next-a1")).rejects.toThrow("job_policy_unavailable");
    budget = String(await committed() + 1500n);
    expect((await jobs().reserve(scope, "next", "next-a1")).stage).toBe("preparing");
  }, 30_000);

  it("keeps another organisation out and leaves an intact audit chain", async () => {
    for (const call of [() => spend(stranger).summary(scope, "sheet"), () => spend(stranger).settle(scope, "sheet"), () => spend(stranger).recordCost(scope, "sheet", cost("sheet-a1", "x", "1")),
      () => spend(stranger).quote(spec("sheet"), "backtest", expected), () => spend(stranger).summary({ ...scope, tenantId: OTHER }, "sheet"), () => spend(owner).settle(scope, "sheet")]) await expect(call()).rejects.toThrow("not_found");
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  }, 30_000);

  describe("stored budget and routes", () => {
    const people = ["owner", "admin", "analyst", "developer", "viewer", "reviewer", "support"] as const;
    type Person = typeof people[number] | "stranger" | "ungranted";
    const subject = (person: Person) => person === "stranger" ? stranger.subject : `github|1523${person === "ungranted" ? 90 : 20 + people.indexOf(person)}`;
    let priced = true;
    const options = { rateCard: () => priced ? card : null, quoteValidMs: 600_000, now: () => clock };
    const call = async (person: Person, method: string, path: string, body?: unknown, organization = ORG) => {
      const security = { mode: "authenticated" as const, identityEnvironment: "dev", audience: "spend:test", verifyIdentity: async () => {
        const at = Math.floor(Date.now() / 1000);
        return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject(person), aud: "spend:test", iat: at - 1, exp: at + 60 } };
      } };
      const app = createApp(repo, organization, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, options);
      const response = await app.request(path, { method, headers: { authorization: "Bearer gho_x", "content-type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
      return { status: response.status, body: await response.json() as any, cache: response.headers.get("cache-control") };
    };
    const at = (name: string, part = "") => `/v1/projects/spend/jobs/${name}/spending${part}`;
    const setBudget = (person: Person, limitMinor: string, expectedLimitMinor: string | null, currency = "USD") => call(person, "PUT", `/v1/spending-budgets/${currency}`, { limitMinor, expectedLimitMinor });
    /** The coordinator with the stored budget, as a deployment would compose it. */
    const storedJobs = () => createDurableJobs(repo, worker, { resolveGrants: resolveProjectGrants, capacity: { cpuSlots: 100, memoryBytes: 1_000, gpuCount: 0 },
      approveRun: createSpendCap(repo, worker, storedSpendServices(ORG, options)).approveRun, executionStopped: (_state, spec) => stopped.has(spec.id), exposureReceiptIds: () => [], now: () => clock });
    async function approved(name: string) {
      await attempt(name, 1);
      const quoted = await call("analyst", "POST", at(name, "/quotes"), { job: spec(name), purpose: "backtest", expected });
      expect(quoted.status).toBe(201);
      expect((await call("admin", "POST", at(name, "/approvals"), { quoteDigest: quoted.body.quoteDigest, ...cap })).status).toBe(200);
    }
    const committed = async () => BigInt((await call("owner", "GET", "/v1/spending-budgets")).body.budgets.find((row: any) => row.currency === "USD").committedMinor);

    beforeAll(async () => {
      for (const person of [...people, "ungranted"] as const) {
        const id = `15230000-0000-4000-8000-0000000001${person === "ungranted" ? 90 : 20 + people.indexOf(person)}`;
        await sql`insert into users(id, email, display_name, identity_subject) values (${id}, ${id + "@example.test"}, 'Synthetic', ${subject(person)})`;
        await sql`insert into memberships(organization_id, user_id, role) values (${ORG}, ${id}, ${person === "ungranted" ? "owner" : person})`;
        if (person !== "ungranted") await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${ORG}, 'spend', ${id}, ${["jobs:write", "jobs:recover", "runs:read"]})`;
      }
    });
    beforeEach(() => { priced = true; });

    it("gives no job any funds until an owner or admin has stored a budget", async () => {
      expect((await call("owner", "GET", "/v1/spending-budgets")).body).toEqual({ budgets: [] });
      await approved("unbudgeted");
      await expect(storedJobs().admit(spec("unbudgeted"))).rejects.toThrow("job_policy_unavailable");
      expect((await setBudget("owner", "100000", null, "EUR")).status).toBe(200);
      await expect(storedJobs().admit(spec("unbudgeted"))).rejects.toThrow("job_policy_unavailable"); // Another currency pays for nothing here.
    }, 30_000);

    it("changes a budget only from the limit the caller saw, and keeps every change", async () => {
      expect(await setBudget("owner", "50000", "1")).toMatchObject({ status: 409, body: { error: "budget_changed" } });
      const races = await Promise.all([setBudget("owner", "60000", null), setBudget("admin", "70000", null)]);
      expect(races.map(race => race.status).sort()).toEqual([200, 409]);
      const won = races.find(race => race.status === 200)!.body.limitMinor;
      expect((await setBudget("admin", won, null)).status).toBe(200); // The same change again is a retry and adds nothing.
      expect((await setBudget("admin", "80000", won)).body).toMatchObject({ currency: "USD", limitMinor: "80000", setBy: "15230000-0000-4000-8000-000000000121" });
      expect((await sql`select payload from audit_events where kind = 'spend.budget_set' and subject_id = 'USD' order by sequence`).map(row => row.payload)).toEqual(
        [{ limitMinor: won, previousMinor: null }, { limitMinor: "80000", previousMinor: won }]);
      const listed = await call("owner", "GET", "/v1/spending-budgets");
      expect([listed.cache, listed.body.budgets.map((row: any) => row.currency)]).toEqual(["private, no-store", ["EUR", "USD"]]);
    }, 30_000);

    it("carries a job from quote to settlement and frees what it did not use", async () => {
      const before = await committed();
      await approved("whole");
      await storedJobs().admit(spec("whole"));
      expect(await committed()).toBe(before);
      const { fence } = await storedJobs().reserve(scope, "whole", "whole-a1");
      expect(await committed()).toBe(before + 1500n);
      expect(await call("developer", "POST", at("whole", "/settlement"))).toMatchObject({ status: 409, body: { error: "worker_stop_unconfirmed" } });
      await stop("whole", fence);
      expect(await call("developer", "POST", at("whole", "/settlement"))).toMatchObject({ status: 409, body: { error: "cost_unknown" } });
      for (const _ of [1, 2]) expect((await call("developer", "POST", at("whole", "/costs"), cost("whole-a1", "inv-whole", "940"))).status).toBe(200);
      expect(await call("developer", "POST", at("whole", "/costs"), cost("whole-a1", "inv-whole", "941"))).toMatchObject({ status: 409, body: { error: "cost_conflict" } });
      for (const _ of [1, 2]) expect((await call("developer", "POST", at("whole", "/settlement"))).body).toEqual({ costMinor: "940", releasedMinor: "560", overCapMinor: "0", currency: "USD" });
      expect(await committed()).toBe(before + 940n);
      const euro = (await call("owner", "GET", "/v1/spending-budgets")).body.budgets.find((row: any) => row.currency === "EUR");
      expect(euro).toMatchObject({ committedMinor: "0", availableMinor: "100000" }); // Dollars never count against euros.
      expect((await call("viewer", "GET", at("whole"))).body).toEqual({ currency: "USD", estimateMinor: "1200", capMinor: "1500", reservedMinor: "0", costMinor: "940", adjustmentsMinor: "0" });
      expect((await call("developer", "POST", at("whole", "/invoice-comparisons"), { lines: [{ reference: "inv-whole", currency: "USD", amountMinor: "940" }] })).body).toEqual({ matches: true, differences: [] });
    }, 30_000);

    it("stops at the stored limit when claims race, and lowering it stops only new work", async () => {
      const names = ["stored1", "stored2", "stored3"];
      const limit = async (value: bigint) => expect((await setBudget("owner", String(value), (await call("owner", "GET", "/v1/spending-budgets")).body.budgets.find((row: any) => row.currency === "USD").limitMinor)).status).toBe(200);
      await limit(1_000_000n);
      for (const name of names) { await approved(name); await storedJobs().admit(spec(name)); }
      await limit(await committed() + 2n * 1500n + 1499n);
      const claims = await Promise.allSettled(names.map(name => storedJobs().reserve(scope, name, `${name}-a1`)));
      expect(claims.map(claim => claim.status).sort()).toEqual(["fulfilled", "fulfilled", "rejected"]);
      const held = await committed();
      await limit(0n);
      const usd = (await call("owner", "GET", "/v1/spending-budgets")).body.budgets.find((row: any) => row.currency === "USD");
      expect(usd).toMatchObject({ limitMinor: "0", committedMinor: String(held), availableMinor: "0" });
      await limit(1_000_000n);
    }, 30_000);

    it("lets each role do only its own part", async () => {
      await approved("roles");
      const quote = { job: spec("roles"), purpose: "backtest", expected }, digest = "a".repeat(64);
      const parts: [string, string, unknown, Person[]][] = [
        ["GET", "/v1/spending-budgets", undefined, ["owner", "admin"]],
        ["PUT", "/v1/spending-budgets/USD", { limitMinor: "1", expectedLimitMinor: "2" }, ["owner", "admin"]],
        ["POST", at("roles", "/quotes"), quote, ["owner", "admin", "analyst", "developer"]],
        ["POST", at("roles", "/approvals"), { quoteDigest: digest, ...cap }, ["owner", "admin"]],
        ["POST", at("roles", "/costs"), cost("roles-a1", "x", "1"), ["owner", "admin", "developer"]],
        ["POST", at("roles", "/settlement"), undefined, ["owner", "admin", "developer"]],
        ["POST", at("roles", "/invoice-comparisons"), { lines: [] }, ["owner", "admin", "developer"]],
        ["GET", at("roles"), undefined, ["owner", "admin", "analyst", "developer", "viewer"]],
      ];
      for (const [method, path, body, allowed] of parts) for (const person of people) {
        const { status } = await call(person, method, path, body);
        expect([method, path, person, status === 403]).toEqual([method, path, person, !allowed.includes(person)]);
      }
    }, 60_000);

    it("checks the role again in the transaction that changes the budget", async () => {
      // The route checked it in an earlier transaction, and the person may have lost the role since.
      const late = createSpendingBudgets(repo, { organizationId: ORG, subject: subject("viewer") });
      await expect(late.set("USD", { limitMinor: "9", expectedLimitMinor: null })).rejects.toThrow("budget_owner_required");
      await expect(late.list()).rejects.toThrow("budget_owner_required");
    });

    it("shows nothing to a person without a grant or to another organisation", async () => {
      for (const person of ["ungranted", "stranger"] as const) for (const [method, part, body] of [["GET", "", undefined], ["POST", "/quotes", { job: spec("whole"), purpose: "backtest", expected }],
        ["POST", "/approvals", { quoteDigest: "a".repeat(64), ...cap }], ["POST", "/costs", cost("whole-a1", "y", "1")], ["POST", "/settlement", undefined], ["POST", "/invoice-comparisons", { lines: [] }]] as const) {
        expect(await call(person, method, at("whole", part), body, person === "stranger" ? OTHER : ORG)).toMatchObject({ status: 404, body: { error: "not_found" } });
      }
      expect((await call("stranger", "GET", "/v1/spending-budgets", undefined, OTHER)).body).toEqual({ budgets: [] });
      expect((await call("stranger", "GET", "/v1/spending-budgets")).status).toBe(403);
    }, 30_000);

    it("refuses malformed input, a job under another address and a missing price", async () => {
      for (const [path, body] of [["/v1/spending-budgets/usd", { limitMinor: "1", expectedLimitMinor: null }], ["/v1/spending-budgets/USD", { limitMinor: "-1", expectedLimitMinor: null }], ["/v1/spending-budgets/USD", { limitMinor: 1, expectedLimitMinor: null }],
        ["/v1/spending-budgets/USD", { limitMinor: "1" }], ["/v1/spending-budgets/USD", "{"]] as const) expect((await call("owner", "PUT", path, body)).status).toBe(400);
      expect((await call("analyst", "POST", at("other", "/quotes"), { job: spec("whole"), purpose: "backtest", expected })).status).toBe(404);
      expect((await call("developer", "POST", at("whole", "/costs"), { ...cost("whole-a1", "z", "1"), extra: true })).status).toBe(400);
      expect((await call("owner", "PUT", "/v1/spending-budgets/USD", { limitMinor: "1", expectedLimitMinor: null, padding: "x".repeat(5_000) })).status).toBe(413);
      priced = false;
      expect(await call("analyst", "POST", at("unpriced", "/quotes"), { job: spec("unpriced"), purpose: "backtest", expected })).toMatchObject({ status: 503, body: { error: "rate_card_unavailable" } });
    }, 30_000);

    it("shows budget events in the audit feed to owners and admins only, and keeps the chain intact", async () => {
      const kinds = async (person: Person) => new Set((await call(person, "GET", "/v1/audit")).body.items.map((event: any) => event.subjectType));
      expect((await kinds("owner")).has("spending_budget")).toBe(true);
      expect((await kinds("viewer")).has("spending_budget")).toBe(false);
      expect((await verifyAuditChains(url!)).ok).toBe(true);
    }, 30_000);
  });
});
