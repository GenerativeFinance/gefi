import type { MemoryStore } from "@gefi/db";
import type { JobSpec } from "@gefi/schemas/domain/jobs";
import type { JobServices } from "./durable-jobs.js";

type LedgerIdentity = {
  scopeId: string;
  modelId: string;
  roundId: string;
  operationKey: string;
  artifactDigest: string;
};

/** Resolve the immutable operation binding on the server, never from a worker report. */
export function createJobExposureResolver(
  resolveBinding: (state: MemoryStore, spec: Readonly<JobSpec>) => LedgerIdentity | undefined,
): JobServices["exposureReceiptIds"] {
  return (state, spec) => {
    const binding = resolveBinding(state, spec);
    if (!binding) return [];
    const tenant = spec.scope.tenantId;
    const round = state.trainingRounds.find(candidate => candidate.id === binding.roundId && candidate.modelId === binding.modelId);
    const scope = state.protectedPrivacyScopes.find(candidate => candidate.id === binding.scopeId && candidate.organizationId === tenant);
    if (!round || !scope) throw new Error("job_privacy_binding_unavailable");
    return state.privacyReleases.filter(release => release.organizationId === tenant && release.scopeId === binding.scopeId &&
      release.roundId === binding.roundId && release.modelId === binding.modelId && release.operationKey === binding.operationKey &&
      release.artifactDigest === binding.artifactDigest && ["possible", "disclosed"].includes(release.state) &&
      state.privacyReleaseEvents.some(event => event.organizationId === tenant && event.scopeId === release.scopeId &&
        event.releaseId === release.id && event.kind === "disclosure.possible")).map(release => release.id);
  };
}
