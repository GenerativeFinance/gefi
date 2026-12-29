// #1569-#1573: stored funding applications over HTTP on PostgreSQL, through the application role without BYPASSRLS. Every person,
// funder, notice and amount is fictional. Nothing is sent to a funder and no money moves: a person records what happened elsewhere.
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
import { approval, fundingPackage, hash, notice, ORG, OTHER, PEOPLE, personId, PROJECT, provision, subject, type Person } from "./funding-records-fixture.js";

const url = process.env.TEST_FUNDING_DATABASE_URL;
const github = (org: string, person: Person) => `github|${(org === ORG ? 9300 : 9400) + PEOPLE.indexOf(person)}`;
const base = `/v1/projects/${PROJECT}/funding`, app$ = (id: string) => `${base}/applications/${id}`;
/** Dated when it is built, just before the request: after the export it follows and never in the future, whatever day the suite runs. */
const external = () => ({ externalReference: "REF-1", evidenceDigest: hash("e"), occurredAt: new Date().toISOString(), sourceTimeZone: "America/New_York" });
const deadline = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");

describe.skipIf(!url)("funding applications over HTTP on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, app: ReturnType<typeof createApp>;
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "funding-fixture", verifyIdentity: async request => {
    const token = request.headers.get("authorization")?.replace(/^Bearer gho_/, "") ?? "", [org, person] = token.startsWith("other-") ? [OTHER, token.slice(6)] : [ORG, token], iat = Math.floor(Date.now() / 1000);
    return (PEOPLE as readonly string[]).includes(person) ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: github(org, person as Person), aud: "funding-fixture", iat, exp: iat + 60 } } : { active: false };
  } };
  const call = async (who: string, method: "GET" | "POST", path: string, body?: unknown, key: string | null = crypto.randomUUID()) => {
    const response = await app.request(path, { method, headers: { authorization: `Bearer gho_${who}`, "content-type": "application/json", ...(key === null ? {} : { "Idempotency-Key": key }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
    return { status: response.status, body: await response.json() as any };
  };
  const rows = async (id: string) => (await admin`select count(*)::int as n from domain_funding_records where application_id = ${id}`)[0]!.n as number;
  /** A package with a checked notice and, unless told otherwise, an independent approval. Returns the package digest. */
  async function prepared(id: string, options: { notice?: object; approve?: boolean } = {}) {
    const made = await call("preparer", "POST", `${base}/applications`, fundingPackage(id));
    expect(made.status).toBe(201);
    expect((await call("finance", "POST", `${app$(id)}/notices`, notice({ deadline: deadline(25), ...options.notice }))).status).toBe(201);
    if (options.approve !== false) expect((await call("reviewer", "POST", `${app$(id)}/reviews`, approval(made.body.packageDigest))).status).toBe(201);
    return made.body.packageDigest as string;
  }
  const reasons = async (id: string) => { const { body } = await call("finance", "POST", `${app$(id)}/exports`); return body.exported ? ["exported"] : body.reasons ?? [body.error]; };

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

  it("refuses a funder that is not fictional, before anything is stored", async () => {
    expect((await call("preparer", "POST", `${base}/applications`, fundingPackage("real-funder", { audienceId: "national-science-fund" }))).body).toEqual({ error: "funding_funder_not_synthetic" });
    expect(await rows("real-funder")).toBe(0);
  });

  it("keeps an application in its preparer's unfinished work until it is submitted or dropped", async () => {
    const id = "unfinished", mine = async (person = "preparer") => (await call(person, "GET", "/v1/open-work")).body.unfinished.filter((row: { id: string }) => row.id === id);
    const item = (reason: string) => [{ kind: "application", id, projectId: PROJECT, reason }], packageDigest = await prepared(id, { approve: false });
    expect(await mine()).toEqual(item("not_submitted"));
    for (const person of ["finance", "reviewer", "viewer"]) expect(await mine(person), person).toEqual([]);
    expect((await call("reviewer", "POST", `${app$(id)}/reviews`, { ...approval(packageDigest), decision: "reject" })).status).toBe(201);
    expect(await mine()).toEqual(item("sent_back"));
    expect((await call("preparer", "POST", `${app$(id)}/withdrawal`, { reason: "The call was cancelled" })).status).toBe(201);
    expect(await mine()).toEqual([]);
  });

  it("takes an approved calculation through review, a manual submission, an award and its obligations, without moving cash", async () => {
    const id = "journey", packageDigest = await prepared(id, { approve: false });
    expect((await call("viewer", "GET", app$(id))).body).toMatchObject({ stage: "draft", detail: "not_approved" });
    // The preparer cannot review their own package. An independent reviewer reads exactly what they approve.
    expect((await call("preparer", "POST", `${app$(id)}/reviews`, approval(packageDigest))).body).toEqual({ error: "independent_reviewer_required" });
    expect((await call("reviewer", "GET", `${app$(id)}/review-copy`)).status).toBe(200);
    expect((await call("viewer", "GET", `${app$(id)}/review-copy`)).status).toBe(404);
    // Whoever may prepare it reads the entries back. Reading or reviewing alone does not open that copy.
    const working = await call("preparer", "GET", `${app$(id)}/working-copy`);
    expect(working).toMatchObject({ status: 200, body: { packageDigest, application: { id, projectId: PROJECT }, stated: null, acceptedTermsDigest: null, obligations: [] } });
    for (const person of ["viewer", "reviewer", "outsider"] as const) expect((await call(person, "GET", `${app$(id)}/working-copy`)).status, person).toBe(404);
    expect((await call("reviewer", "POST", `${app$(id)}/reviews`, approval(packageDigest))).status).toBe(201);
    const exported = await call("finance", "POST", `${app$(id)}/exports`, undefined, "journey-export");
    expect(exported.body).toMatchObject({ exported: true, packageDigest });
    expect((await call("finance", "POST", `${app$(id)}/exports`, undefined, "journey-export")).body).toEqual(exported.body);
    const stated = { id: "stated-s1", kind: "submission_stated", submissionId: "s1", packageDigest, noticeRevision: "r1", replaces: null, ...external() };
    const first = await call("finance", "POST", `${app$(id)}/submissions`, stated, "stated");
    expect(first.body.error).toBeUndefined();
    expect(first.status).toBe(201);
    // The same statement again under its key writes nothing. A second statement of the same submission is refused.
    const before = await rows(id);
    expect((await call("finance", "POST", `${app$(id)}/submissions`, stated, "stated")).status).toBe(201);
    expect((await call("finance", "POST", `${app$(id)}/submissions`, stated, "stated-again")).status).toBe(409);
    expect(await rows(id)).toBe(before);
    // A portal visit cannot be recorded: no portal is approved.
    expect((await call("finance", "POST", `${app$(id)}/submissions`, { id: "visit", kind: "portal_visited", submissionId: "s1", portalUrl: "https://portal.example.invalid/" })).status).toBe(409);
    const check = { id: "check", kind: "acknowledgment_checked", submissionId: "s1", packageDigest, matches: true, discrepancy: null, ...external() };
    expect((await call("finance", "POST", `${app$(id)}/submissions`, check)).body).toEqual({ error: "funding_check_not_independent" });
    expect((await call("preparer", "POST", `${app$(id)}/submissions`, check)).status).toBe(201);
    const award = { id: "award", kind: "award_recorded", submissionId: "s1", ...external(), amount: { currency: "USD", minor: "4000000" }, restrictions: ["Pilot only"], outstandingConditions: [], acceptedTermsDigest: hash("f") };
    expect((await call("finance", "POST", `${app$(id)}/submissions`, award)).status).toBe(201);
    const obligations = [{ id: "o1", submissionId: "s1", termsDigest: hash("f"), clause: "Deliver the pilot", kind: "milestone", milestoneId: "m1", dueOn: "2027-09-01", timeZone: "America/New_York",
      ownerId: personId(ORG, "finance"), reviewerId: personId(ORG, "reviewer"), requiredEvidence: ["report"] }];
    expect((await call("finance", "POST", `${app$(id)}/obligations`, { obligations })).status).toBe(201);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
    expect((await call("finance", "POST", `${app$(id)}/obligation-events`, { id: "e1", kind: "evidence", obligationId: "o1", evidenceId: "report", sha256: hash("a"), occurredOn: today })).status).toBe(201);
    expect((await call("cash", "POST", `${app$(id)}/obligation-events`, { id: "e2", kind: "review", obligationId: "o1", decision: "accept", reason: "Read" })).body).toEqual({ error: "funding_review_not_independent" });
    const done = await call("reviewer", "POST", `${app$(id)}/obligation-events`, { id: "e3", kind: "review", obligationId: "o1", decision: "accept", reason: "Read" });
    expect(done.body).toMatchObject({ stage: "awarded", detail: "confirmed_award", cashAvailableChangeMinor: "0", obligations: [{ obligationId: "o1", state: "met" }] });
    expect((await call("finance", "GET", `${app$(id)}/audit`)).status).toBe(200);
    expect((await call("viewer", "GET", `${base}/shortlist`)).body).toContainEqual({ applicationId: id, stage: "awarded", detail: "confirmed_award", packageDigest });
  });

  it("stops the export after a changed deadline, a rejection, a withdrawn call or a withdrawn application", async () => {
    const changed = await prepared("changed");
    expect((await call("finance", "POST", `${app$("changed")}/notices`, notice({ deadline: deadline(5) }))).status).toBe(201);
    expect(await reasons("changed")).toEqual(["notice_not_reviewed"]);
    expect((await call("reviewer", "POST", `${app$("changed")}/reviews`, approval(changed))).status).toBe(201);
    expect(await reasons("changed")).toEqual(["exported"]);
    const rejected = await prepared("rejected", { approve: false });
    expect((await call("reviewer", "POST", `${app$("rejected")}/reviews`, approval(rejected, { decision: "reject", reason: "The gap is not shown" }))).status).toBe(201);
    expect(await reasons("rejected")).not.toEqual(["exported"]);
    await prepared("withdrawn-call", { notice: { state: "withdrawn" } });
    expect(await reasons("withdrawn-call")).toEqual(["notice_not_open"]);
    await prepared("dropped");
    expect((await call("finance", "POST", `${app$("dropped")}/withdrawal`, { reason: "Not now" })).status).toBe(201);
    expect(await reasons("dropped")).toEqual(["funding_application_withdrawn"]);
  });

  it("names the reason when a leaving organization starts new work, and still lets it withdraw", async () => {
    await prepared("before-cutoff");
    await admin`update organizations set frozen_at = now() where id = ${ORG}`;
    try {
      expect(await call("preparer", "POST", `${base}/applications`, fundingPackage("after-cutoff"))).toMatchObject({ status: 409, body: { error: "organization_frozen" } });
      expect((await call("finance", "POST", `${app$("before-cutoff")}/withdrawal`, { reason: "The organization is leaving" })).status).toBe(201);
    } finally { await admin`update organizations set frozen_at = null where id = ${ORG}`; }
  });

  it("stops a person whose access was revoked at the next request, and shows nothing to anyone outside", async () => {
    await prepared("revoked");
    await admin`delete from domain_project_grants where organization_id = ${ORG} and project_id = ${PROJECT} and user_id = ${personId(ORG, "finance")}`;
    expect((await call("finance", "POST", `${app$("revoked")}/exports`)).status).toBe(404);
    expect((await call("finance", "GET", app$("revoked"))).status).toBe(404);
    expect((await call("outsider", "GET", app$("revoked"))).status).toBe(404);
    expect([401, 403]).toContain((await call("other-preparer", "GET", app$("revoked"))).status);
    expect((await call("preparer", "POST", `${base}/applications`, fundingPackage("no-key"), null)).body).toEqual({ error: "idempotency_key_required" });
  });
});
