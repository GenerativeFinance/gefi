import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { appendAuditEvent, AUDIT_CHAIN_START, type ChainHead, type ChainResult } from "@gefi/audit-events";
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
  jobs: z.array(z.object({ id: StoredId, attempt: z.number().int().nonnegative(), ended: z.boolean() }).strict()),
  outputs: z.array(z.object({ receiptId: StoredId, key: ObjectKey, bytes: z.number().int().nonnegative() }).strict()),
  /** Uploads that were removed on purpose. An older copy of either store brings them back. */
  removed: z.array(z.object({ attemptId: StoredId, key: ObjectKey }).strict()),
  /** Jobs whose cost is settled. */
  settled: z.array(StoredId),
  /** One digest for each way in that was open: members, grants, projects, invitations and sessions. */
  access: z.array(Digest),
  /** What the platform ran on: the PostgreSQL major version and the applied migrations, which are compared, and the calculation
   * images, which tell the operator what the workers need. */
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
  /** Someone has access that the checkpoint does not show and no later audit event explains. Nothing may be served. */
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
type AuditEventRow = MemoryStore["auditEvents"][number];
type Access = { subjectId: string; digest: string; explains: (event: AuditEventRow) => boolean };
/** Every way in that is open now. `explains` names the audit events that open it. A disabled person has none. */
function accessNow(state: MemoryStore, now: number): Access[] {
  const digest = (row: unknown[]) => createHash("sha256").update(canonical(row)).digest("hex");
  const enabled = new Set(state.users.filter(user => !user.disabledAt).map(user => user.id)), iso = (value: Date | null) => value?.toISOString() ?? null;
  const live = (row: { revokedAt: Date | null; expiresAt: Date | null }) => !row.revokedAt && (!row.expiresAt || row.expiresAt.getTime() > now);
  const named = (event: AuditEventRow, kind: string, subjectId: string) => event.kind === kind && event.subjectId === subjectId;
  return [
    ...state.memberships.filter(row => enabled.has(row.userId)).map(row => ({ subjectId: `member:${row.userId}`, digest: digest(["member", row.userId, row.role]),
      explains: (event: AuditEventRow) => event.payload.role === row.role && (event.kind === "invitation.accepted" && event.payload.userId === row.userId || named(event, "member.role_changed", row.userId)) })),
    ...state.projectGrants.filter(row => live(row) && enabled.has(row.userId)).map(row => {
      const terms = { permissions: [...row.permissions].sort(), expiresAt: iso(row.expiresAt) };
      return { subjectId: `grant:${row.projectId}:${row.userId}`, digest: digest(["grant", row.projectId, row.userId, terms.permissions, terms.expiresAt]),
        explains: (event: AuditEventRow) => named(event, "project.created", row.projectId) && event.actorId === row.userId ||
          (named(event, "project_grant.granted", row.projectId) || named(event, "project_grant.changed", row.projectId)) && event.payload.userId === row.userId
          && canonical({ permissions: event.payload.permissions, expiresAt: event.payload.expiresAt }) === canonical(terms) };
    }),
    // Only an operator gives these, in SQL, so no audit event explains them.
    ...state.datasetProviderGrants.filter(row => live(row) && enabled.has(row.userId)).map(row => ({ subjectId: `provider:${row.projectId}:${row.userId}`,
      digest: digest(["provider", row.projectId, row.userId, row.providerId, iso(row.expiresAt)]), explains: () => false })),
    ...state.domainProjects.filter(row => !row.archivedAt).map(row => ({ subjectId: `project:${row.id}`, digest: digest(["project", row.id]),
      explains: (event: AuditEventRow) => named(event, "project.created", row.id) })),
    ...state.invitations.filter(row => live(row) && !row.acceptedAt).map(row => ({ subjectId: `invitation:${row.id}`, digest: digest(["invitation", row.id, row.role]),
      explains: (event: AuditEventRow) => named(event, "invitation.created", row.id) })),
    ...state.browserSessions.filter(row => live(row) && enabled.has(row.userId)).map(row => ({ subjectId: `session:${row.id}`, digest: digest(["session", row.id]),
      explains: (event: AuditEventRow) => named(event, "browser_session.created", row.id) })),
  ];
}
const imagesUsed = (state: MemoryStore) => [...new Set(state.runManifests.flatMap(row => {
  const image = ((row.manifest as { body?: { parameters?: { calculation?: { image?: unknown } } } }).body?.parameters?.calculation)?.image;
  return typeof image === "string" ? [image] : [];
}))].sort();

/** An attempt that a backup already knows is found through its lease. What matters here is a later attempt, or the end. */
const progress = (row: MemoryStore["durableJobs"][number]) => {
  const { attempt, stage } = row.body as { attempt: number; stage: string };
  return { attempt, ended: ["completed", "failed", "canceled"].includes(stage) };
};
const LOSS_ACCEPTED = "recovery.loss_accepted";
/** The owner's recorded decision to go on without what the ledger lost between a backup and this checkpoint. */
const acceptedLoss = (state: MemoryStore, checkpoint: RecoveryCheckpoint) => state.auditEvents.find(event => event.kind === LOSS_ACCEPTED && event.payload.checkpointHash === checkpoint.audit.hash
  && event.payload.checkpointSequence === checkpoint.audit.sequence && event.payload.keptThrough === event.sequence! - 1);

/** Records that decision in the restored ledger. It names the exact events that are gone. Nothing else is accepted with it:
 * returned access and a broken chain still keep the platform closed. */
export async function acceptLoss(repository: Repository, input: RecoveryCheckpoint, decision: { requestedBy: string; reference: string }) {
  const checkpoint = RecoveryCheckpoint.parse(input), { organizationId, audit } = checkpoint, { requestedBy, reference } = decision;
  if (!/^[\w.:/#-]{1,200}$/.test(reference)) throw new Error("recovery_reference_invalid");
  return repository.transaction(organizationId, async state => {
    if (!state.memberships.some(row => row.userId === requestedBy && row.role === "owner")) throw new Error("recovery_needs_an_owner");
    const keptThrough = acceptedLoss(state, checkpoint)?.payload.keptThrough as number | undefined ?? head(state).sequence;
    if (keptThrough >= audit.sequence) throw new Error("recovery_nothing_lost");
    if (!acceptedLoss(state, checkpoint)) appendAuditEvent(state, { organizationId, actorId: requestedBy, kind: LOSS_ACCEPTED, subjectType: "organization", subjectId: organizationId,
      payload: { reference, checkpointSequence: audit.sequence, checkpointHash: audit.hash, keptThrough } });
    return { lost: { from: keptThrough + 1, through: audit.sequence } };
  });
}

export type SystemIdentity = Omit<RecoveryCheckpoint["system"], "images">;
export function captureCheckpoint(repository: Repository, organization: string, system: SystemIdentity, now = Date.now()): Promise<RecoveryCheckpoint> {
  const organizationId = organization.toLowerCase(); // As the ledger and the object keys spell it.
  return repository.transaction(organizationId, async state => immutable(RecoveryCheckpoint.parse({
    schemaVersion: "gefi.recovery-checkpoint.v1", organizationId, capturedAt: new Date(now).toISOString(), audit: head(state),
    jobs: state.durableJobs.map(row => ({ id: row.id, ...progress(row) })),
    outputs: published(state).map(({ id, receipt }) => ({ receiptId: id, key: outputKey(receipt), bytes: receipt.artifact.bytes })),
    removed: removedUploads(state, organizationId), settled: settledJobs(state), access: accessNow(state, now).map(row => row.digest).sort(), system: { ...system, images: imagesUsed(state) },
  })));
}

/** Compares a restored ledger and object store with each other and with the latest checkpoint. It changes neither. The two
 * stores may come from different moments, in either order. `chainWith` is `verifyAuditChains` of the restored database, for an
 * earlier audit head or none. */
export async function verifyRestored(repository: Repository, objects: Pick<OutputObjects, "read" | "list">, input: RecoveryCheckpoint,
  chainWith: (head: ChainHead | null) => Promise<Pick<ChainResult, "ok" | "broken">>, system: SystemIdentity, now = Date.now()): Promise<RecoveryReport> {
  const checkpoint = RecoveryCheckpoint.parse(input), { organizationId } = checkpoint;
  const findings: RecoveryFinding[] = [];
  const find = (reason: RecoveryFinding["reason"], subjectId: string | null = null) => { findings.push({ subjectId, reason }); };
  const state = await repository.transaction(organizationId, async state => structuredClone({ auditEvents: state.auditEvents, runOutputs: state.runOutputs,
    durableJobs: state.durableJobs, jobAttemptBindings: state.jobAttemptBindings,
    users: state.users, memberships: state.memberships, projectGrants: state.projectGrants, datasetProviderGrants: state.datasetProviderGrants,
    domainProjects: state.domainProjects, invitations: state.invitations, browserSessions: state.browserSessions })) as MemoryStore;
  // After an accepted loss the ledger continues with other events, so the checkpoint's head no longer belongs to it.
  const accepted = acceptedLoss(state, checkpoint), chain = await chainWith(accepted ? null : checkpoint.audit);

  if (!chain.ok) find(chain.broken?.reason === "head_missing" ? "ledger_behind_checkpoint" : chain.broken?.reason === "head_changed" ? "ledger_diverged" : "audit_chain_broken");
  if (system.postgres !== checkpoint.system.postgres || system.migrations !== checkpoint.system.migrations) find("system_differs");
  const ledgerTrusted = findings.length === 0;
  const then = new Set(checkpoint.access), since = accepted?.sequence ?? checkpoint.audit.sequence, later = state.auditEvents.filter(event => event.sequence! > since);
  for (const access of accessNow(state, now)) if (!then.has(access.digest) && !later.some(access.explains)) find("access_returned", access.subjectId);
  const settled = new Set(settledJobs(state));
  for (const job of checkpoint.settled) if (!settled.has(job)) find("settlement_missing_from_ledger", job);

  const outputs = published(state), known = new Set(outputs.map(output => output.id));
  for (const { id, receipt } of outputs) {
    const bytes = await objects.read(outputKey(receipt));
    if (!bytes) find("object_missing", id);
    else if (bytes.byteLength !== receipt.artifact.bytes || await bytesDigest(bytes) !== receipt.artifact.sha256) find("object_changed", id);
  }
  for (const output of checkpoint.outputs) if (!known.has(output.receiptId) && !accepted) find("output_missing_from_ledger", output.receiptId);
  const jobs = new Map(state.durableJobs.map(row => [row.id, row]));
  for (const job of checkpoint.jobs) {
    const row = jobs.get(job.id), now = row && progress(row);
    if (now ? !now.ended && (job.ended || now.attempt < job.attempt) : !accepted) find("job_missing_from_ledger", job.id);
  }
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
  findings: z.array(z.object({ subjectId: z.string().max(300).nullable(), reason: z.string() }).strict()) }).strict();
/** The report that a restored server must start with. It refuses to start at all when nothing may be served. */
export function recoveryReportFromEnvironment(env: NodeJS.ProcessEnv): RecoveryReport | undefined {
  if (env.GEFI_RECOVERY_REPORT === undefined) return;
  const report = StoredReport.parse(JSON.parse(readFileSync(env.GEFI_RECOVERY_REPORT, "utf8"))) as RecoveryReport;
  if (report.organizationId !== env.GEFI_ORGANIZATION_ID?.toLowerCase()) throw new Error("recovery_report_for_another_organisation");
  if (!report.ledgerTrusted || report.findings.some(finding => finding.reason === "access_returned")) throw new Error("recovery_not_accepted");
  return report;
}
