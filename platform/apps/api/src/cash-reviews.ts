import type { matchesCurrentDatasetBindings } from "./dataset-rights.js";
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { CashReviewDecisionRow, CashReviewRow, CashRunRow, MemoryStore } from "@gefi/db";
import { digest, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { AccessError, type Principal } from "./authorization.js";
import { questionBlockers } from "./question-records.js";

/** The cash service internals a review needs. Reviews never re-execute or re-admit a run. */
export type CashReviewCore = {
  tenant: string;
  tx<T>(principal: Principal, work: (state: MemoryStore, actor: Principal, accessFor: (projectId?: string) => Admission) => Promise<T>): Promise<T>;
  find(state: MemoryStore, id: string): CashRunRow;
  allowed(access: Admission, scope: Scope, ...permissions: string[]): void;
  readRecord(state: MemoryStore, actor: Principal, access: Admission, row: CashRunRow): Promise<CashRunRecord>;
  readBytes(state: MemoryStore, row: CashRunRow, record: CashRunRecord): { content: string; sha256: string };
};

type CashRunRecord = {
  runId: string; evidenceId: string; receipt: { id: string; artifact: { id: string; sha256: string; bytes: number; mediaType: string } } | null;
  manifest: { manifestId: string; body: { parameters: Record<string, unknown>; datasets: Parameters<typeof matchesCurrentDatasetBindings>[2] } }; attempt: { id: string; createdAt: string }; wire: { status: string }; limitations: string[];
};

const reason = z.string().trim().min(1).max(2048);
export const CashReviewRequest = z.object({
  reviewerIds: z.array(z.uuid()).min(1).max(5),
  reason,
}).strict();
export const CashReviewDecision = z.object({ decision: z.enum(["approve", "reject"]), reason }).strict();

const READ = ["runs:read", "evidence:read", "models:read"] as const;
export const REVIEW = [...READ, "results:review"] as const;
export const REVIEW_ROLES = ["owner", "admin", "analyst", "developer", "regulator", "reviewer"];

export function cashReviewMethods(core: CashReviewCore) {
  const { tenant } = core;
  const scopeOf = (row: CashRunRow) => ({ tenantId: tenant, projectId: row.projectId });

  /** Current authority of one assigned member, read from durable rows so every viewer computes the same status. */
  const canReview = (state: MemoryStore, userId: string, row: Pick<CashRunRow, "projectId">) => holds(state, userId, row.projectId, REVIEW, REVIEW_ROLES);
  /** Whether a current member with one of these roles holds every permission in an open project now. */
  function holds(state: MemoryStore, userId: string, projectId: string, permissions: readonly string[], roles: readonly string[]) {
    const user = state.users.find(candidate => candidate.id === userId && !candidate.disabledAt);
    const member = user && state.memberships.find(m => m.userId === userId && m.organizationId === tenant);
    if (!member || !roles.includes(member.role)) return false;
    const now = new Date();
    const grant = state.projectGrants.find(g => g.organizationId === tenant && g.projectId === projectId && g.userId === userId &&
      g.revokedAt === null && (g.expiresAt === null || g.expiresAt > now));
    const project = state.domainProjects.some(p => p.organizationId === tenant && p.id === projectId && p.archivedAt === null);
    return !!grant && project && permissions.every(permission => grant.permissions.includes(permission));
  }

  async function bindingOf(record: CashRunRecord, row: CashRunRow) {
    if (!record.receipt || record.wire.status !== "passed") throw new AccessError(404, "cash_output_unavailable");
    const binding = {
      runId: row.id, manifestId: record.manifest.manifestId, attemptId: row.attemptId, resultId: row.resultId,
      receiptId: row.receiptId!, evidenceId: record.evidenceId, artifact: record.receipt.artifact,
    };
    return { binding, digest: await digest("cash-result-review-binding-v1", binding) };
  }

  function findReview(state: MemoryStore, row: CashRunRow, reviewId: string) {
    const review = state.cashReviews.find(candidate => candidate.id === reviewId && candidate.runId === row.id &&
      candidate.projectId === row.projectId && candidate.organizationId === tenant);
    if (!review) throw new AccessError(404, "cash_review_not_found");
    return review;
  }

  async function view(state: MemoryStore, actor: Principal, accessFor: (projectId?: string) => Admission, row: CashRunRow, review: CashReviewRow) {
    const record = await core.readRecord(state, actor, accessFor(row.projectId), row);
    const current = await bindingOf(record, row);
    const decisions = state.cashReviewDecisions.filter(decision => decision.reviewId === review.id)
      .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id));
    const counted = decisions.filter(decision => canReview(state, decision.actorId, row));
    const stale = current.digest !== review.bindingDigest || current.binding.artifact.sha256 !== review.artifactSha256;
    const rejected = counted.some(decision => decision.decision === "reject");
    const approved = review.reviewerIds.every(id => counted.some(decision => decision.actorId === id && decision.decision === "approve"));
    const effectiveStatus = stale ? "stale" : rejected ? "rejected" : approved ? "approved" : "pending";
    return {
      reviewId: review.id, projectId: review.projectId, runId: review.runId, bindingDigest: review.bindingDigest,
      binding: current.binding, requestedBy: review.requestedBy, reviewerIds: review.reviewerIds, reason: review.reason,
      createdAt: review.createdAt.toISOString(),
      decisions: decisions.map(decision => ({
        reviewerId: decision.actorId, decision: decision.decision, reason: decision.reason,
        createdAt: decision.createdAt.toISOString(), counted: counted.includes(decision),
      })),
      effectiveStatus,
      export: effectiveStatus === "approved" ? { uri: `/v1/financial/cash-runs/${row.id}/reviews/${review.id}/export`, sha256: review.artifactSha256 } : null,
      run: record,
      limitations: [
        "An approved review attests the exact recorded cash result bytes only. It is not a proof, an empirical model evaluation or a deployment promotion.",
        "Approval counts only while each assigned reviewer keeps current membership and the results:review project permission.",
      ],
    };
  }

  function audit(state: MemoryStore, actor: Principal, row: CashRunRow, kind: string, payload: Record<string, unknown>, decision?: CashReviewDecisionRow) {
    // Cash-run subjects are excluded from organization-wide audit and stay project-scoped.
    appendAuditEvent(state, { organizationId: tenant, actorId: actor.userId, kind: `financial.cash.review.${kind}`,
      subjectType: "cash_run", subjectId: row.id, payload, ...(decision && { record: { table: "domain_cash_review_decisions" as const, row: decision } }) });
  }

  return {
    /** For the report service: the same status and reviewer rules, read inside the caller's transaction. */
    authority: { canReview, holds, view, findReview },
    async requestReview(principal: Principal, runId: string, key: string, raw: unknown) {
      if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
      const input = CashReviewRequest.parse(raw);
      const inputHash = await digest("cash-result-review-request-v1", { runId, ...input });
      return core.tx(principal, async (state, actor, accessFor) => {
        const row = core.find(state, runId);
        core.allowed(accessFor(row.projectId), scopeOf(row), ...READ, "evidence:write");
        const prior = state.cashReviews.find(review => review.requestedBy === actor.userId && review.idempotencyKey === key);
        if (prior) {
          if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
          return view(state, actor, accessFor, row, prior);
        }
        const record = await core.readRecord(state, actor, accessFor(row.projectId), row);
        const { binding, digest: bindingDigest } = await bindingOf(record, row);
        const reviewers = input.reviewerIds;
        if (new Set(reviewers).size !== reviewers.length || reviewers.includes(actor.userId) || reviewers.includes(row.createdBy) ||
          reviewers.some(id => !canReview(state, id, row))) {
          throw new AccessError(403, "independent_current_reviewers_required");
        }
        const review: CashReviewRow = {
          id: randomUUID(), organizationId: tenant, projectId: row.projectId, runId: row.id, manifestId: row.manifestId,
          attemptId: row.attemptId, resultId: row.resultId, receiptId: row.receiptId!, artifactSha256: binding.artifact.sha256,
          bindingDigest, requestedBy: actor.userId, reviewerIds: reviewers, reason: input.reason, idempotencyKey: key, inputHash,
          createdAt: new Date(),
        };
        state.cashReviews.push(review);
        audit(state, actor, row, "requested", { reviewId: review.id, artifactDigest: review.artifactSha256 });
        return view(state, actor, accessFor, row, review);
      });
    },

    listReviews(principal: Principal, runId: string) {
      return core.tx(principal, async (state, actor, accessFor) => {
        const row = core.find(state, runId);
        core.allowed(accessFor(row.projectId), scopeOf(row), ...READ);
        const reviews = [];
        for (const review of state.cashReviews.filter(candidate => candidate.runId === row.id && candidate.organizationId === tenant)) {
          const { reviewId, effectiveStatus, bindingDigest, createdAt } = await view(state, actor, accessFor, row, review);
          reviews.push({ reviewId, effectiveStatus, bindingDigest, createdAt });
        }
        return { runId: row.id, projectId: row.projectId, reviews };
      });
    },

    readReview(principal: Principal, runId: string, reviewId: string) {
      return core.tx(principal, async (state, actor, accessFor) => {
        const row = core.find(state, runId);
        core.allowed(accessFor(row.projectId), scopeOf(row), ...READ);
        return view(state, actor, accessFor, row, findReview(state, row, reviewId));
      });
    },

    decide(principal: Principal, runId: string, reviewId: string, raw: unknown) {
      const input = CashReviewDecision.parse(raw);
      return core.tx(principal, async (state, actor, accessFor) => {
        const row = core.find(state, runId);
        core.allowed(accessFor(row.projectId), scopeOf(row), ...REVIEW);
        const review = findReview(state, row, reviewId);
        if (!review.reviewerIds.includes(actor.userId) || actor.userId === review.requestedBy || actor.userId === row.createdBy) {
          throw new AccessError(403, "assigned_independent_reviewer_required");
        }
        const current = await view(state, actor, accessFor, row, review);
        if (current.effectiveStatus === "stale") throw new Error("cash_review_stale");
        const prior = state.cashReviewDecisions.find(decision => decision.reviewId === review.id && decision.actorId === actor.userId);
        if (prior) {
          if (prior.decision !== input.decision || prior.reason !== input.reason) throw new Error("cash_review_decision_recorded");
          return current;
        }
        // A question asked later does not undo an approval. An error found in an approved result is recorded against its run (#1556).
        if (input.decision === "approve" && (await questionBlockers(state, { organizationId: tenant, projectId: row.projectId, subjectType: "cash_result", subjectId: row.id },
          { projectId: row.projectId, artifactId: row.id, revision: 1, sha256: review.artifactSha256 })).length) throw new Error("cash_question_open");
        const decision: CashReviewDecisionRow = { id: randomUUID(), organizationId: tenant, projectId: row.projectId,
          reviewId: review.id, actorId: actor.userId, decision: input.decision, reason: input.reason, createdAt: new Date() };
        state.cashReviewDecisions.push(decision);
        audit(state, actor, row, "decided", { reviewId: review.id, decisionId: decision.id, decision: decision.decision }, decision);
        return view(state, actor, accessFor, row, review);
      });
    },

    exportReviewed(principal: Principal, runId: string, reviewId: string) {
      return core.tx(principal, async (state, actor, accessFor) => {
        const row = core.find(state, runId);
        core.allowed(accessFor(row.projectId), scopeOf(row), ...READ);
        const review = findReview(state, row, reviewId);
        const current = await view(state, actor, accessFor, row, review);
        if (current.effectiveStatus !== "approved") throw new AccessError(403, "cash_review_not_approved");
        const bytes = core.readBytes(state, row, current.run);
        if (bytes.sha256 !== review.artifactSha256) throw new Error("cash_artifact_integrity_failed");
        audit(state, actor, row, "exported", { reviewId: review.id, artifactDigest: bytes.sha256 });
        return { ...bytes, reviewId: review.id, runId: row.id, bindingDigest: review.bindingDigest };
      });
    },
  };
}
