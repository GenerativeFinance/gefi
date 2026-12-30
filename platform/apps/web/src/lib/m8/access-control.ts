/** The access pages' contract with the owner API (#1517): what a change ends, temporary access, and the periodic review. */
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";

const Uuid = z.uuid(), When = z.iso.datetime(), Sha = z.string().regex(/^[0-9a-f]{64}$/), Role = z.string().min(1).max(40);
export const ROLES = ["owner", "admin", "analyst", "developer", "regulator", "viewer", "reviewer", "support"] as const;
export const ROLE_LABEL: Record<string, string> = { owner: "Owner", admin: "Administrator", analyst: "Analyst", developer: "Developer", regulator: "Regulator", viewer: "Viewer", reviewer: "Reviewer", support: "Support", removed: "Removed" };
export const roleLabel = (role: string | null) => role === null ? "No membership" : ROLE_LABEL[role] ?? role;

const Member = z.object({ userId: Uuid, email: z.string(), displayName: z.string(), role: Role, disabled: z.boolean() });
export const membersResponse = z.object({ items: z.array(Member) });
export type Member = z.infer<typeof Member>;

const Change = z.discriminatedUnion("kind", [z.object({ kind: z.literal("role"), userId: Uuid, role: Role }), z.object({ kind: z.literal("removal"), userId: Uuid }), z.object({ kind: z.literal("grant_revocation"), userId: Uuid, projectId: Id })]);
const Decision = z.object({ kind: z.enum(["cash_run", "evidence", "report", "report_copy", "funding_package"]), id: z.string(), projectId: Id });
const Plan = z.object({ schema: z.literal("gefi.access-change/v1"), change: Change, role: z.object({ before: Role.nullable(), after: Role.nullable() }), projectsWithoutAdministrator: z.array(Id),
  ends: z.object({ projects: z.array(z.object({ projectId: Id, permissions: z.array(z.string()), expiresAt: When.nullable(), manages: z.boolean() })), reportCopies: z.array(z.object({ copyId: z.string(), reportId: z.string(), projectId: Id })),
    schedules: z.array(z.object({ scheduleId: z.string(), projectId: Id, as: z.array(z.enum(["recipient", "reviewer"])) })), approvals: z.array(Decision), waiting: z.array(Decision), jobs: z.array(z.object({ jobId: z.string(), projectId: Id })),
    /** Only a receipt from before this was recorded has none; the page then says nothing about it. */
    sending: z.array(z.object({ projectId: Id, providerId: z.string() })).optional() }) });
export const trialResponse = z.object({ plan: Plan.refine(plan => plan.ends.sending !== undefined, "the rights to send data are missing"), planSha256: Sha, sessionsEnded: z.number().int().nonnegative() });
export const receiptResponse = z.object({ receiptId: Uuid, plan: Plan, planSha256: Sha, sessionsEnded: z.number().int().nonnegative(), by: Uuid, at: When });
export const receiptsResponse = z.object({ items: z.array(receiptResponse) });
export type AccessChange = z.infer<typeof Change>;
export type Plan = z.infer<typeof Plan>;
export type Trial = z.infer<typeof trialResponse>;
export type Receipt = z.infer<typeof receiptResponse>;

const KIND: Record<z.infer<typeof Decision>["kind"], string> = { cash_run: "calculation", evidence: "evidence", report: "report", report_copy: "copy of a report", funding_package: "funding package" };
export type Ending = { title: string; rows: { key: string; text: string; id?: string }[] };
/** Everything the change ends, in words. The before and after come from the service; nothing is worked out here. */
export function endings({ ends }: Plan, projectName: (id: string) => string): Ending[] {
  const decided = (rows: Plan["ends"]["approvals"]) => rows.map(row => ({ key: `${row.kind}:${row.id}`, text: `${KIND[row.kind]} in ${projectName(row.projectId)}`, id: row.id }));
  return [
    { title: "Projects this person can no longer use as before", rows: ends.projects.map(row => ({ key: row.projectId, text: `${projectName(row.projectId)}${row.manages ? " (manages it)" : ""}: ${row.permissions.map(permissionLabel).join(", ")}` })) },
    { title: "Report copies they can no longer open", rows: ends.reportCopies.map(row => ({ key: row.copyId, text: `Copy in ${projectName(row.projectId)}`, id: row.copyId })) },
    { title: "Scheduled reports they drop out of", rows: ends.schedules.map(row => ({ key: row.scheduleId, text: `${projectName(row.projectId)}, as ${row.as.join(" and ")}`, id: row.scheduleId })) },
    { title: "Approvals that stop counting", rows: decided(ends.approvals) },
    { title: "Decisions they still had to make", rows: decided(ends.waiting) },
    { title: "Unfinished jobs they can no longer see", rows: ends.jobs.map(row => ({ key: row.jobId, text: `Job in ${projectName(row.projectId)}`, id: row.jobId })) },
    { title: "Data they can no longer send", rows: (ends.sending ?? []).map(row => ({ key: `${row.projectId}:${row.providerId}`, text: `${row.providerId === "own-data" ? "Your organization's own files" : `Files of the provider ${row.providerId}`} for ${projectName(row.projectId)}` })) },
  ].filter(row => row.rows.length > 0);
}
export const changeLabel = (plan: Plan, projectName: (id: string) => string) => plan.change.kind === "removal" ? "Removed from the organization"
  : plan.change.kind === "role" ? `Role changed from ${roleLabel(plan.role.before)} to ${roleLabel(plan.role.after)}` : `Access to ${projectName(plan.change.projectId)} ended`;

export const PERMISSIONS = ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish", "models:read", "models:write", "datasets:read", "datasets:write", "jobs:read", "jobs:write",
  "jobs:work", "jobs:recover", "replay:read", "replay:run", "results:review", "models:activate", "drafts:read", "drafts:write", "drafts:review", "drafts:export", "tools:read"] as const;
const THING: Record<string, string> = { runs: "calculations", evidence: "evidence", models: "models", datasets: "datasets", jobs: "jobs", replay: "replays", results: "results", drafts: "drafts", tools: "tools" };
const DOES: Record<string, string> = { read: "Read", write: "Change", publish: "Publish", work: "Carry out", recover: "Recover", run: "Run", review: "Review", activate: "Activate", export: "Export" };
export const permissionLabel = (permission: string) => { const [thing = "", does = ""] = permission.split(":"); return THING[thing] && DOES[does] ? `${DOES[does]} ${THING[thing]}` : permission; };

const Elevation = z.object({ id: Uuid, projectId: Id, status: z.enum(["waiting", "lapsed", "declined", "active", "expired", "replaced", "ended"]), requestedBy: Uuid, requestedAt: When, permissions: z.array(z.string()), hours: z.number().int(), reason: z.string(),
  lapsesAt: When, expiresAt: When.nullable(), decision: z.object({ by: Uuid, at: When, approved: z.boolean(), note: z.string() }).nullable(), ended: z.object({ by: Uuid, at: When }).nullable() });
export const elevationResponse = Elevation;
export const elevationsResponse = z.object({ items: z.array(Elevation) });
export type Elevation = z.infer<typeof Elevation>;
export const ELEVATION_STATUS: Record<Elevation["status"], string> = { waiting: "Waiting for a second person", lapsed: "Nobody decided within 24 hours", declined: "Declined", active: "Open now", expired: "Ran out", replaced: "Replaced by other access", ended: "Ended early" };

const Findings = z.array(z.string());
const Review = z.object({ schema: z.literal("gefi.access-review/v1"), organizationId: Uuid, generatedAt: When, limits: z.object({ dormantAfterDays: z.number().int(), expiringWithinDays: z.number().int() }),
  people: z.array(z.object({ id: Uuid, role: Role, disabled: z.boolean(), lastRecordedActivityAt: When.nullable(), findings: Findings, grants: z.array(z.object({ projectId: Id, permissions: z.array(z.string()), expiresAt: When.nullable(), findings: Findings })) })),
  projects: z.array(z.object({ projectId: Id, name: z.string().nullable(), similarlyNamed: z.array(Id), findings: Findings })) });
/** The review is read loosely: the saved file must hold every field the service sent, also one this page does not know. */
export const reviewResponse = z.object({ reviewId: z.string(), sha256: Sha, review: z.record(z.string(), z.unknown()).refine(value => Review.safeParse(value).success) }).transform(row => ({ ...row, shown: Review.parse(row.review) }));
export type AccessReview = z.infer<typeof reviewResponse>;
const FINDING: Record<string, string> = { no_administrator: "Nobody can manage this project", administrator_expires: "Everyone who can manage this project loses access at a set time", similar_name: "Another project has nearly the same name", expires_soon: "Access ends soon", external_without_expiry: "Outside reviewer without an end date",
  no_linked_identity: "Has never signed in with a verified identity", disabled_with_grants: "Account is off, but access remains", no_recorded_activity: "No recorded activity", dormant: "No recent activity" };
export const findingLabel = (code: string) => FINDING[code] ?? code;

const REASONS: Record<string, string> = {
  control_api_unavailable: "The service cannot be reached. Look at the current state before you try again.", unauthorized: "Sign in first.", authenticated_mode_required: "This service runs without sign-in, so it manages no access.", project_access_unavailable: "This service runs without sign-in, so it manages no access.",
  access_review_unavailable: "This service runs without sign-in, so it manages no access.", permission_denied: "Only an owner or an administrator of the organization can do this.", membership_required: "You are not a member of this organization.", not_found: "It does not exist, or you may not manage it.", validation_failed: "Something in the form is missing or not valid. Nothing changed.",
  role_exceeds_actor: "Only an owner can make someone an owner, or change or remove an owner.", last_owner_required: "This is the last owner. Make someone else an owner first.", last_project_administrator: "This is the last person who can manage the project. Give someone else that access first.", nothing_to_change: "This person already has that role.",
  access_changed_since_trial: "This person's access changed after you looked. Nothing was changed. Look again at what the change ends.", invalid_idempotency_key: "This page sent an incomplete request. Nothing changed.", idempotency_conflict: "This was already sent with other entries. Look again.", current_grant_exists: "There is already access to this project.", elevation_waiting: "You already asked for this project. Someone else has to decide first.",
  self_approval_refused: "You asked for this, so someone else has to decide.", elevation_lapsed: "This request is older than 24 hours. Ask again.", elevation_decided: "Someone already decided this. Read the page again.", requester_not_eligible: "The person who asked is no longer an owner or administrator.",
  project_administrator_required: "Someone who manages this project has to decide.", grant_exceeds_actor: "You cannot approve more, or for longer, than your own access to the project.", elevation_not_active: "This access is no longer open.",
};
export const explainAccess = (code: string) => REASONS[code] ?? `The service answered “${code}”.`;
/** Without these rights the page shows nobody. */
export const endsAccessPage = (status: number, code: string) => status === 401 || ["permission_denied", "membership_required", "authenticated_mode_required", "project_access_unavailable"].includes(code);
