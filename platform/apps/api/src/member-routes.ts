// #1276: members, their roles, and invitations by email. Each request runs in the member administration transaction, the
// only one that may write memberships. Nothing is deleted: a removed member's row stays, and coming back reopens it.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import type { AppEnv } from "./index.js";
import type { Principal } from "./authorization.js";
import { revokeUserSessions } from "./browser-sessions.js";
import { endingLostSending } from "./sender-rights.js";

/** Every role `currentPrincipal` accepts. The database's list for invitations is the same. */
export const MEMBER_ROLES = ["owner", "admin", "analyst", "developer", "regulator", "viewer", "reviewer", "support"] as const;
export const INVITATION_DAYS = 7;

const Role = z.enum(MEMBER_ROLES);
const RoleChange = z.strictObject({ role: Role });
const Invite = z.strictObject({ email: z.string().trim().toLowerCase().max(254).pipe(z.email()), role: Role });
const Acceptance = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const Uuid = z.uuid().transform(value => value.toLowerCase());

type Member = MemoryStore["memberships"][number];
type Invitation = MemoryStore["invitations"][number];
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const iso = (value: Date | null) => value && new Date(value).toISOString();
const personOf = (state: MemoryStore, userId: string) => state.users.find(row => row.id === userId);

function memberView(state: MemoryStore, member: Member) {
  const person = personOf(state, member.userId)!;
  return { userId: member.userId, email: person.email, displayName: person.displayName, role: member.role,
    disabled: person.disabledAt !== null, createdAt: iso(member.createdAt) };
}
function invitationStatus(row: Invitation, now = new Date()) {
  return row.acceptedAt ? "accepted" : row.revokedAt ? "revoked" : row.expiresAt <= now ? "expired" : "open";
}
const invitationView = (row: Invitation) => ({ id: row.id, email: row.email, role: row.role, status: invitationStatus(row), invitedBy: row.invitedBy,
  createdAt: iso(row.createdAt), expiresAt: iso(row.expiresAt), acceptedAt: iso(row.acceptedAt), acceptedBy: row.acceptedBy, revokedAt: iso(row.revokedAt) });

/** Only an owner makes, changes or removes an owner. */
const exceeds = (principal: Principal, ...roles: string[]) => principal.role !== "owner" && roles.includes("owner");
/** True if no other owner could still sign in. */
const lastOwner = (state: MemoryStore, member: Member) => member.role === "owner" && !state.memberships.some(row =>
  row !== member && row.organizationId === member.organizationId && row.role === "owner" && personOf(state, row.userId)?.disabledAt === null);

/** Active projects nobody can manage: no owner or admin holds a current grant on them (`project-grant-routes.ts`). */
function unmanagedProjects(state: MemoryStore, organizationId: string, now: Date) {
  const managers = new Set(state.memberships.filter(row => row.organizationId === organizationId && !row.removedAt &&
    ["owner", "admin"].includes(row.role) && personOf(state, row.userId)?.disabledAt === null).map(row => row.userId));
  const managed = new Set(state.projectGrants.filter(row => !row.revokedAt && (!row.expiresAt || row.expiresAt > now) && managers.has(row.userId)).map(row => row.projectId));
  return state.domainProjects.filter(row => row.organizationId === organizationId && !row.archivedAt && !managed.has(row.id)).map(row => row.id);
}

const audit = (state: MemoryStore, principal: Principal, kind: string, subjectType: "member" | "invitation", subjectId: string,
  payload: Record<string, unknown>, createdAt: Date) =>
  // No event holds an email address: audit events are never deleted.
  appendAuditEvent(state, { organizationId: principal.organizationId, actorId: principal.userId, kind, subjectType, subjectId, payload, createdAt });

/** Why a change of access was refused. */
export type AccessRefusal = { error: string; status: 403 | 404 | 409 };

export function changeRole(state: MemoryStore, principal: Principal, member: Member, role: (typeof MEMBER_ROLES)[number], now: Date): AccessRefusal | { projectsWithoutAdministrator: string[] } {
  const previous = member.role;
  if (exceeds(principal, role, previous)) return { error: "role_exceeds_actor", status: 403 };
  if (role === previous) return { projectsWithoutAdministrator: [] };
  if (lastOwner(state, member)) return { error: "last_owner_required", status: 409 };
  const before = new Set(unmanagedProjects(state, principal.organizationId, now));
  member.role = role;
  const projectsWithoutAdministrator = unmanagedProjects(state, principal.organizationId, now).filter(id => !before.has(id));
  audit(state, principal, "member.role_changed", "member", member.userId, { role, previous, projectsWithoutAdministrator }, now);
  return { projectsWithoutAdministrator };
}

export function removeMember(state: MemoryStore, principal: Principal, member: Member, now: Date): AccessRefusal |
  { userId: string; removedAt: string | null; sessionsRevoked: number; grantsRevoked: number; projectsWithoutAdministrator: string[] } {
  const { organizationId } = principal, { userId, role } = member;
  if (exceeds(principal, role)) return { error: "role_exceeds_actor", status: 403 };
  if (lastOwner(state, member)) return { error: "last_owner_required", status: 409 };
  const before = new Set(unmanagedProjects(state, organizationId, now));
  const grants = state.projectGrants.filter(row => row.organizationId === organizationId && row.userId === userId && !row.revokedAt);
  endingLostSending(state, principal, userId, now, () => {
    Object.assign(member, { role: "removed", removedAt: now });
    for (const grant of grants) grant.revokedAt = now;
  });
  const sessionsRevoked = revokeUserSessions(state, { organizationId, userId }, "membership_removed", principal.userId);
  // Removal is never refused for this: someone who must leave has to be able to go. An operator reassigns such a project.
  const projectsWithoutAdministrator = unmanagedProjects(state, organizationId, now).filter(id => !before.has(id));
  audit(state, principal, "member.removed", "member", userId, { previous: role, sessionsRevoked,
    grantsRevoked: grants.map(row => row.projectId).sort(), projectsWithoutAdministrator }, now);
  return { userId, removedAt: iso(now), sessionsRevoked, grantsRevoked: grants.length, projectsWithoutAdministrator };
}

export function registerMemberRoutes(app: Hono<AppEnv>) {
  const target = (c: Context<AppEnv>) => {
    const state = c.get("store"), principal = c.get("principal")!, userId = Uuid.safeParse(c.req.param("userId"));
    return userId.success ? state.memberships.find(row => row.organizationId === principal.organizationId && row.userId === userId.data) : undefined;
  };

  app.get("/v1/members", c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    c.header("Cache-Control", "private, no-store");
    return c.json({ items: state.memberships.filter(row => row.organizationId === principal.organizationId).map(row => memberView(state, row)) });
  });

  app.put("/v1/members/:userId", async c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    const body = RoleChange.safeParse(await c.req.json().catch(() => null)), member = target(c), now = new Date();
    if (!member) return c.json({ error: "not_found" }, 404);
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const result = changeRole(state, principal, member, body.data.role, now);
    if ("error" in result) return c.json({ error: result.error }, result.status);
    return c.json({ ...memberView(state, member), ...result });
  });

  app.post("/v1/members/:userId/removal", c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    const member = target(c), now = new Date();
    if (!member) return c.json({ error: "not_found" }, 404);
    const result = removeMember(state, principal, member, now);
    return "error" in result ? c.json({ error: result.error }, result.status) : c.json(result);
  });

  app.get("/v1/invitations", c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    c.header("Cache-Control", "private, no-store");
    return c.json({ items: state.invitations.map(invitationView) });
  });

  app.post("/v1/invitations", async c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    const body = Invite.safeParse(await c.req.json().catch(() => null)), now = new Date();
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { email, role } = body.data, { organizationId } = principal;
    if (exceeds(principal, role)) return c.json({ error: "role_exceeds_actor" }, 403);
    if (state.memberships.some(row => row.organizationId === organizationId && personOf(state, row.userId)?.email.toLowerCase() === email)) {
      return c.json({ error: "already_member" }, 409);
    }
    if (state.invitations.some(row => row.email === email && invitationStatus(row, now) === "open")) return c.json({ error: "invitation_open" }, 409);
    const token = randomBytes(32).toString("base64url");
    const row: Invitation = { id: randomUUID(), organizationId, email, role, tokenDigest: digest(token), invitedBy: principal.userId, createdAt: now,
      expiresAt: new Date(now.getTime() + INVITATION_DAYS * 86_400_000), acceptedAt: null, acceptedBy: null, revokedAt: null, revokedBy: null };
    state.invitations.push(row);
    audit(state, principal, "invitation.created", "invitation", row.id, { role, expiresAt: iso(row.expiresAt) }, now);
    c.header("Cache-Control", "private, no-store");
    // The only time the token exists outside the invitation link. GeFi sends no email itself.
    return c.json({ ...invitationView(row), token }, 201);
  });

  app.post("/v1/invitations/:invitationId/revocations", c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "authenticated_mode_required" }, 409);
    const id = Uuid.safeParse(c.req.param("invitationId")), now = new Date(), row = state.invitations.find(item => item.id === id.data);
    if (!row) return c.json({ error: "not_found" }, 404);
    if (exceeds(principal, row.role)) return c.json({ error: "role_exceeds_actor" }, 403);
    if (row.acceptedAt) return c.json({ error: "invitation_used" }, 409);
    if (!row.revokedAt) {
      Object.assign(row, { revokedAt: now, revokedBy: principal.userId });
      audit(state, principal, "invitation.revoked", "invitation", row.id, { role: row.role }, now);
    }
    return c.json(invitationView(row));
  });

  // The one route for a verified identity without a membership. The middleware lets it pass by this exact path.
  app.post("/v1/invitations/acceptances", async c => {
    const state = c.get("store"), identity = c.get("identity"), provision = c.get("provisionInvitedUser");
    if (!identity || !provision) return c.json({ error: "authenticated_mode_required" }, 409);
    const body = Acceptance.safeParse(await c.req.json().catch(() => null)), now = new Date();
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const tokenDigest = digest(body.data.token), row = state.invitations.find(item => item.tokenDigest === tokenDigest);
    // Another organisation's invitation and an unknown one get the same answer.
    if (!row) return c.json({ error: "not_found" }, 404);
    // The invited person is checked first, so somebody else who holds the link learns nothing about it.
    if (!identity.emailVerified || identity.email?.toLowerCase() !== row.email) return c.json({ error: "invitation_identity_mismatch" }, 403);
    const status = invitationStatus(row, now);
    if (status !== "open") return c.json({ error: ({ accepted: "invitation_used", revoked: "invitation_revoked", expired: "invitation_expired" } as const)[status] }, 409);
    // The inviter may have lost the right to give this role since.
    const inviter = state.memberships.find(item => item.userId === row.invitedBy), role = inviter && !personOf(state, inviter.userId)?.disabledAt ? inviter.role : undefined;
    if (role !== "owner" && (role !== "admin" || row.role === "owner")) return c.json({ error: "invitation_revoked" }, 409);
    // Colleagues and an exit package see the display name, so it is not the full address.
    const { userId, outcome } = await provision(row.id, identity.subject, row.email.split("@")[0]!);
    if (outcome === "email_in_use") return c.json({ error: "email_in_use" }, 409);
    if (!userId || outcome === "disabled" || outcome === "no_open_invitation") return c.json({ error: "account_unavailable" }, 403);
    if (state.memberships.some(item => item.userId === userId)) return c.json({ error: "already_member" }, 409);
    state.memberships.push({ id: randomUUID(), organizationId: row.organizationId, userId, role: row.role, createdAt: now, removedAt: null });
    Object.assign(row, { acceptedAt: now, acceptedBy: userId });
    appendAuditEvent(state, { organizationId: row.organizationId, actorId: userId, kind: "invitation.accepted", subjectType: "invitation", subjectId: row.id,
      payload: { userId, role: row.role, invitedBy: row.invitedBy, accountCreated: outcome === "created" }, createdAt: now });
    return c.json({ organizationId: row.organizationId, userId, role: row.role }, 201);
  });
}
