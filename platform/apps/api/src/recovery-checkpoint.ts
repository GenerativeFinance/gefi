import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { AUDIT_CHAIN_START, type ChainResult } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { bytesDigest, canonical, Digest, immutable, Timestamp } from "@gefi/schemas/domain/common";
import { OutputReceipt } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
import type { JobServices } from "./durable-jobs.js";
import { scopedDomainId } from "./domain-access.js";
import { outputKey, tenantPrefix, type OutputObjects } from "./output-store.js";

/** `<project>:<id>`, as the ledger stores it. */
const StoredId = z.string().max(300).regex(/^[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);

const ObjectKey = z.string().regex(/^([a-f0-9]{64}\/){2}[a-f0-9]{64}$/);

/** What one organisation's ledger referred to at one moment (#1526). Kept apart from both stores, because after a restore
 * neither of them can show what it has lost. It holds digests and ids, and no result. */
export const RecoveryCheckpoint = z.object({
  schemaVersion: z.literal("gefi.recovery-checkpoint.v1"), organizationId: z.uuid(), capturedAt: Timestamp,
  audit: z.object({ sequence: z.number().int().nonnegative(), hash: Digest }).strict(),
  jobs: z.array(z.object({ id: StoredId, revision: z.number().int().nonnegative() }).strict()),
  outputs: z.array(z.object({ receiptId: StoredId, key: ObjectKey, bytes: z.number().int().nonnegative() }).strict()),
  /** Uploads that were removed on purpose. An older copy of either store brings them back. */
  removed: z.array(z.object({ attemptId: StoredId, key: ObjectKey }).strict()),
  /** Jobs whose cost is settled. */
  settled: z.array(StoredId),
  /** One digest for each membership and project grant in force. */
  access: z.array(Digest),
  /** What the platform ran on: the PostgreSQL major version, the applied migrations and the calculation images. */
  system: z.object({ postgres: z.number().int().positive(), migrations: Digest, images: z.array(z.string().max(100)) }).strict(),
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
  /** A settled cost that the ledger has forgotten. Settling again could charge twice. */
  | "settlement_missing_from_ledger"
  /** Someone has access again that had been taken away. Nothing may be served. */
  | "access_returned"
  /** The database has other migrations or another major version than when the checkpoint was made. */
  | "system_differs"
  /** The attempt held a lease when the ledger was saved. It may have finished, or still be running. */
  | "attempt_uncertain" };
export type RecoveryReport = { organizationId: string; usable: boolean; ledgerTrusted: boolean; findings: RecoveryFinding[] };

const head = (state: MemoryStore) => state.auditEvents.reduce((last, event) => (event.sequence ?? 0) > last.sequence ? { sequence: event.sequence!, hash: event.hash! } : last,
  { sequence: 0, hash: AUDIT_CHAIN_START });
const published = (state: MemoryStore) => {
  const ids = new Set(state.auditEvents.filter(event => event.kind === "run.output_published").map(event => event.subjectId));
  return state.runOutputs.filter(row => ids.has(row.id)).map(row => ({ id: row.id, attemptId: row.attemptId, receipt: OutputReceipt.parse(row.receipt) }));
};

const removedUploads = (state: MemoryStore, organizationId: string) => state.auditEvents.filter(event => event.kind === "run.output_removed").flatMap(event => {
  const binding = state.jobAttemptBindings.find(row => row.id === event.subjectId), job = binding && state.durableJobs.find(row => row.id === binding.jobId);
  if (!binding || !job) return [];
  const { runId } = (job.body as { spec: { runId: string } }).spec;
  return [{ attemptId: binding.id, key: outputKey({ scope: { tenantId: organizationId, projectId: binding.projectId }, runId, attemptId: binding.id.slice(binding.projectId.length + 1),
    artifact: { sha256: event.payload.sha256 as string } }) }];
});
const settledJobs = (state: MemoryStore) => state.auditEvents.filter(event => event.kind === "spend.settled").map(event => event.subjectId);
const accessNow = (state: MemoryStore, now: number) => [
  ...state.memberships.map(row => ["member", row.userId, row.role]),
  ...state.projectGrants.filter(row => !row.revokedAt && (!row.expiresAt || row.expiresAt.getTime() > now)).map(row => ["grant", row.projectId, row.userId, [...row.permissions].sort(), row.expiresAt?.toISOString() ?? null]),
].map(row => createHash("sha256").update(canonical(row)).digest("hex")).sort();
const imagesUsed = (state: MemoryStore) => [...new Set(state.runManifests.flatMap(row => {
  const image = ((row.manifest as { body?: { parameters?: { calculation?: { image?: unknown } } } }).body?.parameters?.calculation)?.image;
  return typeof image === "string" ? [image] : [];
}))].sort();

export type SystemIdentity = Omit<RecoveryCheckpoint["system"], "images">;
export function captureCheckpoint(repository: Repository, organizationId: string, system: SystemIdentity, now = Date.now()): Promise<RecoveryCheckpoint> {
  return repository.transaction(organizationId, async state => immutable(RecoveryCheckpoint.parse({
    schemaVersion: "gefi.recovery-checkpoint.v1", organizationId, capturedAt: new Date(now).toISOString(), audit: head(state),
    jobs: state.durableJobs.map(row => ({ id: row.id, revision: row.revision })),
    outputs: published(state).map(({ id, receipt }) => ({ receiptId: id, key: outputKey(receipt), bytes: receipt.artifact.bytes })),
    removed: removedUploads(state, organizationId), settled: settledJobs(state), access: accessNow(state, now), system: { ...system, images: imagesUsed(state) },
  })));
}

/** Compares a restored ledger and object store with each other and with the latest checkpoint. It changes neither. The two
 * stores may come from different moments, in either order. `chain` is `verifyAuditChains` of the restored database, run with
 * the checkpoint's audit head. */
export async function verifyRestored(repository: Repository, objects: Pick<OutputObjects, "read" | "list">, input: RecoveryCheckpoint,
  chain: Pick<ChainResult, "ok" | "broken">, system: SystemIdentity, now = Date.now()): Promise<RecoveryReport> {
  const checkpoint = RecoveryCheckpoint.parse(input), { organizationId } = checkpoint;
  const findings: RecoveryFinding[] = [];
  const find = (reason: RecoveryFinding["reason"], subjectId: string | null = null) => { findings.push({ subjectId, reason }); };
  const state = await repository.transaction(organizationId, async state => structuredClone({ auditEvents: state.auditEvents, runOutputs: state.runOutputs,
    durableJobs: state.durableJobs, jobAttemptBindings: state.jobAttemptBindings,
    memberships: state.memberships, projectGrants: state.projectGrants })) as MemoryStore;

  if (!chain.ok) find(chain.broken?.reason === "head_missing" ? "ledger_behind_checkpoint" : chain.broken?.reason === "head_changed" ? "ledger_diverged" : "audit_chain_broken");
  if (system.postgres !== checkpoint.system.postgres || system.migrations !== checkpoint.system.migrations) find("system_differs");
  const ledgerTrusted = findings.length === 0;
  // A ledger that is newer than the checkpoint may rightly contain newer access.
  if (head(state).sequence <= checkpoint.audit.sequence) {
    const then = new Set(checkpoint.access);
    if (accessNow(state, now).some(digest => !then.has(digest))) find("access_returned");
  }
  const settled = new Set(settledJobs(state));
  for (const job of checkpoint.settled) if (!settled.has(job)) find("settlement_missing_from_ledger", job);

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

  const removed = new Map([...checkpoint.removed, ...removedUploads(state, organizationId)].map(row => [row.key, row.attemptId]));
  if (removed.size > 0) for (const { key } of await objects.list(tenantPrefix(organizationId))) if (removed.has(key)) find("removed_object_returned", removed.get(key)!);
  return immutable({ organizationId, usable: findings.length === 0, ledgerTrusted, findings });
}

/** Wraps `approveRun` after a restore. With an untrusted ledger nothing is admitted or dispatched. Otherwise only the jobs with a
 * finding stay closed, until a new report no longer lists them. */
export function recoveryHold(report: RecoveryReport, approveRun: JobServices["approveRun"]): JobServices["approveRun"] {
  const jobs = new Set(report.findings.filter(finding => ["attempt_uncertain", "job_missing_from_ledger", "settlement_missing_from_ledger"].includes(finding.reason)).map(finding => finding.subjectId));
  return (state, spec, principal) => {
    if (spec.scope.tenantId !== report.organizationId || !report.ledgerTrusted) return false;
    return !jobs.has(scopedDomainId(spec.scope.projectId, spec.id)) && approveRun(state, spec, principal);
  };
}

const StoredReport = z.object({ organizationId: z.uuid(), usable: z.boolean(), ledgerTrusted: z.boolean(),
  findings: z.array(z.object({ subjectId: StoredId.nullable(), reason: z.string() }).strict()) }).strict();
/** The report that a restored server must start with. It refuses to start at all when nothing may be served. */
export function recoveryReportFromEnvironment(env: NodeJS.ProcessEnv): RecoveryReport | undefined {
  if (env.GEFI_RECOVERY_REPORT === undefined) return;
  const report = StoredReport.parse(JSON.parse(readFileSync(env.GEFI_RECOVERY_REPORT, "utf8"))) as RecoveryReport;
  if (report.organizationId !== env.GEFI_ORGANIZATION_ID) throw new Error("recovery_report_for_another_organisation");
  if (!report.ledgerTrusted || report.findings.some(finding => finding.reason === "access_returned")) throw new Error("recovery_not_accepted");
  return report;
}
