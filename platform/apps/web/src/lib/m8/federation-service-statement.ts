// #1578: what /federations can say from the product itself. The claim is the text the API serves as `privacyClaim`
// (apps/api/src/public-privacy-claim.test.ts holds the two equal). The other sentences restate checks that are in the
// merged API code: apps/api/src/index.ts refuses a non-demo round whose approved roster has fewer than three ids, and
// apps/api/src/contributions.ts (freezePolicy) accepts only participants of the caller's own organization. This page
// reads no round, budget or health answer, and nothing here starts anything.
import { PUBLIC_PRIVACY_CLAIM } from "@gefi/schemas";

/** The owner's answer on group size. It is a decision on paper: the product does not enforce it between institutions. */
export const OWNER_MINIMUM_GROUP =
  "The owner decided on 25 Dec 2026 that a combined result needs at least three institutions. Legal counsel has not reviewed this, and the product does not enforce it.";

export const SERVICE_STATEMENT = {
  heading: "What the service states today",
  claim: PUBLIC_PRIVACY_CLAIM,
  source: "This is the privacy statement the service returns when a round is created or read, with a budget answer and with a health answer. It is printed here from the shared source file, unchanged; this page did not ask the service for it.",
  enforced: [
    "Outside a demo, the service refuses to create a round with fewer than three approved participants.",
    "Outside a demo, every approved participant in a round must belong to the one organization that creates it. The service does not accept a round between institutions.",
  ],
  ownerDecision: OWNER_MINIMUM_GROUP,
  pageLimits: [
    "This page reads no round. Run FR-118, its four participants and its quorum of 3 are example data kept with this page, not answers from the service.",
    "Nothing on this page starts a round. Starting a round between institutions stays on hold.",
  ],
} as const;
