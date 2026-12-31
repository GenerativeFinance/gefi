// Saved scenario comparisons of one model version (#2310): what to run, and how far it came. Served by scenario-comparison-routes.ts.
// The record keeps the typed inputs and changes and points at runs. It copies no result: figures are read from the run itself.
// Each slot has one key, and executeValuation stores one run for each person and key. So a slot whose end is unknown is asked for
// again with the same key, and a run that was stored comes back without a second calculation.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository, ScenarioComparisonRow } from "@gefi/db";
import { authorize, bytesDigest, canonical, digest, Digest, Id, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";
import { MODEL_RUN_ERRORS, MODEL_RUN_STATUSES } from "@gefi/schemas/domain/model-contract";
import { ModelVersion, type ModelDefinition } from "@gefi/schemas/domain/models";
import { z } from "zod";
import { AccessError, type Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";
import { requireDataBinding } from "./run-input-origin.js";
import { inputShape, type ValuationProducers } from "./valuation-producer.js";
import { executeValuation, valuationAvailability } from "./valuation-runs.js";

export const COMPARISON_LIMITS = { variants: 4, changes: 8, name: 60, comparisons: 100, revisions: 20, projectBytes: 16 * 1024 * 1024 } as const;
/** A run may take 10 seconds. After this time a slot that was started and never ended can be claimed again. */
const CLAIM_MS = 60_000;

const Name = z.string().trim().min(1).max(COMPARISON_LIMITS.name).regex(/^[^\p{C}]*$/u);
const Path = z.string().max(512).regex(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/);
const Change = z.strictObject({ path: Path, value: z.union([z.string().max(1000), z.number(), z.boolean()]) });
const SlotId = z.string().regex(/^(base|s[1-9][0-9]{0,3})$/);
const Plan = z.strictObject({
  name: Name, versionId: Id, modelId: z.uuid(), modelVersion: z.number().int().positive().safe(), input: z.record(z.string(), z.json()),
  /** In a revision, a scenario that names its earlier slot keeps it. Any other scenario gets a slot that was never used. */
  variants: z.array(z.strictObject({ slotId: SlotId.optional(), name: Name, changes: z.array(Change).min(1).max(COMPARISON_LIMITS.changes) })).min(1).max(COMPARISON_LIMITS.variants),
});
const Revision = z.strictObject({ expectedRevision: z.number().int().positive(), plan: Plan });
const Resume = z.strictObject({ revision: z.number().int().positive(), retryFailed: z.boolean().default(false) });
type Plan = z.infer<typeof Plan>;

const Slot = z.strictObject({ id: SlotId, name: Name, changes: z.array(Change), inputSha256: Digest, requestDigest: Digest });
const Definition = z.strictObject({
  revision: z.number().int().positive(), name: Name, versionId: Id, modelId: z.uuid(), modelVersion: z.number().int().positive(), modelSnapshotDigest: Digest.nullable(),
  catalogue: z.strictObject({ definitionId: Id, tag: z.string(), sourceDigest: Digest, configurationSha256: Digest }),
  /** A changed input matches no stored dataset, so only typed inputs are compared. The empty list says so in the record. */
  datasets: z.array(z.never()), input: z.record(z.string(), z.json()), slots: z.array(Slot).min(2),
});
type Definition = z.infer<typeof Definition>;
const Started = z.strictObject({ operation: Digest, slotId: SlotId, revision: z.number().int(), attempt: z.number().int().positive() });
const Settled = Started.extend({ runId: Digest, attemptId: z.uuid(), manifestId: Digest, status: z.enum(MODEL_RUN_STATUSES), reason: z.string(),
  receiptId: z.uuid().nullable(), artifactSha256: Digest.nullable() });
const Stopped = Started.extend({ reason: z.string() });

const STATES = { passed: "completed", inconclusive: "failed", failed: "failed", blocked: "withheld" } as const;
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };

export const comparisonDigest = (row: Pick<ScenarioComparisonRow, "projectId" | "comparisonId" | "sequence" | "kind" | "record" | "previousDigest" | "actorId" | "createdAt">) =>
  digest("scenario-comparison-v1", { projectId: row.projectId, comparisonId: row.comparisonId, sequence: row.sequence, kind: row.kind, record: row.record,
    previousDigest: row.previousDigest, actorId: row.actorId, createdAt: row.createdAt.toISOString() });

/** Sets one value that the input already has. A list, a group or a value of another type is refused, and nothing is added. */
function changed(input: Plan["input"], changes: z.infer<typeof Change>[]) {
  const next = structuredClone(input);
  for (const { path, value } of changes) {
    const parts = path.split("."), last = parts.pop()!;
    let place: unknown = next;
    for (const part of parts) place = place !== null && typeof place === "object" && Object.hasOwn(place, part) ? (place as Record<string, unknown>)[part] : null;
    if (place === null || typeof place !== "object" || !Object.hasOwn(place, last) || typeof (place as Record<string, unknown>)[last] !== typeof value) throw new Error("comparison_change_unknown");
    (place as Record<string, unknown>)[last] = value;
  }
  return next;
}
const sameName = (name: string) => name.normalize("NFKC").toLowerCase();
const requestOf = ({ modelId, modelVersion }: Pick<Plan, "modelId" | "modelVersion">, input: Plan["input"]) => ({ modelId, modelVersion, input, proofRequired: false });
const inputOf = (definition: Definition, slot: Definition["slots"][number]) => changed(definition.input, slot.changes);

export function createScenarioComparisons(repository: Repository, principal: Principal, producers: ValuationProducers | undefined,
  resolveDefinition: (id: string) => ModelDefinition | undefined, clock: () => Date = () => new Date()) {
  const { organizationId } = principal, access = createDomainAccess(repository, principal, resolveProjectGrants);
  const scopeOf = (projectId: string): Scope => ({ tenantId: organizationId, projectId: Id.parse(projectId) });

  const run = <T>(projectId: string, permissions: readonly string[], work: (tx: Tx) => Promise<T>) => {
    const scope = scopeOf(projectId);
    return access(async (state, admission, actor) => {
      for (const permission of permissions) authorize(admission, scope, permission);
      return work({ state, access: admission, actor, now: clock() });
    }, projectId);
  };
  const READ = ["models:read", "runs:read"] as const, WRITE = [...READ, "runs:write"] as const;

  /** The history of one comparison. Every digest and link is computed again, so a changed row is never read as a comparison. */
  async function history(state: MemoryStore, projectId: string, comparisonId: string) {
    const rows = state.scenarioComparisonRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId && row.comparisonId === comparisonId)
      .sort((a, b) => a.sequence - b.sequence);
    if (!rows.length) throw new AccessError(404, "not_found");
    if (rows.some(row => row.record === null)) throw new Error("comparison_content_deleted");
    let previous: string | null = null;
    for (const [index, row] of rows.entries()) {
      if (row.sequence !== index + 1 || row.previousDigest !== previous || await comparisonDigest(row) !== row.recordDigest) throw new Error("comparison_history_changed");
      previous = row.recordDigest;
    }
    const definitions = rows.filter(row => row.kind === "definition").map(row => Definition.parse(row.record));
    return { rows, definitions, definition: definitions.at(-1)!, ownerId: rows[0]!.actorId };
  }
  type History = Awaited<ReturnType<typeof history>>;

  /** The same slot with the same inputs, model revision and engine is the same operation, also in a later revision. */
  const operationOf = ({ rows, definition }: History, slot: Definition["slots"][number], attempt: number) => digest("scenario-comparison-operation-v1",
    { comparisonId: rows[0]!.comparisonId, slotId: slot.id, requestDigest: slot.requestDigest, sourceDigest: definition.catalogue.sourceDigest, attempt });

  async function progress(log: History, slot: Definition["slots"][number], now: Date) {
    for (let attempt = 1, last = null as { attempt: number; operation: string; run: z.infer<typeof Settled> } | null; ; attempt++) {
      const operation = await operationOf(log, slot, attempt), steps = log.rows.filter(row => row.kind !== "definition" && (row.record as { operation: string }).operation === operation), end = steps.at(-1);
      if (!end) return last ? { state: STATES[last.run.status], attempt: last.attempt, operation: last.operation, run: last.run, reason: null }
        : { state: "pending" as const, attempt, operation, run: null, reason: null };
      if (end.kind === "settled") { last = { attempt, operation, run: Settled.parse(end.record) }; continue; }
      if (end.kind === "stopped") return { state: "pending" as const, attempt, operation, run: null, reason: Stopped.parse(end.record).reason };
      const open = now.getTime() - end.createdAt.getTime() < CLAIM_MS;
      return { state: open ? "running" as const : "pending" as const, attempt, operation, run: null, reason: open ? null : "comparison_interrupted" };
    }
  }

  /** The run a slot points at, as it is stored now. A run that differs from the record in any identity is not shown. */
  async function storedRun(state: MemoryStore, scope: Scope, slot: Definition["slots"][number], settled: z.infer<typeof Settled>) {
    const attempt = state.runAttempts.find(row => row.id === scopedDomainId(scope.projectId, settled.attemptId) && row.projectId === scope.projectId);
    if (attempt?.runId !== settled.runId || attempt.manifestId !== settled.manifestId) return false;
    const manifest = await verifyManifest(state.runManifests.find(row => row.id === settled.manifestId && row.projectId === scope.projectId)?.manifest).catch(() => null);
    if (manifest?.body.parameters.requestDigest !== slot.requestDigest) return false;
    const output = state.runOutputs.find(row => row.attemptId === attempt.id), receipt = output && OutputReceipt.parse(output.receipt);
    return (receipt?.id ?? null) === settled.receiptId && (receipt?.artifact.sha256 ?? null) === settled.artifactSha256;
  }

  /** Why the slots that are left cannot run as they were defined. Runs that are stored stay as they are. */
  async function staleness(state: MemoryStore, scope: Scope, definition: Definition) {
    const model = state.models.find(row => row.id === definition.modelId && row.projectId === scope.projectId);
    if (!model || model.version !== definition.modelVersion || model.contentHash !== definition.modelSnapshotDigest) return "comparison_model_revision_changed";
    const producer = producers?.get(definition.versionId);
    if (!producer) return "valuation_runtime_unavailable";
    if (producer.tag !== definition.catalogue.tag || producer.sourceDigest !== definition.catalogue.sourceDigest || producer.configuration.sha256 !== definition.catalogue.configurationSha256) return "comparison_engine_changed";
    return null;
  }

  async function view({ state, actor, now }: Tx, projectId: string, log: History) {
    const { definition, rows, ownerId } = log, scope = scopeOf(projectId), stale = await staleness(state, scope, definition);
    const slots = await Promise.all(definition.slots.map(async slot => {
      const { state: at, attempt, run: settled, reason } = await progress(log, slot, now), kept = settled !== null && await storedRun(state, scope, slot, settled);
      const place = { id: slot.id, name: slot.name, changes: slot.changes, inputSha256: slot.inputSha256, attempt };
      if (!settled) return { ...place, state: at, reason, run: null };
      if (!kept) return { ...place, state: "withheld" as const, reason: "comparison_run_changed", run: null };
      const { runId, attemptId, manifestId, status, receiptId, artifactSha256 } = settled;
      return { ...place, state: at, reason: settled.reason, run: { runId, attemptId, manifestId, status, receiptId, artifactSha256 } };
    }));
    const { datasets, input, slots: _slots, ...about } = definition, mine = ownerId === actor.userId;
    return { id: rows[0]!.comparisonId, projectId, ...about, datasets, input, slots, stale, createdBy: ownerId, createdAt: rows[0]!.createdAt.toISOString(), updatedAt: rows.at(-1)!.createdAt.toISOString(),
      complete: slots.every(slot => slot.state !== "pending" && slot.state !== "running"), mayResume: mine && !stale, recordSha256: rows.at(-1)!.recordDigest };
  }

  /** Checks every slot before one of them may run. */
  async function define(state: MemoryStore, scope: Scope, plan: Plan, revision: number, earlier: Definition[]): Promise<Definition> {
    const model = state.models.find(row => row.id === plan.modelId && row.projectId === scope.projectId && row.organizationId === organizationId);
    const registry = state.registryModelVersions.find(row => row.projectId === scope.projectId && row.id === scopedDomainId(scope.projectId, plan.versionId));
    if (!model || !registry) throw new AccessError(404, "not_found");
    if (model.version !== plan.modelVersion || !model.contentHash) throw new Error("comparison_model_revision_changed");
    const version = ModelVersion.parse(registry.body), availability = await valuationAvailability(state, scope, version, resolveDefinition(version.definitionId), producers);
    if (availability.status === "blocked") throw new Error(availability.reason);
    const producer = producers!.get(plan.versionId)!;
    requireDataBinding(producer.dataRequirement, 0);
    const names = ["base", ...plan.variants.map(item => sameName(item.name))];
    if (new Set(names).size !== names.length) throw new Error("comparison_names_repeated");
    const known = new Set(earlier.flatMap(item => item.slots.map(slot => slot.id))), claimed = plan.variants.flatMap(item => item.slotId ?? []);
    if (new Set(claimed).size !== claimed.length || claimed.some(id => id === "base" || !known.has(id))) throw new Error("comparison_slot_unknown");
    let next = Math.max(0, ...[...known].filter(id => id !== "base").map(id => Number(id.slice(1))));
    const shape = inputShape(producer.contract.inputSchema);
    const slots: Definition["slots"] = [];
    for (const item of [{ slotId: "base", name: "Base", changes: [] }, ...plan.variants]) {
      if (new Set(item.changes.map(change => change.path)).size !== item.changes.length) throw new Error("comparison_change_repeated");
      const input = changed(plan.input, item.changes), inputSha256 = await bytesDigest(Buffer.from(canonical(input)));
      if (slots.some(slot => slot.id === "base" && slot.inputSha256 === inputSha256)) throw new Error("comparison_changes_nothing");
      if (!shape.safeParse(input).success) throw new Error("comparison_input_refused");
      slots.push({ id: item.slotId ?? `s${++next}`, name: item.name, changes: item.changes, inputSha256, requestDigest: await digest("valuation-request-v1", { versionId: plan.versionId, request: requestOf(plan, input) }) });
    }
    return Definition.parse({ revision, name: plan.name, versionId: plan.versionId, modelId: plan.modelId, modelVersion: plan.modelVersion, modelSnapshotDigest: model.contentHash,
      catalogue: { definitionId: version.definitionId, tag: producer.tag, sourceDigest: producer.sourceDigest, configurationSha256: producer.configuration.sha256 }, datasets: [], input: plan.input, slots });
  }

  async function append({ state, actor, now }: Tx, projectId: string, comparisonId: string, prior: ScenarioComparisonRow | undefined, kind: ScenarioComparisonRow["kind"], record: object, key: string | null, inputHash: string | null) {
    const base = { projectId, comparisonId, sequence: (prior?.sequence ?? 0) + 1, kind, record, previousDigest: prior?.recordDigest ?? null, actorId: actor.userId, createdAt: now };
    const row: ScenarioComparisonRow = { id: randomUUID(), organizationId, ...base, recordDigest: await comparisonDigest(base), idempotencyKey: key, inputHash };
    state.scenarioComparisonRecords.push(row);
    const { slotId = null, revision = null } = record as { slotId?: string; revision?: number };
    appendAuditEvent(state, { organizationId, actorId: actor.userId, kind: `scenario_comparison.${kind}`, subjectType: "scenario_comparisons", subjectId: projectId,
      payload: { comparisonId, sequence: row.sequence, revision, slotId, recordSha256: row.recordDigest }, createdAt: now });
  }

  /** The same key and plan give the comparison as it is now. The same key with another plan is refused. */
  function save(projectId: string, key: string, request: object, comparisonId: string | null, work: (tx: Tx, log: History | null) => Promise<Definition>) {
    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
    return run(projectId, WRITE, async tx => {
      const { state, actor } = tx, inputHash = await digest("scenario-comparison-request-v1", { projectId, comparisonId, request });
      const prior = state.scenarioComparisonRecords.find(row => row.organizationId === organizationId && row.actorId === actor.userId && row.idempotencyKey === key);
      if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
      if (prior) return view(tx, projectId, await history(state, projectId, prior.comparisonId));
      const log = comparisonId ? await history(state, projectId, comparisonId) : null;
      if (log && log.ownerId !== actor.userId) throw new AccessError(403, "comparison_not_yours");
      const definition = await work(tx, log), own = state.scenarioComparisonRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId && row.kind === "definition");
      const bytes = own.reduce((sum, row) => sum + JSON.stringify(row.record).length, JSON.stringify(definition).length);
      if (!log && new Set(own.map(row => row.comparisonId)).size >= COMPARISON_LIMITS.comparisons || bytes > COMPARISON_LIMITS.projectBytes) throw new Error("comparison_storage_full");
      const id = comparisonId ?? randomUUID();
      await append(tx, projectId, id, log?.rows.at(-1), "definition", definition, key, inputHash);
      return view(tx, projectId, await history(state, projectId, id));
    });
  }

  return {
    create(projectId: string, key: string, raw: unknown) {
      const plan = Plan.parse(raw);
      return save(projectId, key, plan, null, ({ state }) => define(state, scopeOf(projectId), plan, 1, []));
    },
    revise(projectId: string, comparisonId: string, key: string, raw: unknown) {
      const { expectedRevision, plan } = Revision.parse(raw);
      return save(projectId, key, { expectedRevision, plan }, z.uuid().parse(comparisonId), ({ state }, log) => {
        const { definition, definitions } = log!;
        if (definition.revision !== expectedRevision) throw new Error("comparison_revision_changed");
        if (definition.versionId !== plan.versionId || definition.modelId !== plan.modelId) throw new Error("comparison_model_fixed");
        if (definitions.length >= COMPARISON_LIMITS.revisions) throw new Error("comparison_storage_full");
        return define(state, scopeOf(projectId), plan, expectedRevision + 1, definitions);
      });
    },
    /** Reads only. Opening a comparison never starts a run. */
    read: (projectId: string, comparisonId: string) => run(projectId, READ, async tx => view(tx, projectId, await history(tx.state, projectId, z.uuid().parse(comparisonId)))),
    list: (projectId: string) => run(projectId, READ, async ({ state }) => {
      const ids = new Set(state.scenarioComparisonRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId).map(row => row.comparisonId)), comparisons = [];
      for (const id of ids) {
        const log = await history(state, projectId, id).catch((error: Error) => { if (["comparison_content_deleted", "comparison_history_changed"].includes(error.message)) return error.message; throw error; });
        if (typeof log === "string") { comparisons.push({ id, unavailable: log }); continue; }
        const { name, versionId, modelId, revision, slots } = log.definition;
        comparisons.push({ id, name, versionId, modelId, revision, scenarios: slots.length - 1, createdBy: log.ownerId, updatedAt: log.rows.at(-1)!.createdAt.toISOString() });
      }
      return { comparisons: comparisons.sort((a, b) => (a.updatedAt ?? "") < (b.updatedAt ?? "") ? 1 : -1) };
    }),
    /** Runs the next slot that has no stored run, and gives the comparison after it. The caller asks again for the one after that. */
    async resume(projectId: string, comparisonId: string, raw: unknown) {
      const { revision, retryFailed } = Resume.parse(raw), id = z.uuid().parse(comparisonId), scope = scopeOf(projectId);
      const claim = await run(projectId, WRITE, async tx => {
        const { state, actor, now } = tx, log = await history(state, projectId, id), { definition } = log;
        if (log.ownerId !== actor.userId) throw new AccessError(403, "comparison_not_yours");
        if (definition.revision !== revision) throw new Error("comparison_revision_changed");
        const slots = await Promise.all(definition.slots.map(async slot => ({ slot, ...await progress(log, slot, now) })));
        if (slots.some(slot => slot.state === "running")) throw new Error("comparison_running");
        const next = slots.find(slot => slot.state === "pending") ?? (retryFailed ? slots.find(slot => slot.state === "failed") : undefined);
        if (!next) return { done: await view(tx, projectId, log) };
        const stale = await staleness(state, scope, definition);
        if (stale) throw new Error(stale);
        const attempt = next.state === "failed" ? next.attempt + 1 : next.attempt, operation = await operationOf(log, next.slot, attempt);
        const started = Started.parse({ operation, slotId: next.slot.id, revision, attempt });
        await append(tx, projectId, id, log.rows.at(-1), "started", started, null, null);
        return { started, slot: next.slot, versionId: definition.versionId, request: requestOf(definition, inputOf(definition, next.slot)) };
      });
      if ("done" in claim) return claim.done;
      const { started, versionId, request } = claim;
      // The caller's connection is not passed on. A closed page would otherwise store a cancelled run for this slot.
      let end: { kind: "settled" | "stopped"; record: object };
      try {
        const { attempt, manifest, result, receipt } = await executeValuation(repository, principal, scope, versionId, `comparison:${started.operation}`, request, producers, resolveDefinition);
        end = { kind: "settled", record: Settled.parse({ ...started, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, status: result.wire.status, reason: result.wire.reason,
          receiptId: receipt?.id ?? null, artifactSha256: receipt?.artifact.sha256 ?? null }) };
      } catch (error) {
        const reason = error instanceof Error && Object.hasOwn(MODEL_RUN_ERRORS, error.message) ? error.message : "valuation_integrity_unavailable";
        end = { kind: "stopped", record: Stopped.parse({ ...started, reason }) };
      }
      return run(projectId, WRITE, async tx => {
        const log = await history(tx.state, projectId, id), last = log.rows.filter(row => row.kind !== "definition" && (row.record as { operation: string }).operation === started.operation).at(-1)!;
        // Another page may have claimed the slot after the time limit and ended it with the same run.
        if (last.kind === "started") await append(tx, projectId, id, log.rows.at(-1), end.kind, end.record, null, null);
        return view(tx, projectId, await history(tx.state, projectId, id));
      });
    },
  };
}
