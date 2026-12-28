import { createHash } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { bytesDigest, canonical, Id, immutable, type Scope } from "@gefi/schemas/domain/common";
import { OutputReceipt, RunManifest } from "@gefi/schemas/domain/manifests";
import { currentPrincipal, type Principal } from "./authorization.js";
import { matchesCurrentDatasetBindings } from "./dataset-rights.js";
import { scopedDomainId, type DomainGrants, type VerifiedDomainPrincipal } from "./domain-access.js";
import { requireLease } from "./durable-jobs.js";
import { createRunManifestRepository, type RunManifestServices } from "./run-manifests.js";

/** A private bucket. Only this service holds it. `create` never replaces an object and answers false if one exists. */
export type OutputObjects = {
  create(key: string, bytes: Uint8Array): Promise<boolean>;
  read(key: string): Promise<Uint8Array | null>;
  /** Every object whose key starts with `prefix`. */
  list(prefix: string): Promise<{ key: string; createdAt: number }[]>;
  remove(key: string): Promise<void>;
};
export type OutputServices = {
  resolveGrants: DomainGrants;
  checkBindings: RunManifestServices["checkBindings"];
  /** The licence and disclosure check of the run's own reader, repeated on every download. */
  approveArtifactRead: NonNullable<RunManifestServices["approveArtifactRead"]>;
  objects: OutputObjects;
  /** True while a legal hold covers this attempt. */
  held(state: MemoryStore, projectId: string, attemptId: string): boolean;
  graceMs: number;
  now?: () => number;
};

const opaque = (...parts: string[]) => createHash("sha256").update(canonical(["run-output", ...parts])).digest("hex");
export const tenantPrefix = (tenantId: string) => `${opaque(tenantId)}/`;
/** Tenant, attempt and content. Nobody outside can derive it from a job or read a name from it without already knowing the ids. */
const attemptPrefix = (tenantId: string, projectId: string, runId: string, attemptId: string) =>
  `${tenantPrefix(tenantId)}${opaque(tenantId, projectId, runId, attemptId)}/`;
export const outputKey = ({ scope, runId, attemptId, artifact }: Pick<OutputReceipt, "scope" | "runId" | "attemptId"> & { artifact: Pick<OutputReceipt["artifact"], "sha256"> }) =>
  `${attemptPrefix(scope.tenantId, scope.projectId, runId, attemptId)}${artifact.sha256}`;

/** Publication of run outputs (#1525). Uploading bytes shows them to nobody. A receipt commits only while the worker still owns
 * the attempt, and people can download only the receipt the job was completed with. */
export function createOutputStore(repository: Repository, principal: VerifiedDomainPrincipal, services: OutputServices) {
  if (repository.kind !== "postgres") throw new Error("output_storage_required");
  if (!Number.isSafeInteger(services.graceMs) || services.graceMs < 1) throw new Error("invalid_output_grace_period");
  const { organizationId } = principal, { objects } = services;
  const now = services.now ?? Date.now;
  const event = (state: MemoryStore, actorId: string, kind: string, subjectId: string, payload: Record<string, unknown>) =>
    void appendAuditEvent(state, { organizationId, actorId, kind, subjectType: "run_output", subjectId, payload, createdAt: new Date(now()) });
  const runs = (change: Partial<RunManifestServices> = {}) => createRunManifestRepository(repository, principal, {
    resolveGrants: services.resolveGrants, checkBindings: services.checkBindings, approveArtifactRead: services.approveArtifactRead,
    readPermittedArtifact: async () => { throw new Error("output_unavailable"); }, ...change,
  });
  const jobOf = (state: MemoryStore, receipt: Pick<OutputReceipt, "scope" | "manifestId" | "runId">) => state.durableJobs.find(row =>
    row.projectId === receipt.scope.projectId && row.manifestId === receipt.manifestId && (row.body as { spec: { runId: string } }).spec.runId === receipt.runId);

  async function readExact(receipt: OutputReceipt) {
    const bytes = await objects.read(outputKey(receipt));
    if (!bytes) throw new Error("output_unavailable");
    if (bytes.byteLength !== receipt.artifact.bytes || await bytesDigest(bytes) !== receipt.artifact.sha256) throw new Error("output_conflict");
    return bytes;
  }

  return {
    /** Safe to repeat with the same receipt and bytes after any failure. */
    async publish(input: unknown, fence: number, bytes: Uint8Array): Promise<OutputReceipt> {
      const receipt = immutable(OutputReceipt.parse(input));
      if (receipt.scope.tenantId !== organizationId) throw new Error("not_found");
      if (bytes.byteLength !== receipt.artifact.bytes || await bytesDigest(bytes) !== receipt.artifact.sha256) throw new Error("output_conflict");
      const attemptKey = scopedDomainId(receipt.scope.projectId, receipt.attemptId);
      let recorded = false;
      const approveOutput = (state: MemoryStore, actor: Principal, _receipt: OutputReceipt, committing: boolean) => {
        const job = jobOf(state, receipt);
        if (!job || job.currentAttemptId !== attemptKey) throw new Error("stale_worker_lease");
        requireLease(job, actor, fence, now());
        if ((job.body as { stage: string }).stage === "cancel_requested") throw new Error("cancellation_requested");
        const manifest = RunManifest.parse(state.runManifests.find(row => row.id === receipt.manifestId)!.manifest);
        if (!matchesCurrentDatasetBindings(state, receipt.scope, manifest.body.datasets, "derived_artifact", "derived_artifact", new Date(now()))) throw new Error("output_rights_unavailable");
        const outputs = state.runOutputs.filter(row => row.projectId === receipt.scope.projectId && row.attemptId === attemptKey);
        if (!committing) { if (outputs.length > 0) throw new Error("output_conflict"); return; }
        if (outputs.length !== 1) throw new Error("output_conflict");
        recorded = true;
        event(state, actor.userId, "run.output_published", scopedDomainId(receipt.scope.projectId, receipt.id), {
          sha256: receipt.artifact.sha256, bytes: receipt.artifact.bytes, manifestId: receipt.manifestId, attemptId: receipt.attemptId, fence,
          rightsRevision: createHash("sha256").update(canonical({ policies: manifest.body.policies, datasets: manifest.body.datasets })).digest("hex"),
          publicationVersion: state.runOutputs.filter(row => row.projectId === receipt.scope.projectId && row.runId === receipt.runId).length,
        });
      };
      // An exact retry after a lost answer. The read needs current rights, and the bytes must still be there.
      const settled = async () => {
        const previous = await runs().receipt(receipt.scope, receipt.id).catch(() => null);
        if (!previous) return false;
        if (canonical(previous) !== canonical(receipt)) throw new Error("output_conflict");
        await readExact(receipt);
        return true;
      };
      if (await settled()) return receipt;
      const recorder = runs({ approveOutput, readPermittedArtifact: async () => {
        // Runs after the first lease check. The object is read back whether or not this call created it.
        await objects.create(outputKey(receipt), Uint8Array.from(bytes));
        return readExact(receipt);
      } });
      try {
        return await recorder.recordOutput(receipt);
      } catch (error) {
        // Two identical calls can race, or the commit can succeed and its answer be lost.
        if ((recorded || (error instanceof Error && ["receipt_exists", "output_conflict"].includes(error.message))) && await settled()) return receipt;
        throw error;
      }
    },

    /** Checks membership, grants, licence and acceptance now, and records the outcome without content or key. */
    async download(scope: Scope, receiptId: string) {
      const id = scopedDomainId(scope.projectId, Id.parse(receiptId));
      const approve: OutputServices["approveArtifactRead"] = async (state, actor, manifest, receipt) => {
        const job = receipt && jobOf(state, receipt);
        if (!job) return false;
        if (job.completedReceiptId !== id) {
          // Superseded or never accepted. Only a reviewer who may read history sees it.
          const grants = services.resolveGrants(state, actor, scope.projectId);
          if (!grants.projectIds.includes(scope.projectId) || !grants.permissions.includes("replay:read")) return false;
        }
        return services.approveArtifactRead(state, actor, manifest, receipt);
      };
      const record = (outcome: "served" | "refused") => repository.transaction(organizationId, async state => {
        const actor = state.users.find(user => user.identitySubject === principal.subject);
        // The subject is recorded only if the receipt exists, so a guess leaves no made-up subject in the log.
        const known = state.runOutputs.some(row => row.id === id && row.organizationId === organizationId);
        if (!known) return;
        event(state, actor?.id ?? "unknown-member", "run.output_access", id, { outcome });
      });
      try {
        const found = await runs({ approveArtifactRead: approve, readPermittedArtifact: async (_scope, _artifact, _limit, requested) => {
          const receipt = await runs().receipt(scope, requested!);
          return readExact(receipt);
        } }).retrieve(scope, receiptId);
        await record("served");
        return found;
      } catch (error) {
        await record("refused");
        throw error;
      }
    },

    /** Removes objects no receipt refers to. An attempt is used once and never gets its lease back, so an object it did not
     * publish in time can never be published later. That makes the check below final, also when a cleanup is interrupted.
     * `skipped` counts objects of an unknown attempt or of a project this caller may not recover jobs in. */
    async reconcile() {
      const summary = { referenced: 0, recent: 0, unresolved: 0, held: 0, skipped: 0, removed: 0 };
      for (const object of await objects.list(tenantPrefix(organizationId))) {
        const found = await repository.transaction(organizationId, async state => {
          const actor = currentPrincipal(state, principal.subject, organizationId);
          const binding = state.jobAttemptBindings.find(row => {
            const job = state.durableJobs.find(job => job.id === row.jobId);
            return job && object.key.startsWith(attemptPrefix(organizationId, row.projectId, (job.body as { spec: { runId: string } }).spec.runId, row.id.slice(row.projectId.length + 1)));
          });
          if (!binding) return "skipped" as const;
          const attemptId = binding.id.slice(binding.projectId.length + 1);
          const grants = services.resolveGrants(state, actor, binding.projectId);
          if (!grants.projectIds.includes(binding.projectId) || !grants.permissions.includes("jobs:recover")) return "skipped" as const;
          if (state.runOutputs.some(row => row.attemptId === binding.id && outputKey(OutputReceipt.parse(row.receipt)) === object.key)) return "referenced" as const;
          const job = state.durableJobs.find(row => row.id === binding.jobId)!;
          if (job.currentAttemptId === binding.id && (job.body as { leaseUntil: string | null }).leaseUntil !== null) return "unresolved" as const;
          if (services.held(state, binding.projectId, attemptId)) return "held" as const;
          if (now() < object.createdAt + services.graceMs) return "recent" as const;
          event(state, actor.userId, "run.output_removal_started", binding.id, { sha256: object.key.slice(-64) });
          return binding.id;
        });
        if (found in summary) { summary[found as keyof typeof summary]++; continue; }
        await objects.remove(object.key);
        await repository.transaction(organizationId, async state => {
          event(state, state.users.find(user => user.identitySubject === principal.subject)?.id ?? "unknown-member", "run.output_removed", found, { sha256: object.key.slice(-64) });
        });
        summary.removed++;
      }
      return summary;
    },
  };
}
