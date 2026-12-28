// AI token allowances, bought credits and usage history. Invented numbers only: there is no price and no payment.
//   TEST_TOKEN_ALLOWANCE_DATABASE_URL=postgres://<superuser>@127.0.0.1:5432/<empty *_test database>
// The API works through gefi_app and the operator command through gefi_operator, never as the superuser.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import { createTokenAllowance } from "../../../apps/api/src/token-allowance.js";
import { verifyAuditChains } from "../src/audit-chain.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";

const url = process.env.TEST_TOKEN_ALLOWANCE_DATABASE_URL;
const ORG = "15231000-0000-4000-8000-000000000001", OTHER = "15231000-0000-4000-8000-000000000002";
const people = { owner: "github|15231011", analyst: "github|15231012", outsider: "github|15231013", stranger: "github|15231014" };
const userId = (who: keyof typeof people) => `15231000-0000-4000-8000-0000000000${people[who].slice(-2)}`;

describe.skipIf(!url)("token allowances against PostgreSQL", () => {
  let sql: ReturnType<typeof postgres>, repo: Repository, clock: number, n = 0;
  const as = (role: string) => { const target = new URL(url!); target.username = role; target.password = "fixture-only"; return target.toString(); };
  const ledger = (organizationId = ORG) => createTokenAllowance(repo, organizationId, { now: () => clock });
  const operation = (maxTokens: number, operationKey = `op-${++n}`) => ({ operationKey, projectId: "tokens", purpose: "draft", modelId: "@cf/example/model", maxTokens });
  const plan = (tokensPerMonth: number, fromMonth = "2027-01") => ledger().setPlan({ fromMonth, tokensPerMonth, reference: "synthetic-agreement" });
  const credit = (creditId: string, tokens: number, expiresAt: string | null = null) => ledger().addCredit({ creditId, tokens, expiresAt, reference: "synthetic-invoice" });
  const reserve = (maxTokens: number, key?: string) => ledger().reserve(people.analyst, operation(maxTokens, key));
  const left = async (month = "2027-01") => { const report = await ledger().report(month); return [report.remainingTokens, ...report.credits.map(row => row.remainingTokens)]; };

  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { max: 2, onnotice: () => undefined });
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    for (const org of [ORG, OTHER]) {
      await sql`insert into organizations(id, name, slug) values (${org}, ${org}, ${org})`;
      await sql`insert into domain_projects(organization_id, id) values (${org}, 'tokens')`;
    }
    for (const [who, org, role] of [["owner", ORG, "owner"], ["analyst", ORG, "analyst"], ["outsider", ORG, "analyst"], ["stranger", OTHER, "owner"]] as const) {
      await sql`insert into users(id, email, display_name, identity_subject) values (${userId(who)}, ${who + "@example.test"}, 'Synthetic', ${people[who]})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${org}, ${userId(who)}, ${role})`;
      if (who !== "outsider") await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, 'tokens', ${userId(who)}, array['runs:read'])`;
    }
    await sql.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    for (const role of [DATABASE_ROLES.application, DATABASE_ROLES.operator]) await sql.unsafe(`alter role ${role} password 'fixture-only'`);
    repo = postgresRepository(as(DATABASE_ROLES.application));
  }, 60_000);
  beforeEach(async () => {
    clock = Date.parse("2027-01-10T12:00:00Z");
    // A fresh chain for each test. Only the superuser can do this.
    await sql.unsafe("alter table audit_events disable trigger user"); await sql`delete from audit_events`; await sql.unsafe("alter table audit_events enable trigger user");
  });
  afterAll(async () => { await repo?.close(); await sql?.end(); });

  it("gives nothing until the operator has set an allowance, and then no more than that", async () => {
    await expect(reserve(1)).rejects.toThrow("allowance_not_set");
    expect(await ledger().report("2027-01")).toMatchObject({ monthlyTokens: null, remainingTokens: null, usedTokens: 0 });
    await plan(1_000);
    await expect(reserve(1_001)).rejects.toThrow("tokens_exhausted");
    expect(await reserve(1_000)).toBe("reserved");
    await expect(reserve(1)).rejects.toThrow("tokens_exhausted");
  });

  it("lets twenty requests at once take only what is there", async () => {
    await plan(1_000);
    const second = postgresRepository(as(DATABASE_ROLES.application));
    try {
      const results = await Promise.all(Array.from({ length: 20 }, (_, i) => createTokenAllowance(i % 2 ? repo : second, ORG, { now: () => clock }).reserve(people.analyst, operation(150)).catch((error: Error) => error.message)));
      expect(results.filter(result => result === "reserved")).toHaveLength(6);
      expect(results.filter(result => result === "tokens_exhausted")).toHaveLength(14);
      expect(await left()).toEqual([100]);
    } finally { await second.close(); }
  }, 20_000);

  it("begins an operation once, whoever repeats it, and refuses the same key for something else", async () => {
    await plan(1_000);
    let calls = 0;
    const call = async () => { calls++; return { value: "answer", usage: { inputTokens: 30, outputTokens: 20 } }; };
    const run = () => ledger().metered(people.analyst, operation(100, "replayed"), call).catch((error: Error) => error.message);
    expect((await Promise.all([run(), run(), run()])).sort()).toEqual(["answer", "operation_already_started", "operation_already_started"]);
    expect([await run(), calls]).toEqual(["operation_already_started", 1]);
    await expect(reserve(200, "replayed")).rejects.toThrow("operation_conflict");
    await expect(ledger().reserve(people.owner, operation(100, "replayed"))).rejects.toThrow("operation_conflict");
    await ledger().settle("replayed", { inputTokens: 30, outputTokens: 20 });
    await expect(ledger().settle("replayed", { inputTokens: 30, outputTokens: 21 })).rejects.toThrow("usage_conflict");
    expect(await left()).toEqual([950]);
  });

  it("uses the month first, then the credit that expires first, and gives back what was not used", async () => {
    await plan(100);
    await credit("later", 100); await credit("sooner", 100, "2027-02-01T00:00:00Z"); await credit("sooner", 100, "2027-02-01T00:00:00Z");
    await expect(credit("sooner", 101, "2027-02-01T00:00:00Z")).rejects.toThrow("credit_conflict");
    await reserve(250, "wide");
    expect(await left()).toEqual([0, 50, 0]);
    await ledger().settle("wide", { inputTokens: 100, outputTokens: 20 });
    expect(await left()).toEqual([0, 100, 80]);
  });

  it("starts each month afresh, keeps credits, and drops what has expired", async () => {
    await plan(100); await credit("kept", 50); await credit("expiring", 50, "2027-02-01T00:00:00Z");
    await reserve(100, "january"); await ledger().settle("january", { inputTokens: 100, outputTokens: 0 });
    clock = Date.parse("2027-02-01T00:00:00Z");
    expect(await left("2027-02")).toEqual([100, 50, 0]);
    await expect(reserve(151)).rejects.toThrow("tokens_exhausted");
    expect(await reserve(150)).toBe("reserved");
    // A new allowance from March changes neither January nor February.
    await plan(10, "2027-03");
    await expect(plan(999, "2027-01")).rejects.toThrow("month_is_past");
    expect([(await ledger().report("2027-01")).monthlyTokens, (await ledger().report("2027-02")).monthlyTokens, (await ledger().report("2027-04")).monthlyTokens]).toEqual([100, 100, 10]);
  });

  it("holds the tokens of a call that failed or reported nothing, until its usage is known", async () => {
    await plan(1_000);
    await expect(ledger().metered(people.analyst, operation(300, "lost"), async () => { throw new Error("provider_failed"); })).rejects.toThrow("provider_failed");
    await expect(ledger().metered(people.analyst, operation(300, "silent"), async () => ({ value: 1, usage: undefined }))).rejects.toThrow("usage_not_reported");
    expect(await left()).toEqual([400]);
    clock = Date.parse("2027-02-03T00:00:00Z");
    expect((await ledger().report("2027-02")).unsettled.map(row => row.operationKey)).toEqual(["lost", "silent"]);
    // Use beyond the hold is counted, not hidden.
    await ledger().settle("lost", { inputTokens: 900, outputTokens: 100 });
    await ledger().release("silent"); await ledger().release("silent");
    expect(await ledger().report("2027-01")).toMatchObject({ remainingTokens: 0, usedTokens: 1_000, beyondReservedTokens: 700, unsettled: [] });
    await expect(ledger().release("lost")).rejects.toThrow("operation_settled");
    // A report that comes after a release still counts.
    await ledger().settle("silent", { inputTokens: 5, outputTokens: 0 });
    expect((await ledger().report("2027-01")).usedTokens).toBe(1_005);
  });

  it("takes back only the part of a credit that is free, once", async () => {
    await plan(0); await credit("refunded", 100);
    await reserve(30, "running");
    expect([await ledger().reverseCredit("refunded", "synthetic-refund"), await ledger().reverseCredit("refunded", "synthetic-refund")]).toEqual([70, 70]);
    await expect(reserve(1)).rejects.toThrow("tokens_exhausted");
    await ledger().settle("running", { inputTokens: 30, outputTokens: 0 });
    expect(await left()).toEqual([0, 0]);
  });

  it("refuses people without the project and keeps institutions apart", async () => {
    await plan(1_000);
    await expect(ledger().reserve(people.outsider, operation(1))).rejects.toThrow("not_found");
    await expect(ledger().reserve(people.stranger, operation(1))).rejects.toThrow();
    await expect(ledger(OTHER).reserve(people.stranger, operation(1))).rejects.toThrow("allowance_not_set");
    await reserve(100, "ours");
    await expect(ledger(OTHER).settle("ours", { inputTokens: 1, outputTokens: 0 })).rejects.toThrow("operation_unknown");
    expect((await ledger(OTHER).report("2027-01")).unsettled).toEqual([]);
  });

  it("shows the usage to administrators only and offers no way to change it over HTTP", async () => {
    await plan(1_000);
    await ledger().metered(people.analyst, operation(100), async () => ({ value: 1, usage: { inputTokens: 40, outputTokens: 2 } }));
    const app = createApp(repo, ORG, { mode: "authenticated", identityEnvironment: "dev", audience: "canonical:test", verifyIdentity: async (request: Request) => {
      const at = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: people[request.headers.get("authorization")!.slice(11) as keyof typeof people], aud: "canonical:test", iat: at - 1, exp: at + 60, roles: ["owner"], tenant_id: ORG } };
    } } as never);
    const get = (who: keyof typeof people, path = "/v1/usage/tokens?month=2027-01", method = "GET") => app.request(path, { method, headers: { authorization: `Bearer gho_${who}` } });
    const shown = await get("owner");
    expect([shown.status, shown.headers.get("cache-control")]).toEqual([200, "private, no-store"]);
    expect(await shown.json()).toMatchObject({ monthlyTokens: 1_000, remainingTokens: 958, usedTokens: 42, byMember: [{ id: userId("analyst"), operations: 1, inputTokens: 40, outputTokens: 2 }], byProject: [{ id: "tokens" }] });
    expect((await get("analyst")).status).toBe(403);
    expect((await get("stranger")).status).toBe(403);
    expect((await get("owner", "/v1/usage/tokens?month=2027-13")).status).toBe(422);
    for (const method of ["POST", "PUT", "DELETE"]) expect([403, 404]).toContain((await get("owner", undefined, method)).status);
    const feed = async (who: keyof typeof people) => JSON.stringify(await (await get(who, "/v1/audit")).json()).includes("tokens.used");
    expect([await feed("owner"), await feed("analyst")]).toEqual([true, false]);
  });

  it("is set by the operator command, survives a new process and leaves a whole audit chain", async () => {
    const api = fileURLToPath(new URL("../../../apps/api", import.meta.url));
    const cli = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>(resolve => execFile(`${api}/node_modules/.bin/tsx`, ["src/token-allowance-cli.ts", ORG, ...args],
      { cwd: api, env: { ...process.env, TOKEN_ALLOWANCE_DATABASE_URL: as(DATABASE_ROLES.operator) } }, (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err })));
    const month = new Date().toISOString().slice(0, 7);
    const set = await cli("plan", month, "5000", "synthetic-agreement");
    expect([set.err, set.code]).toEqual(["", 0]);
    expect(JSON.parse((await cli("credit", "pack-1", "200", "never", "synthetic-invoice")).out)).toMatchObject({ monthlyTokens: 5_000, credits: [{ creditId: "pack-1", remainingTokens: 200 }] });
    expect(await cli("credit", "pack-1", "201", "never", "synthetic-invoice")).toMatchObject({ code: 1, err: "credit_conflict\n" });
    expect(await cli("plan", month, "1e6", "slip")).toMatchObject({ code: 1, err: "invalid value\n" });
    expect((await cli("plan", month)).code).toBe(3);
    await createTokenAllowance(repo, ORG).reserve(people.analyst, operation(100, "unanswered"));
    expect(JSON.parse((await cli("settle", "unanswered", "60", "5")).out)).toMatchObject({ remainingTokens: 4_935, usedTokens: 65, unsettled: [] });
    expect(await verifyAuditChains(url!)).toMatchObject({ ok: true });
  }, 60_000);
});
