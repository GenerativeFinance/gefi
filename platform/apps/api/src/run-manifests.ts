import type { MemoryStore, Repository } from "@gefi/db";
import { authorize, bytesDigest, immutable, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { refusedPlace } from "@gefi/schemas/domain/model-contract";
import { Attempt, OutputReceipt, RunManifest, verifyManifest } from "@gefi/schemas/domain/manifests";
import type { Principal } from "./authorization.js";
import { createDomainAccess, scopedDomainId, type DomainGrants } from "./domain-access.js";

export type RunManifestServices = {
  resolveGrants: DomainGrants;
  checkBindings(state: MemoryStore, principal: Principal, manifest: RunManifest): boolean;
  approveArtifactRead?(state: MemoryStore, principal: Principal, manifest: RunManifest, receipt?: OutputReceipt): boolean | Promise<boolean>;
  /** Runs inside both transactions of recordOutput and throws to refuse. `committing` is true in the one that writes the receipt. */
  approveOutput?(state: MemoryStore, principal: Principal, receipt: OutputReceipt, committing: boolean): void;
  readPermittedArtifact(
    scope: Scope,
    artifact: Readonly<OutputReceipt["artifact"]>,
    limitBytes: number,
    receiptId?: string,
  ): Promise<Uint8Array>;
};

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
  const { organizationId } = verifiedPrincipal;
  const transaction = createDomainAccess(repository, verifiedPrincipal, services.resolveGrants);

  const projectForManifest = (id: string) => (state: MemoryStore) => state.runManifests.find(row => row.id === id)?.projectId;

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
    const row = state.runAttempts.find(candidate => candidate.id === scopedDomainId(receipt.scope.projectId, receipt.attemptId));
    if (!row || row.runId !== receipt.runId || row.manifestId !== receipt.manifestId
      || receipt.scope.projectId !== manifest.body.scope.projectId
      || receipt.modelVersionId !== manifest.body.modelVersionId
      || precedes(receipt.createdAt, Attempt.parse(row.attempt).createdAt)) {
      throw new Error("output_binding_mismatch");
    }
    if (receipt.artifact.bytes > manifest.body.ceilings.artifactBytes) throw new Error("artifact_digest_or_size_mismatch");
    if (state.runOutputs.some(candidate => candidate.id === scopedDomainId(receipt.scope.projectId, receipt.id))) throw new Error("receipt_exists");
    return manifest;
  }

  function receiptFor(state: MemoryStore, access: Admission, scope: Scope, id: string) {
    authorize(access, scope, "runs:read");
    const row = state.runOutputs.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
    if (!row) throw new Error("not_found");
    const receipt = OutputReceipt.parse(row.receipt);
    authorize(access, receipt.scope, "runs:read");
    if (receipt.scope.projectId !== scope.projectId || receipt.scope.tenantId !== scope.tenantId ||
      receipt.runId !== row.runId || receipt.manifestId !== row.manifestId ||
      scopedDomainId(scope.projectId, receipt.attemptId) !== row.attemptId) throw new Error("output_binding_mismatch");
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
      }, manifest.body.scope.projectId);
    },
    get(id: string) {
      return transaction(async (state, access) => immutable(manifestFor(state, access, id, "runs:read")), projectForManifest(id));
    },
    attempt(input: unknown) {
      const attempt = Attempt.parse(input);
      return transaction(async (state, access, principal) => {
        const manifest = manifestFor(state, access, attempt.manifestId, "runs:write");
        const projectId = manifest.body.scope.projectId;
        if (services.checkBindings(state, principal, manifest) !== true) throw new Error("run_binding_unavailable");
        if (state.runAttempts.some(row => row.id === scopedDomainId(projectId, attempt.id))) throw new Error("attempt_exists");
        if (attempt.parentAttemptId) {
          const parent = state.runAttempts.find(row => row.id === scopedDomainId(projectId, attempt.parentAttemptId!));
          if (!parent || parent.runId !== attempt.runId || parent.manifestId !== attempt.manifestId
            || precedes(attempt.createdAt, Attempt.parse(parent.attempt).createdAt)) {
            throw new Error("invalid_attempt_lineage");
          }
        } else if (state.runAttempts.some(row => row.projectId === projectId && row.runId === attempt.runId)) {
          throw new Error("retry_requires_parent");
        }
        state.runAttempts.push({
          id: scopedDomainId(projectId, attempt.id), organizationId, projectId, attempt,
          manifestId: attempt.manifestId, runId: attempt.runId,
          parentAttemptId: attempt.parentAttemptId && scopedDomainId(projectId, attempt.parentAttemptId),
          createdAt: new Date(attempt.createdAt),
        });
        return immutable(attempt);
      }, projectForManifest(attempt.manifestId));
    },
    async recordOutput(input: unknown) {
      const receipt = immutable(OutputReceipt.parse(input));
      const manifest = await transaction(async (state, access, principal) => {
        const manifest = boundOutput(state, access, receipt);
        if (services.checkBindings(state, principal, manifest) !== true) throw new Error("run_binding_unavailable");
        services.approveOutput?.(state, principal, receipt, false);
        return manifest;
      }, receipt.scope.projectId);
      const bytes = await services.readPermittedArtifact(receipt.scope, receipt.artifact, receipt.artifact.bytes);
      await checkBytes(receipt, manifest, bytes);
      return transaction(async (state, access, principal) => {
        const current = boundOutput(state, access, receipt);
        if (services.checkBindings(state, principal, current) !== true) throw new Error("run_binding_unavailable");
        state.runOutputs.push({
          id: scopedDomainId(receipt.scope.projectId, receipt.id), organizationId, projectId: receipt.scope.projectId, receipt,
          manifestId: receipt.manifestId, runId: receipt.runId, attemptId: scopedDomainId(receipt.scope.projectId, receipt.attemptId),
          createdAt: new Date(receipt.createdAt),
        });
        services.approveOutput?.(state, principal, receipt, true);
        return receipt;
      }, receipt.scope.projectId);
    },
    receipt(scope: Scope, id: string) {
      return transaction(async (state, access) => immutable(receiptFor(state, access, scope, id)), scope.projectId);
    },
    lineage(manifestId: string) {
      return transaction(async (state, access) => {
        manifestFor(state, access, manifestId, "runs:read");
        return state.runAttempts.filter(row => row.manifestId === manifestId)
          .map(row => immutable(Attempt.parse(row.attempt)));
      }, projectForManifest(manifestId));
    },
    run(scope: Scope, runId: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "runs:read");
        const candidates = state.runAttempts.filter(row => row.projectId === scope.projectId && row.runId === runId);
        if (candidates.length === 0) throw new Error("not_found");
        const manifest = await verifyManifest(manifestFor(state, access, candidates[0].manifestId, "runs:read"));
        if (candidates.some(row => row.manifestId !== manifest.manifestId)) throw new Error("run_binding_mismatch");
        // #82: whether this reader may see the model a run pinned; the route withholds the pin otherwise.
        return immutable({ runId, manifest, attempts: candidates.map(row => Attempt.parse(row.attempt)),
          modelsReadable: access.permissions.includes("models:read") });
      }, scope.projectId);
    },
    attemptRecord(scope: Scope, id: string) {
      return transaction(async (state, access) => {
        authorize(access, scope, "runs:read");
        const row = state.runAttempts.find(candidate => candidate.id === scopedDomainId(scope.projectId, id));
        if (!row) throw new Error("not_found");
        await verifyManifest(manifestFor(state, access, row.manifestId, "runs:read"));
        const attempt = Attempt.parse(row.attempt);
        const receipts = state.runOutputs.filter(output => output.projectId === scope.projectId && output.attemptId === row.id)
          .map(output => receiptFor(state, access, scope, OutputReceipt.parse(output.receipt).id));
        const observation = access.permissions.includes("evidence:read") && state.experimentResults.find(result =>
          result.projectId === scope.projectId && result.attemptId === row.id && result.manifestId === attempt.manifestId);
        const result = observation ? ExperimentResult.parse(observation.result) : null;
        return immutable({ attempt, receipts, evidence: result ? { id: result.id, status: result.wire.status,
          reason: result.wire.reason ?? null, refusedAt: refusedPlace(result.limitations) } : null });
      }, scope.projectId);
    },
    async retrieve(scope: Scope, id: string) {
      const checkedReceipt = () => transaction(async (state, access, principal) => {
        const receipt = immutable(receiptFor(state, access, scope, id));
        const manifest = await verifyManifest(manifestFor(state, access, receipt.manifestId, "runs:read"));
        const row = state.runAttempts.find(candidate => candidate.id === scopedDomainId(scope.projectId, receipt.attemptId));
        if (!row || row.runId !== receipt.runId || row.manifestId !== receipt.manifestId ||
          receipt.modelVersionId !== manifest.body.modelVersionId) throw new Error("output_binding_mismatch");
        if (services.approveArtifactRead && !await services.approveArtifactRead(state, principal, manifest, receipt)) throw new Error("artifact_use_denied");
        return { receipt, manifest };
      }, scope.projectId);
      const { receipt, manifest } = await checkedReceipt();
      const bytes = Uint8Array.from(await services.readPermittedArtifact(receipt.scope, receipt.artifact, receipt.artifact.bytes, receipt.id));
      await checkBytes(receipt, manifest, bytes);
      await checkedReceipt();
      return { receipt, bytes };
    },
  };
}
