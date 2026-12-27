// #1570: research sponsorships and task bounties on PostgreSQL, through the application role. Everyone and everything in it is fictional, and no money moves.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSponsoredWork } from "../../../apps/api/src/sponsored-work.js";
import { previewImport, type FundingOffer } from "../../schemas/src/domain/funding-workflow.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { hash, ORG, OTHER, personId, PROJECT, provision, subject } from "./funding-records-fixture.js";

const url = process.env.TEST_SPONSORED_DATABASE_URL, COPY = `${PROJECT}-copy`, MODEL = "15700000-0000-4000-8000-000000000001";
const PEOPLE = ["sponsor", "dev", "rival", "judge", "second", "keeper"] as const; type Person = typeof PEOPLE[number] | "viewer" | "finance";
const own = (person: Person, org = ORG) => (PEOPLE as readonly string[]).includes(person) ? `15700000-0000-4000-8000-0000000${org.at(-1)}010${PEOPLE.indexOf(person as never)}` : personId(org, person as never);
const outcome = (value: Promise<unknown>) => value.then(() => "accepted", error => (error as Error).message);

describe.skipIf(!url)("sponsored work on PostgreSQL", () => {
  let admin: postgres.Sql, app: postgres.Sql, repository: Repository, second: Repository, keys = 0;
  const as = (person: Person, store = repository, org = ORG) => createSponsoredWork(store, { organizationId: org, subject: (PEOPLE as readonly string[]).includes(person) ? `synthetic|sponsored|${person}` : subject(org, person as never) }, () => new Date("2027-03-01T12:00:00.000Z"));
  const key = () => `sponsored-${++keys}`;
  const bounty = (id: string, change: object = {}) => ({ id, type: "task_bounty", claimRule: "exclusive", projectId: PROJECT, revision: 1, origin: "entered", sponsorId: own("sponsor"), purpose: "Fictional calibration check", deliverables: ["A tested reader"], rights: "Sponsor may use; author keeps copyright", amount: { currency: "USD", minor: "500000" }, minorDigits: 2,
    evaluationRules: "Matches the held-out key", milestones: [{ id: "m1", dueOn: "2027-04-01" }], reviewerId: own("judge"), maintenanceOwnerId: own("keeper"), withdrawalTerms: "Before a claim", disputeTerms: "Another reviewer decides", invitedContributorIds: [own("dev"), own("rival")], ...change }) as FundingOffer;
  const save = async (offer: FundingOffer, person: Person = "sponsor", change: object = {}, project = PROJECT, store = repository) => as(person, store).saveTerms(project, key(), { after: offer.revision - 1, previewDigest: (await previewImport(offer)).previewDigest, offer, ...change });
  const step = (person: Person, offerId: string, kind: string, rest: object = {}, store = repository) => as(person, store).record(PROJECT, key(), { offerId, termsVersion: 1, kind, ...rest });
  const work = (change: object = {}) => ({ artifactDigest: hash("a"), testEvidenceDigest: hash("b"), ownershipTerms: "Author keeps copyright", bound: { kind: "model_version", id: MODEL, version: "3" }, ...change });
  const view = async (person: Person, offerId: string) => (await as(person).read(PROJECT)).offers.find(row => row.offer.id === offerId);
  const submitted = async (person: Person, offerId: string) => { await step(person, offerId, "submit", work()); return (await view(person, offerId))!.submissions.at(-1)!.id; };
  const decide = (person: Person, offerId: string, submissionId: string, decision = "accept") => step(person, offerId, "decide", { submissionId, decision, rationale: "Checked against the key" });
  const grant = (person: Person, permissions: string[], project = PROJECT) => admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${ORG}, ${project}, ${own(person)}, ${permissions})`;
  const without = async (person: Person, work: () => Promise<void>) => { await admin`update domain_project_grants set revoked_at = now() where user_id = ${own(person)}`; try { await work(); } finally { await admin`update domain_project_grants set revoked_at = null where user_id = ${own(person)}`; } };

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    await admin`insert into domain_projects(organization_id, id) values (${ORG}, ${COPY})`;
    for (const person of PEOPLE) {
      await admin`insert into users(id, email, display_name, identity_subject) values (${own(person)}, ${`${person}@sponsored.example.test`}, ${person}, ${`synthetic|sponsored|${person}`})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${ORG}, ${own(person)}, 'analyst')`;
      await grant(person, ["runs:read", "evidence:read", ...(person === "judge" || person === "second" ? ["results:review"] : ["evidence:write", "models:read"])]);
    }
    await grant("sponsor", ["runs:read", "evidence:read", "evidence:write"], COPY);
    await admin`insert into models(id, organization_id, project_id, name, version, status, content_hash) values (${MODEL}, ${ORG}, ${PROJECT}, 'Fictional reader', 3, 'draft', ${hash("c")})`;
    await admin`insert into model_versions(id, model_id, version, content_hash) values (gen_random_uuid(), ${MODEL}, 3, ${hash("c")})`;
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!); second = postgresRepository(url!); app = postgres(url!, { max: 1, onnotice: () => {} });
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), second?.close(), app?.end(), admin?.end()]); });

  it("saves exactly the previewed terms in the chosen project, and one of two edits at the same time", async () => {
    const draft = bounty("reader", { origin: "imported_draft" });
    expect(await outcome(save(draft, "sponsor", { previewDigest: hash("0") }))).toBe("sponsored_preview_changed");
    expect(await outcome(save(draft, "sponsor", {}, COPY))).toBe("sponsored_project_mismatch");
    expect(await outcome(save(draft, "sponsor", {}, "PRJ-014"))).toBe("not_found");
    expect(await outcome(as("sponsor").saveTerms(PROJECT, key(), { after: 0, previewDigest: hash("0"), offer: { ...draft, origin: "fixture" } }))).toBe("sponsored_fixture_not_importable");
    expect(await outcome(save(draft, "dev"))).toBe("sponsored_sponsor_only");
    expect(await outcome(as("sponsor").saveTerms(PROJECT, key(), { after: 0, previewDigest: hash("0"), offer: bounty("reader", { reviewerId: own("dev") }) }))).toBe("sponsored_roles_not_separate");
    expect(await outcome(save(bounty("reader", { reviewerId: own("viewer") })))).toBe("sponsored_person_cannot");
    expect((await as("sponsor").read(PROJECT)).offers).toEqual([]);
    await save(draft);
    const edits = await Promise.all([outcome(save(bounty("reader", { revision: 2, purpose: "First editor" }))), outcome(save(bounty("reader", { revision: 2, purpose: "Second editor" }), "sponsor", {}, PROJECT, second))]);
    expect(edits.sort()).toEqual(["accepted", "sponsored_revision_conflict"]);
    const stored = (await view("sponsor", "reader"))!; expect(stored.terms.map(row => row.version)).toEqual([1, 2]); expect(stored.terms[0]!.offer.purpose).toBe("Fictional calibration check");
    expect((await as("sponsor").read(COPY)).offers).toEqual([]);
    const { claimRule: _rule, ...other } = bounty("reader", { type: "research_sponsorship", revision: 3 }) as FundingOffer & { claimRule?: string };
    expect(await outcome(save(other as FundingOffer))).toBe("sponsored_offer_mismatch");
  });

  it("shows an offer only to the people it names", async () => {
    for (const person of ["sponsor", "dev", "rival", "judge", "keeper"] as const) expect((await view(person, "reader"))?.offer.id, person).toBe("reader");
    for (const person of ["second", "viewer", "finance"] as const) { const seen = await as(person).read(PROJECT); expect(seen.offers, person).toEqual([]); expect(JSON.stringify(seen)).not.toContain("\"reader\""); expect(await outcome(as(person).record(PROJECT, key(), { offerId: "reader", termsVersion: 2, kind: "claim" }))).toBe("not_found"); }
    expect(await outcome(as("finance").saveAmount(PROJECT, key(), { id: "x", after: 0, offerId: "reader", kind: "receipt", currency: "USD", minor: "1", minorDigits: 2, evidenceSha256: hash("1"), voided: false }))).toBe("not_found");
    expect(await outcome(as("finance", repository, OTHER).read(PROJECT))).toBe("accepted"); expect((await as("finance", repository, OTHER).read(PROJECT)).offers).toEqual([]);
    const events = await admin`select kind, payload from audit_events where subject_type = 'sponsored_work'`; expect(events.length).toBeGreaterThan(1); expect(JSON.stringify(events)).not.toContain("reader");
  });

  it("gives an exclusive task to one of two claims at the same time, and a competition to both", async () => {
    await save(bounty("solo")); await save(bounty("open", { claimRule: "competition" }));
    const claims = await Promise.all([outcome(step("dev", "solo", "claim")), outcome(step("rival", "solo", "claim", {}, second))]);
    expect(claims.sort()).toEqual(["accepted", "sponsored_claimed_by_another"]);
    expect(await Promise.all([outcome(step("dev", "open", "claim")), outcome(step("rival", "open", "claim", {}, second))])).toEqual(["accepted", "accepted"]);
    expect(await outcome(save(bounty("solo", { revision: 2, amount: { currency: "USD", minor: "1" } })))).toBe("sponsored_terms_in_use");
    const id = await submitted("rival", "open"), dev = (await view("dev", "open"))!;
    expect(dev).toMatchObject({ holderCount: 2, hiddenSubmissions: 1, submissions: [] }); expect(dev.holders.map(row => row.userId)).toEqual([own("dev")]); expect(JSON.stringify(dev.steps)).not.toContain(own("rival"));
    expect(await outcome(step("dev", "open", "dispute", { submissionId: id, ground: "rights", rationale: "Mine" }))).toBe("sponsored_submission_unknown");
    await decide("judge", "open", id); expect((await view("dev", "open"))!.submissions.map(row => row.state)).toEqual(["accepted"]);
    expect(await outcome(step("dev", "open", "submit", work()))).toBe("sponsored_already_accepted");
  });

  it("keeps the deliverable, the conflict and every reason through rejection, dispute and acceptance", async () => {
    await save(bounty("path")); await step("dev", "path", "claim");
    expect(await outcome(step("dev", "path", "submit", work({ bound: { kind: "model_version", id: MODEL, version: "9" } })))).toBe("sponsored_version_unknown");
    const id = await submitted("dev", "path"), before = (await view("judge", "path"))!.submissions[0]!;
    expect(before).toMatchObject({ bound: { digest: hash("c") }, boundStands: true, mayDecide: true });
    expect([await outcome(decide("sponsor", "path", id)), await outcome(decide("second", "path", id))]).toEqual(["not_found", "not_found"]);
    await decide("judge", "path", id, "reject");
    expect(await outcome(decide("judge", "path", id))).toBe("sponsored_already_decided");
    await step("dev", "path", "dispute", { submissionId: id, ground: "decision", rationale: "The wrong key was used" });
    expect(await outcome(decide("judge", "path", id))).toBe("sponsored_other_reviewer_required");
    expect(await outcome(step("sponsor", "path", "name_reviewer", { reviewerId: own("viewer"), reason: "Dispute" }))).toBe("sponsored_person_cannot");
    await step("sponsor", "path", "name_reviewer", { reviewerId: own("second"), reason: "Dispute" }); await decide("second", "path", id);
    // Somebody else says that part of it is theirs. Until another person has decided, nothing counts as accepted.
    await step("rival", "path", "dispute", { submissionId: id, ground: "rights", rationale: "Contains my code" });
    expect((await view("sponsor", "path"))!.submissions[0]).toMatchObject({ ...before, state: "disputed", mayDecide: false, mayDispute: { decision: true, rights: true } });
    await step("second", "path", "declare_conflict", { reason: "Worked with the rival" });
    await step("keeper", "path", "hand_over", { successorId: own("finance"), reason: "Leaving the team" });
    const end = (await view("finance", "path"))!; expect(end.maintenanceOwnerId).toBe(own("finance"));
    expect(end.steps.map(row => row.event.kind)).toEqual(["claim", "submit", "decide", "dispute", "name_reviewer", "decide", "dispute", "declare_conflict", "hand_over"]);
    expect(end.steps.flatMap(row => row.event.kind === "decide" ? [row.event.rationale] : [])).toHaveLength(2);
  });

  it("does not qualify a model, start one or pay anybody when work is accepted", async () => {
    const [model] = await admin`select status, version, content_hash from models where id = ${MODEL}`; expect(model).toEqual({ status: "draft", version: 3, content_hash: hash("c") });
    for (const table of ["domain_model_uses", "domain_award_records", "domain_funding_records"]) expect((await admin`select count(*)::int as n from ${admin(table)}`)[0]!.n, table).toBe(0);
    expect(await as("sponsor").read(PROJECT)).toMatchObject({ paidByGefiMinor: "0", qualifiesModel: false });
    expect((await view("sponsor", "open"))!.totals).toEqual([{ currency: "USD", requestedMinor: "500000", documentedCommitmentMinor: "0", evidencedReceiptMinor: "0" }]);
  });

  it("keeps what was asked, promised and received apart, by currency", async () => {
    const amount = (id: string, change: object = {}) => ({ id, after: 0, offerId: "solo", kind: "commitment", currency: "USD", minor: "300000", minorDigits: 2, evidenceSha256: hash("d"), voided: false, ...change });
    expect(await outcome(as("dev").saveAmount(PROJECT, key(), amount("promise")))).toBe("sponsored_sponsor_only");
    await as("sponsor").saveAmount(PROJECT, "promise", amount("promise")); await as("sponsor").saveAmount(PROJECT, "promise", amount("promise"));
    expect(await outcome(as("sponsor").saveAmount(PROJECT, "promise", amount("promise", { minor: "1" })))).toBe("idempotency_conflict");
    expect(await outcome(as("sponsor").saveAmount(PROJECT, key(), amount("again")))).toBe("sponsored_duplicate_evidence");
    expect(await outcome(as("dev").saveAmount(PROJECT, key(), amount("part", { kind: "receipt", minorDigits: 3 })))).toBe("sponsored_currency_digits");
    await as("dev").saveAmount(PROJECT, key(), amount("part", { kind: "receipt", currency: "CHF", minor: "1000" }));
    expect((await view("sponsor", "solo"))!.totals).toEqual([{ currency: "CHF", requestedMinor: "0", documentedCommitmentMinor: "0", evidencedReceiptMinor: "1000" }, { currency: "USD", requestedMinor: "500000", documentedCommitmentMinor: "300000", evidencedReceiptMinor: "0" }]);
    expect(await outcome(as("sponsor").saveAmount(PROJECT, key(), amount("part", { kind: "receipt", currency: "CHF", minor: "1000", after: 1, voided: true })))).toBe("sponsored_not_permitted");
    await as("dev").saveAmount(PROJECT, key(), amount("part", { kind: "receipt", currency: "CHF", minor: "1000", after: 1, voided: true }));
    expect((await view("sponsor", "solo"))!.totals.map(row => row.currency)).toEqual(["USD"]);
  });

  it("answers somebody who lost access with nothing, and lets the sponsor go on without them", async () => {
    await save(bounty("left")); await step("dev", "left", "claim");
    expect(await outcome(step("sponsor", "left", "free_claim", { holderId: own("dev"), reason: "Slow" }))).toBe("sponsored_holder_still_works");
    await without("dev", async () => {
      expect(await outcome(as("dev").read(PROJECT))).toBe("not_found"); expect(await outcome(step("dev", "left", "submit", work()))).toBe("not_found");
      expect((await view("sponsor", "left"))!.holders).toEqual([{ userId: own("dev"), lostAccess: true }]);
      await step("sponsor", "left", "free_claim", { holderId: own("dev"), reason: "Left the project" });
    });
    // Coming back does not bring the claim back.
    expect(await outcome(step("dev", "left", "submit", work()))).toBe("sponsored_not_claimed");
    await without("judge", async () => { expect((await view("sponsor", "left"))!.reviewerCannot).toBe(true); await step("sponsor", "left", "name_reviewer", { reviewerId: own("second"), reason: "The reviewer left" }); });
    await without("keeper", async () => { await step("sponsor", "left", "hand_over", { successorId: own("finance"), reason: "The owner left" }); });
    await without("sponsor", async () => { expect((await view("dev", "left"))!.may.claim).toBe(false); expect(await outcome(step("dev", "left", "claim"))).toBe("sponsored_sponsor_left"); });
    await step("sponsor", "left", "withdraw", { reason: "No budget" }); expect(await outcome(step("dev", "left", "claim"))).toBe("sponsored_offer_withdrawn");
    expect((await view("dev", "left"))!.totals).toEqual([]);
  });

  it("refuses writes that skip the service, and keeps other institutions out", async () => {
    const insert = async (kind: string, id: string, person: Person, record: (row: { event: Record<string, unknown> } & Record<string, unknown>) => object) => { const [row] = await admin`select * from domain_sponsored_records where kind = ${kind} and subject_id = ${id} order by sequence desc limit 1`;
      return outcome(admin.begin(async tx => { await tx`insert into domain_sponsored_records ${tx({ ...row, id: crypto.randomUUID(), sequence: row!.sequence + 1, actor_id: own(person), idempotency_key: crypto.randomUUID(), record: JSON.stringify(record(row!.record)) } as never)}`; })); };
    await save(bounty("raw")); const [claimed] = ["dev"] as const; await step(claimed, "raw", "claim");
    const event = (kind: string, person: Person, change: object = {}) => () => ({ termsVersion: 1, event: { kind, id: "x", actorId: own(person), ...change } });
    expect(await insert("work", "raw", "rival", event("claim", "rival"))).toMatch("somebody already holds this work");
    expect(await insert("work", "raw", "finance", event("claim", "finance"))).toMatch("only an invited contributor");
    expect(await insert("work", "raw", "rival", event("claim", "dev"))).toMatch("names its own author");
    expect(await insert("work", "raw", "dev", event("decide", "dev"))).toMatch("may not record this");
    expect(await insert("offer", "raw", "dev", row => ({ ...row, sponsorId: own("dev") }))).toMatch("only the sponsor writes the terms");
    expect(await insert("offer", "raw", "sponsor", row => ({ ...row, reviewerId: own("dev") }))).toMatch("different people");
    expect(await insert("amount", "solo.promise", "dev", row => row)).toMatch("only the sponsor records a commitment");
    await expect(admin`update domain_sponsored_records set subject_id = 'other'`).rejects.toThrow("append-only"); await expect(admin`delete from domain_sponsored_records`).rejects.toThrow("append-only");
    const seen = (organization: string) => app.begin(async tx => { await tx`select set_config('gefi.organization_id', ${organization}, true)`; return (await tx`select count(*)::int as n from domain_sponsored_records`)[0]!.n as number; });
    expect(await seen(OTHER)).toBe(0); expect(await seen(ORG)).toBeGreaterThan(20);
  });

  it("stops when a stored step was altered", async () => {
    await admin.begin(async tx => { await tx`set local session_replication_role = replica`; await tx`update domain_sponsored_records set record = jsonb_set(record, '{event,rationale}', '"Changed"') where kind = 'work' and record->'event'->>'kind' = 'decide'`; });
    expect(await outcome(as("sponsor").read(PROJECT))).toBe("sponsored_history_changed");
  });
});
