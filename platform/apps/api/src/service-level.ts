import { appendAuditEvent } from "@gefi/audit-events";
import { openForReport, type MemoryStore, type Repository } from "@gefi/db";
import { Timestamp } from "@gefi/schemas/domain/common";
import { FrozenObjective, ServiceObjective, serviceReport, type Operation, type Partition, type ServiceReport } from "@gefi/schemas/domain/service-report";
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

/** The internal report on every organisation, for a window that has closed. An organisation that cannot be read stays in the report as
 * missing, so there is no rate. `failed` gets the kind of error only, because its text can hold stored values. */
export async function internalServiceReport(url: string, input: { from: string; until: string; currencies: readonly string[] }, failed: (organizationId: string, kind: string) => void = () => undefined): Promise<ServiceReport> {
  const window = { from: Timestamp.parse(input.from), until: Timestamp.parse(input.until) }, asOf = new Date().toISOString();
  if (Date.parse(window.from) >= Date.parse(window.until)) throw new Error("invalid_window");
  if (Date.parse(window.until) > Date.parse(asOf)) throw new Error("window_not_closed");
  const { organizationIds, repository } = await openForReport(url);
  try {
    const partitions: Partition[] = [];
    // One at a time: each read holds that organisation's lock, and no two should wait together.
    for (const id of organizationIds) {
      try {
        // Nothing records who asked for a cancellation yet, so every cancellation counts as a failure.
        partitions.push(await readOperations(repository, id, () => false));
      } catch (error) {
        failed(id, String((error as { code?: unknown }).code ?? (error as Error).name));
      }
    }
    return serviceReport({ window, asOf, expectedPartitions: organizationIds, partitions, currencies: input.currencies, traces: null });
  } finally {
    await repository.close();
  }
}
