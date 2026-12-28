import { createHash } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import { canonical } from "@gefi/schemas/domain/common";
import type { JobSpec } from "@gefi/schemas/domain/jobs";
import { compareDeployment, decideLocation, type CapabilityMatrix, type LocationDecision, type LocationLimit, type LocationPolicy, type Route } from "@gefi/schemas/domain/processing-location";
import type { Principal } from "./authorization.js";
import { scopedDomainId } from "./domain-access.js";
import type { JobServices } from "./durable-jobs.js";

export type ProcessingGateServices = {
  matrix: CapabilityMatrix;
  /** Settings read from the deployment. A capability that is missing or differs is frozen. */
  observed: Parameters<typeof compareDeployment>[1];
  policyFor(tenantId: string): LocationPolicy | null;
  /** The one configured route of a job. It is never chosen here, and there is no second one to fall back to. */
  routeFor(spec: Readonly<JobSpec>): Route;
  /** Null when nobody has classified the job's data. */
  dataClassFor(state: MemoryStore, spec: Readonly<JobSpec>): string | null;
  limitsFor(state: MemoryStore, spec: Readonly<JobSpec>): readonly LocationLimit[];
  /** Receives each refusal, for operators. The caller of the API only learns that the job was refused. */
  refused?(jobId: string, step: ProcessingStep, decision: LocationDecision | "route_changed"): void;
  now?: () => number;
};
export type ProcessingStep = "admission" | "dispatch" | "running" | "export";
const APPROVED = "job.processing_location_approved";

/** Applies the location decision of #1520 inside the caller's transaction, so nothing moves on a refusal. A job keeps the route
 * it was admitted with: if the configured route changes later, the job is refused and not moved to another region. */
export function createProcessingGate(services: ProcessingGateServices) {
  const { frozen, remediation } = compareDeployment(services.matrix, services.observed);
  const now = services.now ?? Date.now;

  function check(state: MemoryStore, spec: Readonly<JobSpec>, principal: Principal, step: ProcessingStep) {
    const { tenantId, projectId } = spec.scope, subjectId = scopedDomainId(projectId, spec.id), time = now();
    if (tenantId !== principal.organizationId) return false;
    const route = services.routeFor(spec), routeDigest = createHash("sha256").update(canonical(route)).digest("hex");
    const decision = decideLocation({ matrix: services.matrix, policy: services.policyFor(tenantId), route, tenantId, dataClass: services.dataClassFor(state, spec) ?? "unclassified",
      purpose: step === "export" ? "export" : "model-run", limits: services.limitsFor(state, spec), frozen: new Set(frozen), now: time });
    if (!decision.allowed) { services.refused?.(spec.id, step, decision); return false; }
    const admitted = state.auditEvents.find(event => event.kind === APPROVED && event.subjectId === subjectId && event.organizationId === tenantId);
    if (admitted ? admitted.payload.routeDigest !== routeDigest : step !== "admission") { services.refused?.(spec.id, step, "route_changed"); return false; }
    if (step !== "running" && !(step === "admission" && admitted)) {
      appendAuditEvent(state, { organizationId: tenantId, actorId: principal.userId, kind: APPROVED, subjectType: "job", subjectId, createdAt: new Date(time),
        payload: { step, routeDigest, matrixRevision: decision.matrixRevision, policyRevision: decision.policyRevision } });
    }
    return true;
  }

  return {
    remediation,
    /** For `JobServices`. The coordinator calls it at admission, at each claim, and at every later command of the worker. */
    approveRun: ((state, spec, principal) => {
      const row = state.durableJobs.find(row => row.id === scopedDomainId(spec.scope.projectId, spec.id));
      return check(state, spec, principal, !row ? "admission" : (row.body as { stage: string }).stage === "queued" ? "dispatch" : "running");
    }) satisfies JobServices["approveRun"],
    /** For the reader of a run's output. */
    approveExport: (state: MemoryStore, spec: Readonly<JobSpec>, principal: Principal) => check(state, spec, principal, "export"),
  };
}
