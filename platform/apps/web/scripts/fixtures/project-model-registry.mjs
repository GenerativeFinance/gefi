// Shared synthetic owner-API bodies for the #82 registry unit test and browser check. Shapes follow
// platform/apps/api/src/project-model-routes.ts; values are fictional.
const artifact = (id, fill) => ({ id, sha256: fill.repeat(64), mediaType: "application/octet-stream", bytes: 1024 });
export const version = (id, overrides = {}) => ({
  version: {
    schemaVersion: "gefi.domain.v1", id, definitionId: "cash-flow-runway", version: "1.0.0",
    engine: artifact("runway-engine", "a"), configuration: artifact("runway-config", "b"), environment: artifact("runway-env", "c"),
    capabilities: ["deterministic"], acceptedEvidenceIds: ["evidence-1"],
  },
  source: { sourceRevision: "5b90ae9f00d1", sourceDigest: "d".repeat(64), environmentDigest: "c".repeat(64) },
  evidenceStatus: "bound",
  activations: [{ activationId: "act-1", capability: "deterministic", status: "active", reason: null, recordDigest: "e".repeat(64), createdAt: "2026-12-04T10:00:00.000Z" }],
  exactCash: { status: "available", profile: "deterministic_calendar_cash" },
  ...overrides,
});
export const registry = (versions) => ({
  definitions: [{ id: "cash-flow-runway", slug: "cash-flow-runway", experimentId: "GF-M38", name: "Cash flow and runway",
    availability: "planned", projectAvailability: "implemented", activeCapabilities: ["deterministic"] }],
  versions: versions.map((id, i) => ({ id, definitionId: "cash-flow-runway", version: `1.${i}.0` })),
  activations: [],
});
