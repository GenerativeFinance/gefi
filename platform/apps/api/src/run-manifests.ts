import type { MemoryStore, Repository } from "@gefi/db";
import { authorize, bytesDigest, immutable, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { Attempt, OutputReceipt, RunManifest, verifyManifest } from "@gefi/schemas/domain/manifests";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";

export type RunManifestServices = {
  resolveGrants(state: MemoryStore, principal: Principal): Pick<Admission, "projectIds" | "permissions">;
  checkBindings(state: MemoryStore, principal: Principal, manifest: RunManifest): boolean;
  readPermittedArtifact(
    scope: Scope,
    artifact: Readonly<OutputReceipt["artifact"]>,
    limitBytes: number,
  ): Promise<Uint8Array>;
};

const scopedId = (projectId: string, id: string) => `${projectId}:${id}`;

function precedes(a: string, b: string): boolean {
  // Compare UTC ISO timestamps at the precision supplied in the contract.
  const comparable = (value: string) => value.slice(0, -1).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return comparable(a) < comparable(b);
}

async function checkBytes(receipt: OutputReceipt, manifest: RunManifest, bytes: Uint8Array) {
  if (receipt.artifact.bytes !== bytes.byteLength
    || bytes.byteLength > manifest.body.ceilings.artifactBytes
    || await bytesDigest(bytes) !== receipt.artifact.sha256) {
    throw new Error("artifact_digest_or_size_mismatch");
  }
}

/** Internal repository. The verified subject, current grants, and artifact reader
 * come from server-side composition. Callers provide only domain records and IDs. */
export function createRunManifestRepository(
  repository: Repository,
  verifiedPrincipal: Pick<Principal, "organizationId" | "subject">,
  services: RunManifestServices,
) {
  if (repository.kind !== "postgres") throw new Error("run_manifest_storage_required");
  const { organizationId, subject } = verifiedPrincipal;
  const transaction = <T>(work: (state: MemoryStore, access: Admission, principal: Principal) => Promise<T>) =>
    repository.transaction(organizationId, async state => {
      let principal: Principal;
      try {
        principal = currentPrincipal(state, subject, organizationId);
      } catch (error) {
        if (error instanceof AccessError) throw new Error("not_found");
        throw error;
      }
      const { projectIds, permissions } = services.resolveGrants(state, principal);
      return work(state, { subjectId: principal.userId, tenantId: organizationId, projectIds, permissions }, principal);
    });

  function manifestFor(state: MemoryStore, access: Admission, id: string, permission: "runs:read" | "runs:write") {
    const row = state.runManifests.find(candidate => candidate.id === id);
    if (!row) throw new Error("not_found");
    const manifest = RunManifest.parse(row.manifest);
    authorize(access, manifest.body.scope, permission);
    return manifest;
  }

  function boundOutput(state: MemoryStore, access: Admission, receipt: OutputReceipt) {
    authorize(access, receipt.scope, "runs:write");
    const manifest = manifestFor(state, access, receipt.manifestId, "runs:write");
    const row = state.runAttempts.find(candidate => candidate.id === scopedId(receipt.scope.projectId, receipt.attemptId));
    if (!row || row.runId !== receipt.runId || row.manifestId !== receipt.manifestId
      || receipt.scope.projectId !== manifest.body.scope.projectId
      || receipt.modelVersionId !== manifest.body.modelVersionId
      || precedes(receipt.createdAt, Attempt.parse(row.attempt).createdAt)) {
      throw new Error("output_binding_mismatch");
    }
    if (receipt.artifact.bytes > manifest.body.ceilings.artifactBytes) throw new Error("artifact_digest_or_size_mismatch");
    if (state.runOutputs.some(candidate => candidate.id === scopedId(receipt.scope.projectId, receipt.id))) throw new Error("receipt_exists");
    return manifest;
  }

  function receiptFor(state: MemoryStore, access: Admission, scope: Scope, id: string) {
    authorize(access, scope, "runs:read");
    const row = state.runOutputs.find(candidate => candidate.id === scopedId(scope.projectId, id));
    if (!row) throw new Error("not_found");
    const receipt = OutputReceipt.parse(row.receipt);
    authorize(access, receipt.scope, "runs:read");
    return receipt;
  }

  return {
    async admit(input: unknown) {
      const manifest = await verifyManifest(input);
      return transaction(async (state, access, principal) => {
        authorize(access, manifest.body.scope, "runs:write");
        if (services.checkBindings(state, principal, manifest) !== true) throw new Error("run_binding_unavailable");
        if (!state.runManifests.some(row => row.id === manifest.manifestId)) {
          state.runManifests.push({
            id: manifest.manifestId, organizationId, projectId: manifest.body.scope.projectId,
            manifest, createdAt: new Date(),
          });
        }
        return manifest;
      });
    },
    get(id: string) {
      return transaction(async (state, access) => immutable(manifestFor(state, access, id, "runs:read")));
    },
    attempt(input: unknown) {
      const attempt = Attempt.parse(input);
      return transaction(async (state, access, principal) => {
        const manifest = manifestFor(state, access, attempt.manifestId, "runs:write");
        const projectId = manifest.body.scope.projectId;
        if (services.checkBindings(state, principal, manifest) !== true) throw new Error("run_binding_unavailable");
        if (state.runAttempts.some(row => row.id === scopedId(projectId, attempt.id))) throw new Error("attempt_exists");
        if (attempt.parentAttemptId) {
          const parent = state.runAttempts.find(row => row.id === scopedId(projectId, attempt.parentAttemptId!));
          if (!parent || parent.runId !== attempt.runId || parent.manifestId !== attempt.manifestId
            || precedes(attempt.createdAt, Attempt.parse(parent.attempt).createdAt)) {
            throw new Error("invalid_attempt_lineage");
          }
        } else if (state.runAttempts.some(row => row.projectId === projectId && row.runId === attempt.runId)) {
          throw new Error("retry_requires_parent");
        }
        state.runAttempts.push({
          id: scopedId(projectId, attempt.id), organizationId, projectId, attempt,
          manifestId: attempt.manifestId, runId: attempt.runId,
          parentAttemptId: attempt.parentAttemptId && scopedId(projectId, attempt.parentAttemptId),
          createdAt: new Date(attempt.createdAt),
        });
        return immutable(attempt);
      });
    },
    async recordOutput(input: unknown) {
      const receipt = immutable(OutputReceipt.parse(input));
      const manifest = await transaction(async (state, access, principal) => {
        const manifest = boundOutput(state, access, receipt);
        if (services.checkBindings(state, principal, manifest) !== true) throw new Error("run_binding_unavailable");
        return manifest;
      });
      const bytes = await services.readPermittedArtifact(receipt.scope, receipt.artifact, receipt.artifact.bytes);
      await checkBytes(receipt, manifest, bytes);
      return transaction(async (state, access, principal) => {
        const current = boundOutput(state, access, receipt);
        if (services.checkBindings(state, principal, current) !== true) throw new Error("run_binding_unavailable");
        state.runOutputs.push({
          id: scopedId(receipt.scope.projectId, receipt.id), organizationId, projectId: receipt.scope.projectId, receipt,
          manifestId: receipt.manifestId, runId: receipt.runId, attemptId: scopedId(receipt.scope.projectId, receipt.attemptId),
          createdAt: new Date(receipt.createdAt),
        });
        return receipt;
      });
    },
    receipt(scope: Scope, id: string) {
      return transaction(async (state, access) => immutable(receiptFor(state, access, scope, id)));
    },
    lineage(manifestId: string) {
      return transaction(async (state, access) => {
        manifestFor(state, access, manifestId, "runs:read");
        return state.runAttempts.filter(row => row.manifestId === manifestId)
          .map(row => immutable(Attempt.parse(row.attempt)));
      });
    },
    async retrieve(scope: Scope, id: string) {
      const { receipt, manifest } = await transaction(async (state, access) => {
        const receipt = immutable(receiptFor(state, access, scope, id));
        return { receipt, manifest: manifestFor(state, access, receipt.manifestId, "runs:read") };
      });
      const bytes = Uint8Array.from(await services.readPermittedArtifact(receipt.scope, receipt.artifact, receipt.artifact.bytes));
      await checkBytes(receipt, manifest, bytes);
      await transaction(async (state, access) => { receiptFor(state, access, scope, id); });
      return { receipt, bytes };
    },
  };
}
