import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { postgresRepository } from "../src/repository";
import { verifyAuditChains } from "../src/audit-chain";
import { createApp } from "../../../apps/api/src/index";

// #1517: temporary access to a project that a second person approves. Fictional people and projects only.
const url = process.env.TEST_ACCESS_ELEVATION_DATABASE_URL;
const org = randomUUID(), other = randomUUID();
const names = ["owner", "admin", "manager", "analyst", "outsider"] as const;
type Person = typeof names[number];
const ids = Object.fromEntries(names.map(name => [name, randomUUID()])) as Record<Person, string>;
const reason = "The project lost its administrator.", note = "Confirmed by phone with the owner.";
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, project = "", count = 0;
const security = { mode: "authenticated" as const, identityEnvironment: "dev", audience: "elevation:test", verifyIdentity: async (req: Request) => {
  const now = Math.floor(Date.now() / 1000), index = names.indexOf((req.headers.get("authorization") ?? "").replace("Bearer gho_", "") as Person);
  return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|${900 + index}`, aud: "elevation:test", iat: now - 1, exp: now + 60 } };
} };
const call = async (person: Person, method: string, path: string, body?: unknown, organization = org) => {
  const response = await createApp(repo, organization, security).request(path, { method, headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json" },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};
const ask = (person: Person, more: object = {}) => call(person, "POST", "/v1/access-elevations", { projectId: project, permissions: ["runs:read", "evidence:read"], hours: 2, reason, ...more });
const decide = (person: Person, id: string, decision = "approve") => call(person, "POST", `/v1/access-elevations/${id}/decisions`, { decision, note });
const end = (person: Person, id: string) => call(person, "POST", `/v1/access-elevations/${id}/end`);
const reads = async (person: Person) => (await call(person, "GET", `/v1/projects/${project}/grants`)).status;
const grant = (person: Person, permissions: string[], expiresAt: Date | null = null) => db`insert into domain_project_grants(id,organization_id,project_id,user_id,permissions,expires_at)
  values(${randomUUID()},${org},${project},${ids[person]},${permissions},${expiresAt})`;
const refused = (status: number, error: string) => ({ status, body: { error } });

describe.skipIf(!url)("temporary access with a second approver against PostgreSQL", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    db = postgres(url!, { onnotice: () => {} }); repo = postgresRepository(url!);
    await db.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    // The migration helper changes how its connection writes dates and JSON, so it gets its own.
    const setup = postgres(url!, { onnotice: () => {} });
    await migrate(drizzle(setup), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await setup.end();
    await db`insert into organizations(id,name,slug) values(${org},'Fixture','fixture'),(${other},'Other','other')`;
    for (const [index, name] of names.entries()) {
      await db`insert into users(id,email,display_name,identity_subject) values(${ids[name]},${name + "@example.test"},${name},${`github|${900 + index}`})`;
      await db`insert into memberships(organization_id,user_id,role) values(${name === "outsider" ? other : org},${ids[name]},${name === "manager" ? "admin" : name === "outsider" ? "owner" : name})`;
    }
  }, 60_000);
  // Each case has its own project, which nobody can manage yet.
  beforeEach(async () => { project = `prj_case_${++count}`; await db`insert into domain_projects(id,organization_id) values(${project},${org})`; });
  afterAll(async () => { await repo?.close(); await db?.end(); });

  it("lets nobody in alone, and opens the project once another owner or admin approves", async () => {
    expect(await reads("admin")).toBe(404);
    const asked = await ask("admin");
    expect(asked).toMatchObject({ status: 201, body: { status: "waiting", requestedBy: ids.admin, permissions: ["evidence:read", "runs:read"], hours: 2, reason, decision: null, expiresAt: null } });
    expect(await decide("admin", asked.body.id)).toEqual(refused(403, "self_approval_refused"));
    expect(await decide("analyst", asked.body.id)).toEqual(refused(403, "permission_denied"));
    expect(await reads("admin")).toBe(404);
    const approved = await decide("owner", asked.body.id);
    expect(approved).toMatchObject({ status: 201, body: { status: "active", decision: { by: ids.owner, approved: true, note } } });
    expect(Date.parse(approved.body.expiresAt) - Date.parse(approved.body.decision.at)).toBe(2 * 3_600_000);
    expect(await reads("admin")).toBe(200);
    expect(await reads("owner")).toBe(404);
    // What was given cannot be passed on for longer, or made to last.
    expect(await call("admin", "PUT", `/v1/projects/${project}/grants/${ids.admin}`, { permissions: ["runs:read"], expiresAt: null })).toEqual(refused(403, "grant_exceeds_actor"));
    const events = await db`select kind, actor_id, payload from audit_events where payload->>'elevationId'=${asked.body.id} order by sequence`;
    expect(events.map(row => [row.kind, row.actor_id])).toEqual([["access_elevation.requested", ids.admin], ["access_elevation.approved", ids.owner]]);
    expect(events[1]!.payload).toMatchObject({ userId: ids.admin, projectHadAdministrator: false, expiresAt: approved.body.expiresAt });
    expect(JSON.stringify(events)).not.toContain(reason);
    expect(JSON.stringify(events)).not.toContain(note);
  });

  it("closes the project by itself when the hours are over", async () => {
    const { body: { id } } = await ask("admin"); await decide("owner", id);
    await db`alter table domain_access_elevations disable trigger domain_access_elevation_history`;
    try {
      const past = new Date(Date.now() - 1000);
      await db`update domain_project_grants set expires_at=${past} where project_id=${project}`;
      await db`update domain_access_elevations set record = record || ${db.json({ expiresAt: past.toISOString() })} where elevation_id=${id} and kind='approved'`;
    } finally { await db`alter table domain_access_elevations enable trigger domain_access_elevation_history`; }
    expect(await reads("admin")).toBe(404);
    expect((await call("owner", "GET", "/v1/access-elevations")).body.items.find((row: any) => row.id === id).status).toBe("expired");
    expect(await end("owner", id)).toEqual(refused(409, "elevation_not_active"));
    // The next access needs a new request and a new approval.
    expect((await ask("admin")).status).toBe(201);
  });

  it("can be ended early by any owner or admin, also after the person narrowed the grant", async () => {
    const { body: { id } } = await ask("admin"), { body: { expiresAt } } = await decide("owner", id);
    expect((await call("admin", "PUT", `/v1/projects/${project}/grants/${ids.admin}`, { permissions: ["runs:read"], expiresAt })).status).toBe(200);
    expect(await end("analyst", id)).toEqual(refused(403, "permission_denied"));
    expect(await end("manager", id)).toMatchObject({ status: 200, body: { status: "ended", ended: { by: ids.manager } } });
    expect(await reads("admin")).toBe(404);
    expect(await end("manager", id)).toEqual(refused(409, "elevation_not_active"));
  });

  it("takes the right to send data with it when it ends or runs out", async () => {
    const wanted = { permissions: ["datasets:read", "datasets:write"] };
    const right = (at = new Date()) => db`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id,created_at) values(${org},${project},${ids.admin},'own-data',${at}) on conflict (organization_id,project_id,user_id,provider_id) do update set revoked_at=null, created_at=excluded.created_at`;
    const ended = async () => (await db`select revoked_at from domain_dataset_provider_grants where project_id=${project}`)[0]!.revoked_at !== null;
    const first = (await ask("admin", wanted)).body.id; await decide("owner", first); await right();
    expect((await end("manager", first)).status).toBe(200); expect(await ended()).toBe(true);
    const second = (await ask("admin", wanted)).body.id; await decide("owner", second); expect(await ended()).toBe(true);
    // The hours run out. Nobody acts at that moment, so the right ends before the next access is given.
    await right(new Date(Date.now() - 5_000)); await db`update domain_project_grants set expires_at=${new Date(Date.now() - 1000)} where project_id=${project}`;
    const third = (await ask("admin", wanted)).body.id; expect(await ended()).toBe(false);
    expect((await decide("owner", third)).body.status).toBe("active"); expect(await ended()).toBe(true);
  });

  it("leaves a managed project to its administrators, and to what they hold", async () => {
    await grant("manager", ["runs:read", "evidence:read"]);
    const { body: { id } } = await ask("admin");
    expect(await decide("owner", id)).toEqual(refused(403, "project_administrator_required"));
    expect((await decide("manager", id)).body).toMatchObject({ status: "active" });
    const more = await ask("owner", { permissions: ["runs:read", "models:activate"] });
    expect(await decide("manager", more.body.id)).toEqual(refused(403, "grant_exceeds_actor"));
    expect(await ask("owner")).toEqual(refused(409, "elevation_waiting"));
    expect((await decide("manager", more.body.id, "decline")).body).toMatchObject({ status: "declined", decision: { approved: false } });
    // The person let in for two hours cannot let the next one in for three.
    expect(await decide("admin", (await ask("owner", { hours: 3 })).body.id)).toEqual(refused(403, "grant_exceeds_actor"));
    expect(await reads("owner")).toBe(404);
  });

  it("decides once, also when both answers arrive together", async () => {
    const { body: { id } } = await ask("admin");
    const answers = await Promise.all([decide("owner", id), decide("manager", id, "decline"), decide("owner", id), decide("manager", id)]);
    expect(answers.map(row => row.status).sort()).toEqual([201, 409, 409, 409]);
    expect((await db`select count(*)::int as n from domain_access_elevations where elevation_id=${id} and kind in ('approved','declined')`)[0]!.n).toBe(1);
  });

  it("refuses a lapsed request, and one whose author lost the role, the account or the need for it", async () => {
    const elevation = randomUUID(), old = new Date(Date.now() - 24 * 3_600_000 - 1000);
    await db`insert into domain_access_elevations(id,organization_id,elevation_id,kind,project_id,actor_id,record,created_at)
      values(${randomUUID()},${org},${elevation},'requested',${project},${ids.admin},${db.json({ permissions: ["runs:read"], hours: 1, reason })},${old})`;
    expect(await decide("owner", elevation)).toEqual(refused(409, "elevation_lapsed"));
    const { body: { id } } = await ask("admin");
    await db`update memberships set role='analyst' where user_id=${ids.admin}`;
    try { expect(await decide("owner", id)).toEqual(refused(409, "requester_not_eligible")); } finally { await db`update memberships set role='admin' where user_id=${ids.admin}`; }
    await db`update users set disabled_at=now() where id=${ids.admin}`;
    try { expect(await decide("owner", id)).toEqual(refused(409, "requester_not_eligible")); } finally { await db`update users set disabled_at=null where id=${ids.admin}`; }
    await grant("admin", ["runs:read"]);
    expect(await decide("owner", id)).toEqual(refused(409, "current_grant_exists"));
    expect(await ask("admin")).toEqual(refused(409, "current_grant_exists"));
  });

  it("refuses incomplete requests, unknown and archived projects, and anything of another organisation", async () => {
    for (const bad of [{ reason: "short" }, { hours: 0 }, { hours: 25 }, { hours: 1.5 }, { permissions: [] }, { permissions: ["runs:read", "runs:read"] }, { permissions: ["everything"] }, { userId: ids.owner }]) {
      expect(await ask("admin", bad), JSON.stringify(bad)).toEqual(refused(400, "validation_failed"));
    }
    expect(await call("admin", "POST", "/v1/access-elevations", "{not json")).toEqual(refused(400, "validation_failed"));
    expect(await ask("admin", { projectId: "prj_unknown" })).toEqual(refused(404, "not_found"));
    expect(await ask("analyst")).toEqual(refused(403, "permission_denied"));
    const { body: { id } } = await ask("admin");
    expect(await call("outsider", "GET", "/v1/access-elevations", undefined, other)).toEqual({ status: 200, body: { items: [] } });
    expect(await call("outsider", "POST", `/v1/access-elevations/${id}/decisions`, { decision: "approve", note }, other)).toEqual(refused(404, "not_found"));
    expect(await call("outsider", "POST", `/v1/access-elevations/${id}/end`, undefined, other)).toEqual(refused(404, "not_found"));
    expect(await call("outsider", "POST", "/v1/access-elevations", { projectId: project, permissions: ["runs:read"], hours: 1, reason }, other)).toEqual(refused(404, "not_found"));
    await db`update domain_projects set archived_at=now() where id=${project}`;
    expect(await decide("owner", id)).toEqual(refused(404, "not_found"));
    expect(await ask("owner")).toEqual(refused(404, "not_found"));
  });

  it("is held to the same rules by the database, and its history cannot be changed", async () => {
    const add = (elevation: string, kind: string, person: Person, record: object, at = new Date()) => db`insert into domain_access_elevations(id,organization_id,elevation_id,kind,project_id,actor_id,record,created_at)
      values(${randomUUID()},${org},${elevation},${kind},${project},${ids[person]},${db.json(record as never)},${at})`;
    const asked = { permissions: ["runs:read"], hours: 1, reason }, elevation = randomUUID(), soon = () => new Date(Date.now() + 1_800_000).toISOString();
    await expect(add(elevation, "requested", "analyst", asked)).rejects.toThrow("only an owner or admin");
    await expect(add(elevation, "requested", "outsider", asked)).rejects.toThrow("only an owner or admin");
    await expect(add(elevation, "requested", "admin", { ...asked, hours: 25 })).rejects.toThrow("limit of 24 hours");
    await expect(add(elevation, "requested", "admin", { ...asked, reason: "" })).rejects.toThrow("needs a reason");
    await expect(add(elevation, "approved", "owner", { expiresAt: soon() })).rejects.toThrow("begins with a request");
    await add(elevation, "requested", "admin", asked);
    await expect(add(elevation, "approved", "admin", { expiresAt: soon() })).rejects.toThrow("nobody approves their own");
    await expect(add(elevation, "approved", "owner", {})).rejects.toThrow("within the hours");
    await expect(add(elevation, "approved", "owner", { expiresAt: new Date(Date.now() + 2 * 3_600_000).toISOString() })).rejects.toThrow("within the hours");
    await expect(add(elevation, "approved", "owner", { expiresAt: soon() }, new Date(Date.now() + 25 * 3_600_000))).rejects.toThrow("has lapsed");
    await expect(add(elevation, "ended", "owner", {})).rejects.toThrow("only an approved elevation");
    await add(elevation, "approved", "owner", { expiresAt: soon() });
    await expect(add(elevation, "declined", "manager", {})).rejects.toThrow("domain_access_elevation_decision");
    await expect(db`update domain_access_elevations set record='{}' where elevation_id=${elevation}`).rejects.toThrow("append-only");
    await expect(db`delete from domain_access_elevations where elevation_id=${elevation}`).rejects.toThrow("append-only");
  });

  it("gives no access when the audit event cannot be written, and keeps the audit chain whole", async () => {
    const { body: { id } } = await ask("admin");
    await db.unsafe(`create function fixture_refuse_audit() returns trigger language plpgsql as $$ begin raise exception 'fixture audit outage'; end $$;
      create trigger fixture_refuse_audit before insert on audit_events for each row execute function fixture_refuse_audit()`);
    try { expect((await decide("owner", id).catch(() => ({ status: 500 }))).status).toBe(500); }
    finally { await db.unsafe("drop trigger fixture_refuse_audit on audit_events; drop function fixture_refuse_audit()"); }
    expect(await reads("admin")).toBe(404);
    expect((await call("owner", "GET", "/v1/access-elevations")).body.items.find((row: any) => row.id === id).status).toBe("waiting");
    expect((await decide("owner", id)).status).toBe(201);
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });
});
