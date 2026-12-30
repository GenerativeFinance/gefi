// #1573: the money side of an award on PostgreSQL, through the application role: terms, receipts, costs, charges, reports, reviews and copies.
// Every person, funder, invoice and amount is fictional, and no money moves.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAwardAccounts } from "../../../apps/api/src/award-accounts.js";
import { reconcileAwards } from "../../schemas/src/domain/award-accounts.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { approval, external, fundingAs, fundingPackage, hash, notice, ORG, OTHER, personId, PROJECT, provision, subject, type Person } from "./funding-records-fixture.js";

const url = process.env.TEST_AWARD_DATABASE_URL, TERMS = hash("f"), NEW_TERMS = hash("9");
const outcome = (value: Promise<unknown>) => value.then(() => "accepted", error => (error as Error).message);

describe.skipIf(!url)("award accounts on PostgreSQL", () => {
  let admin: postgres.Sql, app: postgres.Sql, repository: Repository, today = "2027-03-01", keys = 0;
  const now = () => new Date(`${today}T12:00:00.000Z`), as = (person: Person, org = ORG) => createAwardAccounts(repository, { organizationId: org, subject: subject(org, person) }, now), key = () => `award-${++keys}`;
  const terms = (applicationId: string, change: object = {}) => ({ applicationId, after: 0, termsDigest: TERMS, minorDigits: 2, eligibleFrom: "2027-02-01", eligibleUntil: "2027-07-01", categories: [{ id: "research", budgetMinor: "8000000" }, { id: "travel", budgetMinor: "2000000" }], holdbackMinor: "1000000", ...change });
  const receipt = (id: string, change: object = {}) => ({ id, after: 0, applicationId: "a1", date: "2027-02-03", amountMinor: "4000000", settlementRef: `bank-${id}`, evidenceSha256: hash("1"), voided: false, ...change });
  const cost = (id: string, change: object = {}) => ({ id, after: 0, date: "2027-02-04", category: "research", description: `Work ${id}`, currency: "USD", minorDigits: 2, eligibleMinor: "1500000", evidenceSha256: hash(String(++keys % 7 + 2)), withdrawn: false, ...change });
  const charge = (expenseId: string, amountMinor: string, change: object = {}) => ({ applicationId: "a1", expenseId, after: 0, expenseVersion: 1, amountMinor, ...change });
  const report = (id: string, change: object = {}) => ({ id, after: 0, applicationId: "a1", kind: "period", from: "2027-02-01", through: "2027-02-28", summary: "The pilot started.", actions: [], ...change });
  const books = async (person: Person = "finance") => as(person).read(PROJECT), one = async (id = "a1") => (await books()).awards.find(row => row.applicationId === id)!, stored = async (id: string) => (await books()).reports.find(row => row.id === id)!;
  const reviewed = (row: { id: string; version: number; packSha256: string }, change: object = {}) => ({ reportId: row.id, version: row.version, packSha256: row.packSha256, decision: "approve", reason: "Agrees with the documents", ...change });
  const copied = (row: { id: string; version: number; packSha256: string }, change: object = {}) => ({ reportId: row.id, version: row.version, packSha256: row.packSha256, recipientId: "fictional-funder", hide: [] as string[], ...change });
  async function award(id: string, minor: string) {
    const { packageDigest } = await fundingAs(repository, "preparer").prepare(PROJECT, `${id}-package`, fundingPackage(id)), finance = fundingAs(repository, "finance");
    await finance.checkNotice(PROJECT, id, `${id}-notice`, notice()); await fundingAs(repository, "reviewer").review(PROJECT, id, `${id}-review`, approval(packageDigest)); await finance.exportPackage(PROJECT, id, `${id}-export`);
    await finance.recordSubmission(PROJECT, id, `${id}-stated`, { id: "stated", kind: "submission_stated", submissionId: "s1", packageDigest, noticeRevision: "r1", replaces: null, ...external });
    await fundingAs(repository, "preparer").recordSubmission(PROJECT, id, `${id}-check`, { id: "check", kind: "acknowledgment_checked", submissionId: "s1", packageDigest, matches: true, discrepancy: null, ...external });
    await finance.recordSubmission(PROJECT, id, `${id}-award`, { id: "award", kind: "award_recorded", submissionId: "s1", ...external, amount: { currency: "USD", minor }, restrictions: ["Pilot only"], outstandingConditions: [], acceptedTermsDigest: TERMS });
    await finance.setObligations(PROJECT, id, `${id}-duties`, { obligations: [{ id: "m1", submissionId: "s1", termsDigest: TERMS, clause: "Deliver the pilot", kind: "milestone", milestoneId: "m1", dueOn: "2027-04-01", timeZone: "Europe/Zurich", ownerId: personId(ORG, "finance"), reviewerId: personId(ORG, "reviewer"), requiredEvidence: ["pilot-report"] }] });
  }

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!); app = postgres(url!, { max: 1, onnotice: () => {} });
    await award("a1", "10000000"); await award("a2", "5000000");
  }, 120_000);
  afterAll(async () => { await Promise.all([repository?.close(), app?.end(), admin?.end()]); });

  it("gives the same bytes as the Python reference, and refuses the same records", async () => {
    let seed = 1573; const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n, pick = <T>(items: readonly T[]) => items[next(items.length)]!, scope = { projectId: "p", entityId: "e" }, usd = { currency: "USD", minorDigits: 2 };
    const cases = Array.from({ length: 300 }, (_, n) => {
      const awards = ["a", "b"].slice(0, 1 + next(2)).map(id => ({ ...scope, ...usd, ...(id === "b" && next(3) === 0 ? { currency: "EUR" } : {}), id, revision: "v1", termsRef: `t-${id}`, restriction: "restricted_grant", eligibleFrom: "2027-02-01", eligibleUntilExclusive: "2027-04-01", eligibleCategories: ["work", "travel"], approvedBudgetMinor: String(50_000 + next(9) * 10_000), documentedAwardMinor: String(60_000 + next(5) * 10_000) }));
      const expenses = Array.from({ length: 1 + next(4) }, (_, i) => ({ ...scope, ...usd, id: `x${i}`, revision: "v1", date: pick(["2027-02-01", "2027-03-31", "2027-02-10"]), category: pick(["work", "travel"]), evidenceState: "permitted", evidenceRef: `d-${i}`, eligibleMinor: String(10_000 + next(20_000)) }));
      const of = (id: string) => { const { currency, minorDigits, revision } = awards.find(row => row.id === id)!; return { awardId: id, awardRevision: revision, currency, minorDigits }; };
      const receipts = Array.from({ length: next(4) }, (_, i) => ({ ...scope, ...of(pick(awards).id), id: `r${i}`, state: "settled", date: "2027-02-05", evidenceState: "permitted", evidenceRef: `b-${i}`, settlementRef: `s-${i}`, amountMinor: String(next(25_000)) }));
      const charges = awards.flatMap(own => own.currency === "USD" ? expenses.flatMap((row, i) => next(2) ? [{ ...scope, ...of(own.id), id: `${own.id}-${i}`, expenseId: row.id, expenseRevision: "v1", amountMinor: String(next(9000)) }] : []) : []);
      if (n % 15 === 1 && receipts[1]) receipts[1].settlementRef = "s-0";
      if (n % 15 === 2) expenses[0]!.revision = "v2";
      if (n % 15 === 3) expenses[0]!.date = "2027-04-01";
      if (n % 15 === 4) expenses[0]!.eligibleMinor = "1";
      if (n % 15 === 5 && receipts[0]) receipts[0].amountMinor = "900000";
      if (n % 15 === 6) expenses[0]!.category = "food";
      if (n % 15 === 7) awards[0]!.approvedBudgetMinor = "10";
      if (n % 15 === 8 && receipts[0]) receipts[0].state = "promised";
      return { ...scope, through: n % 15 === 9 ? "2027-02-04" : "2027-06-30", reportRevision: "r", awards, receipts, expenses, charges };
    });
    const program = `import json,sys
from gefi_quant.cash import NumericalError
from gefi_quant.grant_award_reconciliation import reconcile_grant_awards as f
out=[]
for c in json.load(sys.stdin):
    try: out.append(f(c)["reconciliationSha256"])
    except NumericalError as e: out.append("refused")
print(json.dumps(out))`;
    const reference = JSON.parse(execFileSync(process.env.TEST_CASH_PYTHON!, ["-c", program], { cwd: fileURLToPath(new URL("../../../services/quant-engine", import.meta.url)), input: JSON.stringify(cases), encoding: "utf8", maxBuffer: 1e8 })) as string[];
    const ours = await Promise.all(cases.map(config => reconcileAwards(config).then(result => result.reconciliationSha256, () => "refused")));
    expect(ours).toEqual(reference);
    const refused = ours.filter(value => value === "refused").length; expect(refused).toBeGreaterThan(60); expect(refused).toBeLessThan(200);
  });

  it("shows what is outstanding and unspent for USD 100,000, with USD 40,000 received and USD 15,000 spent", async () => {
    expect(await one()).toMatchObject({ minor: "10000000", terms: null, problem: "terms_missing", figures: null });
    expect(await outcome(as("finance").saveReceipt(PROJECT, key(), receipt("r1")))).toBe("award_terms_missing");
    expect(await outcome(as("finance").saveTerms(PROJECT, key(), terms("a1", { termsDigest: hash("0") })))).toBe("award_terms_changed");
    expect(await outcome(as("finance").saveTerms(PROJECT, key(), terms("a1", { holdbackMinor: "10000001" })))).toBe("award_holdback_too_large");
    expect(await outcome(as("finance").saveTerms(PROJECT, key(), terms("nothing")))).toBe("not_found");
    await as("finance").saveTerms(PROJECT, "terms-1", terms("a1")); await as("finance").saveTerms(PROJECT, "terms-1", terms("a1"));
    expect(await outcome(as("finance").saveTerms(PROJECT, "terms-1", terms("a1", { holdbackMinor: "0" })))).toBe("idempotency_conflict");
    expect(await outcome(as("finance").saveTerms(PROJECT, key(), terms("a1")))).toBe("award_record_changed");
    await as("finance").saveReceipt(PROJECT, key(), receipt("r1"));
    await as("finance").saveExpense(PROJECT, key(), cost("x1")); await as("finance").saveCharge(PROJECT, key(), charge("x1", "1500000"));
    const view = await books("viewer");
    expect(view.awards[0]!.figures!.award).toMatchObject({ documentedAwardMinor: "10000000", settledReceiptsMinor: "4000000", eligibleSpendMinor: "1500000", outstandingMinor: "6000000", unspentReceiptsMinor: "2500000", availableForUnrelatedPayrollMinor: "0" });
    expect(view.awards[0]!.figures!.budget).toEqual([{ category: "research", budgetMinor: "8000000", spentMinor: "1500000", leftMinor: "6500000" }, { category: "travel", budgetMinor: "2000000", spentMinor: "0", leftMinor: "2000000" }]);
    expect(view).toMatchObject({ cashAvailableChangeMinor: "0", may: { write: false }, people: null });
  });

  it("names what is left of each award before a day, for the opening balance of a funding need", async () => {
    const before = (day: string, person: Person = "viewer") => as(person).unspentBefore(PROJECT, day), left = async (day: string) => (await before(day)).awards.find(row => row.applicationId === "a1")!.unspentMinor;
    // USD 40,000 arrived on 3 February and USD 15,000 was spent on 4 February. A day's own money is not in that day's opening balance.
    expect([await left("2027-02-03"), await left("2027-02-04"), await left("2027-02-05")]).toEqual(["0", "4000000", "2500000"]);
    const view = await before("2027-02-05");
    expect(view).toMatchObject({ before: "2027-02-05", through: "2027-02-04" }); expect(view.reconciliationSha256).toMatch(/^[0-9a-f]{64}$/); expect((await before("2027-02-04")).reconciliationSha256).not.toBe(view.reconciliationSha256);
    // An award without its money terms is named, and has no amount instead of zero.
    expect(view.awards.find(row => row.applicationId === "a2")).toEqual({ applicationId: "a2", currency: "USD", minorDigits: null, problem: "terms_missing", unspentMinor: null });
    // Nobody knows more than what is recorded today.
    expect(await before("2027-09-01")).toMatchObject({ through: today });
    expect(await outcome(before("2027-02-30"))).not.toBe("accepted"); expect(await outcome(before("2027-02-05", "outsider"))).toBe("not_found");
  });

  it("splits one cost between awards but never charges it twice, and books one transfer once", async () => {
    await as("finance").saveTerms(PROJECT, key(), terms("a2", { holdbackMinor: "0", categories: [{ id: "research", budgetMinor: "3000000" }] }));
    await as("finance").saveExpense(PROJECT, key(), cost("x2", { eligibleMinor: "1000000", evidenceSha256: hash("a") }));
    await as("finance").saveCharge(PROJECT, key(), charge("x2", "600000"));
    expect(await outcome(as("finance").saveCharge(PROJECT, key(), charge("x2", "400001", { applicationId: "a2" })))).toBe("award_expense_overallocated");
    await as("finance").saveCharge(PROJECT, key(), charge("x2", "400000", { applicationId: "a2" }));
    expect((await books()).expenses.find(row => row.id === "x2")).toMatchObject({ chargedMinor: "1000000", leftMinor: "0" });
    expect((await one("a2")).figures!.award).toMatchObject({ eligibleSpendAheadOfReceiptsMinor: "400000", unspentReceiptsMinor: "0" });
    expect(await outcome(as("finance").saveExpense(PROJECT, key(), cost("x2-again", { evidenceSha256: hash("a") })))).toBe("award_duplicate_expense");
    expect(await outcome(as("finance").saveReceipt(PROJECT, key(), receipt("r2", { applicationId: "a2", settlementRef: "bank-r1" })))).toBe("award_duplicate_settlement");
    expect(await outcome(as("finance").saveReceipt(PROJECT, key(), receipt("r2", { amountMinor: "6000001" })))).toBe("award_receipts_exceed_award");
    expect(await outcome(as("finance").saveReceipt(PROJECT, key(), receipt("r2", { date: "2027-03-02" })))).toBe("award_date_in_future");
    await as("finance").saveExpense(PROJECT, key(), cost("early", { date: "2027-01-31", evidenceSha256: hash("b") })); await as("finance").saveExpense(PROJECT, key(), cost("food", { category: "food", evidenceSha256: hash("c") })); await as("finance").saveExpense(PROJECT, key(), cost("euro", { currency: "EUR", evidenceSha256: hash("d") }));
    for (const [id, problem] of [["early", "outside_days"], ["food", "outside_categories"], ["euro", "other_currency"]]) expect(await outcome(as("finance").saveCharge(PROJECT, key(), charge(id!, "1")))).toBe(`award_${problem}`);
  });

  it("keeps an approved report for its known recipient when an invoice is corrected, and asks for a new review", async () => {
    await as("finance").saveReport(PROJECT, key(), report("feb", { actions: [{ text: "Send the pilot report", ownerId: personId(ORG, "finance"), dueOn: "2027-03-20" }] }));
    const first = await stored("feb");
    expect(first).toMatchObject({ version: 1, state: "waiting", outdated: false, pack: { figures: { period: { receivedMinor: "4000000", spentMinor: "2100000" } }, requirements: [{ obligationId: "m1", state: "open", missing: ["pilot-report"] }] } });
    expect(await outcome(as("finance").copy(PROJECT, key(), copied(first)))).toBe("award_report_not_approved");
    expect(await outcome(as("viewer").review(PROJECT, key(), reviewed(first)))).toBe("not_found");
    // The preparer may review, but not a report with an entry of their own.
    await as("preparer").saveExpense(PROJECT, key(), cost("own", { evidenceSha256: hash("e"), eligibleMinor: "100" })); await as("preparer").saveCharge(PROJECT, key(), charge("own", "100"));
    await as("finance").saveReport(PROJECT, key(), report("feb", { after: 1 })); const second = await stored("feb");
    expect(await outcome(as("preparer").review(PROJECT, key(), reviewed(second)))).toBe("independent_reviewer_required");
    expect(await outcome(as("reviewer").review(PROJECT, key(), reviewed(first)))).toBe("award_report_changed");
    await as("reviewer").review(PROJECT, key(), reviewed(second));
    expect(await outcome(as("cash").review(PROJECT, key(), reviewed(second, { decision: "return" })))).toBe("award_report_already_reviewed");
    const file = await as("finance").copy(PROJECT, "copy-1", copied(second, { hide: ["bank_references", "costs"] })), content = JSON.parse(file.bytes);
    expect(content).toMatchObject({ recipientId: "fictional-funder", leftOut: ["bank_references", "costs"], figures: { award: { outstandingMinor: "6000000" } } });
    expect(file.bytes).not.toMatch(/bank-r1|Work x1|settlementRef|15690000/);
    expect(await as("finance").copy(PROJECT, "copy-1", copied(second, { hide: ["bank_references", "costs"] }))).toMatchObject({ bytes: file.bytes, sha256: file.sha256 });
    expect(await outcome(as("finance").copy(PROJECT, key(), copied(second, { recipientId: "real-bank" })))).toBe("funding_funder_not_synthetic");

    // The invoice was one cent too high. Its charges stop counting until a person enters them again.
    await as("finance").saveExpense(PROJECT, key(), cost("x1", { after: 1, eligibleMinor: "1499999", evidenceSha256: hash("7") }));
    expect(await one()).toMatchObject({ figures: { award: { eligibleSpendMinor: "600100", unspentReceiptsMinor: "3399900" }, open: [{ expenseId: "x1", amountMinor: "1500000", reason: "cost_corrected" }] } });
    expect(await stored("feb")).toMatchObject({ state: "outdated", copies: [{ version: 2, recipientId: "fictional-funder", older: true, sha256: file.sha256 }] });
    expect(await outcome(as("finance").copy(PROJECT, "copy-1", copied(second, { hide: ["bank_references", "costs"] })))).toBe("award_report_outdated");
    expect(await outcome(as("finance").saveCharge(PROJECT, key(), charge("x1", "1500000", { after: 1, expenseVersion: 2 })))).toBe("award_expense_overallocated");
    await as("finance").saveCharge(PROJECT, key(), charge("x1", "1499999", { after: 1, expenseVersion: 2 }));
    await as("finance").saveReport(PROJECT, key(), report("feb", { after: 2, summary: "The pilot started. One invoice was corrected." }));
    const third = await stored("feb"); expect(third).toMatchObject({ version: 3, state: "waiting" }); await as("reviewer").review(PROJECT, key(), reviewed(third));
    expect(await stored("feb")).toMatchObject({ state: "approved", copies: [{ version: 2, older: true }] });
    // The first pack is still there, byte for byte.
    const [kept] = await admin`select record from domain_award_records where kind = 'report' and subject_id = 'feb' and sequence = 2`; expect(kept!.record.packSha256).toBe(second.packSha256);
  });

  it("stops counting a cost whose document may no longer be used, and names an overdue milestone", async () => {
    await as("finance").saveExpense(PROJECT, key(), cost("x2", { after: 1, eligibleMinor: "1000000", evidenceSha256: hash("a"), withdrawn: true }));
    expect((await one()).figures!.open).toEqual([{ expenseId: "x2", amountMinor: "600000", reason: "cost_withdrawn" }]);
    expect((await one("a2")).figures!.award.eligibleSpendMinor).toBe("0");
    expect(await stored("feb")).toMatchObject({ state: "outdated" });
    today = "2027-04-05";
    await as("finance").saveReport(PROJECT, key(), report("end", { kind: "closeout", through: "2027-04-05" }));
    expect((await stored("end")).pack).toMatchObject({ kind: "closeout", requirements: [{ obligationId: "m1", state: "overdue", missing: ["pilot-report"] }], figures: { open: [{ expenseId: "x2" }], holdbackMinor: "1000000" } });
  });

  it("stops an award's books when the funder changes the terms, until the new terms are entered", async () => {
    const amend = (id: string, minor: string) => fundingAs(repository, "finance", ORG, now).recordSubmission(PROJECT, id, key(), { id: "amended", kind: "award_amended", submissionId: "s1", ...external, occurredAt: now().toISOString(), amount: { currency: "USD", minor }, outstandingConditions: [], acceptedTermsDigest: NEW_TERMS });
    await amend("a1", "10000000");
    expect(await one()).toMatchObject({ problem: "terms_changed", figures: null, obligations: [] });
    expect(await stored("end")).toMatchObject({ outdated: true });
    expect(await outcome(as("finance").saveCharge(PROJECT, key(), charge("own", "50", { after: 1 })))).toBe("award_terms_changed");
    const next = terms("a1", { after: 1, termsDigest: NEW_TERMS, categories: [{ id: "research", budgetMinor: "1000000" }] });
    expect(await outcome(as("finance").saveTerms(PROJECT, key(), next))).toBe("award_charges_exceed_terms");
    await as("finance").saveCharge(PROJECT, key(), charge("x1", "900000", { after: 2, expenseVersion: 2 })).then(() => { throw new Error("accepted"); }, error => expect(error.message).toBe("award_terms_changed"));
    await as("finance").saveCharge(PROJECT, key(), charge("x1", "0", { after: 2, expenseVersion: 2 }));
    await as("finance").saveTerms(PROJECT, key(), next);
    expect((await one()).figures!.award).toMatchObject({ awardRevision: "v2", approvedBudgetMinor: "1000000", settledReceiptsMinor: "4000000", eligibleSpendMinor: "100" });
    // Another amount is a dispute, not an amendment. The award stays in view, and nothing under it counts.
    await as("finance").saveReceipt(PROJECT, key(), receipt("r9", { applicationId: "a2", amountMinor: "5" }));
    await amend("a2", "1400000");
    expect(await one("a2")).toMatchObject({ minor: "5000000", disputed: true, problem: "award_disputed", figures: null });
    expect(await outcome(as("finance").saveReceipt(PROJECT, key(), receipt("r10", { applicationId: "a2" })))).toBe("award_disputed");
    expect(await outcome(as("finance").saveTerms(PROJECT, key(), terms("a2", { after: 1, termsDigest: NEW_TERMS })))).toBe("award_disputed");
    // A mistaken receipt can still be taken back.
    await as("finance").saveReceipt(PROJECT, key(), receipt("r9", { applicationId: "a2", amountMinor: "5", after: 1, voided: true }));
  });

  it("keeps the books from others, and refuses writes that skip the service", async () => {
    expect(await outcome(as("outsider").read(PROJECT))).not.toBe("accepted");
    expect((await as("finance", OTHER).read(PROJECT))).toMatchObject({ awards: [], receipts: [], expenses: [], reports: [] });
    expect(await outcome(as("viewer").saveExpense(PROJECT, key(), cost("v")))).toBe("not_found"); expect(await outcome(as("reviewer").saveExpense(PROJECT, key(), cost("v")))).toBe("not_found");
    const insert = async (kind: string, id: string, change: Record<string, unknown> & { record?: object }) => { const [row] = await admin`select * from domain_award_records where kind = ${kind} and subject_id = ${id} order by sequence desc limit 1`;
      return outcome(admin.begin(async tx => { await tx`insert into domain_award_records ${tx({ ...row, id: crypto.randomUUID(), sequence: row!.sequence + 1, idempotency_key: crypto.randomUUID(), ...change, record: JSON.stringify(change.record ?? row!.record) } as never)}`; throw new Error("rolled back"); })); };
    const feb = await stored("feb"), names = { version: feb.version, packSha256: feb.packSha256 };
    expect(await insert("expense", "x1", {})).toBe("rolled back");
    expect(await insert("expense", "x1", { sequence: 9 })).toMatch("a new version follows the last one");
    expect(await insert("expense", "x1", { actor_id: personId(ORG, "reviewer") })).toMatch("may not record this");
    expect(await insert("review", "feb", { record: { ...names, decision: "approve" }, actor_id: personId(ORG, "reviewer") })).toBe("rolled back");
    expect(await insert("review", "feb", { record: { ...names, decision: "approve" }, actor_id: personId(ORG, "preparer") })).toMatch("nobody reviews a report with their own entries");
    expect(await insert("review", "feb", { record: { ...names, version: 2, decision: "approve" }, actor_id: personId(ORG, "reviewer") })).toMatch("names the last version");
    expect(await insert("copy", "feb", { record: { ...names, recipientId: "fictional-funder" } })).toBe("rolled back");
    expect(await insert("copy", "feb", { record: { ...names, recipientId: "real-bank" } })).toMatch("domain_award_record_shape");
    const end = await stored("end"); expect(await insert("copy", "feb", { sequence: 1, subject_id: "end", record: { version: end.version, packSha256: end.packSha256, recipientId: "fictional-funder" } })).toMatch("only an approved report is copied");
    await expect(admin`update domain_award_records set subject_id = 'other'`).rejects.toThrow("append-only"); await expect(admin`delete from domain_award_records`).rejects.toThrow("append-only");
    const seen = (organization: string) => app.begin(async tx => { await tx`select set_config('gefi.organization_id', ${organization}, true)`; return (await tx`select count(*)::int as n from domain_award_records`)[0]!.n; });
    expect(await seen(ORG)).toBeGreaterThan(0); expect(await seen(OTHER)).toBe(0);
    const events = await admin`select payload::text as payload from audit_events where kind like 'award_accounts.%'`; expect(events.length).toBeGreaterThan(20); expect(events.every(event => !/amount|bank-|Work /.test(event.payload))).toBe(true);
  });

  it("stops when a stored version was altered", async () => {
    await admin.begin(async tx => { await tx`set local session_replication_role = replica`; await tx`update domain_award_records set record = jsonb_set(record, '{amountMinor}', '"1"') where kind = 'charge' and subject_id = 'a1:own'`; });
    expect(await outcome(books())).toBe("award_history_changed");
  });
});
