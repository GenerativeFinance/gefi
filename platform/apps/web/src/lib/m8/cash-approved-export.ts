import type { CashReview } from "./authorized-cash.ts";

export function approvedCashExport(review: CashReview, selected: { projectId: string; runId: string; receiptSha: string }) {
  const path = `/v1/financial/cash-runs/${selected.runId}/reviews/${review.reviewId}/export`;
  if (review.effectiveStatus !== "approved" || !review.export || review.export.uri !== path
    || review.runId !== selected.runId || review.projectId !== selected.projectId
    || review.export.sha256 !== selected.receiptSha || review.binding.artifact.sha256 !== selected.receiptSha) return null;
  return { path, sha256: review.export.sha256, runId: selected.runId, reviewId: review.reviewId, bindingDigest: review.bindingDigest };
}

export function hasCashExportScope(headers: Headers, approved: NonNullable<ReturnType<typeof approvedCashExport>>) {
  return headers.get("x-gefi-cash-run") === approved.runId
    && headers.get("x-gefi-cash-review") === approved.reviewId
    && headers.get("x-gefi-review-binding") === approved.bindingDigest;
}
