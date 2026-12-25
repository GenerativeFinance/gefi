import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository, ValuationReplayRow } from "@gefi/db";
import { authorize, bytesDigest, canonical, digest, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt, verifyManifest } from "@gefi/schemas/domain/manifests";
import type { ReplayBinding, ReplayReceipt } from "@gefi/schemas/domain/replay";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { matchesCurrentDatasetBindings } from "./dataset-rights.js";
import { createDomainAccess, scopedDomainId } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";
import { valuationArtifactBytes, type ValuationProducer, type ValuationProducers } from "./valuation-producer.js";
import { valuationExecution } from "./valuation-runs.js";

/**
 * Replay of one stored valuation run (#1265), with the replay classes of `@gefi/schemas/domain/replay`:
 * - `exact_replay` runs the pinned producer again on the run's own input. It needs the original source, engine and
 *   environment, and passes only when the output bytes equal the original receipt's.
 * - `approximate_rerun` also runs where only the environment differs. It is always inconclusive and stores no output,
 *   because a receipt under the original manifest would claim the original environment.
 * A replay adds a child attempt and a replay row. The original manifest, attempt, receipt and result are only read.
 */
export const ValuationReplayRequest = z.object({
  mode: z.enum(["exact_replay", "approximate_rerun"]),
  /** Only for a run on a dataset snapshot: its manifest keeps the input's digest, not the input. */
  input: z.record(z.string(), z.json()).optional(),
}).strict();

const storedParameters = z.object({
  execution: z.literal(valuationExecution), modelId: z.uuid(), configuration: z.unknown(),
  input: z.record(z.string(), z.json()).optional(), inputSha256: z.string().optional(),
});
/** A request older than this without an outcome lost its process. The producer's own deadline is shorter. */
const lostAfterMs = 30_000;
type Access = Admission;

async function original(state: MemoryStore, access: Access, scope: Scope, versionId: string, runId: string) {
  for (const permission of ["models:read", "runs:read", "evidence:read", "replay:read"]) authorize(access, scope, permission);
  const row = state.runAttempts.find(item => item.organizationId === scope.tenantId && item.projectId === scope.projectId &&
    item.runId === runId && item.parentAttemptId === null);
  const stored = row && state.runManifests.find(item => item.id === row.manifestId && item.projectId === scope.projectId);
  if (!row || !stored) throw new Error("not_found");
  const manifest = await verifyManifest(stored.manifest);
  const parameters = storedParameters.safeParse(manifest.body.parameters);
  // Another execution path's run, or one under another version, is not this route's to describe.
  if (!parameters.success || manifest.body.modelVersionId !== versionId) throw new Error("not_found");
  if (!state.models.some(model => model.id === parameters.data.modelId && model.organizationId === scope.tenantId &&
    model.projectId === scope.projectId)) throw new Error("not_found");
  if (manifest.body.datasets.length) authorize(access, scope, "datasets:read");
  const attempt = Attempt.parse(row.attempt);
  if (canonical(manifest.body.scope) !== canonical(scope) || manifest.manifestId !== row.manifestId || attempt.runId !== runId ||
      attempt.manifestId !== manifest.manifestId || scopedDomainId(scope.projectId, attempt.id) !== row.id) {
    throw new Error("valuation_replay_binding_mismatch");
  }
  return { row, manifest, parameters: parameters.data, attempt };
}
type Original = Awaited<ReturnType<typeof original>>;

const datasetsPermitted = (state: MemoryStore, scope: Scope, { manifest }: Original) =>
  matchesCurrentDatasetBindings(state, scope, manifest.body.datasets, "derived_artifact", "derived_artifact", new Date());

/** The original receipt, once its stored bytes are shown to be the ones it names. */
async function originalReceipt(state: MemoryStore, scope: Scope, { row, attempt, manifest, parameters }: Original) {
  const stored = state.runOutputs.find(item => item.projectId === scope.projectId && item.attemptId === row.id);
  if (!stored) throw new Error("valuation_output_unavailable");
  const receipt = OutputReceipt.parse(stored.receipt);
  const artifact = state.artifacts.find(item => item.id === receipt.artifact.id && item.organizationId === scope.tenantId &&
    item.modelId === parameters.modelId);
  if (!artifact || receipt.attemptId !== attempt.id || receipt.manifestId !== manifest.manifestId ||
      artifact.sha256 !== receipt.artifact.sha256 || Buffer.byteLength(artifact.content) !== receipt.artifact.bytes ||
      await bytesDigest(Buffer.from(artifact.content)) !== receipt.artifact.sha256) {
    throw new Error("valuation_replay_binding_mismatch");
  }
  return receipt;
}

function view(state: MemoryStore, replay: ValuationReplayRow) {
  if (!replay.completedAt && Date.now() - replay.createdAt.getTime() > lostAfterMs) {
    replay.result = { ...(replay.result as ReplayReceipt), status: "failed", reason: "execution_outcome_unavailable" } satisfies ReplayReceipt;
    replay.completedAt = new Date();
  }
  const attempt = Attempt.parse(state.runAttempts.find(row => row.id === replay.attemptId)?.attempt);
  const output = replay.outputReceiptId ? OutputReceipt.parse(state.runOutputs.find(row => row.id === replay.outputReceiptId)?.receipt) : null;
  return { runId: replay.originalRunId, replay: replay.result as ReplayReceipt, attempt, output,
    runner: replay.runnerSourceRevision === null ? null : { sourceRevision: replay.runnerSourceRevision,
      sourceDigest: replay.runnerSourceDigest, engineSha256: replay.runnerEngineSha256,
      environmentDigest: replay.runnerEnvironmentDigest },
    requestedBy: replay.createdBy, completedAt: replay.completedAt?.toISOString() ?? null };
}

/** What the runner here does not share with the original run. An approximate rerun allows a different environment only. */
function runnerMatches(producer: ValuationProducer, { manifest: { body }, parameters }: Original, mode: ReplayReceipt["mode"]) {
  return body.modelDefinitionId === producer.definitionId && body.sourceRevision === producer.sourceRevision &&
    body.sourceDigest === producer.sourceDigest && canonical(body.engine) === canonical(producer.engine) &&
    canonical(parameters.configuration) === canonical(producer.configuration) &&
    (mode === "approximate_rerun" || body.environmentDigest === producer.environmentDigest);
}

export function readValuationReplay(repository: Repository, principal: Principal, scope: Scope, versionId: string, runId: string, replayId: string) {
  return createDomainAccess(repository, principal, resolveProjectGrants)(async (state, access) => {
    await original(state, access, scope, versionId, runId);
    const replay = state.valuationReplays.find(row => row.id === replayId && row.projectId === scope.projectId && row.originalRunId === runId);
    if (!replay) throw new Error("not_found");
    return view(state, replay);
  }, scope.projectId);
}

export async function replayValuation(repository: Repository, principal: Principal, scope: Scope, versionId: string, runId: string,
  key: string, raw: unknown, producers: ValuationProducers | undefined) {
  if (!/^[A-Za-z0-9:_-]{1,128}$/.test(key)) throw new Error("idempotency_key_required");
  const request = ValuationReplayRequest.parse(raw);
  const requestDigest = await digest("valuation-replay-request-v1", { versionId, runId, request });
  const mayRun = (access: Access) => { for (const permission of ["replay:run", "runs:write"]) authorize(access, scope, permission); };

  const started = await createDomainAccess(repository, principal, resolveProjectGrants)(async (state, access, actor) => {
    mayRun(access);
    const run = await original(state, access, scope, versionId, runId);
    const prior = state.valuationReplays.find(row => row.createdBy === actor.userId && row.idempotencyKey === key);
    if (prior) {
      if (prior.requestDigest !== requestDigest || prior.projectId !== scope.projectId) throw new Error("idempotency_conflict");
      return { prior: view(state, prior) };
    }
    if (run.parameters.input && request.input) throw new Error("replay_input_already_stored");
    const producer = producers?.get(versionId);
    if (!producer) throw new Error("valuation_runtime_unavailable");
    if (!datasetsPermitted(state, scope, run)) throw new Error("dataset_use_denied");
    const receipt = await originalReceipt(state, scope, run);
    const input = run.parameters.input ?? request.input;
    const inputDigest = run.parameters.inputSha256 ?? await bytesDigest(Buffer.from(canonical(input)));
    const inputStored = input !== undefined && await bytesDigest(Buffer.from(canonical(input))) === inputDigest;

    const createdAt = new Date();
    const attempt = Attempt.parse({ id: randomUUID(), runId, manifestId: run.manifest.manifestId,
      parentAttemptId: run.attempt.id, createdAt: createdAt.toISOString() });
    const { body, manifestId } = run.manifest;
    const id = randomUUID();
    const result: ReplayReceipt = { mode: request.mode, status: "inconclusive", requestAttemptId: id, originalReceiptId: receipt.id,
      originalAttemptId: run.attempt.id, newAttemptId: attempt.id, manifestId, engineDigest: null, inputMatch: null, outputMatch: null,
      outputDigest: null, reason: "execution_in_progress",
      limitations: ["Replay measures computation and output equality only. It does not show that the model or its inputs are right."] };
    const binding: ReplayBinding = { receiptId: receipt.id, manifestId, originalAttemptId: run.attempt.id, inputDigest,
      contextDigest: await bytesDigest(Buffer.from(canonical({ scope, runId, attemptId: run.attempt.id, manifestId }))),
      settingsDigest: await digest("configuration", body.parameters), providerId: body.engine.id, providerVersion: body.sourceRevision,
      featureSnapshotDigest: body.datasets[0]?.snapshotDigest ?? null };
    const attemptId = scopedDomainId(scope.projectId, attempt.id);
    state.runAttempts.push({ id: attemptId, organizationId: scope.tenantId, projectId: scope.projectId, runId, manifestId,
      parentAttemptId: run.row.id, attempt, createdAt });
    state.valuationReplays.push({ id, organizationId: scope.tenantId, projectId: scope.projectId, originalRunId: runId,
      originalAttemptId: run.row.id, manifestId, attemptId, outputReceiptId: null, idempotencyKey: key, requestDigest, binding, result,
      runnerSourceRevision: null, runnerSourceDigest: null, runnerEngineSha256: null, runnerEnvironmentDigest: null,
      createdBy: actor.userId, createdAt, completedAt: null });
    return { run, receipt, attempt, id, result, producer, input: inputStored ? input : undefined };
  }, scope.projectId);
  if ("prior" in started) return started.prior!;

  const { run, receipt, attempt, id, result, producer, input } = started;
  let executed = false;
  if (input === undefined) {
    Object.assign(result, { status: "blocked", inputMatch: request.input ? false : null, reason: "input_not_stored" });
  } else if (!runnerMatches(producer, run, request.mode)) {
    Object.assign(result, { status: "blocked", inputMatch: true, reason: "exact_engine_environment_or_determinism_unavailable" });
  } else {
    Object.assign(result, { engineDigest: producer.engine.sha256, inputMatch: true });
    executed = true;
    try {
      const outcome = await producer.produce(input);
      if ("reason" in outcome) throw new Error(outcome.reason);
      // The original's bytes name its own attempt, so the comparison is over the whole artifact, not the output alone.
      const content = Buffer.from(canonical({ runId, attemptId: run.attempt.id, manifestId: run.manifest.manifestId,
        modelVersionId: versionId, output: outcome.output }));
      if (content.length > valuationArtifactBytes) throw new Error("valuation_artifact_limit");
      const outputDigest = await bytesDigest(content);
      const outputMatch = outputDigest === receipt.artifact.sha256;
      Object.assign(result, request.mode === "approximate_rerun"
        ? { status: "inconclusive", outputDigest, reason: "new_attempt_no_exact_reproduction_claim" }
        : { status: outputMatch ? "passed" : "failed", outputMatch, outputDigest,
          reason: outputMatch ? "exact_output_digest_match" : "output_digest_mismatch" });
    } catch {
      Object.assign(result, { status: "failed", reason: "runner_or_output_admission_failed" });
    }
  }

  // Not through createDomainAccess: a requester who lost access meanwhile still needs their pending row closed.
  const finished = await repository.transaction(scope.tenantId, async state => {
    const record = state.valuationReplays.find(row => row.id === id)!;
    if (record.completedAt) return { view: view(state, record) };
    const close = (outcome: ReplayReceipt) => { record.result = outcome; record.completedAt = new Date(); };
    const refuse = (reason: string) => close({ ...result, status: "blocked", outputMatch: null, outputDigest: null, reason });
    try {
      const actor = currentPrincipal(state, principal.subject, scope.tenantId);
      const access = { tenantId: scope.tenantId, subjectId: actor.userId, ...resolveProjectGrants(state, actor, scope.projectId) };
      if (actor.userId !== record.createdBy) throw new Error("not_found");
      mayRun(access);
      const current = await original(state, access, scope, versionId, runId);
      if (!datasetsPermitted(state, scope, current)) { refuse("rerun_policy_denied"); return { denied: "dataset_use_denied" }; }
      if (canonical(await originalReceipt(state, scope, current)) !== canonical(receipt)) throw new Error("valuation_replay_binding_mismatch");
    } catch (error) {
      const denied = error instanceof AccessError || error instanceof Error && error.message === "not_found";
      refuse(denied ? "rerun_policy_denied" : "original_artifact_unavailable_or_corrupt");
      return denied ? { denied: "not_found" } : { view: view(state, record) };
    }
    if (executed) {
      Object.assign(record, { runnerSourceRevision: producer.sourceRevision, runnerSourceDigest: producer.sourceDigest,
        runnerEngineSha256: producer.engine.sha256, runnerEnvironmentDigest: producer.environmentDigest });
    }
    if (result.status === "passed") {
      const now = new Date();
      // The same bytes, received again for the new attempt: no second copy of the artifact is stored.
      const output = OutputReceipt.parse({ ...receipt, id: randomUUID(), attemptId: attempt.id, createdAt: now.toISOString() });
      record.outputReceiptId = scopedDomainId(scope.projectId, output.id);
      state.runOutputs.push({ id: record.outputReceiptId, organizationId: scope.tenantId, projectId: scope.projectId,
        manifestId: record.manifestId, runId, attemptId: record.attemptId, receipt: output, createdAt: now });
    }
    close(result);
    appendAuditEvent(state, { organizationId: scope.tenantId, actorId: record.createdBy,
      kind: `financial.valuation_replay.${result.status}`, subjectType: "valuation_run", subjectId: runId,
      payload: { replayId: id, mode: result.mode, manifestId: record.manifestId, reason: result.reason }, createdAt: record.completedAt! });
    return { view: view(state, record) };
  });
  if (finished.denied) throw new Error(finished.denied);
  return finished.view!;
}
