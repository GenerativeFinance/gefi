// #1569-#1573: stored funding applications on PostgreSQL, through the application role without BYPASSRLS. Synthetic data only.
// scripts/test-funding-records.sh runs this file, restarts the server and runs funding-records-restart.test.ts on what it left.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approval, external, fundingAs, fundingPackage, gap, hash, notice, ORG, OTHER, personId, PROJECT, provision, type Person } from "./funding-records-fixture.js";

const url = process.env.TEST_FUNDING_DATABASE_URL;
const outcome = (value: Promise<unknown>) => value.then(() => "accepted", error => (error as { code?: string }).code === "42501" ? "row_level_security" : (error as Error).message);

describe.skipIf(!url)("funding records on PostgreSQL", () => {
  let admin: postgres.Sql, app: postgres.Sql, repository: Repository, other: Repository;
  const as = (person: Person, org = ORG, repo = repository, now?: () => Date) => fundingAs(repo, person, org, now);
  /** A package with a checked notice and, unless told otherwise, an independent approval. */
  async function prepared(id: string, options: { change?: object; notice?: object; approve?: boolean } = {}) {
    const { packageDigest } = await as("preparer").prepare(PROJECT, `${id}-package`, fundingPackage(id, options.change));
    await as("finance").checkNotice(PROJECT, id, `${id}-notice`, notice(options.notice));
    if (options.approve !== false) await as("reviewer").review(PROJECT, id, `${id}-review`, approval(packageDigest));
    return packageDigest;
  }
  const stage = async (id: string) => { const { stage, detail } = await as("viewer").inspect(PROJECT, id); return `${stage}:${detail}`; };
  const stated = (packageDigest: string, submissionId = "s1", replaces: string | null = null) => ({ id: `stated-${submissionId}`, kind: "submission_stated", submissionId, packageDigest, noticeRevision: "r1", replaces, ...external });

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    process.env.PGUSER = DATABASE_ROLES.application;
    // Two pools stand for two API processes. Both connect as the application role.
    repository = postgresRepository(url!); other = postgresRepository(url!); app = postgres(url!, { max: 1, onnotice: () => {} });
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), other?.close(), app?.end(), admin?.end()]); });

  it("runs as an application role that cannot bypass row-level security", async () => {
    expect(await app`select rolname, rolsuper, rolbypassrls from pg_roles where rolname = current_user`).toEqual([{ rolname: "gefi_app", rolsuper: false, rolbypassrls: false }]);
  });

  it("takes one application from a bound calculation to an award and its obligations without changing cash", async () => {
    const id = "journey", packageDigest = await prepared(id, { approve: false });
    expect(await stage(id)).toBe("draft:not_approved");
    expect(await as("finance").exportPackage(PROJECT, id, "early")).toEqual({ exported: false, reasons: ["not_approved"] });
    expect(await outcome(as("finance").recordSubmission(PROJECT, id, "too-early", stated(packageDigest)))).toBe("funding_package_not_exported");
    await as("reviewer").review(PROJECT, id, "journey-review", approval(packageDigest));
    expect(await stage(id)).toBe("approved:ready_for_a_person_to_submit");
    const exported = await as("finance").exportPackage(PROJECT, id, "journey-export");
    expect(exported).toMatchObject({ exported: true, packageDigest, dissent: ["The timing leaves no slack"] });
    expect(await as("finance").exportPackage(PROJECT, id, "journey-export")).toEqual(exported);
    await as("finance").recordSubmission(PROJECT, id, "journey-stated", stated(packageDigest));
    expect(await stage(id)).toBe("submitted:submission_stated");
    expect(await outcome(as("preparer").prepare(PROJECT, "after", fundingPackage(id, { matchMinor: "0", audienceId: "fictional-someone-else" })))).toBe("funding_already_submitted");
    expect(await outcome(as("finance").withdraw(PROJECT, id, "late-withdrawal", { reason: "x" }))).toBe("funding_already_submitted");
    const check = { id: "check", kind: "acknowledgment_checked", submissionId: "s1", packageDigest, matches: true, discrepancy: null, ...external };
    expect(await outcome(as("finance").recordSubmission(PROJECT, id, "own-check", check))).toBe("funding_check_not_independent");
    await as("preparer").recordSubmission(PROJECT, id, "checked", check);
    const obligations = [{ id: "o1", submissionId: "s1", termsDigest: hash("f"), clause: "Deliver the pilot", kind: "milestone", milestoneId: "m1", dueOn: "2027-09-01", timeZone: "America/New_York", ownerId: personId(ORG, "finance"), reviewerId: personId(ORG, "reviewer"), requiredEvidence: ["report"] }];
    expect(await outcome(as("finance").setObligations(PROJECT, id, "no-award", { obligations }))).toBe("funding_award_not_on_record");
    await as("finance").recordSubmission(PROJECT, id, "award", { id: "award", kind: "award_recorded", submissionId: "s1", ...external, amount: { currency: "USD", minor: "4000000" }, restrictions: ["Pilot only"], outstandingConditions: [], acceptedTermsDigest: hash("f") });
    expect(await outcome(as("finance").setObligations(PROJECT, id, "wrong-terms", { obligations: [{ ...obligations[0], termsDigest: hash("0") }] }))).toBe("funding_terms_changed:o1");
    await as("finance").setObligations(PROJECT, id, "obligations", { obligations });
    await as("finance").recordObligation(PROJECT, id, "evidence", { id: "e1", kind: "evidence", obligationId: "o1", evidenceId: "report", sha256: hash("a"), occurredOn: "2027-01-05" });
    expect(await outcome(as("cash").recordObligation(PROJECT, id, "wrong-reviewer", { id: "e2", kind: "review", obligationId: "o1", decision: "accept", reason: "Read" }))).toBe("funding_review_not_independent");
    const done = await as("reviewer").recordObligation(PROJECT, id, "accepted", { id: "e3", kind: "review", obligationId: "o1", decision: "accept", reason: "Read" });
    expect(done).toMatchObject({ stage: "awarded", detail: "confirmed_award", cashAvailableChangeMinor: "0", obligations: [{ obligationId: "o1", state: "met" }] });
    expect(done.history.map(entry => entry.kind)).toEqual(["package", "notice", "review", "export", "submission", "submission", "submission", "obligations", "obligation", "obligation"]);
  });

  it("stops the export when the calculation, the notice, the reviewer or the package changes", async () => {
    const reasons = async (id: string, now?: () => Date) => { const result = await as("finance", ORG, repository, now).exportPackage(PROJECT, id, `${id}-try`); return result.exported ? ["exported"] : result.reasons; };
    await prepared("closed", { notice: { state: "closed" } });
    expect(await reasons("closed")).toEqual(["notice_not_open"]);
    await prepared("deadline");
    expect(await reasons("deadline", () => new Date("2027-01-20T12:00:00Z"))).toEqual(["deadline_passed"]);
    await prepared("edited");
    await as("preparer").prepare(PROJECT, "edited-again", fundingPackage("edited", { audienceId: "fictional-another-funder" }));
    expect(await reasons("edited")).toEqual(["not_approved"]);
    await prepared("other-gap", { change: { fundingGapRunDigest: hash("0") } });
    expect(await reasons("other-gap")).toEqual(["gap_for_another_calculation"]);
    await prepared("lapsed");
    // The cash reviewer rejects one result after the application was approved.
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_cash_review_decisions set decision = 'reject' where review_id = (select id from domain_cash_reviews where artifact_sha256 = ${gap.sources.dated.artifactSha256})`; });
    expect(await reasons("lapsed")).toEqual([`gap_source_not_current:${gap.sources.dated.runId}`]);
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_cash_review_decisions set decision = 'approve'`; });
    // The cash approval counts only while the person who gave it can still review.
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${personId(ORG, "cash")}`;
    expect(await reasons("lapsed")).toEqual([`gap_source_not_current:${gap.sources.dated.runId}`, `gap_source_not_current:${gap.sources.monthly.runId}`]);
    await admin`update domain_project_grants set revoked_at = null where user_id = ${personId(ORG, "cash")}`;
    // A recalled model: the cash service stops the run when its policy is revoked, and so does the export.
    const [{ model_id: recalled }] = await admin`select model_id from domain_cash_runs where manifest_id = (select manifest_id from domain_cash_reviews where artifact_sha256 = ${gap.sources.dated.artifactSha256})` as unknown as [{ model_id: string }];
    const recall = (change: string) => admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql.unsafe(`update domain_cash_policies set ${change} where model_id = '${recalled}'`); });
    for (const [change, back] of [["revoked_at = now()", "revoked_at = null"], ["minor_digits = 3", "minor_digits = 2"]] as const) {
      await recall(change);
      expect(await reasons("lapsed")).toEqual([`gap_source_not_current:${gap.sources.dated.runId}`]);
      await recall(back);
    }
    // The cash service would not count these people either: another role, or no right to read models.
    for (const [lose, back] of [["update memberships set role = 'support'", "update memberships set role = 'analyst'"], ["update domain_project_grants set permissions = array_remove(permissions, 'models:read')", "update domain_project_grants set permissions = array_append(permissions, 'models:read')"]]) {
      await admin.unsafe(`${lose} where user_id = '${personId(ORG, "cash")}'`);
      expect((await reasons("lapsed")).length).toBe(2);
      await admin.unsafe(`${back} where user_id = '${personId(ORG, "cash")}'`);
    }
    // A second review of the same result that ends in a rejection counts, although the first approval stands.
    const second = async (sql: postgres.TransactionSql) => { await sql`set local session_replication_role = replica`; const dated = gap.sources.dated.artifactSha256, [row] = await sql`insert into domain_cash_reviews select (jsonb_populate_record(r, jsonb_build_object('id', gen_random_uuid(), 'idempotency_key', 'second', 'reviewer_ids', array[${personId(ORG, "reviewer")}]::text[]))).* from domain_cash_reviews r where artifact_sha256 = ${dated} returning id`;
      await sql`insert into domain_cash_review_decisions(id, organization_id, project_id, review_id, actor_id, decision, reason, created_at) values (gen_random_uuid(), ${ORG}, ${PROJECT}, ${row!.id}, ${personId(ORG, "reviewer")}, 'reject', 'Synthetic', now())`; };
    await admin.begin(second);
    expect(await reasons("lapsed")).toEqual([`gap_source_not_current:${gap.sources.dated.runId}`]);
    // Taking away the access of the person who objected does not take the objection away.
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${personId(ORG, "reviewer")}`;
    expect(await reasons("lapsed")).toContain(`gap_source_not_current:${gap.sources.dated.runId}`);
    await admin`update domain_project_grants set revoked_at = null where user_id = ${personId(ORG, "reviewer")}`;
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`delete from domain_cash_review_decisions where review_id in (select id from domain_cash_reviews where idempotency_key = 'second')`; await sql`delete from domain_cash_reviews where idempotency_key = 'second'`; });
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${personId(ORG, "reviewer")}`;
    expect(await reasons("lapsed")).toEqual(["reviewer_grant_inactive"]);
    await admin`update domain_project_grants set revoked_at = null where user_id = ${personId(ORG, "reviewer")}`;
    // Approval to calculate is not permission to send the result out: a run bound to data nobody may share stops the export.
    const { runId, artifactSha256 } = gap.sources.dated, [stored] = await admin`select m.id, m.manifest from domain_run_manifests m join domain_cash_reviews r on r.manifest_id = m.id where r.artifact_sha256 = ${artifactSha256}`;
    const { manifestId, body } = await buildManifest({ ...stored!.manifest.body, datasets: [{ datasetId: "ledger", snapshotId: "snapshot-1", snapshotDigest: hash("a"), schemaDigest: hash("b"), policyDigest: hash("c") }] });
    const put = (id: string, manifest: unknown) => admin.begin(async sql => { await sql`set local session_replication_role = replica`;
      await sql`update domain_run_manifests set id = ${id}, manifest = ${JSON.stringify(manifest)}::text::jsonb where id in (${stored!.id}, ${manifestId})`; await sql`update domain_cash_runs set manifest_id = ${id} where manifest_id in (${stored!.id}, ${manifestId})`; await sql`update domain_cash_reviews set manifest_id = ${id} where manifest_id in (${stored!.id}, ${manifestId})`; });
    await put(manifestId, { manifestId, body });
    expect(await reasons("lapsed")).toEqual([`gap_source_not_shareable:${runId}`]);
    await put(stored!.id, stored!.manifest);
    expect(await reasons("lapsed")).toEqual(["exported"]);
  });

  it("needs a new review when the notice facts change after the approval", async () => {
    const attempt = async (key: string) => { const result = await as("finance").exportPackage(PROJECT, "notice", key); return result.exported ? ["exported"] : result.reasons; };
    const packageDigest = await prepared("notice", { notice: { deadline: "2027-01-04T12:00:00Z", ceilingMinor: "100" } });
    expect(await attempt("n1")).toEqual(["above_notice_ceiling", "deadline_passed"]);
    await as("preparer").checkNotice(PROJECT, "notice", "easier", notice());
    expect(await attempt("n2")).toEqual(["notice_not_reviewed"]);
    await as("reviewer").review(PROJECT, "notice", "again", approval(packageDigest));
    // Looking at the same facts again, from a newer download, needs no new review.
    await as("finance").checkNotice(PROJECT, "notice", "same", { ...notice(), sourceDigest: hash("7") });
    expect(await attempt("n3")).toEqual(["exported"]);
  });

  it("does not let one reviewer outvote another, or a package someone else may review", async () => {
    const packageDigest = await prepared("refused", { approve: false }), attempt = async (key: string) => { const result = await as("finance").exportPackage(PROJECT, "refused", key); return result.exported ? ["exported"] : result.reasons; };
    await as("cash").review(PROJECT, "refused", "no", approval(packageDigest, { decision: "reject" }));
    await as("reviewer").review(PROJECT, "refused", "yes", approval(packageDigest));
    expect(await attempt("r1")).toEqual(["not_approved"]);
    await as("cash").review(PROJECT, "refused", "yes-now", approval(packageDigest));
    expect(await attempt("r2")).toEqual(["exported"]);
    await admin`update memberships set role = 'support' where user_id = ${personId(ORG, "cash")}`;
    expect(await outcome(as("cash").review(PROJECT, "refused", "support", approval(packageDigest)))).toBe("reviewer_role_required");
    await admin`update memberships set role = 'analyst' where user_id = ${personId(ORG, "cash")}`;
    const own = await as("preparer").prepare(PROJECT, "own-package", fundingPackage("own", { applicantId: personId(ORG, "reviewer") }));
    expect(await outcome(as("reviewer").review(PROJECT, "own", "applicant", approval(own.packageDigest)))).toBe("independent_reviewer_required");
  });

  it("lets the reviewer read exactly what they approve", async () => {
    const packageDigest = await prepared("reading", { approve: false }), read = await as("reviewer").readForReview(PROJECT, "reading");
    expect(read).toMatchObject({ packageDigest, problems: [], preview: { requested: { minor: "4500000" } }, application: { id: "reading" }, notice: { notice: { ceilingMinor: "5000000" } }, fundingGap: { calculationSha256: gap.calculationSha256 } });
    expect(await Promise.all([as("viewer"), as("finance"), as("reviewer", OTHER)].map(who => outcome(who.readForReview(PROJECT, "reading"))))).toEqual(["not_found", "not_found", "not_found"]);
  });

  /** Submitted, acknowledged by somebody else, then whatever the funder answered. */
  async function answered(id: string, kind: string, change: object = {}) {
    const packageDigest = await prepared(id);
    await as("finance").exportPackage(PROJECT, id, `${id}-export`);
    await as("finance").recordSubmission(PROJECT, id, `${id}-stated`, stated(packageDigest));
    await as("preparer").recordSubmission(PROJECT, id, `${id}-check`, { id: "check", kind: "acknowledgment_checked", submissionId: "s1", packageDigest, matches: true, discrepancy: null, ...external });
    await as("finance").recordSubmission(PROJECT, id, `${id}-answer`, { id: "answer", kind, submissionId: "s1", ...external, ...change });
    return packageDigest;
  }

  it("shows a changed package after a return as its own draft, linked to the first submission", async () => {
    await answered("returned", "returned_for_changes");
    expect(await stage("returned")).toBe("draft:returned_by_funder");
    const { packageDigest } = await as("preparer").prepare(PROJECT, "returned-again", fundingPackage("returned", { audienceId: "fictional-second-round" }));
    expect(await stage("returned")).toBe("draft:not_approved");
    await as("reviewer").review(PROJECT, "returned", "returned-review-2", approval(packageDigest));
    expect(await stage("returned")).toBe("approved:ready_for_a_person_to_submit");
    await as("finance").exportPackage(PROJECT, "returned", "returned-export-2");
    expect(await outcome(as("finance").recordSubmission(PROJECT, "returned", "unlinked", stated(packageDigest, "s2")))).toBe("funding_earlier_submission_not_named");
    await as("finance").recordSubmission(PROJECT, "returned", "linked", stated(packageDigest, "s2", "s1"));
    expect(await stage("returned")).toBe("submitted:submission_stated");
  });

  it("makes no file after the submission was withdrawn", async () => {
    await answered("pulled", "withdrawn");
    expect(await outcome(as("finance").exportPackage(PROJECT, "pulled", "after"))).toBe("funding_already_submitted");
    await prepared("dropped");
    await as("finance").withdraw(PROJECT, "dropped", "dropped-withdrawal", { reason: "Not now" });
    expect(await outcome(as("finance").exportPackage(PROJECT, "dropped", "after-2"))).toBe("funding_application_withdrawn");
  });

  it("starts the obligations again when the funder's terms change", async () => {
    const amount = { currency: "USD", minor: "4000000" };
    await answered("terms", "award_recorded", { amount, restrictions: [], outstandingConditions: [], acceptedTermsDigest: hash("f") });
    const one = (termsDigest: string) => ({ obligations: [{ id: "o1", submissionId: "s1", termsDigest, clause: "Deliver", kind: "milestone", milestoneId: "m1", dueOn: "2027-09-01", timeZone: "Pacific/Auckland", ownerId: personId(ORG, "finance"), reviewerId: personId(ORG, "reviewer"), requiredEvidence: ["report"] }] });
    await as("finance").setObligations(PROJECT, "terms", "set-1", one(hash("f")));
    // It is already 6 January in Auckland.
    await as("finance", ORG, repository, () => new Date("2027-01-05T20:00:00Z")).recordObligation(PROJECT, "terms", "ev-1", { id: "e1", kind: "evidence", obligationId: "o1", evidenceId: "report", sha256: hash("a"), occurredOn: "2027-01-06" });
    expect(await outcome(as("finance").setObligations(PROJECT, "terms", "set-again", one(hash("f"))))).toBe("funding_obligations_in_use");
    await as("finance").recordSubmission(PROJECT, "terms", "amend", { id: "amend", kind: "award_amended", submissionId: "s1", ...external, amount, outstandingConditions: [], acceptedTermsDigest: hash("9") });
    expect(await as("viewer").inspect(PROJECT, "terms")).toMatchObject({ obligationsCurrent: false, obligations: [{ state: "in_review" }] });
    expect(await outcome(as("reviewer").recordObligation(PROJECT, "terms", "old-terms", { id: "e2", kind: "review", obligationId: "o1", decision: "accept", reason: "Read" }))).toBe("funding_terms_changed");
    expect(await as("finance").setObligations(PROJECT, "terms", "set-2", one(hash("9")))).toMatchObject({ obligationsCurrent: true, obligations: [{ state: "open", missing: ["report"] }] });
  });

  it("says nothing about an application id that another project uses", async () => {
    await prepared("shared-id", { approve: false });
    await admin`insert into domain_projects(organization_id, id) values (${ORG}, 'second-project') on conflict do nothing`;
    await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${ORG}, 'second-project', ${personId(ORG, "preparer")}, ${["runs:read", "evidence:read", "evidence:write"]})`;
    const there = (id: string) => as("preparer").prepare("second-project", `there-${id}`, fundingPackage(id, { projectId: "second-project" }));
    expect((await there("shared-id")).history).toHaveLength(1);
    expect((await there("fresh-id")).history).toHaveLength(1);
    expect((await as("preparer").inspect(PROJECT, "shared-id")).history).toHaveLength(2);
    // Reading the right one through the wrong project finds nothing.
    await prepared("only-here", { approve: false });
    expect(await outcome(as("preparer").inspect("second-project", "only-here"))).toBe("not_found");
  });

  it("keeps the preparer, the reviewer, outsiders and the other organization apart", async () => {
    const packageDigest = await prepared("private", { approve: false });
    expect(await outcome(as("preparer").review(PROJECT, "private", "self", approval(packageDigest)))).toBe("independent_reviewer_required");
    expect(await outcome(as("finance").review(PROJECT, "private", "no-right", approval(packageDigest)))).toBe("not_found");
    expect(await outcome(as("reviewer").review(PROJECT, "private", "stale", approval(hash("0"))))).toBe("funding_package_changed");
    expect(await outcome(as("finance").prepare(PROJECT, "not-me", fundingPackage("forged")))).toBe("preparer_mismatch");
    const hidden = [as("outsider").inspect(PROJECT, "private"), as("viewer", OTHER).inspect(PROJECT, "private"), as("viewer").inspect(PROJECT, "never-made"), as("viewer").inspect("another-project", "private"), as("viewer").exportPackage(PROJECT, "private", "x")];
    expect(await Promise.all(hidden.map(outcome))).toEqual(hidden.map(() => "not_found"));
    expect(await as("viewer", OTHER).shortlist(PROJECT)).toEqual([]);
    expect((await as("viewer").shortlist(PROJECT)).find(row => row.applicationId === "private")).toEqual({ applicationId: "private", stage: "draft", detail: "not_approved", packageDigest });
  });

  it("writes a retried request once across two processes and refuses a reused key", async () => {
    await prepared("retry", { approve: false });
    const send = (repo: Repository, reason = "Not now") => as("finance", ORG, repo).withdraw(PROJECT, "retry", "withdraw-1", { reason });
    const [first, second] = await Promise.all([send(repository), send(other)]);
    expect(first).toEqual(second);
    expect(first).toMatchObject({ stage: "withdrawn", detail: "withdrawn_before_submission" });
    expect(first.history.filter(entry => entry.kind === "withdrawal")).toHaveLength(1);
    expect(await outcome(send(repository, "Another reason"))).toBe("idempotency_conflict");
    expect(await outcome(as("preparer").prepare(PROJECT, "revive", fundingPackage("retry")))).toBe("funding_application_withdrawn");
    const [events] = await admin`select count(*)::int as n from audit_events where kind = 'funding.withdrawal.recorded' and subject_id = 'retry'`;
    expect(events!.n).toBe(1);
  });

  it("refuses a direct writer who skips the rules, edits history or reaches another organization", async () => {
    const packageDigest = await prepared("direct", { approve: false });
    const [last] = await admin`select * from domain_funding_records where application_id = 'direct' order by sequence desc limit 1`;
    const insert = (change: object, tenant = ORG) => outcome(app.begin(async sql => {
      await sql`select set_config('gefi.organization_id', ${tenant}, true)`;
      await sql`insert into domain_funding_records ${sql({ id: crypto.randomUUID(), organization_id: ORG, project_id: PROJECT, application_id: "direct", sequence: last!.sequence + 1, kind: "review", actor_id: personId(ORG, "reviewer"), record: sql.json({}), record_digest: hash("1"),
        previous_digest: last!.record_digest, package_digest: packageDigest, decision: "approve", idempotency_key: crypto.randomUUID(), input_hash: hash("2"), created_at: new Date(), ...change })}`;
    }));
    expect(await insert({ actor_id: personId(ORG, "preparer") })).toBe("a funding review needs a person who did not prepare the package");
    expect(await insert({ kind: "export", decision: null })).toBe("a funding export needs an approved package");
    expect(await insert({ package_digest: hash("0") })).toBe("funding record names another package");
    expect(await insert({ previous_digest: hash("0") })).toBe("funding history is sequential");
    expect(await insert({ sequence: last!.sequence })).toBe("funding history is sequential");
    expect(await insert({ application_id: "fresh", sequence: 1, previous_digest: null })).toBe("funding history starts with a package");
    expect(await insert({ record: null })).toBe("a funding record starts with its content");
    expect(await insert({ kind: "payment", package_digest: null, decision: null })).toContain("domain_funding_record_shape");
    expect(["governance outside tenant", "row_level_security"]).toContain(await insert({}, OTHER));
    /** The next row of another application, written straight to the table. */
    const next = async (id: string, change: object) => { const [end] = await admin`select * from domain_funding_records where application_id = ${id} and project_id = ${PROJECT} order by sequence desc limit 1`;
      return insert({ application_id: id, sequence: end!.sequence + 1, previous_digest: end!.record_digest, ...change }); };
    const applicant = (await as("preparer").inspect(PROJECT, "own")).packageDigest;
    expect(await next("own", { package_digest: applicant })).toBe("a funding review needs a person who did not prepare the package");
    const plain = { package_digest: null, decision: null }, file = { kind: "export", decision: null, actor_id: personId(ORG, "finance") };
    expect(await next("direct", { ...plain, kind: "submission", record: app.json({ event: { kind: "submission_stated", packageDigest } }) })).toBe("a funding submission needs an exported package");
    for (const kind of ["package", "notice", "review", "export", "submission"]) expect(await next("dropped", { kind, ...(kind === "review" ? {} : { decision: null }), ...(["package", "review", "export"].includes(kind) ? {} : { package_digest: null }) })).toBe("a withdrawn or deleted funding application is not continued");
    // An approval of an earlier package, a notice changed after the approval, and a standing refusal each stop a direct export.
    const again = await prepared("sql-package"); await as("preparer").prepare(PROJECT, "sql-package-2", fundingPackage("sql-package"));
    expect(await next("sql-package", { ...file, package_digest: again })).toBe("a funding export needs an approved package");
    const changed = await prepared("sql-notice"); await as("preparer").checkNotice(PROJECT, "sql-notice", "sql-notice-2", notice({ ceilingMinor: "9000000" }));
    expect(await next("sql-notice", { ...file, package_digest: changed })).toBe("a funding export needs the notice facts that were reviewed");
    const split = await prepared("sql-split", { approve: false }); await as("cash").review(PROJECT, "sql-split", "sql-no", approval(split, { decision: "reject" })); await as("reviewer").review(PROJECT, "sql-split", "sql-yes", approval(split));
    expect(await next("sql-split", { ...file, package_digest: split })).toBe("a funding export needs an approved package");
    for (const change of ["update domain_funding_records set decision = 'reject'", "update domain_funding_records set record = null", "delete from domain_funding_records"])
      expect(await outcome(app.begin(async sql => { await sql`select set_config('gefi.organization_id', ${ORG}, true)`; await sql.unsafe(`${change} where application_id = 'direct'`); }))).toBe("funding history is append-only");
  });

  it("notices a stored row that was changed behind its back", async () => {
    await prepared("tampered");
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_funding_records set record = jsonb_set(record, '{notice,ceilingMinor}', '"9000000"') where application_id = 'tampered' and kind = 'notice'`; });
    expect(await outcome(as("viewer").inspect(PROJECT, "tampered"))).toBe("funding_history_changed");
    expect((await as("viewer").shortlist(PROJECT)).filter(row => row.stage === "unavailable")).toEqual([{ applicationId: "tampered", stage: "unavailable", detail: "funding_history_changed", packageDigest: null }]);
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`delete from domain_funding_records where application_id = 'tampered'`; });
    // The decision, the package digest and the link to the row before are part of the digest too.
    for (const [id, change] of [["t-decision", "set decision = 'reject' where kind = 'review'"], ["t-digest", `set package_digest = '${hash("9")}' where kind = 'package'`], ["t-link", `set previous_digest = '${hash("9")}' where kind = 'notice'`]] as const) {
      await prepared(id);
      await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql.unsafe(`update domain_funding_records ${change} and application_id = '${id}'`); });
      expect(await outcome(as("viewer").inspect(PROJECT, id))).toBe("funding_history_changed");
    }
  });

  it("lets only the operator role delete content, and keeps every digest", async () => {
    await prepared("partly");
    expect(await outcome(admin.begin(async sql => { await sql`set local role gefi_operator`; await sql`update domain_funding_records set record = null where application_id = 'partly' and kind = 'review'`; }))).toBe("accepted");
    expect((await as("viewer").shortlist(PROJECT)).map(row => row.applicationId)).toEqual(expect.not.arrayContaining(["partly"]));
    const packageDigest = await prepared("expired"), before = await as("viewer").auditTrail(PROJECT, "expired");
    const operator = (statement: string) => outcome(admin.begin(async sql => { await sql`set local role gefi_operator`; await sql.unsafe(`${statement} where application_id = 'expired'`); }));
    expect([await operator("update domain_funding_records set record = null, decision = null"), await operator("delete from domain_funding_records")]).toEqual(["funding history is append-only", "funding history is append-only"]);
    expect(await operator("update domain_funding_records set record = null")).toBe("accepted");
    const after = await as("viewer").auditTrail(PROJECT, "expired");
    expect(after).toEqual(before.map(entry => ({ ...entry, contentKept: false })));
    expect(after[0]!.packageDigest).toBe(packageDigest);
    expect(await outcome(as("viewer").inspect(PROJECT, "expired"))).toBe("funding_content_deleted");
    expect(await outcome(as("finance").exportPackage(PROJECT, "expired", "gone"))).toBe("funding_content_deleted");
    expect((await as("viewer").shortlist(PROJECT)).map(row => row.applicationId)).not.toContain("expired");
    const [last] = await admin`select * from domain_funding_records where application_id = 'expired' order by sequence desc limit 1`;
    expect(await outcome(app.begin(async sql => { await sql`select set_config('gefi.organization_id', ${ORG}, true)`;
      await sql`insert into domain_funding_records ${sql({ ...last, id: crypto.randomUUID(), sequence: last!.sequence + 1, kind: "notice", record: sql.json({}), previous_digest: last!.record_digest, package_digest: null, decision: null, idempotency_key: "revive-deleted" })}`; }))).toBe("a withdrawn or deleted funding application is not continued");
    if (process.env.TEST_FUNDING_HANDOFF) writeFileSync(process.env.TEST_FUNDING_HANDOFF, JSON.stringify({ journey: await as("viewer").inspect(PROJECT, "journey"), expired: after }));
  });
});
