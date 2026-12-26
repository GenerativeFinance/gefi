/**
 * Security and compliance certification status shown on /privacy (#1288).
 *
 * This is the single list the "Security and certification status" rows are read from. A row may
 * say anything other than "Not certified" only when it links a dated engagement or certificate
 * record in `evidence`; `certifications.test.mjs` enforces that, forbids "In progress", and
 * requires every row to cite #1254, the owner and counsel decision on certification wording.
 *
 * The owner answered #1254 on 24 Dec 2026 and confirmed it on 25 Dec 2026: "Not certified" on every
 * row until a dated engagement record is linked. Legal counsel has not reviewed that answer. The
 * status itself rests on the repository: no engagement, auditor, scope or report is recorded.
 *
 * The former "GDPR · EU AI Act · Self-assessed alignment" card was removed: no dated self-assessment
 * reviewed by counsel is recorded, and #1254 question 4 keeps it off the page until one is linked.
 */
export const CERTIFICATIONS_AS_OF = "14 Dec 2026";

export const CERTIFICATION_DECISION = Object.freeze({
  issue: 1254,
  url: "https://github.com/GenerativeFinance/gefi/issues/1254",
  state: "answered",
  answerUrl: "https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639",
  answeredOn: "24 Dec 2026",
  /** Turns true only when counsel's own review is recorded on #1254. */
  counselReviewed: false,
});

export const CERTIFICATION_OWNER = "Company owner, with legal counsel";

export type CertificationStatus = "Not certified" | "Engagement recorded" | "Certified";

export type CertificationEntry = Readonly<{
  id: string;
  name: string;
  status: CertificationStatus;
  /** Shown under the status; states what the record does or does not contain. */
  note: string;
  /** What would have to exist before the status could change. */
  needs: string;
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
  needs: "An auditor, a scope, dates and a report",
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

/**
 * The sentence a reviewer can copy into an assessment (#1288). It is built from the entry, so it
 * cannot drift from the status. null: the entry claims a status with no evidence link, or links
 * evidence while still reading "Not certified", so there is no accurate sentence to offer.
 */
export function certificationWording(row: CertificationEntry): string | null {
  if (row.status === "Not certified") {
    if (row.evidence) return null;
    return `GeFi is not certified to ${row.name}. No audit engagement or report is recorded as of ${row.asOf}.`;
  }
  if (!row.evidence) return null;
  return `GeFi’s recorded status for ${row.name} is “${row.status}” as of ${row.asOf}. Record: ${row.evidence}`;
}
