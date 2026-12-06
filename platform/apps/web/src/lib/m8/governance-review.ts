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
        evidenceIdentity: digest.optional(),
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

const observation = reviewScope.shape.observation;
const releaseSchema = z.object({
  id: z.uuid(), organizationId: z.uuid(), reviewId: z.uuid(),
  action: z.enum(["promote", "retire", "rollback"]),
  environment: z.enum(["research", "paper", "live"]),
  status: z.enum(["authorized", "blocked"]), reason: z.string(),
  artifactDigest: digest, monitoringPolicyDigest: digest,
  targetId: z.uuid().nullable(), authorizedBy: z.uuid(), createdAt: z.iso.datetime(),
  currentlyEffective: z.boolean(),
  executionState: z.enum(["not_executed", "outcome_unknown", "completed", "failed", "identity_mismatch"]),
});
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
  observation: observation.optional(),
  releases: z.array(releaseSchema).optional(),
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
  if (packet.effectiveStatus === "approved" && packet.observation &&
      canonical(packet.observation) !== canonical(review.scope.observation))
    throw new Error("Current evidence contradicts the approved scope.");
  const releases = packet.releases ?? [];
  if (new Set(releases.map(r => r.id)).size !== releases.length || releases.some(r =>
    r.reviewId !== review.id || r.organizationId !== review.organizationId ||
    (r.status === "authorized" && (r.artifactDigest !== review.scope.artifactDigest ||
      r.authorizedBy === review.requestedBy || review.reviewerIds.includes(r.authorizedBy))) ||
    (r.currentlyEffective && (r.status !== "authorized" || packet.effectiveStatus !== "approved"))
  )) throw new Error("Release binding does not match.");
  return {
    review,
    decisions,
    events: packet.events,
    observation: packet.observation ?? null,
    releases,
    effectiveStatus: packet.effectiveStatus,
    openFindings: packet.openFindings,
  };
}

export type ReviewRecord = Awaited<ReturnType<typeof readReviewRecord>>;

/** Authorization and execution are separate facts, including after a policy change. */
export function releaseLabel(release: ReviewRecord["releases"][number]) {
  if (release.status === "blocked") return "Release blocked";
  if (release.executionState === "not_executed") return "Authorized, awaiting execution";
  if (release.executionState === "outcome_unknown") return "Execution outcome unknown";
  if (release.executionState === "completed") return "Execution reported completed";
  if (release.executionState === "identity_mismatch") return "Execution identity mismatch";
  return "Execution failed";
}
export function reviewNextActor(record: ReviewRecord) {
  switch (record.effectiveStatus) {
    case "blocked": return "Evidence owner: restore missing permission or evidence, then submit a new scoped review.";
    case "stale": return "Model author: submit a new review against the current policy and evidence. Earlier decisions remain historical.";
    case "findings_open": return "Request author: supply remediation. The finding owner must independently resolve each blocker.";
    case "pending": return "Assigned independent reviewers: inspect this intended use and record a scoped decision.";
    case "rejected": return "Model author: address the recorded reasons and request a new review.";
    case "approved": {
      const current = record.releases.find(release => release.currentlyEffective);
      if (current?.executionState === "not_executed") return "Runtime operator: the authorization is current, but execution has not occurred. Obtain a confirmed runtime outcome.";
      if (current?.executionState === "outcome_unknown") return "Runtime operator: reconcile the dispatched operation before retrying. Its outcome is unknown.";
      if (current?.executionState === "failed" || current?.executionState === "identity_mismatch") return "Runtime operator: investigate the recorded failure or identity mismatch before recovery.";
      if (current?.executionState === "completed") return "Monitoring owner: inspect current measurements and usage permissions. A completed operation is separate from monitoring confirmation.";
      return "Independent release authority: recheck current rights and release scope. Approval alone does not execute a release.";
    }
  }
}
