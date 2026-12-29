// #1555: the stored control register over HTTP on PostgreSQL, through the application role without BYPASSRLS. Synthetic obligations only:
// every framework, entity, person and piece of evidence is fictional. A working register is not proof of compliance with anything.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { ORG, OTHER, personId, PROJECT, provision, subject, type Person } from "./control-records-fixture.js";

const PEOPLE: Person[] = ["owner", "successor", "clerk", "tester", "head", "auditor", "reader", "outsider"];
/** Signing in needs a GitHub-shaped subject. Each fixture person gets one, in both organizations. */
const github = (org: string, person: Person) => `github|${(org === ORG ? 9100 : 9200) + PEOPLE.indexOf(person)}`;

const url = process.env.TEST_CONTROL_DATABASE_URL, hash = (c: string) => c.repeat(64);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10), today = day(0);
const register = `/v1/projects/${PROJECT}/control-register`, control = `${register}/controls/challenge`;
const obligation = (change: object = {}) => ({ id: "model-risk", entityId: "bank-a", activity: "model-use", region: "fictional-region", framework: "synthetic-model-policy", version: "v1",
  effectiveFrom: "2026-01-01", reference: "https://policy.example.invalid/model-risk", applicability: "in_scope", rationale: "Models inform credit decisions", nextReviewOn: day(300), ...change });
const definition = { id: "challenge", obligationIds: ["model-risk"], ownerId: personId("owner"), procedure: "Independent challenge", population: "All material models", dueOn: day(90), requiredEvidence: ["challenge-report", "limits"] };
const evidence = (id: string) => ({ id, version: "v1", sha256: hash("a"), collectedOn: today, validUntil: day(180) });

describe.skipIf(!url)("control register over HTTP on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, app: ReturnType<typeof createApp>;
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "control-fixture", verifyIdentity: async request => {
    const token = request.headers.get("authorization")?.replace(/^Bearer gho_/, ""), [org, person] = token?.startsWith("other-") ? [OTHER, token.slice(6)] : [ORG, token], iat = Math.floor(Date.now() / 1000);
    return person && PEOPLE.includes(person as Person) ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: github(org, person as Person), aud: "control-fixture", iat, exp: iat + 60 } } : { active: false };
  } };
  const call = async (who: string, method: "GET" | "POST", path: string, body?: unknown, key: string | null = crypto.randomUUID()) => {
    const response = await app.request(path, { method, headers: { authorization: `Bearer gho_${who}`, "content-type": "application/json", ...(key === null ? {} : { "Idempotency-Key": key }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
    return { status: response.status, body: await response.json() as any };
  };
  const rows = async () => (await admin`select count(*)::int as n from domain_control_records where project_id = ${PROJECT}`)[0]!.n as number;

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    for (const org of [ORG, OTHER]) for (const person of PEOPLE) await admin`update users set identity_subject = ${github(org, person)} where identity_subject = ${subject(org, person)}`;
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!);
    app = createApp(repository, ORG, security);
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), admin?.end()]); });

  it("refuses an obligation that does not say it is synthetic, before anything is stored", async () => {
    for (const change of [{ framework: "basel-iii" }, { reference: "https://www.bis.org/bcbs/basel3.htm" }, { framework: "fictional-x", reference: "https://example.com.evil.net/x" }])
      expect((await call("tester", "POST", `${register}/obligations`, obligation(change))).body).toEqual({ error: "control_obligation_not_synthetic" });
    expect(await rows()).toBe(0);
  });

  it("runs obligation, applicability, owner, evidence, failed test, exception, case, independent retest and close through the API", async () => {
    // A writer lists an obligation as unknown. Deciding it takes a reviewer, whose name goes on it.
    const unknown = await call("clerk", "POST", `${register}/obligations`, obligation({ applicability: "unknown", rationale: null, nextReviewOn: null }));
    expect(unknown.status).toBe(201);
    expect(unknown.body.unknownObligationIds).toEqual(["model-risk"]);
    expect(unknown.body.limitations.join(" ")).toMatch(/not a certification/);
    expect((await call("clerk", "POST", `${register}/obligations`, obligation())).status).toBe(404);
    const decided = await call("tester", "POST", `${register}/obligations`, obligation());
    expect(decided.body.decisions.at(-1)).toMatchObject({ obligationId: "model-risk", applicability: "in_scope", decidedBy: personId("tester") });
    // The owner of a control must be a current writer in the project.
    expect((await call("clerk", "POST", `${register}/controls`, { ...definition, ownerId: personId("reader") })).body).toEqual({ error: "control_owner_not_permitted" });
    expect((await call("clerk", "POST", `${register}/controls`, definition)).status).toBe(201);
    for (const id of ["challenge-report", "limits"]) expect((await call("owner", "POST", `${control}/evidence`, evidence(id))).status).toBe(201);
    // A failed test opens a case with an owner and a deadline. The owner cannot test their own control.
    const failed = { result: "failed", sampled: 5, exceptions: 1, case: { materiality: "high", dueOn: day(30) } };
    expect((await call("owner", "POST", `${control}/tests`, failed)).body).toEqual({ error: "control_independence_required" });
    const opened = await call("tester", "POST", `${control}/tests`, failed);
    expect(opened.body.cases).toMatchObject([{ controlId: "challenge", state: "open", materiality: "high", ownerId: personId("owner"), dueOn: day(30), overdue: false }]);
    // An exception needs an approver who never owned the control, and it ends.
    expect((await call("owner", "POST", `${control}/exceptions`, { reason: "x", expiresOn: day(20) })).body).toEqual({ error: "control_independence_required" });
    expect((await call("head", "POST", `${control}/exceptions`, { reason: "Replacement due", expiresOn: day(20) })).body.acceptedExceptions).toEqual([{ controlId: "challenge", reason: "Replacement due", approverId: personId("head"), expiresOn: day(20) }]);
    const step = (who: Person, body: object) => call(who, "POST", `${control}/case-steps`, body);
    expect((await step("clerk", { kind: "contain", interimLimit: "No new use" })).body).toEqual({ error: "owner_required" });
    expect((await step("owner", { kind: "contain", interimLimit: "No new use" })).status).toBe(201);
    expect((await step("owner", { kind: "remediate", evidenceSha256: hash("b") })).status).toBe(201);
    expect((await step("owner", { kind: "retest", result: "passed" })).body).toEqual({ error: "control_independence_required" });
    expect((await step("tester", { kind: "retest", result: "passed" })).status).toBe(201);
    const closed = await step("head", { kind: "close", rationale: "Independent retest passed" });
    expect(closed.body.cases[0]).toMatchObject({ state: "closed" });
    // Yesterday's register had none of this. A day in the future cannot be read.
    expect((await call("clerk", "GET", `${register}?asOf=${day(-1)}`)).body.matrix).toEqual([]);
    expect((await call("clerk", "GET", `${register}?asOf=${day(1)}`)).body).toEqual({ error: "control_date_in_future" });
    const trail = await call("clerk", "GET", `${register}/audit`);
    expect(trail.body.map((r: { sequence: number }) => r.sequence)).toEqual([...Array(await rows()).keys()].map(i => i + 1));
    expect(trail.body.map((r: { kind: string }) => r.kind)).toEqual(["obligation", "obligation", "control", "evidence", "evidence", "test", "exception", "case_step", "case_step", "case_step", "case_step"]);
  });

  it("writes a retried request once, refuses a reused key with other content, and needs a key", async () => {
    const before = await rows(), body = { id: "limits", version: "v2", sha256: hash("d"), collectedOn: today, validUntil: day(180) };
    const first = await call("owner", "POST", `${control}/evidence`, body, "same-key"), again = await call("owner", "POST", `${control}/evidence`, body, "same-key");
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(await rows()).toBe(before + 1);
    expect((await call("owner", "POST", `${control}/evidence`, { ...body, sha256: hash("e") }, "same-key")).body).toEqual({ error: "idempotency_conflict" });
    expect((await call("owner", "POST", `${control}/evidence`, body, null)).body).toEqual({ error: "idempotency_key_required" });
    expect(await rows()).toBe(before + 1);
  });

  it("shows a reader only the entities a reviewer granted, until the grant ends, and nothing to anyone else", async () => {
    const reader = `${register}/readers/${personId("auditor")}`;
    expect((await call("auditor", "GET", register)).status).toBe(404);
    expect((await call("clerk", "POST", reader, { entityIds: ["bank-a"] })).status).toBe(404);
    expect((await call("head", "POST", `${register}/readers/${personId("head")}`, { entityIds: ["bank-a"] })).body).toEqual({ error: "control_independence_required" });
    expect((await call("head", "POST", reader, { entityIds: ["bank-a"] })).status).toBe(201);
    const seen = await call("auditor", "GET", register);
    expect(seen.status).toBe(200);
    expect(seen.body.matrix.map((r: { obligationId: string }) => r.obligationId)).toEqual(["model-risk"]);
    expect((await call("auditor", "GET", `${register}/audit`)).status).toBe(404);
    // A control that also answers another entity's obligation says nothing about that one to this reader.
    expect((await call("tester", "POST", `${register}/obligations`, obligation({ id: "elsewhere", entityId: "bank-b" }))).status).toBe(201);
    expect((await call("clerk", "POST", `${register}/controls`, { ...definition, id: "shared", obligationIds: ["model-risk", "elsewhere"] })).status).toBe(201);
    const scoped = (await call("auditor", "GET", register)).body, whole = (await call("head", "GET", register)).body;
    expect(scoped).toMatchObject({ readerId: personId("auditor"), may: { write: false, review: false }, obligations: [{ id: "model-risk", rationale: "Models inform credit decisions" }] });
    expect(scoped.controls.find((c: { id: string }) => c.id === "shared").obligationIds).toEqual(["model-risk"]);
    expect(JSON.stringify(scoped)).not.toMatch(/bank-b|elsewhere/);
    expect(scoped).not.toHaveProperty("readers");
    expect(whole).toMatchObject({ may: { write: false, review: true }, readers: [{ userId: personId("auditor"), entityIds: ["bank-a"] }] });
    expect((await call("head", "POST", reader, { entityIds: [] })).status).toBe(201);
    expect((await call("auditor", "GET", register)).status).toBe(404);
    expect((await call("outsider", "GET", register)).status).toBe(404);
    // A member of another organization is not signed in here at all.
    expect([401, 403]).toContain((await call("other-owner", "GET", register)).status);
    expect((await call("nobody", "GET", register)).status).toBe(401);
  });
});
