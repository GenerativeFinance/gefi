import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { postgresRepository } from "../src/repository";
import { createApp } from "../../../apps/api/src/index";

// #83/#112: GET /v1/audit returns only events whose subject the caller may read now. Synthetic identities only.
const url = process.env.TEST_AUDIT_SCOPE_DATABASE_URL, restore = process.env.RESTORE_AUDIT_SCOPE_DATABASE_URL;
// The write phase records the scoped feeds here; the restore phase reads them back from a pg_restore copy.
const evidence = process.env.TEST_AUDIT_SCOPE_EVIDENCE;
const org = randomUUID(), other = randomUUID();
const member = randomUUID(), viewer = randomUUID(), owner = randomUUID(), outsider = randomUUID();
const orgAdmin = randomUUID(), support = randomUUID();
const subjects: Record<string, string> = { gho_member: "github|9101", gho_viewer: "github|9102", gho_owner: "github|9103", gho_outsider: "github|9104",
  gho_pager: "github|9105", gho_empty: "github|9106", gho_admin: "github|9107", gho_support: "github|9108" };
const mAlpha = randomUUID(), mArchived = randomUUID(), mRevoked = randomUUID(), mLegacy = randomUUID(), mOther = randomUUID();
const artAlpha = randomUUID(), reviewMember = randomUUID(), reviewOwner = randomUUID();
const HIDDEN = 150;
let admin: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>;
let verifierDown = false;

const security = { mode: "authenticated" as const, identityEnvironment: "dev", audience: "audit-scope:test", verifyIdentity: async (req: Request) => {
  if (verifierDown) throw new Error("verifier offline");
  const now = Math.floor(Date.now() / 1000);
  const sub = subjects[(req.headers.get("authorization") ?? "").replace("Bearer ", "")] ?? "github|9999";
  return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub, aud: "audit-scope:test", iat: now - 1, exp: now + 60 } };
} };
const call = async (token: string, path = "/v1/audit", repository = repo) =>
  createApp(repository, org, security).request(path, { headers: { Authorization: `Bearer ${token}` } });
const feed = async (token: string) => {
  const response = await call(token);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return ((await response.json()) as { items: { kind: string; subjectType: string; subjectId: string }[] }).items;
};
const kinds = (items: { kind: string }[]) => items.map(item => item.kind);

describe.skipIf(!url)("subject-scoped audit feed against PostgreSQL", () => {
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    admin = postgres(url!, { onnotice: () => {} }); repo = postgresRepository(url!);
    await admin.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin`insert into organizations(id,name,slug) values(${org},'Fixture','fixture'),(${other},'Other','other')`;
    await admin`insert into users(id,email,display_name,identity_subject) values
      (${member},'member@example.test','Member','github|9101'),(${viewer},'viewer@example.test','Viewer','github|9102'),
      (${owner},'owner@example.test','Owner','github|9103'),(${outsider},'outsider@example.test','Outsider','github|9104'),
      (${orgAdmin},'admin@example.test','Admin','github|9107'),(${support},'support@example.test','Support','github|9108')`;
    await admin`insert into memberships(organization_id,user_id,role) values
      (${org},${member},'analyst'),(${org},${viewer},'viewer'),(${org},${owner},'owner'),(${other},${outsider},'owner'),
      (${org},${orgAdmin},'admin'),(${org},${support},'support')`;
    await admin`insert into domain_projects(organization_id,id,archived_at) values
      (${org},'alpha',null),(${org},'archived',now()),(${org},'revoked',null),(${other},'alpha',null)`;
    await admin`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at,revoked_at) values
      (${org},'alpha',${member},ARRAY['models:read','runs:read','evidence:read'],null,null),
      (${org},'archived',${member},ARRAY['models:read','runs:read','evidence:read'],null,null),
      (${org},'revoked',${member},ARRAY['models:read','runs:read','evidence:read'],null,now()),
      (${other},'alpha',${outsider},ARRAY['models:read'],null,null)`;
    await admin`insert into models(id,organization_id,project_id,name) values
      (${mAlpha},${org},'alpha','Alpha'),(${mArchived},${org},'archived','Archived'),(${mRevoked},${org},'revoked','Revoked'),
      (${mLegacy},${org},null,'Legacy'),(${mOther},${other},'alpha','Other tenant')`;
    await admin`insert into artifacts(id,organization_id,model_id,kind,model_version,content,sha256,media_type,created_by) values
      (${artAlpha},${org},${mAlpha},'export',1,'{}',${createHash("sha256").update("{}").digest("hex")},'application/json',${owner})`;
    await admin`insert into governance_reviews(id,organization_id,model_id,artifact_id,scope_hash,scope,requested_by,reviewer_ids,reason) values
      (${reviewMember},${org},${mAlpha},${artAlpha},${"b".repeat(64)},'{}',${owner},${JSON.stringify([member])},'fixture'),
      (${reviewOwner},${org},${mAlpha},${artAlpha},${"c".repeat(64)},'{}',${owner},${JSON.stringify([owner])},'fixture')`;
    const at = (i: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString();
    const events: [string, string, string, string][] = [
      ["fixture.review.member", "governance_review", reviewMember, owner],
      ["fixture.review.owner", "governance_review", reviewOwner, owner],
      ["fixture.review.deleted", "governance_review", randomUUID(), owner],
      ["fixture.model.alpha", "model", mAlpha, owner],
      ["fixture.model.archived", "model", mArchived, owner],
      ["fixture.model.revoked", "model", mRevoked, owner],
      ["fixture.model.legacy", "model", mLegacy, owner],
      ["fixture.model.other-tenant", "model", mOther, owner],
      ["fixture.artifact.alpha", "artifact", artAlpha, owner],
      ["fixture.billing", "billing_operation", randomUUID(), "provider"],
      ["fixture.cash", "cash_run", randomUUID(), owner],
      ["fixture.tool.member", "tool_call", randomUUID(), member],
      ["fixture.future", "future_subject", randomUUID(), owner],
    ];
    for (let i = 0; i < HIDDEN; i++) events.push(["fixture.hidden", "governance_review", reviewOwner, owner]);
    events.push(["fixture.model.last", "model", mLegacy, owner]);
    for (const [i, [kind, subjectType, subjectId, actorId]] of events.entries())
      await admin`insert into audit_events(organization_id,actor_id,kind,subject_type,subject_id,payload,created_at)
        values(${org},${actorId},${kind},${subjectType},${subjectId},'{}',${at(i)})`;
  });
  afterAll(async () => { await repo?.close(); await admin?.end(); });

  it("member: returns exactly the subjects its readers allow, after the 100-event limit is no longer crowded out", async () => {
    const items = await feed("gho_member");
    expect(kinds(items)).toEqual(["fixture.review.member", "fixture.model.alpha", "fixture.model.legacy", "fixture.artifact.alpha",
      "fixture.tool.member", "fixture.model.last"]);
    expect(items).toHaveLength(6);
    // The review reader agrees with the feed for both reviews.
    expect((await call("gho_member", `/v1/governance/reviews/${reviewOwner}`)).status).toBe(403);
    expect(await (await call("gho_member", `/v1/governance/reviews/${reviewOwner}`)).json()).toEqual({ error: "review_scope_required" });
    expect(await (await call("gho_member", `/v1/governance/reviews/${reviewMember}`)).json()).not.toEqual({ error: "review_scope_required" });
  });

  it("viewer: a member without grants or review scope sees only organization-level subjects", async () => {
    const items = await feed("gho_viewer");
    expect(kinds(items)).toEqual(["fixture.model.legacy", "fixture.model.last"]);
    expect(items.some(item => item.subjectType === "governance_review")).toBe(false);
    expect(await (await call("gho_viewer", `/v1/governance/reviews/${reviewMember}`)).json()).toEqual({ error: "review_scope_required" });
  });

  it("owner: review scope without project data, limited to the newest 100 visible events", async () => {
    const items = await feed("gho_owner");
    expect(items).toHaveLength(100);
    // 155 events are visible to the owner; the newest 100 are 99 owner-scoped reviews and the final model event.
    expect(items.filter(item => item.kind === "fixture.hidden")).toHaveLength(99);
    expect(kinds(items).at(-1)).toBe("fixture.model.last");
    expect(kinds(items)).not.toContain("fixture.model.alpha");
  });

  it("unavailable: archived, revoked, deleted, cash, unknown and other-tenant subjects are withheld from every caller", async () => {
    const withheld = ["fixture.model.archived", "fixture.model.revoked", "fixture.review.deleted", "fixture.cash", "fixture.future",
      "fixture.model.other-tenant"];
    const all = [...await feed("gho_member"), ...await feed("gho_viewer"), ...await feed("gho_owner")];
    expect(kinds(all).filter(kind => withheld.includes(kind))).toEqual([]);
    // A grant revoked between requests takes effect on the next read.
    await admin`update domain_project_grants set revoked_at=now() where organization_id=${org} and user_id=${member} and project_id='alpha'`;
    try {
      expect(kinds(await feed("gho_member"))).toEqual(["fixture.review.member", "fixture.model.legacy", "fixture.tool.member", "fixture.model.last"]);
    } finally {
      await admin`update domain_project_grants set revoked_at=null where organization_id=${org} and user_id=${member} and project_id='alpha'`;
    }
  });

  it("admin: the same review and billing scope as an owner, without project data", async () => {
    expect((await call("gho_admin")).headers.get("cache-control")).toBe("private, no-store");
    expect(kinds(await feed("gho_admin"))).toEqual(kinds(await feed("gho_owner")));
  });

  it("support: refused with permission_denied and no items", async () => {
    const response = await call("gho_support");
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "permission_denied" });
  });

  it("audit history is append-only: update and delete are refused and nothing changes", async () => {
    const before = await admin`select count(*)::int as n from audit_events where organization_id=${org}`;
    await expect(admin`update audit_events set kind='fixture.rewritten' where organization_id=${org}`).rejects.toMatchObject({ code: "23514" });
    await expect(admin`delete from audit_events where organization_id=${org}`).rejects.toMatchObject({ code: "23514" });
    expect(await admin`select count(*)::int as n from audit_events where organization_id=${org}`).toEqual(before);
    expect(kinds(await feed("gho_member"))).toContain("fixture.review.member");
  });

  it("records the scoped feeds for the restore phase", async () => {
    const feeds: Record<string, string> = {};
    for (const token of ["gho_member", "gho_viewer", "gho_owner", "gho_admin"]) feeds[token] = await (await call(token)).text();
    expect(JSON.parse(feeds.gho_member!).items).toHaveLength(6);
    if (evidence) writeFileSync(evidence, JSON.stringify({ org, member, feeds }));
  });

  it("unavailable: a non-member, the identity verifier or the database being unavailable returns no items", async () => {
    const outsiderResponse = await call("gho_outsider");
    expect(outsiderResponse.status).toBe(403);
    expect(await outsiderResponse.json()).toEqual({ error: "membership_required" });
    verifierDown = true;
    try {
      const down = await call("gho_member");
      expect(down.status).toBe(503);
      expect(await down.json()).toEqual({ error: "identity_verifier_unavailable" });
    } finally { verifierDown = false; }
    const offline = postgresRepository("postgres://gefi:fixture-only@127.0.0.1:9/gefi_offline_test");
    try {
      const response = await call("gho_member", "/v1/audit", offline);
      expect(response.status).toBeGreaterThanOrEqual(500);
      expect(await response.text()).not.toContain("fixture.");
    } finally { await offline.close(); }
  });
});

// Paging, empty page and repeated reads (#83/#112, the contract #1109 renders). Separate tenant, so counts above are unaffected.
describe.skipIf(!url)("audit feed paging, empty page and repeated reads against PostgreSQL", () => {
  const tenant = randomUUID(), pager = randomUUID(), empty = randomUUID(), mPaged = randomUUID();
  const request = (token: string, path = "/v1/audit") =>
    createApp(store, tenant, security).request(path, { headers: { Authorization: `Bearer ${token}` } });
  const page = async (token: string, path?: string) => {
    const response = await request(token, path);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    return { text: await response.clone().text(), items: ((await response.json()) as { items: { kind: string }[] }).items };
  };
  let second = 0;
  const event = async (kind: string, subjectType: string, subjectId: string) =>
    db`insert into audit_events(organization_id,actor_id,kind,subject_type,subject_id,payload,created_at)
      values(${tenant},${pager},${kind},${subjectType},${subjectId},'{}',${new Date(Date.UTC(2026, 11, 2, 0, 0, second++)).toISOString()})`;
  const rows = async () => Number((await db`select count(*)::int as n from audit_events where organization_id=${tenant}`)[0]!.n);

  let db: ReturnType<typeof postgres>, store: ReturnType<typeof postgresRepository>;
  beforeAll(async () => {
    db = postgres(url!, { onnotice: () => {} }); store = postgresRepository(url!);
    await db`insert into organizations(id,name,slug) values(${tenant},'Paging','paging')`;
    await db`insert into users(id,email,display_name,identity_subject) values
      (${pager},'pager@example.test','Pager','github|9105'),(${empty},'empty@example.test','Empty','github|9106')`;
    await db`insert into memberships(organization_id,user_id,role) values(${tenant},${pager},'analyst'),(${tenant},${empty},'analyst')`;
    await db`insert into domain_projects(organization_id,id,archived_at) values(${tenant},'alpha',null)`;
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at,revoked_at)
      values(${tenant},'alpha',${pager},ARRAY['models:read'],null,null)`;
    await db`insert into models(id,organization_id,project_id,name) values(${mPaged},${tenant},'alpha','Paged')`;
    // 100 visible events, each followed by an event hidden from both callers (billing needs owner or admin).
    for (let i = 1; i <= 100; i++) {
      await event(`visible.${i}`, "model", mPaged);
      await event(`hidden.${i}`, "billing_operation", randomUUID());
    }
  });

  afterAll(async () => { await store?.close(); await db?.end(); });

  it("returns exactly 100 visible events, oldest first, when 100 are visible among 200", async () => {
    const { items } = await page("gho_pager");
    expect(items.map(item => item.kind)).toEqual(Array.from({ length: 100 }, (_, i) => `visible.${i + 1}`));
  });

  it("drops the oldest visible event when the 101st arrives, and a new hidden event changes nothing", async () => {
    await event("visible.101", "model", mPaged);
    const after = await page("gho_pager");
    expect(after.items).toHaveLength(100);
    expect(after.items[0]!.kind).toBe("visible.2");
    expect(after.items.at(-1)!.kind).toBe("visible.101");
    await event("hidden.101", "billing_operation", randomUUID());
    expect((await page("gho_pager")).text).toBe(after.text);
  });

  it("ignores paging and filter parameters: none widens, shifts or narrows the page", async () => {
    const plain = await page("gho_pager");
    for (const query of ["?limit=1000", "?limit=1", "?cursor=visible.1", "?before=2026-12-02T00:00:10Z", "?offset=50&page=2",
      "?subjectType=billing_operation", `?organizationId=${org}`, "?all=true"]) {
      expect((await page("gho_pager", `/v1/audit${query}`)).text, query).toBe(plain.text);
    }
  });

  it("gives a member with no readable subjects an empty page, not an error, however it is asked", async () => {
    for (const path of ["/v1/audit", "/v1/audit?limit=1000", "/v1/audit?subjectType=model"]) {
      const { text, items } = await page("gho_empty", path);
      expect(items).toEqual([]);
      expect(JSON.parse(text)).toEqual({ items: [] });
    }
  });

  it("is a stable, side-effect-free read: repeated reads return identical bytes and write no audit rows", async () => {
    const before = await rows();
    const first = await page("gho_pager"), again = await page("gho_pager");
    await page("gho_empty"); await page("gho_empty");
    expect(again.text).toBe(first.text);
    expect(await rows()).toBe(before);
  });

  it("recomputes the 100-event window when the caller's project scope widens, and returns to the same bytes when it narrows", async () => {
    const before = await page("gho_pager");
    const mBeta = randomUUID();
    await db`insert into domain_projects(organization_id,id,archived_at) values(${tenant},'beta',null)`;
    await db`insert into models(id,organization_id,project_id,name) values(${mBeta},${tenant},'beta','Beta')`;
    for (let i = 1; i <= 3; i++) await event(`beta.${i}`, "model", mBeta);
    // Without a beta grant the new events are not in the window at all.
    expect((await page("gho_pager")).text).toBe(before.text);
    await db`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at,revoked_at)
      values(${tenant},'beta',${pager},ARRAY['models:read'],null,null)`;
    const widened = (await page("gho_pager")).items.map(item => item.kind);
    expect(widened).toHaveLength(100);
    expect(widened.slice(0, 1)).toEqual([before.items[3]!.kind]);
    expect(widened.slice(-3)).toEqual(["beta.1", "beta.2", "beta.3"]);
    await db`update domain_project_grants set revoked_at=now() where organization_id=${tenant} and project_id='beta' and user_id=${pager}`;
    expect((await page("gho_pager")).text).toBe(before.text);
  });

  it("orders events with equal timestamps by event id, the repository's declared tie-breaker, on every read", async () => {
    const tie = new Date(Date.UTC(2026, 11, 2, 1, 0, 0)).toISOString();
    for (const kind of ["tie.c", "tie.a", "tie.b"])
      await db`insert into audit_events(organization_id,actor_id,kind,subject_type,subject_id,payload,created_at)
        values(${tenant},${pager},${kind},'model',${mPaged},'{}',${tie})`;
    // The repository loads audit_events "order by created_at, id"; insertion order is not the tie-breaker.
    const declared = (await db`select kind from audit_events where organization_id=${tenant} and created_at=${tie} order by created_at, id`)
      .map(row => row.kind);
    const first = await page("gho_pager"), again = await page("gho_pager");
    expect(first.items.slice(-3).map(item => item.kind)).toEqual(declared);
    expect(again.text).toBe(first.text);
  });

  it("keeps historical events bound to their subject id when the subject's record is corrected", async () => {
    const before = await page("gho_pager");
    const stored = await db`select id, kind, subject_type, subject_id, payload, created_at from audit_events
      where organization_id=${tenant} order by created_at, id`;
    await db`update models set name='Paged (corrected)' where id=${mPaged}`;
    expect((await page("gho_pager")).text).toBe(before.text);
    expect(await db`select id, kind, subject_type, subject_id, payload, created_at from audit_events
      where organization_id=${tenant} order by created_at, id`).toEqual(stored);
  });

  it("denies a member whose user is disabled, with no items, and serves the same page once re-enabled", async () => {
    const before = await page("gho_pager");
    await db`update users set disabled_at=now() where id=${pager}`;
    try {
      const denied = await request("gho_pager");
      expect(denied.status).toBe(403);
      const body = await denied.json() as Record<string, unknown>;
      expect(body).not.toHaveProperty("items");
      expect(body).toEqual({ error: "membership_required" });
    } finally { await db`update users set disabled_at=null where id=${pager}`; }
    expect((await page("gho_pager")).text).toBe(before.text);
  });

  it("applies a membership role change on the next read and never rewrites the stored history", async () => {
    const history = () => db`select id, organization_id, actor_id, kind, subject_type, subject_id, payload, created_at
      from audit_events where organization_id=${tenant} order by created_at, id`;
    const stored = await history(), before = await page("gho_pager");
    const role = (next: string) => db`update memberships set role=${next} where organization_id=${tenant} and user_id=${pager}`;
    try {
      // Promotion to admin adds billing scope: the hidden billing events now share the 100-event window.
      await role("admin");
      const promoted = (await page("gho_pager")).items.map(item => item.kind);
      expect(promoted).toHaveLength(100);
      expect(promoted).toContain("hidden.101");
      expect(promoted.filter(kind => kind.startsWith("hidden.")).length).toBeGreaterThan(1);
      // A reviewer-role member is refused the organization feed outright, with no items.
      await role("reviewer");
      const refused = await request("gho_pager");
      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual({ error: "permission_denied" });
      // Demotion back to analyst restores exactly the earlier page.
      await role("analyst");
      expect((await page("gho_pager")).text).toBe(before.text);
    } finally { await role("analyst"); }
    // Neither the role changes nor the reads touched audit history: same rows, same subjects, same timestamps.
    expect(await history()).toEqual(stored);
  });
});

// #83/#112 (queue S02-T13): the scoped feed after a real database restart and a pg_dump/pg_restore copy.
describe.skipIf(!restore)("restored audit scope against PostgreSQL", () => {
  let written: { org: string; member: string; feeds: Record<string, string> };
  let db: ReturnType<typeof postgres>, store: ReturnType<typeof postgresRepository>;
  const read = (token: string) =>
    createApp(store, written.org, security).request("/v1/audit", { headers: { Authorization: `Bearer ${token}` } });
  beforeAll(() => {
    if (!new URL(restore!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    written = JSON.parse(readFileSync(evidence!, "utf8"));
    db = postgres(restore!, { onnotice: () => {} }); store = postgresRepository(restore!);
  });
  afterAll(async () => { await store?.close(); await db?.end(); });

  it("returns byte-identical scoped feeds for member, viewer, owner and admin", async () => {
    for (const [token, text] of Object.entries(written.feeds)) {
      const response = await read(token);
      expect(response.status, token).toBe(200);
      expect(await response.text(), token).toBe(text);
    }
    expect((await read("gho_support")).status).toBe(403);
  });

  it("applies a grant revoked after the restore on the next read", async () => {
    await db`update domain_project_grants set revoked_at=now() where organization_id=${written.org} and user_id=${written.member} and project_id='alpha'`;
    const items = ((await (await read("gho_member")).json()) as { items: { kind: string }[] }).items;
    expect(kinds(items)).toEqual(["fixture.review.member", "fixture.model.legacy", "fixture.tool.member", "fixture.model.last"]);
  });

  it("keeps restored audit history append-only", async () => {
    await expect(db`delete from audit_events where organization_id=${written.org}`).rejects.toMatchObject({ code: "23514" });
  });
});
