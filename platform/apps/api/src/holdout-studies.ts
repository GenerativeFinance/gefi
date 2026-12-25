// #1547: the durable final-holdout register (migration 0040). The same rules as evaluation/holdout_register.py, with the
// tenant and actor taken from the verified principal and the project's current grants instead of from the caller.
// The database refuses a second reservation, a read without one, and a label row whose exposure has not committed.
// No route serves this yet: the start condition of #1547 and the review policy of #1258 belong to the owner.
import { createMemoryStore, type MemoryStore, type TenantClient, type TenantSql } from "@gefi/db";
import { bytesDigest, canonical, digest, Digest, Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { AccessError, currentPrincipal } from "./authorization.js";
import type { VerifiedDomainPrincipal } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";

const Text = z.string().min(1).max(128).refine(value => value.trim() === value, "surrounding space");
const unique = (values: string[]) => new Set(values).size === values.length;
const Reason = z.string().trim().min(1).max(1000);
/** Everything #1547 freezes before a label is released. Prior exposure is listed (possibly empty) or stated as unknown. */
export const HoldoutProtocol = z.strictObject({
  benchmarkVersion: Text, metric: Text, labelVintage: Text, stoppingRule: Text, materialThreshold: Text,
  cohort: z.strictObject({ entities: z.array(Text).min(1).refine(unique, "duplicate entity"), from: z.iso.date(), to: z.iso.date() })
    .refine(cohort => cohort.from < cohort.to, "empty window"),
  trialBudget: z.number().int().positive(), exclusions: z.array(Text),
  attemptIds: z.array(Id).min(1).refine(unique, "duplicate attempt"),
  priorExposure: z.union([z.literal("unknown"), z.array(Text)]),
}).refine(protocol => protocol.trialBudget >= protocol.attemptIds.length, "more attempts than the trial budget");
export type HoldoutProtocol = z.infer<typeof HoldoutProtocol>;
export const HoldoutOutcome = z.enum(["completed", "failed", "cancelled", "inconclusive", "abandoned"]);
export const holdoutProtocolDigest = (protocol: HoldoutProtocol) => digest("holdout-protocol", protocol);

export class HoldoutError extends Error {
  constructor(readonly code: string) { super(code); }
}
const refuse = (code: string): never => { throw new HoldoutError(code); };

type StudyRow = { projectId: string; id: string; protocol: string; protocolSha256: string; labelsSha256: string; parentId: string | null; registeredBy: string };
type EventRow = { seq: string; projectId: string; studyId: string; event: string; actorId: string; attemptId: string | null; requestId: string | null;
  purpose: string | null; reproduces: string | null; status: string | null; reason: string | null; createdAt: Date };
type Work = { sql: TenantSql; organizationId: string; projectId: string; actorId: string; visibleProjects: ReadonlySet<string> };

/** Permissions already granted per project; this register adds none. */
const NEEDS = { register: "evidence:write", run: "runs:write", review: "results:review", read: "evidence:read" } as const;

export function createHoldoutStudies(client: TenantClient, { organizationId, subject }: VerifiedDomainPrincipal) {
  async function transaction<T>(projectId: string, permission: string, work: (context: Work) => Promise<T>): Promise<T> {
    if (!Id.safeParse(projectId).success) refuse("not_found");
    // Every writer of a tenant is serialized by the client's lock, so overlap is judged on settled history.
    return client.transaction(organizationId, async sql => {
      const state = createMemoryStore();
      const rows = async (query: Promise<unknown>) => [...(await query as unknown[])] as never;
      state.users = await rows(sql`select u.* from users u join memberships m on m.user_id = u.id where m.organization_id = ${organizationId}`);
      state.memberships = await rows(sql`select * from memberships where organization_id = ${organizationId}`);
      state.domainProjects = await rows(sql`select * from domain_projects where organization_id = ${organizationId}`);
      state.projectGrants = await rows(sql`select * from domain_project_grants where organization_id = ${organizationId}`);
      const actor = principalOf(state);
      const grants = resolveProjectGrants(state, actor, projectId);
      if (!grants.projectIds.includes(projectId) || !grants.permissions.includes(permission)) refuse("not_found");
      const visible = state.domainProjects.map(project => project.id)
        .filter(id => { const other = resolveProjectGrants(state, actor, id); return other.projectIds.includes(id) && other.permissions.includes(NEEDS.read); });
      return work({ sql, organizationId, projectId, actorId: actor.userId, visibleProjects: new Set(visible) });
    });
  }
  function principalOf(state: MemoryStore) {
    try { return currentPrincipal(state, subject, organizationId); }
    catch (error) { if (error instanceof AccessError) throw new HoldoutError("not_found"); throw error; }
  }

  // An absent study, another project's and another tenant's give the same answer.
  async function studyOf({ sql, organizationId, projectId }: Work, id: string): Promise<StudyRow> {
    const [row] = await sql<StudyRow[]>`select project_id, id, protocol, protocol_sha256, labels_sha256, parent_id, registered_by
      from domain_holdout_studies where organization_id = ${organizationId} and project_id = ${projectId} and id = ${id}`;
    return row ?? refuse("not_found");
  }
  const eventsOf = async ({ sql, organizationId, projectId }: Work, id: string) => [...await sql<EventRow[]>`select seq, project_id, study_id, event, actor_id,
    attempt_id, request_id, purpose, reproduces, status, reason, created_at from domain_holdout_events
    where organization_id = ${organizationId} and project_id = ${projectId} and study_id = ${id} order by seq`];
  const append = ({ sql, organizationId, projectId, actorId }: Work, studyId: string, event: string, fields: Partial<EventRow> = {}) =>
    sql`insert into domain_holdout_events ${sql({ organization_id: organizationId, project_id: projectId, study_id: studyId, event, actor_id: actorId,
      attempt_id: fields.attemptId ?? null, request_id: fields.requestId ?? null, purpose: fields.purpose ?? null, reproduces: fields.reproduces ?? null,
      status: fields.status ?? null, reason: fields.reason ?? null })}`;
  const open = (events: EventRow[]) => { if (events.some(e => e.event === "retired")) refuse("study_retired"); };

  /** Studies anywhere in the tenant that share an entity and a date with this one and were read before `before`. */
  async function overlappingReads({ sql, organizationId, visibleProjects }: Work, study: StudyRow, before: string | null) {
    const rows = await sql<{ projectId: string; id: string }[]>`select o.project_id, o.id from domain_holdout_studies s
      join domain_holdout_studies o on o.organization_id = s.organization_id and (o.project_id, o.id) <> (s.project_id, s.id)
        and o.cohort_entities && s.cohort_entities and o.cohort_from < s.cohort_to and s.cohort_from < o.cohort_to
      where s.organization_id = ${organizationId} and s.project_id = ${study.projectId} and s.id = ${study.id}
        and exists (select 1 from domain_holdout_events e where (e.organization_id, e.project_id, e.study_id, e.event) = (o.organization_id, o.project_id, o.id, 'labels_read')
          and (${before}::bigint is null or e.seq < ${before}::bigint)) order by o.project_id, o.id`;
    // The overlap always counts; a study in a project this reader cannot see is not named.
    return rows.map(row => visibleProjects.has(row.projectId) ? `${row.projectId}/${row.id}` : "a study in another project");
  }
  async function ancestorWasRead(context: Work, study: StudyRow) {
    for (let id = study.parentId; id !== null; id = (await studyOf(context, id)).parentId) {
      if ((await eventsOf(context, id)).some(e => e.event === "labels_read")) return true;
    }
    return false;
  }
  function holder(events: EventRow[]) {
    const of = (attemptId: string | null) => ({ read: events.some(e => e.event === "labels_read" && e.attemptId === attemptId),
      status: events.find(e => e.event === "outcome" && e.attemptId === attemptId)?.status ?? null });
    const row = events.find(e => e.event === "reserved" && e.purpose === "evaluation" && (of(e.attemptId).read || of(e.attemptId).status !== "cancelled"));
    return row && { attemptId: row.attemptId!, ...of(row.attemptId) };
  }

  return {
    /** Freeze a study. The same content again is harmless; anything else needs a new study that names its parent. */
    async register(projectId: string, input: { id: string; protocol: unknown; labels: unknown; parentId?: string | null }) {
      const id = Id.safeParse(input.id), protocol = HoldoutProtocol.safeParse(input.protocol), parentId = input.parentId ?? null;
      if (!id.success || !protocol.success || (parentId !== null && !Id.safeParse(parentId).success)) return refuse("protocol_invalid");
      let labels: string;
      try { labels = canonical(input.labels); } catch { return refuse("labels_invalid"); }
      const protocolSha256 = await holdoutProtocolDigest(protocol.data), labelsSha256 = await bytesDigest(new TextEncoder().encode(labels));
      return transaction(projectId, NEEDS.register, async context => {
        const { sql, actorId } = context, { cohort, attemptIds } = protocol.data;
        const [existing] = await sql<StudyRow[]>`select * from domain_holdout_studies where organization_id = ${organizationId} and project_id = ${projectId} and id = ${id.data}`;
        if (existing) {
          if (existing.protocolSha256 !== protocolSha256 || existing.labelsSha256 !== labelsSha256 || existing.registeredBy !== actorId || existing.parentId !== parentId) refuse("study_immutable");
          return { protocolSha256 };
        }
        if (parentId !== null) await studyOf(context, parentId);
        await sql`insert into domain_holdout_studies ${sql({ organization_id: organizationId, project_id: projectId, id: id.data, protocol: canonical(protocol.data),
          protocol_sha256: protocolSha256, labels_sha256: labelsSha256, cohort_entities: cohort.entities, cohort_from: cohort.from, cohort_to: cohort.to,
          attempt_ids: attemptIds, parent_id: parentId, registered_by: actorId })}`;
        await sql`insert into domain_holdout_labels ${sql({ organization_id: organizationId, project_id: projectId, study_id: id.data, labels })}`;
        await append(context, id.data, "registered");
        return { protocolSha256 };
      });
    },

    /** Reserve the one final evaluation, or a reproduction of a completed one. The same request again gets the first answer. */
    async reserve(projectId: string, studyId: string, input: { protocolSha256: string; attemptId: string; requestId: string; reproduces?: string | null }) {
      const reproduces = input.reproduces ?? null;
      if (![input.attemptId, input.requestId, ...(reproduces === null ? [] : [reproduces])].every(v => Id.safeParse(v).success) || !Digest.safeParse(input.protocolSha256).success) refuse("request_invalid");
      const asked = { attemptId: input.attemptId, purpose: reproduces === null ? "evaluation" : "reproduction", reproduces };
      return transaction(projectId, NEEDS.run, async context => {
        const study = await studyOf(context, studyId), events = await eventsOf(context, studyId);
        const answer = { ...asked, requestId: input.requestId, protocolSha256: study.protocolSha256 };
        const earlier = events.find(e => e.event === "reserved" && e.requestId === input.requestId);
        if (study.protocolSha256 !== input.protocolSha256) refuse(earlier ? "request_conflict" : "protocol_mismatch");
        if (earlier) {
          if (earlier.actorId !== context.actorId || earlier.attemptId !== asked.attemptId || earlier.reproduces !== reproduces) refuse("request_conflict");
          return { ...answer, delivery: "repeated" as const };
        }
        open(events);
        if (events.some(e => e.event === "reserved" && e.attemptId === asked.attemptId)) refuse("attempt_already_used");
        if (reproduces !== null) {
          if (!events.some(e => e.event === "outcome" && e.attemptId === reproduces && e.status === "completed")) refuse("original_not_completed");
        } else {
          if (!HoldoutProtocol.parse(JSON.parse(study.protocol)).attemptIds.includes(asked.attemptId)) refuse("attempt_not_declared");
          if (holder(events)) refuse("holdout_already_reserved");
        }
        await append(context, studyId, "reserved", { ...asked, requestId: input.requestId });
        return { ...answer, delivery: "first" as const };
      });
    },

    /** Commit the exposure, and only then read the labels. A crash in between still counts as exposure. */
    async readLabels(projectId: string, studyId: string, input: { attemptId: string; requestId: string }): Promise<unknown> {
      await transaction(projectId, NEEDS.run, async context => {
        await studyOf(context, studyId);
        const events = await eventsOf(context, studyId);
        open(events);
        if (!events.some(e => e.event === "reserved" && e.attemptId === input.attemptId && e.requestId === input.requestId && e.actorId === context.actorId)) refuse("no_reservation");
        if (events.some(e => e.event === "outcome" && e.attemptId === input.attemptId)) refuse("attempt_closed");
        await append(context, studyId, "labels_read", input);
      });
      return transaction(projectId, NEEDS.run, async context => {
        const study = await studyOf(context, studyId);
        const [row] = await context.sql<{ labels: string }[]>`select labels from domain_holdout_labels where organization_id = ${organizationId} and project_id = ${projectId} and study_id = ${studyId}`;
        if (!row || await bytesDigest(new TextEncoder().encode(row.labels)) !== study.labelsSha256) return refuse("labels_unavailable");
        return JSON.parse(row.labels) as unknown;
      });
    },

    /** Only the person who reserved closes an attempt, so nobody can cancel a colleague's and take the holdout. */
    async recordOutcome(projectId: string, studyId: string, input: { attemptId: string; status: string; reason?: string | null }) {
      const status = HoldoutOutcome.safeParse(input.status), reason = input.reason ?? null;
      if (!status.success || (status.data !== "completed" || reason !== null) && !Reason.safeParse(reason).success) return refuse("outcome_invalid");
      return transaction(projectId, NEEDS.run, async context => {
        await studyOf(context, studyId);
        const events = await eventsOf(context, studyId);
        if (!events.some(e => e.event === "reserved" && e.attemptId === input.attemptId && e.actorId === context.actorId)) refuse("no_reservation");
        if (events.some(e => e.event === "outcome" && e.attemptId === input.attemptId)) refuse("attempt_closed");
        if (status.data === "completed" && !events.some(e => e.event === "labels_read" && e.attemptId === input.attemptId)) refuse("completed_without_labels");
        await append(context, studyId, "outcome", { attemptId: input.attemptId, status: status.data, reason });
      });
    },

    /** A reviewer other than the registrant confirms that nothing in the tenant has read this cohort. */
    async approveFreshCohort(projectId: string, studyId: string) {
      return transaction(projectId, NEEDS.review, async context => {
        const study = await studyOf(context, studyId), events = await eventsOf(context, studyId);
        open(events);
        if (study.registeredBy === context.actorId) refuse("independent_reviewer_required");
        if (events.some(e => e.event === "labels_read")) refuse("cohort_already_read");
        if ((await overlappingReads(context, study, null)).length) refuse("cohort_not_fresh");
        await append(context, studyId, "cohort_approved");
      });
    },

    /** Stop further use and keep the reason. History and earlier answers stay readable. */
    async retire(projectId: string, studyId: string, reason: string) {
      if (!Reason.safeParse(reason).success) refuse("reason_required");
      return transaction(projectId, NEEDS.review, async context => {
        await studyOf(context, studyId);
        open(await eventsOf(context, studyId));
        await append(context, studyId, "retired", { reason });
      });
    },

    /** What an independent reviewer needs: the frozen protocol, every access and attempt, and whether the result can confirm. */
    async report(projectId: string, studyId: string) {
      return transaction(projectId, NEEDS.read, async context => {
        const study = await studyOf(context, studyId), events = await eventsOf(context, studyId);
        const protocol = HoldoutProtocol.parse(JSON.parse(study.protocol));
        const firstRead = events.find(e => e.event === "labels_read")?.seq ?? null;
        const reasons = (await overlappingReads(context, study, firstRead)).map(name => `overlapping_cohort_read:${name}`);
        if (protocol.priorExposure === "unknown") reasons.push("prior_exposure_unknown");
        else if (protocol.priorExposure.length) reasons.push("prior_exposure_declared");
        if (!events.some(e => e.event === "cohort_approved") && await ancestorWasRead(context, study)) reasons.push("adaptive_reuse_without_approval");
        const held = holder(events), retired = events.find(e => e.event === "retired");
        return {
          projectId, studyId, protocol, protocolSha256: study.protocolSha256, 
          // Few entities with simple labels can be guessed from a plain digest, so it is shown only once the labels were read.
          labelsSha256: firstRead === null ? null : study.labelsSha256, parentId: study.parentId, registeredBy: study.registeredBy,
          attempts: events.filter(e => e.event === "reserved").map(e => ({ attemptId: e.attemptId, requestId: e.requestId, purpose: e.purpose, reproduces: e.reproduces, actorId: e.actorId,
            status: events.find(o => o.event === "outcome" && o.attemptId === e.attemptId)?.status ?? "open",
            labelsRead: events.some(l => l.event === "labels_read" && l.attemptId === e.attemptId) })),
          history: events.map(e => ({ seq: e.seq, event: e.event, actorId: e.actorId, attemptId: e.attemptId, requestId: e.requestId, status: e.status, reason: e.reason, at: new Date(e.createdAt).toISOString() })),
          holdoutConsumed: held?.read ?? false, retiredReason: retired?.reason ?? null,
          classification: reasons.length ? "exploratory" as const : "confirmatory" as const, reasons,
          independentEvaluations: held?.status === "completed" && !reasons.length ? 1 : 0,
        };
      });
    },
  };
}
