// The money side of an award (#1573): its terms, what arrived, what was spent under it, and reviewed reports for the funder, served by
// funding-routes.ts. The award itself comes from the funding records (funding-records.ts). It pays nobody, sends nothing and changes no cash.
// Every record is a new version in one append-only table, and the books are worked out again on every read.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { AwardRecordRow, MemoryStore, Repository } from "@gefi/db";
import { accountsOn, AwardCharge, AwardCopy, AwardExpense, AwardReceipt, AwardReport, AwardReview, AwardTerms, budgetOf, chargeId, copyFor, notCounted, reportFigures, reportOutdated, termsState, type AwardOnRecord, type Charge, type Expense, type Ledger, type Receipt, type ReportPack, type Terms } from "@gefi/schemas/domain/award-accounts";
import { bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { addDays } from "@gefi/schemas/domain/project-funding-gap";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { REVIEW_ROLES } from "./cash-reviews.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { createFundingRecords } from "./funding-records.js";
import { resolveProjectGrants } from "./project-admission.js";

type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };
type Kind = AwardRecordRow["kind"];
type Report = { pack: ReportPack; packSha256: string; /** Everyone whose entries are in it. They cannot review it. */ authorIds: string[] };
type Review = z.infer<typeof AwardReview>;
type Copy = Omit<z.infer<typeof AwardCopy>, "reportId"> & { sha256: string };
const READ = ["runs:read", "evidence:read"] as const, WRITE = [...READ, "evidence:write"] as const, REVIEW = [...READ, "results:review"] as const, MAX = 2000;
const encode = (value: unknown) => new TextEncoder().encode(canonical(value));

export function createAwardAccounts(repository: Repository, principal: VerifiedDomainPrincipal, clock: () => Date = () => new Date()) {
  const { organizationId } = principal, access = createDomainAccess(repository, principal, resolveProjectGrants), funding = createFundingRecords(repository, principal, clock);
  /** Someone without the permission learns nothing, not even whether there is an award. */
  const run = <T>(projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) => access(async (state, admission, actor) => {
    if (!admission.projectIds.includes(projectId) || !needed.every(permission => admission.permissions.includes(permission as never))) throw new AccessError(404, "not_found");
    return work({ state, access: admission, actor, now: clock() });
  }, projectId);
  const digestOf = (row: Pick<AwardRecordRow, "projectId" | "kind" | "subjectId" | "sequence" | "record" | "actorId">) =>
    digest("award-record-v1", { projectId: row.projectId, kind: row.kind, subjectId: row.subjectId, sequence: row.sequence, record: row.record, actorId: row.actorId });
  function allowed(state: MemoryStore, projectId: string, userId: string, needed: readonly string[], reviewer = false) {
    const identity = state.users.find(user => user.id === userId)?.identitySubject;
    if (!identity) return false;
    try { const person = currentPrincipal(state, identity, organizationId), held = resolveProjectGrants(state, person, projectId); return (!reviewer || REVIEW_ROLES.includes(person.role)) && held.projectIds.includes(projectId) && needed.every(permission => held.permissions.includes(permission as never)); } catch { return false; }
  }

  async function books(tx: Tx, projectId: string) {
    const rows = tx.state.awardRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId).sort((a, b) => a.sequence - b.sequence);
    // A changed row stops the books. It is never skipped.
    for (const row of rows) if (await digestOf(row) !== row.recordDigest) throw new Error("award_history_changed");
    const of = (kind: Kind, subjectId: string) => rows.filter(row => row.kind === kind && row.subjectId === subjectId), last = (kind: Kind) => [...new Map(rows.filter(row => row.kind === kind).map(row => [row.subjectId, row])).values()];
    const now = <T>(kind: Kind) => last(kind).map(row => ({ ...(row.record as object), version: row.sequence }) as T);
    const awards: AwardOnRecord[] = await funding.awardsIn(tx, projectId);
    const ledger: Ledger = { projectId, awards, terms: now<Terms>("terms"), receipts: now<Receipt>("receipt"), expenses: now<Expense>("expense"), charges: now<Charge>("charge") };
    return { rows, of, last, ledger };
  }
  type Books = Awaited<ReturnType<typeof books>>;

  /** Where one report stands now. Only the last version can be approved or copied. */
  async function reportNow({ of, ledger }: Books, reportId: string) {
    const versions = of("report", reportId), row = versions.at(-1)!, { pack, packSha256, authorIds } = row.record as Report;
    const award = ledger.awards.find(item => item.applicationId === pack.applicationId), figures = await reportFigures(ledger, pack.applicationId, pack.from, pack.through);
    const outdated = reportOutdated(pack, figures, award?.obligations ?? []), reviews = of("review", reportId).map(item => ({ row: item, review: item.record as Review })), current = reviews.filter(item => item.review.version === row.sequence).at(-1);
    return { row, pack, packSha256, authorIds, outdated, versions, reviews, state: current?.review.decision === "return" ? "returned" as const : !current ? "waiting" as const : outdated ? "outdated" as const : "approved" as const };
  }

  async function overview(tx: Tx, projectId: string) {
    const { state, access, actor, now } = tx, all = await books(tx, projectId), { ledger, last } = all, today = now.toISOString().slice(0, 10), result = await accountsOn(ledger, today), write = access.permissions.includes("evidence:write");
    const awards = await Promise.all(ledger.awards.map(async award => { const terms = ledger.terms.find(row => row.applicationId === award.applicationId); return { ...award, terms: terms ?? null, budgetMinor: terms ? budgetOf(terms) : null, problem: termsState(award, terms), figures: await reportFigures(ledger, award.applicationId, "0001-01-01", today) }; }));
    /** One of "0" stays, because the next change has to name its version. */ const charges = ledger.charges.map(row => ({ ...row, problem: row.amountMinor === "0" ? null : notCounted(ledger, row) }));
    const reports = await Promise.all(last("report").map(async row => {
      const report = await reportNow(all, row.subjectId);
      return { id: row.subjectId, version: row.sequence, pack: report.pack, packSha256: report.packSha256, state: report.state, outdated: report.outdated, by: row.actorId, at: row.createdAt.toISOString(),
        mayReview: !report.authorIds.includes(actor.userId) && allowed(state, projectId, actor.userId, REVIEW, true), reviews: report.reviews.map(({ row: item, review }) => ({ version: review.version, decision: review.decision, reason: review.reason, by: item.actorId, at: item.createdAt.toISOString() })),
        /** Who has which version. A copy cannot be called back, so an older one is named instead. */ copies: all.of("copy", row.subjectId).map(item => { const copy = item.record as Copy; return { version: copy.version, recipientId: copy.recipientId, leftOut: copy.hide, sha256: copy.sha256, by: item.actorId, at: item.createdAt.toISOString(), older: copy.version !== row.sequence || report.outdated }; }) };
    }));
    return { readerId: actor.userId, projectId, on: today, awards, totals: result?.currencyTotals ?? [], reconciliationSha256: result?.reconciliationSha256 ?? null, receipts: ledger.receipts, charges,
      expenses: ledger.expenses.map(row => { const charged = charges.filter(charge => charge.expenseId === row.id && charge.problem === null).reduce((sum, charge) => sum + BigInt(charge.amountMinor), 0n); return { ...row, chargedMinor: charged.toString(), leftMinor: row.withdrawn ? "0" : (BigInt(row.eligibleMinor) - charged).toString() }; }),
      reports, may: { write }, people: write ? state.memberships.filter(row => row.organizationId === organizationId && allowed(state, projectId, row.userId, WRITE)).map(row => ({ userId: row.userId, name: state.users.find(user => user.id === row.userId)!.displayName })) : null,
      /** Money moves only in the bank. Nothing here adds to cash. */ cashAvailableChangeMinor: "0" as const };
  }

  function change<T>(projectId: string, key: string, needed: readonly string[], input: { kind: Kind; subjectId: string; body: unknown }, work: (tx: Tx, all: Books) => Promise<object>, answer: (tx: Tx) => Promise<T>): Promise<T> {
    return run(projectId, needed, async tx => {
      const inputHash = await digest("award-request-v1", { projectId, kind: input.kind, subjectId: input.subjectId, body: input.body });
      const prior = tx.state.awardRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
      if (prior) { if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict"); return answer(tx); }
      const all = await books(tx, projectId), record = await work(tx, all);
      if (all.rows.length >= MAX) throw new Error("award_too_many_records");
      const row = { id: randomUUID(), organizationId, projectId, kind: input.kind, subjectId: input.subjectId, sequence: all.of(input.kind, input.subjectId).length + 1, record, actorId: tx.actor.userId, idempotencyKey: key, inputHash, createdAt: tx.now }, recordDigest = await digestOf(row);
      tx.state.awardRecords.push({ ...row, recordDigest });
      // The new record must leave books that add up. A refusal here undoes it.
      if (input.kind !== "review" && input.kind !== "copy") { const next = await books(tx, projectId); await accountsOn(next.ledger, tx.now.toISOString().slice(0, 10)); }
      appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: `award_accounts.${input.kind}_recorded`, subjectType: "award_accounts", subjectId: projectId, payload: { id: input.subjectId, version: row.sequence, recordDigest }, createdAt: tx.now });
      return answer(tx);
    });
  }
  const save = (projectId: string, key: string, kind: Kind, subjectId: string, after: number, body: object, check: (tx: Tx, all: Books) => Promise<object | void> | object | void) =>
    change(projectId, key, WRITE, { kind, subjectId, body: { after, ...body } }, async (tx, all) => {
      if (all.of(kind, subjectId).length !== after) throw new Error("award_record_changed");
      return await check(tx, all) ?? body;
    }, tx => overview(tx, projectId));
  const past = (tx: Tx, date: string) => { if (date > tx.now.toISOString().slice(0, 10)) throw new Error("award_date_in_future"); };
  const award = (all: Books, applicationId: string) => { const found = all.ledger.awards.find(row => row.applicationId === applicationId); if (!found) throw new AccessError(404, "not_found"); return found; };

  return {
    read: (projectId: string) => run(projectId, READ, tx => overview(tx, projectId)),
    /** What arrived under each award before a day and is not spent, for the opening balance of a funding need. No later than what is recorded today. */
    unspentBefore: (projectId: string, day: string) => run(projectId, READ, async tx => {
      const before = z.iso.date().parse(day), eve = addDays(before, -1), today = tx.now.toISOString().slice(0, 10), through = eve < today ? eve : today;
      const { ledger } = await books(tx, projectId), result = await accountsOn(ledger, through);
      return { before, through, reconciliationSha256: result?.reconciliationSha256 ?? null, awards: await Promise.all(ledger.awards.map(async award => {
        const terms = ledger.terms.find(row => row.applicationId === award.applicationId), problem = termsState(award, terms), row = problem ? undefined : result?.awards.find(item => item.awardId === award.applicationId);
        return { applicationId: award.applicationId, currency: award.currency, minorDigits: terms?.minorDigits ?? null, problem, unspentMinor: row?.unspentReceiptsMinor ?? null };
      })) };
    }),
    saveTerms(projectId: string, key: string, raw: unknown) {
      const { after, ...terms } = AwardTerms.parse(raw);
      return save(projectId, key, "terms", terms.applicationId, after, terms, (_tx, all) => {
        const own = award(all, terms.applicationId);
        if (own.disputed) throw new Error("award_disputed");
        if (own.termsDigest === null) throw new Error("award_terms_not_accepted");
        if (own.termsDigest !== terms.termsDigest) throw new Error("award_terms_changed");
        if (BigInt(terms.holdbackMinor) > BigInt(own.minor)) throw new Error("award_holdback_too_large");
      });
    },
    saveReceipt(projectId: string, key: string, raw: unknown) {
      const { after, ...receipt } = AwardReceipt.parse(raw);
      return save(projectId, key, "receipt", receipt.id, after, receipt, (tx, all) => {
        const problem = termsState(award(all, receipt.applicationId), all.ledger.terms.find(row => row.applicationId === receipt.applicationId));
        // A mistake can always be taken back.
        if (problem && !receipt.voided) throw new Error(problem === "award_disputed" ? problem : `award_${problem}`);
        past(tx, receipt.date);
        // The books of one award might not show the same transfer booked under another, so every receipt is compared.
        if (!receipt.voided && all.ledger.receipts.some(row => row.id !== receipt.id && !row.voided && row.settlementRef === receipt.settlementRef)) throw new Error("award_duplicate_settlement");
      });
    },
    saveExpense(projectId: string, key: string, raw: unknown) {
      const { after, ...expense } = AwardExpense.parse(raw);
      return save(projectId, key, "expense", expense.id, after, expense, (tx, all) => {
        past(tx, expense.date);
        // One invoice is one cost. Under a second name it could be charged twice.
        if (!expense.withdrawn && all.ledger.expenses.some(row => row.id !== expense.id && !row.withdrawn && row.evidenceSha256 === expense.evidenceSha256)) throw new Error("award_duplicate_expense");
      });
    },
    saveCharge(projectId: string, key: string, raw: unknown) {
      const { after, ...charge } = AwardCharge.parse(raw);
      return save(projectId, key, "charge", chargeId(charge), after, charge, (_tx, all) => {
        award(all, charge.applicationId);
        if (!all.ledger.expenses.some(row => row.id === charge.expenseId)) throw new AccessError(404, "not_found");
        const problem = charge.amountMinor === "0" ? null : notCounted(all.ledger, { ...charge, version: 0 });
        if (problem) throw new Error(problem === "award_disputed" ? problem : `award_${problem}`);
      });
    },
    saveReport(projectId: string, key: string, raw: unknown) {
      const { after, ...report } = AwardReport.parse(raw);
      return save(projectId, key, "report", report.id, after, report, async (tx, all) => {
        const own = award(all, report.applicationId), before = all.of("report", report.id).at(-1)?.record as Report | undefined;
        if (before && before.pack.applicationId !== report.applicationId) throw new Error("award_report_for_another_award");
        past(tx, report.through);
        if (report.actions.some(action => !allowed(tx.state, projectId, action.ownerId, WRITE))) throw new Error("award_owner_not_in_project");
        const problem = termsState(own, all.ledger.terms.find(row => row.applicationId === report.applicationId));
        if (problem) throw new Error(problem === "award_disputed" ? problem : `award_${problem}`);
        const figures = (await reportFigures(all.ledger, report.applicationId, report.from, report.through))!;
        const { id, ...rest } = report, pack: ReportPack = { version: "award-report-1", projectId, reportId: id, ...rest, figures, requirements: own.obligations.map(({ obligationId, state, dueOn, missing }) => ({ obligationId, state, dueOn, missing })) };
        const inside = new Set([`terms ${report.applicationId}`, ...figures.receipts.map(row => `receipt ${row.receiptId}`), ...figures.costs.flatMap(row => [`expense ${row.expenseId}`, `charge ${chargeId({ applicationId: report.applicationId, expenseId: row.expenseId })}`]), `report ${id}`]);
        const authorIds = [...new Set([tx.actor.userId, ...all.rows.filter(row => inside.has(`${row.kind} ${row.subjectId}`)).map(row => row.actorId)])].sort();
        return { pack, packSha256: await bytesDigest(encode(pack)), authorIds } satisfies Report;
      });
    },
    review(projectId: string, key: string, raw: unknown) {
      const input = AwardReview.parse(raw);
      return change(projectId, key, REVIEW, { kind: "review", subjectId: input.reportId, body: input }, async (tx, all) => {
        if (!all.of("report", input.reportId).length) throw new AccessError(404, "not_found");
        const report = await reportNow(all, input.reportId);
        if (!allowed(tx.state, projectId, tx.actor.userId, REVIEW, true)) throw new AccessError(403, "reviewer_role_required");
        if (report.authorIds.includes(tx.actor.userId)) throw new AccessError(403, "independent_reviewer_required");
        if (report.row.sequence !== input.version || report.packSha256 !== input.packSha256) throw new Error("award_report_changed");
        if (report.state !== "waiting") throw new Error("award_report_already_reviewed");
        if (input.decision === "approve" && report.outdated) throw new Error("award_report_outdated");
        return input;
      }, tx => overview(tx, projectId));
    },
    /** The approved report for one named recipient, for a person to hand over. Making the file proves no delivery. */
    async copy(projectId: string, key: string, raw: unknown) {
      const input = AwardCopy.parse(raw);
      if (!/^(fictional|synthetic)-/.test(input.recipientId)) throw new Error("funding_funder_not_synthetic");
      const make = async (all: Books) => { const row = all.of("report", input.reportId)[input.version - 1]; if (!row) throw new AccessError(404, "not_found"); const bytes = canonical(copyFor((row.record as Report).pack, input.recipientId, input.hide)); return { bytes, sha256: await bytesDigest(new TextEncoder().encode(bytes)) }; };
      return change(projectId, key, WRITE, { kind: "copy", subjectId: input.reportId, body: input }, async (_tx, all) => {
        const { sha256 } = await make(all), report = await reportNow(all, input.reportId);
        if (report.row.sequence !== input.version || report.packSha256 !== input.packSha256) throw new Error("award_report_changed");
        if (report.state !== "approved") throw new Error(report.outdated ? "award_report_outdated" : "award_report_not_approved");
        const { reportId: _reportId, ...rest } = input;
        return { ...rest, sha256 } satisfies Copy;
      }, async tx => {
        // A repeated request gets its file only while the report still stands.
        const all = await books(tx, projectId), report = await reportNow(all, input.reportId);
        if (report.row.sequence !== input.version || report.state !== "approved") throw new Error("award_report_outdated");
        return { ...await make(all), accounts: await overview(tx, projectId) };
      });
    },
  };
}
