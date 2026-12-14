import fixture from "./claim-screening-states-fixture.json";

/**
 * #125 read-only screening states for retained GF-M12 development claims. A claim is referred for
 * human review, had no rule triggered, or could not be screened. A claim that could not be screened
 * is never shown as clear and carries no adverse inference. Nothing here denies, flags as fraud or
 * changes a claim.
 */
export type ScreeningState = "referred" | "no_rule_triggered" | "screening_unavailable";
export type ScreenedImage = {
  imageId: string; fileName: string; payloadSha256: string; byteSize: number;
  hashSupplied: boolean; suppliedExifPresent: boolean; encodedExifPresent: boolean;
  metadataOrigin: string; asOf: string;
};
export type ScreenedClaim = {
  claimId: string; state: ScreeningState; images: ScreenedImage[];
  detectedPairs: { imageId: string; sourceImageId: string; distance: number; byteEqual: boolean }[];
};
export const screening = fixture as unknown as {
  dataKind: "synthetic_development"; stage: string;
  source: { revision: string; profile: string; result: string; resultSha256: string; resultCanonicalSha256: string };
  rule: { threshold: number; method: string; action: string; automatedDenial: "not_supported" };
  abstentionCounts: Record<string, number>;
  unavailableAuthoredAsReuse: { claims: number; contentReuseImages: number };
  limitations: string[];
  claims: ScreenedClaim[];
};

/** Demo perspectives only. Choosing one never changes anyone's real access. */
export const PERSPECTIVES = {
  reviewer: { name: "Claims reviewer", detail: "Demo perspective with evidence access: sees image files, payload digests and matched source images." },
  viewer: { name: "Workspace viewer", detail: "Demo perspective without evidence access: sees screening states and counts only." },
} as const;
export type Perspective = keyof typeof PERSPECTIVES;

export const QUEUES = {
  all: { name: "All claims", states: ["screening_unavailable", "referred", "no_rule_triggered"] },
  unavailable: { name: "Manual review: screening unavailable", states: ["screening_unavailable"] },
  referred: { name: "Referred for human review", states: ["referred"] },
  no_rule: { name: "No rule triggered", states: ["no_rule_triggered"] },
} as const satisfies Record<string, { name: string; states: readonly ScreeningState[] }>;
export type Queue = keyof typeof QUEUES;

export const STATES: Record<ScreeningState, { heading: string; detail: string; recovery: string | null }> = {
  screening_unavailable: {
    heading: "Screening unavailable · not cleared",
    detail: "No perceptual hash was supplied and no capture metadata is present, so the exact-match rule could not run. This is not a clearance and not a finding.",
    recovery: "Route to manual image review. Request the original capture or a supplied hash before screening again. Draw no adverse inference from the missing metadata.",
  },
  referred: {
    heading: "Referred for human review · not a fraud finding",
    detail: "An image's perceptual hash exactly matched another image. Legitimate edits or sharing can match, so a reviewer decides. Automated denial is not supported.",
    recovery: null,
  },
  no_rule_triggered: {
    heading: "No rule triggered · not a clearance",
    detail: "The exact-match rule ran and found no match. It does not detect near duplicates, so this is not evidence that the images are original.",
    recovery: null,
  },
};

export type ScreeningSelection =
  | { kind: "index"; perspective: Perspective; queue: Queue }
  | { kind: "claim"; claim: ScreenedClaim; perspective: Perspective; queue: Queue }
  | { kind: "unavailable"; perspective: Perspective; queue: Queue; reason: string };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? undefined : value);

export function screeningSelection(
  claim: string | string[] | undefined, queue: string | string[] | undefined, as: string | string[] | undefined,
): ScreeningSelection {
  const perspectiveValue = one(as) ?? "reviewer";
  const perspective: Perspective = perspectiveValue in PERSPECTIVES ? perspectiveValue as Perspective : "viewer";
  const queueValue = one(queue) ?? "all";
  const chosenQueue: Queue = queueValue in QUEUES ? queueValue as Queue : "all";
  if (one(as) !== undefined && !(perspectiveValue in PERSPECTIVES))
    return { kind: "unavailable", perspective, queue: chosenQueue, reason: "This perspective is not one of the demo perspectives. Evidence stays withheld." };
  if (queue !== undefined && !(queueValue in QUEUES))
    return { kind: "unavailable", perspective, queue: chosenQueue, reason: "This queue is not one of the screening queues." };
  if (claim === undefined) return { kind: "index", perspective, queue: chosenQueue };
  const found = screening.claims.find(item => item.claimId === one(claim));
  return found ? { kind: "claim", claim: found, perspective, queue: chosenQueue }
    : { kind: "unavailable", perspective, queue: chosenQueue, reason: "No retained claim has this identifier." };
}

export const screeningHref = (claim: string | null, queue: Queue, perspective: Perspective) => {
  const query = new URLSearchParams();
  if (claim) query.set("claim", claim);
  if (queue !== "all") query.set("queue", queue);
  if (perspective !== "reviewer") query.set("as", perspective);
  const text = query.toString();
  return `/models/claim-fraud-vision/screening${text ? `?${text}` : ""}`;
};

/** Claims in a queue, the unavailable ones first so they are not lost below the referrals. */
export function queueClaims(queue: Queue): ScreenedClaim[] {
  const states: readonly ScreeningState[] = QUEUES[queue].states;
  return states.flatMap(state => screening.claims.filter(claim => claim.state === state));
}

export const stateCounts = () => Object.fromEntries(
  (Object.keys(STATES) as ScreeningState[]).map(state => [state, screening.claims.filter(claim => claim.state === state).length]),
) as Record<ScreeningState, number>;

/** What is missing from a claim's images, in words. Empty for a claim that could be screened. */
export function missingInputs(claim: ScreenedClaim): string[] {
  const missing: string[] = [];
  if (claim.images.some(image => !image.hashSupplied)) missing.push("perceptual hash");
  if (claim.images.some(image => !image.suppliedExifPresent && !image.encodedExifPresent)) missing.push("capture metadata (EXIF)");
  return missing;
}
