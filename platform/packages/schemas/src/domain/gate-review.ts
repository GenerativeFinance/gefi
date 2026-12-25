import { z } from "zod";
import { Digest, Revision, Status, Timestamp } from "./common.js";

/**
 * P0 security gate review (#1287). A record names one candidate (commit, release manifest digest, image
 * digests), reads each of the eleven P0 rows (the ten research gates in #1287 plus the external test) and the
 * approvers' decisions. `assessGateReview` derives the decision: any row, candidate binding, finding or approval
 * that is not in order keeps it "no-go". A "go" never lifts production refusal by itself: only a later PR that
 * cites the record, through the #1271 guard, can do that, so `productionRefusalLifted` is always false here.
 */
export const GATE_REVIEW_SCHEMA = "gefi.p0-gate-review/v1";

export const P0_GATE_ROWS = [
  { id: "identity", gate: "Verified OIDC, MFA, session and CSRF design", ownerIssues: [1272, 1273, 1205, 1231] },
  { id: "tenant_isolation", gate: "Tenant isolation for every resource family", ownerIssues: [1274] },
  { id: "durable_postgres", gate: "Durable PostgreSQL with migration and restore evidence", ownerIssues: [59, 1216] },
  { id: "encryption_secrets", gate: "Encryption and secrets management", ownerIssues: [1282, 1256] },
  { id: "data_classification", gate: "Data classification, retention and deletion", ownerIssues: [1253] },
  { id: "provider_agreements", gate: "Provider and subprocessor agreements", ownerIssues: [1254, 1257] },
  { id: "threat_model_incident", gate: "Threat model and incident response", ownerIssues: [1281, 1282] },
  { id: "scanning_sbom", gate: "Dependency and image scanning, SBOM", ownerIssues: [1286, 966] },
  { id: "audit_operator_access", gate: "Audit integrity, restricted operator access", ownerIssues: [1275, 1258] },
  { id: "backup_restore_dr", gate: "Backup restore and DR exercise", ownerIssues: [1285] },
  { id: "external_test", gate: "External test of identity and tenant isolation on the candidate", ownerIssues: [1258, 1287] },
] as const;

export type GateRowId = (typeof P0_GATE_ROWS)[number]["id"];
/** Who approves the gate (#1258 row 7, decided 23 December 2026). A record can add a role, but it cannot leave one of these out. */
export const SECURITY_REVIEWER_ROLE = "external security reviewer";
export const GATE_APPROVER_ROLES = ["founder", SECURITY_REVIEWER_ROLE] as const;

const ROW_IDS = P0_GATE_ROWS.map((row) => row.id) as [GateRowId, ...GateRowId[]];

const Url = z.string().regex(/^https:\/\/\S+$/);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const GateRow = z.object({
  id: z.enum(ROW_IDS),
  result: Status,
  evidence: z.array(Url),
  reason: z.string().min(1).optional(),
  // The candidate commit the evidence was produced on; a passed row must name the record's candidate.
  candidateRevision: Revision.nullable(),
  checkedAt: Timestamp.nullable(),
}).strict();

export const Finding = z.object({
  id: z.string().min(1),
  severity: z.enum(["critical", "high", "medium", "low", "informational"]),
  disposition: z.enum(["open", "fixed", "accepted"]),
  link: Url.optional(),
  // Required for an accepted finding: the role that owns it and when the acceptance expires.
  ownerRole: z.string().min(1).optional(),
  expires: Day.optional(),
}).strict();

export const Approval = z.object({
  role: z.string().min(1),
  decision: z.enum(["go", "no-go"]).nullable(),
  date: Day.nullable(),
  // The security reviewer's written findings, which #1258 row 7 requires with their approval.
  findings: Url.optional(),
}).strict();

export const GateReviewRecord = z.object({
  schema: z.literal(GATE_REVIEW_SCHEMA),
  reviewDate: Day.nullable(),
  candidate: z.object({
    sourceRevision: Revision.nullable(),
    releaseManifestDigest: Digest.nullable(),
    images: z.array(z.object({ component: z.string().min(1), image: z.string().regex(/@sha256:[a-f0-9]{64}$/) }).strict()),
  }).strict(),
  rows: z.array(GateRow),
  externalTest: z.object({ findings: z.array(Finding) }).strict(),
  // At least the GATE_APPROVER_ROLES. Records written before that decision hold an empty list and cannot reach "go".
  requiredApproverRoles: z.array(z.string().min(1)),
  approvals: z.array(Approval),
}).strict();
export type GateReviewRecord = z.infer<typeof GateReviewRecord>;

export type GateReviewAssessment = {
  decision: "go" | "no-go";
  reasons: string[];
  rows: { id: GateRowId; result: z.infer<typeof Status> | "missing" }[];
  productionRefusalLifted: false;
};

export function assessGateReview(raw: unknown, today: string): GateReviewAssessment {
  const parsed = GateReviewRecord.safeParse(raw);
  const missingRows = ROW_IDS.map((id) => ({ id, result: "missing" as const }));
  if (!parsed.success) return { decision: "no-go", reasons: ["record_malformed"], rows: missingRows, productionRefusalLifted: false };
  const record = parsed.data;
  const reasons: string[] = [];
  const candidate = record.candidate;
  if (!candidate.sourceRevision || !candidate.releaseManifestDigest || candidate.images.length === 0) reasons.push("candidate_absent:#1284");

  const byId = new Map<string, z.infer<typeof GateRow>[]>();
  for (const row of record.rows) byId.set(row.id, [...(byId.get(row.id) ?? []), row]);
  const rows = ROW_IDS.map((id) => {
    const found = byId.get(id) ?? [];
    if (found.length === 0) { reasons.push(`row_missing:${id}`); return { id, result: "missing" as const }; }
    if (found.length > 1) { reasons.push(`row_duplicated:${id}`); return { id, result: "inconclusive" as const }; }
    const row = found[0]!;
    if (row.result !== "passed") {
      reasons.push(`row_not_passed:${id}:${row.result}`);
      if (!row.reason) reasons.push(`row_reason_missing:${id}`);
    } else {
      if (row.evidence.length === 0) reasons.push(`row_evidence_missing:${id}`);
      if (!candidate.sourceRevision || row.candidateRevision !== candidate.sourceRevision) reasons.push(`row_not_bound_to_candidate:${id}`);
      if (!row.checkedAt) reasons.push(`row_unchecked:${id}`);
    }
    return { id, result: row.result };
  });

  for (const finding of record.externalTest.findings) {
    if (finding.disposition === "open") reasons.push(`finding_open:${finding.id}`);
    if (finding.disposition === "fixed" && !finding.link) reasons.push(`finding_fix_unlinked:${finding.id}`);
    if (finding.disposition === "accepted") {
      if (!finding.ownerRole || !finding.expires) reasons.push(`finding_acceptance_incomplete:${finding.id}`);
      else if (finding.expires < today) reasons.push(`finding_acceptance_expired:${finding.id}`);
    }
  }

  if (record.requiredApproverRoles.length === 0) reasons.push("approvers_undecided:#1258");
  for (const role of GATE_APPROVER_ROLES) if (!record.requiredApproverRoles.includes(role)) reasons.push(`approver_role_missing:${role}`);
  if (!record.approvals.some((approval) => approval.role === SECURITY_REVIEWER_ROLE && approval.findings)) reasons.push("reviewer_findings_missing");
  for (const role of record.requiredApproverRoles) {
    const decisions = record.approvals.filter((approval) => approval.role === role);
    if (decisions.length !== 1 || decisions[0]!.decision !== "go" || !decisions[0]!.date) reasons.push(`approval_missing:${role}`);
  }
  for (const approval of record.approvals) {
    if (approval.decision === "no-go") reasons.push(`approver_no_go:${approval.role}`);
    if (!record.requiredApproverRoles.includes(approval.role)) reasons.push(`approver_not_required:${approval.role}`);
  }
  if (!record.reviewDate) reasons.push("review_not_held");

  return { decision: reasons.length === 0 ? "go" : "no-go", reasons, rows, productionRefusalLifted: false };
}
