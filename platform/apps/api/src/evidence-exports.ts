import { randomUUID } from "node:crypto";
import type { MemoryStore, Repository } from "@gefi/db";
import { authorize, type Scope } from "@gefi/schemas/domain/common";
import { ReviewScope } from "@gefi/schemas/domain/evidence-bundle";
import { buildEvidencePack } from "@gefi/schemas/domain/evidence-pack";
import type { OutputReceipt, RunManifest } from "@gefi/schemas/domain/manifests";
import { AccessError } from "./authorization.js";
import { currentDatasetUse } from "./dataset-rights.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { EVIDENCE_READ, evidenceReviewStates, type ReadProtocol, type ReviewSubject } from "./evidence-reviews.js";
import { resolveProjectGrants } from "./project-admission.js";
import { projectEvidenceServices } from "./project-evidence-routes.js";

/** Reads one model's row of the model evidence register from the served checkout, or undefined when it holds none. */
export type ReadRegisterRow = (modelDefinitionId: string) => Promise<unknown>;
export type EvidenceExportOptions = { readProtocol?: ReadProtocol; readRegisterRow?: ReadRegisterRow };

/** One code per state that is not an approval of this exact evidence. */
const REFUSALS = { none: "evidence_export_review_missing", pending: "evidence_export_review_pending",
  rejected: "evidence_export_review_rejected", stale: "evidence_export_review_stale" } as const;

/** Why the output may not leave now, under the rule the artifact read uses. Null when it may. */
async function withheldReason(repository: Repository, state: MemoryStore, actor: Parameters<typeof resolveProjectGrants>[1], scope: Scope, manifest: RunManifest, receipt: OutputReceipt) {
  if (await projectEvidenceServices(repository).approveArtifactRead!(state, actor, manifest, receipt)) return null;
  for (const { snapshotId } of manifest.body.datasets) {
    const decision = currentDatasetUse(state, scope, snapshotId, "derived_artifact", "derived_artifact", new Date());
    if (decision.status !== "permitted") return { snapshotId, reason: decision.reason };
  }
  return { snapshotId: null, reason: "current_policy_differs_from_the_run" };
}

/** Exports one result whose exact evidence a current review approved for the stated use (#1267). */
export function exportEvidence(repository: Repository, principal: VerifiedDomainPrincipal, scope: Scope, subject: ReviewSubject, use: ReviewScope, options: EvidenceExportOptions) {
  return createDomainAccess(repository, principal, resolveProjectGrants)(async (state, access, actor) => {
    for (const permission of EVIDENCE_READ) authorize(access, scope, permission);
    const reviewed = await evidenceReviewStates(state, scope, subject, options.readProtocol);
    if (reviewed.datasets) authorize(access, scope, "datasets:read");
    const { bundle, records, states, approvedBy } = reviewed;
    const current = states[use];
    if (current !== "approved") throw new AccessError(403, REFUSALS[current]);
    const withheld = records.receipt === null ? null
      : await withheldReason(repository, state, actor, scope, records.manifest as RunManifest, records.receipt as OutputReceipt);
    const pack = await buildEvidencePack({ bundle, records, scope: use, states, withheld,
      registerRow: await options.readRegisterRow?.(bundle.subject.modelDefinitionId) ?? null });
    // The receipt's anchor: `pnpm evidence:verify <archive> --contents-sha256 <this>` ties a downloaded file to this event.
    state.auditEvents.push({ id: randomUUID(), organizationId: scope.tenantId, actorId: actor.userId, kind: "evidence.review.exported", subjectType: "evidence_review",
      subjectId: approvedBy[use]!, payload: { subject, scope: use, subjectDigest: bundle.subjectDigest, bundleDigest: bundle.bundleDigest,
        contentsSha256: pack.contentsSha256, archiveSha256: pack.sha256, outputWithheld: withheld !== null }, createdAt: new Date() });
    return { ...pack, bundleDigest: bundle.bundleDigest };
  }, scope.projectId);
}
