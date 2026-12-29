// My workspace (#1256): the rows of the personal tables (migrations 0060 and 0061) and the state one personal request sees.
// A personal workspace belongs to one verified identity and to no organisation. `organizationId` on these rows is the
// deployment's storage partition, not a membership, and the API never returns it. Synthetic figures only.
// The owner's decision of 25 Dec 2026 keeps these rows in the deployment's partition, keyed by the verified identity and
// visible to no organisation member. Counsel has not reviewed that decision. Stored report drafts and erasing a run
// follow the owner's answers 4 and 5 of the same day, which counsel has not reviewed either.
import type { Admission } from "./admission";
import type { MemoryAudit } from "./index";

export type PersonalWorkspaceRow = {
  id: string; organizationId: string; identitySubject: string;
  /** Always "My workspace"; the database refuses anything else. */
  name: string;
  noticeVersion: string; createdAt: Date;
};

export type PersonalSessionRow = {
  id: string; organizationId: string; identitySubject: string;
  /** SHA-256 of the identity token's nonce. No token is stored. */
  signInDigest: string;
  createdAt: Date; expiresAt: Date;
  revokedAt: Date | null; revokedReason: "signed_out" | "replaced" | null;
};

/** One saved version of a run. Nothing but an erasure ever changes it; a change of inputs is a new row. */
export type PersonalRunRow = {
  id: string; organizationId: string; workspaceId: string; identitySubject: string;
  runNumber: number; version: number;
  /** The row of the version before this one; null exactly when `version` is 1. */
  previousId: string | null;
  engine: string;
  /** The six numbers A-01 to A-06; null only after the figures were erased. */
  inputs: Record<string, number> | null;
  summary: Record<string, unknown> | null;
  /** The random key of the three digests of this row that cover figures: 32 bytes as hex. Null only after the figures were
   * erased: without it nobody can check a guess at the erased figures against a digest that stays. Never in an answer or event. */
  digestKey: string | null;
  inputDigest: string; resultDigest: string;
  dataClass: string; noticeVersion: string; consentedAt: Date;
  requestKeyDigest: string; requestDigest: string;
  createdAt: Date; erasedAt: Date | null;
};

/** One stored version of a private report draft (migration 0061). A record of choices: it holds no figure and no free
 * text, and it is never rewritten or deleted. A change is a new row. */
export type PersonalReportRow = {
  id: string; organizationId: string; workspaceId: string; identitySubject: string;
  reportNumber: number; version: number;
  /** The row of the version before this one; null exactly when `version` is 1. */
  previousId: string | null;
  /** The saved run version the report cites: its row, its run number and version, and the result digest it carried. */
  runId: string; runNumber: number; runVersion: number; runResultDigest: string;
  /** Fixed choices in their fixed order ("answer", "inputs", "monthly", "difference", "limits"). */
  contents: string[];
  /** Always "only_you"; the database refuses anything else. */
  audience: string;
  requestKeyDigest: string; requestDigest: string;
  createdAt: Date;
};

/** The owner's own checks for one report version, recorded once and never changed. It is not an independent review. */
export type PersonalReportCheckRow = {
  id: string; organizationId: string; identitySubject: string;
  /** The row of the exact report version that was checked. */
  reportId: string;
  /** The four fixed checks, all of them. */
  checks: string[];
  createdAt: Date;
};

/** The organisation browser session a personal request named, when it belongs to the same identity. Read only. */
export type PersonalBrowserSession = {
  id: string; identitySubject: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null; revokedReason: string | null;
};

/** Who a personal unit of work runs for. `subject` must be the verified identity subject, never a value from a request body. */
export type PersonalCaller = {
  subject: string;
  /** The session id the request presented, if any. Only that one row is loaded, and only when it is this subject's. */
  sessionId?: string | null;
};

/**
 * Everything one personal request may see: the caller's own rows and one count. It holds no other person's row and no
 * organisation data. Changes are written when the work returns: a new workspace, new runs, new report versions, new
 * self-checks, new sessions and new audit events are inserted. The only updates are a session's revocation and the
 * erasure of a run's figures, which must take every version of that run together. Anything else stops the transaction.
 */
export type PersonalState = {
  /** The storage partition. Never returned to a client. */
  readonly organizationId: string;
  readonly subject: string;
  /** The caller's workspace, or null. Assign a row to create it. */
  workspace: PersonalWorkspaceRow | null;
  /** Personal workspaces in this partition, for the enrolment cap. */
  readonly workspaceCount: number;
  /** Every version of every run of the caller, oldest first. Push a row to save a version. To erase a run, set
   * `erasedAt` and null `inputs`, `summary` and `digestKey` on every version of it; nothing else of a stored row may change. */
  runs: PersonalRunRow[];
  /** Every version of every stored report draft of the caller, oldest first. Push a row to store a version. The
   * PostgreSQL unit of work always provides it; a store without the report tables leaves it out. */
  reports?: PersonalReportRow[];
  /** The self-checks of the caller's report versions. Push a row to record one. Provided together with `reports`. */
  reportChecks?: PersonalReportCheckRow[];
  /** The personal session the request named (none, or one). Push a row to open one; set its revocation to end it. */
  sessions: PersonalSessionRow[];
  readonly browserSession: PersonalBrowserSession | null;
  /** The last link of the partition's audit chain: its id, sequence and hashes only, which is all `appendAuditEvent`
   * needs. Its kind, actor, subject and payload are not loaded. Append `personal_*` events about `personal_*` subjects only. */
  auditEvents: MemoryAudit[];
};

export type PersonalUnitOfWork = <T>(tenantId: string | null, caller: PersonalCaller, work: (state: PersonalState) => Promise<T>, admission?: Admission) => Promise<T>;

/** Errors the personal unit of work throws; each rolls the whole transaction back. */
export const PERSONAL_STORE_ERRORS = [
  "tenant_required", "tenant_not_provisioned", "personal_subject_required", "personal_owner_mismatch",
  "personal_workspace_immutable", "personal_workspace_exists", "personal_run_append_only", "personal_run_version_exists",
  "personal_run_request_exists", "personal_session_immutable", "personal_session_revocation_conflict", "personal_sign_in_already_used",
  "personal_deletion_not_supported", "personal_audit_append_only", "personal_audit_scope", "personal_audit_names_person",
  "personal_audit_unchained",
  "personal_run_erasure_conflict", "personal_report_append_only", "personal_report_version_exists", "personal_report_request_exists",
  "personal_report_check_append_only", "personal_report_check_exists",
] as const;
export type PersonalStoreError = (typeof PERSONAL_STORE_ERRORS)[number];
