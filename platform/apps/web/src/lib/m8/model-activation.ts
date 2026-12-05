import { z } from "zod";
import type { Metric as RecordedMetric } from "@gefi/schemas/domain/evidence";

// Read projection of one project's model activations (#416; GF-M38 runway for #113). The owner API re-evaluates every
// activation on each read; the browser only displays what it returns. Callers without evidence:read receive the
// redacted view (status and digest only), so every evidence field is optional here.
const sha = z.string().regex(/^[0-9a-f]{64}$/);
// Typed read projection: importing the evidence repository at runtime would pull server classes
// into the browser adapter and plain Node's strip-only test loader. Keep the owner's metric shape.
const metric: z.ZodType<z.infer<typeof RecordedMetric>> = z.object({
  id: z.string(), unit: z.string().min(1), value: z.number().finite().nullable(),
  denominator: z.number().positive().finite().nullable(), interval: z.tuple([z.number().finite(), z.number().finite()]).nullable(),
}).superRefine((m, ctx) => {
  if (m.interval && (m.value === null || m.interval[0] > m.interval[1] || m.value < m.interval[0] || m.value > m.interval[1]))
    ctx.addIssue({ code: "custom", message: "Invalid recorded metric interval" });
});
export const activationRecord = z.object({
  definitionId: z.string(), experimentId: z.string(), experimentVersion: z.string(), capability: z.string(),
  modelVersion: z.object({ id: z.string(), version: z.string(), engine: z.object({ id: z.string(), sha256: sha, bytes: z.number() }) }),
  source: z.object({ sourceRevision: z.string(), sourceDigest: z.string(), environmentDigest: z.string() }),
  manifestId: z.string(), attemptId: z.string(), resultId: z.string(), evidenceDigest: sha, criteriaDigest: z.string(),
  outputs: z.array(z.object({ role: z.string(), receiptId: z.string(), sha256: sha, bytes: z.number() })),
  outcome: z.object({ status: z.string(), computation: z.string().optional(), evaluated: z.string().optional(), metrics: z.array(metric) }),
  permittedUse: z.array(z.string()), limitations: z.array(z.string()),
  proof: z.object({ capability: z.string(), status: z.string().optional() }),
});
export const activationView = z.object({
  activationId: z.string(), capability: z.string(), status: z.enum(["active", "revoked", "blocked"]), reason: z.string().nullable(),
  recordDigest: z.string(), createdAt: z.string(),
  record: activationRecord.optional(), approvedBy: z.string().optional(), approvalReason: z.string().optional(),
  revocation: z.object({ createdAt: z.string(), revokedBy: z.string().optional(), reason: z.string().optional() }).nullable(),
});
export type ActivationView = z.infer<typeof activationView>;

/** Plain-language reasons for an activation that no longer grants its capability. */
const BLOCKED: Record<string, string> = {
  activation_revoked: "An owner or admin revoked this activation.",
  superseded_by_later_attempt: "A later attempt of the same experiment superseded the result this activation cited.",
  experiment_not_passed: "The cited experiment result no longer evaluates as passed against its frozen plan.",
  activation_evidence_changed: "The evidence no longer matches what was approved, so the activation is held.",
  experiment_outputs_unavailable: "A required evidence artifact is no longer available.",
  experiment_result_unavailable: "The cited experiment result is no longer available to this project.",
  experiment_version_binding_mismatch: "The cited evidence is not bound to this exact model version.",
  definition_unavailable: "The model definition is unavailable.",
};

export type ActivationSummary = { tone: "success" | "warning"; title: string; detail: string };

/** What the user is told about one activation: available only while the owner reports it active. */
export function summarizeActivation(view: ActivationView): ActivationSummary {
  if (view.status === "active")
    return { tone: "success", title: `Available · ${view.capability}`,
      detail: "Active in this project for this exact version and capability. The shared catalogue entry is unchanged." };
  const reason = view.reason ?? "unknown";
  const title = view.status === "revoked" ? `Revoked · ${view.capability}` : `Unavailable · ${view.capability}`;
  return { tone: "warning", title, detail: `${BLOCKED[reason] ?? "The owner reported this activation as unavailable."} (${reason})` };
}

/** One display line per metric, with its unit and population. */
export function metricLine(m: z.infer<typeof metric>) {
  const of = m.denominator === null || m.denominator === undefined ? "" : ` (n=${m.denominator})`;
  const interval = m.interval ? ` · interval [${m.interval[0]}, ${m.interval[1]}] ${m.unit}` : "";
  return `${m.id}: ${m.value === null ? "not reported" : m.value} ${m.unit}${of}${interval}`;
}
