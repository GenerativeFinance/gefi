// #1517: shows what a change of one person's access would end, then makes exactly that change and keeps a receipt. The trial runs
// the same code as the change, on a copy of the state, so the two cannot differ.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import { appendAuditEvent } from "@gefi/audit-events";
import type { AccessChangeReceiptRow, FundingRecordRow, MemoryStore, ReportRecordRow } from "@gefi/db";
import { bytesDigest, canonical, Id } from "@gefi/schemas/domain/common";
import type { Principal } from "./authorization.js";
import { REVIEW, REVIEW_ROLES } from "./cash-reviews.js";
import type { AppEnv } from "./index.js";
import { changeRole, MEMBER_ROLES, removeMember, type AccessRefusal } from "./member-routes.js";
import { revokeProjectGrant } from "./project-grant-routes.js";
import { sendingRights } from "./sender-rights.js";

const Uuid = z.uuid().transform(value => value.toLowerCase());
const Change = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("role"), userId: Uuid, role: z.enum(MEMBER_ROLES) }),
  z.strictObject({ kind: z.literal("removal"), userId: Uuid }),
  z.strictObject({ kind: z.literal("grant_revocation"), userId: Uuid, projectId: Id }),
]);
const Confirmed = z.strictObject({ change: Change, planSha256: z.string().regex(/^[0-9a-f]{64}$/) });
const IdempotencyKey = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/);
type Change = z.infer<typeof Change>;

const iso = (value: Date | null) => value && new Date(value).toISOString();
const sha256 = (value: unknown) => bytesDigest(new TextEncoder().encode(canonical(value)));
const FINISHED = ["completed", "failed", "canceled"];

/** One result this person approved, or still has to decide on. */
type Decision = { kind: "cash_run" | "evidence" | "report" | "report_copy" | "funding_package"; id: string; projectId: string };

/** What one person can reach now, and what rests on them. It names records by id only. */
function accessOf(state: MemoryStore, organizationId: string, userId: string, now: Date) {
  const own = <T extends { organizationId: string | null }>(rows: readonly T[]) => rows.filter(row => row.organizationId === organizationId);
  const member = own(state.memberships).find(row => row.userId === userId && !row.removedAt);
  const active = !!member && state.users.some(row => row.id === userId && !row.disabledAt);
  const open = new Set(own(state.domainProjects).filter(row => !row.archivedAt).map(row => row.id));
  const projects = active ? own(state.projectGrants).filter(row => row.userId === userId && open.has(row.projectId) && !row.revokedAt && (!row.expiresAt || row.expiresAt > now))
    .map(row => ({ projectId: row.projectId, permissions: [...row.permissions].sort(), expiresAt: iso(row.expiresAt), manages: ["owner", "admin"].includes(member.role) })) : [];
  const granted = new Set(projects.map(row => row.projectId)), histories = new Map<string, ReportRecordRow[]>();
  for (const row of own(state.reportRecords)) histories.set(row.reportId, [...histories.get(row.reportId) ?? [], row]);

  const reportCopies: { copyId: string; reportId: string; projectId: string }[] = [];
  // An approval counts only while its author can still review, so it ends with the access (`cash-reviews.ts`).
  const reviewable = new Set(projects.filter(row => REVIEW_ROLES.includes(member!.role) && REVIEW.every(permission => row.permissions.includes(permission))).map(row => row.projectId));
  const approvals: Decision[] = [], waiting: Decision[] = [];
  const assigned = (kind: Decision["kind"], id: string, projectId: string, decision: string | undefined) => {
    if (!reviewable.has(projectId)) return;
    if (!decision) waiting.push({ kind, id, projectId }); else if (decision.startsWith("approve")) approvals.push({ kind, id, projectId });
  };
  for (const row of own(state.cashReviews)) if (row.reviewerIds.includes(userId)) assigned("cash_run", row.runId, row.projectId, state.cashReviewDecisions.find(d => d.reviewId === row.id && d.actorId === userId)?.decision);
  for (const row of own(state.evidenceReviews)) if (row.reviewerIds.includes(userId)) assigned("evidence", row.id, row.projectId, state.evidenceReviewDecisions.find(d => d.reviewId === row.id && d.actorId === userId)?.decision);
  const applications = new Map<string, FundingRecordRow[]>();
  for (const row of own(state.fundingRecords)) applications.set(row.applicationId, [...applications.get(row.applicationId) ?? [], row]);
  for (const [applicationId, history] of applications) {
    const rows = [...history].sort((x, y) => x.sequence - y.sequence), pack = rows.filter(row => row.kind === "package").at(-1);
    const decision = rows.filter(row => row.kind === "review" && row.actorId === userId && row.sequence > (pack?.sequence ?? 0)).at(-1)?.decision;
    if (decision && !rows.some(row => row.kind === "withdrawal")) assigned("funding_package", applicationId, rows[0]!.projectId, decision);
  }
  const schedules: { scheduleId: string; projectId: string; as: string[] }[] = [];
  for (const [reportId, history] of histories) {
    const rows = [...history].sort((a, b) => a.sequence - b.sequence), { projectId } = rows[0]!;
    for (const copy of rows.filter(row => row.kind === "copy")) {
      const policy = (copy.record as { policy?: { recipientId: string; expiresAt: string } } | null)?.policy, about = rows.filter(row => row.copyId === copy.copyId);
      if (!policy || Date.parse(policy.expiresAt) <= now.getTime() || about.some(row => row.kind === "revocation")) continue;
      const decisions = about.filter(row => row.kind === "copy_review"), mine = decisions.filter(row => row.actorId === userId).at(-1)?.outcome;
      if (active && policy.recipientId === userId && decisions.some(row => row.outcome === "approve")) reportCopies.push({ copyId: copy.copyId!, reportId, projectId });
      if (mine) assigned("report_copy", copy.copyId!, projectId, mine);
    }
    const terms = (rows.filter(row => row.kind === "schedule").at(-1)?.record as { terms?: { paused: boolean; reviewerIds: string[]; recipients: { recipientId: string }[] } } | null | undefined)?.terms;
    // A named reader needs only the membership. A reviewer needs the project too.
    const as = terms && !terms.paused ? [...active && terms.recipients.some(row => row.recipientId === userId) ? ["recipient"] : [], ...reviewable.has(projectId) && terms.reviewerIds.includes(userId) ? ["reviewer"] : []] : [];
    if (as.length) schedules.push({ scheduleId: reportId, projectId, as });
    const issue = rows.filter(row => row.kind === "issue").at(-1);
    if (issue && (issue.record as { reviewerIds?: string[] } | null)?.reviewerIds?.includes(userId) && !rows.some(row => row.kind === "withdrawal")) {
      const last = rows.filter(row => row.kind === "review" && row.actorId === userId && row.subjectDigest === issue.subjectDigest)
        .map(row => (row.record as { event?: { kind: string; decision?: string } } | null)?.event).filter(event => event?.kind === "decide" || event?.kind === "retract").at(-1);
      assigned("report", reportId, projectId, last?.decision);
    }
  }
  const jobs = own(state.durableJobs).filter(row => granted.has(row.projectId) && !FINISHED.includes((row.body as { stage: string }).stage)).map(row => ({ jobId: row.id, projectId: row.projectId }));
  const sending = sendingRights(state, organizationId, userId, now).map(row => ({ projectId: row.projectId, providerId: row.providerId }));
  return { role: member?.role ?? null, projects, reportCopies, schedules, approvals, waiting, jobs, sending };
}
type Access = ReturnType<typeof accessOf>;

/** What one of the caller's open decisions is about, by id, so that a page can open exactly that record. */
function openWorkOf(state: MemoryStore, { organizationId, userId }: Principal, now: Date) {
  const { waiting } = accessOf(state, organizationId, userId, now);
  return waiting.map(row => {
    const evidence = row.kind === "evidence" ? state.evidenceReviews.find(item => item.organizationId === organizationId && item.id === row.id) : undefined;
    const report = row.kind === "report" ? row.id : row.kind === "report_copy" ? state.reportRecords.find(item => item.organizationId === organizationId && item.copyId === row.id)?.reportId : undefined;
    return { ...row, ...(evidence && { subject: { kind: evidence.subjectKind, id: evidence.subjectId, scope: evidence.scope } }), ...(report && { reportId: report }) };
  });
}

/** Who may prepare a record in a project: the routes for files, reports and applications ask for the same roles and permissions. */
const AUTHORS = ["owner", "admin", "analyst", "developer"];
const PREPARE = { file: ["datasets:read", "datasets:write"], report: ["runs:read", "evidence:read", "models:read", "evidence:write"], application: ["runs:read", "evidence:read", "evidence:write"] };
type Unfinished = { kind: "file" | "report" | "application"; id: string; projectId: string; reason: "not_sent" | "not_checked" | "to_correct" | "sent_back" | "not_submitted" };

/** What the caller started and nobody has to answer first: it stays until they finish it or take it back. By id only, and only while they may still work on it. */
function unfinishedWorkOf(state: MemoryStore, { organizationId, userId }: Principal, now: Date): Unfinished[] {
  const { role, projects } = accessOf(state, organizationId, userId, now), found: Unfinished[] = [];
  if (!role || !AUTHORS.includes(role)) return found;
  const may = (kind: Unfinished["kind"], projectId: string) => projects.some(row => row.projectId === projectId && PREPARE[kind].every(permission => (row.permissions as string[]).includes(permission)));
  /** Each history in order. One whose content was deleted is finished. */
  const each = <T extends { organizationId: string; projectId: string; sequence: number; record: unknown }>(kind: Unfinished["kind"], rows: readonly T[], idOf: (row: T) => string, reasonOf: (history: T[]) => Unfinished["reason"] | null) => {
    const histories = new Map<string, T[]>();
    for (const row of rows) if (row.organizationId === organizationId) histories.set(`${row.projectId} ${idOf(row)}`, [...histories.get(`${row.projectId} ${idOf(row)}`) ?? [], row]);
    for (const history of histories.values()) {
      const sorted = history.sort((a, b) => a.sequence - b.sequence), { projectId } = sorted[0]!;
      const reason = may(kind, projectId) && sorted.every(row => row.record !== null) ? reasonOf(sorted) : null;
      if (reason) found.push({ kind, id: idOf(sorted[0]!), projectId, reason });
    }
  };
  /** A correction that was not taken back or left to run out answers the file it names. */
  const files = state.datasetUploadRecords.filter(row => row.organizationId === organizationId), gone = new Set(files.filter(row => ["withdrawn", "expired"].includes(row.kind)).map(row => row.uploadId));
  const corrected = new Set(files.filter(row => row.kind === "grant" && !gone.has(row.uploadId)).map(row => (row.record as { corrects?: { uploadId: string } | null } | null)?.corrects?.uploadId));
  each("file", state.datasetUploadRecords, row => row.uploadId, rows => {
    const [grant] = rows;
    if (grant!.kind !== "grant" || grant!.actorId !== userId || gone.has(grant!.uploadId)) return null;
    const last = rows.at(-1)!;
    if (last.kind === "checked" || last.kind === "reviewed") return corrected.has(last.uploadId) ? null : last.outcome === "refused" ? "to_correct" : last.outcome === "rejected" ? "sent_back" : null;
    if (rows.some(row => row.kind === "completed")) return "not_checked";
    // Its time ran out: it can only be deleted, and the page of files offers that.
    return Date.parse((grant!.record as { expiresAt: string }).expiresAt) > now.getTime() ? "not_sent" : null;
  });
  each("report", state.reportRecords, row => row.reportId, rows => {
    const issue = rows.filter(row => row.kind === "issue").at(-1);
    if (issue?.actorId !== userId || rows.some(row => row.kind === "withdrawal")) return null;
    const latest = new Map<string, string | undefined>();
    for (const row of rows) if (row.kind === "review" && row.subjectDigest === issue.subjectDigest) {
      const event = (row.record as { event?: { kind: string; decision?: string } }).event;
      if (event?.kind === "decide" || event?.kind === "retract") latest.set(row.actorId, event.decision);
    }
    return [...latest.values()].some(decision => decision === "request_changes" || decision === "reject") ? "sent_back" : null;
  });
  each("application", state.fundingRecords, row => row.applicationId, rows => {
    const pack = rows.filter(row => row.kind === "package").at(-1);
    if (pack?.actorId !== userId || rows.some(row => row.kind === "withdrawal" || row.kind === "submission")) return null;
    return rows.some(row => row.kind === "review" && row.packageDigest === pack.packageDigest && row.sequence > pack.sequence && row.decision === "reject") ? "sent_back" : "not_submitted";
  });
  return found;
}

/** What `before` has and `after` does not. An entry that only shrank counts as changed. */
function ended(before: Access, after: Access) {
  const order = (row: object) => `${"kind" in row ? row.kind : ""} ${canonical(row)}`;
  const less = <T extends object>(from: T[], to: T[]) => { const kept = new Set(to.map(row => canonical(row))); return from.filter(row => !kept.has(canonical(row))).sort((a, b) => order(a) < order(b) ? -1 : 1); };
  return { projects: less(before.projects, after.projects), reportCopies: less(before.reportCopies, after.reportCopies),
    schedules: less(before.schedules, after.schedules), approvals: less(before.approvals, after.approvals), waiting: less(before.waiting, after.waiting), jobs: less(before.jobs, after.jobs), sending: less(before.sending, after.sending) };
}

function apply(state: MemoryStore, principal: Principal, change: Change, now: Date): AccessRefusal | { projectsWithoutAdministrator: string[]; sessionsEnded: number } {
  const { organizationId } = principal, member = state.memberships.find(row => row.organizationId === organizationId && row.userId === change.userId);
  if (!member) return { error: "not_found", status: 404 };
  if (change.kind === "grant_revocation") {
    const result = revokeProjectGrant(state, principal, change.projectId, change.userId, now);
    return "error" in result ? result : { projectsWithoutAdministrator: [], sessionsEnded: 0 };
  }
  if (change.kind === "removal") {
    const result = removeMember(state, principal, member, now);
    return "error" in result ? result : { projectsWithoutAdministrator: result.projectsWithoutAdministrator, sessionsEnded: result.sessionsRevoked };
  }
  if (member.role === change.role) return { error: "nothing_to_change", status: 409 };
  const result = changeRole(state, principal, member, change.role, now);
  return "error" in result ? result : { projectsWithoutAdministrator: result.projectsWithoutAdministrator, sessionsEnded: 0 };
}

/** Makes the change on `state` and describes it. For a trial, `state` is a copy. */
async function carryOut(state: MemoryStore, principal: Principal, change: Change, now: Date) {
  const before = accessOf(state, principal.organizationId, change.userId, now), result = apply(state, principal, change, now);
  if ("error" in result) return result;
  const after = accessOf(state, principal.organizationId, change.userId, now);
  const plan = { schema: "gefi.access-change/v1", change, role: { before: before.role, after: after.role },
    ends: ended(before, after), projectsWithoutAdministrator: [...result.projectsWithoutAdministrator].sort() };
  // The number of open sessions stays out of the plan: a new sign-in is no reason to confirm again.
  return { plan, planSha256: await sha256(plan), sessionsEnded: result.sessionsEnded };
}
const copyOf = (state: MemoryStore): MemoryStore => ({ ...state, memberships: structuredClone(state.memberships), projectGrants: structuredClone(state.projectGrants), datasetProviderGrants: structuredClone(state.datasetProviderGrants),
  browserSessions: structuredClone(state.browserSessions), auditEvents: [...state.auditEvents] });

const view = (row: AccessChangeReceiptRow) => ({ receiptId: row.id, plan: row.plan, planSha256: row.planSha256, sessionsEnded: row.sessionsEnded, by: row.actorId, at: iso(row.createdAt) });

export function registerAccessChangeRoutes(app: Hono<AppEnv>) {
  app.post("/v1/access-changes/trials", async c => {
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    const body = Change.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const trial = await carryOut(copyOf(c.get("store")), principal, body.data, new Date());
    if ("error" in trial) return c.json({ error: trial.error }, trial.status);
    c.header("Cache-Control", "private, no-store");
    return c.json(trial);
  });

  app.post("/v1/access-changes", async c => {
    const state = c.get("store"), principal = c.get("principal"), key = IdempotencyKey.safeParse(c.req.header("Idempotency-Key")), now = new Date();
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    if (!key.success) return c.json({ error: "invalid_idempotency_key" }, 400);
    const body = Confirmed.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { organizationId, userId } = principal, inputHash = await sha256(body.data);
    c.header("Cache-Control", "private, no-store");
    const prior = state.accessChangeReceipts.find(row => row.organizationId === organizationId && row.actorId === userId && row.idempotencyKey === key.data);
    if (prior) return prior.inputHash === inputHash ? c.json(view(prior)) : c.json({ error: "idempotency_conflict" }, 409);
    const done = await carryOut(state, principal, body.data.change, now);
    if ("error" in done) return c.json({ error: done.error }, done.status);
    // A refusal rolls the whole request back, so nothing has changed yet.
    if (done.planSha256 !== body.data.planSha256) return c.json({ error: "access_changed_since_trial" }, 409);
    const receipt: AccessChangeReceiptRow = { id: randomUUID(), organizationId, userId: body.data.change.userId, kind: body.data.change.kind, actorId: userId, plan: done.plan,
      planSha256: done.planSha256, sessionsEnded: done.sessionsEnded, idempotencyKey: key.data, inputHash, createdAt: now };
    state.accessChangeReceipts.push(receipt);
    appendAuditEvent(state, { organizationId, actorId: userId, kind: "access_change.recorded", subjectType: "member", subjectId: receipt.userId,
      payload: { receiptId: receipt.id, change: receipt.kind, planSha256: receipt.planSha256 }, createdAt: now });
    return c.json(view(receipt), 201);
  });

  // #1529: the decisions that wait for the caller, by the rules the trial above uses. It takes no user ID, so nobody can ask about somebody else.
  app.get("/v1/open-work", c => {
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    c.header("Cache-Control", "private, no-store");
    const now = new Date();
    return c.json({ decisions: openWorkOf(c.get("store"), principal, now), unfinished: unfinishedWorkOf(c.get("store"), principal, now) });
  });

  app.get("/v1/access-changes", c => {
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    c.header("Cache-Control", "private, no-store");
    return c.json({ items: c.get("store").accessChangeReceipts.filter(row => row.organizationId === principal.organizationId).map(view) });
  });
}
