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
