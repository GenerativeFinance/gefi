import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { postgresRepository } from "../src/repository";
import { verifyAuditChains } from "../src/audit-chain";
import { DATABASE_ROLES } from "../src/row-level-security";
import { createApp } from "../../../apps/api/src/index";
import { MEMBER_ROLES } from "../../../apps/api/src/member-routes";

// #1276 PR 2: members, roles and invitations against PostgreSQL. Fictional people only. Staff use command-line tokens; the
// people who are invited sign in with Google, as they would in production, and open a browser session after they join.
const url = process.env.TEST_MEMBER_ADMIN_DATABASE_URL;
const org = randomUUID(), other = randomUUID();
const staff = { owner: 1, admin: 2, analyst: 3, outsider: 4, leaver: 5, viewer: 6 } as const;
type Staff = keyof typeof staff;
const ids = Object.fromEntries(Object.keys(staff).map(name => [name, randomUUID()])) as Record<Staff, string>;
type Guest = { subject: string; email: string | null; verified?: boolean };
const guests = new Map<string, Guest>();
let db: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, count = 0;

const security = { mode: "authenticated" as const, identityEnvironment: "dev", audience: "members:test", verifyIdentity: async (req: Request) => {
  const now = Math.floor(Date.now() / 1000), token = (req.headers.get("authorization") ?? "").replace("Bearer ", ""), guest = guests.get(token);
  const claims = guest ? { iss: "https://accounts.google.com", sub: `google|${guest.subject}`, email: guest.email, email_verified: guest.verified ?? true }
    : { iss: "https://github.com", sub: `github|${1270 + staff[token.replace("gho_", "") as Staff]}`, email: "claimed@example.test", email_verified: false };
  return { active: true, credential_type: "user", claims: { ...claims, aud: "members:test", iat: now - 1, exp: now + 60 } };
} };
/** One Google sign-in: a token with its own nonce, as the browser session route needs. */
const signIn = (guest: Guest) => {
  const token = ["e30", Buffer.from(JSON.stringify({ nonce: randomUUID(), exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url"), "c2ln"].join(".");
  guests.set(token, guest);
  return token;
};
const guest = (email = `guest${++count}@example.test`): Guest => ({ subject: String(10_000 + ++count), email });
const send = async (token: string, method: string, path: string, body?: unknown, options: { session?: string; organization?: string } = {}) => {
  const response = await createApp(repo, options.organization ?? org, security).request(path, { method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), "content-type": "application/json", ...(options.session && { "x-gefi-session": options.session }) },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};
const call = (person: Staff, method: string, path: string, body?: unknown, organization = org) => send(`gho_${person}`, method, path, body, { organization });
const invite = async (email: string, role = "analyst", by: Staff = "owner") => (await call(by, "POST", "/v1/invitations", { email, role })).body as { id: string; token: string };
const accept = (person: Guest, token: string, organization = org) => send(signIn(person), "POST", "/v1/invitations/acceptances", { token }, { organization });
/** Invites someone and signs them in, as far as an open browser session. */
const join = async (role = "analyst", person = guest()) => {
  const joined = await accept(person, (await invite(person.email!, role)).token);
  expect(joined).toMatchObject({ status: 201, body: { organizationId: org, role } });
  const token = signIn(person), opened = await send(token, "POST", "/v1/browser-sessions");
  expect(opened.status).toBe(201);
  return { person, userId: joined.body.userId as string, token, session: opened.body.id as string };
};
/** What a removal must end, read from the tables. */
const access = async (userId: string, session: string) => (await db`select
  (select removed_at is null from memberships where user_id=${userId}) as member,
  (select revoked_at is null from browser_sessions where id=${session}) as session,
  (select count(*)::int from domain_project_grants where user_id=${userId} and revoked_at is null) as grants`)[0];
const untouched = { member: true, session: true, grants: 1 };
const events = async (subject: string) => (await db`select kind, actor_id, payload from audit_events where subject_id=${subject} order by sequence`);

describe.skipIf(!url)("member administration against PostgreSQL", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    db = postgres(url!, { onnotice: () => {} }); repo = postgresRepository(url!);
    await db.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(db), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await db`insert into organizations(id,name,slug) values(${org},'Fixture','fixture'),(${other},'Other','other')`;
    for (const [name, number] of Object.entries(staff)) {
      await db`insert into users(id,email,display_name,identity_subject) values(${ids[name as Staff]},${name + "@example.test"},${name},${`github|${1270 + number}`})`;
      if (name !== "outsider") await db`insert into memberships(organization_id,user_id,role) values(${org},${ids[name as Staff]},${name === "leaver" ? "admin" : name})`;
    }
    await db`insert into memberships(organization_id,user_id,role) values(${other},${ids.outsider},'owner')`;
  }, 60_000);
  afterAll(async () => { await repo?.close(); await db?.end(); });

  it("creates an account only when an invited person first signs in, and gives exactly the invited role", async () => {
    const person = guest("New.Person@Example.test"), before = (await db`select count(*)::int as n from users`)[0]!.n;
    // Signing in without an invitation gives nothing and creates nothing.
    expect(await send(signIn(person), "POST", "/v1/browser-sessions")).toEqual({ status: 403, body: { error: "membership_required" } });
    const created = await call("admin", "POST", "/v1/invitations", { email: " New.Person@Example.test ", role: "regulator" });
    expect(created).toMatchObject({ status: 201, body: { email: "new.person@example.test", role: "regulator", status: "open", invitedBy: ids.admin } });
    expect(new Date(created.body.expiresAt).getTime() - new Date(created.body.createdAt).getTime()).toBe(7 * 86_400_000);
    expect((await db`select count(*)::int as n from users`)[0]!.n).toBe(before);
    // Only the digest is stored, and the list does not repeat the token.
    const [row] = await db`select * from organization_invitations where id=${created.body.id}`;
    expect(row!.token_digest).toBe(createHash("sha256").update(created.body.token).digest("hex"));
    expect(JSON.stringify([row, (await call("admin", "GET", "/v1/invitations")).body])).not.toContain(created.body.token);

    const joined = await accept(person, created.body.token);
    expect(joined).toMatchObject({ status: 201, body: { organizationId: org, role: "regulator" } });
    expect(await db`select email, display_name, identity_subject from users where id=${joined.body.userId}`)
      .toEqual([{ email: "new.person@example.test", display_name: "new.person", identity_subject: `google|${person.subject}` }]);
    const token = signIn(person), session = (await send(token, "POST", "/v1/browser-sessions")).body.id;
    expect((await send(token, "GET", "/v1/auth/me", undefined, { session })).body).toMatchObject({ userId: joined.body.userId, organizationId: org, roles: ["regulator"] });
    expect((await call("owner", "GET", "/v1/members")).body.items).toContainEqual(expect.objectContaining({ userId: joined.body.userId, role: "regulator", disabled: false }));
    const recorded = await events(created.body.id);
    expect(recorded.map(event => [event.kind, event.actor_id])).toEqual([["invitation.created", ids.admin], ["invitation.accepted", joined.body.userId]]);
    // Audit events are never deleted, so none holds an address.
    expect((await db`select count(*)::int as n from audit_events where payload::text ~* 'example[.]test'`)[0]!.n).toBe(0);
  });

  it("accepts an invitation once, also when six requests arrive together", async () => {
    const person = guest(), { token } = await invite(person.email!);
    const results = await Promise.all(Array.from({ length: 6 }, () => accept(person, token)));
    expect(results.map(row => row.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect(results.filter(row => row.status === 409).every(row => row.body.error === "invitation_used")).toBe(true);
    expect((await db`select count(*)::int as n from users where identity_subject=${`google|${person.subject}`}`)[0]!.n).toBe(1);
  });

  it("refuses the wrong person, an unproved address, an unknown token, and one that expired or was revoked", async () => {
    const person = guest(), { id, token } = await invite(person.email!);
    const mismatch = { status: 403, body: { error: "invitation_identity_mismatch" } };
    expect(await accept(guest(), token)).toEqual(mismatch);
    expect(await accept({ ...person, verified: false }, token)).toEqual(mismatch);
    expect(await accept({ ...person, email: null }, token)).toEqual(mismatch);
    // GitHub never proves an address, so a command-line token cannot join either.
    expect(await call("outsider", "POST", "/v1/invitations/acceptances", { token })).toEqual(mismatch);
    expect(await send("", "POST", "/v1/invitations/acceptances", { token })).toEqual({ status: 401, body: { error: "unauthorized" } });
    expect(await accept(person, "A".repeat(43))).toEqual({ status: 404, body: { error: "not_found" } });
    for (const body of [{}, { token: "short" }, { token, role: "owner" }, "{not json"]) {
      expect((await send(signIn(person), "POST", "/v1/invitations/acceptances", body)).status, JSON.stringify(body)).toBe(400);
    }
    // Another organisation's API does not know the token.
    expect(await accept(person, token, other)).toEqual({ status: 404, body: { error: "not_found" } });

    expect(await call("admin", "POST", "/v1/invitations", { email: person.email, role: "viewer" })).toEqual({ status: 409, body: { error: "invitation_open" } });
    expect((await call("admin", "POST", `/v1/invitations/${id}/revocations`)).body).toMatchObject({ status: "revoked" });
    expect((await call("admin", "POST", `/v1/invitations/${id}/revocations`)).status).toBe(200);
    expect((await events(id)).map(event => event.kind)).toEqual(["invitation.created", "invitation.revoked"]);
    expect(await accept(person, token)).toEqual({ status: 409, body: { error: "invitation_revoked" } });

    const second = await invite(person.email!);
    await db`alter table organization_invitations disable trigger organization_invitations_guard`;
    await db`update organization_invitations set created_at=created_at - interval '8 days', expires_at=expires_at - interval '8 days' where id=${second.id}`;
    await db`alter table organization_invitations enable trigger organization_invitations_guard`;
    expect(await accept(person, second.token)).toEqual({ status: 409, body: { error: "invitation_expired" } });
    // An expired invitation does not block a new one.
    expect((await accept(person, (await invite(person.email!)).token)).status).toBe(201);
    expect(await call("owner", "POST", "/v1/invitations", { email: person.email, role: "viewer" })).toEqual({ status: 409, body: { error: "already_member" } });
  });

  it("does not hand over an existing account to another sign-in with the same address", async () => {
    // `outsider` exists with a GitHub identity. The same address at Google is another identity.
    const taken = guest("outsider@example.test"), { token } = await invite(taken.email!);
    expect(await accept(taken, token)).toEqual({ status: 409, body: { error: "email_in_use" } });
    expect(await db`select identity_subject from users where email='outsider@example.test'`).toEqual([{ identity_subject: `github|${1270 + staff.outsider}` }]);
    // Someone already known in another organisation joins with that account, and one that is disabled does not.
    const known = guest(), knownId = randomUUID(), barred = guest(), barredId = randomUUID();
    await db`insert into users(id,email,display_name,identity_subject,disabled_at) values
      (${knownId},'earlier@example.test','Known',${`google|${known.subject}`},null),(${barredId},'barred@example.test','Barred',${`google|${barred.subject}`},now())`;
    expect((await accept(known, (await invite(known.email!)).token)).body.userId).toBe(knownId);
    expect(await accept(barred, (await invite(barred.email!)).token)).toEqual({ status: 403, body: { error: "account_unavailable" } });
  });

  it("removes a member: their session, grants and access end together, and an invitation brings the same person back", async () => {
    const { person, userId, token, session } = await join("developer");
    await db`insert into domain_projects(organization_id,id) values(${org},'shared')`;
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${org},'shared',${userId},ARRAY['models:read']),(${org},'shared',${ids.owner},ARRAY['models:read'])`;
    const me = () => send(token, "GET", "/v1/auth/me", undefined, { session });
    expect((await me()).status).toBe(200);
    expect((await call("admin", "POST", `/v1/members/${userId}/removal`)).body).toMatchObject({ userId, sessionsRevoked: 1, grantsRevoked: 1, projectsWithoutAdministrator: [] });
    expect(await me()).toEqual({ status: 401, body: { error: "session_revoked" } });
    expect(await send(signIn(person), "POST", "/v1/browser-sessions")).toEqual({ status: 403, body: { error: "membership_required" } });
    expect((await call("admin", "GET", "/v1/members")).body.items.map((row: any) => row.userId)).not.toContain(userId);
    expect(await call("admin", "POST", `/v1/members/${userId}/removal`)).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await call("admin", "PUT", `/v1/members/${userId}`, { role: "viewer" })).toEqual({ status: 404, body: { error: "not_found" } });
    // The older API reads the row without `removed_at`. It accepts no role called `removed`.
    expect(await db`select role, removed_at is not null as removed from memberships where user_id=${userId}`).toEqual([{ role: "removed", removed: true }]);
    expect(await db`select revoked_reason, revoked_by from browser_sessions where id=${session}`).toEqual([{ revoked_reason: "membership_removed", revoked_by: ids.admin }]);
    expect((await events(userId))[0]).toMatchObject({ kind: "member.removed", actor_id: ids.admin, payload: { previous: "developer", sessionsRevoked: 1, grantsRevoked: ["shared"] } });

    const back = await accept(person, (await invite(person.email!, "viewer")).token);
    expect(back).toMatchObject({ status: 201, body: { userId, role: "viewer" } });
    expect(await db`select role, removed_at from memberships where user_id=${userId}`).toEqual([{ role: "viewer", removed_at: null }]);
    expect(await me()).toEqual({ status: 401, body: { error: "session_revoked" } });
    expect((await db`select revoked_at from domain_project_grants where user_id=${userId}`)[0]!.revoked_at).not.toBeNull();
  });

  it("ends sessions and grants also when an operator removes the member in SQL", async () => {
    const { userId, session } = await join();
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${org},'shared',${userId},ARRAY['models:read'])`;
    await db`update memberships set role='removed', removed_at=now() where user_id=${userId}`;
    expect(await db`select revoked_reason from browser_sessions where id=${session}`).toEqual([{ revoked_reason: "membership_removed" }]);
    expect((await db`select revoked_at from domain_project_grants where user_id=${userId}`)[0]!.revoked_at).not.toBeNull();
    await expect(db`update memberships set removed_at=now() where user_id=${ids.analyst}`).rejects.toMatchObject({ code: "23514" });
  });

  it("rolls back the removal, the grants and the sessions together when the audit event cannot be written", async () => {
    const { userId, token, session } = await join();
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${org},'shared',${userId},ARRAY['models:read'])`;
    await db.unsafe(`create function fixture_refuse_audit() returns trigger language plpgsql as $$ begin raise exception 'fixture audit outage'; end $$;
      create trigger fixture_refuse_audit before insert on audit_events for each row execute function fixture_refuse_audit()`);
    try { expect((await createApp(repo, org, security).request(`/v1/members/${userId}/removal`, { method: "POST", headers: { authorization: "Bearer gho_admin" } })).status).toBe(500); }
    finally { await db.unsafe("drop trigger fixture_refuse_audit on audit_events; drop function fixture_refuse_audit()"); }
    expect((await send(token, "GET", "/v1/auth/me", undefined, { session })).status).toBe(200);
    expect(await access(userId, session)).toEqual(untouched);
  });

  // The session, the membership and the audit event are written before the grant, so this failure must undo all three.
  it("rolls back a removal whose last write, the project grant, fails", async () => {
    const { userId, session } = await join();
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${org},'shared',${userId},ARRAY['models:read'])`;
    const recorded = (await events(userId)).length;
    await db.unsafe(`create function fixture_refuse_grant() returns trigger language plpgsql as $$ begin raise exception 'fixture grant outage'; end $$;
      create trigger fixture_refuse_grant before update on domain_project_grants for each row execute function fixture_refuse_grant()`);
    try { expect((await createApp(repo, org, security).request(`/v1/members/${userId}/removal`, { method: "POST", headers: { authorization: "Bearer gho_admin" } })).status).toBe(500); }
    finally { await db.unsafe("drop trigger fixture_refuse_grant on domain_project_grants; drop function fixture_refuse_grant()"); }
    expect(await access(userId, session)).toEqual(untouched);
    expect((await events(userId)).length).toBe(recorded);
    expect((await call("admin", "POST", `/v1/members/${userId}/removal`)).body).toMatchObject({ sessionsRevoked: 1, grantsRevoked: 1 });
  });

  it("changes a role from the next request on, and names projects left without an administrator", async () => {
    expect((await call("leaver", "GET", "/v1/members")).status).toBe(200);
    await db`insert into domain_projects(organization_id,id) values(${org},'orphan')`;
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values(${org},'orphan',${ids.leaver},ARRAY['models:read'])`;
    expect(await call("admin", "PUT", `/v1/members/${ids.leaver}`, { role: "analyst" })).toMatchObject({ status: 200, body: { role: "analyst", projectsWithoutAdministrator: ["orphan"] } });
    expect(await call("leaver", "GET", "/v1/members")).toEqual({ status: 403, body: { error: "permission_denied" } });
    expect((await call("admin", "PUT", `/v1/members/${ids.leaver}`, { role: "analyst" })).status).toBe(200);
    expect((await events(ids.leaver)).map(event => event.kind)).toEqual(["member.role_changed"]);
    for (const body of [{}, { role: "removed" }, { role: "superuser" }, { role: "viewer", organizationId: other }]) {
      expect((await call("admin", "PUT", `/v1/members/${ids.leaver}`, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("keeps owners to owners, and the last owner in place", async () => {
    const exceeds = { status: 403, body: { error: "role_exceeds_actor" } }, last = { status: 409, body: { error: "last_owner_required" } };
    expect(await call("admin", "PUT", `/v1/members/${ids.analyst}`, { role: "owner" })).toEqual(exceeds);
    expect(await call("admin", "PUT", `/v1/members/${ids.admin}`, { role: "owner" })).toEqual(exceeds);
    expect(await call("admin", "PUT", `/v1/members/${ids.owner}`, { role: "viewer" })).toEqual(exceeds);
    expect(await call("admin", "POST", `/v1/members/${ids.owner}/removal`)).toEqual(exceeds);
    expect(await call("admin", "POST", "/v1/invitations", { email: "boss@example.test", role: "owner" })).toEqual(exceeds);
    expect(await call("owner", "PUT", `/v1/members/${ids.owner}`, { role: "admin" })).toEqual(last);
    expect(await call("owner", "POST", `/v1/members/${ids.owner}/removal`)).toEqual(last);
    // A disabled owner cannot sign in, so they do not count.
    const second = await join("owner");
    await db`update users set disabled_at=now() where id=${second.userId}`;
    expect(await call("owner", "POST", `/v1/members/${ids.owner}/removal`)).toEqual(last);
    await db`update users set disabled_at=null where id=${second.userId}`;
    // Two owners who remove each other at the same time leave one.
    const token = signIn(second.person), session = (await send(token, "POST", "/v1/browser-sessions")).body.id;
    const results = await Promise.all([call("owner", "PUT", `/v1/members/${second.userId}`, { role: "viewer" }), send(token, "PUT", `/v1/members/${ids.owner}`, { role: "viewer" }, { session })]);
    expect(results.map(row => row.status).sort()).toEqual([200, 403]);
    expect((await db`select count(*)::int as n from memberships where organization_id=${org} and role='owner'`)[0]!.n).toBe(1);
    await db`update memberships set role=case when user_id=${ids.owner} then 'owner' else 'viewer' end where user_id in (${ids.owner}, ${second.userId})`;
  });

  it("refuses an invitation whose inviter may no longer give that role", async () => {
    const inviter = await join("admin"), person = guest(), next = guest();
    const send1 = await send(inviter.token, "POST", "/v1/invitations", { email: person.email, role: "admin" }, { session: inviter.session });
    const send2 = await send(inviter.token, "POST", "/v1/invitations", { email: next.email, role: "viewer" }, { session: inviter.session });
    expect((await call("owner", "PUT", `/v1/members/${inviter.userId}`, { role: "analyst" })).status).toBe(200);
    expect(await accept(person, send1.body.token)).toEqual({ status: 409, body: { error: "invitation_revoked" } });
    expect((await call("owner", "POST", `/v1/members/${inviter.userId}/removal`)).status).toBe(200);
    expect(await accept(next, send2.body.token)).toEqual({ status: 409, body: { error: "invitation_revoked" } });
  });

  it("answers no other role, and nothing about another organisation", async () => {
    const { id } = await invite(guest().email!);
    for (const [method, path, body] of [["GET", "/v1/members"], ["PUT", `/v1/members/${ids.viewer}`, { role: "admin" }], ["POST", `/v1/members/${ids.viewer}/removal`],
      ["GET", "/v1/invitations"], ["POST", "/v1/invitations", { email: "x@example.test", role: "admin" }], ["POST", `/v1/invitations/${id}/revocations`]] as const) {
      for (const person of ["analyst", "viewer"] as const) expect(await call(person, method, path, body), `${person} ${method} ${path}`).toEqual({ status: 403, body: { error: "permission_denied" } });
      expect(await call("outsider", method, path, body), `${method} ${path}`).toEqual({ status: 403, body: { error: "membership_required" } });
    }
    expect((await call("outsider", "GET", "/v1/members", undefined, other)).body.items.map((row: any) => row.userId)).toEqual([ids.outsider]);
    expect((await call("outsider", "GET", "/v1/invitations", undefined, other)).body.items).toEqual([]);
    for (const [method, path, body] of [["PUT", `/v1/members/${ids.viewer}`, { role: "admin" }], ["POST", `/v1/members/${ids.viewer}/removal`], ["POST", `/v1/invitations/${id}/revocations`]] as const) {
      expect(await call("outsider", method, path, body, other), path).toEqual({ status: 404, body: { error: "not_found" } });
    }
    expect((await call("viewer", "GET", "/v1/audit")).body.items.filter((row: any) => /^(member|invitation)[.]/.test(row.kind))).toEqual([]);
    expect((await call("owner", "GET", "/v1/audit")).body.items.map((row: any) => row.kind)).toContain("invitation.created");
  });

  it("keeps members closed to every other transaction, and an invitation unchanged once it is used", async () => {
    const promote = async (state: any) => { state.memberships.find((row: any) => row.userId === ids.viewer).role = "owner"; };
    await expect(repo.transaction(org, promote)).rejects.toThrow("identity_administration_requires_dedicated_repository");
    await expect(repo.administer!(org, promote)).rejects.toThrow("identity_administration_requires_dedicated_repository");
    await expect(repo.administerMembers!(org, async state => { state.users[0]!.email = "changed@example.test"; })).rejects.toThrow("identity_administration_requires_dedicated_repository");
    await expect(repo.administerMembers!(org, async state => { state.domainProjects[0]!.archivedAt = new Date(); })).rejects.toThrow("project_authority_requires_operator_repository");
    const provision = (_state: any, create?: any) => create(randomUUID(), "google|1", "x");
    await expect(repo.administer!(org, provision)).rejects.toThrow("identity_administration_requires_dedicated_repository");
    const [used] = await db`select id from organization_invitations where accepted_at is not null limit 1`;
    await expect(db`update organization_invitations set accepted_at=null, accepted_by=null where id=${used!.id}`).rejects.toMatchObject({ code: "23514" });
    await expect(db`delete from organization_invitations where id=${used!.id}`).rejects.toMatchObject({ code: "23514" });
    const [row] = await db`select pg_get_constraintdef(oid) as definition from pg_constraint where conname='organization_invitations_role_check'`;
    expect([...row!.definition.matchAll(/'([a-z]+)'/g)].map(match => match[1]).sort()).toEqual([...MEMBER_ROLES].sort());
    expect((await verifyAuditChains(url!)).ok).toBe(true);
  });

  it("works through the restricted application role, which can create an account in no other way (#1274)", async () => {
    await db.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    const restricted = new URL(url!); restricted.username = DATABASE_ROLES.application; restricted.password = "fixture-only";
    await db.unsafe(`alter role ${DATABASE_ROLES.application} password 'fixture-only'`);
    const superuser = repo, app = postgres(restricted.toString(), { max: 1 });
    repo = postgresRepository(restricted.toString());
    try {
      const { person, userId } = await join("analyst");
      expect((await call("owner", "PUT", `/v1/members/${userId}`, { role: "developer" })).status).toBe(200);
      expect((await call("owner", "POST", `/v1/members/${userId}/removal`)).body).toMatchObject({ sessionsRevoked: 1 });
      expect((await accept(person, (await invite(person.email!)).token)).body.userId).toBe(userId);

      const open = await invite(guest().email!), used = (await db`select id from organization_invitations where accepted_by=${userId} limit 1`)[0]!.id;
      const provision = (tenant: string, invitation: string, subject = "google|1") => app.begin(async sql => {
        await sql`select set_config('gefi.organization_id', ${tenant}, true)`;
        return sql`select user_id, outcome from gefi_invited_user(${invitation}, ${subject}, 'x')`;
      });
      for (const [tenant, invitation, subject] of [[other, open.id], [org, used], [org, randomUUID()], [org, open.id, "no-issuer"], ["", open.id]] as const) {
        expect(await provision(tenant, invitation, subject)).toEqual([{ user_id: null, outcome: "no_open_invitation" }]);
      }
      await expect(app.begin(async sql => {
        await sql`select set_config('gefi.organization_id', ${org}, true)`;
        await sql`insert into users(email, display_name, identity_subject) values('direct@example.test','Direct','google|999')`;
      })).rejects.toMatchObject({ code: "42501" });
    } finally { await repo.close(); await app.end(); repo = superuser; }
    const [granted] = await db`select has_function_privilege('gefi_app', oid, 'execute') as app, exists(select 1 from aclexplode(proacl) where grantee=0) as public
      from pg_proc where proname='gefi_invited_user'`;
    expect(granted).toEqual({ app: true, public: false });
  });
});
