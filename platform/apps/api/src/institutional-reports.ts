// Stored institutional reports (#1551-#1553, #1556): board, investment committee and risk reports built only from one
// approved cash run, decided by several people, disclosed to one recipient at a time and corrected under review.
// Every figure is recomputed from the stored result bytes on each use. Nothing here is emailed, published or paid.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { CashReviewDecisionRow, CashReviewRow, CashRunRow, MemoryStore, ReportRecordRow } from "@gefi/db";
import { bytesDigest, canonical, digest, Digest, Id, Timestamp, type Admission } from "@gefi/schemas/domain/common";
import { approvalBlockers, emptyHandoffs, HandoffEvent, inbox, recordHandoff, type HandoffLog, type InboxItem, type Visibility } from "@gefi/schemas/domain/project-handoffs";
import { downstreamUse, openReview, recordReview, ReviewEvent, type ReviewRecord } from "@gefi/schemas/domain/review-decisions";
import { buildProjection, DisclosurePolicy, prepareCopy, renderPackage, type Figure, type Projection, type ReportDefinition, type ReportPackage } from "@gefi/schemas/domain/reviewed-reports";
import { CashFlowArtifactV1 } from "@gefi/schemas/financial-cash-v1";
import { z } from "zod";
import { reportScheduleMethods } from "./report-schedules.js";
import { AccessError, type Principal } from "./authorization.js";

export const REPORT_TEMPLATE = "cash-report-1-0-0";
const MAX_MONTHS = 24;
const text = z.string().trim().min(1).max(2000);
const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/);
const READ = ["runs:read", "evidence:read", "models:read"] as const;
const WRITE = [...READ, "evidence:write"] as const;
const AUTHORS = ["owner", "admin", "analyst", "developer"];
const REVIEW = [...READ, "results:review"] as const;

export const ReportRequest = z.strictObject({
  audience: z.enum(["board", "investment_committee", "risk"]), runId: z.uuid(), cashReviewId: z.uuid(),
  /** Two or more people, none of whom prepared the report or the run. */
  reviewerIds: z.array(z.uuid()).min(2).max(5), approvalsRequired: z.number().int().min(2).max(5), dissent: z.enum(["blocks", "recorded"]),
}).refine(r => new Set(r.reviewerIds).size === r.reviewerIds.length && r.approvalsRequired <= r.reviewerIds.length, "the panel cannot reach its own approval count");
export const ReportRevision = z.strictObject({ report: ReportRequest, reason: text });
const Condition = z.strictObject({ id: Id, statement: z.string().min(1).max(500), dueAt: Timestamp, amount: z.strictObject({ currency: z.string(), minor: z.string() }) });
export const ReportDecision = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("decide"), subjectDigest: Digest, decision: z.enum(["approve", "approve_with_conditions", "request_changes", "reject"]), rationale: text, conditions: z.array(Condition).max(16) }),
  z.strictObject({ kind: z.literal("retract"), rationale: text }),
  z.strictObject({ kind: z.literal("evidence_for_condition"), rationale: text, conditionId: Id, occurredAt: Timestamp, amount: Condition.shape.amount, evidenceDigest: Digest }),
]);
export const CopyRequest = z.strictObject({ recipientId: z.uuid(), purpose: Id, expiresAt: Timestamp, allowedFigureIds: z.array(Id).min(1).max(200), minimumContributors: z.number().int().min(2).max(1000) });
export const CopyDecision = z.strictObject({ copyDigest: Digest, decision: z.enum(["approve", "reject"]), rationale: text });
/** A question about the current version (#1558). `role` is who has to answer; `target` names one figure of the report. */
export const ReportQuestion = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("open"), figureId: Id.nullable(), question: text, material: z.boolean(), assigneeId: z.uuid(), role: z.enum(["reviewer", "preparer"]), dueAt: Timestamp }),
  z.strictObject({ kind: z.literal("comment"), threadId: Id, revision: z.number().int().positive(), body: text, mentions: z.array(z.uuid()).max(20) }),
  z.strictObject({ kind: z.literal("edit"), threadId: Id, revision: z.number().int().positive(), question: text }),
  z.strictObject({ kind: z.literal("reassign"), threadId: Id, revision: z.number().int().positive(), assigneeId: z.uuid(), reason: text }),
  z.strictObject({ kind: z.literal("resolve"), threadId: Id, revision: z.number().int().positive(), rationale: text, evidenceSha256: Digest }),
  z.strictObject({ kind: z.literal("carry_forward"), threadId: Id, revision: z.number().int().positive() }),
]);
const Reason = z.strictObject({ reason: text });
export const RunHold = z.strictObject({ cause: z.enum(["source_error", "arithmetic_defect"]), materiality: z.enum(["material", "not_material", "undetermined"]), reason: text });

type Files = { path: string; text: string }[];
type Change = { figureId: string; label: string; currency: string; originalMinor: string | null; revisedMinor: string | null };
type IssueRecord = z.infer<typeof ReportRequest> & {
  revision: number; corrects: string | null; reason: string | null; changes: Change[]; figures: Figure[]; definition: ReportDefinition; projection: Projection;
  sourceDigest: string; assumptionsDigest: string; evidenceDigest: string; manifestDigest: string; preparerIds: string[]; files: Files;
};
type CopyRecord = { policy: z.infer<typeof DisclosurePolicy>; projection: Projection; files: Files };
type Stored<T> = { row: ReportRecordRow; record: T };
type AccessFor = (projectId?: string) => Admission;
type Tx = { state: MemoryStore; actor: Principal; access: Admission; now: Date };

/** What the cash service answers about one reviewed run, independent of who is asking. */
export type ReportSourceResult =
  | { ok: true; row: CashRunRow; review: CashReviewRow; decisions: CashReviewDecisionRow[]; content: string; sha256: string; inputDigest: string; limitations: string[];
      /** The latest date of the datasets behind the run, or the calculation time when it used none. */
      dataAsOf: string;
      /** Whether every dataset behind the run may be passed on. Permission to calculate does not include it (#1537). */
      shareable: boolean }
  | { ok: false; reason: string };
export type ReportCore = {
  tenant: string;
  tx<T>(principal: Principal, work: (state: MemoryStore, actor: Principal, accessFor: AccessFor) => Promise<T>): Promise<T>;
  canReview(state: MemoryStore, userId: string, scope: { projectId: string }): boolean;
  /** Whether a member with one of these roles holds every permission in the project now. */
  holds(state: MemoryStore, userId: string, projectId: string, permissions: readonly string[], roles: readonly string[]): boolean;
  source(state: MemoryStore, projectId: string, runId: string, reviewId: string): Promise<ReportSourceResult>;
  /** Whether the run's figures may still be shown to anyone, whatever its approval says. */
  permitted(state: MemoryStore, projectId: string, runId: string): Promise<boolean>;
};

const negative = (minor: string) => (-BigInt(minor)).toString();
const add = (values: readonly string[]) => values.reduce((total, value) => total + BigInt(value), 0n).toString();

/** The report's figures. Every amount is a stored value or an exact sum of stored values, so a recipient copy can tell
 * which withheld amounts the shown ones would give away. */
export function cashReportFigures(content: string, runDigest: string, assumptionsDigest: string, limitations: readonly string[]): { figures: Figure[]; sections: Record<z.infer<typeof ReportRequest>["audience"], ReportDefinition["sections"]>; artifact: CashFlowArtifactV1 } {
  const artifact = CashFlowArtifactV1.parse(JSON.parse(content)), { input, result } = artifact, { periods } = result;
  if (periods.length > MAX_MONTHS) throw new Error("report_horizon_too_long");
  const base = { runDigest, assumptionsDigest, currency: result.currency, omission: null, contributors: null };
  const leaf = (id: string, label: string, sourceField: string, minor: string): Figure => ({ ...base, id, label, sourceField, formula: "stored value", minor, components: [], caveats: [] });
  const nn = (index: number) => String(index + 1).padStart(2, "0"), month = (index: number) => periods[index]!.startDate.slice(0, 7);
  const opening = leaf("opening", "Opening cash", "periods-0-openingMinor", periods[0]!.openingMinor);
  const inflows = periods.map((p, i) => leaf(`inflows-${nn(i)}`, `Receipts, ${month(i)}`, `periods-${i}-inflowsMinor`, p.inflowsMinor));
  const outflows = periods.map((p, i) => leaf(`outflows-${nn(i)}`, `Payments, ${month(i)}`, `periods-${i}-outflowsMinor`, negative(p.outflowsMinor)));
  const total = (id: string, label: string, sourceField: string, parts: Figure[], minor: string, caveats: string[] = []): Figure =>
    ({ ...base, id, label, sourceField, formula: `sum of ${parts.length} stored values`, minor, components: parts.map(p => p.id), caveats });
  const through = (index: number) => [opening, ...inflows.slice(0, index + 1), ...outflows.slice(0, index + 1)];
  const last = periods.length - 1;
  // The last month's balance is the closing cash below, so it is not listed twice.
  const closings = periods.slice(0, last).map((p, i) => total(`closing-${nn(i)}`, `Cash at the end of ${month(i)}`, `periods-${i}-closingMinor`, through(i), p.closingMinor));
  const low = periods.reduce((best, p, i) => BigInt(p.closingMinor) < BigInt(periods[best]!.closingMinor) ? i : best, 0);
  const closing = total("closing", "Closing cash", `periods-${last}-closingMinor`, through(last), periods[last]!.closingMinor, [...limitations]);
  const lowest = total("lowest", "Lowest month-end cash", `periods-${low}-closingMinor`, through(low), periods[low]!.closingMinor, [`Reached at the end of ${month(low)}. Cash inside a month can be lower.`]);
  const threshold = leaf("threshold", "Less: cash threshold", "input-thresholdMinor", negative(input.thresholdMinor));
  const crossing = result.thresholdCrossing.status === "observed" ? `Cash first falls below the threshold on ${result.thresholdCrossing.date}.` : "Cash does not fall below the threshold in this period.";
  const headroom = total("headroom", "Headroom over the threshold", `periods-${low}-closingMinor`, [...through(low), threshold], add([periods[low]!.closingMinor, threshold.minor!]), [crossing]);
  const receipts = total("receipts", "Total receipts", "periods-inflowsMinor", inflows, add(inflows.map(f => f.minor!)));
  const payments = total("payments", "Total payments", "periods-outflowsMinor", outflows, add(outflows.map(f => f.minor!)));
  const position = { id: "position", title: "Cash position", figureIds: ["opening", "receipts", "payments", "closing"], showTotal: false };
  const liquidity = { id: "liquidity", title: "Liquidity", figureIds: ["lowest", "threshold", "headroom"], showTotal: false };
  const monthly = { id: "monthly", title: "Month-end cash", figureIds: [...closings.map(f => f.id), "closing"], showTotal: false };
  return { artifact, figures: [opening, ...inflows, ...outflows, ...closings, closing, lowest, threshold, headroom, receipts, payments],
    sections: { board: [position, liquidity], investment_committee: [position, liquidity, monthly], risk: [liquidity, monthly] } };
}

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const textFiles = (rendered: ReportPackage): Files => rendered.files.map(f => ({ path: f.path, text: new TextDecoder().decode(f.bytes) }));
const amounts = (figures: readonly Figure[]) => canonical(Object.fromEntries(figures.map(f => [f.id, f.minor])));

/** Runs with a recorded error in this project. Reports and funding applications that use them stop until they move to another run. */
export function heldRunDigests(state: MemoryStore, organizationId: string, projectId: string): Set<string> {
  const latest = new Map<string, ReportRecordRow>();
  for (const row of state.reportRecords) {
    if (row.organizationId !== organizationId || row.projectId !== projectId || (row.kind !== "hold" && row.kind !== "release")) continue;
    if ((latest.get(row.reportId)?.sequence ?? 0) < row.sequence) latest.set(row.reportId, row);
  }
  return new Set([...latest.values()].filter(row => row.kind === "hold").map(row => row.subjectDigest!));
}

export function institutionalReportMethods(core: ReportCore) {
  const { tenant } = core;

  /** A person without the permission learns nothing, not even that the report exists. */
  const inProject = <T>(principal: Principal, projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) =>
    core.tx(principal, async (state, actor, accessFor) => {
      const access = accessFor(projectId);
      if (!access.projectIds.includes(projectId) || !needed.every(permission => access.permissions.includes(permission))) throw new AccessError(404, "report_not_found");
      return work({ state, actor, access, now: new Date() });
    });

  const history = (state: MemoryStore, reportId: string) => state.reportRecords.filter(row => row.organizationId === tenant && row.reportId === reportId).sort((a, b) => a.sequence - b.sequence);
  const rowsOf = <T>(rows: readonly ReportRecordRow[], kind: ReportRecordRow["kind"]): Stored<T>[] => rows.filter(row => row.kind === kind).map(row => ({ row, record: row.record as T }));
  const recordDigest = (row: Omit<ReportRecordRow, "id" | "organizationId" | "recordDigest" | "idempotencyKey" | "inputHash">) =>
    digest("report-record-v1", { projectId: row.projectId, reportId: row.reportId, sequence: row.sequence, kind: row.kind, actorId: row.actorId, record: row.record, previousDigest: row.previousDigest,
      subjectDigest: row.subjectDigest, copyId: row.copyId, outcome: row.outcome, createdAt: row.createdAt.toISOString() });

  /** Recompute every digest and link first, so a changed row stops the report instead of being shown. */
  async function verified(state: MemoryStore, projectId: string | null, reportId: string, first: "issue" | "schedule" = "issue") {
    const rows = history(state, reportId);
    if (!rows.length || rows[0]!.kind !== first || (projectId !== null && rows[0]!.projectId !== projectId)) throw new AccessError(404, "report_not_found");
    if (rows.some(row => row.record === null)) throw new Error("report_content_deleted");
    return linked(rows);
  }
  async function linked(rows: ReportRecordRow[]) {
    let previous: string | null = null;
    for (const [index, row] of rows.entries()) {
      // Deleted content cannot be hashed again, but its place in the history still can be checked.
      if (row.sequence !== index + 1 || row.previousDigest !== previous || (row.record !== null && await recordDigest(row) !== row.recordDigest)) throw new Error("report_history_changed");
      previous = row.recordDigest;
    }
    return rows;
  }
  /** The recorded errors of one run, checked the same way: an edited hold must not look like a release. */
  const holdsOf = (state: MemoryStore, runId: string) => linked(history(state, holdHistory(runId)));
  /** Reports whose content was not deleted. One deleted record ends the whole report, and must not end a list of others. */
  const kept = (state: MemoryStore, reportId: string) => history(state, reportId).every(row => row.record !== null);

  type Entry = { kind: ReportRecordRow["kind"]; record: unknown; subjectDigest?: string; copyId?: string; outcome?: string };
  async function append(tx: { state: MemoryStore; actor: Principal; now: Date }, projectId: string, reportId: string, key: string, inputHash: string, entry: Entry) {
    const rows = history(tx.state, reportId), last = rows.at(-1);
    const base = { projectId, reportId, sequence: rows.length + 1, kind: entry.kind, actorId: tx.actor.userId, record: entry.record, previousDigest: last?.recordDigest ?? null,
      subjectDigest: entry.subjectDigest ?? null, copyId: entry.copyId ?? null, outcome: entry.outcome ?? null, createdAt: tx.now };
    tx.state.reportRecords.push({ id: randomUUID(), organizationId: tenant, ...base, recordDigest: await recordDigest(base), idempotencyKey: key, inputHash });
    audit(tx, reportId, `${entry.kind}.recorded`, { projectId, sequence: base.sequence, ...(entry.copyId ? { copyId: entry.copyId } : {}), ...(entry.outcome ? { outcome: entry.outcome } : {}) });
  }
  /** The one place that writes audit events. No amount, label or reason is copied in. */
  const audit = (tx: { state: MemoryStore; actor: Principal; now: Date }, reportId: string, kind: string, payload: Record<string, unknown>) =>
    appendAuditEvent(tx.state, { organizationId: tenant, actorId: tx.actor.userId, kind: `report.${kind}`, subjectType: "institutional_report", subjectId: reportId, payload, createdAt: tx.now });

  const priorWrite = (state: MemoryStore, actor: Principal, key: string, inputHash: string) => {
    const prior = state.reportRecords.find(row => row.organizationId === tenant && row.actorId === actor.userId && row.idempotencyKey === key);
    if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
    return prior;
  };
  /** One keyed change to an existing report. The same key and input returns the current view and writes nothing. */
  function change(principal: Principal, projectId: string, reportId: string, key: string, needed: readonly string[], input: unknown, work: (tx: Tx, rows: ReportRecordRow[], save: (entry: Entry) => Promise<void>) => Promise<void>) {
    if (!Key.safeParse(key).success) throw new Error("idempotency_key_required");
    return inProject(principal, projectId, needed, async tx => {
      const inputHash = await digest("report-request-v1", { projectId, reportId, input });
      const rows = await verified(tx.state, projectId, reportId);
      if (!priorWrite(tx.state, tx.actor, key, inputHash)) await work(tx, rows, entry => append(tx, projectId, reportId, key, inputHash, entry));
      return view(tx, projectId, reportId);
    });
  }

  /** Build one revision from the approved run. The caller chooses the audience and panel, never a figure. */
  async function compose(tx: Tx, projectId: string, reportId: string, request: z.infer<typeof ReportRequest>, earlier: Stored<IssueRecord>[], reason: string | null) {
    const source = await core.source(tx.state, projectId, request.runId, request.cashReviewId);
    if (!source.ok) throw new Error(`report_${source.reason}`);
    if (heldRunDigests(tx.state, tenant, projectId).has(source.sha256)) throw new Error("report_source_held");
    const preparerIds = [...new Set([...earlier.map(e => e.row.actorId), tx.actor.userId])];
    if (request.reviewerIds.some(id => preparerIds.includes(id) || id === source.row.createdBy || !core.canReview(tx.state, id, { projectId }))) throw new AccessError(403, "independent_current_reviewers_required");
    const { figures, sections, artifact } = cashReportFigures(source.content, source.sha256, source.inputDigest, source.limitations);
    const definition: ReportDefinition = { id: reportId, institutionId: tenant, entityId: projectId, audience: request.audience, templateRevision: REPORT_TEMPLATE,
      periodFrom: artifact.result.startDate, periodTo: dayBefore(artifact.result.endExclusive), cutoff: source.dataAsOf, currency: artifact.result.currency, minorDigits: artifact.result.minorDigits, sections: sections[request.audience] };
    const projection = buildProjection(definition, figures, [await cashReview(source, projectId)], tx.now.toISOString());
    if (projection.label !== "REVIEWED") throw new Error("report_source_not_approved");
    const rendered = await renderPackage(projection), previous = earlier.at(-1);
    // The same figures may go to a new panel, for example when a reviewer has left.
    const panelOf = (r: z.infer<typeof ReportRequest>) => canonical([[...r.reviewerIds].sort(), r.approvalsRequired, r.dissent, r.cashReviewId]);
    if (previous && previous.record.manifestDigest === rendered.manifestDigest && panelOf(previous.record) === panelOf(request)) throw new Error("report_unchanged");
    const before = new Map(previous?.record.figures.map(f => [f.id, f.minor])), after = new Map(figures.map(f => [f.id, f.minor]));
    const changes = previous ? [...new Set([...before.keys(), ...after.keys()])].filter(id => before.get(id) !== after.get(id))
      .map((figureId): Change => ({ figureId, label: (figures.find(f => f.id === figureId) ?? previous.record.figures.find(f => f.id === figureId))!.label, currency: definition.currency, originalMinor: before.get(figureId) ?? null, revisedMinor: after.get(figureId) ?? null })) : [];
    const record: IssueRecord = { ...request, revision: earlier.length + 1, corrects: previous?.row.subjectDigest ?? null, reason, changes, figures, definition, projection,
      sourceDigest: source.sha256, assumptionsDigest: source.inputDigest, evidenceDigest: source.review.bindingDigest, manifestDigest: rendered.manifestDigest, preparerIds, files: textFiles(rendered) };
    return { record, subjectDigest: (await panel(record, projectId, tx.now)).subjectDigest };
  }

  /** The stored cash review, in the shared review format. `source` already found every assigned reviewer's approval current. */
  async function cashReview(source: Extract<ReportSourceResult, { ok: true }>, projectId: string): Promise<ReviewRecord> {
    const { review } = source, from = review.createdAt.toISOString();
    let record = await openReview({ administrators: [], policy: { revision: "cash-review", approvalsRequired: review.reviewerIds.length, dissent: "blocks" },
      subject: { runDigest: source.sha256, assumptionsDigest: source.inputDigest, evidenceDigest: review.bindingDigest, attachments: [], requiredAttachments: [], scope: projectId, preparerIds: [source.row.createdBy], revision: 1 },
      reviewers: review.reviewerIds.map(id => ({ grantId: id, reviewerId: id, scope: projectId, from, until: "9999-12-31T00:00:00.000Z", conflict: null })) });
    for (const d of source.decisions) record = recordReview(record, { kind: "decide", id: d.id, at: d.createdAt.toISOString(), actorId: d.actorId, grantId: d.actorId, subjectDigest: record.subjectDigest, decision: d.decision, rationaleRef: d.id, conditions: [] }).record;
    return record;
  }
  const panel = (issue: IssueRecord, projectId: string, at: Date) => openReview({ administrators: [], policy: { revision: "panel-1", approvalsRequired: issue.approvalsRequired, dissent: issue.dissent },
    subject: { runDigest: issue.manifestDigest, assumptionsDigest: issue.assumptionsDigest, evidenceDigest: issue.evidenceDigest, attachments: [], requiredAttachments: [], scope: projectId, preparerIds: issue.preparerIds, revision: issue.revision },
    reviewers: issue.reviewerIds.map(id => ({ grantId: id, reviewerId: id, scope: projectId, from: at.toISOString(), until: "9999-12-31T00:00:00.000Z", conflict: null })) });

  type DecisionRecord = { event: ReviewEvent; rationale: string };
  /** The panel's record. An approval counts only while that person may still review here; the dissent they
   * left standing stays, and one they took back or replaced does not return. */
  async function panelReview(state: MemoryStore, issue: Stored<IssueRecord>, rows: readonly ReportRecordRow[], everything = false) {
    let record = await panel(issue.record, issue.row.projectId, issue.row.createdAt);
    const own = rowsOf<DecisionRecord>(rows, "review").filter(({ row }) => row.subjectDigest === issue.row.subjectDigest);
    const last = new Map(own.filter(({ record: { event } }) => event.kind !== "evidence_for_condition").map(({ row, record: { event } }) => [row.actorId, event]));
    const dissents = (event: ReviewEvent | undefined) => event?.kind === "decide" && event.decision !== "approve" && event.decision !== "approve_with_conditions";
    for (const { row, record: { event } } of own) {
      if (!everything && !core.canReview(state, row.actorId, issue.row) && !(dissents(event) && dissents(last.get(row.actorId)))) continue;
      record = recordReview(record, event).record;
    }
    return record;
  }

  /** Who may answer in this project now: people who can review results, and people who can prepare reports. */
  const visibilityIn = (state: MemoryStore, projectId: string): Visibility => state.memberships.filter(m => m.organizationId === tenant).map(m => ({ subjectId: m.userId, projectId,
    roles: [...(core.canReview(state, m.userId, { projectId }) ? ["reviewer"] : []), ...(core.holds(state, m.userId, projectId, WRITE, AUTHORS) ? ["preparer"] : [])] })).filter(v => v.roles.length);
  /** The stored questions. Each was checked against the access of its own time, so replaying them needs none. */
  function questionsOf(rows: readonly ReportRecordRow[]): HandoffLog {
    let log = emptyHandoffs;
    const events = rowsOf<HandoffEvent>(rows, "question").map(e => e.record), people = [...new Set(events.flatMap(e => [e.actorId, ...("assigneeId" in e ? [e.assigneeId] : []), ...(e.kind === "comment" ? e.mentions : [])]))];
    const everyone: Visibility = rows.length ? people.map(subjectId => ({ subjectId, projectId: rows[0]!.projectId, roles: ["reviewer", "preparer"] })) : [];
    for (const event of events) { const next = recordHandoff(log, event, everyone); if (next.result !== "recorded") throw new Error("report_history_changed"); log = next.log; }
    return log;
  }
  const artifactOf = (issue: Stored<IssueRecord>) => ({ projectId: issue.row.projectId, artifactId: issue.row.reportId, revision: issue.record.revision, sha256: issue.row.subjectDigest! });

  /** Whether the latest revision may be used now, and why not. Rights, review, holds and figures are all checked again. */
  async function evaluate(tx: { state: MemoryStore; now: Date }, rows: readonly ReportRecordRow[]) {
    const issues = rowsOf<IssueRecord>(rows, "issue"), issue = issues.at(-1)!, { row, record } = issue;
    const review = await panelReview(tx.state, issue, rows), use = downstreamUse(review, review.subjectDigest, tx.now.toISOString());
    const source = await core.source(tx.state, row.projectId, record.runId, record.cashReviewId), blocked: string[] = [];
    // `source` stops at the first problem. An approval that lapsed as well must not hide that the right to the data ended.
    const permitted = await core.permitted(tx.state, row.projectId, record.runId);
    if (!permitted) blocked.push("source_rights_lapsed");
    if (!source.ok) { if (!blocked.includes(source.reason)) blocked.push(source.reason); }
    else if (source.sha256 !== record.sourceDigest || source.inputDigest !== record.assumptionsDigest ||
      amounts(cashReportFigures(source.content, source.sha256, source.inputDigest, source.limitations).figures) !== amounts(record.figures)) blocked.push("source_changed");
    for (const id of new Set([holdHistory(record.runId), ...tx.state.reportRecords.filter(r => r.organizationId === tenant && r.projectId === row.projectId && r.kind === "hold" && r.subjectDigest === record.sourceDigest).map(r => r.reportId)])) await linked(history(tx.state, id));
    if (heldRunDigests(tx.state, tenant, row.projectId).has(record.sourceDigest)) blocked.push("source_held");
    const withdrawn = rowsOf<z.infer<typeof Reason>>(rows, "withdrawal").at(-1);
    if (withdrawn) blocked.push("report_withdrawn");
    if (!use.allowed) blocked.push(`report_${use.status}`);
    const questions = questionsOf(rows), blockers = approvalBlockers(questions, artifactOf(issue), visibilityIn(tx.state, row.projectId));
    if (blockers.length) blocked.push("report_question_open");
    return { issues, issue, use, blocked: blocked.sort(), questions, blockers, withdrawn, permitted, shareable: source.ok && source.shareable };
  }
  type Evaluation = Awaited<ReturnType<typeof evaluate>>;
  /** What the report was about stays readable. Each amount gives way to the reason it is missing. */
  const withoutAmounts = (projection: Projection) => ({ ...projection, sections: projection.sections.map(section => ({ ...section, rows: section.rows.map(shown => ({ ...shown, minor: null, omission: "The permission to use this data has ended" })) })) });

  function copyState(tx: { state: MemoryStore; now: Date }, now: Evaluation, rows: readonly ReportRecordRow[], copy: Stored<CopyRecord>): string {
    const own = rows.filter(row => row.copyId === copy.row.copyId), { policy } = copy.record;
    if (own.some(row => row.kind === "revocation")) return "revoked";
    if (copy.row.sequence < now.issue.row.sequence) return "superseded";
    if (now.blocked.length) return "report_unavailable";
    if (!now.shareable) return "redistribution_not_permitted";
    const latest = new Map(own.filter(row => row.kind === "copy_review").map(row => [row.actorId, row]));
    if ([...latest.values()].some(row => row.outcome === "reject")) return "copy_rejected";
    if (![...latest.values()].some(row => row.outcome === "approve" && core.canReview(tx.state, row.actorId, copy.row))) return "awaiting_copy_approval";
    if (tx.now.getTime() >= Date.parse(policy.expiresAt)) return "expired";
    return memberOf(tx.state, policy.recipientId) ? "available" : "recipient_not_a_member";
  }
  /** An opened copy cannot be taken back, so its reader has to be told when it stops being current. They confirm one event: a later
   * event, or opening the copy again in between, needs a new confirmation. */
  function noticeOf(tx: { state: MemoryStore }, now: Evaluation, rows: readonly ReportRecordRow[], copy: Stored<CopyRecord>) {
    const own = rows.filter(row => row.copyId === copy.row.copyId), served = own.filter(row => row.kind === "opening" && row.outcome === "served").at(-1);
    const events = [rows.find(row => row.kind === "issue" && row.sequence > copy.row.sequence), rows.find(row => row.kind === "withdrawal"), own.find(row => row.kind === "revocation")].filter(row => row !== undefined);
    // A hold has its own history, so it is placed by time.
    const hold = now.blocked.includes("source_held") ? tx.state.reportRecords.filter(row => row.organizationId === tenant && row.projectId === copy.row.projectId && row.kind === "hold" && row.subjectDigest === now.issue.record.sourceDigest).map(row => row.createdAt.getTime()) : [];
    if (!served || (!events.length && !hold.length)) return null;
    const after = Math.max(served.sequence, ...events.map(row => row.sequence)), acknowledged = own.filter(row => row.kind === "acknowledgment").at(-1);
    const current = acknowledged && acknowledged.sequence > after && hold.every(at => acknowledged.createdAt.getTime() >= at) ? acknowledged : undefined;
    return { state: current ? "acknowledged" as const : "waiting" as const, at: current?.createdAt.toISOString() ?? null };
  }
  /** Figures of this run that the recipient has, or can still open, from any copy in the project. */
  function figuresHeldBy(tx: Tx, projectId: string, recipientId: string, sourceDigest: string) {
    const all = tx.state.reportRecords.filter(row => row.organizationId === tenant && row.projectId === projectId), ids = new Set<string>();
    for (const { row, record } of rowsOf<CopyRecord | null>(all, "copy")) {
      if (record?.policy.recipientId !== recipientId) continue;
      const rows = all.filter(r => r.reportId === row.reportId), issue = rowsOf<IssueRecord | null>(rows, "issue").filter(i => i.row.sequence < row.sequence).sort((a, b) => a.row.sequence - b.row.sequence).at(-1);
      if (issue?.record?.sourceDigest !== sourceDigest) continue;
      const opened = rows.some(r => r.copyId === row.copyId && r.kind === "opening" && r.outcome === "served");
      const over = tx.now.getTime() >= Date.parse(record.policy.expiresAt) || rows.some(r => r.kind === "withdrawal" || (r.kind === "revocation" && r.copyId === row.copyId) || (r.kind === "issue" && r.sequence > row.sequence));
      if (opened || !over) for (const section of record.projection.sections) for (const shown of section.rows) ids.add(shown.figureId);
    }
    return [...ids];
  }
  const memberOf = (state: MemoryStore, userId: string) => state.users.some(user => user.id === userId && !user.disabledAt) && state.memberships.some(m => m.organizationId === tenant && m.userId === userId);

  async function view(tx: Tx, projectId: string, reportId: string) {
    const rows = await verified(tx.state, projectId, reportId), now = await evaluate(tx, rows), { issue, issues, use } = now;
    const everyone = await panelReview(tx.state, issue, rows, true), rationale = (id: string) => rowsOf<DecisionRecord>(rows, "review").find(e => e.record.event.id === id)?.record.rationale ?? "";
    const stated = (id: string, reviewerId: string) => {
      const { statement, amount } = everyone.events.flatMap(e => e.kind === "decide" && e.actorId === reviewerId ? e.conditions : []).filter(c => c.id === id).at(-1)!;
      return { statement, amount };
    };
    const may = await Promise.all(issues.map(({ record }) => core.permitted(tx.state, projectId, record.runId)));
    const copies = rowsOf<CopyRecord>(rows, "copy").map(copy => {
      const own = rows.filter(row => row.copyId === copy.row.copyId), served = own.filter(row => row.kind === "opening" && row.outcome === "served");
      const state = copyState(tx, now, rows, copy);
      return { copyId: copy.row.copyId!, copyDigest: copy.row.subjectDigest!, recipientId: copy.record.policy.recipientId, purpose: copy.record.policy.purpose, expiresAt: copy.record.policy.expiresAt, preparedBy: copy.row.actorId, state,
        revision: issues.filter(i => i.row.sequence < copy.row.sequence).length,
        withheld: copy.record.projection.sections.reduce((n, s) => n + s.withheld, 0), openings: served.length, refusedOpenings: own.filter(row => row.kind === "opening" && row.outcome !== "served").length, firstOpenedAt: served[0]?.createdAt.toISOString() ?? null,
        notice: noticeOf(tx, now, rows, copy) };
    });
    return {
      reportId, projectId, audience: issue.record.audience, revision: issue.record.revision, subjectDigest: issue.row.subjectDigest!, manifestDigest: issue.record.manifestDigest,
      status: now.blocked.length ? "not_released" as const : "released" as const, blocked: now.blocked, preparedBy: issue.row.actorId, preparedAt: issue.row.createdAt.toISOString(),
      source: { runId: issue.record.runId, cashReviewId: issue.record.cashReviewId, artifactSha256: issue.record.sourceDigest, assumptionsDigest: issue.record.assumptionsDigest },
      review: { reviewerIds: issue.record.reviewerIds, approvalsRequired: issue.record.approvalsRequired, dissentRule: issue.record.dissent, status: use.status, approvals: use.approvals, conditions: use.conditions.map(c => ({ ...c, ...stated(c.id, c.setBy) })), outstanding: use.outstanding,
        dissent: use.dissent.map(d => ({ reviewerId: d.reviewerId, decision: d.decision, rationale: rationale(d.rationaleRef) })),
        decisions: everyone.events.filter(e => e.kind === "decide").map(e => ({ reviewerId: e.actorId, decision: e.decision, rationale: rationale(e.id), at: e.at, counted: core.canReview(tx.state, e.actorId, { projectId }) })) },
      /** An answer or a comment never changes a figure or counts as an approval. */
      questions: now.questions.threads.map(({ id, artifact, target, comments, ...thread }) => ({ threadId: id, askedOfRevision: artifact.revision, figureId: target?.id ?? null, ...thread, comments,
        blocks: now.blockers.find(b => b.threadId === id)?.reason ?? null })).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)),
      projection: now.permitted ? issue.record.projection : withoutAmounts(issue.record.projection), figureIds: issue.record.figures.map(f => f.id),
      /** A change shows two versions' figures, so both runs must still allow it. */
      revisions: issues.map(({ row, record }, i) => { const changesWithheld = record.changes.length > 0 && !(may[i] && may[i - 1]);
        return { revision: record.revision, subjectDigest: row.subjectDigest!, runId: record.runId, reason: record.reason, changes: changesWithheld ? [] : record.changes, changesWithheld, at: row.createdAt.toISOString() }; }),
      withdrawal: now.withdrawn ? { reason: now.withdrawn.record.reason, at: now.withdrawn.row.createdAt.toISOString() } : null, copies,
      history: rows.map(({ sequence, kind, actorId, copyId, outcome, recordDigest: sha256, createdAt }) => ({ sequence, kind, actorId, copyId, outcome, sha256, at: createdAt.toISOString() })),
      limitations: ["A report restates one approved cash run. It is not advice, an audit opinion or a forecast guarantee.", "Withdrawing or revoking stops later openings. It cannot recall a file someone already opened."],
    };
  }
  const requireUsable = (now: Evaluation) => { if (now.blocked.length) throw new Error(now.blocked[0]!.startsWith("report_") ? now.blocked[0]! : `report_${now.blocked[0]!}`); };
  const requireOpen = (rows: readonly ReportRecordRow[]) => { if (rows.some(row => row.kind === "withdrawal")) throw new Error("report_withdrawn"); };
  const copyOf = (rows: readonly ReportRecordRow[], copyId: string) => { const copy = rowsOf<CopyRecord>(rows, "copy").find(c => c.row.copyId === copyId); if (!copy) throw new AccessError(404, "report_copy_not_found"); return copy; };
  const findCopy = (state: MemoryStore, copyId: string) => state.reportRecords.find(row => row.organizationId === tenant && row.kind === "copy" && row.copyId === copyId);
  /** A recipient first hears of a copy once somebody approved it. */
  const shared = (state: MemoryStore, copyId: string) => state.reportRecords.some(row => row.organizationId === tenant && row.kind === "copy_review" && row.copyId === copyId && row.outcome === "approve");
  const holdHistory = (runId: string) => `run-${runId}`;

  /** The recipient's own copy. Being named in an approved copy is the permission, so no project access is needed or given. */
  async function ownCopy(tx: { state: MemoryStore; actor: Principal; now: Date }, row: ReportRecordRow) {
    const rows = await verified(tx.state, null, row.reportId), copy = copyOf(rows, row.copyId!), now = await evaluate(tx, rows), state = copyState(tx, now, rows, copy);
    const own = rows.filter(r => r.copyId === row.copyId), opened = own.some(r => r.kind === "opening" && r.outcome === "served");
    return { rows, copy, state, summary: { copyId: row.copyId!, audience: copy.record.projection.definition.audience, periodFrom: copy.record.projection.definition.periodFrom, periodTo: copy.record.projection.definition.periodTo,
      purpose: copy.record.policy.purpose, expiresAt: copy.record.policy.expiresAt, state, opened, noticeWaiting: noticeOf(tx, now, rows, copy)?.state === "waiting" } };
  }

  /** Prepare one named reader's copy of the current version. */
  async function composeCopy(tx: Tx, rows: ReportRecordRow[], input: z.infer<typeof CopyRequest>): Promise<Entry> {
    const now = await evaluate(tx, rows), { issue } = now;
    requireUsable(now);
    if (!now.shareable) throw new Error("report_redistribution_not_permitted");
    if (!memberOf(tx.state, input.recipientId)) throw new AccessError(403, "report_recipient_not_a_member");
    if (input.allowedFigureIds.some(id => !issue.record.figures.some(f => f.id === id))) throw new Error("report_figure_unknown");
    const copyId = randomUUID(), policy = { ...input, revision: copyId, audience: issue.record.audience };
    const prepared = await prepareCopy(issue.record.projection, issue.record.figures, policy, tx.now.toISOString(), figuresHeldBy(tx, rows[0]!.projectId, input.recipientId, issue.record.sourceDigest));
    if (prepared.status === "refused") throw Object.assign(new Error(`report_${prepared.reason}`), { figureIds: prepared.figureIds });
    if (!prepared.projection.sections.some(s => s.rows.length)) throw new Error("report_copy_empty");
    const record: CopyRecord = { policy: prepared.policy, projection: prepared.projection, files: textFiles(prepared.package) };
    return { kind: "copy", copyId, record, subjectDigest: prepared.copyDigest };
  }

  const schedules = reportScheduleMethods<Tx>({
    tenant, verified, append, view, kept, isMember: memberOf, inProject: (principal, projectId, access, work) => inProject(principal, projectId, access === "read" ? READ : WRITE, work),
    prior: (state, actor, key, inputHash) => { if (!Key.safeParse(key).success) throw new Error("idempotency_key_required"); return priorWrite(state, actor, key, inputHash); },
    mayReview: (state, userId, projectId) => core.canReview(state, userId, { projectId }),
    async issue(tx, projectId, key, inputHash, request) {
      const reportId = randomUUID(), { record, subjectDigest } = await compose(tx, projectId, reportId, request, [], null);
      await append(tx, projectId, reportId, key, inputHash, { kind: "issue", record, subjectDigest });
      return { reportId, subjectDigest, manifestDigest: record.manifestDigest, sourceDigest: record.sourceDigest, dataAsOf: record.definition.cutoff, periodFrom: record.definition.periodFrom, periodTo: record.definition.periodTo };
    },
    copy: async (tx, projectId, reportId, key, inputHash, request) => append(tx, projectId, reportId, key, inputHash, await composeCopy(tx, await verified(tx.state, projectId, reportId), CopyRequest.parse(request))),
    /** Every approved review of a run in this project that covers the whole month and is not held. Checked the same way an issue checks it. */
    async covering(tx, projectId, period) {
      const held = heldRunDigests(tx.state, tenant, projectId), found: { runId: string; cashReviewId: string }[] = [];
      const reviews = tx.state.cashReviews.filter(r => r.organizationId === tenant && r.projectId === projectId).sort((a, b) => a.runId.localeCompare(b.runId) || a.id.localeCompare(b.id));
      for (const review of reviews) {
        const source = await core.source(tx.state, projectId, review.runId, review.id);
        if (!source.ok || held.has(source.sha256)) continue;
        const { result } = CashFlowArtifactV1.parse(JSON.parse(source.content));
        if (result.startDate.slice(0, 7) <= period && dayBefore(result.endExclusive).slice(0, 7) >= period) found.push({ runId: review.runId, cashReviewId: review.id });
      }
      return found;
    },
  });

  return {
    ...schedules,
    createReport(principal: Principal, projectId: string, key: string, raw: unknown) {
      const input = ReportRequest.parse(raw);
      if (!Key.safeParse(key).success) throw new Error("idempotency_key_required");
      return inProject(principal, projectId, WRITE, async tx => {
        const inputHash = await digest("report-request-v1", { projectId, input }), prior = priorWrite(tx.state, tx.actor, key, inputHash), reportId = prior?.reportId ?? randomUUID();
        if (!prior) { const { record, subjectDigest } = await compose(tx, projectId, reportId, input, [], null); await append(tx, projectId, reportId, key, inputHash, { kind: "issue", record, subjectDigest }); }
        return view(tx, projectId, reportId);
      });
    },
    listReports: (principal: Principal, projectId: string) => inProject(principal, projectId, READ, async tx => {
      const ids = [...new Set(tx.state.reportRecords.filter(row => row.organizationId === tenant && row.projectId === projectId && row.kind === "issue" && kept(tx.state, row.reportId)).map(row => row.reportId))].sort(), reports = [];
      for (const id of ids) { const { reportId, audience, revision, status, blocked, preparedAt } = await view(tx, projectId, id); reports.push({ reportId, audience, revision, status, blocked, preparedAt }); }
      return { projectId, reports };
    }),
    readReport: (principal: Principal, projectId: string, reportId: string) => inProject(principal, projectId, READ, tx => view(tx, projectId, reportId)),
    /** The exact files the panel decides on. Draft or released, the view says which. */
    readReportFiles: (principal: Principal, projectId: string, reportId: string) => inProject(principal, projectId, READ, async tx => {
      const { record } = rowsOf<IssueRecord>(await verified(tx.state, projectId, reportId), "issue").at(-1)!;
      // The files restate every figure, so they need the same right to the data as the figures in the view.
      if (!await core.permitted(tx.state, projectId, record.runId)) throw new Error("report_source_rights_lapsed");
      return { reportId, manifestDigest: record.manifestDigest, files: record.files };
    }),
    decideReport(principal: Principal, projectId: string, reportId: string, key: string, raw: unknown) {
      const input = ReportDecision.parse(raw);
      return change(principal, projectId, reportId, key, REVIEW, input, async (tx, rows, save) => {
        requireOpen(rows);
        const issue = rowsOf<IssueRecord>(rows, "issue").at(-1)!, { rationale, ...body } = input, id = `event-${rows.length + 1}`;
        const event = ReviewEvent.parse({ ...body, id, at: tx.now.toISOString(), actorId: tx.actor.userId, grantId: tx.actor.userId, ...(input.kind === "decide" ? { rationaleRef: id } : {}) });
        const { result } = recordReview(await panelReview(tx.state, issue, rows, true), event);
        if (result === "grant_unknown" || result === "self_review") throw new AccessError(403, "assigned_independent_reviewer_required");
        if (result !== "recorded") throw new Error(`report_${result}`);
        if (event.kind === "decide" && event.decision.startsWith("approve") && (await evaluate(tx, rows)).blockers.length) throw new Error("report_question_open");
        await save({ kind: "review", record: { event, rationale }, subjectDigest: issue.row.subjectDigest! });
      });
    },
    /** Ask, discuss, reassign or settle a question. It gives its assignee no access and changes no figure or approval. */
    askAboutReport(principal: Principal, projectId: string, reportId: string, key: string, raw: unknown) {
      const input = ReportQuestion.parse(raw);
      return change(principal, projectId, reportId, key, READ, input, async (tx, rows, save) => {
        requireOpen(rows);
        const visibility = visibilityIn(tx.state, projectId);
        if (!visibility.some(v => v.subjectId === tx.actor.userId)) throw new AccessError(403, "permission_denied");
        const issue = rowsOf<IssueRecord>(rows, "issue").at(-1)!, common = { id: `event-${rows.length + 1}`, at: tx.now.toISOString(), actorId: tx.actor.userId };
        if (input.kind === "open" && input.figureId !== null && !issue.record.figures.some(f => f.id === input.figureId)) throw new Error("report_figure_unknown");
        const { figureId, ...opened } = input.kind === "open" ? input : { ...input, figureId: null };
        const event = HandoffEvent.parse({ ...opened, ...common, ...(input.kind === "open" ? { threadId: `question-${rows.length + 1}`, artifact: artifactOf(issue), target: figureId === null ? null : { type: "metric", id: figureId } } : {}),
          ...(input.kind === "carry_forward" ? { artifact: artifactOf(issue) } : {}) });
        const { result } = recordHandoff(questionsOf(rows), event, visibility);
        if (result === "not_found") throw new AccessError(404, "report_question_not_found");
        if (result === "resolver_not_permitted") throw new AccessError(403, "report_question_not_yours");
        if (result !== "recorded") throw new Error(`report_${result}`);
        await save({ kind: "question", record: event });
      });
    },
    /** Open questions for the caller across projects, by due date. No question text, figure or project the caller cannot see. */
    myReportQuestions: (principal: Principal) => core.tx(principal, async (state, actor) => {
      const items: (InboxItem & { reportId: string; projectId: string })[] = [], now = new Date().toISOString();
      const mine = state.reportRecords.filter(row => row.organizationId === tenant && row.kind === "question" && (row.record as { assigneeId?: string } | null)?.assigneeId === actor.userId);
      for (const reportId of new Set(mine.map(row => row.reportId))) {
        if (!kept(state, reportId)) continue;
        const { projectId } = mine.find(row => row.reportId === reportId)!, visibility = visibilityIn(state, projectId);
        if (!visibility.some(v => v.subjectId === actor.userId)) continue;
        const rows = await verified(state, projectId, reportId);
        if (!rows.some(row => row.kind === "withdrawal")) items.push(...inbox(questionsOf(rows), actor.userId, visibility, now).items.map(item => ({ ...item, reportId, projectId })));
      }
      items.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || (a.reportId + a.threadId < b.reportId + b.threadId ? -1 : 1));
      return { unread: items.length, items };
    }),
    reviseReport(principal: Principal, projectId: string, reportId: string, key: string, raw: unknown) {
      const input = ReportRevision.parse(raw);
      return change(principal, projectId, reportId, key, WRITE, input, async (tx, rows, save) => {
        requireOpen(rows);
        const earlier = rowsOf<IssueRecord>(rows, "issue");
        if (earlier.at(-1)!.record.audience !== input.report.audience) throw new Error("report_audience_changed");
        await save({ kind: "issue", ...await compose(tx, projectId, reportId, input.report, earlier, input.reason) });
      });
    },
    withdrawReport(principal: Principal, projectId: string, reportId: string, key: string, raw: unknown) {
      const input = Reason.parse(raw);
      return change(principal, projectId, reportId, key, WRITE, input, async (_tx, rows, save) => { requireOpen(rows); await save({ kind: "withdrawal", record: input }); });
    },
    prepareReportCopy(principal: Principal, projectId: string, reportId: string, key: string, raw: unknown) {
      const input = CopyRequest.parse(raw);
      return change(principal, projectId, reportId, key, WRITE, input, async (tx, rows, save) => {
        await save(await composeCopy(tx, rows, input));
      });
    },
    readReportCopy: (principal: Principal, projectId: string, reportId: string, copyId: string) => inProject(principal, projectId, READ, async tx => {
      const rows = await verified(tx.state, projectId, reportId), { row, record } = copyOf(rows, copyId);
      const issue = rowsOf<IssueRecord>(rows, "issue").filter(entry => entry.row.sequence < row.sequence).at(-1)!;
      if (!await core.permitted(tx.state, projectId, issue.record.runId)) throw new Error("report_source_rights_lapsed");
      // The reader can compare this with the files they saved.
      const manifestDigest = await bytesDigest(new TextEncoder().encode(record.files.find(file => file.path === "manifest.json")!.text));
      return { copyId, copyDigest: row.subjectDigest!, manifestDigest, policy: record.policy, projection: record.projection };
    }),
    decideReportCopy(principal: Principal, projectId: string, reportId: string, copyId: string, key: string, raw: unknown) {
      const input = CopyDecision.parse(raw);
      return change(principal, projectId, reportId, key, REVIEW, { copyId, ...input }, async (tx, rows, save) => {
        const copy = copyOf(rows, copyId), now = await evaluate(tx, rows);
        if (!now.issue.record.reviewerIds.includes(tx.actor.userId) || [copy.row.actorId, copy.record.policy.recipientId].includes(tx.actor.userId)) throw new AccessError(403, "assigned_independent_reviewer_required");
        if (input.copyDigest !== copy.row.subjectDigest) throw new Error("report_copy_changed");
        if (input.decision === "approve") { requireUsable(now); if (!now.shareable) throw new Error("report_redistribution_not_permitted"); }
        if (copy.row.sequence < now.issue.row.sequence) throw new Error("report_copy_superseded");
        if (rows.some(row => row.kind === "revocation" && row.copyId === copyId)) throw new Error("report_copy_revoked");
        await save({ kind: "copy_review", copyId, record: { rationale: input.rationale }, subjectDigest: input.copyDigest, outcome: input.decision });
      });
    },
    revokeReportCopy(principal: Principal, projectId: string, reportId: string, copyId: string, key: string, raw: unknown) {
      const input = Reason.parse(raw);
      return change(principal, projectId, reportId, key, WRITE, { copyId, ...input }, async (_tx, rows, save) => {
        copyOf(rows, copyId);
        if (rows.some(row => row.kind === "revocation" && row.copyId === copyId)) throw new Error("report_copy_revoked");
        await save({ kind: "revocation", copyId, record: input });
      });
    },
    /** Copies addressed to the caller. It names no other recipient, report or project. */
    myReportCopies: (principal: Principal) => core.tx(principal, async (state, actor) => {
      const rows = state.reportRecords.filter(row => row.organizationId === tenant && row.kind === "copy" && (row.record as CopyRecord | null)?.policy.recipientId === actor.userId && shared(state, row.copyId!) && kept(state, row.reportId)), copies = [];
      for (const row of rows) { const { summary } = await ownCopy({ state, actor, now: new Date() }, row); copies.push(summary); }
      return { copies };
    }),
    /** Every check runs again here. A refusal is recorded too, and the same key never counts as a second opening. */
    async openReportCopy(principal: Principal, copyId: string, key: string, raw: unknown) {
      const input = z.strictObject({ purpose: Id }).parse(raw);
      if (!Key.safeParse(key).success) throw new Error("idempotency_key_required");
      const result = await core.tx(principal, async (state, actor) => {
        const tx = { state, actor, now: new Date() }, row = findCopy(state, copyId);
        if (!row) return null;
        const inputHash = await digest("report-request-v1", { copyId, input });
        // Recorded, then answered exactly as an unknown copy is, whatever state the copy is in.
        if ((row.record as CopyRecord | null)?.policy.recipientId !== actor.userId) { audit(tx, row.reportId, "copy.refused", { projectId: row.projectId, copyId, outcome: "not_the_recipient" }); return null; }
        if (!shared(state, copyId)) return null;
        const { copy, state: current } = await ownCopy(tx, row);
        const prior = priorWrite(state, actor, key, inputHash);
        const allowed = current !== "available" ? current : copy.record.policy.purpose !== input.purpose ? "purpose_mismatch" : "served";
        // A retry never turns a recorded refusal into an uncounted opening, and never outlives a withdrawal.
        const outcome = prior && prior.outcome !== "served" ? prior.outcome! : allowed;
        if (!prior) await append(tx, row.projectId, row.reportId, key, inputHash, { kind: "opening", copyId, record: { purpose: input.purpose }, subjectDigest: row.subjectDigest!, outcome });
        else if (outcome !== prior.outcome) audit(tx, row.reportId, "copy.refused", { projectId: row.projectId, copyId, outcome });
        else if (outcome === "served") audit(tx, row.reportId, "copy.served_again", { projectId: row.projectId, copyId });
        return { copyId, outcome, files: outcome === "served" ? copy.record.files : null };
      });
      if (!result) throw new AccessError(404, "report_copy_not_found");
      return result;
    },
    acknowledgeReportNotice(principal: Principal, copyId: string, key: string) {
      if (!Key.safeParse(key).success) throw new Error("idempotency_key_required");
      return core.tx(principal, async (state, actor) => {
        const tx = { state, actor, now: new Date() }, row = findCopy(state, copyId);
        if (!row || (row.record as CopyRecord | null)?.policy.recipientId !== actor.userId || !shared(state, copyId)) throw new AccessError(404, "report_copy_not_found");
        const inputHash = await digest("report-request-v1", { copyId, acknowledge: true }), prior = priorWrite(state, actor, key, inputHash);
        if (!prior) {
          if (!(await ownCopy(tx, row)).summary.noticeWaiting) throw new Error("report_no_notice_waiting");
          await append(tx, row.projectId, row.reportId, key, inputHash, { kind: "acknowledgment", copyId, record: { notice: "read" } });
        }
        return (await ownCopy(tx, row)).summary;
      });
    },
    /** Everything in this project that rests on one run. Files already opened are counted, because no hold can reach them. */
    runImpact: (principal: Principal, projectId: string, runId: string) => inProject(principal, projectId, READ, tx => impact(tx, projectId, runId)),
    /** Record an error in a run. Every report and funding application that uses it stops at once, in this transaction. */
    holdRun: (principal: Principal, projectId: string, runId: string, key: string, raw: unknown) => { const input = RunHold.parse(raw); return hold(principal, projectId, runId, key, "hold", input); },
    /** Only somebody other than the person who raised the hold may lift it. */
    releaseRun: (principal: Principal, projectId: string, runId: string, key: string, raw: unknown) => { const input = Reason.parse(raw); return hold(principal, projectId, runId, key, "release", input); },
  };

  function runDigest(state: MemoryStore, projectId: string, runId: string) {
    const row = state.cashRuns.find(r => r.id === runId && r.organizationId === tenant && r.projectId === projectId);
    const sha256 = row && (state.runOutputs.find(output => output.id === row.receiptId)?.receipt as { artifact?: { sha256?: string } } | undefined)?.artifact?.sha256;
    if (!sha256) throw new AccessError(404, "cash_run_not_found");
    return sha256;
  }
  async function impact(tx: Tx, projectId: string, runId: string) {
    const sha256 = runDigest(tx.state, projectId, runId), own = tx.state.reportRecords.filter(row => row.organizationId === tenant && row.projectId === projectId && kept(tx.state, row.reportId)), reports = [];
    for (const reportId of [...new Set(rowsOf<IssueRecord>(own, "issue").filter(e => e.record.sourceDigest === sha256).map(e => e.row.reportId))].sort()) {
      const report = await view(tx, projectId, reportId);
      reports.push({ reportId, usesRunNow: report.source.artifactSha256 === sha256, status: report.status, blocked: report.blocked, copies: report.copies.map(({ copyId, recipientId, state, openings, notice }) => ({ copyId, recipientId, state, openings, notice })) });
    }
    const applications = [...new Set(tx.state.fundingRecords.filter(row => row.organizationId === tenant && row.projectId === projectId && row.kind === "package" && row.record !== null && canonical(row.record).includes(sha256)).map(row => row.applicationId))].sort();
    const holds = (await holdsOf(tx.state, runId)).map(row => ({ kind: row.kind, actorId: row.actorId, record: row.record, at: row.createdAt.toISOString() }));
    return { projectId, runId, artifactSha256: sha256, held: heldRunDigests(tx.state, tenant, projectId).has(sha256), reports, fundingApplicationIds: applications, holds };
  }
  function hold(principal: Principal, projectId: string, runId: string, key: string, kind: "hold" | "release", input: unknown) {
    if (!Key.safeParse(key).success) throw new Error("idempotency_key_required");
    return inProject(principal, projectId, REVIEW, async tx => {
      if (!core.canReview(tx.state, tx.actor.userId, { projectId })) throw new AccessError(403, "reviewer_role_required");
      const sha256 = runDigest(tx.state, projectId, runId), inputHash = await digest("report-request-v1", { projectId, runId, kind, input });
      if (!priorWrite(tx.state, tx.actor, key, inputHash)) {
        const last = (await holdsOf(tx.state, runId)).at(-1), held = last?.kind === "hold";
        if (held === (kind === "hold")) throw new Error(held ? "report_source_held" : "report_source_not_held");
        if (kind === "release" && last!.actorId === tx.actor.userId) throw new AccessError(403, "independent_release_required");
        await append(tx, projectId, holdHistory(runId), key, inputHash, { kind, record: input, subjectDigest: sha256 });
      }
      return impact(tx, projectId, runId);
    });
  }
}
