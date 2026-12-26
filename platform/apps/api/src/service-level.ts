import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { FrozenObjective, ServiceObjective, type Operation, type Partition } from "@gefi/schemas/domain/service-report";
import type { JobSpec, JobStage } from "@gefi/schemas/domain/jobs";
import { scopedDomainId } from "./domain-access.js";
import type { JobServices } from "./durable-jobs.js";

const FROZEN = "service.objective_frozen";

/** Wraps `approveRun`: a job's objective and deadline are recorded in the transaction that admits it. A job without an objective
 * is still admitted. The report then shows it and gives no rate. */
export function freezeObjective(approveRun: JobServices["approveRun"], objectiveFor: (spec: Readonly<JobSpec>) => ServiceObjective | null, now: () => number = Date.now): JobServices["approveRun"] {
  return (state, spec, principal) => {
    if (approveRun(state, spec, principal) !== true) return false;
    const subjectId = scopedDomainId(spec.scope.projectId, spec.id);
    if (state.durableJobs.some(row => row.id === subjectId)) return true;
    const objective = objectiveFor(spec), time = now();
    if (objective) {
      const frozen: FrozenObjective = { objective: ServiceObjective.parse(objective), admittedAt: new Date(time).toISOString(), deadline: new Date(time + objective.deadlineSeconds * 1000).toISOString() };
      appendAuditEvent(state, { organizationId: spec.scope.tenantId, actorId: principal.userId, kind: FROZEN, subjectType: "job", subjectId, createdAt: new Date(time), payload: { ...frozen } });
    }
    return true;
  };
}

/** Reads one organisation's jobs for the internal report. It changes nothing. Operators call it for the platform, so it takes no user. */
export function readOperations(repository: Repository, organizationId: string, customerCancelled: (state: MemoryStore, jobId: string) => boolean, now: () => number = Date.now): Promise<Partition> {
  return repository.transaction(organizationId, async state => {
    const payloads = (kind: string, jobId: string) => state.auditEvents.filter(event => event.kind === kind && event.subjectId === jobId).map(event => event.payload);
    const operations = state.durableJobs.map((row): Operation => {
      const frozen = payloads(FROZEN, row.id)[0], settled = payloads("spend.settled", row.id)[0] as { costMinor: string; currency: string } | undefined;
      const late = payloads("spend.adjusted", row.id).reduce((sum, payload) => sum + BigInt((payload.entry as { amountMinor: string }).amountMinor), 0n);
      return { id: row.id, admittedAt: row.createdAt.toISOString(), frozen: frozen ? FrozenObjective.parse(frozen) : null, revision: row.revision,
        events: state.durableJobEvents.filter(event => event.jobId === row.id).sort((a, b) => a.revision - b.revision)
          .map(({ revision, event }) => { const { stage, at, reason } = event as { stage: JobStage; at: string; reason: string | null }; return { stage, at, reason, revision }; }),
        attempts: state.jobAttemptBindings.filter(binding => binding.jobId === row.id).length,
        receiptPresent: row.completedReceiptId !== null && state.runOutputs.some(output => output.id === row.completedReceiptId),
        customerCancelled: customerCancelled(state, row.id), cost: settled ? { currency: settled.currency, minor: String(BigInt(settled.costMinor) + late) } : null };
    });
    return { id: organizationId, readAt: new Date(now()).toISOString(), operations };
  });
}
