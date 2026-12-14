import { bytesDigest, canonical, Digest, Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { purchaseReviewHref, purchaseSources, readPurchaseArchive, readPurchaseCase } from "./purchase-review";

export const purchaseMeasurementHref = purchaseReviewHref + "&view=measurement-period";
export const originalAllocationHref = purchaseReviewHref + "&view=allocation&observation=reference-allocation#ppa-case";

const minor = z.string().regex(/^(0|[1-9]\d*)$/);
const source = z.object({
  allocationId: Id, supersedes: Id.nullable(), reportId: Id, reportRevision: Id,
  valuationDate: z.iso.date(), releasedOn: z.iso.date(), assetId: Id,
  fairValueMinor: minor, deferredTaxLiabilityMinor: minor, contingentFairValueMinor: minor,
}).strict();
const revision = z.object({
  source, sourceSha256: Digest, inputSha256: Digest, outputSha256: Digest,
  input: z.object({ assets: z.array(z.object({ id: Id }).passthrough()) }).passthrough(),
  observed: z.record(z.string(), z.unknown()),
}).strict();
const fixture = z.object({
  id: Id, scope: z.string(), planSha256: Digest,
  baseline: z.object({
    profile: z.literal(purchaseSources.allocation.profile), caseId: z.literal("reference-allocation"),
    archiveSha256: z.literal(purchaseSources.allocation.sha), producerSha256: Digest,
  }).strict(),
  versions: z.tuple([revision, revision]),
}).strict();

function hash(body: unknown) {
  return bytesDigest(new TextEncoder().encode(canonical(body)));
}

async function readRevision(value: z.infer<typeof revision>) {
  const stamped = value.source;
  const view = readPurchaseCase("allocation", { id: stamped.allocationId, input: value.input, observed: value.observed });
  if (view?.kind !== "result" || view.checks.some(check => check.state !== "Reconciles")) return null;
  const { input } = view;
  if (stamped.valuationDate !== input.valuationDate || stamped.releasedOn <= stamped.valuationDate ||
      stamped.fairValueMinor !== input.assets.find(item => item.id === stamped.assetId)?.fairValueMinor ||
      stamped.deferredTaxLiabilityMinor !== input.deferredTaxLiabilityMinor ||
      stamped.contingentFairValueMinor !== input.contingentFairValueMinor) return null;
  const [sourceSha, inputSha, outputSha] = await Promise.all([hash(stamped), hash(value.input), hash(value.observed)]);
  if (sourceSha !== value.sourceSha256 || inputSha !== value.inputSha256 || outputSha !== value.outputSha256) return null;
  return { ...value, view };
}

/** Verify the source lineage and reuse the original reviewer’s exact allocation checks. */
export async function readMeasurementComparison(evidence: unknown, allocationArchive: unknown) {
  const parsed = fixture.safeParse(evidence);
  const frozen = readPurchaseArchive("allocation", allocationArchive);
  if (!parsed.success || !frozen || parsed.data.baseline.producerSha256 !== frozen.moduleSha256) return null;
  const anchor = frozen.cases.find(item => item.id === parsed.data.baseline.caseId);
  const [original, revised] = await Promise.all(parsed.data.versions.map(readRevision));
  if (!anchor || !original || !revised || canonical(anchor.input) !== canonical(original.input) ||
      canonical(anchor.observed) !== canonical(original.observed)) return null;
  const early = original.source;
  const late = revised.source;
  if (early.supersedes !== null || late.supersedes !== early.allocationId || late.allocationId === early.allocationId ||
      late.reportId !== early.reportId || late.reportRevision === early.reportRevision || late.releasedOn <= early.releasedOn ||
      late.assetId !== early.assetId || late.valuationDate !== early.valuationDate) return null;
  const adjusted = {
    ...original.input, deferredTaxLiabilityMinor: late.deferredTaxLiabilityMinor,
    contingentFairValueMinor: late.contingentFairValueMinor,
    assets: original.input.assets.map(asset => asset.id === late.assetId ? { ...asset, fairValueMinor: late.fairValueMinor } : asset),
  };
  if (canonical(adjusted) !== canonical(revised.input)) return null;
  const prior = original.view.allocation;
  const current = revised.view.allocation;
  if (prior.signedResidualMinor === null || current.signedResidualMinor === null) return null;
  const delta = (after: string, before: string) => BigInt(after) - BigInt(before);
  const fair = delta(late.fairValueMinor, early.fairValueMinor);
  const tax = delta(late.deferredTaxLiabilityMinor, early.deferredTaxLiabilityMinor);
  const consideration = delta(late.contingentFairValueMinor, early.contingentFairValueMinor);
  const signed = delta(current.signedResidualMinor, prior.signedResidualMinor);
  if (signed !== consideration - (fair - tax)) return null;
  return { original, revised, signedResidualChangeMinor: signed.toString() };
}
