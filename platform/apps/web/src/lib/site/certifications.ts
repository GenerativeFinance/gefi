/**
 * Security and compliance certification status shown on /privacy (#1288).
 *
 * This is the single list the "Security and certification status" cards are read from. A row may
 * say anything other than "Not certified" only when it links a dated engagement or certificate
 * record in `evidence`; `certifications.test.mjs` enforces that, forbids "In progress", and
 * requires every row to cite #1254, the owner and counsel decision on certification wording.
 *
 * #1254 is open (no owner answer recorded on 14 Dec 2026; its default is due 29 Dec 2026). "Not
 * certified" is stated because no engagement, auditor, scope or report is recorded anywhere in the
 * repository, not because #1254 decided it. An answer changes only the entries below.
 *
 * The former "GDPR · EU AI Act · Self-assessed alignment" card was removed: no dated self-assessment
 * reviewed by counsel is recorded, and #1254 question 4 keeps it off the page until one is linked.
 */
export const CERTIFICATIONS_AS_OF = "14 Dec 2026";

export const CERTIFICATION_DECISION = Object.freeze({
  issue: 1254,
  url: "https://github.com/GenerativeFinance/gefi/issues/1254",
  /** "answered" once the owner records an answer on #1254; until then this is not a decision. */
  state: "open, not decided",
});

export const CERTIFICATION_OWNER = "Company owner, with legal counsel";

export type CertificationStatus = "Not certified" | "Engagement recorded" | "Certified";

export type CertificationEntry = Readonly<{
  id: string;
  name: string;
  status: CertificationStatus;
  /** Shown under the status; states what the record does or does not contain. */
  note: string;
  ownerRole: typeof CERTIFICATION_OWNER;
  asOf: string;
  /** A dated engagement letter, report or certificate record. null: nothing is recorded. */
  evidence: string | null;
  decision: typeof CERTIFICATION_DECISION.issue;
}>;

const notCertified = (id: string, name: string): CertificationEntry => ({
  id,
  name,
  status: "Not certified",
  note: "No audit engagement or report recorded",
  ownerRole: CERTIFICATION_OWNER,
  asOf: CERTIFICATIONS_AS_OF,
  evidence: null,
  decision: CERTIFICATION_DECISION.issue,
});

export const CERTIFICATIONS: readonly CertificationEntry[] = [
  notCertified("soc2-type2", "SOC 2 Type II"),
  notCertified("iso-27001", "ISO 27001"),
  notCertified("iso-42001", "ISO 42001"),
];
