/** The audit export page's contract with the owner API (#1557), and the check of an export in the browser, without trusting the service. */
import { verifyExport, type AuditManifest } from "@gefi/schemas/domain/audit-export";
import { Digest } from "@gefi/schemas/domain/common";
import { z } from "zod";

const When = z.iso.datetime();
export const grantRow = z.object({ id: z.uuid() });
const Grant = z.object({ grantId: z.uuid(), auditorId: z.uuid(), policyRevision: z.string(), from: When, until: When, revokedAt: When.nullable(), subjectTypes: z.array(z.string()), pageLimit: z.number().int().positive(), projectId: z.string().optional() });
const Exclusion = z.enum(["filtered", "outside_grant", "protected_record"]);
/** Every field is kept as it came, because the digest covers all of them. */
const Manifest = z.looseObject({ exportId: z.uuid(), frozenAt: When, policyRevision: z.string(), coverage: z.enum(["full_history", "authorized_subset"]), exclusions: z.array(Exclusion), projectRef: Digest.optional(), rows: z.number().int().nonnegative() });
export const exportResponse = z.object({ id: z.uuid(), grantId: z.uuid(), manifest: Manifest, manifestDigest: Digest });
export type Export = z.infer<typeof exportResponse>;
export const listResponse = z.object({ readerId: z.uuid(), grants: z.array(Grant), exports: z.array(exportResponse), protectedSubjectIds: z.array(z.string()).optional() });
export type Listed = z.infer<typeof listResponse>;
export type Grant = z.infer<typeof Grant>;
const Row = z.looseObject({ position: z.number().int().positive(), kind: z.string(), subjectType: z.string(), actorRole: z.string(), result: z.string(), createdAt: When });
export type ExportRow = z.infer<typeof Row>;
export const pageResponse = exportResponse.extend({ rows: z.array(Row), next: z.number().int().positive().nullable() });

export const KIND: Record<string, string> = { project: "Projects", member: "Members", invitation: "Invitations", organization: "Organization", browser_session: "Sign-in sessions", dataset_upload: "Dataset files", dated_view: "Dated data views", model: "Models", model_version: "Model versions", model_activation: "Model activation", model_use: "Model use", cash_run: "Cash calculations", cash_data: "Files for a cash model", dataset_setup: "Dataset terms and senders", valuation_run: "Valuations", run_output: "Calculation results", job: "Jobs",
  evidence_review: "Evidence reviews", governance_review: "Governance reviews", institutional_report: "Reports", project_questions: "Questions about results and applications", scenario_comparisons: "Saved scenario comparisons", funding_gap: "Funding gaps", grant_shortlist: "Grant calls and shortlist", award_accounts: "Award money and reports", sponsored_work: "Sponsorships and bounties", funding_application: "Funding applications", control_register: "Control register", billing_operation: "Billing", audit_export: "Audit exports" };
export const EXCLUSION: Record<z.infer<typeof Exclusion>, string> = { filtered: "records the filter leaves out", outside_grant: "records you were not given", protected_record: "protected records" };
export const COVERAGE = { full_history: "The full history up to that moment.", authorized_subset: "A part of the history, not all of it." } as const;
export const grantStanding = (grant: Pick<Grant, "from" | "until" | "revokedAt">, now: number) => grant.revokedAt !== null ? "ended" as const : now < Date.parse(grant.from) ? "later" as const : now >= Date.parse(grant.until) ? "expired" as const : "active" as const;
export const STANDING = { active: "Active", later: "Not started yet", expired: "Expired", ended: "Ended by an administrator" } as const;

/** Whether rows already confirmed may stay while the reader tries again. After any refusal they may not. */
export const mayResume = (status: number, error: string) => status === 0 || error === "control_api_unavailable" || error === "audit_exports_unavailable" || status === 429;
/** Take one page after what is already held. A page that does not follow on is refused, so nothing is skipped or shown twice. */
export function joinPage(held: readonly ExportRow[], page: Pick<z.infer<typeof pageResponse>, "rows" | "next">): ExportRow[] | null {
  const rows = [...held, ...page.rows];
  return page.rows.every((row, i) => row.position === held.length + i + 1) && (page.next === null || page.next === rows.length && page.rows.length > 0) ? rows : null;
}
export type SavedExport = { manifest: unknown; manifestDigest: string; rows: unknown[] };
export const savedText = ({ manifest, manifestDigest }: Pick<Export, "manifest" | "manifestDigest">, rows: readonly ExportRow[]) => JSON.stringify({ manifest, manifestDigest, rows }, null, 1);
const PROBLEM: Record<string, string> = { format_invalid: "This is not an audit export.", manifest_changed: "The description of the export was changed, or the SHA-256 is of another export.", position: "Records are missing or out of order from number", sequence: "Records are missing or out of order from number", row_changed: "This record was changed: number", end_mismatch: "The end of the export is missing.", not_json: "This file cannot be read." };
export type Checked = { ok: true; coverage: AuditManifest["coverage"]; rows: number } | { ok: false; problems: string[] };
/** Recompute every digest. `expected` is the SHA-256 noted when the export was made; the copy inside the file proves nothing by itself. */
export async function checkExport(text: string, expected: string): Promise<Checked> {
  let file: Partial<SavedExport>;
  try { file = JSON.parse(text) as Partial<SavedExport>; } catch { return { ok: false, problems: [PROBLEM.not_json!] }; }
  const result = await verifyExport(file?.manifest, file?.rows, expected.trim().toLowerCase());
  return result.ok ? { ok: true, coverage: result.coverage!, rows: file.rows!.length } : { ok: false, problems: result.problems.map(problem => { const [name = "", at] = problem.split(":"); return `${PROBLEM[name] ?? problem}${at ? ` ${at}.` : ""}`; }) };
}

const REASONS: Record<string, string> = {
  control_api_unavailable: "The service cannot be reached.", audit_exports_unavailable: "The service cannot answer now.", verified_identity_required: "Sign in first.", unauthorized: "Sign in first.", permission_denied: "You do not have permission for this.", not_found: "It does not exist, or it is not yours to see.",
  invalid_audit_export_request: "Something in the form is missing or not valid. Nothing was recorded.", audit_export_request_too_large: "That is too large to send.", idempotency_key_required: "The page sent an incomplete request. Nothing was recorded.", idempotency_conflict: "This was already sent with other entries. Read the page again.",
  audit_export_independence_required: "You cannot give yourself this access.", audit_export_auditor_not_a_member: "That person is not a member of the organization.", audit_export_project_unknown: "That project does not exist in this organization.", audit_export_period_invalid: "The access has to end in the future and last at most 90 days.", audit_export_grant_revoked: "This access has already ended.", audit_export_protection_unchanged: "Nothing would change.",
  audit_export_revoked: "Your access was ended. This export can no longer be read.", audit_export_expired: "Your access is outside its dates.", audit_export_policy_changed: "The policy behind your access changed.", audit_export_record_protected: "A record in this export was protected after it was made. Make a new export.", audit_export_request_invalid: "The page asked for records that do not exist.",
  audit_export_history_changed: "The stored history of exports does not match its own record. Tell your administrator.", audit_export_source_changed: "The audit history behind this export was changed after it was made. Tell your administrator.", audit_export_source_empty: "There is no audit history yet.",
};
export const explainAudit = (code: string) => REASONS[code] ?? (code.startsWith("audit_export_source_") ? "The audit history does not match its own record, so no export was made. Tell your administrator." : `The service answered “${code}”.`);
