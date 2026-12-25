// Stored funding applications (#1569-#1573): package, notice check, independent review, export, manual submission records
// and award obligations. No route calls this yet. It never contacts a funder, submits, pays or changes cash.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { FundingRecordRow, MemoryStore, Repository } from "@gefi/db";
import { digest, Digest, Id, Timestamp, type Admission } from "@gefi/schemas/domain/common";
import { AwardObligation, checkObligations, fundingStage, gapProblems, obligationStates, recordObligation, type ObligationEvent } from "@gefi/schemas/domain/funding-lifecycle";
import { Application, exportApplication, previewApplication, recordSubmission, submissionView, type SubmissionEvent } from "@gefi/schemas/domain/funding-workflow";
import { RunManifest, verifyManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { matchesCurrentDatasetBindings } from "./dataset-rights.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { heldRunDigests } from "./institutional-reports.js";
import { resolveProjectGrants } from "./project-admission.js";

const text = z.string().trim().min(1).max(4000);
const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/);
export const FundingPackage = z.strictObject({ application: Application, fundingGap: z.record(z.string(), z.unknown()) });
export const NoticeCheck = z.strictObject({
  notice: z.strictObject({ id: Id, revision: Id, state: z.enum(["open", "closed", "withdrawn"]), deadline: Timestamp, currency: z.string().regex(/^[A-Z]{3}$/), ceilingMinor: z.string().regex(/^[1-9][0-9]{0,29}$/) }),
  sourceDigest: Digest,
});
export const FundingReview = z.strictObject({ packageDigest: Digest, decision: z.enum(["approve", "reject"]), reason: text,
  conditions: z.array(z.strictObject({ id: Id, dueAt: Timestamp, met: z.boolean() })).max(32), dissent: z.array(text).max(16) });
const Withdrawal = z.strictObject({ reason: text });

type Stored<T> = { row: FundingRecordRow; record: T };
type PackageRecord = z.infer<typeof FundingPackage>;
type ReviewRecord = z.infer<typeof FundingReview>;
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };

const READ = ["runs:read", "evidence:read"] as const;
const WRITE = [...READ, "evidence:write"] as const;
const REVIEW = [...READ, "results:review"] as const;

/** Whether one person may review now, read from stored rows so that every viewer gets the same answer. */
function mayReview(state: MemoryStore, organizationId: string, projectId: string, userId: string) {
  const subject = state.users.find(user => user.id === userId)?.identitySubject;
  if (!subject) return false;
  let principal: Principal;
  try { principal = currentPrincipal(state, subject, organizationId); } catch { return false; }
  const { projectIds, permissions } = resolveProjectGrants(state, principal, projectId);
  return projectIds.includes(projectId) && REVIEW.every(permission => permissions.includes(permission));
}

/** Digests of this project's cash results that are approved now. A later rejection or a lost reviewer grant removes one, and so does
 * an error recorded against the run (#1556). */
export function approvedCashDigests(state: MemoryStore, organizationId: string, projectId: string): string[] {
  const held = heldRunDigests(state, organizationId, projectId);
  return state.cashReviews.filter(review => !held.has(review.artifactSha256)).filter(review => review.organizationId === organizationId && review.projectId === projectId).filter(review => {
    const counted = state.cashReviewDecisions.filter(decision => decision.reviewId === review.id && mayReview(state, organizationId, projectId, decision.actorId));
    return !counted.some(decision => decision.decision === "reject") &&
      review.reviewerIds.every(id => counted.some(decision => decision.actorId === id && decision.decision === "approve"));
  }).map(review => review.artifactSha256);
}

/** The gap's runs whose data may not be shared outside the project now. Permission to calculate is not permission to send a
 * result to a funder: this needs the same right as publishing evidence or sharing a report. An unknown run may not be shared. */
async function unshareableSources(state: MemoryStore, organizationId: string, projectId: string, fundingGap: unknown, now: Date): Promise<string[]> {
  const named = z.object({ sources: z.record(z.string(), z.object({ runId: z.string(), artifactSha256: Digest })) }).safeParse(fundingGap), problems = new Set<string>();
  for (const { runId, artifactSha256 } of named.success ? Object.values(named.data.sources) : []) {
    const runs = state.cashReviews.filter(review => review.organizationId === organizationId && review.projectId === projectId && review.artifactSha256 === artifactSha256)
      .map(review => state.cashRuns.find(row => row.id === review.runId && row.organizationId === organizationId && row.projectId === projectId));
    let shareable = runs.length > 0;
    for (const row of runs) {
      const manifest = await verifyManifest(state.runManifests.find(entry => entry.organizationId === organizationId && entry.id === row?.manifestId)?.manifest).catch(() => null);
      shareable &&= manifest !== null && mayShare(state, organizationId, projectId, manifest, now);
    }
    if (!shareable) problems.add(`gap_source_not_shareable:${runId}`);
  }
  return [...problems];
}
function mayShare(state: MemoryStore, tenantId: string, projectId: string, manifest: RunManifest, now: Date) {
  try { return matchesCurrentDatasetBindings(state, { tenantId, projectId }, manifest.body.datasets, "marketplace_redistribution", "aggregate_metrics", now); }
  catch { return false; }
}

export function createFundingRecords(repository: Repository, principal: VerifiedDomainPrincipal, clock: () => Date = () => new Date()) {
  const { organizationId } = principal;
  const access = createDomainAccess(repository, principal, resolveProjectGrants);

  /** Someone without the permission learns nothing, not even that the application exists. */
  const run = <T>(projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) =>
    access(async (state, admission, actor) => {
      if (!admission.projectIds.includes(projectId) || !needed.every(permission => admission.permissions.includes(permission))) throw new AccessError(404, "not_found");
      return work({ state, access: admission, actor, now: clock() });
    }, projectId);

  const history = (state: MemoryStore, projectId: string, applicationId: string) => {
    const rows = state.fundingRecords.filter(row => row.organizationId === organizationId && row.applicationId === applicationId).sort((a, b) => a.sequence - b.sequence);
    if (rows.some(row => row.projectId !== projectId)) throw new AccessError(404, "not_found");
    return rows;
  };
  const rowsOf = <T>(rows: readonly FundingRecordRow[], ...kinds: FundingRecordRow["kind"][]): Stored<T>[] => rows.filter(row => kinds.includes(row.kind)).map(row => ({ row, record: row.record as T }));
  const events = <T>(rows: readonly FundingRecordRow[], kind: FundingRecordRow["kind"]) => rowsOf<{ event: T }>(rows, kind).map(entry => entry.record.event);

  /** Recompute every digest and link before the history is used, so a changed row stops the application. */
  async function verified(rows: readonly FundingRecordRow[]) {
    if (!rows.length) throw new AccessError(404, "not_found");
    if (rows.some(row => row.record === null)) throw new Error("funding_content_deleted");
    let previous: string | null = null;
    for (const [index, row] of rows.entries()) {
      if (row.sequence !== index + 1 || row.previousDigest !== previous || await recordDigest(row) !== row.recordDigest) throw new Error("funding_history_changed");
      previous = row.recordDigest;
    }
    return rows;
  }
  const recordDigest = (row: Pick<FundingRecordRow, "projectId" | "applicationId" | "sequence" | "kind" | "actorId" | "record" | "previousDigest" | "createdAt">) =>
    digest("funding-record-v1", { projectId: row.projectId, applicationId: row.applicationId, sequence: row.sequence, kind: row.kind, actorId: row.actorId,
      record: row.record, previousDigest: row.previousDigest, createdAt: row.createdAt.toISOString() });

  async function append(tx: Tx, projectId: string, applicationId: string, key: string, inputHash: string, entry: { kind: FundingRecordRow["kind"]; record: unknown; packageDigest?: string; decision?: "approve" | "reject" }) {
    const rows = history(tx.state, projectId, applicationId), last = rows.at(-1);
    const base = { projectId, applicationId, sequence: rows.length + 1, kind: entry.kind, actorId: tx.actor.userId, record: entry.record, previousDigest: last?.recordDigest ?? null, createdAt: tx.now };
    tx.state.fundingRecords.push({ id: randomUUID(), organizationId, ...base, recordDigest: await recordDigest(base), packageDigest: entry.packageDigest ?? null, decision: entry.decision ?? null, idempotencyKey: key, inputHash });
    appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: `funding.${entry.kind}.recorded`, subjectType: "funding_application", subjectId: applicationId,
      payload: { projectId, sequence: base.sequence, ...(entry.packageDigest ? { packageDigest: entry.packageDigest } : {}), ...(entry.decision ? { decision: entry.decision } : {}) }, createdAt: tx.now });
  }

  /** One keyed write. The same key and input returns the current view; the same key with other input is refused. */
  function write(projectId: string, applicationId: string, key: string, needed: readonly string[], input: unknown, work: (tx: Tx, rows: FundingRecordRow[], save: (entry: Parameters<typeof append>[5]) => Promise<void>) => Promise<void>) {
    Key.parse(key); Id.parse(applicationId);
    return run(projectId, needed, async tx => {
      const inputHash = await digest("funding-request-v1", { projectId, applicationId, input });
      const prior = tx.state.fundingRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
      if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
      const rows = history(tx.state, projectId, applicationId);
      if (rows.length) await verified(rows);
      if (!prior) await work(tx, rows, entry => append(tx, projectId, applicationId, key, inputHash, entry));
      return view(tx, projectId, applicationId);
    });
  }

  /** Why the latest package cannot be exported now. It uses the stored notice check, review and approved cash results. */
  async function readiness(tx: Tx, projectId: string, rows: readonly FundingRecordRow[]) {
    const current = rowsOf<PackageRecord>(rows, "package").at(-1)!, notice = rowsOf<z.infer<typeof NoticeCheck>>(rows, "notice").at(-1);
    const review = rowsOf<ReviewRecord>(rows, "review").filter(entry => entry.row.sequence > current.row.sequence).at(-1);
    const { application, fundingGap } = current.record, currentRunDigests = approvedCashDigests(tx.state, organizationId, projectId);
    const unshareable = await unshareableSources(tx.state, organizationId, projectId, fundingGap, tx.now);
    if (!notice || !review) {
      const reasons = [...unshareable, ...(await previewApplication(application)).problems, ...await gapProblems(application, fundingGap, currentRunDigests)];
      return { current, result: { exported: false as const, reasons: [...reasons, ...(notice ? [] : ["notice_not_checked"]), ...(review ? [] : ["not_approved"])].sort() } };
    }
    const at = review.row.createdAt.toISOString();
    const result = await exportApplication(application, {
      packageDigest: review.record.packageDigest, reviewerId: review.row.actorId, decision: review.record.decision, conditions: review.record.conditions, dissent: review.record.dissent, at,
      // A reviewer whose grant ended, or who left, no longer supports the export.
      grantFrom: at, grantUntil: mayReview(tx.state, organizationId, projectId, review.row.actorId) ? "9999-12-31T00:00:00.000Z" : at,
    }, notice.record.notice, { now: tx.now.toISOString(), readableProjectIds: tx.access.projectIds, fundingGap, currentRunDigests });
    if (unshareable.length) return { current, result: { exported: false as const, reasons: [...(result.exported ? [] : result.reasons), ...unshareable].sort() } };
    return { current, result };
  }

  const latestSubmission = (submissions: readonly SubmissionEvent[]) => {
    const stated = submissions.filter(event => event.kind === "submission_stated").at(-1);
    return stated ? submissionView(submissions, stated.submissionId) : null;
  };

  async function view(tx: Tx, projectId: string, applicationId: string) {
    const rows = await verified(history(tx.state, projectId, applicationId));
    const { current, result } = await readiness(tx, projectId, rows), reasons = result.exported ? [] : result.reasons;
    const withdrawn = rowsOf(rows, "withdrawal").at(-1), submission = latestSubmission(events<SubmissionEvent>(rows, "submission"));
    const obligations = rowsOf<{ obligations: AwardObligation[] }>(rows, "obligations").at(-1)?.record.obligations ?? [];
    return {
      projectId, applicationId, packageDigest: current.row.packageDigest!, ...fundingStage({ approvalReasons: reasons, withdrawnAt: withdrawn?.row.createdAt.toISOString() ?? null, submission }), reasons,
      submission, obligations: obligationStates(obligations, events<ObligationEvent>(rows, "obligation"), tx.now.toISOString().slice(0, 10)),
      history: rows.map(({ sequence, kind, actorId, recordDigest: sha256, createdAt }) => ({ sequence, kind, actorId, sha256, at: createdAt.toISOString() })),
      /** Never derived from an award. Cash changes only with bank evidence, in the cash ledger. */
      cashAvailableChangeMinor: "0" as const,
    };
  }
  const refuse = (result: string) => { if (result !== "recorded") throw new Error(`funding_${result}`); };
  const open = (rows: readonly FundingRecordRow[]) => { if (rows.some(row => row.kind === "withdrawal")) throw new Error("funding_application_withdrawn"); };

  return {
    inspect: (projectId: string, applicationId: string) => run(projectId, READ, tx => view(tx, projectId, applicationId)),
    /** What remains readable after retention deleted the content: who did what, when, and the digests. */
    auditTrail: (projectId: string, applicationId: string) => run(projectId, READ, async tx => {
      const rows = history(tx.state, projectId, applicationId);
      if (!rows.length) throw new AccessError(404, "not_found");
      return rows.map(({ sequence, kind, actorId, recordDigest: sha256, previousDigest, packageDigest, decision, createdAt, record }) => ({ sequence, kind, actorId, sha256, previousDigest, packageDigest, decision, at: createdAt.toISOString(), contentKept: record !== null }));
    }),
    /** This project's applications, for people who can read it. It ranks nothing and predicts no award. */
    shortlist: (projectId: string) => run(projectId, READ, async tx => {
      const ids = [...new Set(tx.state.fundingRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId && row.record !== null).map(row => row.applicationId))].sort();
      const listed = [];
      for (const id of ids) { const { applicationId, stage, detail, packageDigest } = await view(tx, projectId, id); listed.push({ applicationId, stage, detail, packageDigest }); }
      return listed;
    }),
    prepare(projectId: string, key: string, raw: unknown) {
      const input = FundingPackage.parse(raw), { application } = input;
      if (application.projectId !== projectId) throw new Error("project_mismatch");
      return write(projectId, application.id, key, WRITE, input, async (tx, rows, save) => {
        if (application.preparedBy !== tx.actor.userId) throw new AccessError(403, "preparer_mismatch");
        open(rows);
        const submission = latestSubmission(events<SubmissionEvent>(rows, "submission"));
        if (submission && submission.state !== "returned_for_changes") throw new Error("funding_already_submitted");
        const { packageDigest } = await previewApplication(application);
        await save({ kind: "package", record: input, packageDigest });
      });
    },
    checkNotice(projectId: string, applicationId: string, key: string, raw: unknown) {
      const input = NoticeCheck.parse(raw);
      return write(projectId, applicationId, key, WRITE, input, async (_tx, rows, save) => { if (!rows.length) throw new AccessError(404, "not_found"); await save({ kind: "notice", record: input }); });
    },
    review(projectId: string, applicationId: string, key: string, raw: unknown) {
      const input = FundingReview.parse(raw);
      return write(projectId, applicationId, key, REVIEW, input, async (tx, rows, save) => {
        const packages = rowsOf<PackageRecord>(rows, "package"), current = packages.at(-1);
        if (!current) throw new AccessError(404, "not_found");
        open(rows);
        if (packages.some(entry => entry.row.actorId === tx.actor.userId) || current.record.application.applicantId === tx.actor.userId) throw new AccessError(403, "independent_reviewer_required");
        if (input.packageDigest !== current.row.packageDigest) throw new Error("funding_package_changed");
        await save({ kind: "review", record: input, packageDigest: input.packageDigest, decision: input.decision });
      });
    },
    /** The exact reviewed bytes, for a person to submit. Every check runs again now, including the reader's own access. */
    exportPackage: (projectId: string, applicationId: string, key: string) => { Key.parse(key); return run(projectId, WRITE, async tx => {
      const rows = await verified(history(tx.state, projectId, applicationId));
      open(rows);
      const { current, result } = await readiness(tx, projectId, rows);
      if (!result.exported) return result;
      const inputHash = await digest("funding-request-v1", { projectId, applicationId, input: { export: result.packageDigest } });
      const prior = tx.state.fundingRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
      if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
      if (!prior) await append(tx, projectId, applicationId, key, inputHash, { kind: "export", packageDigest: result.packageDigest, record: { packageDigest: result.packageDigest, noticeRevision: current.record.application.notice.revision, audienceId: current.record.application.audienceId } });
      return result;
    }); },
    withdraw(projectId: string, applicationId: string, key: string, raw: unknown) {
      const input = Withdrawal.parse(raw);
      return write(projectId, applicationId, key, WRITE, input, async (_tx, rows, save) => {
        if (!rows.length) throw new AccessError(404, "not_found");
        open(rows);
        // After a stated submission only the funder's own confirmation, recorded as a submission event, withdraws it.
        if (latestSubmission(events<SubmissionEvent>(rows, "submission"))) throw new Error("funding_already_submitted");
        await save({ kind: "withdrawal", record: input });
      });
    },
    /** A person's statement about something that happened outside GeFi. The server sets who and when. */
    recordSubmission(projectId: string, applicationId: string, key: string, raw: Record<string, unknown>, approvedPortals: readonly string[] = []) {
      return write(projectId, applicationId, key, WRITE, raw, async (tx, rows, save) => {
        if (!rows.length) throw new AccessError(404, "not_found");
        open(rows);
        const event = { ...raw, actorId: tx.actor.userId, recordedAt: tx.now.toISOString() }, stored = events<SubmissionEvent>(rows, "submission");
        const next = recordSubmission(stored, event, rowsOf<{ packageDigest: string; noticeRevision: string }>(rows, "export").map(entry => entry.record), approvedPortals);
        refuse(next.result);
        await save({ kind: "submission", record: { event: next.events.at(-1) } });
      });
    },
    setObligations(projectId: string, applicationId: string, key: string, raw: unknown) {
      const input = z.strictObject({ obligations: z.array(AwardObligation).min(1).max(200) }).parse(raw);
      return write(projectId, applicationId, key, WRITE, input, async (_tx, rows, save) => {
        const submissions = events<SubmissionEvent>(rows, "submission"), award = latestSubmission(submissions);
        if (!award) throw new Error("funding_award_not_on_record");
        if (rowsOf(rows, "obligation").length) throw new Error("funding_obligations_in_use");
        const own = submissions.filter(event => event.submissionId === award.submissionId);
        const terms = own.filter(event => event.kind === "award_recorded" || event.kind === "award_amended").at(-1)?.acceptedTermsDigest ?? null;
        // The obligations follow the package that was submitted, not a later draft.
        const stated = own.find(event => event.kind === "submission_stated"), sent = rowsOf<PackageRecord>(rows, "package").find(entry => entry.row.packageDigest === stated!.packageDigest)!;
        const problems = checkObligations(input.obligations, award.submissionId, award, terms, (await previewApplication(sent.record.application)).preview);
        if (problems.length) throw new Error(`funding_${problems[0]!}`);
        await save({ kind: "obligations", record: input });
      });
    },
    recordObligation(projectId: string, applicationId: string, key: string, raw: Record<string, unknown>) {
      return write(projectId, applicationId, key, raw["kind"] === "review" ? REVIEW : WRITE, raw, async (tx, rows, save) => {
        const obligations = rowsOf<{ obligations: AwardObligation[] }>(rows, "obligations").at(-1)?.record.obligations ?? [];
        const next = recordObligation(obligations, events<ObligationEvent>(rows, "obligation"), { ...raw, actorId: tx.actor.userId, on: tx.now.toISOString().slice(0, 10) });
        refuse(next.result);
        await save({ kind: "obligation", record: { event: next.events.at(-1) } });
      });
    },
  };
}
