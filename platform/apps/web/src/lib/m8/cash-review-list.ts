// #82 / #1558: every review recorded for the opened run, which one to show, and one key per review request.
import type { CashReview } from "./authorized-cash.ts";

export type ListedReview = { reviewId: string; effectiveStatus: CashReview["effectiveStatus"]; createdAt?: string };

export const newestFirst = (reviews: readonly ListedReview[]) =>
  [...reviews].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));

/** The review a link names, or the newest. A named review the owner did not list is never replaced by another one. */
export function chooseReview(reviews: readonly ListedReview[], named?: string):
  { state: "none" } | { state: "unlisted"; reviewId: string } | { state: "open"; reviewId: string } {
  if (named) return reviews.some((review) => review.reviewId === named) ? { state: "open", reviewId: named } : { state: "unlisted", reviewId: named };
  const newest = newestFirst(reviews)[0];
  return newest ? { state: "open", reviewId: newest.reviewId } : { state: "none" };
}

/** Keeps the list in step with a review that was just read, requested or decided. A new one goes first. */
export function withReview(reviews: readonly ListedReview[], read: Pick<CashReview, "reviewId" | "effectiveStatus" | "createdAt">): ListedReview[] {
  const { reviewId, effectiveStatus, createdAt } = read;
  return reviews.some((review) => review.reviewId === reviewId)
    ? reviews.map((review) => review.reviewId === reviewId ? { ...review, effectiveStatus } : review)
    : [{ reviewId, effectiveStatus, createdAt }, ...reviews];
}

/** One idempotency key per exact request until the owner confirms it, so a retry cannot record a second review. */
export function requestKeys(create: () => string = () => crypto.randomUUID()) {
  const keys = new Map<string, { key: string; known: ReadonlySet<string> }>();
  const name = (runId: string, reviewerIds: readonly string[], reason: string) => JSON.stringify([runId, reviewerIds, reason]);
  return {
    /** `known` holds the reviews already listed when the request is first sent. */
    keyFor(runId: string, reviewerIds: readonly string[], reason: string, known: readonly string[] = []) {
      const request = name(runId, reviewerIds, reason);
      if (!keys.has(request)) keys.set(request, { key: create(), known: new Set(known) });
      return keys.get(request)!.key;
    },
    /** After a confirmed answer, the same words ask for a new review. */
    confirmed(runId: string, reviewerIds: readonly string[], reason: string) { keys.delete(name(runId, reviewerIds, reason)); },
    /** A review read later with the same words, and not listed before, confirms a request whose answer was lost. */
    seen({ runId, reviewerIds, reason, reviewId }: Pick<CashReview, "runId" | "reviewerIds" | "reason" | "reviewId">) {
      const request = name(runId, reviewerIds, reason);
      if (keys.get(request)?.known.has(reviewId) === false) keys.delete(request);
    },
    clear() { keys.clear(); },
  };
}
