import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { appendAuditEvent } from "@gefi/audit-events";
import { canonical } from "../../schemas/src/domain/common";
import { postgresRepository } from "../src/repository";
import { verifyAuditChains } from "../src/audit-chain";
import { createApp } from "../../../apps/api/src/index";

// #1517: one access review over two fixture organisations with similarly named projects. Fictional people only.
const url = process.env.TEST_ACCESS_REVIEW_DATABASE_URL;
const org = randomUUID(), other = randomUUID();
const names = ["owner", "contractor", "dormant", "reviewer", "regulator", "disabled", "unlinked", "outsider", "left"] as const;
type Person = typeof names[number];
const ids = Object.fromEntries(names.map(name => [name, randomUUID()])) as Record<Person, string>;
const day = 86_400_000, ago = (days: number) => new Date(Date.now() - days * day).toISOString(), ahead = (days: number) => ago(-days);
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>;
const security = { mode: "authenticated" as const, identityEnvironment: "dev", audience: "review:test", verifyIdentity: async (req: Request) => {
  const now = Math.floor(Date.now() / 1000), index = names.indexOf((req.headers.get("authorization") ?? "").replace("Bearer gho_", "") as Person);
  return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|${700 + index}`, aud: "review:test", iat: now - 1, exp: now + 60 } };
} };
const review = async (person: Person, body: unknown = {}, organization = org) => {
  const response = await createApp(repo, organization, security).request("/v1/access-reviews", { method: "POST",
    headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: response.status, text: await response.clone().text(), body: await response.json() as any };
};

describe.skipIf(!url)("access review against PostgreSQL", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    db = postgres(url!, { onnotice: () => {} }); repo = postgresRepository(url!);
    await db.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await db`insert into organizations(id,name,slug) values(${org},'Fixture','fixture'),(${other},'Other','other')`;
    for (const [index, name] of names.entries()) {
      await db`insert into users(id,email,display_name,identity_subject,disabled_at) values(${ids[name]},${name + "@example.test"},${"Person " + name},
        ${name === "unlinked" ? null : `github|${700 + index}`},${name === "disabled" ? ago(3) : null})`;
    }
    const roles: [Person, string][] = [["owner", "owner"], ["contractor", "admin"], ["dormant", "analyst"], ["reviewer", "reviewer"], ["regulator", "regulator"], ["disabled", "analyst"], ["unlinked", "viewer"]];
    for (const [name, role] of roles) await db`insert into memberships(organization_id,user_id,role) values(${org},${ids[name]},${role})`;
    await db`insert into memberships(organization_id,user_id,role,removed_at) values(${org},${ids.left},'removed',${ago(2)})`;
    await db`insert into memberships(organization_id,user_id,role) values(${other},${ids.outsider},'owner'),(${other},${ids.owner},'analyst')`;
    for (const [organization, id, name, archived] of [[org, "bridge", "Harbour Bridge", null], [org, "bridge-2", "harbour-bridge", null], [org, "closed", "Closed", ago(1)],
      [org, "temporary", "Temporary", null], [other, "bridge", "Harbour bridge", null]] as const) {
      await db`insert into domain_projects(organization_id,id,archived_at) values(${organization},${id},${archived})`;
      await db`insert into domain_project_names(id,organization_id,project_id,revision,name,actor_id) values(${randomUUID()},${organization},${id},1,${name},${organization === org ? ids.owner : ids.outsider})`;
    }
    const grant = (organization: string, project: string, person: Person, expires: string | null = null, revoked: string | null = null) =>
      db`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at,revoked_at,created_at)
        values(${organization},${project},${ids[person]},${["runs:read"]},${expires},${revoked},${ago(200)})`;
    await grant(org, "bridge", "owner"); await grant(org, "closed", "owner"); await grant(org, "temporary", "contractor", ahead(60));
    await grant(org, "bridge", "dormant", null, ago(2)); await grant(org, "bridge", "reviewer", ahead(10)); await grant(org, "bridge", "regulator");
    await grant(org, "bridge", "disabled"); await grant(org, "bridge-2", "reviewer", ago(1)); await grant(other, "bridge", "outsider");
    for (const [person, days, organization] of [["owner", 1, org], ["contractor", 89, org], ["dormant", 91, org], ["dormant", 300, org], ["owner", 400, other]] as const) {
      await repo.transaction(organization, async state => { appendAuditEvent(state, { organizationId: organization, actorId: ids[person],
        kind: "fixture.activity", subjectType: "organization", subjectId: organization, payload: {}, createdAt: new Date(ago(days)) }); });
    }
  }, 60_000);
  afterAll(async () => { await repo?.close(); await db?.end(); });

  it("flags each person and project that needs a decision, and nobody else", async () => {
    const { status, body } = await review("owner");
    expect(status).toBe(201);
    const person = (name: Person) => body.review.people.find((row: any) => row.id === ids[name]);
    const flags = (name: Person) => [person(name).findings, person(name).grants.map((grant: any) => [grant.projectId, grant.findings])];
    expect(flags("owner")).toEqual([[], [["bridge", []]]]); // An archived project gives nobody access.
    expect(flags("contractor")).toEqual([[], [["temporary", []]]]);
    expect(flags("dormant")).toEqual([["dormant"], []]); // Its newest event counts, and its revoked grant does not.
    expect(flags("reviewer")).toEqual([["no_recorded_activity"], [["bridge", ["expires_soon"]]]]);
    expect(flags("regulator")).toEqual([["no_recorded_activity"], [["bridge", ["external_without_expiry"]]]]);
    expect(flags("disabled")).toEqual([["disabled_with_grants", "no_recorded_activity"], [["bridge", []]]]);
    expect(person("left")).toBeUndefined(); // Removed from the organisation.
    expect(flags("unlinked")).toEqual([["no_linked_identity", "no_recorded_activity"], []]);
    expect(body.review.projects).toEqual([
      { projectId: "bridge", name: "Harbour Bridge", similarlyNamed: ["bridge-2"], findings: ["similar_name"] },
      { projectId: "bridge-2", name: "harbour-bridge", similarlyNamed: ["bridge"], findings: ["no_administrator", "similar_name"] },
      { projectId: "temporary", name: "Temporary", similarlyNamed: [], findings: ["administrator_expires"] },
    ]);
  });

  it("shows no other organisation, name or email", async () => {
    const mine = await review("owner"), theirs = await review("outsider", {}, other);
    for (const text of [ids.outsider, other, "@example.test", "Person ", "github|"]) expect(mine.text).not.toContain(text);
    expect(theirs.body.review.people.map((row: any) => [row.id, row.role]).sort()).toEqual([[ids.outsider, "owner"], [ids.owner, "analyst"]].sort());
    expect(theirs.body.review.projects).toEqual([{ projectId: "bridge", name: "Harbour bridge", similarlyNamed: [], findings: [] }]);
    expect(theirs.text).not.toContain(org);
    expect((await review("outsider")).status).toBe(403);
  });

  it("uses the requested limits and refuses anything else", async () => {
    const strict = (await review("owner", { dormantAfterDays: 30, expiringWithinDays: 5 })).body.review;
    expect(strict.limits).toEqual({ dormantAfterDays: 30, expiringWithinDays: 5 });
    expect(strict.people.filter((row: any) => row.findings.includes("dormant")).map((row: any) => row.id).sort()).toEqual([ids.contractor, ids.dormant].sort());
    expect(strict.people.flatMap((row: any) => row.grants).some((grant: any) => grant.findings.includes("expires_soon"))).toBe(false);
    for (const body of ["{", "[]", { dormantAfterDays: 0 }, { dormantAfterDays: 1.5 }, { expiringWithinDays: 367 }, { organizationId: other }]) expect((await review("owner", body)).status).toBe(400);
  });

  it("is limited to owners and admins, records its digest and changes no access", async () => {
    const access = async () => JSON.stringify([await db`select * from domain_project_grants order by id`, await db`select * from memberships order by id`, await db`select * from users order by id`]);
    const before = await access(), events = async () => (await db`select count(*)::int as n from audit_events where kind='access_review.recorded' and organization_id=${org}`)[0]!.n;
    const count = await events();
    for (const person of ["dormant", "reviewer", "regulator"] as const) expect(await review(person)).toMatchObject({ status: 403, body: { error: "permission_denied" } });
    expect((await review("disabled")).status).toBe(403);
    expect(await events()).toBe(count);
    const { status, body } = await review("contractor");
    expect(status).toBe(201);
    expect(body.sha256).toBe(createHash("sha256").update(canonical(body.review)).digest("hex"));
    const [event] = await db`select id, actor_id, subject_type, subject_id, payload from audit_events where kind='access_review.recorded' order by created_at desc, sequence desc limit 1`;
    expect(event).toEqual({ id: body.reviewId, actor_id: ids.contractor, subject_type: "organization", subject_id: org, payload: { sha256: body.sha256, people: 7, projects: 3, findings: 13 } });
    expect(await access()).toBe(before);
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });
});
