// Questions about one cash result or one funding application (#1558): who has to answer what by when, and what it stops. Served by question-routes.ts.
// A question names an exact version. It gives nobody access, changes no value and is never an approval. Questions about a report are kept with the report.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, ProjectQuestionRow, Repository } from "@gefi/db";
import { digest, Id, Timestamp, type Admission } from "@gefi/schemas/domain/common";
import type { Application } from "@gefi/schemas/domain/funding-workflow";
import { approvalBlockers, HandoffEvent, inbox, recordHandoff, type InboxItem, type Visibility } from "@gefi/schemas/domain/project-handoffs";
import { CashFlowArtifactV1 } from "@gefi/schemas/financial-cash-v1";
import { z } from "zod";
import { AccessError, type Principal } from "./authorization.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { mayReview } from "./funding-records.js";
import { QUESTION_CHANGES } from "./institutional-reports.js";
import { cashFiguresPermitted, resolveProjectGrants } from "./project-admission.js";
import { questionDigest, questionLog, questionRows, type QuestionSubject } from "./question-records.js";

const text = z.string().trim().min(1).max(2000);
const Target = z.strictObject({ type: z.enum(["metric", "assumption"]), id: Id });
export const ProjectQuestion = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("open"), target: Target.nullable(), question: text, material: z.boolean(), assigneeId: z.uuid(), role: z.enum(["reviewer", "preparer"]), dueAt: Timestamp }),
  ...QUESTION_CHANGES,
]);
export const SubjectType = z.enum(["cash_result", "funding_application"]);
type SubjectType = z.infer<typeof SubjectType>;

/** The stored bytes of one calculated result, checked against their receipt. */
export type CashResults = (state: MemoryStore, projectId: string, runId: string) => { sha256: string; content: string };

type Value = { minor: string; currency: string; minorDigits: number } | { text: string };
type Figure = z.infer<typeof Target> & { label: string; value: Value };
/** Every version of the object, oldest first. `withheld`: its amounts may not be shown now, so neither is what people wrote about them. */
type Subject = { versions: { sha256: string; figures: () => Figure[] }[]; withheld: boolean; closed: boolean };
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };

const READ = { funding_application: ["runs:read", "evidence:read"], cash_result: ["runs:read", "evidence:read", "models:read"] } as const;

export function createProjectQuestions(repository: Repository, principal: VerifiedDomainPrincipal, cashResults: CashResults | null, clock: () => Date = () => new Date()) {
  const { organizationId } = principal, access = createDomainAccess(repository, principal, resolveProjectGrants);

  /** Who may answer in this project now: people who can review this kind of object, and people who can prepare it. */
  const visibilityIn = (state: MemoryStore, projectId: string, type: SubjectType): Visibility => state.memberships.filter(m => m.organizationId === organizationId).map(({ userId }) => ({ subjectId: userId, projectId,
    roles: [...(mayReview(state, organizationId, projectId, userId, [...READ[type], "results:review"]) ? ["reviewer"] : []), ...(mayReview(state, organizationId, projectId, userId, [...READ[type], "evidence:write"], null) ? ["preparer"] : [])] })).filter(v => v.roles.length);

  async function subjectOf(state: MemoryStore, projectId: string, type: SubjectType, id: string): Promise<Subject> {
    if (type === "cash_result") {
      if (!cashResults) throw new Error("question_cash_unavailable");
      if (!state.cashRuns.some(row => row.id === id && row.organizationId === organizationId && row.projectId === projectId)) throw new AccessError(404, "not_found");
      const { sha256, content } = cashResults(state, projectId, id);
      return { versions: [{ sha256, figures: () => cashFigures(content) }], withheld: !await cashFiguresPermitted(state, organizationId, projectId, id), closed: false };
    }
    const rows = state.fundingRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId && row.applicationId === id).sort((a, b) => a.sequence - b.sequence), packages = rows.filter(row => row.kind === "package");
    if (!packages.length || rows.some(row => row.record === null)) throw new AccessError(404, "not_found");
    const contents = packages.map(row => row.record as { application: Application; fundingGap: z.infer<typeof Gap> });
    // A version's amounts come from its own runs, and an older version can still be named by a question.
    const runs = new Set(contents.flatMap(({ fundingGap }) => Object.values(Gap.parse(fundingGap).sources).map(source => source.artifactSha256)));
    let withheld = false;
    for (const sha256 of runs) {
      const reviews = state.cashReviews.filter(review => review.organizationId === organizationId && review.projectId === projectId && review.artifactSha256 === sha256);
      if (!reviews.length) withheld = true;
      for (const review of reviews) withheld ||= !await cashFiguresPermitted(state, organizationId, projectId, review.runId);
    }
    return { versions: contents.map((content, i) => ({ sha256: packages[i]!.packageDigest!, figures: () => fundingFigures(content.application, Gap.parse(content.fundingGap)) })), withheld, closed: rows.some(row => row.kind === "withdrawal") };
  }
  const artifactOf = (projectId: string, artifactId: string, { versions }: Subject) => ({ projectId, artifactId, revision: versions.length, sha256: versions.at(-1)!.sha256 });

  /** Someone who may not read this object learns nothing about it. What is in an application needs a part in it, as on its own page. */
  const run = <T>(projectId: string, type: SubjectType, subjectId: string, work: (tx: Tx, subject: Subject, visibility: Visibility) => Promise<T>) => {
    SubjectType.parse(type);
    return access(async (state, admission, actor) => {
      const visibility = visibilityIn(state, projectId, type), takesPart = visibility.some(v => v.subjectId === actor.userId);
      if (!admission.projectIds.includes(projectId) || !READ[type].every(permission => admission.permissions.includes(permission)) || type === "funding_application" && !takesPart) throw new AccessError(404, "not_found");
      return work({ state, access: admission, actor, now: clock() }, await subjectOf(state, projectId, type, subjectId), visibility);
    }, projectId);
  };
  const about = (projectId: string, subjectType: SubjectType, subjectId: string): QuestionSubject => ({ organizationId, projectId, subjectType, subjectId });

  async function view({ state, actor }: Tx, projectId: string, type: SubjectType, subjectId: string, subject: Subject, visibility: Visibility) {
    const log = await questionLog(state, about(projectId, type, subjectId)), artifact = artifactOf(projectId, subjectId, subject), blockers = approvalBlockers(log, artifact, visibility);
    const { withheld } = subject, now = withheld ? [] : subject.versions.at(-1)!.figures(), find = (figures: Figure[], target: { type: string; id: string }) => figures.find(f => f.type === target.type && f.id === target.id);
    return {
      projectId, subjectType: type, subjectId, revision: artifact.revision, sha256: artifact.sha256, readerId: actor.userId, withheld, closed: subject.closed,
      mayAsk: !withheld && !subject.closed && visibility.some(v => v.subjectId === actor.userId),
      people: visibility.map(({ subjectId: userId, roles }) => ({ userId, roles: [...roles] })), figures: now,
      questions: log.threads.map(({ id, artifact: asked, target, comments, question, ...thread }) => {
        const before = withheld || !target ? undefined : find(subject.versions[asked.revision - 1]!.figures(), target), after = target ? find(now, target) : undefined;
        return { threadId: id, askedOfRevision: asked.revision, ...thread, target: target && { ...target, label: after?.label ?? before?.label ?? null, asked: before?.value ?? null, now: after?.value ?? null },
          question: withheld ? null : question, comments: comments.map(({ body, ...comment }) => ({ ...comment, body: withheld ? null : body })), blocks: blockers.find(b => b.threadId === id)?.reason ?? null };
      }).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || (a.threadId < b.threadId ? -1 : 1)),
      history: questionRows(state, about(projectId, type, subjectId)).map(({ sequence, actorId, record, recordDigest: sha256, createdAt }) => ({ sequence, kind: (record as HandoffEvent).kind, threadId: (record as HandoffEvent).threadId, actorId, sha256, at: createdAt.toISOString() })),
    };
  }

  return {
    read: (projectId: string, type: SubjectType, subjectId: string) => run(projectId, type, subjectId, (tx, subject, visibility) => view(tx, projectId, type, subjectId, subject, visibility)),
    /** Ask, comment, reword, reassign or settle. The same key and input returns the current view; the same key with other input is refused. */
    record(projectId: string, type: SubjectType, subjectId: string, key: string, raw: unknown) {
      const input = ProjectQuestion.parse(raw);
      return run(projectId, type, subjectId, async (tx, subject, visibility) => {
        const { state, actor, now } = tx, scope = about(projectId, type, subjectId), inputHash = await digest("project-question-request-v1", { projectId, type, subjectId, input });
        if (!visibility.some(v => v.subjectId === actor.userId)) throw new AccessError(403, "question_role_required");
        const prior = state.projectQuestions.find(row => row.organizationId === organizationId && row.actorId === actor.userId && row.idempotencyKey === key);
        if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
        if (!prior) {
          if (subject.closed) throw new Error("question_subject_closed");
          if (subject.withheld) throw new Error("question_withheld");
          const rows = questionRows(state, scope), artifact = artifactOf(projectId, subjectId, subject), common = { id: `event-${rows.length + 1}`, at: now.toISOString(), actorId: actor.userId };
          if (input.kind === "open" && input.target && !subject.versions.at(-1)!.figures().some(f => f.type === input.target!.type && f.id === input.target!.id)) throw new Error("question_figure_unknown");
          const event = HandoffEvent.parse({ ...input, ...common, ...(input.kind === "open" ? { threadId: `question-${rows.length + 1}`, artifact } : input.kind === "carry_forward" ? { artifact } : {}) });
          const { result } = recordHandoff(await questionLog(state, scope), event, visibility);
          if (result === "not_found") throw new AccessError(404, "question_not_found");
          if (result === "resolver_not_permitted") throw new AccessError(403, "question_not_yours");
          if (result !== "recorded") throw new Error(`question_${result}`);
          const base = { projectId, subjectType: type, subjectId, sequence: rows.length + 1, actorId: actor.userId, record: event, previousDigest: rows.at(-1)?.recordDigest ?? null, createdAt: now }, recordDigest = await questionDigest(base);
          state.projectQuestions.push({ id: randomUUID(), organizationId, ...base, recordDigest, idempotencyKey: key, inputHash } satisfies ProjectQuestionRow);
          appendAuditEvent(state, { organizationId, actorId: actor.userId, kind: `question.${event.kind}.recorded`, subjectType: "project_questions", subjectId: projectId, payload: { about: type, objectId: subjectId, sequence: base.sequence, threadId: event.threadId, recordDigest }, createdAt: now });
        }
        return view(tx, projectId, type, subjectId, subject, visibility);
      });
    },
    /** What the caller has to answer, by due date. It has no question text or amount. An object they can no longer open, or that is closed, leaves no trace. */
    mine: () => access(async (state, _admission, actor) => {
      const items: (InboxItem & { projectId: string; subjectType: SubjectType; subjectId: string })[] = [], now = clock().toISOString();
      const named = state.projectQuestions.filter(row => row.organizationId === organizationId && (row.record as { assigneeId?: string } | null)?.assigneeId === actor.userId);
      for (const { projectId, subjectType, subjectId } of new Map(named.map(row => [JSON.stringify([row.projectId, row.subjectType, row.subjectId]), row])).values()) {
        const visibility = visibilityIn(state, projectId, subjectType);
        if (!visibility.some(v => v.subjectId === actor.userId)) continue;
        const subject = await subjectOf(state, projectId, subjectType, subjectId).catch(error => { if (error instanceof AccessError || subjectType === "cash_result" && !cashResults) return null; throw error; });
        if (!subject || subject.closed || subject.withheld) continue;
        items.push(...inbox(await questionLog(state, about(projectId, subjectType, subjectId)), actor.userId, visibility, now).items.map(item => ({ ...item, projectId, subjectType, subjectId })));
      }
      items.sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || (a.subjectId + a.threadId < b.subjectId + b.threadId ? -1 : 1));
      return { unread: items.length, items };
    }),
  };
}

const Gap = z.object({ reserveMinor: z.string(), openingSpendableMinor: z.string(), base: z.object({ minimumTimelyContributionMinor: z.string(), minimum: z.object({ balanceMinor: z.string() }) }),
  sources: z.object({ dated: z.object({ artifactSha256: z.string(), currency: z.string(), minorDigits: z.number() }), monthly: z.object({ artifactSha256: z.string() }) }) });

/** What a question can point at in a result: its main amounts, and the entries it was calculated from. */
function cashFigures(content: string): Figure[] {
  const { input, result } = CashFlowArtifactV1.parse(JSON.parse(content)), { currency, minorDigits } = result;
  const money = (minor: string) => ({ minor, currency, minorDigits }), lowest = result.periods.map(p => p.closingMinor).reduce((low, value) => BigInt(value) < BigInt(low) ? value : low);
  return [
    { type: "metric", id: "closing", label: "Closing cash", value: money(result.periods.at(-1)!.closingMinor) }, { type: "metric", id: "lowest", label: "Lowest month-end cash", value: money(lowest) },
    { type: "assumption", id: "opening", label: "Opening cash", value: money(input.openingCashMinor) }, { type: "assumption", id: "threshold", label: "Cash threshold", value: money(input.thresholdMinor) },
    { type: "assumption", id: "receipts", label: "Monthly receipts", value: money(input.monthlyReceiptsMinor) }, { type: "assumption", id: "payments", label: "Monthly payments", value: money(input.monthlyPaymentsMinor) },
    { type: "assumption", id: "growth", label: "Growth, in millionths", value: { text: String(input.growthPpm) } }, { type: "assumption", id: "delay", label: "Days until customers pay", value: { text: String(input.collectionDelayDays) } },
  ];
}
/** The same for an application: what is asked for and needed, the reserve behind it, and each budget line. */
function fundingFigures(application: Application, gap: z.infer<typeof Gap>): Figure[] {
  const { currency, minorDigits } = gap.sources.dated, money = (minor: string, of = currency) => ({ minor, currency: of, minorDigits });
  return [
    { type: "metric", id: "requested", label: "Amount asked for", value: money(application.requested.minor, application.requested.currency) }, { type: "metric", id: "needed", label: "Needed before the shortfall", value: money(gap.base.minimumTimelyContributionMinor) },
    { type: "metric", id: "lowest", label: "Lowest balance", value: money(gap.base.minimum.balanceMinor) }, { type: "assumption", id: "reserve", label: "Reserve to keep", value: money(gap.reserveMinor) },
    { type: "assumption", id: "opening", label: "Cash that may be spent at the start", value: money(gap.openingSpendableMinor) }, { type: "assumption", id: "match", label: "Own contribution", value: money(application.matchMinor, application.requested.currency) },
    ...application.budget.map(line => ({ type: "assumption" as const, id: `budget-${line.id}`.slice(0, 128), label: `Budget: ${line.label}`, value: money(line.minor, application.requested.currency) })),
  ];
}
