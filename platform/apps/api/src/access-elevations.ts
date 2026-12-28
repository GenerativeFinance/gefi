// #1517: temporary access that one person cannot take alone. An owner or admin asks for a project grant and says why; another
// one decides. The access is an ordinary project grant with an expiry, so every existing check applies to it.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import { appendAuditEvent } from "@gefi/audit-events";
import type { AccessElevationRow, MemoryStore } from "@gefi/db";
import { bytesDigest, Id } from "@gefi/schemas/domain/common";
import type { AppEnv } from "./index.js";
import { projectManagers } from "./project-grant-routes.js";
import { PROJECT_PERMISSIONS } from "./project-routes.js";
import { endingLostSending, endSendingFromLapsedGrant } from "./sender-rights.js";

const HOUR = 3_600_000;
export const MAX_ELEVATION_HOURS = 24;
/** An undecided request lapses, so nobody approves a reason that no longer holds. */
export const REQUEST_LAPSES_AFTER_HOURS = 24;

const Text = z.string().trim().min(10).max(500);
const ElevationRequest = z.strictObject({
  projectId: Id,
  permissions: z.array(z.enum(PROJECT_PERMISSIONS)).min(1).max(PROJECT_PERMISSIONS.length)
    .refine(list => new Set(list).size === list.length, "duplicate permission"),
  hours: z.number().int().min(1).max(MAX_ELEVATION_HOURS),
  reason: Text,
});
const Decision = z.strictObject({ decision: z.enum(["approve", "decline"]), note: Text });
const Uuid = z.uuid().transform(value => value.toLowerCase());
type Asked = Omit<z.infer<typeof ElevationRequest>, "projectId">;

const historyOf = (state: MemoryStore, organizationId: string, elevationId: string) =>
  state.accessElevations.filter(row => row.organizationId === organizationId && row.elevationId === elevationId);
const of = (history: AccessElevationRow[], kind: AccessElevationRow["kind"]) => history.find(row => row.kind === kind);
const grantOf = (state: MemoryStore, organizationId: string, projectId: string, userId: string) =>
  state.projectGrants.find(row => row.organizationId === organizationId && row.projectId === projectId && row.userId === userId);
const current = (grant: MemoryStore["projectGrants"][number] | undefined, now: Date) =>
  !!grant && !grant.revokedAt && (!grant.expiresAt || grant.expiresAt > now);

/** The access this elevation gave, while it lasts. Narrowing it does not take it out of reach of `end`; only somebody who
 * manages the project can give more, and that grant is then theirs to end. */
function givenGrant(state: MemoryStore, history: AccessElevationRow[], now: Date) {
  const request = of(history, "requested")!, approval = of(history, "approved");
  if (!approval || of(history, "ended")) return undefined;
  const { organizationId, projectId, actorId } = request, grant = grantOf(state, organizationId, projectId, actorId);
  if (!grant?.expiresAt || !current(grant, now) || grant.expiresAt.toISOString() > (approval.record.expiresAt as string)) return undefined;
  const newer = state.accessElevations.some(row => row.organizationId === organizationId && row.projectId === projectId && row.kind === "approved" &&
    row.record.userId === actorId && row.createdAt > approval.createdAt);
  return newer ? undefined : grant;
}

function view(state: MemoryStore, history: AccessElevationRow[], now: Date) {
  const request = of(history, "requested")!, asked = request.record as Asked;
  const decision = of(history, "approved") ?? of(history, "declined"), ended = of(history, "ended");
  const lapsesAt = new Date(request.createdAt.getTime() + REQUEST_LAPSES_AFTER_HOURS * HOUR);
  const expiresAt = decision?.kind === "approved" ? decision.record.expiresAt as string : null;
  const status = ended ? "ended" : decision?.kind === "declined" ? "declined"
    : expiresAt ? givenGrant(state, history, now) ? "active" : new Date(expiresAt) <= now ? "expired" : "replaced"
    : lapsesAt <= now ? "lapsed" : "waiting";
  return { id: request.elevationId, projectId: request.projectId, status, requestedBy: request.actorId, requestedAt: request.createdAt.toISOString(),
    permissions: asked.permissions, hours: asked.hours, reason: asked.reason, lapsesAt: lapsesAt.toISOString(), expiresAt,
    decision: decision ? { by: decision.actorId, at: decision.createdAt.toISOString(), approved: decision.kind === "approved", note: decision.record.note as string } : null,
    ended: ended ? { by: ended.actorId, at: ended.createdAt.toISOString() } : null };
}

export function registerAccessElevationRoutes(app: Hono<AppEnv>) {
  const add = async (state: MemoryStore, row: Omit<AccessElevationRow, "id">) => {
    state.accessElevations.push({ id: randomUUID(), ...row });
    const { reason, note, ...facts } = row.record as Record<string, unknown>, text = reason ?? note;
    // The event holds a digest of the reason, not its words, because an audit export can pass it on.
    appendAuditEvent(state, { organizationId: row.organizationId, actorId: row.actorId, kind: `access_elevation.${row.kind}`, subjectType: "project",
      subjectId: row.projectId, payload: { elevationId: row.elevationId, ...facts,
        ...(typeof text === "string" && { reasonSha256: await bytesDigest(new TextEncoder().encode(text)) }) }, createdAt: row.createdAt });
  };

  app.get("/v1/access-elevations", c => {
    const state = c.get("store"), principal = c.get("principal"), now = new Date();
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    c.header("Cache-Control", "private, no-store");
    const ids = state.accessElevations.filter(row => row.organizationId === principal.organizationId && row.kind === "requested").map(row => row.elevationId);
    return c.json({ items: ids.map(id => view(state, historyOf(state, principal.organizationId, id), now)) });
  });

  app.post("/v1/access-elevations", async c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    const body = ElevationRequest.safeParse(await c.req.json().catch(() => null)), now = new Date();
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { organizationId, userId } = principal, { projectId, hours, reason } = body.data;
    if (!state.domainProjects.some(row => row.organizationId === organizationId && row.id === projectId && !row.archivedAt)) return c.json({ error: "not_found" }, 404);
    if (current(grantOf(state, organizationId, projectId, userId), now)) return c.json({ error: "current_grant_exists" }, 409);
    const waiting = state.accessElevations.some(row => row.organizationId === organizationId && row.kind === "requested" && row.projectId === projectId &&
      row.actorId === userId && view(state, historyOf(state, organizationId, row.elevationId), now).status === "waiting");
    if (waiting) return c.json({ error: "elevation_waiting" }, 409);
    const elevationId = randomUUID();
    await add(state, { organizationId, elevationId, kind: "requested", projectId, actorId: userId, record: { permissions: [...body.data.permissions].sort(), hours, reason }, createdAt: now });
    return c.json(view(state, historyOf(state, organizationId, elevationId), now), 201);
  });

  app.post("/v1/access-elevations/:elevationId/decisions", async c => {
    const state = c.get("store"), principal = c.get("principal"), id = Uuid.safeParse(c.req.param("elevationId"));
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    const { organizationId, userId } = principal, history = id.success ? historyOf(state, organizationId, id.data) : [], request = of(history, "requested");
    if (!request) return c.json({ error: "not_found" }, 404);
    const body = Decision.safeParse(await c.req.json().catch(() => null)), now = new Date();
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { projectId, elevationId } = request, asked = request.record as Asked, { decision, note } = body.data;
    if (request.actorId === userId) return c.json({ error: "self_approval_refused" }, 403);
    const { status } = view(state, history, now);
    if (status !== "waiting") return c.json({ error: status === "lapsed" ? "elevation_lapsed" : "elevation_decided" }, 409);
    if (decision === "approve") {
      if (!state.domainProjects.some(row => row.organizationId === organizationId && row.id === projectId && !row.archivedAt)) return c.json({ error: "not_found" }, 404);
      // The person who asked may have lost their role or account since.
      const asker = state.memberships.find(row => row.organizationId === organizationId && row.userId === request.actorId);
      if (!asker || !["owner", "admin"].includes(asker.role) || state.users.find(row => row.id === request.actorId)?.disabledAt !== null) return c.json({ error: "requester_not_eligible" }, 409);
      let grant = grantOf(state, organizationId, projectId, request.actorId);
      if (current(grant, now)) return c.json({ error: "current_grant_exists" }, 409);
      const expiresAt = new Date(now.getTime() + asked.hours * HOUR), managers = projectManagers(state, organizationId, projectId, now);
      // While somebody manages the project, only they let others in, and only as far as their own grant goes.
      const own = managers.find(row => row.userId === userId);
      if (managers.length && !own) return c.json({ error: "project_administrator_required" }, 403);
      if (own && (asked.permissions.some(permission => !own.permissions.includes(permission)) || own.expiresAt && expiresAt > own.expiresAt)) return c.json({ error: "grant_exceeds_actor" }, 403);
      if (grant) {
        endSendingFromLapsedGrant(state, principal, grant, now);
        Object.assign(grant, { permissions: [...asked.permissions], expiresAt, revokedAt: null });
      }
      else state.projectGrants.push(grant = { id: randomUUID(), organizationId, projectId, userId: request.actorId, permissions: [...asked.permissions], expiresAt, createdAt: now, revokedAt: null });
      await add(state, { organizationId, elevationId, kind: "approved", projectId, actorId: userId, createdAt: now,
        record: { note, userId: request.actorId, permissions: asked.permissions, expiresAt: expiresAt.toISOString(), projectHadAdministrator: managers.length > 0 } });
    } else await add(state, { organizationId, elevationId, kind: "declined", projectId, actorId: userId, record: { note, userId: request.actorId }, createdAt: now });
    return c.json(view(state, historyOf(state, organizationId, elevationId), now), 201);
  });

  // Any owner or admin can end it early, also when the project then has no administrator: it had none before.
  app.post("/v1/access-elevations/:elevationId/end", async c => {
    const state = c.get("store"), principal = c.get("principal"), id = Uuid.safeParse(c.req.param("elevationId")), now = new Date();
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    const { organizationId, userId } = principal, history = id.success ? historyOf(state, organizationId, id.data) : [], request = of(history, "requested");
    if (!request) return c.json({ error: "not_found" }, 404);
    const grant = givenGrant(state, history, now);
    if (!grant) return c.json({ error: "elevation_not_active" }, 409);
    endingLostSending(state, principal, request.actorId, now, () => { grant.revokedAt = now; });
    await add(state, { organizationId, elevationId: request.elevationId, kind: "ended", projectId: request.projectId, actorId: userId, record: { userId: request.actorId }, createdAt: now });
    return c.json(view(state, historyOf(state, organizationId, request.elevationId), now));
  });
}
