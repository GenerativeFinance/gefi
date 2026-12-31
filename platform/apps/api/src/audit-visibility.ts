import type { MemoryStore } from "@gefi/db";
import type { Principal } from "./authorization.js";
import { financialProjectAllowed, financialProjectOf, resolveProjectGrants } from "./project-admission.js";
import { isValuationArtifact } from "./valuation-runs.js";

type AuditEvent = MemoryStore["auditEvents"][number];

/** The organization feed returns at most this many of the caller's visible events. */
export const AUDIT_FEED_LIMIT = 100;

/**
 * Subject-scoped audit feed (#83/#112). An event is returned only if the caller could read its subject through that
 * subject's own reader today. Each rule reuses the check of that reader. Unknown subject types and subjects that no
 * longer resolve are withheld, and the limit applies after filtering.
 */
export function visibleAuditEvents(state: MemoryStore, principal: Principal | null, limit = AUDIT_FEED_LIMIT): AuditEvent[] {
  // Demo mode has no caller; keep its in-memory feed as before, without cash runs.
  if (!principal) return state.auditEvents.filter(event => event.subjectType !== "cash_run").slice(-limit).map(withoutChain);
  const visible = auditVisibility(state, principal);
  return state.auditEvents.filter(visible).slice(-limit).map(withoutChain);
}

/** Gaps in the sequence would show a caller how many events were withheld, so the feed carries no chain fields. */
function withoutChain({ sequence: _sequence, previousHash: _previousHash, hash: _hash, ...event }: AuditEvent): AuditEvent {
  return event;
}

function indexBy<T, K>(rows: readonly T[], key: (row: T) => K) {
  const map = new Map<K, T>();
  for (const row of rows) map.set(key(row), row);
  return map;
}

function lazy<T>(build: () => T) {
  let value: T | undefined;
  return () => (value ??= build());
}

export function auditVisibility(state: MemoryStore, actor: Principal): (event: AuditEvent) => boolean {
  const reviews = lazy(() => indexBy(state.governanceReviews, row => row.id));
  const models = lazy(() => indexBy(state.models, row => row.id));
  const calculations = lazy(() => indexBy(state.calculations, row => row.id));
  const rounds = lazy(() => indexBy(state.trainingRounds, row => row.id));
  const updates = lazy(() => indexBy(state.clientUpdates, row => row.id));
  const changes = lazy(() => indexBy(state.toolChanges, row => row.id));
  const artifacts = lazy(() => indexBy(state.artifacts, row => row.id));
  const activations = lazy(() => indexBy(state.modelActivations, row => row.id));
  const reports = lazy(() => indexBy(state.reportRecords, row => row.reportId));
  const jobs = lazy(() => indexBy(state.durableJobs, row => row.id));
  const evidenceReviews = lazy(() => indexBy(state.evidenceReviews, row => row.id));
  const experimentResults = lazy(() => indexBy(state.experimentResults, row => row.id));
  const runProjects = lazy(() => {
    const map = new Map<string, Set<string>>();
    for (const row of state.runAttempts) map.set(row.runId, (map.get(row.runId) ?? new Set()).add(row.projectId));
    return map;
  });
  const admin = actor.role === "owner" || actor.role === "admin";

  // Same rule as GET /v1/models, /v1/calculations/:id, /v1/federation/rounds/:id and /v1/ai/changes/:id.
  const modelReadable = (modelId: string | null | undefined) =>
    !!modelId && models().has(modelId) && financialProjectAllowed(state, actor, financialProjectOf(state, { modelId }), "models:read");
  // Project grants as resolved for project evidence readers: every permission, on an active project.
  const projectGrants = (projectId: string, ...required: string[]) => {
    const grants = resolveProjectGrants(state, actor, projectId);
    return grants.projectIds.includes(projectId) && required.every(permission => grants.permissions.includes(permission));
  };

  return event => {
    const id = event.subjectId;
    switch (event.subjectType) {
      case "governance_review": {
        // Same scope as GET /v1/governance/reviews/:id (review_scope_required).
        const review = reviews().get(id);
        return !!review && (review.requestedBy === actor.userId || review.reviewerIds.includes(actor.userId) || admin);
      }
      case "token_usage":
      case "billing_operation":
        // Billing and token readers are owner and admin only.
        return admin;
      case "spending_budget":
        // The same readers as GET /v1/spending-budgets.
        return admin;
      case "project":
        // Creation, archiving and grants name members and their permissions: the administrators' view (#1276).
        return admin;
      case "audit_export":
        // Names auditors and protected records (#1557).
        return admin;
      case "member":
      case "invitation":
        // The same readers as GET /v1/members and /v1/invitations.
        return admin;
      case "organization":
        // A rename quotes the project's names, which its own reader shows only with a grant. Stored renames keep this subject.
        return id === actor.organizationId && (event.kind !== "project.renamed" || admin);
      case "model":
        return modelReadable(id);
      case "calculation":
        return modelReadable(calculations().get(id)?.modelId);
      case "training_round":
        return modelReadable(rounds().get(id)?.modelId);
      case "client_update": {
        const update = updates().get(id);
        return !!update && modelReadable(rounds().get(update.roundId)?.modelId);
      }
      case "tool_change": {
        const change = changes().get(id);
        return !!change && financialProjectAllowed(state, actor, financialProjectOf(state, change), "models:read");
      }
      case "artifact": {
        // Same exclusions as GET /v1/artifacts/:id: cash and valuation outputs have their own scoped readers.
        const artifact = artifacts().get(id);
        return !!artifact && artifact.kind !== "cash_flow_v1" && !isValuationArtifact(state, artifact.id) &&
          financialProjectAllowed(state, actor, financialProjectOf(state, { modelId: artifact.modelId }), "models:read");
      }
      case "valuation_run": {
        // Run evidence readers require models, runs and evidence read on the run's project.
        const projects = runProjects().get(id);
        return !!projects && [...projects].every(projectId => projectGrants(projectId, "models:read", "runs:read", "evidence:read"));
      }
      case "job": {
        // Same rule as GET /v1/projects/:projectId/jobs/:jobId.
        const job = jobs().get(id);
        if (!job) return false;
        // Spending has readers of its own (spend-cap.ts): the summary, and the one who enters each provider cost.
        if (["spend.cost_recorded", "spend.adjusted"].includes(event.kind)) return projectGrants(job.projectId, "jobs:recover");
        return projectGrants(job.projectId, event.kind.startsWith("spend.") ? "runs:read" : "jobs:read");
      }
      case "evidence_review": {
        // Same project permissions as GET /v1/projects/:projectId/evidence-reviews/:reviewId.
        const review = evidenceReviews().get(id);
        return !!review && projectGrants(review.projectId, "models:read", "runs:read", "evidence:read");
      }
      case "experiment_result": {
        const result = experimentResults().get(id);
        return !!result && projectGrants(result.projectId, "models:read", "runs:read", "evidence:read");
      }
      case "model_activation": {
        // Approver identities and record digests follow the evidence:read boundary of version detail.
        const activation = activations().get(id);
        return !!activation && projectGrants(activation.projectId, "models:read", "evidence:read");
      }
      case "dataset_setup":
        // Same boundary as GET /v1/projects/:projectId/dataset-setup. The subject is the project.
        return projectGrants(id, "datasets:read");
      case "cash_data":
        // Same boundary as GET /v1/projects/:projectId/cash-data. The subject is the project.
        return projectGrants(id, "datasets:read", "models:read");
      case "award_accounts":
      case "sponsored_work":
      case "grant_shortlist":
        // Same boundary as GET /v1/projects/:projectId/funding/awards, …/grants and …/sponsored. The subject is the project.
        return projectGrants(id, "runs:read", "evidence:read");
      case "project_questions":
        // Which object was asked about needs the wider of the two reads. The subject is the project.
        return projectGrants(id, "models:read", "runs:read", "evidence:read");
      case "scenario_comparisons":
        // Same boundary as GET /v1/projects/:projectId/scenario-comparisons. The subject is the project.
        return projectGrants(id, "models:read", "runs:read");
      case "institutional_report": {
        // Same boundary as reading the report: a recipient without project access sees no history.
        const report = reports().get(id);
        return !!report && projectGrants(report.projectId, "models:read", "runs:read", "evidence:read");
      }
      case "tool_call":
        // A tool call names no stored subject; only its own caller may see it.
        return event.actorId === actor.userId;
      default:
        // cash_run keeps its exclusion (#415). Every other or future subject type is withheld until it declares a rule.
        return false;
    }
  };
}
