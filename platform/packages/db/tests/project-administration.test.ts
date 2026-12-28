import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { postgresRepository } from "../src/repository";
import { verifyAuditChains } from "../src/audit-chain";
import { DATABASE_ROLES } from "../src/row-level-security";
import { createApp } from "../../../apps/api/src/index";
import { PROJECT_PERMISSIONS } from "../../../apps/api/src/project-routes";

// #1276 PR 1: project creation, archiving and grants against PostgreSQL. Fictional users only.
const url = process.env.TEST_PROJECT_ADMIN_DATABASE_URL;
const org = randomUUID(), other = randomUUID();
const people = { owner: 1, admin: 2, analyst: 3, reviewer: 4, disabled: 5, outsider: 6 } as const;
type Person = keyof typeof people;
const ids = Object.fromEntries(Object.keys(people).map(name => [name, randomUUID()])) as Record<Person, string>;
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>;
const security = { mode: "authenticated" as const, identityEnvironment: "dev", audience: "project-admin:test", verifyIdentity: async (req: Request) => {
  const now = Math.floor(Date.now() / 1000), person = (req.headers.get("authorization") ?? "").replace("Bearer gho_", "") as Person;
  return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|${880 + people[person]}`, aud: "project-admin:test", iat: now - 1, exp: now + 60 } };
} };
const call = async (person: Person, method: string, path: string, body?: unknown, key?: string, organization = org) => {
  const response = await createApp(repo, organization, security).request(path, { method,
    headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", ...(key && { "idempotency-key": key }) },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};
const create = async (person: Person, name = "Harbour bridge") => (await call(person, "POST", "/v1/projects", { name }, randomUUID())).body.projectId as string;
const grantPath = (project: string, person: Person) => `/v1/projects/${project}/grants/${ids[person]}`;
const events = async (project: string) => (await db`select kind from audit_events where subject_id=${project} order by sequence`).map(row => row.kind);
const discovered = async (person: Person) => (await call(person, "GET", "/v1/projects")).body.projectIds as string[];

describe.skipIf(!url)("project administration against PostgreSQL", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    db = postgres(url!, { onnotice: () => {} }); repo = postgresRepository(url!);
    await db.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await db`insert into organizations(id,name,slug) values(${org},'Fixture','fixture'),(${other},'Other','other')`;
    for (const [name, number] of Object.entries(people)) {
      await db`insert into users(id,email,display_name,identity_subject,disabled_at) values(${ids[name as Person]},${name + "@example.test"},${name},${`github|${880 + number}`},${name === "disabled" ? "2026-12-01T00:00:00Z" : null})`;
    }
    for (const [name, role] of [["owner", "owner"], ["admin", "admin"], ["analyst", "analyst"], ["reviewer", "reviewer"], ["disabled", "analyst"]] as const) {
      await db`insert into memberships(organization_id,user_id,role) values(${org},${ids[name]},${role})`;
    }
    await db`insert into memberships(organization_id,user_id,role) values(${other},${ids.outsider},'owner')`;
  }, 60_000);
  afterAll(async () => { await repo?.close(); await db?.end(); });

  it("creates one project per key, also under concurrent retries, and refuses the key with another body", async () => {
    const key = randomUUID(), body = { name: "  Harbour bridge " };
    const results = await Promise.all(Array.from({ length: 6 }, () => call("owner", "POST", "/v1/projects", body, key)));
    expect(results.map(r => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    const project = results[0]!.body.projectId;
    expect(new Set(results.map(r => JSON.stringify(r.body))).size).toBe(1);
    expect(results[0]!.body).toMatchObject({ name: "Harbour bridge", archivedAt: null });
    expect(await call("owner", "POST", "/v1/projects", { name: "Another" }, key)).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
    // A rename does not turn an honest retry into a conflict.
    expect((await call("owner", "PUT", `/v1/projects/${project}/name`, { name: "Renamed", expectedRevision: 1 })).status).toBe(200);
    expect(await call("owner", "POST", "/v1/projects", body, key)).toMatchObject({ status: 200, body: { projectId: project, name: "Renamed" } });
    // The key belongs to its caller.
    expect((await call("admin", "POST", "/v1/projects", body, key)).body.projectId).not.toBe(project);
    expect(await events(project)).toEqual(["project.created"]);
    expect(await db`select permissions, expires_at, revoked_at from domain_project_grants where project_id=${project}`)
      .toMatchObject([{ permissions: PROJECT_PERMISSIONS, expires_at: null, revoked_at: null }]);
    expect(await discovered("owner")).toContain(project);
  });

  it("offers exactly the permissions the database accepts", async () => {
    const [row] = await db`select pg_get_constraintdef(oid) as definition from pg_constraint where conname='domain_project_permissions'`;
    expect([...row!.definition.matchAll(/'([a-z]+:[a-z]+)'/g)].map(match => match[1]).sort()).toEqual([...PROJECT_PERMISSIONS].sort());
  });

  it("refuses invalid creation requests and every role below admin", async () => {
    for (const body of ["{not json", "[]", {}, { name: "  " }, { name: "a\u0000b" }, { name: "x".repeat(121) }, { name: "ok", organizationId: other }]) {
      expect((await call("owner", "POST", "/v1/projects", body, randomUUID())).status, JSON.stringify(body)).toBe(400);
    }
    expect((await call("owner", "POST", "/v1/projects", { name: "No key" })).body).toEqual({ error: "invalid_idempotency_key" });
    const project = await create("owner");
    await call("owner", "PUT", grantPath(project, "analyst"), { permissions: ["runs:read"] });
    for (const person of ["analyst", "reviewer"] as const) for (const [method, path, body] of [
      ["POST", "/v1/projects", { name: "Refused" }], ["POST", `/v1/projects/${project}/archive`, {}], ["GET", `/v1/projects/${project}/grants`, undefined],
      ["PUT", grantPath(project, person), { permissions: ["runs:write"] }], ["POST", `${grantPath(project, "owner")}/revocations`, {}],
    ] as const) expect(await call(person, method, path, body, randomUUID()), `${person} ${method} ${path}`).toEqual({ status: 403, body: { error: "permission_denied" } });
    expect((await db`select count(*)::int as n from domain_project_names where name='Refused'`)[0]!.n).toBe(0);
  });

  it("archives a project: closed to readers and grants, with its records kept", async () => {
    const project = await create("owner");
    expect(await call("owner", "POST", `/v1/projects/${project}/archive`)).toMatchObject({ status: 200, body: { projectId: project, archivedAt: expect.any(String) } });
    expect(await discovered("owner")).not.toContain(project);
    for (const [method, path] of [["POST", "/archive"], ["GET", "/grants"], ["GET", "/name"]] as const) {
      expect((await call("owner", method, `/v1/projects/${project}${path}`)).status).toBe(404);
    }
    expect((await call("owner", "PUT", grantPath(project, "analyst"), { permissions: ["runs:read"] })).status).toBe(404);
    expect(await events(project)).toEqual(["project.created", "project.archived"]);
    expect((await db`select count(*)::int as n from domain_project_names where project_id=${project}`)[0]!.n).toBe(1);
  });

  it("archives a project only under the name the caller saw, also when both requests arrive together", async () => {
    const project = await create("owner"), path = `/v1/projects/${project}/archive`;
    for (const body of ["{", "[]", "null", { expectedRevision: -1 }, { expectedRevision: "1" }, { expectedRevision: 1, name: "Harbour bridge" }])
      expect(await call("owner", "POST", path, body), JSON.stringify(body)).toEqual({ status: 400, body: { error: "validation_failed" } });
    expect((await call("owner", "PUT", `/v1/projects/${project}/name`, { name: "Renamed", expectedRevision: 1 })).status).toBe(200);
    expect(await call("owner", "POST", path, { expectedRevision: 1 })).toEqual({ status: 409, body: { error: "name_revision_conflict", revision: 2 } });
    expect(await discovered("owner")).toContain(project);
    expect(await events(project)).toEqual(["project.created"]);
    // A rename and an archive at the same moment: one of them wins, and the other one is refused.
    const [renamed, archived] = await Promise.all([
      call("owner", "PUT", `/v1/projects/${project}/name`, { name: "Renamed again", expectedRevision: 2 }), call("owner", "POST", path, { expectedRevision: 2 }) ]);
    expect([[200, 409], [404, 200]]).toContainEqual([renamed.status, archived.status]);
    if (archived.status === 409) expect(await call("owner", "POST", path, { expectedRevision: 3 })).toMatchObject({ status: 200, body: { name: "Renamed again" } });
    expect(await events(project)).toEqual(["project.created", "project.archived"]);
  });

  it("grants, changes, revokes and reopens one member's access, including review permissions", async () => {
    const project = await create("owner"), path = grantPath(project, "reviewer");
    expect(await call("owner", "PUT", path, { permissions: ["results:review", "runs:read"] })).toMatchObject({ status: 201, body: { permissions: ["results:review", "runs:read"], expiresAt: null, revokedAt: null } });
    expect(await discovered("analyst")).not.toContain(project);
    expect(await call("owner", "PUT", path, { permissions: ["runs:read", "results:review"] })).toMatchObject({ status: 200 });
    expect((await call("owner", "PUT", path, { permissions: ["drafts:review"] })).status).toBe(200);
    expect((await call("owner", "GET", `/v1/projects/${project}/grants`)).body.items.map((row: any) => [row.userId, row.permissions.length]))
      .toEqual([[ids.owner, PROJECT_PERMISSIONS.length], [ids.reviewer, 1]]);
    expect((await call("owner", "POST", `${path}/revocations`)).status).toBe(200);
    expect((await call("owner", "POST", `${path}/revocations`)).status).toBe(404);
    expect((await call("owner", "PUT", path, { permissions: ["runs:read"] })).status).toBe(201);
    // The unchanged request wrote nothing.
    expect(await events(project)).toEqual(["project.created", "project_grant.granted", "project_grant.changed", "project_grant.revoked", "project_grant.granted"]);
    const [changed] = await db`select actor_id, payload from audit_events where subject_id=${project} and kind='project_grant.changed'`;
    expect(changed).toEqual({ actor_id: ids.owner, payload: { userId: ids.reviewer, permissions: ["drafts:review"], expiresAt: null, previous: { permissions: ["results:review", "runs:read"], expiresAt: null } } });
  });

  it("refuses a grant beyond the actor's own permissions or expiry, and to anyone who is not an active member", async () => {
    const project = await create("owner"), soon = new Date(Date.now() + 3_600_000).toISOString(), later = new Date(Date.now() + 7_200_000).toISOString();
    expect((await call("owner", "PUT", grantPath(project, "admin"), { permissions: ["runs:read"], expiresAt: soon })).status).toBe(201);
    const exceeds = { status: 403, body: { error: "grant_exceeds_actor" } };
    for (const body of [{ permissions: ["runs:read", "results:review"], expiresAt: soon }, { permissions: ["runs:read"], expiresAt: later }, { permissions: ["runs:read"] }]) {
      expect(await call("admin", "PUT", grantPath(project, "analyst"), body)).toEqual(exceeds);
      expect(await call("admin", "PUT", grantPath(project, "admin"), body), "raising one's own grant").toEqual(exceeds);
    }
    expect((await call("admin", "PUT", grantPath(project, "analyst"), { permissions: ["runs:read"], expiresAt: soon })).status).toBe(201);
    for (const person of ["disabled", "outsider"] as const) {
      expect(await call("owner", "PUT", grantPath(project, person), { permissions: ["runs:read"] })).toEqual({ status: 409, body: { error: "grantee_not_member" } });
    }
    expect((await call("owner", "PUT", `/v1/projects/${project}/grants/${randomUUID()}`, { permissions: ["runs:read"] })).body).toEqual({ error: "grantee_not_member" });
    for (const body of [{ permissions: [] }, { permissions: ["runs:read", "runs:read"] }, { permissions: ["runs:delete"] }, { permissions: ["runs:read"], expiresAt: "tomorrow" }, { permissions: ["runs:read"], expiresAt: "2026-12-01T00:00:00Z" }]) {
      expect((await call("owner", "PUT", grantPath(project, "analyst"), body)).status, JSON.stringify(body)).toBe(400);
    }
    // An administrator with no current grant on the project does not see it.
    await call("owner", "POST", `${grantPath(project, "admin")}/revocations`);
    expect((await call("admin", "GET", `/v1/projects/${project}/grants`)).status).toBe(404);
  });

  it("serialises concurrent changes: a revoked administrator grants nothing afterwards", async () => {
    const project = await create("owner");
    await call("owner", "PUT", grantPath(project, "admin"), { permissions: ["runs:read"] });
    const [revoked, granted] = await Promise.all([call("owner", "POST", `${grantPath(project, "admin")}/revocations`),
      call("admin", "PUT", grantPath(project, "analyst"), { permissions: ["runs:read"] })]);
    expect(revoked.status).toBe(200);
    // Either order is valid; the audit order must match the outcome.
    expect((await events(project)).slice(2)).toEqual(granted.status === 201 ? ["project_grant.granted", "project_grant.revoked"] : ["project_grant.revoked"]);
    expect([201, 404]).toContain(granted.status);
    expect((await call("admin", "PUT", grantPath(project, "reviewer"), { permissions: ["runs:read"] })).status).toBe(404);
  });

  it("keeps one lasting administrator on every project, also when two revoke each other (#1517)", async () => {
    const last = { status: 409, body: { error: "last_project_administrator" } }, soon = new Date(Date.now() + 3_600_000).toISOString();
    const project = await create("owner"), revoke = (actor: Person, target: Person) => call(actor, "POST", `${grantPath(project, target)}/revocations`);
    const before = await db`select revoked_at, expires_at from domain_project_grants where project_id=${project}`;
    // An analyst's grant and an administrator's temporary one do not keep the project manageable.
    await call("owner", "PUT", grantPath(project, "analyst"), { permissions: ["runs:read"] });
    await call("owner", "PUT", grantPath(project, "admin"), { permissions: ["runs:read"], expiresAt: soon });
    expect(await revoke("owner", "owner")).toEqual(last);
    expect(await revoke("admin", "owner")).toEqual(last);
    expect(await call("owner", "PUT", grantPath(project, "owner"), { permissions: ["runs:read"], expiresAt: soon })).toEqual(last);
    expect(await db`select revoked_at, expires_at from domain_project_grants where project_id=${project} and user_id=${ids.owner}`).toEqual(before);
    expect(await events(project)).toEqual(["project.created", "project_grant.granted", "project_grant.granted"]);
    // Others can still be removed, and a second lasting administrator frees the first.
    expect((await revoke("owner", "admin")).status).toBe(200);
    await call("owner", "PUT", grantPath(project, "admin"), { permissions: ["runs:read"] });
    expect((await Promise.all([revoke("owner", "admin"), revoke("admin", "owner")])).map(r => r.status).sort()).not.toEqual([200, 200]);
    const left = await db`select user_id from domain_project_grants where project_id=${project} and revoked_at is null and user_id in (${ids.owner},${ids.admin})`;
    expect(left).toHaveLength(1);
    // Closing the project needs no successor.
    const survivor = left[0]!.user_id === ids.owner ? "owner" : "admin";
    expect((await call(survivor, "POST", `/v1/projects/${project}/archive`)).status).toBe(200);
  });

  it("neither reads nor changes another organisation's project, even one with the same id", async () => {
    const project = await create("owner");
    await db`insert into domain_projects(organization_id,id) values(${other},${project})`;
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${other},${project},${ids.outsider},${["runs:read"]})`;
    expect((await call("outsider", "GET", `/v1/projects/${project}/grants`)).body).toEqual({ error: "membership_required" });
    const foreign = await call("outsider", "GET", `/v1/projects/${project}/grants`, undefined, undefined, other);
    expect(foreign.body.items.map((row: any) => row.userId)).toEqual([ids.outsider]);
    expect((await call("outsider", "PUT", grantPath(project, "analyst"), { permissions: ["runs:read"] }, undefined, other)).body).toEqual({ error: "grantee_not_member" });
    expect((await call("owner", "POST", `/v1/projects/${project}/archive`)).status).toBe(200);
    expect(await db`select organization_id, archived_at is not null as archived from domain_projects where id=${project} order by archived`)
      .toEqual([{ organization_id: other, archived: false }, { organization_id: org, archived: true }]);
  });

  it("rolls the whole request back when the audit event cannot be written", async () => {
    const project = await create("owner"), key = randomUUID();
    await db.unsafe(`create function fixture_refuse_audit() returns trigger language plpgsql as $$ begin
      if new.kind like 'project%' then raise exception 'fixture audit outage'; end if; return new; end $$;
      create trigger fixture_refuse_audit before insert on audit_events for each row execute function fixture_refuse_audit()`);
    try {
      const refused = async (person: Person, method: string, path: string, body?: unknown, k?: string) => {
        const response = await createApp(repo, org, security).request(path, { method, headers: { authorization: `Bearer gho_${person}`, ...(k && { "idempotency-key": k }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
        expect(response.status).toBe(500);
      };
      await refused("owner", "POST", "/v1/projects", { name: "Never" }, key);
      await refused("owner", "POST", `/v1/projects/${project}/archive`);
      await refused("owner", "PUT", grantPath(project, "analyst"), { permissions: ["runs:read"] });
    } finally { await db.unsafe("drop trigger fixture_refuse_audit on audit_events; drop function fixture_refuse_audit()"); }
    expect(await db`select archived_at from domain_projects where id=${project}`).toEqual([{ archived_at: null }]);
    expect((await db`select count(*)::int as n from domain_project_grants where project_id=${project}`)[0]!.n).toBe(1);
    expect((await db`select count(*)::int as n from domain_project_names where name='Never'`)[0]!.n).toBe(0);
  });

  it("keeps the ordinary transaction, and the other authority tables, closed to these writes", async () => {
    const project = await create("owner");
    const archive = async (state: any) => { state.domainProjects.find((row: any) => row.id === project).archivedAt = new Date(); };
    await expect(repo.transaction(org, archive)).rejects.toThrow("project_authority_requires_operator_repository");
    await expect(repo.administer!(org, async state => {
      state.datasetProviderGrants.push({ id: randomUUID(), organizationId: org, projectId: project, userId: ids.owner, providerId: "p", createdAt: new Date(), revokedAt: null, expiresAt: null });
    })).rejects.toThrow("project_authority_requires_operator_repository");
    await expect(repo.administer!(org, async state => { state.memberships[0]!.role = "owner"; state.memberships[1]!.role = "owner"; }))
      .rejects.toThrow("identity_administration_requires_dedicated_repository");
    await expect(repo.administer!(org, async state => { state.projectGrants.pop(); })).rejects.toThrow("repository_deletion_not_supported");
  });

  it("shows project events to owners and admins only, and leaves a verifiable audit chain", async () => {
    const kinds = async (person: Person) => (await call(person, "GET", "/v1/audit")).body.items.map((row: any) => row.kind) as string[];
    expect(await kinds("admin")).toContain("project_grant.granted");
    expect((await kinds("analyst")).filter(kind => /^project(_grant)?\.(created|archived|granted|changed|revoked)$/.test(kind))).toEqual([]);
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });

  it("works through the restricted application role with row-level security forced (#1274)", async () => {
    await db.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    const restricted = new URL(url!); restricted.username = DATABASE_ROLES.application; restricted.password = "fixture-only";
    await db.unsafe(`alter role ${DATABASE_ROLES.application} password 'fixture-only'`);
    const superuser = repo;
    repo = postgresRepository(restricted.toString());
    try {
      const project = await create("owner", "Restricted role");
      expect((await call("owner", "PUT", grantPath(project, "reviewer"), { permissions: ["results:review"] })).status).toBe(201);
      expect((await call("owner", "POST", `${grantPath(project, "reviewer")}/revocations`)).status).toBe(200);
      expect((await call("owner", "POST", `/v1/projects/${project}/archive`)).status).toBe(200);
      expect(await events(project)).toEqual(["project.created", "project_grant.granted", "project_grant.revoked", "project.archived"]);
    } finally { await repo.close(); repo = superuser; }
  });
});
