import { createHash } from "node:crypto";
import { canonical, Digest, Id } from "@gefi/schemas/domain/common";
import { RunManifest } from "@gefi/schemas/domain/manifests";
import { z } from "zod";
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

/** This binding is frozen in a manifest admitted by the trusted job planner. */
export const manifestJobExposureIds = createJobExposureResolver((state, spec) => {
  const row = state.runManifests.find(candidate => candidate.id === spec.manifestId &&
    candidate.organizationId === spec.scope.tenantId && candidate.projectId === spec.scope.projectId);
  if (!row) throw new Error("job_exposure_manifest_unavailable");
  const manifest = RunManifest.parse(row.manifest);
  if (createHash("sha256").update("gefi/domain/v1/manifest\0" + canonical(manifest.body)).digest("hex") !== spec.manifestId ||
      manifest.body.scope.tenantId !== spec.scope.tenantId || manifest.body.scope.projectId !== spec.scope.projectId) {
    throw new Error("job_exposure_manifest_mismatch");
  }
  const raw = manifest.body.parameters.jobExposure;
  if (raw === undefined) return;
  const binding = z.object({
    jobId: Id, runId: Id, scopeId: z.uuid(), modelId: z.uuid(), roundId: z.uuid(),
    operationKey: z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/), artifactDigest: Digest,
  }).strict().parse(raw);
  return binding.jobId === spec.id && binding.runId === spec.runId ? binding : undefined;
});
