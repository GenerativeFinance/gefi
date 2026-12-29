// The model-use register (#1543): who relies on which activated model version, for what, under which pre-registered
// thresholds, and whether its claims may still be shown. History is append-only; a status is always derived from it.
import { appendAuditEvent } from "@gefi/audit-events";
import { randomUUID } from "node:crypto";
import type { MemoryStore, ModelUseEventRow, ModelUseReleaseRow, ModelUseRow, Repository } from "@gefi/db";
import { authorize, digest, Digest, Id, Timestamp, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { OutputReceipt } from "@gefi/schemas/domain/manifests";
import { Capability, ModelVersion, type ModelDefinition } from "@gefi/schemas/domain/models";
import { z } from "zod";
import type { Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";
import { versionActivations, type ActivationRecord } from "./model-activations.js";
import { evaluateObservation, labelsDueAt, Observation, Thresholds, type Finding, type Trigger } from "./model-use-thresholds.js";

const text = z.string().trim().min(1).max(2048);
const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/);
const unique = (rows: { id: string }[]) => new Set(rows.map(row => row.id)).size === rows.length;
const SourceBaseline = z.object({ id: Id, sha256: Digest }).strict();

export const UseRequest = z.object({
  versionId: Id, capability: Capability, thresholdSetId: z.uuid(), claim: z.enum(["arithmetic", "predictive", "diagnostic"]),
  // The approved scope. Each entry must be a permitted use of the activation it rests on.
  approvedUses: z.array(z.string().trim().min(1).max(512)).min(1).max(8),
  materiality: z.object({ level: z.enum(["high", "medium", "low"]), rationale: text }).strict(),
  restrictions: z.array(z.object({ id: Id, statement: text }).strict()).max(16).refine(unique),
  decisionOwner: z.uuid(), developer: z.uuid(), validator: z.uuid(),
  exceptions: z.array(z.object({ id: Id, statement: text, approvedBy: z.uuid(), expiresAt: Timestamp }).strict()).max(16).refine(unique),
  dependencies: z.object({ upstreamUseIds: z.array(z.uuid()).max(16), downstream: z.array(z.object({ kind: Id, reference: text }).strict()).max(32) }).strict(),
  sources: z.array(SourceBaseline).min(1).max(32).refine(unique),
  fallbackUseId: z.uuid().nullable(),
}).strict();
type UseRecord = z.infer<typeof UseRequest>;
export const DecisionRequest = z.object({ observationId: z.uuid(), evidenceExpiresAt: Timestamp, nextReviewAt: Timestamp, statement: text }).strict();
type Decision = z.infer<typeof DecisionRequest> & { recordDigest: string; activationId: string };
export const RemediationRequest = z.object({ statement: text, sourceBaselines: z.array(SourceBaseline).max(32).refine(unique) }).strict();
export const ReleaseRequest = z.object({ receiptId: Id, claim: text, scheduledFor: Timestamp }).strict();

/** Whose fault reaches every use of the version in the project. The rest concern one use's own approval. */
const VERSION_WIDE: Trigger["kind"][] = ["labels_delayed", "distribution_shift", "revised_feed", "stale_inputs", "loss_limit_breached", "deterioration", "manual"];
type CaseBody = { triggers: Trigger[]; relation: "origin" | "same_version" | "depends_on"; originUseId: string; originCaseId: string };
type Status = "pending_validation" | "active" | "suspended" | "upstream_unavailable";

export class ModelUseRejected extends Error {
  constructor(public reason: string) { super("model_use_rejected"); }
}
const refuse = (reason: string): never => { throw new ModelUseRejected(reason); };

const recordOf = (use: ModelUseRow) => use.record as UseRecord;
const history = (state: MemoryStore, use: ModelUseRow) => state.modelUseEvents.filter(event => event.useId === use.id).sort((a, b) => a.sequence - b.sequence);
const last = (events: ModelUseEventRow[], ...kinds: string[]) => events.filter(event => kinds.includes(event.kind)).at(-1);
const openCase = (events: ModelUseEventRow[]) => {
  const suspended = last(events, "suspended");
  return suspended && !events.some(event => event.kind === "reinstated" && event.caseId === suspended.id) ? suspended : undefined;
};
const lastDecision = (events: ModelUseEventRow[]) => last(events, "validated", "reinstated");
/** The exceptions a decision depends on. One that had already lapsed was in front of the validator who made it. */
const lapsing = (use: ModelUseRow, decision: ModelUseEventRow) => recordOf(use).exceptions.filter(row => new Date(row.expiresAt) > decision.createdAt);
/** An open case about the version itself, rather than about one use's own approval or upstream. */
const versionSuspended = (events: ModelUseEventRow[]) => {
  const current = openCase(events);
  return !!current && events.filter(event => event.caseId === current.id && ["suspended", "trigger_added"].includes(event.kind))
    .some(event => (event.body as CaseBody).relation !== "depends_on" && (event.body as CaseBody).triggers.some(trigger => VERSION_WIDE.includes(trigger.kind)));
};
const thresholdsOf = (state: MemoryStore, use: ModelUseRow) => state.modelUseThresholds.find(row => row.id === use.thresholdSetId)!;

function statusOf(state: MemoryStore, use: ModelUseRow): Status {
  const events = history(state, use);
  if (openCase(events)) return "suspended";
  if (!lastDecision(events)) return "pending_validation";
  // A use can only name uses registered before it, so this ends.
  const upstream = recordOf(use).dependencies.upstreamUseIds.map(id => state.modelUses.find(row => row.id === id)!);
  return upstream.every(row => statusOf(state, row) === "active") ? "active" : "upstream_unavailable";
}

/**
 * Why a project may not start a new run of this version, or null. A fault of the version itself stops every run of it. Without
 * one, runs stop when no validated use is current any more: each has an open case, or its evidence or review date has passed.
 * A version that nobody registered a use for, or validated yet, depends on its activation alone. Reads only: opening the case
 * for a passed date stays with the register.
 */
export function versionUseStop(state: MemoryStore, scope: Scope, versionId: string, capability: string, now: Date) {
  const uses = state.modelUses.filter(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId &&
    row.versionId === scopedDomainId(scope.projectId, versionId)).map(use => ({ use, events: history(state, use) }));
  if (uses.some(({ events }) => versionSuspended(events))) return "model_version_suspended" as const;
  const validated = uses.filter(({ use, events }) => use.capability === capability && lastDecision(events));
  const current = validated.some(({ use, events }) => {
    const decision = lastDecision(events)!, { evidenceExpiresAt, nextReviewAt } = decision.body as Decision;
    const ends = [evidenceExpiresAt, nextReviewAt, ...lapsing(use, decision).map(row => row.expiresAt)];
    return !openCase(events) && ends.every(end => Date.parse(end) > now.getTime());
  });
  return validated.length && !current ? "model_use_not_current" as const : null;
}

/** The source hashes a new observation must match: those registered, then those a remediation accepted. */
function sourceBaselines(state: MemoryStore, use: ModelUseRow) {
  const baselines = new Map(recordOf(use).sources.map(source => [source.id, source.sha256]));
  for (const event of history(state, use)) {
    if (event.kind !== "remediated") continue;
    for (const source of (event.body as z.infer<typeof RemediationRequest>).sourceBaselines) baselines.set(source.id, source.sha256);
  }
  return baselines;
}

export function createModelUses(repository: Repository, principal: VerifiedDomainPrincipal, services: {
  resolveGrants: DomainGrants; resolveDefinition(id: string): ModelDefinition | undefined; now?: () => Date;
}) {
  if (repository.kind !== "postgres") throw new Error("model_use_storage_required");
  const domain = createDomainAccess(repository, principal, services.resolveGrants);
  const clock = services.now ?? (() => new Date());

  type Context = { state: MemoryStore; scope: Scope; access: Admission; actor: Principal; now: Date };
  /**
   * Every operation first opens the cases that time or a revoked activation has made due, then does its own work. A
   * refusal is thrown after the commit, so those cases are kept; `work` therefore refuses only before it writes.
   */
  const operation = async <T>(scope: Scope, permissions: string[], work: (context: Context) => Promise<T>) => {
    const settled = await domain(async (state, access, actor) => {
      for (const permission of ["models:read", ...permissions]) authorize(access, scope, permission);
      const context = { state, scope, access, actor, now: clock() };
      await settle(context);
      try { return { value: await work(context) }; } catch (error) {
        if (error instanceof ModelUseRejected) return { refused: error };
        throw error;
      }
    }, scope.projectId);
    if ("refused" in settled) throw settled.refused;
    return settled.value as T;
  };

  const usesOf = ({ state, scope }: Context) => state.modelUses.filter(row => row.organizationId === scope.tenantId && row.projectId === scope.projectId);
  const find = (context: Context, useId: string) => {
    const use = usesOf(context).find(row => row.id === useId);
    if (!use) throw new Error("not_found");
    return use;
  };
  const identity = ({ scope, now }: Context) => ({ id: randomUUID(), organizationId: scope.tenantId, projectId: scope.projectId, createdAt: now });

  /** Audit payloads carry identifiers only: reasons, people and restrictions stay in the register. */
  const audit = (context: Context, actorId: string | null, kind: string, useId: string, payload: Record<string, unknown>) =>
    appendAuditEvent(context.state, { organizationId: context.scope.tenantId, actorId, kind: `models.use.${kind}`,
      subjectType: "model_use", subjectId: useId, payload, createdAt: context.now });

  function append(context: Context, use: ModelUseRow, kind: string, actorId: string | null, body: Record<string, unknown>,
    links: { caseId?: string; observationId?: string } = {}) {
    const base = identity(context);
    const event: ModelUseEventRow = { ...base, useId: use.id, sequence: history(context.state, use).length + 1, kind, actorId, body,
      caseId: kind === "suspended" ? base.id : links.caseId ?? null, observationId: links.observationId ?? null };
    context.state.modelUseEvents.push(event);
    audit(context, actorId, kind, use.id, { eventId: event.id, caseId: event.caseId, observationId: event.observationId });
    return event;
  }

  /** Suspend a use, everything the same fault reaches, and every release of theirs that is still waiting. */
  function suspend(context: Context, origin: ModelUseRow, triggers: Trigger[], actorId: string | null, observationId?: string) {
    const { state } = context;
    const invalidate = (use: ModelUseRow, caseId: string) => {
      for (const release of state.modelUseReleases) {
        if (release.useId !== use.id || state.modelUseReleaseOutcomes.some(row => row.releaseId === release.id)) continue;
        state.modelUseReleaseOutcomes.push({ ...identity(context), releaseId: release.id, outcome: "invalidated", caseId, actorId });
        audit(context, actorId, "release_invalidated", use.id, { releaseId: release.id, caseId });
      }
    };
    const existing = openCase(history(state, origin));
    let caseId = existing?.id;
    if (existing) append(context, origin, "trigger_added", actorId, { triggers }, { caseId: existing.id, observationId });
    else {
      const event = append(context, origin, "suspended", actorId, {}, { observationId });
      event.body = { triggers, relation: "origin", originUseId: origin.id, originCaseId: event.id } satisfies CaseBody;
      caseId = event.id;
      invalidate(origin, event.id);
    }
    const reached = new Map<string, CaseBody["relation"]>([[origin.id, "origin"]]);
    if (triggers.some(trigger => VERSION_WIDE.includes(trigger.kind))) {
      for (const use of usesOf(context)) if (use.versionId === origin.versionId && use.id !== origin.id) reached.set(use.id, "same_version");
    }
    for (let grown = true; grown;) {
      grown = false;
      for (const use of usesOf(context)) {
        if (reached.has(use.id) || !recordOf(use).dependencies.upstreamUseIds.some(id => reached.has(id))) continue;
        reached.set(use.id, "depends_on");
        grown = true;
      }
    }
    for (const [useId, relation] of reached) {
      const use = find(context, useId), events = history(state, use);
      // A use nobody has validated shows no claim yet, and its validation is refused while this case is open.
      if (relation === "origin" || openCase(events) || !lastDecision(events)) continue;
      const event = append(context, use, "suspended", null, { triggers, relation, originUseId: origin.id, originCaseId: caseId! } satisfies CaseBody);
      invalidate(use, event.id);
    }
    return caseId!;
  }

  async function activationsOf({ state, scope }: Context, versionId: string) {
    const row = state.registryModelVersions.find(candidate => candidate.id === versionId && candidate.projectId === scope.projectId);
    if (!row) throw new Error("not_found");
    const version = ModelVersion.parse(row.body);
    return versionActivations(state, scope, services.resolveDefinition(version.definitionId), version);
  }
  /** An activation, still active, whose permitted uses cover the whole approved scope. */
  async function coveringActivation(context: Context, versionId: string, capability: string, approvedUses: string[]) {
    const active = (await activationsOf(context, versionId)).filter(view => view.status === "active" && view.capability === capability);
    if (!active.length) return refuse("activation_unavailable");
    const covering = active.find(view => approvedUses.every(use => (view.record as ActivationRecord).permittedUse.includes(use)));
    return covering ?? refuse("use_outside_activation");
  }

  async function settle(context: Context) {
    const { state, now } = context;
    for (const use of usesOf(context)) {
      const events = history(state, use), decision = lastDecision(events);
      if (!decision || openCase(events)) continue;
      const body = decision.body as Decision, triggers: Trigger[] = [];
      if (Date.parse(body.evidenceExpiresAt) <= now.getTime()) triggers.push({ kind: "evidence_expired", detail: { expiredAt: body.evidenceExpiresAt } });
      if (Date.parse(body.nextReviewAt) <= now.getTime()) triggers.push({ kind: "review_missed", detail: { dueAt: body.nextReviewAt } });
      for (const exception of lapsing(use, decision)) {
        if (new Date(exception.expiresAt) <= now) triggers.push({ kind: "exception_expired", detail: { exceptionId: exception.id, expiredAt: exception.expiresAt } });
      }
      const activation = (await activationsOf(context, use.versionId)).find(view => view.activationId === body.activationId);
      if (activation?.status !== "active") triggers.push({ kind: "activation_inactive", detail: { activationId: body.activationId, reason: activation?.reason ?? null } });
      const thresholds = Thresholds.parse(thresholdsOf(state, use).record);
      const observations = state.modelUseObservations.filter(row => row.useId === use.id && row.createdAt > decision.createdAt);
      const observed = (row: typeof observations[number]) => (row.record as { observation: Observation }).observation;
      for (const missing of observations.filter(row => observed(row).labelCount === 0)) {
        const due = labelsDueAt(thresholds, missing.windowTo.toISOString());
        if (!due || due > now || observations.some(row => observed(row).labelCount > 0 && row.windowFrom <= missing.windowFrom && row.windowTo >= missing.windowTo)) continue;
        triggers.push({ kind: "labels_delayed", detail: { dueAt: due.toISOString(), observationId: missing.id } });
      }
      if (triggers.length) suspend(context, use, triggers, null);
    }
  }

  /** The checks a validation and a reinstatement share. */
  async function decide(context: Context, use: ModelUseRow, kind: "validated" | "reinstated", input: z.infer<typeof DecisionRequest>, caseId?: string) {
    const { state, actor, now } = context;
    const expires = Date.parse(input.evidenceExpiresAt), review = Date.parse(input.nextReviewAt);
    if (expires <= now.getTime() || review <= now.getTime() || review > expires) return refuse("validity_dates_invalid");
    const observations = state.modelUseObservations.filter(row => row.useId === use.id);
    const evidence = observations.find(row => row.id === input.observationId);
    if (!evidence) throw new Error("not_found");
    if (evidence.outcome !== "within_thresholds") return refuse(`evidence_${evidence.outcome}`);
    if (observations.some(row => row.createdAt > evidence.createdAt)) return refuse("evidence_superseded");
    if (history(state, use).some(event => ["validated", "reinstated"].includes(event.kind) && event.observationId === evidence.id)) return refuse("evidence_already_used");
    const activation = await coveringActivation(context, use.versionId, use.capability, recordOf(use).approvedUses);
    append(context, use, kind, actor.userId, { ...input, recordDigest: use.recordDigest, activationId: activation.activationId } satisfies Decision,
      { caseId, observationId: evidence.id });
  }

  const releaseView = (state: MemoryStore, release: ModelUseReleaseRow) => {
    const outcome = state.modelUseReleaseOutcomes.find(row => row.releaseId === release.id);
    return { releaseId: release.id, useId: release.useId, receiptId: release.receiptId.slice(release.projectId.length + 1), claim: release.claimText,
      scheduledFor: release.scheduledFor.toISOString(), status: (outcome?.outcome ?? "scheduled") as "scheduled" | "released" | "invalidated",
      caseId: outcome?.caseId ?? null, decidedAt: outcome?.createdAt.toISOString() ?? null };
  };

  function view(context: Context, use: ModelUseRow) {
    const { state, scope, access, now } = context;
    const events = history(state, use), decision = lastDecision(events), current = decision?.body as Decision | undefined;
    const summary = { useId: use.id, versionId: use.versionId.slice(scope.projectId.length + 1), modelClass: use.modelClass, claim: use.claim,
      status: statusOf(state, use), outOfScopeFlags: events.filter(event => event.kind === "out_of_scope").length,
      evidenceExpiresAt: current?.evidenceExpiresAt ?? null };
    // People, restrictions, exceptions, reasons and evidence follow the evidence:read boundary of version detail.
    if (!access.permissions.includes("evidence:read")) return { ...summary, detail: null };
    const thresholds = thresholdsOf(state, use);
    return { ...summary, detail: {
      record: recordOf(use), recordDigest: use.recordDigest, registeredBy: use.registeredBy, registeredAt: use.createdAt.toISOString(),
      validatedBy: decision?.actorId ?? null, validatedAt: decision?.createdAt.toISOString() ?? null,
      nextReviewAt: current?.nextReviewAt ?? null, reviewOverdue: !!current && Date.parse(current.nextReviewAt) <= now.getTime(),
      thresholds: { id: thresholds.id, setVersion: thresholds.setVersion, recordDigest: thresholds.recordDigest, registeredAt: thresholds.createdAt.toISOString() },
      observations: state.modelUseObservations.filter(row => row.useId === use.id).map(row => ({ observationId: row.id, outcome: row.outcome,
        recordDigest: row.recordDigest, recordedBy: row.recordedBy, createdAt: row.createdAt.toISOString(), ...(row.record as { observation: Observation; findings: Finding[] }) })),
      history: events.map(event => ({ eventId: event.id, sequence: event.sequence, kind: event.kind, caseId: event.caseId, actorId: event.actorId,
        observationId: event.observationId, body: event.body as Record<string, unknown>, createdAt: event.createdAt.toISOString() })),
      releases: state.modelUseReleases.filter(row => row.useId === use.id).map(row => releaseView(state, row)),
    } };
  }

  /** The newest released result of an active use, with everything needed to trace it. */
  function presentation(context: Context, use: ModelUseRow) {
    const { state, scope } = context;
    const release = state.modelUseReleases.map(row => ({ row, outcome: state.modelUseReleaseOutcomes.find(item => item.releaseId === row.id) }))
      .filter(item => item.row.useId === use.id && item.outcome?.outcome === "released")
      .sort((a, b) => b.outcome!.createdAt.getTime() - a.outcome!.createdAt.getTime())[0];
    if (!release) return undefined;
    const receipt = OutputReceipt.parse(state.runOutputs.find(row => row.id === release.row.receiptId)!.receipt);
    const events = history(state, use), decision = lastDecision(events)!, body = decision.body as Decision;
    const version = ModelVersion.parse(state.registryModelVersions.find(row => row.id === use.versionId)!.body);
    return {
      claim: release.row.claimText,
      // A model's number is never shown as an observation: arithmetic is calculated, everything else is estimated.
      valueKind: use.claim === "arithmetic" ? "calculated" as const : use.claim === "predictive" ? "estimated" as const : "generated" as const,
      provenance: { useId: use.id, useRecordDigest: use.recordDigest, versionId: version.id, engineSha256: version.engine.sha256,
        activationId: body.activationId, thresholdSetDigest: thresholdsOf(state, use).recordDigest, observationId: body.observationId,
        validatedAt: decision.createdAt.toISOString(), evidenceExpiresAt: body.evidenceExpiresAt, releaseId: release.row.id,
        releasedAt: release.outcome!.createdAt.toISOString(), receiptId: receipt.id, attemptId: receipt.attemptId, manifestId: receipt.manifestId,
        artifactSha256: receipt.artifact.sha256, dissentCount: events.filter(event => event.kind === "dissent").length,
        projectId: scope.projectId },
    };
  }

  return {
    registerThresholds(scope: Scope, raw: unknown) {
      const input = Thresholds.parse(raw);
      return operation(scope, ["models:write"], async context => {
        const { state, actor } = context;
        const recordDigest = await digest("model-use-thresholds-v1", { scope, record: input });
        const sets = state.modelUseThresholds.filter(row => row.projectId === scope.projectId && row.modelClass === input.modelClass);
        const row = sets.find(candidate => candidate.recordDigest === recordDigest) ?? { ...identity(context), modelClass: input.modelClass,
          setVersion: sets.length + 1, record: input, recordDigest, registeredBy: actor.userId };
        if (!sets.includes(row)) state.modelUseThresholds.push(row);
        return { thresholdSetId: row.id, modelClass: row.modelClass, setVersion: row.setVersion, recordDigest, registeredAt: row.createdAt.toISOString() };
      });
    },

    register(scope: Scope, rawKey: string, raw: unknown) {
      const key = Key.parse(rawKey), input = UseRequest.parse(raw);
      return operation(scope, ["evidence:read", "models:write"], async context => {
        const { state, actor } = context;
        const inputHash = await digest("model-use-request-v1", { scope, ...input });
        const prior = state.modelUses.find(row => row.registeredBy === actor.userId && row.idempotencyKey === key);
        if (prior) {
          if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
          return view(context, prior);
        }
        const thresholds = state.modelUseThresholds.find(row => row.id === input.thresholdSetId && row.projectId === scope.projectId);
        if (!thresholds) return refuse("thresholds_not_registered");
        const supported = { arithmetic: [["financial_reconciliation"], ["deterministic"]], predictive: [["predictive_evaluation", "strategy_backtesting"], ["prediction"]],
          diagnostic: [["generative_diagnostics"], ["generative", "narrative"]] }[input.claim];
        if (!supported[0]!.includes(thresholds.modelClass) || !supported[1]!.includes(input.capability)) return refuse("claim_not_supported");
        const member = (id: string) => state.memberships.some(row => row.userId === id && row.organizationId === scope.tenantId) &&
          state.users.some(row => row.id === id && !row.disabledAt);
        if (![input.decisionOwner, input.developer, input.validator, ...input.exceptions.map(row => row.approvedBy)].every(member)) return refuse("person_not_a_member");
        if ([input.developer, input.decisionOwner, actor.userId].includes(input.validator)) return refuse("validator_not_independent");
        const versionId = scopedDomainId(scope.projectId, input.versionId);
        for (const id of input.dependencies.upstreamUseIds) find(context, id);
        if (input.fallbackUseId) {
          const fallback = find(context, input.fallbackUseId);
          if (fallback.versionId === versionId || fallback.claim !== input.claim ||
            !input.approvedUses.every(use => recordOf(fallback).approvedUses.includes(use))) return refuse("fallback_not_eligible");
        }
        const activation = await coveringActivation(context, versionId, input.capability, input.approvedUses);
        const use: ModelUseRow = { ...identity(context), versionId, activationId: activation.activationId, capability: input.capability,
          thresholdSetId: thresholds.id, modelClass: thresholds.modelClass, claim: input.claim, materiality: input.materiality.level,
          decisionOwner: input.decisionOwner, developer: input.developer, validator: input.validator, record: input,
          recordDigest: await digest("model-use-record-v1", { scope, thresholdSetDigest: thresholds.recordDigest, activationId: activation.activationId, record: input }),
          registeredBy: actor.userId, idempotencyKey: key, inputHash };
        state.modelUses.push(use);
        audit(context, actor.userId, "registered", use.id, { recordDigest: use.recordDigest, thresholdSetId: thresholds.id });
        return view(context, use);
      });
    },

    /** The named independent validator approves the record, or renews it on new evidence before the old expires. */
    validate(scope: Scope, useId: string, raw: unknown) {
      const input = DecisionRequest.parse(raw);
      return operation(scope, ["evidence:read", "results:review"], async context => {
        const { state, actor } = context, use = find(context, useId);
        if (actor.userId !== use.validator) return refuse("named_validator_required");
        if (openCase(history(state, use))) return refuse("reinstatement_required");
        if (usesOf(context).some(row => row.versionId === use.versionId && versionSuspended(history(state, row)))) return refuse("version_suspended");
        if (!recordOf(use).dependencies.upstreamUseIds.every(id => statusOf(state, find(context, id)) === "active")) return refuse("upstream_unavailable");
        await decide(context, use, "validated", input);
        return view(context, use);
      });
    },

    observe(scope: Scope, useId: string, rawKey: string, raw: unknown) {
      const key = Key.parse(rawKey), observation = Observation.parse(raw);
      return operation(scope, ["evidence:read", "evidence:write"], async context => {
        const { state, actor, now } = context, use = find(context, useId);
        const inputHash = await digest("model-use-observation-request-v1", { scope, useId, observation });
        const describe = (row: MemoryStore["modelUseObservations"][number]) => ({ observationId: row.id, outcome: row.outcome,
          findings: (row.record as { findings: Finding[] }).findings,
          caseId: history(state, use).find(event => event.observationId === row.id && ["suspended", "trigger_added"].includes(event.kind))?.caseId ?? null });
        const prior = state.modelUseObservations.find(row => row.useId === use.id && row.idempotencyKey === key);
        if (prior) {
          if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
          return describe(prior);
        }
        const thresholds = thresholdsOf(state, use), windowFrom = new Date(observation.window.from), windowTo = new Date(observation.window.to);
        if (windowFrom < thresholds.createdAt) return refuse("thresholds_registered_after_observation");
        if (windowTo > now) return refuse("observation_window_open");
        const { outcome, findings, triggers } = evaluateObservation(Thresholds.parse(thresholds.record), sourceBaselines(state, use), observation, now);
        const record = { observation, findings };
        const row = { ...identity(context), useId: use.id, thresholdSetId: thresholds.id, windowFrom, windowTo, outcome, record,
          recordDigest: await digest("model-use-observation-v1", { scope, useId, thresholdSetDigest: thresholds.recordDigest, outcome, record }),
          recordedBy: actor.userId, idempotencyKey: key, inputHash };
        state.modelUseObservations.push(row);
        audit(context, actor.userId, "observed", use.id, { observationId: row.id, outcome });
        // Before the first validation there is no claim to suspend; the outcome alone blocks the validation.
        if (triggers.length && lastDecision(history(state, use))) suspend(context, use, triggers, actor.userId, row.id);
        return describe(row);
      });
    },

    /** A person withdraws the claim without waiting for a threshold. */
    suspend(scope: Scope, useId: string, raw: unknown) {
      const { reason } = z.object({ reason: text }).strict().parse(raw);
      return operation(scope, ["evidence:read", "models:write"], async context => {
        const use = find(context, useId);
        if (!lastDecision(history(context.state, use))) return refuse("use_not_validated");
        suspend(context, use, [{ kind: "manual", detail: { reason } }], context.actor.userId);
        return view(context, use);
      });
    },

    remediate(scope: Scope, useId: string, raw: unknown) {
      const input = RemediationRequest.parse(raw);
      return operation(scope, ["evidence:read", "models:write"], async context => {
        const use = find(context, useId), current = openCase(history(context.state, use));
        if (!current) return refuse("use_not_suspended");
        if (input.sourceBaselines.some(source => !recordOf(use).sources.some(row => row.id === source.id))) return refuse("source_not_registered");
        append(context, use, "remediated", context.actor.userId, input, { caseId: current.id });
        return view(context, use);
      });
    },

    reinstate(scope: Scope, useId: string, raw: unknown) {
      const input = DecisionRequest.parse(raw);
      return operation(scope, ["evidence:read", "results:review"], async context => {
        const { state, actor } = context, use = find(context, useId), events = history(state, use), current = openCase(events);
        if (!current) return refuse("use_not_suspended");
        const chain = events.filter(event => event.caseId === current.id);
        const lastTrigger = last(chain, "suspended", "trigger_added")!;
        const remediation = last(chain, "remediated");
        if (!remediation || remediation.sequence < lastTrigger.sequence) return refuse("remediation_required");
        const evidence = state.modelUseObservations.find(row => row.id === input.observationId && row.useId === use.id);
        if (!evidence) throw new Error("not_found");
        if (evidence.createdAt <= remediation.createdAt || evidence.windowTo <= lastTrigger.createdAt) return refuse("new_evidence_required");
        const involved = [use.developer, use.decisionOwner, use.registeredBy, use.validator, evidence.recordedBy,
          ...chain.filter(event => event.kind === "remediated").map(event => event.actorId)];
        if (involved.includes(actor.userId)) return refuse("separate_validator_required");
        const { relation, originCaseId } = current.body as CaseBody;
        if (relation !== "origin" && !state.modelUseEvents.some(event => event.kind === "reinstated" && event.caseId === originCaseId)) return refuse("origin_case_open");
        await decide(context, use, "reinstated", input, current.id);
        return view(context, use);
      });
    },

    /** An objection is kept beside the decision it disputes and is counted wherever the claim is shown. */
    dissent(scope: Scope, useId: string, raw: unknown) {
      const { statement } = z.object({ statement: text }).strict().parse(raw);
      return operation(scope, ["evidence:read"], async context => {
        const use = find(context, useId);
        append(context, use, "dissent", context.actor.userId, { statement }, { caseId: openCase(history(context.state, use))?.id });
        return view(context, use);
      });
    },

    scheduleRelease(scope: Scope, useId: string, rawKey: string, raw: unknown) {
      const key = Key.parse(rawKey), input = ReleaseRequest.parse(raw);
      return operation(scope, ["evidence:read", "evidence:publish"], async context => {
        const { state, actor } = context, use = find(context, useId);
        const inputHash = await digest("model-use-release-request-v1", { scope, useId, ...input });
        const prior = state.modelUseReleases.find(row => row.scheduledBy === actor.userId && row.idempotencyKey === key);
        if (prior) {
          if (prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
          return releaseView(state, prior);
        }
        if (statusOf(state, use) !== "active") return refuse("use_not_active");
        const receiptId = scopedDomainId(scope.projectId, input.receiptId);
        const output = state.runOutputs.find(row => row.id === receiptId && row.projectId === scope.projectId);
        if (!output || scopedDomainId(scope.projectId, OutputReceipt.parse(output.receipt).modelVersionId) !== use.versionId) return refuse("receipt_of_another_version");
        const release: ModelUseReleaseRow = { ...identity(context), useId: use.id, receiptId, claimText: input.claim, scheduledFor: new Date(input.scheduledFor),
          scheduledBy: actor.userId, idempotencyKey: key, inputHash };
        state.modelUseReleases.push(release);
        audit(context, actor.userId, "release_scheduled", use.id, { releaseId: release.id });
        return releaseView(state, release);
      });
    },

    /** Runs a due release. One whose use was suspended meanwhile comes back `invalidated`, never `released`. */
    release(scope: Scope, releaseId: string) {
      return operation(scope, ["evidence:read", "evidence:publish"], async context => {
        const { state, actor, now } = context;
        const release = state.modelUseReleases.find(row => row.id === releaseId && row.projectId === scope.projectId);
        if (!release) throw new Error("not_found");
        if (!state.modelUseReleaseOutcomes.some(row => row.releaseId === release.id)) {
          if (release.scheduledFor > now) return refuse("release_not_due");
          if (statusOf(state, find(context, release.useId)) !== "active") return refuse("use_not_active");
          state.modelUseReleaseOutcomes.push({ ...identity(context), releaseId: release.id, outcome: "released", caseId: null, actorId: actor.userId });
          audit(context, actor.userId, "released", release.useId, { releaseId: release.id });
        }
        return releaseView(state, release);
      });
    },

    /**
     * What a reader may see for one purpose. A purpose outside the approved scope is recorded and refused with no hint of
     * what is approved. A suspended use shows its approved fallback, labelled as one, or nothing.
     */
    present(scope: Scope, useId: string, raw: unknown) {
      const { requestedUse } = z.object({ requestedUse: z.string().trim().min(1).max(512) }).strict().parse(raw);
      return operation(scope, [], async context => {
        const { state, actor } = context, use = find(context, useId);
        if (!recordOf(use).approvedUses.includes(requestedUse)) {
          const flag = history(state, use).find(event => event.kind === "out_of_scope" && event.actorId === actor.userId &&
            (event.body as { requestedUse: string }).requestedUse === requestedUse) ?? append(context, use, "out_of_scope", actor.userId, { requestedUse });
          return { status: "out_of_scope" as const, flagId: flag.id };
        }
        const status = statusOf(state, use);
        if (status === "active") {
          const result = presentation(context, use);
          return result ? { status: "current" as const, ...result } : { status: "withheld" as const, reason: "no_released_result" };
        }
        const fallbackId = recordOf(use).fallbackUseId;
        const fallback = status !== "pending_validation" && fallbackId ? find(context, fallbackId) : undefined;
        const result = fallback && statusOf(state, fallback) === "active" ? presentation(context, fallback) : undefined;
        return result ? { status: "fallback" as const, reason: status, replacedUseId: use.id, ...result } : { status: "withheld" as const, reason: status };
      });
    },

    inspect: (scope: Scope, useId: string) => operation(scope, [], async context => view(context, find(context, useId))),
    list: (scope: Scope) => operation(scope, [], async context => usesOf(context).map(use => ({ ...view(context, use), detail: undefined }))),
  };
}
