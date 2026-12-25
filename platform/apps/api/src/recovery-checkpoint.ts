import { AUDIT_CHAIN_START, type ChainResult } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { bytesDigest, Digest, immutable, Timestamp } from "@gefi/schemas/domain/common";
import { OutputReceipt } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import type { JobServices } from "./durable-jobs.js";
import { scopedDomainId } from "./domain-access.js";
import { outputKey, tenantPrefix, type OutputObjects } from "./output-store.js";

/** `<project>:<id>`, as the ledger stores it. */
const StoredId = z.string().max(300).regex(/^[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);

/** What one organisation's ledger referred to at one moment (#1526). Kept apart from both stores, because after a restore
 * neither of them can show what it has lost. It holds digests and ids, and no result. */
export const RecoveryCheckpoint = z.object({
  schemaVersion: z.literal("gefi.recovery-checkpoint.v1"), organizationId: z.uuid(), capturedAt: Timestamp,
  audit: z.object({ sequence: z.number().int().nonnegative(), hash: Digest }).strict(),
  jobs: z.array(z.object({ id: StoredId, revision: z.number().int().nonnegative() }).strict()),
  outputs: z.array(z.object({ receiptId: StoredId, key: z.string().regex(/^([a-f0-9]{64}\/){2}[a-f0-9]{64}$/), bytes: z.number().int().nonnegative() }).strict()),
}).strict();
export type RecoveryCheckpoint = z.infer<typeof RecoveryCheckpoint>;

export type RecoveryFinding = { subjectId: string | null; reason:
  /** The ledger itself cannot be trusted or is older than the checkpoint. Everything stays closed. */
  | "audit_chain_broken" | "ledger_behind_checkpoint" | "ledger_diverged"
  /** A published result whose object is gone or differs. */
  | "object_missing" | "object_changed"
  /** The object survived, but the ledger that explains it did not. */
  | "output_missing_from_ledger" | "job_missing_from_ledger"
  /** Bytes that the ledger says were removed are back. */
  | "removed_object_returned"
  /** The attempt held a lease when the ledger was saved. It may have finished, or still be running. */
  | "attempt_uncertain" };
export type RecoveryReport = { organizationId: string; usable: boolean; ledgerTrusted: boolean; findings: RecoveryFinding[] };

const head = (state: MemoryStore) => state.auditEvents.reduce((last, event) => (event.sequence ?? 0) > last.sequence ? { sequence: event.sequence!, hash: event.hash! } : last,
  { sequence: 0, hash: AUDIT_CHAIN_START });
const published = (state: MemoryStore) => {
  const ids = new Set(state.auditEvents.filter(event => event.kind === "run.output_published").map(event => event.subjectId));
  return state.runOutputs.filter(row => ids.has(row.id)).map(row => ({ id: row.id, attemptId: row.attemptId, receipt: OutputReceipt.parse(row.receipt) }));
};

export function captureCheckpoint(repository: Repository, organizationId: string, now = Date.now()): Promise<RecoveryCheckpoint> {
  return repository.transaction(organizationId, async state => immutable(RecoveryCheckpoint.parse({
    schemaVersion: "gefi.recovery-checkpoint.v1", organizationId, capturedAt: new Date(now).toISOString(), audit: head(state),
    jobs: state.durableJobs.map(row => ({ id: row.id, revision: row.revision })),
    outputs: published(state).map(({ id, receipt }) => ({ receiptId: id, key: outputKey(receipt), bytes: receipt.artifact.bytes })),
  })));
}

/** Compares a restored ledger and object store with each other and with the latest checkpoint. It changes neither. The two
 * stores may come from different moments, in either order. `chain` is `verifyAuditChains` of the restored database, run with
 * the checkpoint's audit head. */
export async function verifyRestored(repository: Repository, objects: Pick<OutputObjects, "read" | "list">, input: RecoveryCheckpoint,
  chain: Pick<ChainResult, "ok" | "broken">): Promise<RecoveryReport> {
  const checkpoint = RecoveryCheckpoint.parse(input), { organizationId } = checkpoint;
  const findings: RecoveryFinding[] = [];
  const find = (reason: RecoveryFinding["reason"], subjectId: string | null = null) => { findings.push({ subjectId, reason }); };
  const state = await repository.transaction(organizationId, async state => structuredClone({ auditEvents: state.auditEvents, runOutputs: state.runOutputs,
    durableJobs: state.durableJobs, jobAttemptBindings: state.jobAttemptBindings })) as MemoryStore;

  if (!chain.ok) find(chain.broken?.reason === "head_missing" ? "ledger_behind_checkpoint" : chain.broken?.reason === "head_changed" ? "ledger_diverged" : "audit_chain_broken");
  const ledgerTrusted = findings.length === 0;

  const outputs = published(state), known = new Set(outputs.map(output => output.id));
  for (const { id, receipt } of outputs) {
    const bytes = await objects.read(outputKey(receipt));
    if (!bytes) find("object_missing", id);
    else if (bytes.byteLength !== receipt.artifact.bytes || await bytesDigest(bytes) !== receipt.artifact.sha256) find("object_changed", id);
  }
  for (const output of checkpoint.outputs) if (!known.has(output.receiptId)) find("output_missing_from_ledger", output.receiptId);
  const jobs = new Map(state.durableJobs.map(row => [row.id, row]));
  for (const job of checkpoint.jobs) if ((jobs.get(job.id)?.revision ?? -1) < job.revision) find("job_missing_from_ledger", job.id);
  for (const row of state.durableJobs) if ((row.body as { leaseUntil: string | null }).leaseUntil !== null) find("attempt_uncertain", row.id);

  const removed = state.auditEvents.filter(event => event.kind === "run.output_removed").map(event => ({ attemptId: event.subjectId, sha256: event.payload.sha256 as string }));
  if (removed.length > 0) {
    const present = new Set((await objects.list(tenantPrefix(organizationId))).map(object => object.key));
    for (const { attemptId, sha256 } of removed) {
      const binding = state.jobAttemptBindings.find(row => row.id === attemptId), job = binding && jobs.get(binding.jobId);
      if (!binding || !job) continue;
      const { runId } = (job.body as { spec: { runId: string } }).spec;
      const key = outputKey({ scope: { tenantId: organizationId, projectId: binding.projectId }, runId, attemptId: binding.id.slice(binding.projectId.length + 1), artifact: { sha256 } });
      if (present.has(key)) find("removed_object_returned", attemptId);
    }
  }
  return immutable({ organizationId, usable: findings.length === 0, ledgerTrusted, findings });
}

/** Wraps `approveRun` after a restore. With an untrusted ledger nothing is admitted or dispatched. Otherwise only the jobs with a
 * finding stay closed, until a new report no longer lists them. */
export function recoveryHold(report: RecoveryReport, approveRun: JobServices["approveRun"]): JobServices["approveRun"] {
  const jobs = new Set(report.findings.filter(finding => ["attempt_uncertain", "job_missing_from_ledger"].includes(finding.reason)).map(finding => finding.subjectId));
  return (state, spec, principal) => {
    if (spec.scope.tenantId !== report.organizationId || !report.ledgerTrusted) return false;
    return !jobs.has(scopedDomainId(spec.scope.projectId, spec.id)) && approveRun(state, spec, principal);
  };
}
