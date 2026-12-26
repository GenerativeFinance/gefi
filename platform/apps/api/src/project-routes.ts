// #1276: project creation and archiving. Each request runs in the administration transaction, the only one that may
// write projects and grants. Creation is exactly-once: the id is derived from the caller and their Idempotency-Key.
import { createHash, randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import { Id } from "@gefi/schemas/domain/common";
import type { AppEnv } from "./index.js";
import type { Principal } from "./authorization.js";
import { ProjectName, projectNameHistory } from "./project-names.js";
import { resolveProjectGrants } from "./project-admission.js";

/** Every permission a grant may hold: the database's `domain_project_permissions` list. The creator's grant holds all. */
export const PROJECT_PERMISSIONS = [
  "runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish",
  "models:read", "models:write", "datasets:read", "datasets:write", "jobs:read", "jobs:write",
  "jobs:work", "jobs:recover", "replay:read", "replay:run", "results:review", "models:activate",
  "drafts:read", "drafts:write", "drafts:review", "drafts:export", "tools:read",
] as const;

const ProjectCreate = z.strictObject({ name: ProjectName });
/** `expectedRevision` is the version of the name the caller saw. Without it, the project is archived under any name. */
const ProjectArchive = z.strictObject({ expectedRevision: z.number().int().min(0).optional() });
const IdempotencyKey = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/);

const createdProjectId = (principal: Principal, key: string) => "prj_" +
  createHash("sha256").update(JSON.stringify([principal.organizationId, principal.userId, key])).digest("hex").slice(0, 32);

/** An active project the caller holds a current grant on. Everything else is answered as not found. */
export function administeredProject(state: MemoryStore, principal: Principal, projectId: string) {
  if (!resolveProjectGrants(state, principal, projectId).projectIds.includes(projectId)) return undefined;
  return state.domainProjects.find(row => row.organizationId === principal.organizationId && row.id === projectId);
}

function view(state: MemoryStore, project: MemoryStore["domainProjects"][number]) {
  return { projectId: project.id, name: projectNameHistory(state, project.organizationId, project.id).at(-1)?.name ?? null,
    createdAt: new Date(project.createdAt).toISOString(), archivedAt: project.archivedAt && new Date(project.archivedAt).toISOString() };
}

export function registerProjectRoutes(app: Hono<AppEnv>) {
  app.post("/v1/projects", async c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    const key = IdempotencyKey.safeParse(c.req.header("Idempotency-Key"));
    if (!key.success) return c.json({ error: "invalid_idempotency_key" }, 400);
    const body = ProjectCreate.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { organizationId, userId } = principal, { name } = body.data, projectId = createdProjectId(principal, key.data);
    const prior = state.domainProjects.find(row => row.id === projectId);
    if (prior) {
      // The first name revision is what the original request asked for; later renames do not make a retry a conflict.
      if (projectNameHistory(state, organizationId, projectId)[0]?.name !== name) return c.json({ error: "idempotency_conflict" }, 409);
      return c.json(view(state, prior), 200);
    }
    const createdAt = new Date(), project = { id: projectId, organizationId, createdAt, archivedAt: null };
    state.domainProjects.push(project);
    state.projectNames.push({ id: randomUUID(), organizationId, projectId, revision: 1, name, actorId: userId, createdAt });
    state.projectGrants.push({ id: randomUUID(), organizationId, projectId, userId, permissions: [...PROJECT_PERMISSIONS],
      createdAt, expiresAt: null, revokedAt: null });
    appendAuditEvent(state, { organizationId, actorId: userId, kind: "project.created", subjectType: "project", subjectId: projectId,
      payload: { name, permissions: PROJECT_PERMISSIONS }, createdAt });
    return c.json(view(state, project), 201);
  });

  app.post("/v1/projects/:projectId/archive", async c => {
    const state = c.get("store"), principal = c.get("principal"), projectId = Id.safeParse(c.req.param("projectId"));
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    const project = projectId.success ? administeredProject(state, principal, projectId.data) : undefined;
    // An archived project is closed to every reader, so archiving it again is also not found.
    if (!project) return c.json({ error: "not_found" }, 404);
    const body = ProjectArchive.safeParse(await c.req.text().then(text => text ? JSON.parse(text) : {}).catch(() => null));
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { expectedRevision } = body.data, revision = projectNameHistory(state, project.organizationId, project.id).at(-1)?.revision ?? 0;
    if (expectedRevision !== undefined && expectedRevision !== revision) return c.json({ error: "name_revision_conflict", revision }, 409);
    project.archivedAt = new Date();
    appendAuditEvent(state, { organizationId: principal.organizationId, actorId: principal.userId, kind: "project.archived",
      subjectType: "project", subjectId: project.id, payload: {}, createdAt: project.archivedAt });
    return c.json(view(state, project));
  });
}
