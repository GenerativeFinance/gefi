import { DOMAIN_VERSION, type Admission } from "./common";
export const scope = { tenantId: "tenant-a", projectId: "project-a" };
export const admission: Admission = { subjectId: "user-a", tenantId: scope.tenantId, projectIds: [scope.projectId], permissions: ["runs:read", "runs:write", "evidence:write", "evidence:read", "datasets:read", "datasets:write", "jobs:write"] };
export const artifact = { id: "engine-v1", sha256: "a".repeat(64), bytes: 5, mediaType: "application/octet-stream" };
export const manifestBody = { schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: "model-startup-runway", modelVersionId: "version-1", sourceRevision: "a".repeat(40), sourceDigest: "a".repeat(64), environmentDigest: "b".repeat(64), engine: artifact, datasets: [], transforms: [], numericalSemanticsId: "semantics-1", parameters: { seed: 42 }, policies: ["c".repeat(64)], ceilings: { cpuSeconds: 1, memoryBytes: 1024, wallSeconds: 10, artifactBytes: 1024, gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" as const };
export const createdAt = "2026-12-01T00:00:00Z";
