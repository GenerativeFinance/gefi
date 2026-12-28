// #1276: one member's grant on one project. Owners and admins with a current grant on the project manage it, and can
// pass on only what that grant holds. A revoked grant keeps its row; granting again reopens it.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import type { AppEnv } from "./index.js";
import type { Principal } from "./authorization.js";
import type { AccessRefusal } from "./member-routes.js";
import { administeredProject, PROJECT_PERMISSIONS } from "./project-routes.js";
import { endingLostSending, endSendingFromLapsedGrant } from "./sender-rights.js";

const GrantRequest = z.strictObject({
  permissions: z.array(z.enum(PROJECT_PERMISSIONS)).min(1).max(PROJECT_PERMISSIONS.length)
    .refine(list => new Set(list).size === list.length, "duplicate permission"),
  /** Null or absent: no expiry. */
  expiresAt: z.iso.datetime().nullable().default(null),
});
const Path = z.object({ projectId: Id, userId: z.uuid().transform(value => value.toLowerCase()) });

type Grant = MemoryStore["projectGrants"][number];
const iso = (value: Date | null) => value && new Date(value).toISOString();
const terms = (grant: Grant) => ({ permissions: [...grant.permissions].sort(), expiresAt: iso(grant.expiresAt) });
const view = (grant: Grant) => ({ projectId: grant.projectId, userId: grant.userId, ...terms(grant),
  createdAt: iso(grant.createdAt), revokedAt: iso(grant.revokedAt) });
const grantsOf = (state: MemoryStore, principal: Principal, projectId: string) =>
  state.projectGrants.filter(row => row.organizationId === principal.organizationId && row.projectId === projectId);

/** The current grants of the owners and admins who can manage a project now. */
export function projectManagers(state: MemoryStore, organizationId: string, projectId: string, now: Date) {
  return state.projectGrants.filter(row => row.organizationId === organizationId && row.projectId === projectId && !row.revokedAt && (!row.expiresAt || row.expiresAt > now) &&
    state.users.some(user => user.id === row.userId && !user.disabledAt) &&
    state.memberships.some(m => m.organizationId === organizationId && m.userId === row.userId && ["owner", "admin"].includes(m.role)));
}

/** True if the change would leave nobody to manage the project, now or once the remaining grants expire (#1517). Only owners
 * and admins with a current grant manage it, so without one the project could be neither shared nor archived again. */
function removesLastAdministrator(state: MemoryStore, principal: Principal, target: Grant, expiresAt: Date | null | "revoked", now: Date) {
  const managers = projectManagers(state, principal.organizationId, target.projectId, now);
  if (!managers.includes(target)) return false;
  const others = managers.filter(row => row !== target), after = expiresAt === "revoked" ? others : [...others, { ...target, expiresAt }];
  return managers.some(row => !row.expiresAt) ? !after.some(row => !row.expiresAt) : after.length === 0;
}

export function revokeProjectGrant(state: MemoryStore, principal: Principal, projectId: string, userId: string, now: Date): AccessRefusal | { grant: Grant } {
  const grant = administeredProject(state, principal, projectId) ? grantsOf(state, principal, projectId).find(row => row.userId === userId && !row.revokedAt) : undefined;
  if (!grant) return { error: "not_found", status: 404 };
  if (removesLastAdministrator(state, principal, grant, "revoked", now)) return { error: "last_project_administrator", status: 409 };
  endingLostSending(state, principal, userId, now, () => { grant.revokedAt = now; });
  appendAuditEvent(state, { organizationId: principal.organizationId, actorId: principal.userId, kind: "project_grant.revoked",
    subjectType: "project", subjectId: projectId, payload: { userId, previous: terms(grant) }, createdAt: now });
  return { grant };
}

export function registerProjectGrantRoutes(app: Hono<AppEnv>) {
  app.get("/v1/projects/:projectId/grants", c => {
    const state = c.get("store"), principal = c.get("principal"), projectId = Id.safeParse(c.req.param("projectId"));
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    if (!projectId.success || !administeredProject(state, principal, projectId.data)) return c.json({ error: "not_found" }, 404);
    c.header("Cache-Control", "private, no-store");
    return c.json({ items: grantsOf(state, principal, projectId.data).map(view) });
  });

  app.put("/v1/projects/:projectId/grants/:userId", async c => {
    const state = c.get("store"), principal = c.get("principal"), path = Path.safeParse(c.req.param());
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    if (!path.success || !administeredProject(state, principal, path.data.projectId)) return c.json({ error: "not_found" }, 404);
    const body = GrantRequest.safeParse(await c.req.json().catch(() => null)), now = new Date();
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { projectId, userId } = path.data, { organizationId } = principal;
    const permissions = [...body.data.permissions].sort(), expiresAt = body.data.expiresAt === null ? null : new Date(body.data.expiresAt);
    if (expiresAt && expiresAt <= now) return c.json({ error: "grant_expiry_in_past" }, 400);
    const grants = grantsOf(state, principal, projectId), own = grants.find(row => row.userId === principal.userId)!;
    if (permissions.some(permission => !own.permissions.includes(permission)) || own.expiresAt && (!expiresAt || expiresAt > own.expiresAt)) {
      return c.json({ error: "grant_exceeds_actor" }, 403);
    }
    // Another organisation's user and an unknown one get the same answer.
    if (!state.memberships.some(row => row.organizationId === organizationId && row.userId === userId) ||
        !state.users.some(row => row.id === userId && !row.disabledAt)) return c.json({ error: "grantee_not_member" }, 409);
    let grant = grants.find(row => row.userId === userId);
    const previous = grant && !grant.revokedAt ? terms(grant) : null;
    if (grant && previous && JSON.stringify(previous) === JSON.stringify({ permissions, expiresAt: iso(expiresAt) })) return c.json(view(grant));
    if (grant && removesLastAdministrator(state, principal, grant, expiresAt, now)) return c.json({ error: "last_project_administrator" }, 409);
    if (grant) {
      const reopened = grant;
      endSendingFromLapsedGrant(state, principal, reopened, now);
      endingLostSending(state, principal, userId, now, () => Object.assign(reopened, { permissions, expiresAt, revokedAt: null }));
    }
    else state.projectGrants.push(grant = { id: randomUUID(), organizationId, projectId, userId, permissions, expiresAt, createdAt: now, revokedAt: null });
    appendAuditEvent(state, { organizationId, actorId: principal.userId, kind: previous ? "project_grant.changed" : "project_grant.granted",
      subjectType: "project", subjectId: projectId, payload: { userId, ...terms(grant), ...(previous && { previous }) }, createdAt: now });
    return c.json(view(grant), previous ? 200 : 201);
  });

  app.post("/v1/projects/:projectId/grants/:userId/revocations", c => {
    const state = c.get("store"), principal = c.get("principal"), path = Path.safeParse(c.req.param());
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    const result = path.success ? revokeProjectGrant(state, principal, path.data.projectId, path.data.userId, new Date()) : { error: "not_found", status: 404 as const };
    return "error" in result ? c.json({ error: result.error }, result.status) : c.json(view(result.grant));
  });
}
