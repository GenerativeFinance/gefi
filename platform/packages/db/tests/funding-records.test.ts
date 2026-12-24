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
    expect(await outcome(as("preparer").prepare(PROJECT, "after", fundingPackage(id, { matchMinor: "0", audienceId: "someone-else" })))).toBe("funding_already_submitted");
    expect(await outcome(as("finance").withdraw(PROJECT, id, "late-withdrawal", { reason: "x" }))).toBe("funding_already_submitted");
    const check = { id: "check", kind: "acknowledgment_checked", submissionId: "s1", packageDigest, matches: true, discrepancy: null, ...external };
    expect(await outcome(as("finance").recordSubmission(PROJECT, id, "own-check", check))).toBe("funding_check_not_independent");
    await as("preparer").recordSubmission(PROJECT, id, "checked", check);
    const obligations = [{ id: "o1", submissionId: "s1", termsDigest: hash("f"), clause: "Deliver the pilot", kind: "milestone", milestoneId: "m1", dueOn: "2027-09-01", ownerId: personId(ORG, "finance"), reviewerId: personId(ORG, "reviewer"), requiredEvidence: ["report"] }];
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
    await as("preparer").prepare(PROJECT, "edited-again", fundingPackage("edited", { audienceId: "another-funder" }));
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
    await admin`update domain_project_grants set revoked_at = now() where user_id = ${personId(ORG, "reviewer")}`;
    expect(await reasons("lapsed")).toEqual(["reviewer_grant_inactive"]);
    await admin`update domain_project_grants set revoked_at = null where user_id = ${personId(ORG, "reviewer")}`;
    // Approval to calculate is not permission to send the result out: a run bound to data nobody may share stops the export.
    const { runId, artifactSha256 } = gap.sources.dated, [stored] = await admin`select m.id, m.manifest from domain_run_manifests m join domain_cash_reviews r on r.manifest_id = m.id where r.artifact_sha256 = ${artifactSha256}`;
    const { manifestId, body } = await buildManifest({ ...stored!.manifest.body, datasets: [{ datasetId: "ledger", snapshotId: "snapshot-1", snapshotDigest: hash("a"), schemaDigest: hash("b"), policyDigest: hash("c") }] });
    const put = (id: string, manifest: unknown) => admin.begin(async sql => { await sql`set local session_replication_role = replica`;
      await sql`update domain_run_manifests set id = ${id}, manifest = ${JSON.stringify(manifest)}::text::jsonb where id in (${stored!.id}, ${manifestId})`; await sql`update domain_cash_runs set manifest_id = ${id} where manifest_id in (${stored!.id}, ${manifestId})`; });
    await put(manifestId, { manifestId, body });
    expect(await reasons("lapsed")).toEqual([`gap_source_not_shareable:${runId}`]);
    await put(stored!.id, stored!.manifest);
    expect(await reasons("lapsed")).toEqual(["exported"]);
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
    for (const change of ["update domain_funding_records set decision = 'reject'", "update domain_funding_records set record = null", "delete from domain_funding_records"])
      expect(await outcome(app.begin(async sql => { await sql`select set_config('gefi.organization_id', ${ORG}, true)`; await sql.unsafe(`${change} where application_id = 'direct'`); }))).toBe("funding history is append-only");
  });

  it("notices a stored row that was changed behind its back", async () => {
    await prepared("tampered");
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`update domain_funding_records set record = jsonb_set(record, '{notice,ceilingMinor}', '"9000000"') where application_id = 'tampered' and kind = 'notice'`; });
    expect(await outcome(as("viewer").inspect(PROJECT, "tampered"))).toBe("funding_history_changed");
    await admin.begin(async sql => { await sql`set local session_replication_role = replica`; await sql`delete from domain_funding_records where application_id = 'tampered'`; });
  });

  it("lets only the operator role delete content, and keeps every digest", async () => {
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
    if (process.env.TEST_FUNDING_HANDOFF) writeFileSync(process.env.TEST_FUNDING_HANDOFF, JSON.stringify({ journey: await as("viewer").inspect(PROJECT, "journey"), expired: after }));
  });
});
