// Collaboration drafts (#109): invitation and source-linked remediation drafts, each bound to one project and,
// for tasks, one exact run. Pure functions: nothing here sends an invitation, creates a task or checks real grants.

/** Explicit fixture clock. Expiry must fall after it. */
export const FIXTURE_NOW = "2026-12-01T00:00:00Z";
export const MAX_EXPIRY_DAYS = 90;

export const COLLAB_PROJECTS = [
  { id: "PRJ-014", name: "Atlas Runway Plan" },
  { id: "PRJ-011", name: "SME credit models" },
] as const;
export type ProjectId = (typeof COLLAB_PROJECTS)[number]["id"];
export const projectName = (id: string) => COLLAB_PROJECTS.find(p => p.id === id)?.name ?? id;

/** Demo access condition for the signed-in analyst in the selected project. A labelled fixture, not a grant check. */
export type AccessCondition = "active" | "revoked" | "expired" | "no_access";
export const ACCESS_CONDITIONS: readonly { id: AccessCondition; label: string }[] = [
  { id: "active", label: "Active member (can invite)" },
  { id: "revoked", label: "Access revoked" },
  { id: "expired", label: "Membership expired" },
  { id: "no_access", label: "No access to this project" },
];

export const ROLES = {
  report_observer: { label: "Report observer", scope: "Selected reports only, read-only. No data, models, runs or member list.", visibility: "Sees reports shared with them" },
  reviewer: { label: "Reviewer", scope: "Review packets for selected model runs. Can comment; cannot change data, models or members.", visibility: "Sees assigned review packets and their source runs" },
} as const;
export type Role = keyof typeof ROLES;

export const TIMEZONES = ["UTC", "America/New_York", "Europe/London", "Asia/Singapore"] as const;

export type InvitationInput = { email: string; role: string; date: string; time: string; timezone: string };
export type TaskInput = { sourceRun: string; comment: string; remediation: string };
export type InvitationField = "email" | "role" | "date" | "time" | "timezone";
export type TaskField = "sourceRun" | "comment" | "remediation";

export const EMPTY_INVITATION: InvitationInput = { email: "", role: "report_observer", date: "2026-12-08", time: "17:00", timezone: "UTC" };
export const EMPTY_TASK = (runs: readonly string[]): TaskInput => ({ sourceRun: runs[0] ?? "", comment: "", remediation: "" });

function offsetMinutes(utcMs: number, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(utcMs)).map(p => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - utcMs) / 60_000);
}

/** Wall-clock date and time in a named zone → ISO UTC instant, or null if the zone or time does not exist. `zones` lists the zones a form offers (G08 schedules add Europe/Zurich). */
export function zonedToUtc(date: string, time: string, timeZone: string, zones: readonly string[] = TIMEZONES): string | null {
  const d = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date), t = /^(\d\d):(\d\d)$/.exec(time);
  if (!d || !t || !zones.includes(timeZone)) return null;
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  const check = new Date(wall);
  if (check.getUTCDate() !== +d[3] || check.getUTCMonth() !== +d[2] - 1 || +t[1] > 23 || +t[2] > 59) return null;
  let utc = wall - offsetMinutes(wall, timeZone) * 60_000;
  utc = wall - offsetMinutes(utc, timeZone) * 60_000;
  // A wall time skipped by a DST change does not round-trip.
  return utc + offsetMinutes(utc, timeZone) * 60_000 === wall ? new Date(utc).toISOString().replace(".000Z", "Z") : null;
}

export function invitationErrors(input: InvitationInput): Partial<Record<InvitationField, string>> {
  const errors: Partial<Record<InvitationField, string>> = {};
  const email = input.email.trim();
  if (!email) errors.email = "Enter the invitee’s email address.";
  else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = `“${input.email}” is not an email address. Use the form name@example.com.`;
  if (!(input.role in ROLES)) errors.role = "Choose Report observer or Reviewer.";
  if (!(TIMEZONES as readonly string[]).includes(input.timezone)) errors.timezone = "Choose a timezone from the list.";
  if (!/^\d{4}-\d\d-\d\d$/.test(input.date)) errors.date = "Enter an expiry date.";
  if (!/^\d\d:\d\d$/.test(input.time)) errors.time = "Enter an expiry time.";
  if (!errors.date && !errors.time && !errors.timezone) {
    const utc = zonedToUtc(input.date, input.time, input.timezone);
    const now = Date.parse(FIXTURE_NOW);
    if (!utc) errors.time = `That time does not exist in ${input.timezone} on ${input.date}.`;
    else if (Date.parse(utc) <= now) errors.date = "Expiry must be after the fixture clock, Dec 1, 2026 00:00 UTC.";
    else if (Date.parse(utc) > now + MAX_EXPIRY_DAYS * 86_400_000) errors.date = `Expiry can be at most ${MAX_EXPIRY_DAYS} days after Dec 1, 2026.`;
  }
  return errors;
}

/** Each field gets its own message, so the error lands on the field that is actually wrong. */
export function taskErrors(input: TaskInput, runs: readonly string[]): Partial<Record<TaskField, string>> {
  const errors: Partial<Record<TaskField, string>> = {};
  if (!runs.includes(input.sourceRun)) errors.sourceRun = "Choose a source run from this project.";
  if (!input.comment.trim()) errors.comment = `Enter the discussion about ${input.sourceRun || "the source run"}.`;
  if (!input.remediation.trim()) errors.remediation = "Enter the remediation task: the concrete change a reviewer can check and close.";
  return errors;
}

/** First invalid field in on-screen order; focus goes there. */
export const firstInvalid = <F extends string>(order: readonly F[], errors: Partial<Record<F, string>>) => order.find(f => errors[f]);
export const INVITATION_ORDER: readonly InvitationField[] = ["email", "role", "date", "time", "timezone"];
export const TASK_ORDER: readonly TaskField[] = ["sourceRun", "comment", "remediation"];

export type Context = { project: string; access: AccessCondition; online: boolean; runs: readonly string[] };

/** Why nothing for this project can be reviewed or kept right now, or null. */
export function contextBlock(ctx: Pick<Context, "project" | "access" | "online">): string | null {
  if (!ctx.online) return `You are offline, so access to ${ctx.project} cannot be re-checked. Your text is kept in this tab; nothing was sent. Review again when you are back online.`;
  if (ctx.access === "revoked") return `Your access to ${ctx.project} was revoked. Drafts for ${ctx.project} cannot be reviewed or kept. Your text is kept in this tab; nothing was sent.`;
  if (ctx.access === "expired") return `Your membership of ${ctx.project} has expired. Drafts for ${ctx.project} cannot be reviewed or kept. Your text is kept in this tab; nothing was sent.`;
  if (ctx.access === "no_access") return `You do not have access to ${ctx.project}. Drafts for ${ctx.project} cannot be reviewed or kept.`;
  return null;
}

export type InvitationReview = { kind: "invitation"; project: string; email: string; role: Role; timezone: string; local: string; utc: string };
export type TaskReview = { kind: "task"; project: string; sourceRun: string; comment: string; remediation: string };
export type Review = InvitationReview | TaskReview;

export function reviewInvitation(project: string, input: InvitationInput): InvitationReview | null {
  if (Object.keys(invitationErrors(input)).length) return null;
  return { kind: "invitation", project, email: input.email.trim(), role: input.role as Role, timezone: input.timezone,
    local: `${input.date} ${input.time}`, utc: zonedToUtc(input.date, input.time, input.timezone)! };
}

/**
 * A reviewed draft can be kept only in the exact context it was reviewed in: the same project, still-current access,
 * online, the same recipient or run, and (for tasks) a run that still belongs to the project. Otherwise refuse.
 */
export function keepRefusal(review: Review, ctx: Context, current: InvitationInput | TaskInput): string | null {
  if (review.project !== ctx.project) return `This draft was reviewed for ${review.project}; the selected project is now ${ctx.project}. It was not attached to ${ctx.project}.`;
  const blocked = contextBlock(ctx);
  if (blocked) return blocked;
  if (review.kind === "invitation") {
    const now = current as InvitationInput;
    if (now.email.trim() !== review.email) return `The recipient changed from ${review.email} after review. Review again before keeping.`;
  } else {
    const now = current as TaskInput;
    if (!ctx.runs.includes(review.sourceRun)) return `${review.sourceRun} is no longer available in ${ctx.project}. The task was not reattached to another run.`;
    if (now.sourceRun !== review.sourceRun) return `The source run changed from ${review.sourceRun} after review. Review again before keeping.`;
  }
  return null;
}

/** Session-storage shape for unsaved editor text, per project, so switching project never carries text across. */
export type EditorState = { invitations: Record<string, InvitationInput>; tasks: Record<string, TaskInput> };
export const STORAGE_KEY = "gefi.collaboration.editor.v1";
export function parseEditorState(raw: string | null): EditorState {
  try {
    const value = JSON.parse(raw ?? "");
    if (value && typeof value === "object" && value.invitations && value.tasks) return value as EditorState;
  } catch { /* fall through */ }
  return { invitations: {}, tasks: {} };
}
