import { reviewIdSchema, type ReviewRecord } from "./governance-review";

export type ReviewLocation = { reviewId?: string; findingId?: string; artifact?: boolean };

export function readReviewLocation(search: string): ReviewLocation {
  const params = new URLSearchParams(search);
  const id = (name: string) => {
    const values = params.getAll(name);
    return values.length === 1 ? reviewIdSchema.safeParse(values[0]).data?.toLowerCase() : undefined;
  };
  const reviewId = id("review");
  if (!reviewId) return {};
  const findingId = id("finding");
  if (!findingId) return { reviewId };
  const artifact = params.getAll("evidence");
  return { reviewId, findingId, artifact: artifact.length === 1 && artifact[0] === "submitted" };
}

const REVIEW_ID_FORMAT = "36 characters, such as 123e4567-e89b-12d3-a456-426614174000";
/** Shown beside the Review ID field. No request is made in either case. */
export const REVIEW_ID_ERROR = `Enter the full review ID: ${REVIEW_ID_FORMAT}. Nothing was requested.`;
export const REVIEW_LINK_ERROR = `The link did not contain one complete review ID. Nothing was requested. Enter the full ID: ${REVIEW_ID_FORMAT}.`;

/** The message for a link that names a review badly (cut short, empty or repeated), or null. Never echoes the value. */
export function reviewLinkError(search: string) {
  return new URLSearchParams(search).has("review") && !readReviewLocation(search).reviewId ? REVIEW_LINK_ERROR : null;
}

export function reviewRecordHref({ reviewId, findingId, artifact }: ReviewLocation) {
  const params = new URLSearchParams();
  if (reviewId) {
    params.set("review", reviewId);
    if (findingId) {
      params.set("finding", findingId);
      if (artifact) params.set("evidence", "submitted");
    }
  }
  return "/reviews/record" + (params.size ? `?${params}` : "");
}

type SubmittedReview = ReviewRecord["review"];

export async function readSubmittedReviewArtifact(review: SubmittedReview, signal: AbortSignal, fetcher = fetch) {
  const response = await fetcher(`/api/control/v1/governance/reviews/${review.id}/artifacts/${review.artifactId}`, {
    cache: "no-store",
    signal,
  });
  if (response.status === 401 || response.status === 403) return { status: "restricted" } as const;
  if (!response.ok) return { status: "unavailable" } as const;
  const expected = review.scope.artifactDigest;
  if (response.headers.get("x-content-sha256") !== expected) return { status: "mismatched" } as const;
  const bytes = await response.arrayBuffer();
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte =>
    byte.toString(16).padStart(2, "0")).join("");
  if (sha256 !== expected) return { status: "mismatched" } as const;
  return { status: "verified", text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) } as const;
}
