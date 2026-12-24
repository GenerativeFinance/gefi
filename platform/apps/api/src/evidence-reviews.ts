import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { EvidenceReviewDecisionRow, EvidenceReviewRow, MemoryStore, Repository } from "@gefi/db";
import { GFM_SCOPE } from "@gefi/schemas/domain/admission-bundle";
import { Id, authorize, bytesDigest, digest, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { ReviewRecord, ReviewScope, SubjectKind, buildEvidenceBundle, type EvidenceBundle, type EvidenceRecords } from "@gefi/schemas/domain/evidence-bundle";
import type { ReplayReceipt } from "@gefi/schemas/domain/replay";
import { z } from "zod";
import { AccessError, isPersonSubject } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type VerifiedDomainPrincipal } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";
import { valuationExecution } from "./valuation-runs.js";

/**
 * Reviews of one exact evidence bundle for one stated use (#1264), under the rules the owner set in #1258 rows 3 and 4.
 *
 * A review binds the bundle's `subjectDigest` (#1262). Its state is worked out on every read against the digest the stored
 * records give now, so a changed record makes it `stale`. Nothing here rewrites a run, a result or an earlier decision.
 * The cash routes keep their own reviews and codes (`cash-reviews.ts`); those have no scope, so they never count here.
 */
export type ReviewSubject = { kind: SubjectKind; id: string };
/** Reads the registered protocol of a GF-M experiment from the served checkout. */
export type ReadProtocol = (experimentId: string) => Promise<Uint8Array | undefined>;

const reason = z.string().trim().min(1).max(2048);
const ReviewRequest = z.object({
  subject: z.object({ kind: SubjectKind, id: Id }).strict(), scope: ReviewScope,
  reviewerIds: z.array(z.uuid()).min(1).max(5), reason,
}).strict();
/** The reviewer names the digest they read, so a decision cannot land on evidence that changed meanwhile. */
const ReviewDecision = z.object({ decision: z.enum(["approve", "reject"]), reason, subjectDigest: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

/** What a reader of a result's evidence needs in its project. */
export const EVIDENCE_READ = ["models:read", "runs:read", "evidence:read"] as const;
const READ = EVIDENCE_READ;
const REVIEW = "results:review";
const REVIEW_ROLES = ["owner", "admin", "analyst", "developer", "regulator", "reviewer"];
const refuse = (code: string): never => { throw new AccessError(403, code); };
const only = <T>(rows: T[]): T => { if (rows.length !== 1) throw new Error("not_found"); return rows[0]!; };

type Records = Omit<EvidenceRecords, "reviews" | "createdBy"> & { createdBy: string | null };
type Evidence = { subject: ReviewSubject; resultId: string; records: Records; datasets: boolean };

/** Collects the stored records of one subject. `not_found` covers another project's subject and an id of another kind. */
async function evidenceOf(state: MemoryStore, scope: Scope, subject: ReviewSubject, readProtocol?: ReadProtocol): Promise<Evidence> {
  const inProject = <T extends { organizationId: string; projectId: string }>(rows: T[], match: (row: T) => boolean) =>
    rows.filter(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId && match(row));
  const { kind } = subject;
  const cash = kind === "cash_run" ? only(inProject(state.cashRuns, row => row.id === subject.id)) : undefined;
  const root = kind === "valuation_run" ? only(inProject(state.runAttempts, row => row.runId === subject.id && row.parentAttemptId === null)) : undefined;
  const resultRow = only(inProject(state.experimentResults, row => cash ? row.id === cash.resultId
    : root ? row.attemptId === root.id : row.id === scopedDomainId(scope.projectId, subject.id)));
  const attemptRow = only(inProject(state.runAttempts, row => row.id === resultRow.attemptId));
  const manifest = only(inProject(state.runManifests, row => row.id === resultRow.manifestId)).manifest as
    { body: { modelVersionId: string; parameters: Record<string, unknown>; datasets: unknown[] } };
  const { parameters } = manifest.body;
  if (root && parameters.execution !== valuationExecution || kind === "gfm_experiment" && parameters.scope !== GFM_SCOPE) throw new Error("not_found");

  const output = inProject(state.runOutputs, row => row.attemptId === attemptRow.id)[0];
  const receipt = output?.receipt as { id: string; artifact: { id: string } } | undefined;
  const content = output && (kind === "gfm_experiment" ? inProject(state.runOutputArtifacts, row => row.id === output.id)[0]?.content
    : state.artifacts.find(row => row.organizationId === scope.tenantId && row.id === receipt!.artifact.id)?.content);
  if (output && content === undefined) throw new Error("evidence_output_unavailable");
  const replays = cash ? inProject(state.cashReplays, row => row.originalRunId === cash.id && row.completedAt !== null)
    : root ? inProject(state.valuationReplays, row => row.originalRunId === subject.id && row.completedAt !== null) : [];
  const replay = cash ? `POST /v1/financial/cash-runs/${cash.id}/replays`
    : root ? `POST /v1/projects/${scope.projectId}/model-registry/${manifest.body.modelVersionId}/runs/${subject.id}/replays`
    : "pnpm evidence:reproduce"; // An experiment is replayed from its export; no route runs one.

  // Neither a valuation run nor an adopted experiment has a creator column; the immutable audit event names the person.
  const recordedBy = (subjectType: string, id: string, event: RegExp) => state.auditEvents.find(row =>
    row.organizationId === scope.tenantId && row.subjectType === subjectType && row.subjectId === id && event.test(row.kind))?.actorId ?? null;
  const records: Records = structuredClone({
    kind, manifest, attempt: attemptRow.attempt, result: resultRow.result, receipt: receipt ?? null,
    plan: only(inProject(state.experimentPlans, row => row.id === resultRow.planId)).plan,
    createdBy: cash ? cash.createdBy : root ? recordedBy("valuation_run", subject.id, /^financial\.valuation\./)
      : recordedBy("experiment_result", resultRow.id, /^evidence\.admission_bundle\.adopted$/),
    protocol: kind === "gfm_experiment" ? await protocolOf(state, scope, subject, parameters, readProtocol) : null,
    reproduction: receipt ? { replayClass: "exact_replay" as const, command: replay } : null,
    replays: replays.map(row => row.result as ReplayReceipt),
    hasUnscopedReview: !!cash && state.cashReviews.some(row => row.organizationId === scope.tenantId && row.runId === cash.id),
    ...(content === undefined ? {} : { artifact: new Uint8Array(Buffer.from(content)) }),
  });
  return { subject, resultId: resultRow.id, records, datasets: manifest.body.datasets.length > 0 };
}

/** The protocol the manifest names, from an earlier review or from the checkout. Another version of the file is no substitute. */
async function protocolOf(state: MemoryStore, scope: Scope, subject: ReviewSubject, parameters: Record<string, unknown>, readProtocol?: ReadProtocol) {
  const kept = state.evidenceReviews.find(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId &&
    row.subjectKind === subject.kind && row.subjectId === subject.id && row.protocol !== null)?.protocol;
  const bytes = kept != null ? new Uint8Array(Buffer.from(kept)) : await readProtocol?.(String(parameters.experimentId));
  if (!bytes || await bytesDigest(bytes) !== parameters.protocolSha256) throw new Error("evidence_protocol_unavailable");
  return bytes;
}

/** Whether this member may decide a review now: a person, a role that reviews, and a live grant on a live project. */
function reviewAuthority(state: MemoryStore, scope: Scope, userId: string, datasets: boolean) {
  const user = state.users.find(row => row.id === userId && !row.disabledAt);
  const member = user && state.memberships.find(row => row.userId === userId && row.organizationId === scope.tenantId);
  if (!user || !member) return { person: true, authorized: false };
  const { projectIds, permissions } = resolveProjectGrants(state, { userId, organizationId: scope.tenantId, subject: user.identitySubject ?? "",
    email: user.email, role: member.role }, scope.projectId);
  const required = [...READ, REVIEW, ...(datasets ? ["datasets:read"] : [])];
  return { person: isPersonSubject(user.identitySubject), role: member.role, permissions,
    authorized: REVIEW_ROLES.includes(member.role) && projectIds.includes(scope.projectId) && required.every(permission => permissions.includes(permission)) };
}

export const REVIEW_STATES = ["none", "pending", "approved", "rejected", "stale"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

type Reviewed = Evidence & { bundle: EvidenceBundle; /** The counted decisions, as the bundle binds them. */ reviewRecords: ReviewRecord[]; reviews: EvidenceReviewRow[]; decisions: (EvidenceReviewDecisionRow & { counted: boolean })[] };

/**
 * The bundle with its current decisions. An approval counts only while its reviewer may still review. A rejection always
 * counts: removing the reviewer's access must not turn a rejected result into an approved one.
 */
async function reviewedEvidence(state: MemoryStore, scope: Scope, subject: ReviewSubject, readProtocol?: ReadProtocol): Promise<Reviewed> {
  const evidence = await evidenceOf(state, scope, subject, readProtocol);
  const byTime = (left: { createdAt: Date; id: string }, right: { createdAt: Date; id: string }) =>
    left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id);
  const reviews = state.evidenceReviews.filter(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId &&
    row.subjectKind === subject.kind && row.subjectId === subject.id).sort(byTime);
  const decisions = state.evidenceReviewDecisions.filter(row => reviews.some(review => review.id === row.reviewId)).sort(byTime).map(row => {
    const authority = reviewAuthority(state, scope, row.actorId, evidence.datasets);
    return { ...row, counted: row.decision === "reject" || authority.authorized && authority.person };
  });
  const reviewRecords = decisions.filter(row => row.counted).map(row => {
    const review = reviews.find(candidate => candidate.id === row.reviewId)!;
    return ReviewRecord.parse({ id: row.id, scope: review.scope, decision: row.decision, reason: row.reason, reviewerId: row.actorId, requestedBy: review.requestedBy,
      subjectDigest: review.subjectDigest, decidedAt: row.createdAt.toISOString() });
  });
  const bundle = await buildEvidenceBundle({ ...evidence.records, createdBy: evidence.records.createdBy ?? "", reviews: reviewRecords });
  return { ...evidence, bundle, reviewRecords, reviews, decisions };
}

function stateOfReview({ bundle, decisions }: Reviewed, review: EvidenceReviewRow): ReviewState {
  if (review.subjectDigest !== bundle.subjectDigest) return "stale";
  const counted = decisions.filter(row => row.reviewId === review.id && row.counted);
  if (counted.some(row => row.decision === "reject")) return "rejected";
  return review.reviewerIds.every(id => counted.some(row => row.actorId === id && row.decision === "approve")) ? "approved" : "pending";
}

/** One state per scope. A rejection of this exact evidence outweighs any other review of it. */
function statesOf(reviewed: Reviewed): Record<ReviewScope, ReviewState> {
  const strongest = ["rejected", "approved", "pending", "stale"] as const;
  return Object.fromEntries(ReviewScope.options.map(scope => {
    const found = new Set(reviewed.reviews.filter(review => review.scope === scope).map(review => stateOfReview(reviewed, review)));
    return [scope, strongest.find(state => found.has(state)) ?? "none"];
  })) as Record<ReviewScope, ReviewState>;
}

const LIMITATIONS = [
  "An approval covers this exact evidence for this one use. It is not a proof, and it does not promote or deploy a model.",
  "An approval counts only while its reviewer may still review this project. A rejection always counts.",
];

function reviewView(reviewed: Reviewed, review: EvidenceReviewRow) {
  return {
    reviewId: review.id, projectId: review.projectId, subject: reviewed.subject, scope: review.scope, state: stateOfReview(reviewed, review),
    subjectDigest: review.subjectDigest, requestedBy: review.requestedBy, reviewerIds: review.reviewerIds, reason: review.reason,
    createdAt: review.createdAt.toISOString(),
    decisions: reviewed.decisions.filter(row => row.reviewId === review.id).map(row => ({ decisionId: row.id, reviewerId: row.actorId, role: row.actorRole,
      permissions: row.actorPermissions, decision: row.decision, reason: row.reason, createdAt: row.createdAt.toISOString(), counted: row.counted })),
  };
}

/** The members a caller who may request a review could name now (#1295). The run's creator and the caller cannot review. */
function eligibleReviewers(state: MemoryStore, scope: Scope, callerId: string, reviewed: Reviewed) {
  return state.memberships.filter(row => row.organizationId === scope.tenantId && row.userId !== callerId && row.userId !== reviewed.records.createdBy)
    .flatMap(row => {
      const authority = reviewAuthority(state, scope, row.userId, reviewed.datasets);
      const user = state.users.find(candidate => candidate.id === row.userId);
      return user && authority.authorized && authority.person ? [{ userId: user.id, displayName: user.displayName, role: row.role }] : [];
    }).sort((left, right) => left.userId.localeCompare(right.userId));
}

function subjectView(state: MemoryStore, reviewed: Reviewed) {
  const { subject, bundle, reviews } = reviewed;
  return {
    subject, subjectDigest: bundle.subjectDigest, bundle, states: statesOf(reviewed), reviews: reviews.map(review => reviewView(reviewed, review)),
    // Cash reviews from before scopes existed. They stay on the cash routes and approve no scope.
    unscopedReviews: subject.kind !== "cash_run" ? [] : state.cashReviews.filter(row => row.runId === subject.id).map(row => ({
      reviewId: row.id, scope: null, subject, requestedBy: row.requestedBy, reviewerIds: row.reviewerIds, reason: row.reason, createdAt: row.createdAt.toISOString(),
      decisions: state.cashReviewDecisions.filter(decision => decision.reviewId === row.id).map(decision => ({ decisionId: decision.id, reviewerId: decision.actorId,
        role: null, permissions: null, decision: decision.decision, reason: decision.reason, createdAt: decision.createdAt.toISOString() })),
    })),
    limitations: LIMITATIONS,
  };
}

/**
 * For callers that act on an approval, such as an export (#1267): the current states with the records behind them, or a
 * throw when the evidence cannot be read. The caller checks who may read them.
 */
export async function evidenceReviewStates(state: MemoryStore, scope: Scope, subject: ReviewSubject, readProtocol?: ReadProtocol) {
  const reviewed = await reviewedEvidence(state, scope, subject, readProtocol);
  const { bundle, reviewRecords, records, datasets, reviews } = reviewed;
  const approvedBy = Object.fromEntries(reviews.filter(review => stateOfReview(reviewed, review) === "approved").map(review => [review.scope, review.id])) as Partial<Record<ReviewScope, string>>;
  return { bundle, datasets, states: statesOf(reviewed), approvedBy,
    records: { ...records, createdBy: records.createdBy ?? "", reviews: reviewRecords.filter(row => row.subjectDigest === bundle.subjectDigest) } satisfies EvidenceRecords };
}

export function createEvidenceReviews(repository: Repository, principal: VerifiedDomainPrincipal, scope: Scope, readProtocol?: ReadProtocol) {
  const transaction = createDomainAccess(repository, principal, resolveProjectGrants);
  const readable = async (state: MemoryStore, access: Admission, subject: ReviewSubject) => {
    for (const permission of READ) authorize(access, scope, permission);
    const reviewed = await reviewedEvidence(state, scope, subject, readProtocol);
    if (reviewed.datasets) authorize(access, scope, "datasets:read");
    return reviewed;
  };
  const byId = (state: MemoryStore, access: Admission, reviewId: string) => {
    for (const permission of READ) authorize(access, scope, permission);
    const review = only(state.evidenceReviews.filter(row => row.id === reviewId && row.organizationId === scope.tenantId && row.projectId === scope.projectId));
    return { review, subject: { kind: SubjectKind.parse(review.subjectKind), id: review.subjectId } };
  };
  const audit = (state: MemoryStore, actorId: string, review: EvidenceReviewRow, event: string, payload: Record<string, unknown>,
    decision?: EvidenceReviewDecisionRow) =>
    appendAuditEvent(state, { organizationId: scope.tenantId, actorId, kind: `evidence.review.${event}`, subjectType: "evidence_review",
      subjectId: review.id, payload: { scope: review.scope, subjectDigest: review.subjectDigest, ...payload },
      ...(decision && { record: { table: "domain_evidence_review_decisions", row: decision } }) });

  /** The rules of #1258 row 4, each with its own code. */
  function checkReviewer(state: MemoryStore, userId: string, run: { requestedBy: string; createdBy: string }, datasets: boolean) {
    if (userId === run.requestedBy) refuse("reviewer_is_requester");
    if (userId === run.createdBy) refuse("reviewer_is_run_creator");
    const authority = reviewAuthority(state, scope, userId, datasets);
    if (!authority.person) refuse("reviewer_not_a_person");
    if (!authority.authorized || !authority.role) return refuse("reviewer_not_authorized");
    return { role: authority.role, permissions: authority.permissions };
  }

  return {
    async request(key: string, raw: unknown) {
      if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
      if ((raw as { scope?: unknown } | null)?.scope === "live") throw new Error("review_scope_live_refused");
      const input = ReviewRequest.parse(raw);
      const inputHash = await digest("evidence-review-request-v1", input);
      return transaction(async (state, access, actor) => {
        const reviewed = await readable(state, access, input.subject);
        authorize(access, scope, "evidence:write");
        const prior = state.evidenceReviews.find(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId &&
          row.requestedBy === actor.userId && row.idempotencyKey === key);
        if (prior) {
          if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
          return { created: false, review: reviewView(reviewed, prior) };
        }
        const { createdBy, protocol } = reviewed.records;
        if (createdBy === null) throw new Error("review_run_creator_unrecorded");
        if (new Set(input.reviewerIds).size !== input.reviewerIds.length) throw new Error("review_reviewers_repeated");
        for (const id of input.reviewerIds) checkReviewer(state, id, { requestedBy: actor.userId, createdBy }, reviewed.datasets);
        if (statesOf(reviewed)[input.scope] === "rejected") throw new Error("evidence_review_rejected");
        const review: EvidenceReviewRow = {
          id: randomUUID(), organizationId: scope.tenantId, projectId: scope.projectId, subjectKind: input.subject.kind, subjectId: input.subject.id,
          resultId: reviewed.resultId, scope: input.scope, subjectDigest: reviewed.bundle.subjectDigest, runCreatedBy: createdBy, requestedBy: actor.userId,
          reviewerIds: input.reviewerIds, reason: input.reason, protocol: protocol && Buffer.from(protocol).toString("utf8"), idempotencyKey: key, inputHash,
          createdAt: new Date(),
        };
        state.evidenceReviews.push(review);
        audit(state, actor.userId, review, "requested", { subject: input.subject });
        return { created: true, review: reviewView(reviewed, review) };
      }, scope.projectId);
    },

    read(subject: ReviewSubject) {
      return transaction(async (state, access, actor) => {
        const reviewed = await readable(state, access, subject);
        const mayRequest = access.permissions.includes("evidence:write");
        return { ...subjectView(state, reviewed), viewer: { userId: actor.userId, role: actor.role, permissions: access.permissions },
          eligibleReviewers: mayRequest ? eligibleReviewers(state, scope, actor.userId, reviewed) : null };
      }, scope.projectId);
    },

    readReview(reviewId: string) {
      return transaction(async (state, access) => {
        const { review, subject } = byId(state, access, reviewId);
        const reviewed = await readable(state, access, subject);
        return { ...reviewView(reviewed, review), currentSubjectDigest: reviewed.bundle.subjectDigest, bundle: reviewed.bundle, limitations: LIMITATIONS };
      }, scope.projectId);
    },

    decide(reviewId: string, raw: unknown) {
      const input = ReviewDecision.parse(raw);
      return transaction(async (state, access, actor) => {
        const { review, subject } = byId(state, access, reviewId);
        const reviewed = await readable(state, access, subject);
        const { role, permissions } = checkReviewer(state, actor.userId, { requestedBy: review.requestedBy, createdBy: review.runCreatedBy }, reviewed.datasets);
        if (!review.reviewerIds.includes(actor.userId)) refuse("reviewer_not_assigned");
        const prior = reviewed.decisions.find(row => row.reviewId === review.id && row.actorId === actor.userId);
        if (prior) {
          if (prior.decision !== input.decision || prior.reason !== input.reason || review.subjectDigest !== input.subjectDigest) throw new Error("evidence_review_decision_recorded");
          return reviewView(reviewed, review);
        }
        if (review.subjectDigest !== reviewed.bundle.subjectDigest || input.subjectDigest !== review.subjectDigest) throw new Error("evidence_review_stale");
        const decision: EvidenceReviewDecisionRow = { id: randomUUID(), organizationId: scope.tenantId, projectId: scope.projectId, reviewId: review.id,
          actorId: actor.userId, actorRole: role, actorPermissions: [...permissions].sort(), decision: input.decision, reason: input.reason, createdAt: new Date() };
        state.evidenceReviewDecisions.push(decision);
        audit(state, actor.userId, review, "decided", { decisionId: decision.id, decision: decision.decision }, decision);
        return reviewView(await reviewedEvidence(state, scope, subject, readProtocol), review);
      }, scope.projectId);
    },
  };
}
