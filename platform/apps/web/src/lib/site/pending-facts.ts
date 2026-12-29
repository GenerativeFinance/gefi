/**
 * Facts the public site may not state yet (#328 trust path).
 *
 * Each entry names what is unknown, who must confirm it and what a visitor can rely on or
 * do meanwhile. Pages render these through <PendingFact>, and /legal lists them all as
 * "Open items", so an unconfirmed value can't be quietly filled in or left as a "[...]"
 * placeholder. When an owner confirms a fact, replace its <PendingFact> with the confirmed
 * text and delete the entry here; pending-facts.test.mjs keeps the two in step.
 */
export const PENDING_AS_OF = "7 Dec 2026";

export const OWNERS = {
  privacy: "Privacy policy owner",
  commercial: "Commercial owner",
  contact: "Contact operations",
} as const;
export type OwnerKey = keyof typeof OWNERS;

export type PendingFactEntry = Readonly<{
  /** What is not yet confirmed, as a noun phrase. */
  item: string;
  owner: OwnerKey;
  /** What a visitor can rely on or do until it is confirmed. */
  meanwhile: string;
  /** Date of this entry's status, when it is later than PENDING_AS_OF. */
  asOf?: string;
  /** Public page where the gap shows. */
  page: "/privacy" | "/legal" | "/pricing" | "/contact";
}>;

export const PENDING_FACTS = {
  "cash-processor": {
    item: "Owner cash-service processing providers and regions",
    owner: "privacy",
    meanwhile: "The authorized cash route calls the configured owner service. Its processing providers and regions are not reported by the current interface.",
    page: "/privacy",
  },
  "cash-audience": {
    item: "Owner cash-service recipient and onward-sharing terms",
    owner: "privacy",
    meanwhile: "Current project grants govern service reads and export rechecks. The current interface does not report a complete recipient or onward-sharing policy.",
    page: "/privacy",
  },
  "cash-training": {
    item: "Training-use terms for owner-stored cash inputs, results and reviews",
    owner: "privacy",
    meanwhile: "Training use is not reported by the current interface. Availability of a run or approval does not establish training permission.",
    page: "/privacy",
  },
  "cash-retention": {
    item: "Retention and deletion scope for owner-stored cash records and audit history",
    owner: "privacy",
    meanwhile: "Reloading does not delete owner-stored records. Retention periods and deletion scope, including audit history, are not reported by the current interface.",
    page: "/legal",
  },
  "personal-processor": {
    item: "My workspace processing providers and regions",
    owner: "privacy",
    meanwhile: "My workspace takes synthetic figures only. Do not enter real company figures.",
    page: "/privacy",
  },
  "personal-training": {
    item: "Training-use terms for runs and report drafts saved to My workspace",
    owner: "privacy",
    meanwhile: "Training use is not confirmed. My workspace takes synthetic figures only.",
    page: "/privacy",
  },
  "personal-retention": {
    item: "How long My workspace keeps saved runs and drafts, and what deletion removes",
    owner: "privacy",
    meanwhile: "Saved runs and drafts stay until they are removed. To keep nothing on a service, use the calculator without saving.",
    page: "/privacy",
  },
  "contact-processor": {
    item: "Web hosting and form service providers, and their processing regions, for contact requests",
    owner: "privacy",
    meanwhile: "Leave sensitive personal or financial details out of contact messages.",
    page: "/privacy",
  },
  "contact-training": {
    item: "Training-use terms for contact messages, including the delivery provider",
    owner: "privacy",
    meanwhile: "Training use is not confirmed. Do not include sensitive personal or financial details.",
    page: "/privacy",
  },
  "contact-audience": {
    item: "Who receives contact messages and any onward-sharing terms",
    owner: "privacy",
    meanwhile: "A delivered request reaches the configured contact service; its recipient and onward-sharing terms are not confirmed.",
    page: "/privacy",
  },
  "contact-retention": {
    item: "How long contact requests are kept and what deletion removes",
    owner: "privacy",
    meanwhile: "Ask the Privacy policy owner for confirmed retention and deletion terms before sending sensitive details.",
    page: "/legal",
  },
  "account-retention": {
    item: "How long account data will be kept",
    owner: "privacy",
    meanwhile: "Public self-service account creation is unavailable. Provisioned owner-service identities have separate terms that are not reported here.",
    page: "/legal",
  },
  "log-retention": {
    item: "How long security and audit logs are kept",
    owner: "privacy",
    meanwhile: "Local runway calculations do not send their numeric inputs to GeFi. Owner-service cash actions retain records separately; their log retention is not reported here.",
    page: "/legal",
  },
  "privacy-policy": {
    item: "Full privacy policy text, legal entity and address for privacy requests",
    owner: "privacy",
    meanwhile: "The privacy overview describes what each activity does with your data today.",
    page: "/legal",
  },
  "other-legal": {
    item: "Terms of service, cookies, data processing agreement and acceptable use texts",
    owner: "privacy",
    meanwhile: "The public runway example needs no account or payment. Owner-service routes separately require a current authorized session.",
    page: "/legal",
  },
  "pro-price": {
    item: "Pro plan price and included features",
    owner: "commercial",
    // #1255 part 2: private prices and no trials. No price is set.
    meanwhile: "No price is set. The owner decided on 24 December 2026 that GeFi does not publish its prices and offers no trial of Pro. Legal counsel has not reviewed this. Use the access form to ask about a written quote. No payment is taken on the site.",
    asOf: "24 Dec 2026",
    page: "/pricing",
  },
  "usage-terms": {
    item: "Included API usage, overage rates, spend caps and usage alerts",
    owner: "commercial",
    meanwhile: "Nothing is metered or billed today.",
    page: "/pricing",
  },
  "yearly-billing": {
    item: "Yearly billing and any discount",
    owner: "commercial",
    meanwhile: "No paid billing schedule is published.",
    page: "/pricing",
  },
  "enterprise-terms": {
    item: "Enterprise pricing, contract duration and included services",
    owner: "commercial",
    meanwhile: "No price is set, and GeFi does not publish its prices. Use the contact form to ask about Enterprise terms.",
    asOf: "24 Dec 2026",
    page: "/pricing",
  },
  "payment-methods": {
    item: "Accepted payment methods and payment provider",
    owner: "commercial",
    meanwhile: "No payment is taken on the site.",
    page: "/pricing",
  },
  "direct-contact": {
    item: "A direct contact address for when the contact form is not connected",
    owner: "contact",
    meanwhile: "If the form says it isn’t connected, your request reached GeFi’s web server but wasn’t forwarded. Keep your text and try again later.",
    page: "/contact",
  },
  "contact-response-time": {
    item: "Response time after a contact request is accepted",
    owner: "contact",
    meanwhile: "Acceptance confirms delivery to the configured contact service, not human review or a reply deadline.",
    page: "/contact",
  },
} as const satisfies Record<string, PendingFactEntry>;

export type PendingFactId = keyof typeof PENDING_FACTS;

export function pendingFact(id: PendingFactId) {
  const entry: PendingFactEntry = PENDING_FACTS[id];
  return { id, ...entry, ownerName: OWNERS[entry.owner], asOf: entry.asOf ?? PENDING_AS_OF };
}

export function pendingFacts() {
  return (Object.keys(PENDING_FACTS) as PendingFactId[]).map(pendingFact);
}
