export * from "./model-graph";
export * from "./privacy";
export * from "./fl";

import { z } from "zod";

export const AuditEventSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid().optional(),
  actorId: z.string().optional(),
  kind: z.string(),
  subjectType: z.string(),
  subjectId: z.string(),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string().datetime(),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

/**
 * Public-facing privacy claim, never absolute privacy (#64). It matches the `privacyClaim` the API serves.
 * The earlier secure-aggregation and tracked (ε,δ) wording is a design target, not a current claim;
 * see platform/docs/threat-model.md.
 */
export const PUBLIC_PRIVACY_CLAIM =
  "Ordinary private aggregation, enforced differential privacy and full-workload proof assurance are unavailable. " +
  "Explicit reference/demo outputs do not establish those guarantees.";

export * from "./service-contracts";
export * from "./evidence-status";
export * from "./result-metrics";
