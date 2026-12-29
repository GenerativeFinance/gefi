import type { MemoryStore, Repository } from "@gefi/db";
import { z } from "zod";
import { authorize, digest, Id, immutable, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { ExperimentPlan, ExperimentResult, evaluate } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, RunManifest, verifyManifest } from "@gefi/schemas/domain/manifests";
import { createDomainAccess, scopedDomainId, type VerifiedDomainPrincipal } from "./domain-access.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";

const planKey = (scope: Scope, id: string, version: string) => scopedDomainId(scope.projectId, `${id}:${version}`);

function priorManifest(state: MemoryStore, access: Admission, scope: Scope, id: string) {
  authorize(access, scope, "runs:read");
  const row = state.runManifests.find(candidate => candidate.id === id && candidate.projectId === scope.projectId);
  if (!row) throw new Error("not_found");
  return RunManifest.parse(row.manifest);
}

function priorResult(state: MemoryStore, access: Admission, scope: Scope, id: string) {
  authorize(access, scope, "evidence:read");
  const row = state.experimentResults.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
  if (!row) throw new Error("not_found");
  return ExperimentResult.parse(row.result);
}

export const ExperimentHistoryQuery = z.strictObject({ limit: z.coerce.number().int().min(1).max(100).default(20), after: Id.optional() });
export type ExperimentHistoryQuery = z.infer<typeof ExperimentHistoryQuery>;

/** In the order the results were stored. Two rows stored at the same time keep one order, by record ID. */
function storedHistory(state: MemoryStore, access: Admission, scope: Scope, experimentId: string) {
  authorize(access, scope, "evidence:read");
  return state.experimentResults
    .filter(row => row.projectId === scope.projectId && (row.result as { experimentId?: unknown }).experimentId === experimentId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
}

function checkOutcome(plan: ExperimentPlan, result: ExperimentResult) {
  const status = result.wire.status;
  if (["passed", "failed", "inconclusive"].includes(status)
    && result.processExitCode === 0 && status !== evaluate(plan, result.metrics)) {
    throw new Error("contradictory_outcome");
  }
  if (status !== "passed") return;
  if (plan.requiredArtifactRoles.some(role => !result.artifacts.some(artifact => artifact.role === role))) {
    throw new Error("required_artifact_missing");
  }
  if (plan.requiredSuite && (!result.suite || result.suite.collected === 0
    || result.suite.passed === 0 || result.suite.failed || result.suite.skipped)) {
    throw new Error("required_suite_not_passed");
  }
}

/** Persists Session 02's producer evidence against previously admitted run records. */
export function createExperimentEvidenceRepository(
  repository: Repository,
  verifiedPrincipal: VerifiedDomainPrincipal,
  services: RunManifestServices,
) {
  const runs = createRunManifestRepository(repository, verifiedPrincipal, services);
  const transaction = createDomainAccess(repository, verifiedPrincipal, services.resolveGrants);
  const { organizationId } = verifiedPrincipal;
  return {
    async registerPlan(input: unknown) {
      const plan = immutable(ExperimentPlan.parse(input));
      const criteriaDigest = await digest("criteria", plan.criteria);
      return transaction(async (state, access) => {
        authorize(access, plan.scope, "evidence:write");
        priorManifest(state, access, plan.scope, plan.manifestId);
        const id = planKey(plan.scope, plan.id, plan.version);
        if (state.experimentPlans.some(row => row.id === id)) throw new Error("plan_version_exists");
        state.experimentPlans.push({
          id, organizationId, projectId: plan.scope.projectId, manifestId: plan.manifestId,
          plan, createdAt: new Date(),
        });
        return criteriaDigest;
      }, plan.scope.projectId);
    },
    ingest(input: unknown) {
      const result = immutable(ExperimentResult.parse(input));
      return transaction(async (state, access) => {
        const { scope, wire } = result;
        authorize(access, scope, "evidence:write");
        const planId = planKey(scope, result.experimentId, result.experimentVersion);
        const row = state.experimentPlans.find(candidate => candidate.id === planId);
        if (!row) throw new Error("not_found");
        const plan = ExperimentPlan.parse(row.plan);
        const manifest = priorManifest(state, access, scope, result.manifestId);
        if (result.manifestId !== plan.manifestId || result.criteriaDigest !== await digest("criteria", plan.criteria)
          || result.environmentDigest !== manifest.body.environmentDigest || wire.sourceRevision !== manifest.body.sourceRevision
          || result.configurationDigest !== await digest("configuration", manifest.body.parameters)
          || JSON.stringify(result.dataVersions) !== JSON.stringify(manifest.body.datasets.map(dataset => dataset.snapshotId))) {
          throw new Error("stale_result_identity");
        }
        const attemptId = result.attemptId ? scopedDomainId(scope.projectId, result.attemptId) : null;
        if (attemptId) {
          const attempt = state.runAttempts.find(candidate => candidate.id === attemptId);
          if (!attempt || attempt.manifestId !== result.manifestId || attempt.runId !== wire.runId
            || Attempt.parse(attempt.attempt).parentAttemptId !== result.parentAttemptId) {
            throw new Error("attempt_lineage_mismatch");
          }
        }
        for (const { receiptId } of result.artifacts) {
          const output = state.runOutputs.find(candidate => candidate.id === scopedDomainId(scope.projectId, receiptId));
          if (!output || output.manifestId !== result.manifestId || output.attemptId !== attemptId || output.runId !== wire.runId) {
            throw new Error("artifact_lineage_mismatch");
          }
          OutputReceipt.parse(output.receipt);
        }
        checkOutcome(plan, result);
        const id = scopedDomainId(scope.projectId, result.id);
        if (state.experimentResults.some(candidate => candidate.id === id || (attemptId && candidate.attemptId === attemptId))) {
          throw new Error("attempt_result_exists");
        }
        if (!attemptId && state.experimentResults.some(candidate => candidate.planId === planId && candidate.attemptId)) {
          throw new Error("experiment_already_attempted");
        }
        state.experimentResults.push({
          id, organizationId, projectId: scope.projectId, manifestId: result.manifestId, planId,
          runId: attemptId ? wire.runId : null, attemptId, createdAt: new Date(), result,
        });
        return result;
      }, result.scope.projectId);
    },
    get(scope: Scope, id: string) {
      return transaction(async (state, access) => immutable(priorResult(state, access, scope, id)), scope.projectId);
    },
    /** Every stored result of one experiment, oldest first. */
    history(scope: Scope, experimentId: string) {
      return transaction(async (state, access) => storedHistory(state, access, scope, experimentId)
        .map(({ result }) => immutable(ExperimentResult.parse(result))), scope.projectId);
    },
    /** #2313: one page of the same history, newest first. `after` is a result of this experiment and project, or nothing is found. */
    historyPage(scope: Scope, experimentId: string, { limit, after }: ExperimentHistoryQuery) {
      return transaction(async (state, access) => {
        const rows = storedHistory(state, access, scope, experimentId).reverse();
        const start = after === undefined ? 0 : rows.findIndex(row => row.id === scopedDomainId(scope.projectId, after)) + 1;
        if (after !== undefined && start === 0) throw new Error("not_found");
        const results = rows.slice(start, start + limit).map(({ result }) => immutable(ExperimentResult.parse(result)));
        return { results, next: start + limit < rows.length ? results.at(-1)!.id : null };
      }, scope.projectId);
    },
    publication(scope: Scope, id: string, allow: NonNullable<RunManifestServices["approveArtifactRead"]>) {
      return transaction(async (state, access, actor) => {
        authorize(access, scope, "evidence:publish");
        const result = priorResult(state, access, scope, id);
        const manifest = await verifyManifest(priorManifest(state, access, scope, result.manifestId));
        if (!await allow(state, actor, manifest)) throw new Error("publication_use_denied");
        // Publish the observed outcome and source identities; parameters, diagnostics,
        // raw samples and artifact references are governed by their scoped read paths.
        return immutable({
          resultId: result.id, experimentId: result.experimentId, experimentVersion: result.experimentVersion,
          manifestId: result.manifestId, attemptId: result.attemptId, sourceRevision: result.wire.sourceRevision,
          status: result.wire.status, computation: result.states.computation, proof: result.states.proof,
          privacy: result.states.privacy, review: result.states.review,
        });
      }, scope.projectId);
    },
    async retrieveArtifact(scope: Scope, id: string, role: string) {
      const { scope: authorizedScope, receiptId } = await transaction(async (state, access) => {
        const result = priorResult(state, access, scope, id);
        const reference = result.artifacts.find(artifact => artifact.role === role);
        if (!reference) throw new Error("not_found");
        return { scope: result.scope, receiptId: reference.receiptId };
      }, scope.projectId);
      const artifact = await runs.retrieve(authorizedScope, receiptId);
      await transaction(async (state, access) => {
        authorize(access, authorizedScope, "runs:read");
        priorResult(state, access, authorizedScope, id);
      }, authorizedScope.projectId);
      return artifact;
    },
  };
}
