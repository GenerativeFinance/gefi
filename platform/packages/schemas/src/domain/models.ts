import { z } from "zod";
import { DOMAIN_VERSION, Digest, Id } from "./common";

export const Capability = z.enum(["deterministic", "prediction", "generative", "narrative", "federation", "genuine_proof"]);
export const ArtifactIdentity = z.object({ id: Id, sha256: Digest, mediaType: z.string().min(1), bytes: z.number().int().nonnegative().safe() }).strict();
export const ModelDefinition = z.object({
  schemaVersion: z.literal(DOMAIN_VERSION), id: Id, experimentId: z.string().regex(/^GF-M(0[1-9]|[1-8][0-9]|9[0-2])$/),
  sourceId: Id, slug: Id, name: z.string().min(1), family: z.string().min(1), purpose: z.string().min(1),
  permittedUse: z.array(z.string().min(1)).min(1), availability: z.enum(["planned", "implemented"]),
  capabilities: z.array(Capability), inputSchema: z.record(z.string(), z.json()), outputSchema: z.record(z.string(), z.json()),
  evaluationRequirements: z.array(z.string().min(1)).min(1), initialExperimentStatus: z.literal("not_run"),
}).strict().superRefine((m, ctx) => {
  if (m.availability === "planned" && m.capabilities.length) ctx.addIssue({ code: "custom", message: "planned model cannot claim executable capabilities" });
  if (new Set(m.capabilities).size !== m.capabilities.length) ctx.addIssue({ code: "custom", message: "duplicate capability" });
});
export const ModelVersion = z.object({
  schemaVersion: z.literal(DOMAIN_VERSION), id: Id, definitionId: Id, version: z.string().min(1),
  engine: ArtifactIdentity, configuration: ArtifactIdentity, environment: ArtifactIdentity,
  capabilities: z.array(Capability).min(1), acceptedEvidenceIds: z.array(Id).min(1),
}).strict();
export type ModelDefinition = z.infer<typeof ModelDefinition>;
export type ModelVersion = z.infer<typeof ModelVersion>;

export function validateRegistry(input: unknown): ModelDefinition[] {
  const models = z.array(ModelDefinition).length(92).parse(input);
  for (const key of ["id", "sourceId", "slug", "experimentId"] as const)
    if (new Set(models.map((m) => m[key])).size !== 92) throw new Error(`duplicate_${key}`);
  if (models.some((m, i) => m.experimentId !== `GF-M${String(i + 1).padStart(2, "0")}`)) throw new Error("catalogue_order_or_identity");
  return models;
}
export function capabilityResponse(definition: ModelDefinition, version: ModelVersion | undefined, capability: z.infer<typeof Capability>, acceptedImplementation?: (version: ModelVersion) => boolean) {
  ModelDefinition.parse(definition); Capability.parse(capability);
  if (!version || definition.availability !== "implemented") return { status: "blocked" as const, reason: "model_not_implemented" };
  ModelVersion.parse(version);
  if (version.definitionId !== definition.id) return { status: "blocked" as const, reason: "version_definition_mismatch" };
  if (!acceptedImplementation?.(version)) return { status: "blocked" as const, reason: "accepted_implementation_evidence_unavailable" };
  if (!definition.capabilities.includes(capability) || !version.capabilities.includes(capability)) return { status: "blocked" as const, reason: "unsupported_capability" };
  return { status: "available" as const, definitionId: definition.id, versionId: version.id };
}
