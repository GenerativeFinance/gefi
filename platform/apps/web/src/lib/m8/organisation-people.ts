/**
 * Who belongs to the organisation: roles, removal and invitations (#1276's member routes). The service decides every step.
 * Only an owner makes, changes or removes an owner, and an organisation always keeps one owner who can sign in.
 */
import { z } from "zod";
import { cashCall, type CashCallResult } from "./authorized-cash.ts";
import type { Done } from "./pack-setup.ts";

/** Each role as `authorizeRoute` in the API applies it. A role is a ceiling: a person also needs access to each project. */
export const ROLES = [
  { id: "viewer", label: "Viewer", does: "Reads. Starts no calculation." },
  { id: "analyst", label: "Analyst", does: "Saves models, calculates, and sends results for review." },
  { id: "reviewer", label: "Reviewer", does: "Repeats stored calculations and decides on reviews. Starts no new calculation." },
  { id: "admin", label: "Administrator", does: "Does what an analyst does, and manages projects and people, except owners." },
  { id: "owner", label: "Owner", does: "Does what an administrator does, and manages owners too." },
  { id: "developer", label: "Developer", does: "Does what an analyst does, and records technical jobs and federation rounds." },
  { id: "regulator", label: "Regulator", does: "Reads. Starts no calculation." },
  { id: "support", label: "Support", does: "Reads governance reviews. Opens no project results." },
] as const;
export type RoleId = (typeof ROLES)[number]["id"];
export const roleLabel = (id: string) => ROLES.find((role) => role.id === id)?.label ?? id;
/** Only an owner may give, change or remove the owner role. */
export const mayManage = (mine: string, ...roles: string[]) => mine === "owner" || (mine === "admin" && !roles.includes("owner"));

const Member = z.object({ userId: z.uuid(), email: z.string(), displayName: z.string(), role: z.string(), disabled: z.boolean() });
const Members = z.object({ items: z.array(Member) });
const Invitation = z.object({ id: z.uuid(), email: z.string(), role: z.string(), status: z.enum(["open", "accepted", "revoked", "expired"]), createdAt: z.iso.datetime(), expiresAt: z.iso.datetime() });
const Invitations = z.object({ items: z.array(Invitation) });
const Unmanaged = z.object({ projectsWithoutAdministrator: z.array(z.string()) });
const Sent = Invitation.extend({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const Ended = z.object({ revoked: z.number().int().nonnegative() });
const Me = z.object({ userId: z.uuid(), roles: z.array(z.string()) });
export type Member = z.infer<typeof Member>;
export type Invitation = z.infer<typeof Invitation>;
export type Organisation = { kind: "ready"; me: string; mine: string; members: Member[]; invitations: Invitation[] }
  | { kind: "refused" } | { kind: "signed_out" } | { kind: "unavailable"; code: string };

export async function readOrganisation(signal?: AbortSignal): Promise<Organisation> {
  const [members, invitations, me] = await Promise.all([cashCall("/v1/members", Members, { signal }), cashCall("/v1/invitations", Invitations, { signal }), cashCall("/v1/auth/me", Me, { signal })]);
  const failed = [members, invitations, me].filter((answer) => !answer.ok);
  if (failed.some((answer) => answer.status === 401)) return { kind: "signed_out" };
  if (failed.some((answer) => answer.status === 403)) return { kind: "refused" };
  if (!members.ok || !invitations.ok || !me.ok) return { kind: "unavailable", code: failed.map((answer) => (answer.ok ? "" : answer.error))[0] };
  return { kind: "ready", me: me.data.userId, mine: me.data.roles[0] ?? "", members: members.data.items.sort((a, b) => a.displayName.localeCompare(b.displayName)),
    invitations: invitations.data.items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
}

const done = <T,>(answer: CashCallResult<T>): Done<T> => (answer.ok ? { ok: true, value: answer.data }
  : { ok: false, code: answer.status === 401 ? "signed_out" : answer.error, unknown: answer.status === 0 || answer.status >= 500 });
const JSON_TYPE = { "content-type": "application/json" };
const NOBODY = { projectsWithoutAdministrator: [] };

/** The member as stored now, null when they are gone, or why it could not be read. Nothing has been sent at this point. */
async function stored(userId: string): Promise<{ ok: true; member: Member | null } | Extract<Done, { ok: false }>> {
  const read = await cashCall("/v1/members", Members);
  return read.ok ? { ok: true, member: read.data.items.find((row) => row.userId === userId) ?? null } : { ...(done(read) as Extract<Done, { ok: false }>), unknown: false };
}
const STALE = { ok: false, code: "member_changed_since_read", unknown: false } as const;

export async function changeRole(member: Member, role: RoleId): Promise<Done<z.infer<typeof Unmanaged>>> {
  const now = await stored(member.userId);
  if (!now.ok) return now;
  if (now.member?.role === role) return { ok: true, value: NOBODY };
  if (now.member?.role !== member.role) return STALE;
  return done(await cashCall(`/v1/members/${member.userId}`, Unmanaged, { method: "PUT", headers: JSON_TYPE, body: JSON.stringify({ role }) }));
}
export async function removeMember(member: Member): Promise<Done<z.infer<typeof Unmanaged>>> {
  const now = await stored(member.userId);
  if (!now.ok) return now;
  if (now.member === null) return { ok: true, value: NOBODY };
  if (now.member.role !== member.role) return STALE;
  return done(await cashCall(`/v1/members/${member.userId}/removal`, Unmanaged, { method: "POST" }));
}

/** Ends every open session of the person and says how many there were. Asking twice does no harm: the second time there are none. */
export const endSessions = async (member: Member): Promise<Done<z.infer<typeof Ended>>> => done(await cashCall(`/v1/users/${member.userId}/browser-sessions/revocations`, Ended, { method: "POST" }));
export const endedText = (name: string, count: number) => count === 0 ? `${name} had no open session. Nothing was changed.`
  : `${name} was signed out of ${count === 1 ? "1 session" : `${count} sessions`}. They can sign in again.`;

/** The link in the answer is given once. When the answer is lost, so is the link, and only a new invitation helps. */
export async function invite(email: string, role: RoleId): Promise<Done<z.infer<typeof Sent>>> {
  const answer = done(await cashCall("/v1/invitations", Sent, { method: "POST", headers: JSON_TYPE, body: JSON.stringify({ email, role }) }));
  return !answer.ok && answer.unknown ? { ok: false, code: "invitation_unanswered", unknown: false } : answer;
}
export const withdraw = async (id: string): Promise<Done> => done(await cashCall(`/v1/invitations/${id}/revocations`, Invitation, { method: "POST" }));

const WORDS: Readonly<Record<string, string>> = {
  member_changed_since_read: "Someone else changed this person after you opened this page. Nothing was sent. Reload to see it.",
  role_exceeds_actor: "Only an owner can give, change or remove the owner role. Nothing was changed.",
  last_owner_required: "Your organisation needs at least one owner who can sign in. Make someone else an owner first. Nothing was changed.",
  already_member: "This person already belongs to your organisation. Nothing was sent.",
  invitation_open: "This address already has an open invitation. To get a new link, withdraw that one and invite the person again.",
  invitation_used: "This invitation was already used. Reload to see the new member.",
  invitation_unanswered: "No answer came back. If the invitation is listed below, its link was lost: withdraw it and invite the person again.",
  validation_failed: "Enter one complete email address. Nothing was sent.",
  permission_denied: "Your role no longer allows this. An owner or administrator can do it.",
  not_found: "This is no longer there. Reload to see what changed.",
  signed_out: "Your session has ended. Sign in again.",
};
export const organisationProblem = ({ code, unknown }: { code: string; unknown: boolean }) =>
  unknown ? "No answer came back, so the change may have happened. Press the button again: it checks first and changes nothing twice." : WORDS[code] ?? `The service refused this change. Code: ${code}`;
