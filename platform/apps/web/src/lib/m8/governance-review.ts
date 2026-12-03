import { canonical } from "@gefi/schemas/domain/common";
import { z } from "zod";

export const reviewIdSchema = z.uuid();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const evidence = z
  .object({
    status: z.enum(["passed", "failed", "blocked", "not_run", "inconclusive"]),
    artifactDigest: digest.nullable(),
  })
  .strict();

const reviewScope = z
  .object({
    modelId: z.uuid(),
    artifactId: z.uuid(),
    intendedUse: z.string(),
    modelVersion: z.number().int().positive(),
    artifactModelVersion: z.number().int().positive(),
    artifactDigest: digest,
    observation: z
      .object({
        supported: z.boolean(),
        manifestDigest: digest.nullable(),
        datasetDigests: z.array(digest),
        policyDigest: digest,
        proof: evidence,
        evaluation: evidence,
        monitoringPolicyDigest: digest,
        allowedEnvironments: z.array(z.enum(["research", "paper"])),
      })
      .strict(),
  })
  .strict();

const reviewResponse = z.object({
  review: z.object({
    id: reviewIdSchema,
    organizationId: z.uuid(),
    modelId: z.uuid(),
    artifactId: z.uuid(),
    scopeHash: digest,
    scope: reviewScope,
    requestedBy: z.uuid(),
    reviewerIds: z.array(z.uuid()).min(1),
    reason: z.string(),
    createdAt: z.iso.datetime(),
  }),
  effectiveStatus: z.enum([
    "pending",
    "approved",
    "rejected",
    "stale",
    "blocked",
    "findings_open",
  ]),
  events: z.array(
    z.object({
      id: z.uuid(),
      reviewId: reviewIdSchema,
      organizationId: z.uuid(),
      actorId: z.uuid(),
      kind: z.string(),
      reason: z.string(),
      payload: z.record(z.string(), z.unknown()),
      createdAt: z.iso.datetime(),
    }),
  ),
  openFindings: z.array(z.uuid()),
});

const decisionPayload = z.object({
  decision: z.enum(["approve", "reject"]),
  scopeHash: digest,
});
export type ReviewStatus = z.infer<typeof reviewResponse>["effectiveStatus"];

export async function readReviewRecord(response: unknown, requestedId: string) {
  const packet = reviewResponse.parse(response);
  const { review } = packet;
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical(review.scope)),
  );
  const scopeHash = Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (
    review.id !== requestedId ||
    review.scope.modelId !== review.modelId ||
    review.scope.artifactId !== review.artifactId ||
    review.scope.modelVersion !== review.scope.artifactModelVersion ||
    scopeHash !== review.scopeHash ||
    new Set(review.reviewerIds).size !== review.reviewerIds.length ||
    review.reviewerIds.includes(review.requestedBy) ||
    packet.events.some(
      (event) =>
        event.reviewId !== review.id ||
        event.organizationId !== review.organizationId,
    )
  )
    throw new Error("Review binding does not match.");

  const decisions = packet.events
    .filter((event) => event.kind === "decision.recorded")
    .map((event) => {
      const payload = decisionPayload.parse(event.payload);
      if (
        payload.scopeHash !== review.scopeHash ||
        !review.reviewerIds.includes(event.actorId)
      ) {
        throw new Error("Decision binding does not match.");
      }
      return { ...event, decision: payload.decision };
    });
  return {
    review,
    decisions,
    effectiveStatus: packet.effectiveStatus,
    openFindings: packet.openFindings,
  };
}

export type ReviewRecord = Awaited<ReturnType<typeof readReviewRecord>>;
